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
  if (!packet) return "Seu roteiro está pronto. Quando quiser, ative o Modo Parque para acompanhar as filas ao vivo.";
  if (packet.status === "SAFETY_STOP") return rag?.local?.playbook?.voiceLead || "Alerta oficial ativo no parque. Procure abrigo coberto e siga as orientações dos funcionários.";
  if (packet.status === "PARK_CLOSED") return "O parque encerrou o expediente hoje. Boa hora para ir saindo com calma ou aproveitar as lojas da entrada.";
  if (packet.status === "ANCHOR_SOON") return `Hora de proteger ${packet.primary.name}: são ${packet.primary.walkMin} minutos de caminhada até lá. Vamos sair agora com calma.`;
  if (packet.status === "DINING_PIVOT") {
    const p = packet.primary;
    return `Vamos comer no ${p.name} agora — ${p.mobileOrder ? "já faça o Mobile Order pelo app enquanto caminhamos" : "fica a poucos minutos daqui"}. ${p.diningTip || ""}`.trim();
  }
  if (packet.status === "NO_OPTION") return "Não encontrei outra atração que caiba com folga nessa janela. Que tal fazer uma pausa rápida ou ajustar os filtros?";

  const p = packet.primary;
  const tip = rag?.local?.tips?.[0] ? ` Dica rápida: ${rag.local.tips[0]}` : "";
  if (p.isLightningLane && p.llWindow) {
    const urg = p.llMinsLeft <= 25
      ? `Atenção: sua Lightning Lane de ${p.name} vence em ${p.llMinsLeft} min! `
      : `Sua janela de Lightning Lane para ${p.name} já está aberta! `;
    return `${urg}São ${p.walkMin} min de caminhada e fila rápida de ~${p.waitMin} min.${tip}`.trim();
  }

  const opp = (p.waitDeltaPct !== null && p.waitDeltaPct <= -25)
    ? `A fila caiu para ${p.waitMin} minutos (${Math.abs(p.waitDeltaPct)}% abaixo do normal agora).`
    : `Está com ${p.waitMin ?? "poucos"} minutos de fila e fica a ${p.walkMin} minutos a pé.`;

  const prefix = packet.crisis === "rain_storm"
    ? `Com a chuva, vamos para ${p.name}, que é coberta. `
    : packet.crisis === "ride_down"
    ? `Sem perder tempo: vamos pivotar para ${p.name}. `
    : `Próxima parada: ${p.name}. `;

  return `${prefix}${opp}${tip} Se preferir outra opção, toque em Trocar.`.trim();
}
