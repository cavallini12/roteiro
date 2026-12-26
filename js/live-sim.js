/* =========================================================
   VOYA LIVE SIMULATOR v19.0.0 — Ensaio Conectado ao App Real
   - Permite ensaiar Magic Kingdom (25/jan) direto de Brasília
   - Decision Engine 3.0 completo: Lightning Lane, Shows, Fechamento (22:00),
     Live Walk (metros/ETA), eventos de fila/chuva/DOWN e Radar do Grupo
   - ZERO gravações no Firestore enquanto ativo
   ========================================================= */
import { findKbPark, typicalWaitForHour, fmtMinutes, walkMinutes, isDisneyPark } from "./park-engine.js";
import { PARK_GPS_ANCHORS } from "./group-presence.js";

const FALLBACK_COMPANIONS = [
  { uid: "sim-igor", name: "Igor", color: "#ea580c" },
  { uid: "sim-joana", name: "Joana", color: "#059669" },
  { uid: "sim-vanessa", name: "Vanessa", color: "#db2777" },
];

const SIM_SHOWS_BY_PARK = {
  mk: [
    { id: "sh-mk-1", name: "Mickey's Magical Friendship Faire", startMin: 735, land: "Fantasyland" }, // 12:15
    { id: "sh-mk-2", name: "Disney Festival of Fantasy Parade", startMin: 900, land: "Main Street" }, // 15:00
    { id: "sh-mk-3", name: "Happily Ever After (Fogos)", startMin: 1260, land: "Main Street" }, // 21:00
  ],
  epc: [
    { id: "sh-epc-1", name: "Luminous The Symphony of Us", startMin: 1260, land: "World Showcase" },
  ],
  hs: [
    { id: "sh-hs-1", name: "Indiana Jones Epic Stunt Spectacular", startMin: 720, land: "Echo Lake" },
    { id: "sh-hs-2", name: "Fantasmic!", startMin: 1230, land: "Sunset Boulevard" },
  ],
  ak: [
    { id: "sh-ak-1", name: "Festival of the Lion King", startMin: 660, land: "Africa" },
  ],
  ioa: [
    { id: "sh-ioa-1", name: "Triwizard Spirit Rally", startMin: 690, land: "Hogsmeade" },
  ],
};

