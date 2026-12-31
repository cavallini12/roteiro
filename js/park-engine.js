/* =========================================================
   VOYA DECISION ENGINE 4.0 (v27.0.0) — Determinístico e Honesto
   - Classificação estrita: separa atrações de refeições, reservas e logística
   - Transparência de fonte: "live" | "estimate" | "unknown" (nunca inventa saída exata sem fila)
   - Relógio do próximo compromisso: calcula walkToAnchor, chegada e folga exata
   - Suporte a Disney Lightning Lane (Multi/Single Pass), fechamento e perfil Voya
   ========================================================= */
export const normParkText = s =>
  String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function isDisneyPark(kbPark, parkName = "") {
  if (kbPark && ["mk", "epc", "hs", "ak"].includes(kbPark.id)) return true;
  if (kbPark?.resort && /disney/i.test(kbPark.resort)) return true;
  return /magic kingdom|epcot|hollywood studios|animal kingdom|disney/i.test(parkName || "");
}

export function findKbPark(kb, parkName) {
  if (!kb?.parks || !parkName) return null;
  const n = normParkText(parkName);
  return kb.parks.find(p =>
    normParkText(p.name) === n ||
    normParkText(p.id) === n ||
    (p.aliases || []).some(a => normParkText(a) === n || n.includes(normParkText(a)))
  ) || null;
}

export function findKbRide(kbPark, rideName) {
  if (!kbPark?.rides || !rideName) return null;
  const n = normParkText(rideName);
  return kbPark.rides.find(r =>
    normParkText(r.name) === n ||
    (r.aliases || []).some(a => normParkText(a) === n || n.includes(normParkText(a)) || normParkText(a).includes(n))
  ) || null;
}

/**
 * Separa atrações reais de refeições, reservas, logística e espetáculos genéricos.
 * Garante que "Pausa para almoço" ou "Saída do parque" NUNCA sejam recomendadas como atração.
 */
export function classifyParkActivity(txt = "", kbPark = null) {
  if (!txt || !String(txt).trim()) return "logistics";
  if (kbPark && findKbRide(kbPark, txt)) return "ride";
  const plain = String(txt).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(almoco|jantar|lanche|cafe da manha|pausa para almoco|pausa|descanso|restaurante|refeicao|comer|table service|dining|lounge|cantina)\b/.test(plain)) {
    return "dining";
  }
  if (/\b(chegada|entrada|saida|retorno|estacionamento|transporte|uber|onibus|monorail|ferry|hotel|check-?in|check-?out|voo|aeroporto|encontro|reuniao)\b/.test(plain)) {
    return "logistics";
  }
  if (/\b(espetaculo noturno|fogos|fireworks|parada|desfile|happily ever after|fantasmic|luminous|cinesational|starlight)\b/.test(plain)) {
    return "show";
  }
  if (/^(world showcase|celestial park|seuss landing|trilhas de animais)$/i.test(plain.trim())) {
    return "area";
  }
  return "ride";
}

export function walkMinutes(kbPark, fromLand, toLand, fallbackSame = 4, fallbackOther = 9) {
  if (!fromLand || !toLand) return null;
  if (fromLand === toLand) return kbPark?.walkMatrix?.[fromLand]?.[toLand] ?? fallbackSame;
  const m = kbPark?.walkMatrix?.[fromLand]?.[toLand];
  return Number.isFinite(m) ? m : fallbackOther;
}

export function typicalWaitForHour(kbRide, nowMin) {
  if (!kbRide?.waitCurve) return null;
  const hr = Math.max(8, Math.min(21, Math.floor(nowMin / 60)));
  if (Number.isFinite(kbRide.waitCurve[String(hr)])) return kbRide.waitCurve[String(hr)];
  const keys = Object.keys(kbRide.waitCurve).map(Number).sort((a, b) => a - b);
  if (!keys.length) return null;
  const nearest = keys.reduce((best, k) => Math.abs(k - hr) < Math.abs(best - hr) ? k : best, keys[0]);
  return kbRide.waitCurve[String(nearest)] ?? null;
}

