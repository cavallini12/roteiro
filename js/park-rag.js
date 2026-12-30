/* =========================================================
   VOYA HYBRID RAG v2 — Camada Local Offline + Worker Remoto (100% Texto)
   ========================================================= */
import { findKbPark, findKbRide } from "./park-engine.js";

const RAG_WORKER_URL = "https://voya-travel-rag-dev.cuiatec.workers.dev/query";
export const ALLOWED_RAG_STATUSES = new Set(["published", "approved", "review_for_test"]);
const remoteCache = new Map();
let kbPromise = null;

export async function loadParkKB(url = "./data/park-rag-kb.json") {
  if (!kbPromise) {
    kbPromise = fetch(url)
      .then(r => { if (!r.ok) throw new Error("KB HTTP " + r.status); return r.json(); })
      .catch(err => { console.warn("[Voya KB]", err); kbPromise = null; return null; });
  }
  return kbPromise;
}

export function retrieveLocalTactics(kb, { parkName, rideName, land, crisis, profile = {} }) {
  const kbPark = findKbPark(kb, parkName);
  const kbRide = findKbRide(kbPark, rideName);
  const playbook = crisis && kb?.crisisPlaybooks?.[crisis] ? kb.crisisPlaybooks[crisis] : null;
  const tips = [];

  if (kbRide) {
    if (kbRide.lockers === "free_inside_queue") {
      tips.push("Armários gratuitos ficam DENTRO da fila — não precisa parar antes da entrada.");
    } else if (kbRide.lockers === "free_mandatory") {
      tips.push("Armário gratuito obrigatório na entrada: guarde mochilas antes de entrar na fila.");
    }
    if (profile.kidsUnder120 && kbRide.heightCm > 120 && kbRide.childSwap) {
      tips.push(`Altura mínima ${kbRide.heightCm} cm: peça Child Swap (Rider Switch) ao funcionário na entrada.`);
    }
    if (profile.singleRiderOk && kbRide.singleRider) {
      tips.push("Possui fila Single Rider — ótimo atalho se o grupo topar ir separado.");
    }
    for (const t of (kbRide.tips || [])) {
      if (!tips.includes(t)) tips.push(t);
    }
  }

  const area = land || kbRide?.land;
  const coolDown = area && kbPark?.coolDownSpots?.[area] ? kbPark.coolDownSpots[area] : null;
  const dining = area && kbPark?.diningSpots?.[area] ? kbPark.diningSpots[area] : null;

  return {
    kbPark, kbRide, playbook,
    tips: tips.slice(0, 3),
    primaryTip: tips[0] || playbook?.tactics?.[0] || kbPark?.ropeDropStrategy || "",
    coolDown, dining,
    source: kbRide || playbook ? "local_kb" : "none",
  };
}

export async function queryHybridRag({
  kb,
  parkName,
  rideName = "",
  land = "",
  crisis = null,
  weather = "clear",
  profile = {},
  ragTags = [],
  question = "",
  getToken = null,
  onUsage = null,
}) {
  const local = retrieveLocalTactics(kb, { parkName, rideName, land, crisis, profile });
  const scope = { destination: "orlando", park: local.kbPark?.id || undefined };
  const diag = { localHit: local.tips.length > 0 || !!local.playbook, remoteState: "skipped", remoteSelected: [], ms: 0 };
  const t0 = performance.now();
  let remoteMatches = [];

  if (navigator.onLine && typeof getToken === "function" && (question || rideName || crisis)) {
    const q = question || [parkName, rideName, crisis, "dicas operacionais fila armario"].filter(Boolean).join(" ");
    const cacheKey = JSON.stringify([scope.park, rideName, crisis, q]);
    const hit = remoteCache.get(cacheKey);
    if (hit && Date.now() - hit.at < 300000) {
      remoteMatches = hit.matches;
      diag.remoteState = "cache";
      diag.remoteSelected = remoteMatches.map(m => m.id);
    } else {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      try {
        const token = await getToken();
        onUsage?.("rag");
        const res = await fetch(RAG_WORKER_URL, {
          method: "POST",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({
            ...scope,
            question: q,
            context: { ride: rideName || null, land: land || null, weather, crisis, ragTags, profile },
          }),
          signal: ctrl.signal,
        });
        if (res.ok) {
          const body = await res.json();
          remoteMatches = (body.matches || [])
            .filter(m =>
              ALLOWED_RAG_STATUSES.has(m.status) &&
              typeof m.text === "string" &&
              Number.isFinite(m.score) &&
              m.score >= 0.54 &&
              (m.destination === "global" || !scope.park || m.park === scope.park || m.destination === scope.destination)
            )
            .slice(0, 3);
          diag.remoteState = "ok";
          diag.remoteSelected = remoteMatches.map(m => m.id);
          if (remoteCache.size >= 50) remoteCache.clear();
          remoteCache.set(cacheKey, { at: Date.now(), matches: remoteMatches });
        } else {
          diag.remoteState = "error_http_" + res.status;
        }
      } catch {
        diag.remoteState = "offline_or_timeout";
      } finally {
        clearTimeout(timer);
      }
    }
  }

  diag.ms = Math.round(performance.now() - t0);
  const mergedContext = JSON.stringify({
    tacticalLocal: {
      ride: local.kbRide?.name || null,
      tips: local.tips,
      playbook: local.playbook ? { title: local.playbook.title, tactics: local.playbook.tactics } : null,
      dining: local.dining || null,
      coolDown: local.coolDown || null,
    },
    remoteAcervo: remoteMatches.map(m => ({ id: m.id, text: m.text, score: m.score })),
  });

  return {
    local, remoteMatches, mergedContext,
    cardTip: local.primaryTip || remoteMatches[0]?.text || "",
    diag,
  };
}

