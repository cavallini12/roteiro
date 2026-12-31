/* =========================================================
   VOYA • AGORA NO PARQUE v27.0.0
   Decisão em 5 segundos:
   1. Para onde vamos agora? (atração como título + região)
   2. Quanto tempo vamos gastar? (caminhada, fila honesta, saída prevista)
   3. Compromete nossa próxima reserva? (relógio de compromisso + folga)
   - Zero dados fabricados (distingue Ao vivo / Estimativa / Sem dados)
   - Mapa sob demanda (nunca usa ilustração de parque errado)
   - Máquina de estados linear na caminhada (1 botão principal por etapa)
   - Comparador Plano B orientado à economia de tempo + Desfazer real (prevPin)
   - Painel "Mudar planos" + Ajustes do parque (Ensaio/Lab/Trava/Perfil)
   ========================================================= */
import {
  evaluateParkDecision, findKbPark, findKbRide, normParkText, classifyParkActivity,
  walkMinutes, typicalWaitForHour, fmtMinutes, parseHHMM, isDisneyPark, extractNextAgendaAnchor,
} from "./park-engine.js";
import { loadParkKB, queryHybridRag, buildHumanGuideSpeech } from "./park-rag.js";
import { PARK_GPS_ANCHORS, haversineMeters, freshnessLabel } from "./group-presence.js";
import {
  detectOrlandoParkId, loadParkProfileLocal, loadParkProfileCloud,
  subscribeParkProfileCloud, findResortCarryover, openParkQuizModal, closeParkQuizModal,
} from "./park-quiz.js";
import { openPremiumParkMap, closePremiumParkMap } from "./park-map.js";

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

function buildComparisonInsight(cur, alt, anchorInfo) {
  if (!cur || !alt) return "";
  const lines = [];
  if (Number.isFinite(cur.totalMin) && Number.isFinite(alt.totalMin)) {
    const diffTotal = alt.totalMin - cur.totalMin;
    if (diffTotal <= -5) {
      lines.push(`Economize ${Math.abs(diffTotal)} min no tempo total escolhendo ${alt.name}.`);
    } else if (diffTotal >= 5) {
      lines.push(`${alt.name} leva cerca de ${diffTotal} min a mais no total.`);
    }
  }
  if (anchorInfo && Number.isFinite(alt.marginToAnchorMin)) {
    if (alt.marginToAnchorMin < 10) {
      lines.push(`Atenção: esta troca deixa apenas ${Math.max(0, alt.marginToAnchorMin)} min de margem antes de ${anchorInfo.label}.`);
    } else if (Number.isFinite(cur.marginToAnchorMin)) {
      const diffM = alt.marginToAnchorMin - cur.marginToAnchorMin;
      if (diffM >= 5) lines.push(`Você chega ${diffM} min mais cedo e fica com ${alt.marginToAnchorMin} min de folga antes de ${anchorInfo.label}.`);
      else if (diffM <= -5) lines.push(`Você chega ${Math.abs(diffM)} min mais tarde e ainda mantém ${alt.marginToAnchorMin} min de folga.`);
    } else {
      lines.push(`Ainda mantém ${alt.marginToAnchorMin} min de folga antes de ${anchorInfo.label}.`);
    }
  } else if (alt.indoor && !cur.indoor) {
    lines.push("Opção coberta e climatizada.");
  }
  if (!lines.length) {
    lines.push(alt.waitSource === "unknown"
      ? "Tempo de fila do Plano B ainda sem confirmação — vale conferir na placa."
      : `Boa alternativa em ${alt.land || "outra área do parque"}.`);
  }
  return lines.slice(0, 2).join(" ");
}

