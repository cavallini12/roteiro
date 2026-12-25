/* =========================================================
   VOYA • GUIA LIVE v19.0.0 (BLOCO 2)
   - Cloud Continuity: 1 sessão colaborativa por grupo no Firestore
     com trava opcional "Só organizador edita"
   - Decision Engine 3.0: Disney Lightning Lane (Multi/Single Pass),
     reservas da agenda real, shows ao vivo, fechamento e fadiga
   - Clara 100% em TEXTO + Live Walk + Simulador (?sim=1) + Radar do Grupo
   ========================================================= */
import {
  evaluateParkDecision, findKbPark, findKbRide, normParkText,
  typicalWaitForHour, fmtMinutes, parseHHMM, isDisneyPark, extractNextAgendaAnchor,
} from "./park-engine.js";
import { loadParkKB, queryHybridRag, buildHumanGuideSpeech } from "./park-rag.js";
import { PARK_GPS_ANCHORS, haversineMeters, freshnessLabel } from "./group-presence.js";
import {
  detectOrlandoParkId, loadParkProfileLocal, loadParkProfileCloud,
  subscribeParkProfileCloud, findResortCarryover, openParkQuizModal, closeParkQuizModal,
} from "./park-quiz.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function haptic(ms = 14) {
  try {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.(ms);
  } catch {}
}

export const MAP_PRESETS = {
  ioa: {
    jpg: "./assets/map-ioa.jpg",
    svg: "./assets/map-ioa.svg",
    me: { x: 50, y: 83 },
    lands: {
      "Port of Entry": { x: 50, y: 83 },
      "Marvel": { x: 22, y: 66 },
      "Toon Lagoon": { x: 18, y: 46 },
      "Jurassic Park": { x: 35, y: 27 },
      "Hogsmeade": { x: 78, y: 31 },
      "Seuss Landing": { x: 80, y: 68 },
    },
    rides: {
      ioa_veloci: { x: 29, y: 31, dir: "Siga à esquerda pela ponte da lagoa" },
      ioa_hagrid: { x: 79, y: 36, dir: "Siga à direita sentido Hogsmeade" },
      ioa_forbidden: { x: 76, y: 22, dir: "Siga à direita até o castelo" },
      ioa_hogwarts: { x: 84, y: 45, dir: "Siga pela entrada de Hogsmeade" },
      ioa_spiderman: { x: 22, y: 66, dir: "Siga à esquerda na Marvel" },
      ioa_hulk: { x: 19, y: 50, dir: "Siga à esquerda após a ponte" },
      ioa_river: { x: 44, y: 18, dir: "Siga em frente até o arco Jurassic" },
    },
  },
  mk: {
    jpg: "./assets/map-mk.jpg",
    svg: "./assets/map-mk.svg",
    me: { x: 50, y: 82 },
    lands: {
      "Main Street": { x: 50, y: 78 },
      "Adventureland": { x: 22, y: 62 },
      "Frontierland": { x: 26, y: 28 },
      "Liberty Square": { x: 36, y: 38 },
      "Fantasyland": { x: 54, y: 23 },
      "Tomorrowland": { x: 81, y: 46 },
    },
    rides: {
      mk_7dmt: { x: 57, y: 23, dir: "Siga à direita contornando o castelo" },
      mk_tron: { x: 84, y: 30, dir: "Siga à direita entrando em Tomorrowland" },
      mk_peter: { x: 47, y: 25, dir: "Siga em frente atravessando o castelo" },
      mk_space: { x: 90, y: 47, dir: "Siga à direita até o domo branco" },
      mk_peoplemover: { x: 77, y: 51, dir: "Siga à direita no centro de Tomorrowland" },
      mk_haunted: { x: 35, y: 37, dir: "Siga à esquerda sentido Liberty Square" },
      mk_pirates: { x: 20, y: 64, dir: "Siga à esquerda entrando em Adventureland" },
      mk_jungle: { x: 25, y: 53, dir: "Siga à esquerda pela ponte de Adventureland" },
      mk_philhar: { x: 52, y: 32, dir: "Siga em frente atrás do castelo" },
    },
  },
};

export function buildCurvePath(a, b) {
  const mx = (a.x + b.x) / 2 + (a.x < 50 ? 7 : -7);
  const my = Math.min(a.y, b.y) + Math.abs(a.y - b.y) * 0.36;
  return `M ${a.x * 4} ${a.y * 3} Q ${mx * 4} ${my * 3} ${b.x * 4} ${b.y * 3}`;
}

function interpCoords(a, b, t) {
  const clamped = Math.max(0, Math.min(1, t || 0));
  return { x: a.x + (b.x - a.x) * clamped, y: a.y + (b.y - a.y) * clamped };
}

function addMinutesHHMM(hhmm, add) {
  const m = parseHHMM(hhmm);
  if (!Number.isFinite(m)) return "";
  return fmtMinutes(Math.min(1435, m + add));
}