export function buildHumanGuideSpeech(packet, rag) {
  if (!packet) return "Seu roteiro está pronto. Abra a lista para escolher ou ajustar a ordem do dia.";
  if (packet.status === "SAFETY_STOP") {
    return rag?.local?.playbook?.voiceLead || "Alerta oficial ativo no parque. Procure abrigo coberto e siga os funcionários.";
  }
  if (packet.status === "PARK_CLOSED") {
    return "O parque encerrou hoje. Boa hora para sair com calma e revisar o roteiro de amanhã.";
  }
  if (packet.status === "ANCHOR_SOON") {
    if (packet.primary?.blockedOptionDelayMin) {
      return `Outra parada atrasaria ${packet.primary.name} em ${packet.primary.blockedOptionDelayMin} min (chegada às ${packet.primary.blockedOptionArrival}). Siga direto em ${packet.primary.walkMin} min (${packet.primary.marginToAnchorMin} min de folga).`;
    }
    return `Hora de ir para ${packet.primary.name}: são cerca de ${packet.primary.walkMin} min a pé para chegar com ${packet.primary.marginToAnchorMin ?? 0} min de folga.`;
  }
  if (packet.status === "DINING_PIVOT") {
    const p = packet.primary;
    return `Boa parada no ${p.name} — ${p.mobileOrder ? "peça pelo Mobile Order enquanto caminha" : "opção rápida na sua área"}. ${p.diningTip || ""}`.trim();
  }
  if (packet.status === "NO_OPTION") {
    return "Nenhuma atração pendente cabe com folga agora. Abra Mudar planos ou revise o roteiro do parque.";
  }

  const p = packet.primary;
  const parts = [];

  if (p.isLightningLane && p.llWindow) {
    parts.push(p.llMinsLeft <= 25
      ? `Sua Lightning Lane vence em ${p.llMinsLeft} min — vá direto para a entrada rápida.`
      : `Janela de Lightning Lane aberta até ${p.llWindow.endMin ? String(Math.floor(p.llWindow.endMin / 60)).padStart(2, "0") + ":" + String(p.llWindow.endMin % 60).padStart(2, "0") : "breve"}.`);
  } else if (packet.crisis === "rain_storm") {
    parts.push("Opção coberta para aproveitar enquanto a chuva passa.");
  } else if (p.waitSource === "live" && p.waitDeltaPct !== null && p.waitDeltaPct <= -25) {
    parts.push(`Fila ${Math.abs(p.waitDeltaPct)}% abaixo da média deste horário.`);
  } else if (p.waitSource === "unknown") {
    parts.push("Tempo de fila ainda sem confirmação — confira na placa ao chegar.");
  }

  if (packet.anchorInfo && Number.isFinite(p.marginToAnchorMin)) {
    if (p.marginToAnchorMin >= 15) {
      parts.push(`Cabe com ${p.marginToAnchorMin} min de folga antes de ${packet.anchorInfo.label}.`);
    } else if (p.marginToAnchorMin >= 0) {
      parts.push(`Chega em cima da hora (${p.marginToAnchorMin} min de folga) para ${packet.anchorInfo.label}.`);
    } else {
      parts.push(`Atenção: atrasaria ${packet.anchorInfo.label} em ${Math.abs(p.marginToAnchorMin)} min.`);
    }
  } else if (packet.anchorInfo?.land && p.land && packet.anchorInfo.land === p.land) {
    parts.push(`Fica em ${p.land}, evitando atravessar o parque de novo.`);
  }

  const localTip = rag?.local?.tips?.[0];
  if (localTip && parts.length < 2) {
    parts.push(localTip);
  }

  if (!parts.length) {
    parts.push(p.land
      ? `Melhor encaixe agora em ${p.land} para manter o dia fluindo.`
      : "Melhor equilíbrio entre distância e espera para este momento.");
  }

  return parts.slice(0, 2).join(" ");
}