export function fmtMinutes(m) {
  const clamped = Math.max(0, Math.min(1439, Math.round(m)));
  return String(Math.floor(clamped / 60)).padStart(2, "0") + ":" + String(clamped % 60).padStart(2, "0");
}

export function parseHHMM(str) {
  const m = String(str || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Extrai o próximo compromisso com horário marcado da agenda real do dia
 * (ex.: 10:15 Space Mountain, 12:30 Almoço reservado, 15:00 Encontro do grupo).
 */
export function extractNextAgendaAnchor(agenda = [], nowMin = 600, kbPark = null) {
  if (!Array.isArray(agenda) || !agenda.length) return null;
  const upcoming = agenda
    .filter(x => x && !x.done && x.t && /^\d{1,2}:\d{2}$/.test(String(x.t).trim()))
    .map(x => {
      const min = parseHHMM(x.t);
      const kbRide = kbPark ? findKbRide(kbPark, x.txt) : null;
      const landMatch = (kbPark?.lands || []).find(l => normParkText(x.txt).includes(normParkText(l)));
      const kind = classifyParkActivity(x.txt, kbPark);
      return {
        min,
        timeText: fmtMinutes(min),
        label: x.txt || "Compromisso agendado",
        land: kbRide?.land || landMatch || null,
        kind,
        isMeal: kind === "dining" || /almo[cç]o|jantar|caf[eé]|restaurante|reserva|table|dining/i.test(x.txt || ""),
      };
    })
    .filter(x => Number.isFinite(x.min) && x.min >= nowMin - 5)
    .sort((a, b) => a.min - b.min);
  return upcoming[0] || null;
}

export function evaluateParkDecision({
  kbPark,
  items = [],
  nowMin = 600,
  anchorMin = null,
  anchorLand = null,
  anchorLabel = "Compromisso agendado",
  currentLand = null,
  weather = "clear",
  crisis = null,
  profile = {},
  previousId = null,
  pinnedId = null,
  bufferMin = 15,
  hysteresisPts = 12,
  lightningLanes = [],
  closingMin = null,
  shows = [],
  doneCount = 0,
}) {
  const effectiveCrisis =
    weather === "alert" ? "safety_alert" :
    crisis || (weather === "rain" ? "rain_storm" : weather === "heat" ? "high_heat" : null);

  const anchorInfo = Number.isFinite(anchorMin)
    ? { min: anchorMin, timeText: fmtMinutes(anchorMin), label: anchorLabel, land: anchorLand || null }
    : null;

  const upcomingShow = (shows || [])
    .filter(sh => sh && Number.isFinite(sh.startMin) && sh.startMin > nowMin + 8 && sh.startMin <= nowMin + 60)
    .sort((a, b) => a.startMin - b.startMin)[0] || null;
  const showMeta = upcomingShow ? {
    name: upcomingShow.name,
    startMin: upcomingShow.startMin,
    startsInMin: Math.max(1, Math.round(upcomingShow.startMin - nowMin)),
    timeText: fmtMinutes(upcomingShow.startMin),
    land: upcomingShow.land || null,
  } : null;

  if (weather === "alert") {
    return {
      status: "SAFETY_STOP", urgency: "URGENT", crisis: "safety_alert",
      primary: null, backup: null, excluded: [], upcomingShow: showMeta, pacingHint: null, anchorInfo,
      reasons: ["Alerta oficial de segurança ativo — procure abrigo e siga os funcionários do parque."],
      ragTags: [`park:${kbPark?.id || "generic"}`, "crisis:safety", "official:alert"],
    };
  }

  if (Number.isFinite(closingMin) && nowMin >= closingMin) {
    return {
      status: "PARK_CLOSED", urgency: "NORMAL", crisis: null,
      primary: null, backup: null, excluded: [], upcomingShow: showMeta, pacingHint: null, anchorInfo,
      closingMin,
      reasons: [`O parque encerrou às ${fmtMinutes(closingMin)}. Hora de planejar a saída com calma.`],
      ragTags: [`park:${kbPark?.id || "generic"}`, "timing:closing"],
    };
  }

  const validLLs = (lightningLanes || [])
    .filter(ll => ll && !ll.used && Number.isFinite(ll.startMin) && Number.isFinite(ll.endMin) && ll.endMin > nowMin + 5)
    .sort((a, b) => a.startMin - b.startMin);

  const upcomingLL = validLLs.find(ll => ll.startMin > nowMin + 10 && ll.startMin <= nowMin + 65) || null;
  const upcomingLLRide = upcomingLL ? findKbRide(kbPark, upcomingLL.rideName) : null;
  const upcomingLLLand = upcomingLLRide?.land || null;

  // Compromisso iminente da agenda real
  if (Number.isFinite(anchorMin)) {
    const walkAnchor = walkMinutes(kbPark, currentLand, anchorLand) ?? 8;
    const minsLeft = anchorMin - nowMin;
    if (minsLeft <= walkAnchor + bufferMin) {
      return {
        status: "ANCHOR_SOON", urgency: "URGENT", crisis: "anchor_soon",
        primary: {
          id: "anchor", name: anchorLabel, land: anchorLand || currentLand || "Parque",
          walkMin: walkAnchor, waitMin: 0, waitSource: "live", durationMin: 45,
          arrivalTime: fmtMinutes(nowMin + walkAnchor),
          finishTime: fmtMinutes(nowMin + walkAnchor + 45),
          walkToAnchor: 0,
          anchorArrivalTime: fmtMinutes(nowMin + walkAnchor),
          marginToAnchorMin: Math.max(0, minsLeft - walkAnchor),
        },
        backup: null, excluded: [], upcomingShow: showMeta, pacingHint: null, anchorInfo,
        reasons: [
          `Faltam ${Math.max(0, minsLeft)} min para ${anchorLabel} (${fmtMinutes(anchorMin)}).`,
          `Caminhada estimada de ${walkAnchor} min preservando margem de segurança.`,
        ],
        ragTags: [`park:${kbPark?.id || "generic"}`, "anchor:protect"],
      };
    }
  }

  if (effectiveCrisis === "hungry_now" && kbPark?.diningSpots) {
    const spot = kbPark.diningSpots[currentLand] || Object.values(kbPark.diningSpots)[0];
    if (spot) {
      const waitEst = spot.mobileOrder ? 10 : 20;
      const walkEst = 4;
      const durEst = 35;
      const walkToAnchor = Number.isFinite(anchorMin) ? (walkMinutes(kbPark, currentLand, anchorLand || currentLand) ?? 6) : null;
      const totalEat = walkEst + waitEst + durEst;
      const eatAnchorArrival = Number.isFinite(anchorMin) ? (nowMin + totalEat + (walkToAnchor || 0)) : null;
      const eatMargin = Number.isFinite(anchorMin) ? (anchorMin - eatAnchorArrival) : null;

      // P0 Guia: nunca recomendar parada para comer se ela atrasa um compromisso/reserva já marcado!
      if (Number.isFinite(eatMargin) && eatMargin < 0) {
        const delayMin = Math.abs(eatMargin);
        const walkAnchor = walkMinutes(kbPark, currentLand, anchorLand) ?? 8;
        const directMargin = Math.max(0, anchorMin - (nowMin + walkAnchor));
        return {
          status: "ANCHOR_SOON", urgency: "URGENT", crisis: "anchor_soon",
          primary: {
            id: "anchor", name: anchorLabel, land: anchorLand || currentLand || "Parque",
            walkMin: walkAnchor, waitMin: 0, waitSource: "live", durationMin: 45,
            arrivalTime: fmtMinutes(nowMin + walkAnchor),
            finishTime: fmtMinutes(nowMin + walkAnchor + 45),
            walkToAnchor: 0,
            anchorArrivalTime: fmtMinutes(nowMin + walkAnchor),
            marginToAnchorMin: directMargin,
            blockedOptionDelayMin: delayMin,
            blockedOptionArrival: fmtMinutes(eatAnchorArrival),
          },
          backup: null,
          excluded: [{ id: "dining_now", name: spot.name, why: `Atrasaria ${anchorLabel} (${fmtMinutes(anchorMin)}) em ${delayMin} min (chegada às ${fmtMinutes(eatAnchorArrival)})` }],
          upcomingShow: showMeta, pacingHint: null, anchorInfo,
          reasons: [
            `Outra parada para comer atrasaria ${anchorLabel} (${fmtMinutes(anchorMin)}) em ${delayMin} min (chegada às ${fmtMinutes(eatAnchorArrival)}).`,
            `Seguindo direto são ${walkAnchor} min a pé, com ${directMargin} min de folga.`,
          ],
          ragTags: [`park:${kbPark.id}`, "anchor:protect", "crisis:hungry_blocked"],
        };
      }

      return {
        status: "DINING_PIVOT", urgency: "NORMAL", crisis: "hungry_now",
        primary: {
          id: "dining_now", name: spot.name,
          land: currentLand || Object.keys(kbPark.diningSpots)[0],
          walkMin: walkEst, waitMin: waitEst, waitSource: "estimate", durationMin: durEst,
          indoor: !!spot.ac, mobileOrder: !!spot.mobileOrder, diningTip: spot.tip,
          arrivalTime: fmtMinutes(nowMin + walkEst),
          finishTime: fmtMinutes(nowMin + totalEat),
          walkToAnchor,
          anchorArrivalTime: Number.isFinite(eatAnchorArrival) ? fmtMinutes(eatAnchorArrival) : null,
          marginToAnchorMin: eatMargin,
        },
        backup: null, excluded: [], upcomingShow: showMeta, pacingHint: null, anchorInfo,
        reasons: [
          spot.mobileOrder ? "Aceita Mobile Order para evitar fila de caixa." : "Opção rápida na sua área atual.",
          spot.ac ? "Ambiente interno climatizado para descansar." : "Área arborizada próxima.",
        ],
        ragTags: [`park:${kbPark.id}`, "crisis:hungry", "dining:mobile_order"],
      };
    }
  }

  // Garante que qualquer Lightning Lane ativa/próxima entre como candidata
  const workingItems = [...items];
  for (const ll of validLLs) {
    const exists = workingItems.some(it => normParkText(it.name) === normParkText(ll.rideName));
    if (!exists) {
      const kbRide = findKbRide(kbPark, ll.rideName);
      const typ = typicalWaitForHour(kbRide, nowMin);
      workingItems.push({
        id: "ll-item-" + ll.id,
        name: kbRide?.name || ll.rideName,
        land: kbRide?.land || currentLand || "Parque",
        wait: typ,
        waitSource: Number.isFinite(typ) ? "estimate" : "unknown",
        status: "OPERATING",
        durationMin: kbRide?.durationMin ?? 8,
        priority: true,
        done: false,
        skip: false,
        avoid: false,
        kbRide,
      });
    }
  }

  const maxWait = Number.isFinite(profile.maxWait) ? profile.maxWait : 90;
  const fatigue = Number(profile.fatigue || doneCount || 0);
  const excluded = [];
  const scored = [];
  const llAlerts = [];

  for (const raw of workingItems) {
    if (raw.done || raw.skip || raw.avoid) continue;

    // P0: Nunca avaliar refeição, pausa ou logística como atração!
    const kind = raw.kind || classifyParkActivity(raw.name, kbPark);
    if (kind === "dining" || kind === "logistics") continue;

    const kbRide = raw.kbRide || findKbRide(kbPark, raw.name);
    const land = raw.land || kbRide?.land || null;
    const indoor = raw.indoor ?? kbRide?.indoor ?? false;
    const weatherSensitive = raw.weatherSensitive ?? kbRide?.weatherSensitive ?? !indoor;
    const wet = raw.wet ?? kbRide?.wet ?? false;
    const thrill = raw.thrill ?? kbRide?.thrill ?? 1;
    const heightCm = raw.heightCm ?? kbRide?.heightCm ?? 0;
    const durationMin = raw.durationMin ?? kbRide?.durationMin ?? 8;
    const status = raw.status || "OPERATING";

    const typical = typicalWaitForHour(kbRide, nowMin);
    const hasRawWait = Number.isFinite(raw.wait);
    const standbyWait = hasRawWait ? raw.wait : typical;
    const standbySource = hasRawWait
      ? (raw.waitSource || "live")
      : (Number.isFinite(typical) ? "estimate" : "unknown");

    const walkMin = (currentLand && land)
      ? (walkMinutes(kbPark, currentLand, land) ?? 6)
      : (kbRide ? 6 : null);

    const activeLL = validLLs.find(ll =>
      normParkText(ll.rideName) === normParkText(raw.name) &&
      (nowMin + (walkMin ?? 6) >= ll.startMin - 5 || ll.startMin <= nowMin + 10) &&
      nowMin + (walkMin ?? 6) <= ll.endMin - 5
    ) || null;

    if (status === "DOWN" || status === "CLOSED" || status === "REFURBISHMENT") {
      if (activeLL) {
        llAlerts.push(`Sua Lightning Lane de ${raw.name} pode virar Multi Experience Pass por parada temporária.`);
      }
      excluded.push({ id: raw.id, name: raw.name, why: status === "DOWN" ? "Parada temporariamente" : "Fechada no momento" });
      continue;
    }
    if ((weather === "rain" || effectiveCrisis === "rain_storm") && weatherSensitive) {
      if (activeLL) {
        llAlerts.push(`${raw.name} (LL) é externa e pausa com raios — na Disney vira Multi Experience Pass.`);
      }
      excluded.push({ id: raw.id, name: raw.name, why: "Externa — pausa em caso de chuva ou raios" });
      continue;
    }

    const vpHints = profile.voyaProfile?.strategy?.engineHints || null;
    const effAvoidWet = !!(profile.avoidWet || vpHints?.avoidWet);
    const effAvoidThrill = !!(profile.avoidThrill || vpHints?.avoidThrill);

    if (effAvoidWet && wet && !activeLL && raw.id !== pinnedId) {
      excluded.push({ id: raw.id, name: raw.name, why: "Preferência do grupo: evitar se molhar" });
      continue;
    }
    if (effAvoidThrill && thrill >= 3 && !activeLL && raw.id !== pinnedId) {
      excluded.push({ id: raw.id, name: raw.name, why: "Preferência do grupo: evitar radicais extremas" });
      continue;
    }

    const effectiveWait = activeLL ? Math.min(standbyWait ?? 12, 10) : standbyWait;
    const waitSource = activeLL ? "ll" : standbySource;
    const hasReliableWait = activeLL || (Number.isFinite(effectiveWait) && waitSource !== "unknown");

    if (!activeLL && Number.isFinite(effectiveWait) && effectiveWait > maxWait && raw.id !== pinnedId) {
      excluded.push({ id: raw.id, name: raw.name, why: `Fila (${effectiveWait} min) acima do limite (${maxWait} min)` });
      continue;
    }

    const calcWalk = walkMin ?? 6;
    const walkToAnchor = Number.isFinite(anchorMin)
      ? (walkMinutes(kbPark, land || currentLand, anchorLand || land || currentLand) ?? 7)
      : null;

    // Para ordenação interna e proteção de horário quando fila é desconhecida, usa margem conservadora de 25 min sem exibir como dado exato
    const internalWait = hasReliableWait ? effectiveWait : 25;
    const internalTotal = calcWalk + internalWait + durationMin;

    const rawDeadline = raw.deadlineMin ?? kbRide?.deadlineMin ?? 1439;
    const deadline = Number.isFinite(closingMin) ? Math.min(rawDeadline, closingMin - 5) : rawDeadline;

    if (nowMin + calcWalk + internalWait > deadline) {
      excluded.push({ id: raw.id, name: raw.name, why: `Não cabe antes do fechamento (${fmtMinutes(deadline)})` });
      continue;
    }
    if (Number.isFinite(anchorMin) && nowMin + internalTotal + (walkToAnchor || 0) + bufferMin > anchorMin && raw.id !== pinnedId) {
      excluded.push({ id: raw.id, name: raw.name, why: `Sem folga suficiente antes de ${anchorLabel} (${fmtMinutes(anchorMin)})` });
      continue;
    }
    if (!activeLL && upcomingLL) {
      const walkToLL = walkMinutes(kbPark, land || currentLand, upcomingLLLand || land || currentLand) ?? 8;
      if (nowMin + internalTotal + walkToLL + 10 > upcomingLL.endMin) {
        excluded.push({ id: raw.id, name: raw.name, why: `Risco de perder Lightning Lane de ${upcomingLL.rideName} (${fmtMinutes(upcomingLL.startMin)}–${fmtMinutes(upcomingLL.endMin)})` });
        continue;
      }
    }

    const waitDelta = (waitSource === "live" && Number.isFinite(standbyWait) && Number.isFinite(typical) && typical > 0)
      ? Math.round(((standbyWait - typical) / typical) * 100)
      : null;
    const saveVsTypical = (waitSource === "live" && Number.isFinite(standbyWait) && Number.isFinite(typical)) ? (typical - standbyWait) : 0;

    let score = calcWalk * 1.4 + internalWait + durationMin * 0.5;
    if (!hasReliableWait) score += 12; // prefere opções com tempo conhecido quando disponíveis
    const reasons = [];

    if (activeLL) {
      const minsToExpire = Math.max(0, activeLL.endMin - nowMin);
      score -= 130;
      if (minsToExpire <= 25) score -= 60;
      const llTag = activeLL.type === "single" ? "Single Pass" : "Multi Pass";
      reasons.push(`Lightning Lane (${llTag}) aberta até ${fmtMinutes(activeLL.endMin)} — vence em ${minsToExpire} min.`);
    }
    if (raw.priority && !activeLL) { score -= 22; reasons.push("Marcada como prioridade do grupo."); }
    if (vpHints && !activeLL) {
      const rn = String(raw.name || "").toLowerCase();
      if ((vpHints.boostKeywords || []).some(kw => rn.includes(kw))) {
        score -= 18;
        reasons.push("Alinhada com a estratégia escolhida para o grupo.");
      } else if ((vpHints.deprioritizeKeywords || []).some(kw => rn.includes(kw))) {
        score += 18;
      }
      if (vpHints.preferIndoorShows && indoor && durationMin >= 12) score -= 8;
      if (vpHints.paceMode === "relaxed" && calcWalk >= 10) score += 6;
    }
    if (!activeLL && saveVsTypical >= 15 && waitDelta !== null && waitDelta <= -25) {
      score -= Math.min(28, saveVsTypical * 0.7);
      reasons.push(`Fila ${Math.abs(waitDelta)}% abaixo do normal para este horário (média ${typical} min).`);
    }
    if (currentLand && land && land === currentLand) {
      score -= 8;
      reasons.push(`Já fica em ${land}, evitando atravessar o parque.`);
    }
    if (anchorLand && land && land === anchorLand && Number.isFinite(anchorMin)) {
      score -= 10;
      reasons.push(`Fica em ${land}, perto do seu compromisso às ${fmtMinutes(anchorMin)}.`);
    }
    if (!activeLL && upcomingLL && upcomingLLLand && land === upcomingLLLand) {
      score -= 14;
      reasons.push(`Fica em ${land}, perto da sua Lightning Lane às ${fmtMinutes(upcomingLL.startMin)}.`);
    }
    if ((effectiveCrisis === "high_heat" || effectiveCrisis === "tired_group" || fatigue >= 6) && indoor) {
      score -= 18; reasons.push("Ambiente interno climatizado para recuperar energia.");
    }
    if ((effectiveCrisis === "tired_group" || fatigue >= 6) && durationMin >= 14 && thrill === 1) {
      score -= 12; reasons.push("Experiência sentada para descansar as pernas.");
    }
    const childLimitCm = Number(profile.minChildHeightCm) > 0
      ? Number(profile.minChildHeightCm)
      : (profile.kidsUnder120 ? 120 : 0);
    let heightWarning = "";
    if (childLimitCm > 0 && heightCm > childLimitCm) {
      if (!kbRide?.childSwap && !activeLL && raw.id !== pinnedId) {
        excluded.push({
          id: raw.id,
          name: raw.name,
          why: `Altura mínima ${heightCm} cm — acima de ${childLimitCm} cm (confira com o operador)`,
        });
        continue;
      }
      score += kbRide?.childSwap ? 42 : 70;
      heightWarning = kbRide?.childSwap
        ? `Altura mínima ${heightCm} cm — acima de ${childLimitCm} cm (peça Rider Switch e confirme com o operador).`
        : `Altura mínima ${heightCm} cm — acima de ${childLimitCm} cm (confira com o operador).`;
      reasons.push(heightWarning);
    }
    if (Number.isFinite(closingMin) && closingMin - nowMin <= 60) {
      reasons.push(`Última janela antes do fechamento (${fmtMinutes(closingMin)}).`);
    } else if (deadline < 1439 && deadline - nowMin < 120) {
      score -= 25; reasons.push(`Encerra mais cedo (${fmtMinutes(deadline)}).`);
    }
    if (!reasons.length) {
      reasons.push(hasReliableWait
        ? `Bom equilíbrio entre caminhada (${calcWalk} min) e fila (${effectiveWait} min).`
        : `Opção disponível na região de ${land || "parque"} (tempo de fila ainda sem confirmação).`);
    }

    const totalReliable = hasReliableWait ? (calcWalk + effectiveWait + durationMin) : null;
    const finishTime = totalReliable !== null ? fmtMinutes(nowMin + totalReliable) : null;
    const anchorArrivalTime = (totalReliable !== null && Number.isFinite(anchorMin))
      ? fmtMinutes(nowMin + totalReliable + (walkToAnchor || 0))
      : null;
    const marginToAnchorMin = (totalReliable !== null && Number.isFinite(anchorMin))
      ? (anchorMin - (nowMin + totalReliable + (walkToAnchor || 0)))
      : null;

    scored.push({
      item: {
        id: raw.id,
        name: raw.name,
        land: land || "",
        walkMin,
        walkEstimated: walkMin === null,
        waitMin: hasReliableWait ? effectiveWait : null,
        waitSource, // "live" | "estimate" | "ll" | "unknown"
        standbyWaitMin: standbyWait,
        typicalWaitMin: typical,
        waitDeltaPct: waitDelta,
        durationMin,
        indoor,
        heightCm,
        heightWarning,
        singleRider: !!kbRide?.singleRider,
        childSwap: !!kbRide?.childSwap,
        lockers: kbRide?.lockers || "none",
        isLightningLane: !!activeLL,
        llWindow: activeLL ? { id: activeLL.id, startMin: activeLL.startMin, endMin: activeLL.endMin, type: activeLL.type } : null,
        llMinsLeft: activeLL ? Math.max(0, activeLL.endMin - nowMin) : null,
        arrivalTime: Number.isFinite(walkMin) ? fmtMinutes(nowMin + walkMin) : null,
        finishTime,
        totalMin: totalReliable,
        walkToAnchor,
        anchorArrivalTime,
        marginToAnchorMin,
        kbRide,
      },
      score: Math.round(score * 10) / 10,
      reasons,
    });
  }

  scored.sort((a, b) => a.score - b.score || (a.item.waitMin ?? 999) - (b.item.waitMin ?? 999));

  let picked = scored[0] || null;
  let hysteresisHeld = false;
  let pinnedMissingReason = null;

  if (pinnedId) {
    const pinEntry = scored.find(s => s.item.id === pinnedId);
    if (pinEntry) {
      picked = pinEntry;
    } else {
      const ex = excluded.find(e => e.id === pinnedId);
      pinnedMissingReason = ex ? `${ex.name}: ${ex.why}` : null;
    }
  } else if (previousId && picked && picked.item.id !== previousId && !picked.item.isLightningLane) {
    const prevEntry = scored.find(s => s.item.id === previousId);
    if (prevEntry && (prevEntry.score - picked.score) < hysteresisPts) {
      picked = prevEntry;
      hysteresisHeld = true;
    }
  }

  if (!picked) {
    return {
      status: "NO_OPTION", urgency: "NORMAL", crisis: effectiveCrisis,
      primary: null, backup: null, excluded, upcomingShow: showMeta, pacingHint: null, llAlerts, anchorInfo,
      pinnedMissingReason,
      reasons: ["Nenhuma atração pendente cabe agora com os filtros ativos."],
      ragTags: [`park:${kbPark?.id || "generic"}`, ...(effectiveCrisis ? [`crisis:${effectiveCrisis}`] : [])],
    };
  }

  const backupEntry = scored.find(s => s.item.id !== picked.item.id) || null;
  const isOpportunity = picked.item.isLightningLane || (picked.item.waitDeltaPct !== null && picked.item.waitDeltaPct <= -25);
  const llUrgent = picked.item.isLightningLane && picked.item.llMinsLeft <= 25;

  let pacingHint = null;
  if (!effectiveCrisis && !picked.item.isLightningLane) {
    if (nowMin >= 705 && nowMin <= 810 && doneCount >= 2 && !Number.isFinite(anchorMin)) {
      const diningSpot = kbPark?.diningSpots?.[currentLand] || Object.values(kbPark?.diningSpots || {})[0];
      pacingHint = {
        kind: "meal",
        crisisAction: "hungry_now",
        text: diningSpot
          ? `Janela de almoço: peça Mobile Order no ${diningSpot.name} antes do pico.`
          : "Horário de almoço chegando — boa janela para uma pausa climatizada.",
      };
    } else if (doneCount >= 4 && doneCount % 4 === 0) {
      pacingHint = {
        kind: "rest",
        crisisAction: "tired_group",
        text: `${doneCount} atrações seguidas — bom momento para água e uma atração sentada.`,
      };
    }
  }

  const ragTags = [
    `park:${kbPark?.id || "generic"}`,
    ...(picked.item.kbRide?.ragTags || []),
    ...(picked.item.isLightningLane ? ["pass:lightning_lane"] : []),
    ...(effectiveCrisis ? [`crisis:${effectiveCrisis}`] : []),
    ...(profile.kidsUnder120 ? ["group:kids"] : []),
  ];

  return {
    status: "RECOMMEND",
    urgency: (effectiveCrisis === "rain_storm" || llUrgent) ? "URGENT" : isOpportunity ? "OPPORTUNITY" : "NORMAL",
    crisis: effectiveCrisis,
    hysteresisHeld,
    primary: picked.item,
    backup: backupEntry?.item || null,
    reasons: [...llAlerts, ...picked.reasons],
    ragTags: [...new Set(ragTags)],
    excluded,
    upcomingShow: showMeta,
    pacingHint,
    anchorInfo,
    pinnedMissingReason,
    upcomingLL: upcomingLL ? { ...upcomingLL, land: upcomingLLLand } : null,
    closingMin: Number.isFinite(closingMin) ? closingMin : null,
    rankedCount: scored.length,
  };
}