export function mountParkLive(ctx) {
  const {
    root, days, allDays, currentDay, parkName, savedPlan, classicPlan, storageKey, prefs,
    liveOf, getWeatherOfDay, getClosingMin, openMapOverlay, openConcierge, openLab, onSelectDay,
    getToken, onUsage, setParkContext, showToast, shortDate, parkList,
    presence, sim, session, tripPeople, myUid, db, fs, tripId, tripOwner, user, meName,
  } = ctx;

  const plan = savedPlan.length ? savedPlan.map(x => ({ ...x })) : classicPlan.map(txt => ({ txt }));
  const rows = plan.map((x, i) => ({ ...x, id: normParkText(x.txt) + "-" + i }));

  session?.attach({
    db, fs, tripId, dayId: currentDay.id, parkName,
    user, tripOwner, meName, storageKey, showToast,
  });

  let kb = null, kbPark = null, live = [], fetched = 0, busy = false;
  let realClosingMin = null, llPanelOpen = false, planBOpen = false;
  let lastPacket = null, lastText = "", previousId = null;
  let realWalkMeters = null, walkWatchId = null;
  const orlandoParkId = detectOrlandoParkId(parkName);
  const canAnswerQuiz = !tripOwner || !myUid || myUid === tripOwner;
  let parkProfile = orlandoParkId ? loadParkProfileLocal(tripId, orlandoParkId) : null;
  let quizAutoPrompted = false;
  let unsubProfile = null;
  const avoid = new Set();
  const epoch = Symbol("vg19");
  root._vgEpoch = epoch;
  const alive = () => root._vgEpoch === epoch && root.isConnected;

  const unsubSim = sim?.subscribe?.(() => { if (alive()) render(); });
  const unsubPres = presence?.subscribe?.(() => { if (alive()) render(); });
  const unsubSess = session?.subscribe?.(() => { if (alive()) render(); });

  function stopWalkGps() {
    if (walkWatchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(walkWatchId);
      walkWatchId = null;
    }
  }

  function startRealWalkGps(targetLat, targetLng, targetName, isSim) {
    stopWalkGps();
    if (isSim || !navigator.geolocation || !Number.isFinite(targetLat) || !Number.isFinite(targetLng)) return;
    walkWatchId = navigator.geolocation.watchPosition(
      pos => {
        const st = session.getState(isSim);
        if (!alive() || st.step !== "going") { stopWalkGps(); return; }
        const dist = Math.round(haversineMeters(pos.coords.latitude, pos.coords.longitude, targetLat, targetLng));
        realWalkMeters = dist;
        if (dist <= 45) {
          stopWalkGps();
          haptic(28);
          session.patchShared({ step: "arrived" }, `chegou em ${targetName}`, { isSim });
          showToast(`📍 Você chegou em ${targetName}!`);
        } else {
          render();
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
  }

  const localDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const localNowMin = () => {
    const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
    const [h, m] = hm.split(":").map(Number);
    return (h || 10) * 60 + (m || 0);
  };
  const isToday = () => currentDay.id === localDate();
  const isFresh = () => (sim?.isActive?.()) || (isToday() && fetched && (Date.now() - fetched < 180000));
  const matchLive = name => live.find(y => normParkText(y.name) === normParkText(name));

  const prefList = v => String(v || "").split(/[\n;,]+/).map(normParkText).filter(Boolean);
  const must = prefList(prefs?.must);
  const excludedPrefs = prefList(prefs?.avoid);
  const maxWait = /^\s*\d+\s*(min(?:utos)?)?\s*$/i.test(prefs?.wait || "") ? parseInt(prefs.wait, 10) : 90;

  function renderSimDrawerHtml(isDisney) {
    if (!sim?.isActive?.()) return "";
    const ws = sim.getWalkSim();
    return `
      <section class="v18-sim-bar" aria-label="Controles do Simulador Ao Vivo">
        <div class="v18-sim-top">
          <span><b>🧪 ENSAIO LIVE</b> · ${esc(sim.getNowText())} · ${esc(kbPark?.name || parkName)}</span>
          <button type="button" class="v18-sim-x" id="v18SimOff">Sair do ensaio</button>
        </div>
        ${sim.getBanner() ? `<div class="v18-sim-msg">${esc(sim.getBanner())}</div>` : ""}
        <div class="v18-sim-btns">
          <button type="button" id="v18SimClock">${sim.isClockRunning() ? "⏸ Pausar" : "▶ Relógio"}</button>
          <button type="button" id="v18SimPlus15">+15m</button>
          ${isDisney ? `<button type="button" class="ll-sim" id="v18SimLL">⚡ Simular LL</button>` : ""}
          <button type="button" id="v18SimDrop">⚡ Fila -50%</button>
          <button type="button" id="v18SimDown">🔧 DOWN</button>
          <button type="button" id="v18SimRain">⛈ Chuva</button>
          <button type="button" id="v18SimGrp">👥 Mover grupo</button>
          ${ws && !ws.arrived ? `<button type="button" class="walk-step" id="v18SimStep">🚶 Andar +1 min</button>` : ""}
          <button type="button" id="v18SimReset">↺ Reset</button>
        </div>
      </section>
    `;
  }

  function bindSimDrawer(hostRoot, primaryRide) {
    if (!sim?.isActive?.()) return;
    hostRoot.querySelector("#v18SimOff")?.addEventListener("click", () => {
      haptic(); sim.setActive(false); render();
    });
    hostRoot.querySelector("#v18SimClock")?.addEventListener("click", () => { haptic(); sim.toggleClock(kb); });
    hostRoot.querySelector("#v18SimPlus15")?.addEventListener("click", () => { haptic(); sim.advanceMinutes(15, kb); });
    hostRoot.querySelector("#v18SimLL")?.addEventListener("click", () => {
      haptic(18);
      const ll = sim.buildSimulatedLL(kb);
      if (ll) {
        const cur = session.getState(true);
        session.patchShared({ lightningLanes: [...(cur.lightningLanes || []), ll], pin: null }, "simulou Lightning Lane", { isSim: true });
      }
    });
    hostRoot.querySelector("#v18SimDrop")?.addEventListener("click", () => {
      haptic(18);
      session.patchShared({ pin: null }, "simulou queda de fila", { isSim: true });
      sim.triggerDrop(kb);
    });
    hostRoot.querySelector("#v18SimDown")?.addEventListener("click", () => {
      haptic(20);
      session.patchShared({ pin: null, step: "idle", crisis: "ride_down" }, "simulou parada", { isSim: true });
      sim.triggerDown(kb, primaryRide?.name);
    });
    hostRoot.querySelector("#v18SimRain")?.addEventListener("click", () => {
      haptic(18);
      const w = sim.toggleWeatherRain();
      session.patchShared({ crisis: w === "rain" ? "rain_storm" : null, pin: null }, "simulou clima", { isSim: true });
    });
    hostRoot.querySelector("#v18SimGrp")?.addEventListener("click", () => { haptic(); sim.moveGroup(kb); });
    hostRoot.querySelector("#v18SimStep")?.addEventListener("click", () => {
      haptic(12);
      const arrived = sim.stepWalk(95);
      if (arrived) {
        haptic(25);
        session.patchShared({ step: "arrived" }, "chegou na entrada", { isSim: true });
      }
    });
    hostRoot.querySelector("#v18SimReset")?.addEventListener("click", () => {
      haptic(); avoid.clear(); previousId = null;
      session.resetSimState();
      sim.reset(kb, tripPeople(), myUid);
    });
  }

  function renderCloudBarHtml(meta) {
    if (meta.isSim) return "";
    const statusTxt = meta.synced ? "☁ Grupo ao vivo" : "☁ Cache local";
    const whoTxt = meta.updatedBy && meta.updatedAction
      ? ` · ${esc(meta.updatedBy)}: ${esc(meta.updatedAction)} (${freshnessLabel(meta.updatedAt)})`
      : " · 1 sessão sincronizada para todos";
    const lockBadge = meta.leaderOnly
      ? (meta.isOwner ? "🔒 Só organizador" : "🔒 Somente leitura")
      : "🔓 Todos editam";
    return `
      <div class="v19-cloud-bar ${meta.leaderOnly ? "locked" : ""}">
        <span class="v19-cloud-txt"><b>${statusTxt}</b>${whoTxt}</span>
        ${meta.isOwner
          ? `<button type="button" class="v19-lock-btn" id="v19ToggleLock" title="Alternar permissão de edição do grupo">${lockBadge}</button>`
          : `<span class="v19-lock-tag">${lockBadge}</span>`}
      </div>
    `;
  }

  function renderLLPanelHtml(s, nowMin, canEdit) {
    if (!llPanelOpen) return "";
    const lls = s.lightningLanes || [];
    const defaultStart = fmtMinutes(Math.min(1320, Math.ceil((nowMin + 15) / 5) * 5));
    const defaultEnd = addMinutesHHMM(defaultStart, 60);
    const rideOpts = (kbPark?.rides || []).map(r => `<option value="${esc(r.name)}">${esc(r.name)}</option>`).join("");

    return `
      <section class="v19-ll-panel" aria-label="Gerenciar Lightning Lane">
        <div class="v19-ll-head">
          <b>⚡ Lightning Lane (Disney)</b>
          <button type="button" id="v19CloseLL">Fechar ×</button>
        </div>
        ${lls.length ? `
          <div class="v19-ll-list">
            ${lls.map(ll => {
              const isOpen = !ll.used && nowMin >= ll.startMin - 5 && nowMin <= ll.endMin;
              const isExpired = !ll.used && nowMin > ll.endMin;
              const badge = ll.used ? "✓ Usada"
                : isExpired ? "Vencida"
                : isOpen ? `Aberta · vence em ${Math.max(0, ll.endMin - nowMin)} min`
                : `Abre em ${Math.max(1, ll.startMin - nowMin)} min`;
              const cls = ll.used ? "used" : isExpired ? "exp" : isOpen ? "open" : "";
              return `<div class="v19-ll-row ${cls}">
                <div>
                  <b>${esc(ll.rideName)} <small>${ll.type === "single" ? "Single" : "Multi"}</small></b>
                  <span>${fmtMinutes(ll.startMin)}–${fmtMinutes(ll.endMin)} · ${badge}</span>
                </div>
                ${canEdit ? `
                  <div class="v19-ll-acts">
                    ${!ll.used ? `<button type="button" data-lluse="${esc(ll.id)}">✓ Usar</button>` : ""}
                    <button type="button" class="del" data-lldel="${esc(ll.id)}">×</button>
                  </div>` : ""}
              </div>`;
            }).join("")}
          </div>` : `<div class="v19-ll-empty">Nenhuma janela de Lightning Lane cadastrada ainda.</div>`}
        ${canEdit ? `
          <div class="v19-ll-form">
            <select id="v19LLRide">${rideOpts}</select>
            <div class="v19-ll-times">
              <label>Início<input type="time" id="v19LLStart" value="${defaultStart}"></label>
              <label>Fim<input type="time" id="v19LLEnd" value="${defaultEnd}"></label>
              <label>Tipo<select id="v19LLType"><option value="multi">Multi Pass</option><option value="single">Single Pass</option></select></label>
            </div>
            <button type="button" class="v16-cta" id="v19LLAdd" style="width:100%;min-height:40px;font-size:13px">+ Adicionar Lightning Lane</button>
          </div>` : `<div class="v19-ll-empty">🔒 Somente o organizador pode adicionar ou alterar passes.</div>`}
      </section>
    `;
  }

  async function render() {
    if (!alive()) {
      unsubSim?.(); unsubPres?.(); unsubSess?.(); unsubProfile?.(); stopWalkGps(); closeParkQuizModal();
      return;
    }

    if (!kb) { kb = await loadParkKB(); if (!alive()) return; }
    const isSim = !!sim?.isActive?.();
    if (isSim) kbPark = sim.initForPark(kb, parkName, tripPeople(), myUid);
    else kbPark = findKbPark(kb, parkName);

    const s = session.getState(isSim);
    const meta = session.getMeta(isSim);
    const isDisney = isDisneyPark(kbPark, parkName);

    document.body.classList.toggle("voya-walking-mode", !!s.walkMode);

    const mapPreset = MAP_PRESETS[kbPark?.id] || MAP_PRESETS.ioa;
    const currentLand = s.land || kbPark?.lands?.[0] || "Parque";
    const nowMin = isSim ? sim.getNowMin() : (isToday() ? localNowMin() : 600);
    const simWeather = isSim ? sim.getWeather() : "clear";
    const isRain = s.crisis === "rain_storm" || simWeather === "rain";

    const realAnchor = !isSim ? extractNextAgendaAnchor(currentDay.agenda || [], nowMin, kbPark) : null;
    const anchorMin = isSim ? sim.getAnchorMin() : (realAnchor?.min ?? null);
    const anchorLand = isSim ? (kbPark?.lands?.[2] || currentLand) : (realAnchor?.land || currentLand);
    const anchorLabel = isSim ? "Almoço agendado" : (realAnchor?.label || "Compromisso agendado");

    const liveShows = isSim
      ? sim.getShows()
      : (isFresh()
          ? live
              .filter(x => x.type === "SHOW" && x.nextAt && !/meet|character|greet|photo/i.test(x.name))
              .map(x => {
                const dtS = new Date(x.nextAt);
                const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(dtS);
                const startMin = parseHHMM(hm);
                return Number.isFinite(startMin) ? { id: x.id, name: x.name, startMin } : null;
              })
              .filter(Boolean)
          : []);

    const closingMin = isSim ? sim.getClosingMin() : realClosingMin;

    const sourceRows = (isSim && kbPark && rows.length < 4)
      ? kbPark.rides.map(r => ({ id: r.id, txt: r.name, priority: !!r.priorityDefault }))
      : rows;

    const items = sourceRows.map(r => {
      const kbRide = findKbRide(kbPark, r.txt);
      const simSt = isSim ? sim.getRideSimState(kbRide) : null;
      const l = (!isSim && isFresh()) ? matchLive(r.txt) : null;
      return {
        id: r.id, name: r.txt,
        land: kbRide?.land || currentLand,
        wait: simSt ? simSt.wait : (Number.isFinite(l?.wait) ? l.wait : typicalWaitForHour(kbRide, nowMin)),
        status: simSt ? simSt.status : (l?.status || "OPERATING"),
        durationMin: kbRide?.durationMin ?? 8,
        priority: must.includes(normParkText(r.txt)) || r.priority === true,
        done: s.done.includes(r.id),
        skip: s.skip.includes(r.id) || excludedPrefs.includes(normParkText(r.txt)),
        avoid: avoid.has(r.id),
        kbRide,
      };
    });

    const packet = evaluateParkDecision({
      kbPark, items, nowMin, currentLand,
      anchorMin, anchorLand, anchorLabel,
      weather: isRain ? "rain" : s.crisis === "high_heat" ? "heat" : "clear",
      crisis: isRain ? "rain_storm" : s.crisis,
      profile: {
        kidsUnder120: s.kids,
        singleRiderOk: s.singleRider,
        maxWait: parkProfile?.completed ? Math.min(maxWait, parkProfile.strategy?.engineHints?.maxWait || maxWait) : maxWait,
        fatigue: s.crisis === "tired_group" ? 8 : Math.min(8, s.done.length),
        voyaProfile: parkProfile?.completed ? parkProfile : null,
      },
      previousId,
      pinnedId: s.pin,
      lightningLanes: isDisney ? (s.lightningLanes || []) : [],
      closingMin,
      shows: liveShows,
      doneCount: s.done.length,
    });
    lastPacket = packet;
    if (packet.primary && packet.status === "RECOMMEND") previousId = packet.primary.id;

    const walkSim = isSim ? sim.getWalkSim() : null;
    if (walkSim?.arrived && s.step === "going") {
      session.patchShared({ step: "arrived" }, "chegou na entrada", { isSim: true });
    }

    const rag = await queryHybridRag({
      kb, parkName: kbPark?.name || parkName,
      rideName: packet.primary?.name || "",
      land: packet.primary?.land || currentLand,
      crisis: packet.crisis,
      weather: isRain ? "rain" : "clear",
      profile: { kidsUnder120: s.kids, singleRiderOk: s.singleRider },
      ragTags: packet.ragTags,
      getToken: (!isSim && s.active) ? getToken : null,
      onUsage,
    });
    if (!alive()) return;

    lastText = buildHumanGuideSpeech(packet, rag);
    const p = packet.primary;
    const activeLLCount = isDisney ? (s.lightningLanes || []).filter(ll => !ll.used && ll.endMin > nowMin).length : 0;

    const walkRemainingMeters = walkSim
      ? walkSim.remainingMeters
      : (Number.isFinite(realWalkMeters) ? realWalkMeters : ((p?.walkMin ?? 4) * 65));
    const walkEtaMin = Math.max(0, Math.ceil(walkRemainingMeters / 65));
    const walkProgressPct = walkSim ? Math.round(walkSim.progress * 100) : (s.step === "arrived" ? 100 : s.step === "going" ? 35 : 0);

    const others = isSim ? (sim.getOthers() || []) : (presence?.getOthers({ parkId: kbPark?.id }) || []);

    setParkContext({
      key: `${currentDay.id}|${parkName}`, park: kbPark?.name || parkName,
      valid: () => alive() && !root.classList.contains("hidden"),
      snapshot: () => ({
        park: kbPark?.name || parkName, date: currentDay.id, actualDate: isToday(),
        simulated: isSim, simTime: isSim ? sim.getNowText() : null,
        liveFresh: isFresh(), currentLand, crisis: s.crisis, walkMode: s.walkMode, step: s.step,
        leaderOnly: s.leaderOnly, lightningLanes: isDisney ? s.lightningLanes : [],
        next: p?.name || null, accepted: s.pin || null, ragLocalTip: rag.cardTip || null,
        visitorProfile: parkProfile?.completed ? {
          tags: parkProfile.strategy?.tags || [],
          openingMove: parkProfile.strategy?.openingMove || "",
          pacingRule: parkProfile.strategy?.pacingRule || "",
          diningRule: parkProfile.strategy?.diningRule || "",
          nightRule: parkProfile.strategy?.nightRule || "",
        } : null,
        rows: items.map(r => ({
          id: r.id, name: r.name, done: r.done, skip: r.skip,
          timed: false, closed: r.status !== "OPERATING", wait: r.wait,
        })),
      }),
      canApply: id => meta.canEdit && items.some(r => r.id === id && !r.done && !r.skip),
      apply: id => {
        avoid.clear();
        session.patchShared({ active: true, pin: id, step: "idle" }, "escolheu destino", { isSim });
      },
    });

    if (s.walkMode) {
      const kbId = p?.kbRide?.id || findKbRide(kbPark, p?.name)?.id;
      const dirHint = (kbId && mapPreset.rides?.[kbId]?.dir) || (p?.land ? `Siga para ${p.land}` : "Siga pela trilha principal");
      const alts = items
        .filter(it => !it.done && !it.skip && (!p || it.id !== p.id) && it.status === "OPERATING")
        .sort((a, b) => (a.wait ?? 99) - (b.wait ?? 99))
        .slice(0, 2);

      const goingOn = s.step === "going";
      const arrivedOn = s.step === "arrived";
      const queuedOn = s.step === "queued";
      const inQueueMins = queuedOn && s.queueStartAt ? Math.max(0, Math.round((Date.now() - s.queueStartAt) / 60000)) : 0;

      root.innerHTML = `
        <div class="vwalk ${s.walkDark ? "vwalk-dark" : ""}" aria-live="polite">
          ${renderSimDrawerHtml(isDisney)}
          <header class="vwalk-head">
            <h1>Modo No Parque</h1>
            <div class="vwalk-head-btns">
              ${!isSim ? `<button type="button" class="vwalk-exit" id="vwSimStart">🧪 Ensaio</button>` : ""}
              <button type="button" class="vwalk-exit" id="vwTheme">${s.walkDark ? "☀ Sol" : "🌙 Noite"}</button>
              <button type="button" class="vwalk-exit" id="vwExit">✕ Mapa</button>
            </div>
          </header>

          <section class="vwalk-box">
            <div class="vwalk-now-lbl">
              ${p?.isLightningLane ? "⚡ LIGHTNING LANE ABERTA:" : queuedOn ? `NA FILA (${inQueueMins} min):` : arrivedOn ? "VOCÊ CHEGOU:" : goingOn ? "LIVE WALK ATIVO:" : "AGORA:"}
            </div>
            <h2 class="vwalk-title">${esc(p?.name || "Revise o plano")}</h2>

            <div class="vwalk-bar wait">
              <span>${p?.isLightningLane ? "Fila LL" : "Fila"}</span>
              <b>${Number.isFinite(p?.waitMin) ? p.waitMin + " min" : "—"}</b>
            </div>
            <div class="vwalk-bar walk">
              <span>${goingOn ? `Faltam ${walkRemainingMeters} m` : arrivedOn ? "Chegou!" : "Caminhada"}</span>
              <b>${arrivedOn ? "0 min" : (goingOn ? walkEtaMin : (p?.walkMin ?? "—")) + " min"}</b>
            </div>
            <div class="vwalk-bar exp">
              <span>${p?.isLightningLane ? "Vence em" : "Experiência"}</span>
              <b>${p?.isLightningLane ? p.llMinsLeft + " min" : (p?.durationMin || 8) + " min"}</b>
            </div>

            ${(goingOn || arrivedOn) ? `
              <div class="vwalk-prog">
                <div class="vwalk-prog-track"><i style="width:${walkProgressPct}%"></i></div>
                <small>${arrivedOn ? "Entrada da atração alcançada — pode entrar na fila" : `Chegada prevista ${fmtMinutes(nowMin + walkEtaMin)} · ${walkRemainingMeters} m restantes`}</small>
              </div>` : ""}
          </section>

          ${alts.length ? `
          <div class="vwalk-alts" aria-label="Alternativas rápidas">
            ${alts.map(a => {
              const shortN = a.name.split(":")[0].replace(/^(Jurassic World|Harry Potter and the|Star Wars:|The Amazing Adventures of)\s*/i, "").slice(0, 14);
              const cls = (a.wait ?? 30) <= 30 ? "short" : "med";
              return `<button type="button" class="vwalk-alt ${cls}" data-vwpin="${esc(a.id)}" ${meta.canEdit ? "" : "disabled"}>
                <span>${esc(shortN)}</span><b>${a.wait ?? "?"} min</b>
              </button>`;
            }).join("")}
          </div>` : ""}

          <section class="vwalk-dir">
            <small>Deslocamento · ${esc(p?.land || parkName)}${others.length ? ` · 👥 ${others.length} no parque` : ""}${!meta.canEdit ? " · 🔒 Somente leitura" : ""}</small>
            <div class="vwalk-dir-main">
              <span>${arrivedOn ? "✓" : "➜"}</span>
              <span>${arrivedOn ? "Você está na entrada!" : esc(dirHint)}</span>
            </div>
            ${rag.cardTip ? `<div class="vwalk-dir-tip">💡 ${esc(rag.cardTip)}</div>` : ""}
          </section>

          <footer class="vwalk-footer">
            <button type="button" class="vwalk-btn-go ${(goingOn || arrivedOn) ? "active" : ""}" id="vwGo" ${meta.canEdit ? "" : "disabled"}>
              ${arrivedOn ? "📍 Chegamos" : goingOn ? `🚶 ${walkEtaMin} min` : "Estamos<br>indo"}
            </button>
            <button type="button" class="vwalk-btn-queue ${queuedOn ? "inqueue" : ""}" id="vwQueue" ${meta.canEdit ? "" : "disabled"}>
              ${queuedOn ? "✓ Terminamos" : "Entramos<br>na fila"}
            </button>
            <button type="button" class="vwalk-mic-wrap" id="vwChat" aria-label="Perguntar à Clara por texto">
              <span class="vwalk-mic-circle">💬</span>
              <small>Clara</small>
            </button>
          </footer>
        </div>
      `;

      bindSimDrawer(root, p);
      root.querySelector("#vwExit").onclick = () => { haptic(); stopWalkGps(); session.setLocalPref({ walkMode: false }); };
      root.querySelector("#vwTheme").onclick = () => { haptic(); session.setLocalPref({ walkDark: !s.walkDark }); };
      root.querySelector("#vwSimStart")?.addEventListener("click", () => { haptic(); sim.setActive(true, kb, parkName, tripPeople(), myUid); });
      root.querySelector("#vwChat").onclick = () => { haptic(); openConcierge(kbPark?.name || parkName); };
      root.querySelectorAll("[data-vwpin]").forEach(btn => {
        btn.onclick = () => {
          haptic(); stopWalkGps(); sim?.clearWalk?.(); realWalkMeters = null;
          session.patchShared({ pin: btn.dataset.vwpin, step: "idle" }, "trocou atração", { isSim });
        };
      });
      root.querySelector("#vwGo").onclick = () => {
        haptic(18);
        if (!p || !meta.canEdit) return;
        if (goingOn) {
          if (isSim) {
            const arr = sim.stepWalk(110);
            if (arr) session.patchShared({ step: "arrived" }, `chegou em ${p.name}`, { isSim: true });
          } else {
            stopWalkGps();
            session.patchShared({ step: "arrived" }, `chegou em ${p.name}`, { isSim: false });
          }
          return;
        }
        realWalkMeters = null;
        session.patchShared({ pin: p.id, step: "going" }, `indo para ${p.name}`, { isSim });
        if (isSim) sim.startWalk(kbPark, currentLand, p);
        else {
          const liveItem = matchLive(p.name);
          const fallbackCoords = PARK_GPS_ANCHORS[kbPark?.id]?.lands?.[p.land];
          startRealWalkGps(liveItem?.lat ?? fallbackCoords?.[0], liveItem?.lng ?? fallbackCoords?.[1], p.name, false);
        }
      };
      root.querySelector("#vwQueue").onclick = () => {
        haptic(22);
        if (!p || !meta.canEdit) return;
        stopWalkGps(); sim?.clearWalk?.();
        if (!queuedOn) {
          session.patchShared({ pin: p.id, step: "queued", queueStartAt: Date.now() }, `entrou na fila de ${p.name}`, { isSim });
          showToast("Boa fila! Toque novamente ao sair.");
        } else {
          const nextLLs = p.isLightningLane && p.llWindow
            ? (s.lightningLanes || []).map(ll => ll.id === p.llWindow.id ? { ...ll, used: true } : ll)
            : s.lightningLanes;
          realWalkMeters = null; avoid.clear(); previousId = null;
          session.patchShared({
            done: [...new Set([...s.done, p.id])],
            land: p.land || s.land,
            pin: null, step: "idle", crisis: null,
            lightningLanes: nextLLs,
          }, `concluiu ${p.name}`, { isSim });
          if (isSim) sim.advanceMinutes((p.waitMin || 20) + (p.durationMin || 8), kb);
          showToast("✓ Concluída! Próxima parada pronta.");
        }
      };
      return;
    }

    const waits = items.map(i => i.wait).filter(Number.isFinite);
    const avgW = waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 34;
    const crowdPct = Math.max(15, Math.min(95, Math.round((avgW / 80) * 100)));
    const wx = getWeatherOfDay?.(currentDay);
    const temp = wx ? Math.round(wx.max) : 24;

    const mapPins = [];
    const addPin = (it, forcePaused = false) => {
      if (!it || mapPins.some(x => x.id === it.id)) return;
      const kbId = it.kbRide?.id || findKbRide(kbPark, it.name)?.id;
      const coords = (kbId && mapPreset.rides[kbId]) || mapPreset.lands[it.land] || { x: 50, y: 40 };
      mapPins.push({
        ...it, x: coords.x, y: coords.y,
        isTarget: p && it.id === p.id,
        paused: forcePaused || (isRain && it.kbRide?.weatherSensitive) || it.status === "DOWN",
        covered: isRain && it.kbRide?.indoor,
      });
    };
    if (!s.showOnlyGroup) {
      if (p) addPin(p);
      if (isRain) items.filter(i => i.kbRide?.weatherSensitive).slice(0, 2).forEach(i => addPin(i, true));
      if (packet.backup) addPin(packet.backup);
      items.filter(i => !i.done && !i.skip).slice(0, 4).forEach(i => addPin(i));
    }
    const shownPins = mapPins.slice(0, 4);
    const baseMe = mapPreset.lands[currentLand] || mapPreset.me;
    const targetPin = shownPins.find(x => x.isTarget) || shownPins[0];
    const meCoords = (walkSim && targetPin) ? interpCoords(baseMe, targetPin, walkSim.progress) : baseMe;
    const routeD = (!s.showOnlyGroup && targetPin) ? buildCurvePath(meCoords, targetPin) : "";

    const groupPins = others.map((m, idx) => {
      const base = (m.land && mapPreset.lands[m.land]) || mapPreset.lands[kbPark?.lands?.[(idx + 1) % (kbPark?.lands?.length || 1)]] || { x: 50, y: 50 };
      const dx = (idx % 2 === 0 ? -3.5 : 3.5);
      const dy = (idx % 3 - 1) * 3.2;
      return { ...m, x: Math.max(10, Math.min(90, base.x + dx)), y: Math.max(12, Math.min(85, base.y + dy)) };
    });

    const pillLabel = isRain ? "⛈ PIVÔ CHUVA" : p?.isLightningLane ? "⚡ LL ATIVA" : s.crisis === "tired_group" ? "😮‍💨 PAUSA" : s.crisis === "hungry_now" ? "🍔 ALMOÇO" : isSim ? `🧪 ${sim.getNowText()}` : "MODO ATIVO";
    const ctaClass = (isRain || p?.isLightningLane) ? "vg-act-btn v16-cta-amber" : "vg-act-btn v16-cta";
    const ctaText = isRain ? "→ Aceitar Pivô" : p?.isLightningLane ? "⚡ Ir para LL" : "→ Iniciar Live Walk";

    root.innerHTML = `
      <div class="vg ${isRain ? "vg-rain" : ""}">
        ${renderSimDrawerHtml(isDisney)}
        <header class="vg-top">
          <div class="vg-top-row">
            <div>
              <div class="vg-brand">Voya • Agora · Parque</div>
              <div class="vg-subline">
                <select id="vgDay" aria-label="Dia da viagem">
                  ${(allDays?.length ? allDays : days).map(d => {
                    const pks = parkList(d);
                    const lbl = pks.length ? `🎢 ${pks.join(" + ")}` : `📍 ${d.city || "Cidade"}`;
                    return `<option value="${esc(d.id)}" ${d.id === currentDay.id ? "selected" : ""}>${esc(lbl)} · ${esc(shortDate(d.id))}</option>`;
                  }).join("")}
                </select>
              </div>
            </div>
            <div class="vg-top-pills">
              <button type="button" class="vg-walk-pill" id="vgWalkMode" title="Cartão tela cheia para caminhar">🚶 Modo Andar</button>
              ${!isSim ? `<button type="button" class="vg-icon" id="vgStartSim" title="Ensaio Live em Brasília">🧪</button>` : ""}
              <button type="button" class="vg-status-pill" id="vgToggle"><i></i>${pillLabel}</button>
            </div>
          </div>
          ${renderCloudBarHtml(meta)}
        </header>

        <section class="vg-map-stage">
          <img class="vg-map-img" src="${mapPreset.jpg}" alt="Mapa 3D do parque" onerror="this.onerror=null;this.src='${mapPreset.svg}'">
          <div class="vg-map-fade-top"></div>
          ${routeD ? `<svg class="vg-route-svg" viewBox="0 0 400 300" preserveAspectRatio="none">
            <path class="vg-route-glow" d="${routeD}"/>
            <path class="vg-route-line" d="${routeD}"/>
          </svg>` : ""}
          ${!s.showOnlyGroup ? `<div class="vg-me-dot" style="left:${meCoords.x}%;top:${meCoords.y}%" title="${esc(currentLand)}"></div>` : ""}

          ${shownPins.map(pin => {
            const shortName = pin.name.split(":")[0].replace(/^(Jurassic World|Harry Potter and the|Star Wars:|The Amazing Adventures of)\s*/i, "").slice(0, 22);
            const cls = "vg-pin" + (pin.isTarget ? " active" : "") + (pin.paused ? " paused" : pin.covered ? " covered" : "");
            return `<button type="button" class="${cls}" style="left:${pin.x}%;top:${pin.y}%" data-pin="${esc(pin.id)}">
              <b>${pin.isLightningLane ? "⚡ " : ""}${esc(shortName)}: ${pin.paused ? "Pausada" : (pin.waitMin ?? pin.wait ?? "?") + " min"}</b>
              ${pin.paused ? `<small>! Indisponível</small>` : pin.covered ? `<small>🏠 100% Coberta</small>` : ""}
              ${pin.isTarget && !pin.paused ? `<span class="vg-pin-tag">${pin.isLightningLane ? "⚡ Janela LL Aberta" : "✓ Recomendado Agora"}</span>` : ""}
            </button>`;
          }).join("")}

          ${groupPins.map(m => `
            <div class="v18-person-pin" style="left:${m.x}%;top:${m.y}%;--pc:${esc(m.color)}" title="${esc(m.name)} · ${esc(m.land || "")} · ${esc(m.freshness)}">
              <span class="v18-av">${esc((m.name || "?")[0].toUpperCase())}</span>
              <span class="v18-plbl"><b>${esc(m.name)}</b><small>${esc(m.freshness)}</small></span>
            </div>
          `).join("")}

          <button type="button" class="vg-gps-btn" style="bottom:94px" id="vgOnlyGrp" title="Mostrar só o grupo">${s.showOnlyGroup ? "🎢" : "👥"}</button>
          <button type="button" class="vg-gps-btn" id="vgOpenGps" title="Mapa GPS Real" aria-label="Mapa GPS Real">⌖</button>
          <div class="vg-map-fade-bot"></div>
        </section>

        <div class="vg-stack">
          <section class="vg-clara-card ${p?.isLightningLane ? "ll-glow" : ""}" id="vgClaraCard" aria-live="polite">
            <div class="vg-wave-row">
              <div class="vg-avatar">
                <img src="./assets/clara-avatar.jpg" alt="Clara, Guia IA" onerror="this.onerror=null;this.src='./assets/clara-avatar.svg'">
              </div>
              <div class="vg-who" style="flex:1">
                <b>Clara (Guia IA) · ${temp}°C · ${crowdPct}%${closingMin ? ` · Fecha ${fmtMinutes(closingMin)}` : ""}</b>
                <small>${rag.diag.remoteSelected.length ? "RAG Híbrido Ativo" : "RAG Tático Offline (0ms)"}${anchorMin ? ` · ⏰ ${esc(anchorLabel)} ${fmtMinutes(anchorMin)}` : ""}</small>
              </div>
            </div>

            <div class="vg-speech">“${esc(lastText)}”</div>

            <div class="vg-actions v18-text-actions">
              <button type="button" class="${ctaClass}" data-act="go">${ctaText}</button>
              <button type="button" class="vg-act-btn" data-act="other" ${meta.canEdit ? "" : "disabled"}>⇄ Trocar</button>
              <button type="button" class="vg-act-btn" data-act="chat">💬 Clara</button>
            </div>
          </section>

          ${packet.upcomingShow ? `
            <div class="v19-insight-banner show">
              <span>🎭 <b>${esc(packet.upcomingShow.name)}</b> às ${esc(packet.upcomingShow.timeText)} (em ${packet.upcomingShow.startsInMin} min)</span>
            </div>` : ""}

          ${packet.pacingHint ? `
            <div class="v19-insight-banner pacing">
              <span>💡 ${esc(packet.pacingHint.text)}</span>
              ${meta.canEdit ? `<button type="button" data-crisis="${esc(packet.pacingHint.crisisAction)}">Ativar</button>` : ""}
            </div>` : ""}

          ${orlandoParkId ? `
            <section class="v23-prof-strip ${parkProfile?.completed ? "ready" : "pending"}">
              <div class="v23-ps-tx">
                ${parkProfile?.completed
                  ? `<b>✨ ${canAnswerQuiz ? "Experiência do Grupo" : "Estratégia do Grupo"} · ${esc((parkProfile.strategy?.tags || []).slice(0, 3).join(" · "))}</b><small>${esc(parkProfile.strategy?.openingMove || "")}</small>`
                  : canAnswerQuiz
                    ? `<b>✨ Personalize o dia do grupo em ${esc(kbPark?.name || parkName)}</b><small>5–6 toques rápidos (35s) — só você responde e o grupo inteiro acompanha</small>`
                    : `<b>✨ Estratégia de ${esc(kbPark?.name || parkName)}</b><small>Aguardando o organizador responder (em grupo, apenas quem comprou responde)</small>`}
              </div>
              ${canAnswerQuiz
                ? `<button type="button" id="vgProfileBtn">${parkProfile?.completed ? "Ver / Editar" : "Personalizar"}</button>`
                : (parkProfile?.completed ? `<button type="button" id="vgProfileBtn">Ver estratégia</button>` : "")}
            </section>` : ""}

          <div class="vg-pills" aria-label="Atalhos de passes, crise e perfil">
            ${isDisney ? `<button type="button" class="vg-pill ll-pill ${activeLLCount || llPanelOpen ? "on" : ""}" id="vgLLBtn">⚡ Lightning Lane${activeLLCount ? " (" + activeLLCount + ")" : ""}</button>` : ""}
            <button type="button" class="vg-pill ${s.showOnlyGroup ? "on" : ""}" id="vgGrpPill">👥 Só o grupo${others.length ? " (" + others.length + ")" : ""}</button>
            <button type="button" class="vg-pill crisis ${isRain ? "on" : ""}" data-crisis="rain_storm" ${meta.canEdit ? "" : "disabled"}>⛈ Chuva</button>
            <button type="button" class="vg-pill crisis ${s.crisis === "tired_group" ? "on" : ""}" data-crisis="tired_group" ${meta.canEdit ? "" : "disabled"}>😮‍💨 Cansamos</button>
            <button type="button" class="vg-pill crisis ${s.crisis === "hungry_now" ? "on" : ""}" data-crisis="hungry_now" ${meta.canEdit ? "" : "disabled"}>🍔 Almoçar</button>
            <button type="button" class="vg-pill ${s.kids ? "on" : ""}" id="vgKids" ${meta.canEdit ? "" : "disabled"}>👶 Criança</button>
            ${!isDisney ? `<button type="button" class="vg-pill ${s.singleRider ? "on" : ""}" id="vgSingle" ${meta.canEdit ? "" : "disabled"}>⚡ Single Rider</button>` : ""}
            ${p && packet.status === "RECOMMEND" && meta.canEdit ? `<button type="button" class="vg-pill on" data-done-now>✓ Concluída</button>` : ""}
          </div>

          ${isDisney ? renderLLPanelHtml(s, nowMin, meta.canEdit) : ""}

          ${s.pin && p && meta.canEdit ? `
            <div class="v26-pin-undo">
              <span>📌 Rota fixada em <b>${esc(p.name)}</b></span>
              <button type="button" id="v26UndoPin">↺ Desfazer</button>
            </div>` : ""}

          ${packet.backup && p ? (() => {
            const b = packet.backup;
            const waitDiff = (Number.isFinite(b.waitMin) && Number.isFinite(p.waitMin)) ? (b.waitMin - p.waitMin) : null;
            const walkDiff = (Number.isFinite(b.walkMin) && Number.isFinite(p.walkMin)) ? (b.walkMin - p.walkMin) : null;
            const totalA = (p.waitMin ?? 25) + (p.walkMin ?? 5) + (p.durationMin ?? 8);
            const totalB = (b.waitMin ?? 25) + (b.walkMin ?? 5) + (b.durationMin ?? 8);
            const deltaChip = waitDiff !== null && waitDiff < 0
              ? `${waitDiff} min fila`
              : (walkDiff !== null && walkDiff < 0 ? `${walkDiff} min a pé` : (b.indoor ? "🏠 Coberto" : "Alternativa"));
            const fmtMargin = m => Number.isFinite(m) ? (m >= 0 ? `+${m} min folga` : `sem folga`) : "";
            return `
            <section class="vg-planb v26-planb ${planBOpen ? "open" : ""}">
              <div class="v26-pb-head">
                <div class="v26-pb-meta">
                  <b>Plano B <span class="vg-planb-tag">${esc(deltaChip)}</span></b>
                  <small>${esc(b.name)} · ${b.waitMin ?? "?"} min fila · ${b.walkMin ?? "?"} min a pé</small>
                </div>
                <button type="button" class="v26-pb-tog" id="v26TogglePlanB" aria-expanded="${planBOpen}">${planBOpen ? "Fechar ▴" : "Comparar ▾"}</button>
              </div>
              ${planBOpen ? `
                <div class="v26-cmp-grid" aria-label="Comparação entre opção atual e Plano B">
                  <div class="v26-cmp-col cur">
                    <span class="v26-cmp-k">Atual</span>
                    <b>${esc(p.name)}</b>
                    <small class="v26-cmp-land">${esc(p.land || parkName)}</small>
                    <div class="v26-cmp-kv"><span>Fila</span><strong>${Number.isFinite(p.waitMin) ? p.waitMin + " min" : "—"}</strong></div>
                    <div class="v26-cmp-kv"><span>Caminhada</span><strong>${Number.isFinite(p.walkMin) ? p.walkMin + " min" : "—"}</strong></div>
                    <div class="v26-cmp-kv"><span>Saída est.</span><strong>${esc(p.finishTime || "—")}</strong></div>
                    ${Number.isFinite(p.marginToAnchorMin) ? `<div class="v26-cmp-kv"><span>Antes reserva</span><strong>${esc(fmtMargin(p.marginToAnchorMin))}</strong></div>` : ""}
                  </div>
                  <div class="v26-cmp-col alt">
                    <span class="v26-cmp-k">Plano B${b.indoor ? " · 🏠" : ""}</span>
                    <b>${esc(b.name)}</b>
                    <small class="v26-cmp-land">${esc(b.land || parkName)}</small>
                    <div class="v26-cmp-kv ${waitDiff !== null && waitDiff < 0 ? "win" : ""}"><span>Fila</span><strong>${Number.isFinite(b.waitMin) ? b.waitMin + " min" : "—"}</strong></div>
                    <div class="v26-cmp-kv ${walkDiff !== null && walkDiff < 0 ? "win" : ""}"><span>Caminhada</span><strong>${Number.isFinite(b.walkMin) ? b.walkMin + " min" : "—"}</strong></div>
                    <div class="v26-cmp-kv ${totalB < totalA ? "win" : ""}"><span>Saída est.</span><strong>${esc(b.finishTime || "—")}</strong></div>
                    ${Number.isFinite(b.marginToAnchorMin) ? `<div class="v26-cmp-kv ${Number.isFinite(p.marginToAnchorMin) && b.marginToAnchorMin > p.marginToAnchorMin ? "win" : ""}"><span>Antes reserva</span><strong>${esc(fmtMargin(b.marginToAnchorMin))}</strong></div>` : ""}
                  </div>
                </div>
                <div class="v26-cmp-acts">
                  <button type="button" class="v26-use-pb" data-use-planb="${esc(b.id)}" ${meta.canEdit ? "" : "disabled"}>✓ Usar Plano B</button>
                  <button type="button" class="v26-keep-cur" id="v26KeepCur">Manter atual</button>
                </div>` : ""}
            </section>`;
          })() : ""}

          <details class="vg-drawer">
            <summary><span>🧠 Raciocínio da Clara (Engine 3.0 + RAG)</span><span>▾</span></summary>
            <ul style="margin:8px 0 0;padding-left:18px;display:grid;gap:4px">
              ${packet.reasons.map(r => `<li>${esc(r)}</li>`).join("")}
              ${rag.local.tips.map(t => `<li><b>RAG Local:</b> ${esc(t)}</li>`).join("")}
              ${rag.remoteMatches.map(m => `<li><b>Acervo Voya (${Math.round(m.score * 100)}%):</b> ${esc(m.text)}</li>`).join("")}
            </ul>
            <div class="vg-tags">${packet.ragTags.map(t => `<span>#${esc(t)}</span>`).join("")}</div>
          </details>

          <details class="vg-drawer">
            <summary><span>📋 Roteiro do parque (${s.done.length}/${sourceRows.length} feitas)</span><span>▾</span></summary>
            <div style="margin-top:8px">
              ${sourceRows.map(r => {
                const done = s.done.includes(r.id), skip = s.skip.includes(r.id);
                return `<div class="vg-plan-item ${done ? "done" : ""}">
                  <div><b>${done ? "✓ " : skip ? "– " : ""}${esc(r.txt)}</b></div>
                  ${meta.canEdit ? `<button type="button" data-toggle="${esc(r.id)}">${done ? "Desfazer" : skip ? "Incluir" : "Pular"}</button>` : ""}
                </div>`;
              }).join("")}
            </div>
            <div class="vg-tools">
              <button type="button" class="vg-tool" id="vgChatBtn">💬 Park Strategist</button>
              <button type="button" class="vg-tool" id="vgSimBtn2">🧪 ${isSim ? "Desligar Ensaio" : "Ensaio Live"}</button>
              <button type="button" class="vg-tool" id="vgLabBtn">⚙ Park Lab</button>
              <button type="button" class="vg-tool" id="vgGpsBtn2">🗺 GPS Real</button>
            </div>
          </details>
        </div>
      </div>
      <section id="pxMapOverlay" hidden><div class="pxMapTop"><b>Mapa GPS do parque</b><button id="pxMapClose">Fechar ×</button></div><div id="pxMap"></div></section>
    `;

    bindSimDrawer(root, p);
    root.querySelector("#vgDay").onchange = e => onSelectDay(e.target.value);
    root.querySelector("#vgWalkMode").onclick = () => { haptic(); session.setLocalPref({ walkMode: true }); };
    root.querySelector("#vgProfileBtn")?.addEventListener("click", () => {
      haptic();
      if (!orlandoParkId) return;
      if (!canAnswerQuiz && !parkProfile?.completed) return;
      openParkQuizModal({
        parkId: orlandoParkId,
        existingProfile: parkProfile,
        carryover: canAnswerQuiz ? findResortCarryover(tripId, orlandoParkId) : null,
        tripId, uid: myUid, meName, readOnly: !canAnswerQuiz, db, fs,
        onComplete: prof => {
          parkProfile = prof;
          showToast("✨ Estratégia aplicada para todo o grupo!");
          render();
        },
        onSkip: prof => { parkProfile = prof; render(); },
      });
    });
    root.querySelector("#vgStartSim")?.addEventListener("click", () => { haptic(); sim.setActive(true, kb, parkName, tripPeople(), myUid); });
    root.querySelector("#vgSimBtn2").onclick = () => { haptic(); sim.setActive(!isSim, kb, parkName, tripPeople(), myUid); };
    root.querySelector("#vgOnlyGrp").onclick = () => { haptic(); session.setLocalPref({ showOnlyGroup: !s.showOnlyGroup }); };
    root.querySelector("#vgGrpPill").onclick = () => { haptic(); session.setLocalPref({ showOnlyGroup: !s.showOnlyGroup }); };
    root.querySelector("#v19ToggleLock")?.addEventListener("click", () => {
      haptic();
      const nextLock = !s.leaderOnly;
      session.patchShared({ leaderOnly: nextLock }, nextLock ? "ativou trava de organizador" : "liberou edição para o grupo", { isSim: false });
      showToast(nextLock ? "🔒 Trava ativa: só você edita a sessão" : "🔓 Edição liberada para todo o grupo");
    });
    root.querySelector("#vgLLBtn")?.addEventListener("click", () => { haptic(); llPanelOpen = !llPanelOpen; render(); });
    root.querySelector("#v19CloseLL")?.addEventListener("click", () => { llPanelOpen = false; render(); });
    root.querySelector("#v19LLStart")?.addEventListener("change", e => {
      const endInp = root.querySelector("#v19LLEnd");
      if (endInp && e.target.value) endInp.value = addMinutesHHMM(e.target.value, 60);
    });
    root.querySelector("#v19LLAdd")?.addEventListener("click", () => {
      haptic(16);
      const rideName = root.querySelector("#v19LLRide")?.value;
      const startMin = parseHHMM(root.querySelector("#v19LLStart")?.value);
      const endMin = parseHHMM(root.querySelector("#v19LLEnd")?.value);
      const type = root.querySelector("#v19LLType")?.value || "multi";
      if (!rideName || !Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin <= startMin) {
        return showToast("Confira a atração e os horários da Lightning Lane.");
      }
      const ll = { id: "ll-" + Date.now().toString(36), rideName, startMin, endMin, type, used: false };
      session.patchShared({ lightningLanes: [...(s.lightningLanes || []), ll], pin: null }, `adicionou LL de ${rideName}`, { isSim });
      showToast(`⚡ Lightning Lane salva: ${rideName}`);
    });
    root.querySelectorAll("[data-lluse]").forEach(btn => {
      btn.onclick = () => {
        haptic(16);
        const id = btn.dataset.lluse;
        const nextLLs = (s.lightningLanes || []).map(ll => ll.id === id ? { ...ll, used: true } : ll);
        session.patchShared({ lightningLanes: nextLLs }, "usou Lightning Lane", { isSim });
      };
    });
    root.querySelectorAll("[data-lldel]").forEach(btn => {
      btn.onclick = () => {
        haptic();
        const id = btn.dataset.lldel;
        const nextLLs = (s.lightningLanes || []).filter(ll => ll.id !== id);
        session.patchShared({ lightningLanes: nextLLs }, "removeu Lightning Lane", { isSim });
      };
    });

    root.querySelector("#vgToggle").onclick = () => {
      haptic();
      if (s.crisis) session.patchShared({ crisis: null }, "encerrou alerta", { isSim });
      else if (!isSim) refreshLive();
    };
    root.querySelector("#vgOpenGps").onclick = () => openMapOverlay(root, currentDay, lastPacket?.primary?.name || "");
    root.querySelector("#vgGpsBtn2").onclick = () => openMapOverlay(root, currentDay, lastPacket?.primary?.name || "");
    root.querySelector("#vgChatBtn").onclick = () => openConcierge(kbPark?.name || parkName);
    root.querySelector("#vgLabBtn").onclick = () => openLab();
    root.querySelector("#vgKids")?.addEventListener("click", () => { haptic(); session.patchShared({ kids: !s.kids }, "ajustou perfil criança", { isSim }); });
    root.querySelector("#vgSingle")?.addEventListener("click", () => { haptic(); session.patchShared({ singleRider: !s.singleRider }, "ajustou Single Rider", { isSim }); });
    root.querySelector("[data-done-now]")?.addEventListener("click", () => {
      haptic(18);
      if (!lastPacket?.primary) return;
      const pr = lastPacket.primary;
      const nextLLs = pr.isLightningLane && pr.llWindow
        ? (s.lightningLanes || []).map(ll => ll.id === pr.llWindow.id ? { ...ll, used: true } : ll)
        : s.lightningLanes;
      avoid.clear(); previousId = null;
      session.patchShared({
        done: [...new Set([...s.done, pr.id])],
        land: pr.land || s.land,
        pin: null, step: "idle", crisis: null,
        lightningLanes: nextLLs,
      }, `concluiu ${pr.name}`, { isSim });
      if (isSim) sim.advanceMinutes((pr.waitMin || 20) + (pr.durationMin || 8), kb);
      showToast("Concluída: " + pr.name);
    });
    root.querySelectorAll("[data-crisis]").forEach(btn => {
      btn.onclick = () => {
        haptic();
        const nextC = s.crisis === btn.dataset.crisis ? null : btn.dataset.crisis;
        session.patchShared({ crisis: nextC, pin: null }, nextC ? "ativou pivô" : "encerrou pivô", { isSim });
      };
    });
    root.querySelector("#v26TogglePlanB")?.addEventListener("click", () => {
      haptic();
      planBOpen = !planBOpen;
      render();
    });
    root.querySelector("#v26KeepCur")?.addEventListener("click", () => {
      haptic(8);
      planBOpen = false;
      render();
    });
    root.querySelector("[data-use-planb]")?.addEventListener("click", e => {
      haptic(16);
      const bid = e.currentTarget.dataset.usePlanb;
      if (!bid || !meta.canEdit) return;
      planBOpen = false;
      session.patchShared({ active: true, pin: bid, step: "idle" }, "trocou para Plano B", { isSim });
      showToast("⇄ Trocado para o Plano B (use Desfazer para voltar)");
    });
    root.querySelector("#v26UndoPin")?.addEventListener("click", () => {
      haptic(12);
      avoid.clear();
      previousId = null;
      session.patchShared({ pin: null, step: "idle" }, "voltou para sugestão da Clara", { isSim });
      showToast("↺ Voltando à sugestão principal da Clara");
    });
    root.querySelectorAll("[data-pin]").forEach(btn => {
      btn.onclick = () => {
        haptic();
        planBOpen = false;
        session.patchShared({ active: true, pin: btn.dataset.pin, step: "idle" }, "fixou destino", { isSim });
      };
    });
    root.querySelectorAll("[data-toggle]").forEach(btn => {
      btn.onclick = () => {
        haptic();
        const id = btn.dataset.toggle;
        let done = [...s.done], skip = [...s.skip];
        if (done.includes(id)) done = done.filter(x => x !== id);
        else if (skip.includes(id)) skip = skip.filter(x => x !== id);
        else skip.push(id);
        session.patchShared({ done, skip, pin: s.pin === id ? null : s.pin }, "atualizou lista do dia", { isSim });
      };
    });
    root.querySelector("#vgClaraCard").onclick = e => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      haptic();
      if (act === "chat") openConcierge(kbPark?.name || parkName);
      else if (act === "other") {
        if (!meta.canEdit) return showToast("🔒 Somente o organizador pode trocar a rota agora.");
        if (lastPacket?.primary) avoid.add(lastPacket.primary.id);
        previousId = null; sim?.clearWalk?.();
        session.patchShared({ pin: null, step: "idle" }, "pediu nova opção", { isSim });
        showToast("Clara recalculou uma nova opção");
      } else if (act === "go" && lastPacket?.primary) {
        session.setLocalPref({ walkMode: true });
        if (meta.canEdit) {
          session.patchShared({ pin: lastPacket.primary.id, step: "going" }, `indo para ${lastPacket.primary.name}`, { isSim });
          if (isSim) sim.startWalk(kbPark, currentLand, lastPacket.primary);
          else {
            const liveItem = matchLive(lastPacket.primary.name);
            const fallbackCoords = PARK_GPS_ANCHORS[kbPark?.id]?.lands?.[lastPacket.primary.land];
            startRealWalkGps(liveItem?.lat ?? fallbackCoords?.[0], liveItem?.lng ?? fallbackCoords?.[1], lastPacket.primary.name, false);
          }
        }
      }
    };
  }

  async function refreshLive() {
    if (busy || !alive() || sim?.isActive?.()) return;
    busy = true;
    try {
      const [rowsLive, closeM] = await Promise.all([
        liveOf(parkName).catch(() => []),
        getClosingMin?.(parkName, currentDay.id).catch(() => null),
      ]);
      if (!alive()) return;
      live = rowsLive || [];
      if (Number.isFinite(closeM)) realClosingMin = closeM;
      fetched = Date.now();
      render();
    } catch {
      if (alive()) render();
    } finally {
      busy = false;
    }
  }

  render();
  if (isToday() && !sim?.isActive?.()) refreshLive();

  if (orlandoParkId && !quizAutoPrompted) {
    quizAutoPrompted = true;
    unsubProfile = subscribeParkProfileCloud({
      db, fs, tripId, parkId: orlandoParkId,
      onUpdate: prof => {
        if (!alive()) return;
        parkProfile = prof;
        render();
      },
    });
    loadParkProfileCloud({ db, fs, tripId, parkId: orlandoParkId }).then(cloudProf => {
      if (!alive()) return;
      if (cloudProf) {
        parkProfile = cloudProf;
        render();
      }
      // Em grupo, SOMENTE o organizador/comprador recebe o questionário para responder
      if (canAnswerQuiz && (!parkProfile || (!parkProfile.completed && !parkProfile.skipped))) {
        openParkQuizModal({
          parkId: orlandoParkId,
          existingProfile: parkProfile,
          carryover: findResortCarryover(tripId, orlandoParkId),
          tripId, uid: myUid, meName, readOnly: false, db, fs,
          onComplete: prof => {
            parkProfile = prof;
            showToast("✨ Estratégia aplicada para todo o grupo!");
            render();
          },
          onSkip: prof => {
            parkProfile = prof;
            render();
          },
        });
      }
    });
  }
  else if (!sim?.isActive?.() && getClosingMin) {
    getClosingMin(parkName, currentDay.id).then(m => { if (alive() && Number.isFinite(m)) { realClosingMin = m; render(); } }).catch(() => {});
  }
}