export function createLiveSimulator() {
  const listeners = new Set();
  const urlParams = new URLSearchParams(location.search);
  let active = urlParams.get("sim") === "1";
  let preferredPark = urlParams.get("park") || null;
  let parkId = "mk";
  let nowMin = 540; // 09:00
  let closingMin = 1320; // 22:00
  let anchorMin = 750; // 12:30
  let anchorDone = false;
  let weather = "clear";
  let timer = null;
  let overrides = new Map();
  let simOthers = [];
  let walkSim = null;
  let lastBanner = "";

  const emit = () => listeners.forEach(fn => { try { fn(); } catch {} });

  function initForPark(kb, targetParkNameOrId, tripPeople = [], myUid = "") {
    const kbPark = findKbPark(kb, targetParkNameOrId || preferredPark || "Magic Kingdom") || kb?.parks?.[0];
    if (!kbPark) return null;
    if (parkId !== kbPark.id || !simOthers.length) {
      parkId = kbPark.id;
      closingMin = kbPark.id === "ak" ? 1140 : 1320;
      overrides.clear();
      walkSim = null;
      seedGroup(kbPark, tripPeople, myUid);
    }
    return kbPark;
  }

  function seedGroup(kbPark, tripPeople = [], myUid = "") {
    const lands = kbPark.lands || ["Main Street"];
    const anchors = PARK_GPS_ANCHORS[kbPark.id]?.lands || {};
    const realOthers = (tripPeople || [])
      .filter(p => !myUid || p.uid !== myUid)
      .slice(0, 4)
      .map(p => ({ uid: p.uid || ("sim-" + p.id), name: p.name, color: p.color || "#38bdf8" }));
    const roster = realOthers.length ? realOthers : FALLBACK_COMPANIONS;

    simOthers = roster.map((p, idx) => {
      const land = lands[(idx + 1) % lands.length];
      const base = anchors[land] || PARK_GPS_ANCHORS[kbPark.id]?.center || [28.4188, -81.5812];
      const jitterLat = (idx - 1) * 0.00028;
      const jitterLng = (idx % 2 === 0 ? 1 : -1) * 0.00024;
      return {
        uid: p.uid, name: p.name, color: p.color, land,
        lat: +(base[0] + jitterLat).toFixed(6),
        lng: +(base[1] + jitterLng).toFixed(6),
        updatedAt: Date.now() - (idx + 1) * 90_000,
        freshness: idx === 0 ? "há 1 min" : `há ${idx + 2} min`,
        simulated: true,
      };
    });
  }

  function moveGroup(kb) {
    const kbPark = findKbPark(kb, parkId);
    if (!kbPark || !simOthers.length) return;
    const lands = kbPark.lands || [];
    const anchors = PARK_GPS_ANCHORS[kbPark.id]?.lands || {};
    simOthers = simOthers.map((m, idx) => {
      const curIdx = lands.indexOf(m.land);
      const nextLand = lands[(curIdx + 1 + (idx % 2)) % lands.length] || lands[0];
      const base = anchors[nextLand] || [m.lat, m.lng];
      return {
        ...m, land: nextLand,
        lat: +(base[0] + (Math.random() - 0.5) * 0.0004).toFixed(6),
        lng: +(base[1] + (Math.random() - 0.5) * 0.0004).toFixed(6),
        updatedAt: Date.now(), freshness: "agora",
      };
    });
    lastBanner = "👥 Posição do grupo atualizada no mapa (ensaio).";
    emit();
  }

  function getRideSimState(kbRide) {
    if (!kbRide) return { wait: 25, status: "OPERATING" };
    const ov = overrides.get(kbRide.id);
    const baseWait = typicalWaitForHour(kbRide, nowMin) ?? 25;
    return {
      wait: ov && Number.isFinite(ov.wait) ? ov.wait : baseWait,
      status: ov?.status || "OPERATING",
    };
  }

  function buildSimulatedLL(kb) {
    const kbPark = findKbPark(kb, parkId);
    if (!kbPark || !isDisneyPark(kbPark)) return null;
    const headliner = kbPark.rides.find(r => /tron|seven dwarfs|cosmic|rise|flight/i.test(r.name)) || kbPark.rides[0];
    const startMin = Math.max(nowMin, nowMin - 5); // já aberta agora para testar imediatamente
    const endMin = Math.min(closingMin - 15, startMin + 60);
    lastBanner = `⚡ Lightning Lane simulada: ${headliner.name} (${fmtMinutes(startMin)}–${fmtMinutes(endMin)}).`;
    emit();
    return {
      id: "sim-ll-" + Date.now().toString(36),
      rideName: headliner.name,
      startMin,
      endMin,
      type: /tron|seven dwarfs|rise|flight|cosmic/i.test(headliner.name) ? "single" : "multi",
      used: false,
    };
  }

  function startWalk(kbPark, fromLand, targetRide) {
    const mins = walkMinutes(kbPark, fromLand, targetRide.land) ?? 5;
    const totalMeters = Math.max(80, mins * 65);
    walkSim = {
      targetId: targetRide.id, targetName: targetRide.name,
      fromLand, toLand: targetRide.land,
      totalMeters, remainingMeters: totalMeters, progress: 0, arrived: false,
    };
    emit();
  }

  function stepWalk(stepMeters = 95) {
    if (!walkSim || walkSim.arrived) return false;
    walkSim.remainingMeters = Math.max(0, walkSim.remainingMeters - stepMeters);
    walkSim.progress = Math.min(1, 1 - walkSim.remainingMeters / walkSim.totalMeters);
    nowMin = Math.min(1380, nowMin + 1);
    if (walkSim.remainingMeters <= 30) {
      walkSim.remainingMeters = 0; walkSim.progress = 1; walkSim.arrived = true;
      lastBanner = `📍 Você chegou na entrada de ${walkSim.targetName}!`;
    }
    emit();
    return walkSim.arrived;
  }

  function clearWalk() { walkSim = null; emit(); }

  function advanceMinutes(delta, kb) {
    nowMin = Math.min(1380, nowMin + delta);
    if (walkSim && !walkSim.arrived) stepWalk(delta * 65);
    if (kb && simOthers.length && delta >= 15) moveGroup(kb);
    emit();
  }

  function triggerDrop(kb) {
    const kbPark = findKbPark(kb, parkId);
    if (!kbPark) return null;
    const cand = kbPark.rides
      .map(r => ({ r, st: getRideSimState(r) }))
      .filter(x => x.st.status === "OPERATING" && x.st.wait >= 35)
      .sort((a, b) => b.st.wait - a.st.wait)[0] || { r: kbPark.rides[0], st: { wait: 40 } };
    const newWait = Math.max(10, Math.round((cand.st.wait * 0.45) / 5) * 5);
    overrides.set(cand.r.id, { wait: newWait, status: "OPERATING" });
    lastBanner = `⚡ Oportunidade: ${cand.r.name} caiu de ${cand.st.wait} para ${newWait} min!`;
    emit();
    return { ride: cand.r, from: cand.st.wait, to: newWait };
  }

  function triggerDown(kb, currentRideName) {
    const kbPark = findKbPark(kb, parkId);
    if (!kbPark) return null;
    const hit = kbPark.rides.find(r => r.name === currentRideName) || kbPark.rides[0];
    overrides.set(hit.id, { wait: 0, status: "DOWN" });
    walkSim = null;
    lastBanner = `🔧 ${hit.name} parou temporariamente (DOWN). O Concierge recalculou a rota.`;
    emit();
    return hit;
  }

  function toggleWeatherRain() {
    weather = weather === "rain" ? "clear" : "rain";
    lastBanner = weather === "rain"
      ? "⛈ Tempestade simulada: atrações externas pausadas."
      : "☀ Tempo normalizado no parque.";
    emit();
    return weather;
  }

  function toggleClock(kb) {
    if (timer) { clearInterval(timer); timer = null; }
    else {
      timer = setInterval(() => {
        if (!active) { clearInterval(timer); timer = null; return; }
        if (walkSim && !walkSim.arrived) stepWalk(85);
        else advanceMinutes(5, kb);
      }, 2200);
    }
    emit();
  }

  function reset(kb, tripPeople, myUid) {
    if (timer) { clearInterval(timer); timer = null; }
    nowMin = 540; anchorMin = 750; anchorDone = false; weather = "clear";
    overrides.clear(); walkSim = null;
    lastBanner = "↺ Ensaio reiniciado às 09:00.";
    const kbPark = findKbPark(kb, parkId);
    if (kbPark) seedGroup(kbPark, tripPeople, myUid);
    emit();
  }

  function setActive(on, kb, parkNameOrId, tripPeople, myUid) {
    active = !!on;
    if (!active) {
      if (timer) { clearInterval(timer); timer = null; }
      walkSim = null; lastBanner = "";
    } else if (kb) {
      initForPark(kb, parkNameOrId, tripPeople, myUid);
      lastBanner = "🧪 Ensaio Live ativo · nenhum dado real é alterado.";
    }
    emit();
  }

  return {
    isActive: () => active,
    isClockRunning: () => !!timer,
    getNowMin: () => nowMin,
    getNowText: () => fmtMinutes(nowMin),
    getClosingMin: () => closingMin,
    getShows: () => SIM_SHOWS_BY_PARK[parkId] || [],
    getAnchorMin: () => (anchorDone ? null : anchorMin),
    confirmAnchor: () => { anchorDone = true; lastBanner = "🍽 Compromisso das 12:30 confirmado."; emit(); },
    getWeather: () => weather,
    getWalkSim: () => walkSim,
    getBanner: () => lastBanner,
    getOthers: () => simOthers,
    getParkId: () => parkId,
    initForPark,
    getRideSimState,
    buildSimulatedLL,
    startWalk,
    stepWalk,
    clearWalk,
    advanceMinutes,
    triggerDrop,
    triggerDown,
    toggleWeatherRain,
    moveGroup,
    toggleClock,
    reset,
    setActive,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