export function mountParkLive(ctx) {
  const {
    root, days, allDays, currentDay, parkName, parkNames = [], selectedParkIndex = 0,
    savedPlan = [], classicPlan = [], storageKey, prefs,
    liveOf, loadParkMapData, loadMapLibre, mapStyles, getWeatherOfDay, getClosingMin, openMapOverlay, openConcierge, openLab,
    onSelectDay, onSelectPark, onOpenRoteiro,
    getToken, onUsage, setParkContext, showToast, shortDate, parkList, butlerSvg,
    presence, sim, session, tripPeople, myUid, db, fs, tripId, tripOwner, user, meName,
  } = ctx;

  session?.attach({
    db, fs, tripId, dayId: currentDay.id, parkName,
    user, tripOwner, meName, storageKey, showToast,
  });

  let kb = null, kbPark = null, live = [], fetched = 0, busy = false;
  let realClosingMin = null;
  let llPanelOpen = false, planBOpen = false, changePlansOpen = false, settingsOpen = false;
  let lastPacket = null, lastText = "", previousId = null;
  let realWalkMeters = null, walkWatchId = null;

  const orlandoParkId = detectOrlandoParkId(parkName);
  const canAnswerQuiz = !tripOwner || !myUid || myUid === tripOwner;
  let parkProfile = orlandoParkId ? loadParkProfileLocal(tripId, orlandoParkId) : null;
  let quizAutoPrompted = false;
  let unsubProfile = null;
  const avoid = new Set();
  const epoch = Symbol("vg27");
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
          showToast(`Você chegou em ${targetName}`);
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

  /**
   * Monta lista limpa SOMENTE de atrações reais:
   * 1. Atrações colocadas pelo grupo na agenda real do dia (excluindo refeições/reservas com horário)
   * 2. Ou plano salvo no parque (filtrado para atrações reais)
   * 3. Ou catálogo oficial de atrações do parque no KB / classicPlan limpo
   */
  function buildRideRows(activeKbPark, isSim) {
    if (isSim && activeKbPark?.rides?.length) {
      return activeKbPark.rides.map(r => ({ id: r.id, txt: r.name, priority: !!r.priorityDefault }));
    }
    const seen = new Set();
    const out = [];
    const pushRide = (txt, extra = {}) => {
      const clean = String(txt || "").trim();
      if (!clean) return;
      const kind = classifyParkActivity(clean, activeKbPark);
      if (kind !== "ride") return;
      const key = normParkText(clean);
      if (!key || seen.has(key)) return;
      seen.add(key);
      out.push({ txt: clean, id: key + "-" + out.length, priority: !!extra.priority, doneFromAgenda: !!extra.done });
    };

    // 1. Atrações reais digitadas na agenda do dia (sem horário fixo de reserva)
    for (const item of (currentDay.agenda || [])) {
      if (!item?.txt) continue;
      if (item.t && /^\d{1,2}:\d{2}$/.test(String(item.t).trim())) continue; // compromissos com horário viram âncora
      pushRide(item.txt, { priority: true, done: !!item.done });
    }
    // 2. Plano salvo do parque (se houver)
    for (const item of savedPlan) {
      pushRide(item?.txt, { priority: !!item?.priority });
    }
    // 3. Se o grupo não listou atrações específicas, carrega catálogo real do parque
    if (out.length < 3) {
      if (activeKbPark?.rides?.length) {
        for (const r of activeKbPark.rides) pushRide(r.name, { priority: !!r.priorityDefault });
      } else {
        for (const txt of classicPlan) pushRide(txt);
      }
    }
    return out;
  }

  function renderSimDrawerHtml(isDisney) {
    if (!sim?.isActive?.()) return "";
    const ws = sim.getWalkSim();
    return `
      <section class="v18-sim-bar" aria-label="Controles do modo ensaio">
        <div class="v18-sim-top">
          <span><b>Modo ensaio</b> · ${esc(sim.getNowText())} · ${esc(kbPark?.name || parkName)}</span>
          <button type="button" class="v18-sim-x" id="v18SimOff">Sair</button>
        </div>
        ${sim.getBanner() ? `<div class="v18-sim-msg">${esc(sim.getBanner())}</div>` : ""}
        <div class="v18-sim-btns">
          <button type="button" id="v18SimClock">${sim.isClockRunning() ? "Pausar relógio" : "Iniciar relógio"}</button>
          <button type="button" id="v18SimPlus15">+15 min</button>
          ${isDisney ? `<button type="button" class="ll-sim" id="v18SimLL">Simular LL</button>` : ""}
          <button type="button" id="v18SimDrop">Fila -50%</button>
          <button type="button" id="v18SimDown">Parar atração</button>
          <button type="button" id="v18SimRain">Chuva</button>
          <button type="button" id="v18SimGrp">Mover grupo</button>
          ${ws && !ws.arrived ? `<button type="button" class="walk-step" id="v18SimStep">Andar +1 min</button>` : ""}
          <button type="button" id="v18SimReset">Reiniciar</button>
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

  function renderLLPanelHtml(s, nowMin, canEdit) {
    if (!llPanelOpen) return "";
    const lls = s.lightningLanes || [];
    const rideOptions = (kbPark?.rides || []).map(r => r.name);
    const defStart = fmtMinutes(Math.min(1320, nowMin + 25));
    const defEnd = addMinutesHHMM(defStart, 60);
    return `
      <section class="v27-panel v19-ll-panel" aria-label="Suas Lightning Lanes">
        <div class="v27-panel-head">
          <b>Lightning Lanes do grupo</b>
          <button type="button" class="v27-x" id="v19CloseLL" aria-label="Fechar">✕</button>
        </div>
        ${lls.length ? `
          <div class="v19-ll-list">
            ${lls.map(ll => {
              const expired = !ll.used && ll.endMin <= nowMin;
              const activeNow = !ll.used && ll.startMin <= nowMin + 10 && ll.endMin > nowMin;
              return `<div class="v19-ll-item ${ll.used ? "used" : activeNow ? "active" : expired ? "exp" : ""}">
                <div>
                  <b>${esc(ll.rideName)} <span class="v19-ll-tag">${ll.type === "single" ? "Single" : "Multi"}</span></b>
                  <small>${fmtMinutes(ll.startMin)}–${fmtMinutes(ll.endMin)} · ${ll.used ? "Usada" : activeNow ? "Janela aberta" : expired ? "Expirada" : "Agendada"}</small>
                </div>
                ${canEdit ? `<div class="v19-ll-acts">
                  ${!ll.used && !expired ? `<button type="button" data-lluse="${esc(ll.id)}">✓</button>` : ""}
                  <button type="button" data-lldel="${esc(ll.id)}">✕</button>
                </div>` : ""}
              </div>`;
            }).join("")}
          </div>` : `<p class="v27-muted">Nenhuma Lightning Lane registrada neste dia.</p>`}
        ${canEdit ? `
          <div class="v19-ll-form">
            <select id="v19LLRide" aria-label="Atração da Lightning Lane">
              ${rideOptions.map(rn => `<option value="${esc(rn)}">${esc(rn)}</option>`).join("")}
            </select>
            <div class="v19-ll-row">
              <label>Início<input type="time" id="v19LLStart" value="${defStart}"></label>
              <label>Fim<input type="time" id="v19LLEnd" value="${defEnd}"></label>
              <label>Tipo<select id="v19LLType"><option value="multi">Multi</option><option value="single">Single</option></select></label>
            </div>
            <button type="button" class="v27-btn-pri sm" id="v19LLAdd">+ Salvar janela</button>
          </div>` : ""}
      </section>
    `;
  }

  function renderChangePlansModalHtml(s, isDisney, canEdit, primaryRide) {
    if (!changePlansOpen) return "";
    const activeCrisis = s.crisis;
    const opts = [
      { id: "rain_storm", ico: "🌧", title: "Está chovendo", desc: "Filtra atrações abertas e prioriza ambientes cobertos.", active: activeCrisis === "rain_storm" },
      { id: "tired_group", ico: "😮‍💨", title: "Estamos cansados", desc: "Prioriza experiências sentadas, curtas e climatizadas.", active: activeCrisis === "tired_group" },
      { id: "hungry_now", ico: "🍽", title: "Queremos comer", desc: "Mostra uma opção rápida com Mobile Order na sua área.", active: activeCrisis === "hungry_now" },
      ...(primaryRide ? [{ id: "ride_closed", ico: "🚫", title: `${primaryRide.name} fechou`, desc: "Pula esta atração agora e calcula o próximo melhor encaixe.", active: false }] : []),
    ];
    return `
      <div class="v27-sheet-bd" id="v27PlansBd" role="dialog" aria-modal="true" aria-label="Mudar planos">
        <div class="v27-sheet">
          <div class="v27-sheet-head">
            <div>
              <h3>Mudar planos</h3>
              <small>O Concierge recalcula o roteiro na hora respeitando sua próxima reserva</small>
            </div>
            <button type="button" class="v27-x" data-close-plans aria-label="Fechar">✕</button>
          </div>

          <div class="v27-sheet-list">
            ${opts.map(o => `
              <button type="button" class="v27-sheet-opt ${o.active ? "on" : ""}" data-plan-act="${esc(o.id)}" ${canEdit ? "" : "disabled"}>
                <span class="v27-so-ic">${o.ico}</span>
                <span class="v27-so-tx"><b>${esc(o.title)}</b><small>${esc(o.desc)}</small></span>
                <span class="v27-so-st">${o.active ? "Ativo" : "›"}</span>
              </button>`).join("")}
          </div>

          <div class="v27-sheet-toggles">
            <div class="v312-plan-height">
              <span>👶 Altura de crianças</span>
              <select id="v27PlanHeight" ${canEdit ? "" : "disabled"} aria-label="Altura máxima para filtro infantil">
                ${[0, 97, 102, 107, 112, 122, 130].map(h => {
                  const effH = Number(s.minChildHeightCm) || (s.kids ? 120 : 0);
                  const sel = (h === 0 && effH === 0) || (h === effH) || (h === 122 && effH === 120);
                  return `<option value="${h}" ${sel ? "selected" : ""}>${h === 0 ? "Sem restrição" : `Até ${h} cm`}</option>`;
                }).join("")}
              </select>
            </div>
            ${!isDisney ? `
              <button type="button" class="v27-tog-pill ${s.singleRider ? "on" : ""}" id="v27PlanSingle" ${canEdit ? "" : "disabled"}>
                ⚡ Aceitar Single Rider ${s.singleRider ? "· Ativo" : ""}
              </button>` : ""}
            <button type="button" class="v27-tog-pill" id="v27PlanGroup">
              👥 Encontrar o grupo no mapa
            </button>
          </div>

          ${activeCrisis && canEdit ? `
            <button type="button" class="v27-btn-sec full" id="v27ClearCrisis">Voltar ao plano normal</button>` : ""}
        </div>
      </div>
    `;
  }

  function renderSettingsModalHtml(s, meta, isSim) {
    if (!settingsOpen) return "";
    return `
      <div class="v27-sheet-bd" id="v27SettingsBd" role="dialog" aria-modal="true" aria-label="Ajustes do parque">
        <div class="v27-sheet">
          <div class="v27-sheet-head">
            <div>
              <h3>Ajustes do parque</h3>
              <small>${meta.synced ? "Sincronizado com o grupo" : "Usando cache local"}</small>
            </div>
            <button type="button" class="v27-x" data-close-settings aria-label="Fechar">✕</button>
          </div>
          <div class="v27-sheet-list">
            ${orlandoParkId && (canAnswerQuiz || parkProfile?.completed) ? `
              <button type="button" class="v27-sheet-opt" id="v27SetQuiz">
                <span class="v27-so-ic">✨</span>
                <span class="v27-so-tx">
                  <b>${parkProfile?.completed ? (canAnswerQuiz ? "Ver ou editar estratégia do grupo" : "Ver estratégia do grupo") : "Personalizar estratégia do parque"}</b>
                  <small>${parkProfile?.completed ? esc((parkProfile.strategy?.tags || []).slice(0, 3).join(" · ")) : "5–6 escolhas rápidas para calibrar o Concierge"}</small>
                </span>
                <span class="v27-so-st">›</span>
              </button>` : ""}

            ${meta.isOwner ? `
              <button type="button" class="v27-sheet-opt ${s.leaderOnly ? "on" : ""}" id="v27SetLock">
                <span class="v27-so-ic">${s.leaderOnly ? "🔒" : "🔓"}</span>
                <span class="v27-so-tx">
                  <b>${s.leaderOnly ? "Só organizador edita" : "Todos do grupo editam"}</b>
                  <small>Toque para alternar quem pode avançar atrações e mudar planos</small>
                </span>
                <span class="v27-so-st">${s.leaderOnly ? "Ativo" : "Livre"}</span>
              </button>` : ""}

            <button type="button" class="v27-sheet-opt ${isSim ? "on" : ""}" id="v27SetSim">
              <span class="v27-so-ic">🧪</span>
              <span class="v27-so-tx">
                <b>${isSim ? "Desligar modo ensaio" : "Testar no modo ensaio"}</b>
                <small>Simula filas, chuva, caminhada e Lightning Lane sem alterar dados reais</small>
              </span>
              <span class="v27-so-st">${isSim ? "Ativo" : "›"}</span>
            </button>

            <button type="button" class="v27-sheet-opt" id="v27SetLab">
              <span class="v27-so-ic">⚙</span>
              <span class="v27-so-tx">
                <b>Laboratório técnico</b>
                <small>Visão avançada de diagnóstico do roteiro</small>
              </span>
              <span class="v27-so-st">›</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  async function render() {
    if (!alive()) {
      unsubSim?.(); unsubPres?.(); unsubSess?.(); unsubProfile?.(); stopWalkGps(); closeParkQuizModal(); closePremiumParkMap();
      return;
    }

    if (!kb) { kb = await loadParkKB(); if (!alive()) return; }
    const isSim = !!sim?.isActive?.();
    if (isSim) kbPark = sim.initForPark(kb, parkName, tripPeople(), myUid);
    else kbPark = findKbPark(kb, parkName);

    const s = session.getState(isSim);
    const meta = session.getMeta(isSim);
    const isDisney = isDisneyPark(kbPark, parkName);

    // P0: NUNCA usar Islands of Adventure como fallback para parques sem arte
    const mapPreset = (kbPark?.id && MAP_PRESETS[kbPark.id]) ? MAP_PRESETS[kbPark.id] : null;

    const currentLand = s.land || kbPark?.lands?.[0] || null;
    const nowMin = isSim ? sim.getNowMin() : (isToday() ? localNowMin() : 570); // 09:30 para prévia
    const simWeather = isSim ? sim.getWeather() : "clear";
    const isRain = s.crisis === "rain_storm" || simWeather === "rain";

    const realAnchor = !isSim ? extractNextAgendaAnchor(currentDay.agenda || [], nowMin, kbPark) : null;
    const anchorMin = isSim ? sim.getAnchorMin() : (realAnchor?.min ?? null);
    const anchorLand = isSim ? (kbPark?.lands?.[2] || currentLand) : (realAnchor?.land || null);
    const anchorLabel = isSim ? "Almoço reservado" : (realAnchor?.label || "Compromisso");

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
    const sourceRows = buildRideRows(kbPark, isSim);

    const items = sourceRows.map(r => {
      const kbRide = findKbRide(kbPark, r.txt);
      const simSt = isSim ? sim.getRideSimState(kbRide) : null;
      const l = (!isSim && isFresh()) ? matchLive(r.txt) : null;
      const typ = typicalWaitForHour(kbRide, nowMin);

      let wait = null;
      let waitSource = "unknown";
      if (simSt && Number.isFinite(simSt.wait)) {
        wait = simSt.wait;
        waitSource = "live";
      } else if (l && Number.isFinite(l.wait)) {
        wait = l.wait;
        waitSource = "live";
      } else if (Number.isFinite(typ)) {
        wait = typ;
        waitSource = "estimate";
      }

      return {
        id: r.id,
        name: r.txt,
        kind: "ride",
        land: kbRide?.land || null,
        wait,
        waitSource,
        status: simSt ? simSt.status : (l?.status || "OPERATING"),
        durationMin: kbRide?.durationMin ?? 8,
        priority: must.includes(normParkText(r.txt)) || r.priority === true,
        done: s.done.includes(r.id) || !!r.doneFromAgenda,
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
        kidsUnder120: !!s.kids,
        minChildHeightCm: Number(s.minChildHeightCm) || Number(parkProfile?.minChildHeightCm) || (s.kids ? 120 : 0),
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
      land: packet.primary?.land || currentLand || "",
      crisis: packet.crisis,
      weather: isRain ? "rain" : "clear",
      profile: { kidsUnder120: !!s.kids, minChildHeightCm: Number(s.minChildHeightCm) || Number(parkProfile?.minChildHeightCm) || (s.kids ? 120 : 0), singleRiderOk: s.singleRider },
      ragTags: packet.ragTags,
      getToken: (!isSim && s.active) ? getToken : null,
      onUsage,
    });
    if (!alive()) return;

    lastText = buildHumanGuideSpeech(packet, rag);
    const p = packet.primary;
    const b = packet.backup;
    const activeLLCount = isDisney ? (s.lightningLanes || []).filter(ll => !ll.used && ll.endMin > nowMin).length : 0;

    // Entra no modo tela focada quando o usuário está caminhando/fila e NÃO minimizou localmente neste aparelho
    const hasOngoingStep = !!p && (s.step === "going" || s.step === "arrived" || s.step === "queued");
    const inActiveStep = !!p && !s.walkMinimized && (hasOngoingStep || s.walkMode);
    document.body.classList.toggle("voya-walking-mode", inActiveStep);

    const walkRemainingMeters = walkSim
      ? walkSim.remainingMeters
      : (Number.isFinite(realWalkMeters) ? realWalkMeters : ((p?.walkMin ?? 5) * 65));
    const walkEtaMin = Math.max(0, Math.ceil(walkRemainingMeters / 65));
    const walkProgressPct = walkSim ? Math.round(walkSim.progress * 100) : (s.step === "arrived" ? 100 : s.step === "going" ? 40 : 0);

    const others = isSim ? (sim.getOthers() || []) : (presence?.getOthers({ parkId: kbPark?.id }) || []);

    const launchGuidedMap = (initialFilter = "all") => {
      openPremiumParkMap({
        parkName,
        kbPark,
        primary: p,
        backup: b,
        items,
        others,
        lightningLanes: isDisney ? (s.lightningLanes || []) : [],
        currentLand,
        nowMin,
        isSim,
        canEdit: meta.canEdit,
        initialFilter,
        initialHeightCm: Number(s.minChildHeightCm) || Number(parkProfile?.minChildHeightCm) || (s.kids ? 120 : 0),
        loadParkMapData,
        loadMapLibre,
        mapStyles,
        showToast,
        onGoToRide: (rideId, poiObj) => {
          if (!meta.canEdit) return;
          const targetItem = items.find(i => i.id === rideId);
          const targetName = targetItem?.name || poiObj?.name || "destino";
          const targetLand = targetItem?.land || poiObj?.land || currentLand;
          session.setLocalPref({ walkMode: true, walkMinimized: false });
          realWalkMeters = null;
          session.patchShared(
            { active: true, pin: rideId, prevPin: (p && p.id !== rideId) ? p.id : s.prevPin, step: "going" },
            `indo para ${targetName}`,
            { isSim }
          );
          if (isSim) {
            sim.startWalk(kbPark, currentLand, targetItem || { name: targetName, land: targetLand });
          } else {
            const lat = Number.isFinite(poiObj?.lat) ? poiObj.lat : matchLive(targetName)?.lat;
            const lng = Number.isFinite(poiObj?.lng) ? poiObj.lng : matchLive(targetName)?.lng;
            const fb = PARK_GPS_ANCHORS[kbPark?.id]?.lands?.[targetLand];
            startRealWalkGps(lat ?? fb?.[0], lng ?? fb?.[1], targetName, false);
          }
        },
        onSelectRideOnly: rideId => {
          if (!meta.canEdit) return;
          session.patchShared({ active: true, pin: rideId, prevPin: p?.id || null, step: "idle" }, "escolheu no mapa", { isSim });
        },
      });
    };

    setParkContext({
      key: `${currentDay.id}|${parkName}`, park: kbPark?.name || parkName,
      valid: () => alive() && !root.classList.contains("hidden"),
      snapshot: () => ({
        park: kbPark?.name || parkName, date: currentDay.id, actualDate: isToday(),
        simulated: isSim, simTime: isSim ? sim.getNowText() : null,
        liveFresh: isFresh(), currentLand, crisis: s.crisis, step: s.step,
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
          timed: false, closed: r.status !== "OPERATING", wait: r.wait, waitSource: r.waitSource,
        })),
      }),
      canApply: id => meta.canEdit && items.some(r => r.id === id && !r.done && !r.skip),
      apply: id => {
        avoid.clear();
        session.patchShared({ active: true, pin: id, prevPin: p?.id || null, step: "idle" }, "escolheu destino", { isSim });
      },
    });

    // =========================================================
    // ESTADO FOCADO: CAMINHANDO / NA ENTRADA / NA FILA
    // Máquina de estados estritamente linear (1 ação principal por etapa)
    // =========================================================
    if (inActiveStep) {
      const kbId = p.kbRide?.id || findKbRide(kbPark, p.name)?.id;
      const dirHint = (kbId && mapPreset?.rides?.[kbId]?.dir) || (p.land ? `Siga em direção a ${p.land}` : "Siga pela via principal");
      const goingOn = s.step === "going";
      const arrivedOn = s.step === "arrived";
      const queuedOn = s.step === "queued";
      const inQueueMins = queuedOn && s.queueStartAt ? Math.max(0, Math.round((Date.now() - s.queueStartAt) / 60000)) : 0;

      const stageKicker = queuedOn
        ? `NA FILA · ${inQueueMins} MIN DECORRIDOS`
        : arrivedOn
          ? "NA ENTRADA DA ATRAÇÃO"
          : goingOn
            ? `CAMINHANDO · ~${walkEtaMin} MIN RESTANTES`
            : "PRÓXIMA PARADA";

      const primaryStepBtn = queuedOn
        ? { id: "vwStepMain", label: "Concluir atração", cls: "done" }
        : arrivedOn
          ? { id: "vwStepMain", label: "Entrar na fila", cls: "queue" }
          : goingOn
            ? { id: "vwStepMain", label: "Já cheguei", cls: "arrive" }
            : { id: "vwStepMain", label: "Iniciar caminhada", cls: "go" };

      const waitDisp = p.waitSource === "unknown"
        ? "Sem dados"
        : (p.isLightningLane ? `~${p.waitMin} min (LL)` : `${p.waitMin} min`);
      const waitLbl = p.waitSource === "live" ? "Fila ao vivo" : p.waitSource === "ll" ? "Fila LL" : p.waitSource === "estimate" ? "Fila estimada" : "Fila";

      root.innerHTML = `
        <div class="vwalk v27-walk ${s.walkDark ? "vwalk-dark" : ""}" aria-live="polite">
          ${renderSimDrawerHtml(isDisney)}
          <header class="vwalk-head">
            <button type="button" class="vwalk-exit" id="vwExit">‹ Agora</button>
            <h1>${esc(kbPark?.name || parkName)}</h1>
            <button type="button" class="vwalk-exit" id="vwTheme">${s.walkDark ? "Sol" : "Escuro"}</button>
          </header>

          <section class="vwalk-box v27-wbox">
            <div class="vwalk-now-lbl">${esc(stageKicker)}</div>
            <h2 class="vwalk-title">${esc(p.name)}</h2>
            ${p.land ? `<div class="v27-wland">${esc(p.land)}</div>` : ""}

            <div class="v27-wmetrics">
              <div><span>${goingOn ? "Distância" : "Caminhada"}</span><b>${arrivedOn || queuedOn ? "No local" : (goingOn ? `${walkRemainingMeters} m` : (Number.isFinite(p.walkMin) ? `${p.walkMin} min` : "—"))}</b></div>
              <div><span>${esc(waitLbl)}</span><b>${esc(waitDisp)}</b></div>
              <div><span>${p.finishTime ? "Saída est." : "Duração"}</span><b>${esc(p.finishTime || `${p.durationMin || 8} min`)}</b></div>
            </div>

            ${(goingOn || arrivedOn) ? `
              <div class="vwalk-prog">
                <div class="vwalk-prog-track"><i style="width:${walkProgressPct}%"></i></div>
                <small>${arrivedOn ? "Você está na entrada — toque abaixo quando entrar na fila" : `Chegada prevista às ${fmtMinutes(nowMin + walkEtaMin)} · ${walkRemainingMeters} m`}</small>
              </div>` : ""}

            ${queuedOn ? `
              <div class="v27-qbox">
                <span>Tempo na fila: <b>${inQueueMins} min</b></span>
                ${packet.anchorInfo ? `<small>Próximo compromisso: ${esc(packet.anchorInfo.timeText)} ${esc(packet.anchorInfo.label)}</small>` : ""}
              </div>` : ""}
          </section>

          <section class="vwalk-dir">
            <small>Orientação${others.length ? ` · ${others.length} do grupo no parque` : ""}</small>
            <div class="vwalk-dir-main">
              <span>${arrivedOn || queuedOn ? "✓" : "→"}</span>
              <span>${queuedOn ? "Aproveite a atração e conclua ao sair." : arrivedOn ? "Você chegou à entrada." : esc(dirHint)}</span>
            </div>
            ${rag.cardTip ? `<div class="vwalk-dir-tip">${esc(rag.cardTip)}</div>` : ""}
          </section>

          <footer class="v27-wfoot">
            <button type="button" class="v27-wmain ${primaryStepBtn.cls}" id="${primaryStepBtn.id}" ${meta.canEdit ? "" : "disabled"}>
              ${esc(primaryStepBtn.label)}
            </button>
            <div class="v27-wsub-acts three">
              <button type="button" class="v27-wsub" id="vwMap"><svg class="ic v285-u-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg> Mapa</button>
              <button type="button" class="v27-wsub" id="vwChat"><svg class="ic v285-u-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5c-1.3 0-2.5-.3-3.6-.9L4 19.5l1.4-4.5A7.4 7.4 0 0 1 4.5 11.5a7.5 7.5 0 1 1 15.5 0z"/></svg> Concierge</button>
              <button type="button" class="v27-wsub" id="vwCancel">${queuedOn ? "Sair da fila" : "Cancelar"}</button>
            </div>
          </footer>
        </div>
      `;

      bindSimDrawer(root, p);
      root.querySelector("#vwExit").onclick = () => {
        haptic();
        session.setLocalPref({ walkMode: false, walkMinimized: true });
        if (hasOngoingStep) showToast("Minimizado neste aparelho — toque em Retomar quando quiser voltar.");
      };
      root.querySelector("#vwTheme").onclick = () => { haptic(); session.setLocalPref({ walkDark: !s.walkDark }); };
      root.querySelector("#vwMap")?.addEventListener("click", () => { haptic(); launchGuidedMap("all"); });
      root.querySelector("#vwChat").onclick = () => { haptic(); openConcierge(kbPark?.name || parkName); };
      root.querySelector("#vwCancel").onclick = () => {
        haptic(10); stopWalkGps(); sim?.clearWalk?.(); realWalkMeters = null;
        session.setLocalPref({ walkMode: false, walkMinimized: false });
        if (meta.canEdit) {
          session.patchShared({ step: "idle" }, queuedOn ? "saiu da fila" : "cancelou a caminhada", { isSim });
          showToast(queuedOn ? "Saída da fila atualizada para o grupo." : "Caminhada cancelada.");
        }
      };

      root.querySelector("#vwStepMain").onclick = () => {
        if (!meta.canEdit) return;
        if (s.step === "idle") {
          haptic(18);
          realWalkMeters = null;
          session.patchShared({ pin: p.id, step: "going" }, `indo para ${p.name}`, { isSim });
          if (isSim) sim.startWalk(kbPark, currentLand, p);
          else {
            const liveItem = matchLive(p.name);
            const fallbackCoords = PARK_GPS_ANCHORS[kbPark?.id]?.lands?.[p.land];
            startRealWalkGps(liveItem?.lat ?? fallbackCoords?.[0], liveItem?.lng ?? fallbackCoords?.[1], p.name, false);
          }
        } else if (s.step === "going") {
          haptic(20);
          stopWalkGps();
          sim?.clearWalk?.();
          session.patchShared({ step: "arrived" }, `chegou em ${p.name}`, { isSim });
        } else if (s.step === "arrived") {
          haptic(20);
          stopWalkGps();
          session.patchShared({ pin: p.id, step: "queued", queueStartAt: Date.now() }, `entrou na fila de ${p.name}`, { isSim });
          showToast("Boa fila! Ao sair, toque em Concluir atração.");
        } else if (s.step === "queued") {
          haptic(24);
          stopWalkGps();
          sim?.clearWalk?.();
          const nextLLs = p.isLightningLane && p.llWindow
            ? (s.lightningLanes || []).map(ll => ll.id === p.llWindow.id ? { ...ll, used: true } : ll)
            : s.lightningLanes;
          realWalkMeters = null; avoid.clear(); previousId = null;
          session.setLocalPref({ walkMode: false, walkMinimized: false });
          session.patchShared({
            done: [...new Set([...s.done, p.id])],
            land: p.land || s.land,
            pin: null, prevPin: null, step: "idle", crisis: null,
            lightningLanes: nextLLs,
          }, `concluiu ${p.name}`, { isSim });
          if (isSim) sim.advanceMinutes((p.waitMin || 20) + (p.durationMin || 8), kb);
          showToast(`Concluída: ${p.name}. Próxima sugestão pronta.`);
        }
      };
      return;
    }

    // =========================================================
    // VISÃO PRINCIPAL DA ABA AGORA (PARQUE) — DECISÃO EM 5 SEGUNDOS
    // =========================================================
    const wx = getWeatherOfDay?.(currentDay);
    const tempText = wx && Number.isFinite(wx.max) ? `${Math.round(wx.max)}°C` : null;
    const sunsetText = wx?.sunset || null;

    // Fonte honesta de dados
    const liveAgeMin = fetched ? Math.max(0, Math.round((Date.now() - fetched) / 60000)) : null;
    const sourceBadge = isSim
      ? { dot: "live", text: `Ensaio · ${sim.getNowText()}` }
      : p?.waitSource === "live"
        ? { dot: "live", text: liveAgeMin ? `Ao vivo · há ${liveAgeMin} min` : "Ao vivo" }
        : p?.waitSource === "ll"
          ? { dot: "live", text: "Lightning Lane" }
          : p?.waitSource === "estimate"
            ? { dot: "est", text: "Estimativa histórica" }
            : { dot: "none", text: "Sem dados de fila" };

    // Preparação dos pinos caso o modal de mapa seja aberto
    const mapPins = [];
    if (mapPreset) {
      const addPin = (it, forcePaused = false) => {
        if (!it || mapPins.some(x => x.id === it.id)) return;
        const kbId = it.kbRide?.id || findKbRide(kbPark, it.name)?.id;
        const coords = (kbId && mapPreset.rides[kbId]) || (it.land && mapPreset.lands[it.land]) || { x: 50, y: 40 };
        mapPins.push({
          ...it, x: coords.x, y: coords.y,
          isTarget: p && it.id === p.id,
          paused: forcePaused || (isRain && it.kbRide?.weatherSensitive) || it.status === "DOWN",
          covered: isRain && it.kbRide?.indoor,
        });
      };
      if (!s.showOnlyGroup) {
        if (p) addPin(p);
        if (b) addPin(b);
        items.filter(i => !i.done && !i.skip).slice(0, 3).forEach(i => addPin(i));
      }
    }
    const shownPins = mapPins.slice(0, 4);
    const baseMe = (mapPreset && ((currentLand && mapPreset.lands[currentLand]) || mapPreset.me)) || { x: 50, y: 80 };
    const targetPin = shownPins.find(x => x.isTarget) || shownPins[0];
    const meCoords = (walkSim && targetPin) ? interpCoords(baseMe, targetPin, walkSim.progress) : baseMe;
    const routeD = (mapPreset && !s.showOnlyGroup && targetPin) ? buildCurvePath(meCoords, targetPin) : "";
    const groupPins = others.map((m, idx) => {
      const base = (mapPreset && ((m.land && mapPreset.lands[m.land]) || mapPreset.lands[kbPark?.lands?.[(idx + 1) % (kbPark?.lands?.length || 1)]])) || { x: 50, y: 50 };
      const dx = (idx % 2 === 0 ? -3.5 : 3.5);
      const dy = (idx % 3 - 1) * 3.2;
      return { ...m, x: Math.max(10, Math.min(90, base.x + dx)), y: Math.max(12, Math.min(85, base.y + dy)) };
    });

    // Próximo compromisso (Relógio inteligente)
    const nextCommit = packet.anchorInfo
      ? {
          time: packet.anchorInfo.timeText,
          label: packet.anchorInfo.label,
          arrival: p?.anchorArrivalTime || null,
          margin: p?.marginToAnchorMin ?? null,
        }
      : packet.upcomingLL
        ? {
            time: fmtMinutes(packet.upcomingLL.startMin),
            label: `LL · ${packet.upcomingLL.rideName}`,
            arrival: null,
            margin: Math.max(0, packet.upcomingLL.startMin - nowMin),
          }
        : null;

    // Contexto do momento (Pré-visita vs No parque vs Pós-fechamento)
    const isPreVisit = !isToday() && !isSim;
    const isClosed = packet.status === "PARK_CLOSED";
    const isNoOption = packet.status === "NO_OPTION" || !p;
    const heroKicker = isClosed
      ? "PARQUE ENCERRADO HOJE"
      : s.crisis === "rain_storm"
        ? "PLANO DE CHUVA"
        : s.crisis === "hungry_now"
          ? "PAUSA PARA COMER"
          : p?.isLightningLane
            ? "LIGHTNING LANE ABERTA"
            : isPreVisit
              ? "PRÉVIA · PRIMEIRA SUGESTÃO"
              : "SUGESTÃO PARA AGORA";

    const primaryCtaLabel = isClosed
      ? "Ver roteiro completo"
      : isNoOption
        ? "Ver roteiro do parque"
        : hasOngoingStep
          ? (s.step === "queued" ? "Voltar para a fila" : s.step === "arrived" ? "Retomar na entrada" : "Retomar caminhada")
          : packet.status === "ANCHOR_SOON"
            ? "Ir para o compromisso"
            : p.isLightningLane
              ? "Ir para Lightning Lane"
              : packet.status === "DINING_PIVOT"
                ? "Ir para o restaurante"
                : "Iniciar caminhada";

    const waitLabel = p?.waitSource === "live"
      ? "Fila ao vivo"
      : p?.waitSource === "ll"
        ? "Fila LL"
        : p?.waitSource === "estimate"
          ? "Fila estimada"
          : "Fila";
    const waitValue = !p
      ? "—"
      : (Number.isFinite(p.waitMin) ? `${p.waitMin} min` : "Sem dados");

    const dayList = allDays?.length ? allDays : days;
    const activeCrisisLabel = s.crisis === "rain_storm"
      ? "Modo chuva ativo"
      : s.crisis === "tired_group"
        ? "Modo descanso ativo"
        : s.crisis === "hungry_now"
          ? "Pausa para comer"
          : null;

    // Próximo dia para tela de pós-fechamento
    const curDayIdx = dayList.findIndex(d => d.id === currentDay.id);
    const tomorrowDay = curDayIdx >= 0 && curDayIdx < dayList.length - 1 ? dayList[curDayIdx + 1] : null;

    root.innerHTML = `
      <div class="v27-park ${isRain ? "is-rain" : ""}">
        ${renderSimDrawerHtml(isDisney)}

        <header class="v27-head">
          <div class="v27-head-main">
            <div class="v27-title-row">
              <h1>${esc(kbPark?.name || parkName)}</h1>
              <span class="v27-sync-dot ${meta.synced ? "on" : ""}" title="${meta.synced ? "Sincronizado com o grupo" : "Cache local"}"></span>
            </div>
            <div class="v27-sub-row">
              <select id="vgDay" class="v27-day-sel" aria-label="Escolher dia da viagem">
                ${dayList.map(d => {
                  const pks = parkList(d);
                  const lbl = pks.length ? `${pks.join(" + ")}` : (d.city || "Cidade");
                  return `<option value="${esc(d.id)}" ${d.id === currentDay.id ? "selected" : ""}>${esc(shortDate(d.id))} · ${esc(lbl)}</option>`;
                }).join("")}
              </select>
              ${tempText ? `<span class="v27-meta-chip">${esc(tempText)}</span>` : ""}
              ${sunsetText ? `<span class="v27-meta-chip v29-moon-chip" title="Anoitece (pôr do sol) às ${esc(sunsetText)}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>${esc(sunsetText)}</span>` : ""}
              ${closingMin ? `<span class="v27-meta-chip">Fecha ${fmtMinutes(closingMin)}</span>` : ""}
            </div>
          </div>
          <button type="button" class="v27-gear" id="v27OpenSettings" aria-label="Ajustes do parque" title="Ajustes do parque">⚙</button>
        </header>

        ${parkNames.length > 1 ? `
          <div class="v27-hopper" role="tablist" aria-label="Parques deste dia">
            ${parkNames.map((pn, idx) => `
              <button type="button" class="${idx === selectedParkIndex ? "on" : ""}" data-park-idx="${idx}">${esc(pn)}</button>
            `).join("")}
          </div>` : ""}

        ${hasOngoingStep && s.walkMinimized ? `
          <div class="v29-resume-bar">
            <span>${s.step === "queued" ? "Na fila" : s.step === "arrived" ? "Na entrada" : "Caminhando"}: <b>${esc(p.name)}</b></span>
            <button type="button" id="v29ResumeWalk">Retomar</button>
          </div>` : ""}

        ${activeCrisisLabel ? `
          <div class="v27-crisis-bar">
            <span>${esc(activeCrisisLabel)}</span>
            ${meta.canEdit ? `<button type="button" id="v27QuickResetCrisis">Desativar</button>` : ""}
          </div>` : ""}

        ${packet.pinnedMissingReason ? `
          <div class="v27-warn-bar">
            <span>Destino anterior indisponível (${esc(packet.pinnedMissingReason)}). Sugestão atualizada.</span>
          </div>` : ""}

        ${s.pin && p && meta.canEdit ? `
          <div class="v27-undo-bar">
            <span>Rota escolhida: <b>${esc(p.name)}</b></span>
            <button type="button" id="v27UndoPin">Desfazer</button>
          </div>` : ""}

        <!-- CARTÃO PRINCIPAL DE DECISÃO EM 5 SEGUNDOS -->
        <section class="v27-hero ${p?.isLightningLane ? "ll" : ""} ${isClosed ? "closed" : ""}" aria-live="polite">
          ${mapPreset ? `<div class="v27-hero-bg" style="background-image:url('${mapPreset.jpg}')"></div>` : ""}
          <div class="v27-hero-in">
            <div class="v27-hero-top">
              <span class="v27-kicker">${esc(heroKicker)}</span>
              ${!isClosed && !isNoOption ? `
                <span class="v27-src ${sourceBadge.dot}"><i></i>${esc(sourceBadge.text)}</span>` : ""}
            </div>

            ${isClosed ? `
              <h2 class="v27-ride-title">${s.done.length} atrações concluídas hoje</h2>
              <p class="v27-ride-land">O expediente encerrou às ${closingMin ? fmtMinutes(closingMin) : "hoje"}.</p>
              <div class="v27-hero-acts">
                ${tomorrowDay ? `<button type="button" class="v27-btn-pri" id="v27GoTomorrow">Preparar amanhã (${esc(shortDate(tomorrowDay.id))})</button>` : ""}
                <button type="button" class="v27-btn-sec" id="v27OpenRotBtn">Ver roteiro</button>
              </div>
            ` : isNoOption ? `
              <h2 class="v27-ride-title">Sem novas atrações na janela</h2>
              <p class="v27-ride-land">Todas as opções restantes estão concluídas, puladas ou fora dos filtros.</p>
              <div class="v27-hero-acts">
                <button type="button" class="v27-btn-pri" id="v27HeroPlans">Mudar planos</button>
                <button type="button" class="v27-btn-sec" id="v27FocusRoteiro">Ver roteiro do parque</button>
              </div>
            ` : `
              <h2 class="v27-ride-title">${esc(p.name)}</h2>
              ${p.land ? `<p class="v27-ride-land">${esc(p.land)}</p>` : ""}

              <div class="v27-metrics">
                <div class="v27-m">
                  <span>A pé</span>
                  <b>${Number.isFinite(p.walkMin) ? `${p.walkMin} min` : "—"}</b>
                </div>
                <div class="v27-m">
                  <span>${esc(waitLabel)}</span>
                  <b>${esc(waitValue)}</b>
                </div>
                <div class="v27-m">
                  <span>${p.finishTime ? "Saída est." : "Atração"}</span>
                  <b>${esc(p.finishTime || `${p.durationMin || 8} min`)}</b>
                </div>
              </div>

              ${p.heightWarning ? `
                <div class="v29-height-warn" role="alert">
                  <b>Restrição de altura:</b> ${esc(p.heightWarning)}
                </div>` : ""}

              ${nextCommit ? `
                <div class="v27-commit ${Number.isFinite(nextCommit.margin) && nextCommit.margin < 0 ? "late" : (Number.isFinite(nextCommit.margin) && nextCommit.margin < 15 ? "tight" : "ok")}">
                  <div class="v27-cm-l">
                    <b>${esc(nextCommit.time)} · ${esc(nextCommit.label)}</b>
                    ${nextCommit.arrival ? `<small>Chegada prevista às ${esc(nextCommit.arrival)}</small>` : ""}
                  </div>
                  ${Number.isFinite(nextCommit.margin) ? `
                    <span class="v27-cm-pill">${nextCommit.margin >= 0 ? `${nextCommit.margin} min de folga` : `Atraso de ${Math.abs(nextCommit.margin)} min`}</span>` : ""}
                </div>` : ""}

              <div class="v27-hero-acts">
                <button type="button" class="v27-btn-pri" id="v27StartWalk">${esc(primaryCtaLabel)}</button>
                ${b ? `<button type="button" class="v27-btn-sec ${planBOpen ? "on" : ""}" id="v27TogglePlanB" aria-expanded="${planBOpen}">
                  ${planBOpen ? "Fechar comparação" : "Comparar plano B"}
                </button>` : ""}
              </div>

              ${planBOpen && b ? (() => {
                const waitDiff = (Number.isFinite(b.waitMin) && Number.isFinite(p.waitMin)) ? (b.waitMin - p.waitMin) : null;
                const walkDiff = (Number.isFinite(b.walkMin) && Number.isFinite(p.walkMin)) ? (b.walkMin - p.walkMin) : null;
                const insight = buildComparisonInsight(p, b, packet.anchorInfo);
                return `
                  <div class="v27-cmp" aria-label="Comparação com Plano B">
                    <div class="v27-cmp-grid">
                      <div class="v27-cmp-col">
                        <span class="v27-cmp-tag">Atual</span>
                        <b>${esc(p.name)}</b>
                        <small>${esc(p.land || parkName)}</small>
                        <div class="v27-cmp-row"><span>A pé</span><strong>${Number.isFinite(p.walkMin) ? p.walkMin + " min" : "—"}</strong></div>
                        <div class="v27-cmp-row"><span>Fila</span><strong>${Number.isFinite(p.waitMin) ? p.waitMin + " min" : "Sem dados"}</strong></div>
                        <div class="v27-cmp-row"><span>Atração</span><strong>${p.durationMin || 8} min</strong></div>
                        <div class="v27-cmp-row"><span>Saída est.</span><strong>${esc(p.finishTime || "—")}</strong></div>
                        ${packet.anchorInfo ? `
                          <div class="v27-cmp-row"><span>Até ${esc(packet.anchorInfo.timeText)}</span><strong>${Number.isFinite(p.walkToAnchor) ? p.walkToAnchor + " min" : "—"}</strong></div>
                          <div class="v27-cmp-row"><span>Folga</span><strong>${Number.isFinite(p.marginToAnchorMin) ? p.marginToAnchorMin + " min" : "—"}</strong></div>
                        ` : ""}
                      </div>

                      <div class="v27-cmp-col alt">
                        <span class="v27-cmp-tag">Plano B</span>
                        <b>${esc(b.name)}</b>
                        <small>${esc(b.land || parkName)}</small>
                        <div class="v27-cmp-row ${walkDiff !== null && walkDiff < 0 ? "win" : ""}"><span>A pé</span><strong>${Number.isFinite(b.walkMin) ? b.walkMin + " min" : "—"}</strong></div>
                        <div class="v27-cmp-row ${waitDiff !== null && waitDiff < 0 ? "win" : ""}"><span>Fila</span><strong>${Number.isFinite(b.waitMin) ? b.waitMin + " min" : "Sem dados"}</strong></div>
                        <div class="v27-cmp-row"><span>Atração</span><strong>${b.durationMin || 8} min</strong></div>
                        <div class="v27-cmp-row ${Number.isFinite(b.totalMin) && Number.isFinite(p.totalMin) && b.totalMin < p.totalMin ? "win" : ""}"><span>Saída est.</span><strong>${esc(b.finishTime || "—")}</strong></div>
                        ${packet.anchorInfo ? `
                          <div class="v27-cmp-row"><span>Até ${esc(packet.anchorInfo.timeText)}</span><strong>${Number.isFinite(b.walkToAnchor) ? b.walkToAnchor + " min" : "—"}</strong></div>
                          <div class="v27-cmp-row ${Number.isFinite(b.marginToAnchorMin) && Number.isFinite(p.marginToAnchorMin) && b.marginToAnchorMin > p.marginToAnchorMin ? "win" : (Number.isFinite(b.marginToAnchorMin) && b.marginToAnchorMin < 10 ? "risk" : "")}"><span>Folga</span><strong>${Number.isFinite(b.marginToAnchorMin) ? b.marginToAnchorMin + " min" : "—"}</strong></div>
                        ` : ""}
                      </div>
                    </div>
                    ${insight ? `<p class="v27-cmp-note"><b>Concierge:</b> ${esc(insight)}</p>` : ""}
                    <div class="v27-cmp-acts">
                      <button type="button" class="v27-btn-sec" id="v27KeepCur">Manter atual</button>
                      <button type="button" class="v27-btn-pri sm" data-use-planb="${esc(b.id)}" ${meta.canEdit ? "" : "disabled"}>Usar plano B</button>
                    </div>
                  </div>
                `;
              })() : ""}

              <div class="v27-clara-note">
                <span class="v27-cg-av" aria-hidden="true">${butlerSvg || "✦"}</span>
                <div>
                  <b>Concierge</b>
                  <p>${esc(lastText)}</p>
                </div>
              </div>
            `}
          </div>
        </section>

        ${(() => {
          const anchorMinV = packet.anchorInfo?.min;
          if (!Number.isFinite(anchorMinV) || (!isToday() && !isSim)) return "";
          const walkToAnch = Number.isFinite(p?.walkToAnchor) ? p.walkToAnchor : 8;
          const leaveIn = anchorMinV - nowMin - walkToAnch - 12;
          if (leaveIn > 25 || leaveIn < -15) return "";
          const msg = leaveIn <= 0
            ? `Hora de sair para ${packet.anchorInfo.label} (${packet.anchorInfo.timeText})`
            : `Saia em ~${leaveIn} min para ${packet.anchorInfo.label} (${packet.anchorInfo.timeText})`;
          return `<div class="v30-park-leave ${leaveIn <= 5 ? "urgent" : ""}" role="status"><span>${esc(msg)}</span></div>`;
        })()}

        ${packet.upcomingShow ? `
          <div class="v27-info-strip">
            <span>Próximo show: <b>${esc(packet.upcomingShow.name)}</b> às ${esc(packet.upcomingShow.timeText)} (em ${packet.upcomingShow.startsInMin} min)</span>
          </div>` : ""}

        ${packet.pacingHint ? `
          <div class="v27-info-strip">
            <span>${esc(packet.pacingHint.text)}</span>
            ${meta.canEdit ? `<button type="button" data-pacing-act="${esc(packet.pacingHint.crisisAction)}">Ajustar</button>` : ""}
          </div>` : ""}

        ${(() => {
          if (isClosed || !items.length) return "";
          const effHeight = Number(s.minChildHeightCm) || Number(parkProfile?.minChildHeightCm) || (s.kids ? 120 : 0);
          const cands = items
            .filter(it => !it.done && !it.skip && it.status === "OPERATING" && (!p || it.id !== p.id))
            .filter(it => !(isRain && it.kbRide?.weatherSensitive))
            .filter(it => !(effHeight > 0 && Number(it.heightCm || it.kbRide?.heightCm || 0) > effHeight && !(it.kbRide?.childSwap)))
            .map(it => {
              const wMin = (currentLand && it.land) ? (walkMinutes(kbPark, currentLand, it.land) ?? 6) : 6;
              const waitV = Number.isFinite(it.wait) ? it.wait : null;
              const hCm = Number(it.heightCm || it.kbRide?.heightCm || 0);
              return { ...it, _wMin: wMin, _waitV: waitV, _hCm: hCm, _score: wMin * 2 + (waitV ?? 35) };
            })
            .sort((a, b) => a._score - b._score)
            .slice(0, 3);
          if (!cands.length) return "";
          return `
            <section class="v30-nearby-strip" aria-label="Atrações próximas agora">
              <div class="v30-nb-head">
                <b>Perto de você agora</b>
                <span>Toque para recalcular rota</span>
              </div>
              <div class="v30-nb-list">
                ${cands.map(c => `
                  <button type="button" class="v30-nb-item" data-v30-reroute="${esc(c.id)}" ${meta.canEdit ? "" : "disabled"}>
                    <span class="v30-nb-t"><b>${esc(c.name)}</b><small>${c._wMin} min a pé${c._waitV !== null ? ` · ${c._waitV} min fila` : ""}${c._hCm > 0 ? ` · ${c._hCm} cm` : ""}</small></span>
                    <span class="v30-nb-go">Ir nessa</span>
                  </button>
                `).join("")}
              </div>
            </section>`;
        })()}

        <!-- AÇÕES SECUNDÁRIAS LIMPAS (SEM SOBREPOSIÇÃO DE FABS) -->
        <div class="v27-utils" aria-label="Ações do parque">
          <button type="button" class="v27-util" id="v27OpenMap"><svg class="ic v285-u-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg> Ver mapa</button>
          <button type="button" class="v27-util ${s.crisis ? "on" : ""}" id="v27OpenPlans"><svg class="ic v285-u-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7h11m0 0-3-3m3 3-3 3M17 17H6m0 0 3-3m-3 3 3 3"/></svg> Mudar planos</button>
          <button type="button" class="v27-util" id="v27AskClara"><svg class="ic v285-u-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5c-1.3 0-2.5-.3-3.6-.9L4 19.5l1.4-4.5A7.4 7.4 0 0 1 4.5 11.5a7.5 7.5 0 1 1 15.5 0z"/></svg> Concierge</button>
        </div>

        ${isDisney ? `
          <button type="button" class="v27-ll-row ${activeLLCount || llPanelOpen ? "on" : ""}" id="vgLLBtn">
            <span>⚡ Lightning Lane${activeLLCount ? ` · ${activeLLCount} janela${activeLLCount > 1 ? "s" : ""} ativa${activeLLCount > 1 ? "s" : ""}` : ""}</span>
            <span>${llPanelOpen ? "▴" : "▾"}</span>
          </button>
          ${renderLLPanelHtml(s, nowMin, meta.canEdit)}
        ` : ""}

        ${orlandoParkId && isPreVisit && canAnswerQuiz && !parkProfile?.completed ? `
          <section class="v27-pre-quiz">
            <div>
              <b>Personalizar estratégia de ${esc(kbPark?.name || parkName)}</b>
              <small>Responda 5–6 escolhas rápidas antes da visita para adaptar o roteiro do grupo.</small>
            </div>
            <button type="button" id="vgProfileBtn">Personalizar</button>
          </section>` : ""}

        <details class="v27-drawer">
          <summary><span>Por que essa sugestão?</span><span>▾</span></summary>
          <ul>
            ${packet.reasons.map(r => `<li>${esc(r)}</li>`).join("")}
            ${rag.local.tips.map(t => `<li>${esc(t)}</li>`).join("")}
            ${rag.remoteMatches.map(m => `<li>${esc(m.text)}</li>`).join("")}
          </ul>
        </details>

        <details class="v27-drawer" id="v27RoteiroDrawer">
          <summary><span>Roteiro do parque (${s.done.length}/${sourceRows.length} concluídas)</span><span>▾</span></summary>
          ${(() => {
            const effH = Number(s.minChildHeightCm) || Number(parkProfile?.minChildHeightCm) || (s.kids ? 120 : 0);
            const hBar = `
              <div class="v312-rheight-bar">
                <span>Filtrar por altura:</span>
                <select id="v312DrawerHeight" ${meta.canEdit ? "" : "disabled"} aria-label="Filtrar roteiro por altura">
                  ${[0, 97, 102, 107, 112, 122, 130].map(h => `<option value="${h}" ${(h === effH) || (h === 122 && effH === 120) ? "selected" : ""}>${h === 0 ? "Todas as alturas" : `Até ${h} cm`}</option>`).join("")}
                </select>
              </div>`;
            const rowsHtml = sourceRows.map(r => {
              const kbR = findKbRide(kbPark, r.txt);
              const hCm = Number(kbR?.heightCm || 0);
              const overH = effH > 0 && hCm > effH;
              if (overH && !kbR?.childSwap && !s.done.includes(r.id)) return "";
              const done = s.done.includes(r.id) || !!r.doneFromAgenda;
              const skip = s.skip.includes(r.id);
              const isCur = p && p.id === r.id;
              return `<div class="v27-ritem ${done ? "done" : ""} ${isCur ? "cur" : ""}">
                <div>
                  <b>${done ? "✓ " : skip ? "– " : ""}${esc(r.txt)}</b>
                  ${isCur ? `<small>Sugestão atual</small>` : (hCm > 0 ? `<small>Altura mín. ${hCm} cm${overH ? " · Rider Switch" : ""}</small>` : "")}
                </div>
                ${meta.canEdit ? `
                  <div class="v27-ritem-acts">
                    ${!done && !skip && !isCur ? `<button type="button" data-pin="${esc(r.id)}">Ir agora</button>` : ""}
                    <button type="button" data-toggle="${esc(r.id)}">${done ? "Desfazer" : skip ? "Incluir" : "Pular"}</button>
                  </div>` : ""}
              </div>`;
            }).join("");
            return hBar + `<div class="v27-rlist">${rowsHtml}</div>`;
          })()}
          ${p && packet.status === "RECOMMEND" && meta.canEdit ? `
            <button type="button" class="v27-btn-sec full" style="margin-top:10px" data-done-now>Marcar "${esc(p.name)}" como concluída</button>` : ""}
        </details>
      </div>

      ${renderChangePlansModalHtml(s, isDisney, meta.canEdit, p)}
      ${renderSettingsModalHtml(s, meta, isSim)}
      <section id="pxMapOverlay" hidden><div class="pxMapTop"><b>Mapa GPS · ${esc(kbPark?.name || parkName)}</b><button id="pxMapClose">Fechar ✕</button></div><div id="pxMap"></div></section>
    `;

    bindSimDrawer(root, p);

    // Header & Park Hopper
    root.querySelector("#vgDay").onchange = e => onSelectDay(e.target.value);
    root.querySelectorAll("[data-park-idx]").forEach(btn => {
      btn.onclick = () => {
        haptic();
        onSelectPark?.(Number(btn.dataset.parkIdx) || 0);
      };
    });
    root.querySelector("#v27OpenSettings").onclick = () => { haptic(); settingsOpen = true; render(); };

    // Crisis quick reset & Undo Pin (restores EXACT prevPin!)
    root.querySelector("#v27QuickResetCrisis")?.addEventListener("click", () => {
      haptic();
      session.patchShared({ crisis: null, pin: null }, "voltou ao plano normal", { isSim });
    });
    root.querySelector("#v27UndoPin")?.addEventListener("click", () => {
      haptic(12);
      const restoreId = s.prevPin || null;
      if (restoreId) {
        const targetItem = items.find(i => i.id === restoreId);
        if (!targetItem || targetItem.done || targetItem.skip || targetItem.status !== "OPERATING") {
          session.patchShared({ pin: null, prevPin: null, step: "idle" }, "recalculou após destino anterior fechar", { isSim });
          showToast("A atração anterior não está mais disponível — calculando a melhor opção.");
          return;
        }
        avoid.delete(restoreId);
        session.patchShared({ pin: restoreId, prevPin: null, step: "idle" }, `voltou para ${targetItem.name}`, { isSim });
        showToast(`Voltando para ${targetItem.name}`);
      } else {
        avoid.clear(); previousId = null;
        session.patchShared({ pin: null, prevPin: null, step: "idle" }, "voltou à sugestão principal", { isSim });
      }
    });

    root.querySelector("#v29ResumeWalk")?.addEventListener("click", () => {
      haptic(14);
      session.setLocalPref({ walkMode: true, walkMinimized: false });
    });

    // Primary CTA & Plano B
    root.querySelector("#v27StartWalk")?.addEventListener("click", () => {
      haptic(18);
      if (!p) return;
      session.setLocalPref({ walkMode: true, walkMinimized: false });
      if (hasOngoingStep) return; // Retoma etapa ativa sem reiniciar caminhada/fila
      if (meta.canEdit) {
        session.patchShared({ pin: p.id, step: "going" }, `indo para ${p.name}`, { isSim });
        if (isSim) sim.startWalk(kbPark, currentLand, p);
        else {
          const liveItem = matchLive(p.name);
          const fallbackCoords = PARK_GPS_ANCHORS[kbPark?.id]?.lands?.[p.land];
          startRealWalkGps(liveItem?.lat ?? fallbackCoords?.[0], liveItem?.lng ?? fallbackCoords?.[1], p.name, false);
        }
      }
    });

    root.querySelector("#v27TogglePlanB")?.addEventListener("click", () => {
      haptic();
      planBOpen = !planBOpen;
      render();
    });
    root.querySelector("#v27KeepCur")?.addEventListener("click", () => {
      haptic(8);
      planBOpen = false;
      render();
    });
    root.querySelector("[data-use-planb]")?.addEventListener("click", e => {
      haptic(16);
      const bid = e.currentTarget.dataset.usePlanb;
      if (!bid || !meta.canEdit) return;
      planBOpen = false;
      session.patchShared({ active: true, pin: bid, prevPin: p?.id || null, step: "idle" }, "trocou para Plano B", { isSim });
      showToast("Trocado para o Plano B");
    });

    // Empty / Closed states
    root.querySelector("#v27GoTomorrow")?.addEventListener("click", () => {
      haptic();
      if (tomorrowDay) onSelectDay(tomorrowDay.id);
    });
    root.querySelector("#v27OpenRotBtn")?.addEventListener("click", () => { haptic(); onOpenRoteiro?.(); });
    root.querySelector("#v27HeroPlans")?.addEventListener("click", () => { haptic(); changePlansOpen = true; render(); });
    root.querySelector("#v27FocusRoteiro")?.addEventListener("click", () => {
      haptic();
      const dr = root.querySelector("#v27RoteiroDrawer");
      if (dr) { dr.open = true; dr.scrollIntoView({ behavior: "smooth", block: "start" }); }
    });

    // Utilities: Map, Change Plans, Clara, Pacing, Profile
    root.querySelector("#v27OpenMap").onclick = () => {
      haptic();
      launchGuidedMap("all");
    };
    root.querySelector("#v27OpenPlans").onclick = () => { haptic(); changePlansOpen = true; render(); };
    root.querySelector("#v27AskClara").onclick = () => { haptic(); openConcierge(kbPark?.name || parkName); };
    root.querySelector("#v312DrawerHeight")?.addEventListener("change", e => {
      haptic();
      const cm = Number(e.target.value) || 0;
      session.patchShared({ minChildHeightCm: cm, kids: cm > 0 && cm <= 122 }, cm > 0 ? `altura até ${cm} cm` : "sem restrição de altura", { isSim });
    });
    root.querySelectorAll("[data-v30-reroute]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!meta.canEdit) return;
        const targetId = btn.dataset.v30Reroute;
        const targetObj = items.find(i => i.id === targetId);
        if (!targetObj) return;
        haptic(16);
        avoid.clear();
        session.patchShared(
          { active: true, pin: targetId, prevPin: p?.id || null, step: "idle" },
          `recalculou para ${targetObj.name}`,
          { isSim }
        );
        showToast(`Rota recalculada para ${targetObj.name}`);
      });
    });
    root.querySelector("[data-pacing-act]")?.addEventListener("click", e => {
      haptic();
      const act = e.currentTarget.dataset.pacingAct;
      session.patchShared({ crisis: act, pin: null }, "ajustou ritmo", { isSim });
    });

    const openQuizFlow = () => {
      if (!orlandoParkId) return;
      if (!canAnswerQuiz && !parkProfile?.completed) return;
      openParkQuizModal({
        parkId: orlandoParkId,
        existingProfile: parkProfile,
        carryover: canAnswerQuiz ? findResortCarryover(tripId, orlandoParkId) : null,
        tripId, uid: myUid, meName, readOnly: !canAnswerQuiz, db, fs,
        onComplete: prof => {
          parkProfile = prof;
          if (meta.canEdit && Number.isFinite(Number(prof?.minChildHeightCm))) {
            const cm = Number(prof.minChildHeightCm);
            session.patchShared({ minChildHeightCm: cm, kids: cm > 0 && cm <= 122 }, cm > 0 ? `altura até ${cm} cm` : "sem restrição de altura", { isSim });
          }
          showToast("Estratégia aplicada para todo o grupo");
          render();
        },
        onSkip: prof => { parkProfile = prof; render(); },
      });
    };
    root.querySelector("#vgProfileBtn")?.addEventListener("click", () => { haptic(); openQuizFlow(); });

    // Lightning Lane bindings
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
      showToast(`Lightning Lane salva: ${rideName}`);
    });
    root.querySelectorAll("[data-lluse]").forEach(btn => {
      btn.onclick = () => {
        haptic(16);
        const nextLLs = (s.lightningLanes || []).map(ll => ll.id === btn.dataset.lluse ? { ...ll, used: true } : ll);
        session.patchShared({ lightningLanes: nextLLs }, "usou Lightning Lane", { isSim });
      };
    });
    root.querySelectorAll("[data-lldel]").forEach(btn => {
      btn.onclick = () => {
        haptic();
        const nextLLs = (s.lightningLanes || []).filter(ll => ll.id !== btn.dataset.lldel);
        session.patchShared({ lightningLanes: nextLLs }, "removeu Lightning Lane", { isSim });
      };
    });

    // Roteiro drawer actions
    root.querySelectorAll("[data-pin]").forEach(btn => {
      btn.onclick = () => {
        haptic();
        planBOpen = false;
        session.patchShared({ active: true, pin: btn.dataset.pin, prevPin: p?.id || null, step: "idle" }, "escolheu destino", { isSim });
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
        session.patchShared({ done, skip, pin: s.pin === id ? null : s.pin }, "atualizou roteiro do parque", { isSim });
      };
    });
    root.querySelector("[data-done-now]")?.addEventListener("click", () => {
      haptic(18);
      if (!p) return;
      const nextLLs = p.isLightningLane && p.llWindow
        ? (s.lightningLanes || []).map(ll => ll.id === p.llWindow.id ? { ...ll, used: true } : ll)
        : s.lightningLanes;
      avoid.clear(); previousId = null;
      session.patchShared({
        done: [...new Set([...s.done, p.id])],
        land: p.land || s.land,
        pin: null, prevPin: null, step: "idle", crisis: null,
        lightningLanes: nextLLs,
      }, `concluiu ${p.name}`, { isSim });
      if (isSim) sim.advanceMinutes((p.waitMin || 20) + (p.durationMin || 8), kb);
      showToast(`Concluída: ${p.name}`);
    });

    // Modal: Mudar planos
    root.querySelector("#v27PlansBd")?.addEventListener("click", e => {
      if (e.target.id === "v27PlansBd" || e.target.closest("[data-close-plans]")) {
        changePlansOpen = false; render();
      }
    });
    root.querySelectorAll("[data-plan-act]").forEach(btn => {
      btn.onclick = () => {
        haptic(14);
        const act = btn.dataset.planAct;
        changePlansOpen = false;
        if (act === "ride_closed") {
          if (p) {
            avoid.add(p.id);
            previousId = null;
            session.patchShared({ pin: null, prevPin: null, step: "idle", crisis: "ride_down" }, `pulou ${p.name} (fechada)`, { isSim });
            showToast(`${p.name} pulada — recalculando próxima opção`);
          }
          return;
        }
        const nextC = s.crisis === act ? null : act;
        session.patchShared({ crisis: nextC, pin: null, step: "idle" }, nextC ? "mudou planos" : "voltou ao plano normal", { isSim });
      };
    });
    root.querySelector("#v27PlanHeight")?.addEventListener("change", e => {
      haptic();
      const cm = Number(e.target.value) || 0;
      session.patchShared({ minChildHeightCm: cm, kids: cm > 0 && cm <= 122 }, cm > 0 ? `altura até ${cm} cm` : "sem restrição de altura", { isSim });
    });
    root.querySelector("#v27PlanSingle")?.addEventListener("click", () => {
      haptic();
      session.patchShared({ singleRider: !s.singleRider }, "ajustou Single Rider", { isSim });
    });
    root.querySelector("#v27PlanGroup")?.addEventListener("click", () => {
      haptic();
      changePlansOpen = false;
      render();
      launchGuidedMap(others.length ? "group" : "all");
    });
    root.querySelector("#v27ClearCrisis")?.addEventListener("click", () => {
      haptic();
      changePlansOpen = false;
      session.patchShared({ crisis: null, pin: null }, "voltou ao plano normal", { isSim });
    });

    // Modal: Ajustes do parque
    root.querySelector("#v27SettingsBd")?.addEventListener("click", e => {
      if (e.target.id === "v27SettingsBd" || e.target.closest("[data-close-settings]")) {
        settingsOpen = false; render();
      }
    });
    root.querySelector("#v27SetQuiz")?.addEventListener("click", () => {
      haptic(); settingsOpen = false; render(); openQuizFlow();
    });
    root.querySelector("#v27SetLock")?.addEventListener("click", () => {
      haptic();
      const nextLock = !s.leaderOnly;
      session.patchShared({ leaderOnly: nextLock }, nextLock ? "ativou trava de organizador" : "liberou edição para o grupo", { isSim: false });
      showToast(nextLock ? "Somente o organizador edita" : "Todos do grupo podem editar");
    });
    root.querySelector("#v27SetSim")?.addEventListener("click", () => {
      haptic(); settingsOpen = false;
      sim.setActive(!isSim, kb, parkName, tripPeople(), myUid);
    });
    root.querySelector("#v27SetLab")?.addEventListener("click", () => {
      haptic(); settingsOpen = false; openLab();
    });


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
  else if (!sim?.isActive?.() && getClosingMin) {
    getClosingMin(parkName, currentDay.id).then(m => { if (alive() && Number.isFinite(m)) { realClosingMin = m; render(); } }).catch(() => {});
  }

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
      // P2: Só abre o questionário automaticamente ANTES da visita — nunca interrompe quem já está no parque!
      if (!isToday() && canAnswerQuiz && (!parkProfile || (!parkProfile.completed && !parkProfile.skipped))) {
        openParkQuizModal({
          parkId: orlandoParkId,
          existingProfile: parkProfile,
          carryover: findResortCarryover(tripId, orlandoParkId),
          tripId, uid: myUid, meName, readOnly: false, db, fs,
          onComplete: prof => {
            parkProfile = prof;
            showToast("Estratégia aplicada para todo o grupo");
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
}
