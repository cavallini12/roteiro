/* =========================================================
   VOYA DECISION ENGINE 3.0 — Determinístico + Auditável (IA: 0)
   - Suporte a Disney Lightning Lane (Multi Pass / Single Pass)
   - Proteção de reservas da agenda real e fechamento do parque
   - Detecção de próximos shows ao vivo e sugestão de pausa/almoço
   - 100% compatível com chamadas anteriores (Simulador v2 / Mapa)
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

export function walkMinutes(kbPark, fromLand, toLand, fallbackSame = 4, fallbackOther = 10) {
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
 * Extrai compromissos com horário da agenda real do dia (ex.: Almoço 12:30, Reserva 19:00)
 * Ignora itens já marcados como done ou muito no passado.
 */
export function extractNextAgendaAnchor(agenda = [], nowMin = 600, kbPark = null) {
  if (!Array.isArray(agenda) || !agenda.length) return null;
  const upcoming = agenda
    .filter(x => x && !x.done && x.t && /^\d{1,2}:\d{2}$/.test(String(x.t).trim()))
    .map(x => {
      const min = parseHHMM(x.t);
      const kbRide = kbPark ? findKbRide(kbPark, x.txt) : null;
      const landMatch = (kbPark?.lands || []).find(l => normParkText(x.txt).includes(normParkText(l)));
      return {
        min,
        label: x.txt || "Compromisso agendado",
        land: kbRide?.land || landMatch || null,
        isMeal: /almo[cç]o|jantar|caf[eé]|restaurante|reserva|table|dining/i.test(x.txt || ""),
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

  // Próximo show relevante (10 a 60 min à frente) — informativo sem travar a decisão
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
      primary: null, backup: null, excluded: [], upcomingShow: showMeta, pacingHint: null,
      reasons: ["Alerta oficial de segurança ativo — siga a orientação dos funcionários do parque."],
      ragTags: [`park:${kbPark?.id || "generic"}`, "crisis:safety", "official:alert"],
    };
  }

  if (Number.isFinite(closingMin) && nowMin >= closingMin) {
    return {
      status: "PARK_CLOSED", urgency: "NORMAL", crisis: null,
      primary: null, backup: null, excluded: [], upcomingShow: showMeta, pacingHint: null,
      reasons: [`O parque encerrou o expediente às ${fmtMinutes(closingMin)}. Hora de planejar a saída sem tumulto.`],
      ragTags: [`park:${kbPark?.id || "generic"}`, "timing:closing"],
    };
  }

  // Normaliza janelas de Lightning Lane válidas (não usadas e ainda não vencidas)
  const validLLs = (lightningLanes || [])
    .filter(ll => ll && !ll.used && Number.isFinite(ll.startMin) && Number.isFinite(ll.endMin) && ll.endMin > nowMin + 5)
    .sort((a, b) => a.startMin - b.startMin);

  // LL futura próxima (abre em > 10 min e <= 65 min): atua como âncora protetora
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
          walkMin: walkAnchor, waitMin: 0, durationMin: 45,
          arrivalTime: fmtMinutes(nowMin + walkAnchor),
          marginToAnchorMin: Math.max(0, minsLeft - walkAnchor),
        },
        backup: null, excluded: [], upcomingShow: showMeta, pacingHint: null,
        reasons: [
          `Faltam ${Math.max(0, minsLeft)} min para ${anchorLabel} (${fmtMinutes(anchorMin)}).`,
          `Deslocamento estimado de ${walkAnchor} min preservando margem de segurança.`,
        ],
        ragTags: [`park:${kbPark?.id || "generic"}`, "anchor:protect"],
      };
    }
  }

  if (effectiveCrisis === "hungry_now" && kbPark?.diningSpots) {
    const spot = kbPark.diningSpots[currentLand] || Object.values(kbPark.diningSpots)[0];
    if (spot) {
      return {
        status: "DINING_PIVOT", urgency: "NORMAL", crisis: "hungry_now",
        primary: {
          id: "dining_now", name: spot.name,
          land: currentLand || Object.keys(kbPark.diningSpots)[0],
          walkMin: 4, waitMin: spot.mobileOrder ? 10 : 20, durationMin: 35,
          indoor: !!spot.ac, mobileOrder: !!spot.mobileOrder, diningTip: spot.tip,
        },
        backup: null, excluded: [], upcomingShow: showMeta, pacingHint: null,
        reasons: [
          spot.mobileOrder ? "Aceita Mobile Order para evitar fila de caixa." : "Opção rápida na área atual.",
          spot.ac ? "Ambiente interno climatizado." : "Área arborizada próxima.",
        ],
        ragTags: [`park:${kbPark.id}`, "crisis:hungry", "dining:mobile_order"],
      };
    }
  }

  // Garante que qualquer LL ativa/próxima entre na lista de candidatos mesmo se não estava no plano inicial
  const workingItems = [...items];
  for (const ll of validLLs) {
    const exists = workingItems.some(it => normParkText(it.name) === normParkText(ll.rideName));
    if (!exists) {
      const kbRide = findKbRide(kbPark, ll.rideName);
      workingItems.push({
        id: "ll-item-" + ll.id,
        name: kbRide?.name || ll.rideName,
        land: kbRide?.land || currentLand || "Parque",
        wait: typicalWaitForHour(kbRide, nowMin) ?? 45,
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
    const kbRide = raw.kbRide || findKbRide(kbPark, raw.name);
    const land = raw.land || kbRide?.land || currentLand || "Parque";
    const indoor = raw.indoor ?? kbRide?.indoor ?? false;
    const weatherSensitive = raw.weatherSensitive ?? kbRide?.weatherSensitive ?? !indoor;
    const wet = raw.wet ?? kbRide?.wet ?? false;
    const thrill = raw.thrill ?? kbRide?.thrill ?? 1;
    const heightCm = raw.heightCm ?? kbRide?.heightCm ?? 0;
    const durationMin = raw.durationMin ?? kbRide?.durationMin ?? 8;
    const status = raw.status || "OPERATING";
    const standbyWait = Number.isFinite(raw.wait) ? raw.wait : typicalWaitForHour(kbRide, nowMin);
    const walkMin = walkMinutes(kbPark, currentLand || land, land) ?? 6;

    // Verifica se há Lightning Lane ativa ou abrindo durante a caminhada
    const activeLL = validLLs.find(ll =>
      normParkText(ll.rideName) === normParkText(raw.name) &&
      (nowMin + walkMin >= ll.startMin - 5 || ll.startMin <= nowMin + 10) &&
      nowMin + walkMin <= ll.endMin - 5
    ) || null;

    if (status === "DOWN" || status === "CLOSED" || status === "REFURBISHMENT") {
      if (activeLL) {
        llAlerts.push(`⚡ Sua Lightning Lane de ${raw.name} pode virar Multi Experience Pass por parada temporária.`);
      }
      excluded.push({ name: raw.name, why: status === "DOWN" ? "Parada temporariamente (DOWN)" : "Fechada" });
      continue;
    }
    if ((weather === "rain" || effectiveCrisis === "rain_storm") && weatherSensitive) {
      if (activeLL) {
        llAlerts.push(`⛈ ${raw.name} (LL) é externa e pausa com raios — na Disney vira Multi Experience Pass se fechar na janela.`);
      }
      excluded.push({ name: raw.name, why: "Externa — sujeita a parada por chuva/raios" });
      continue;
    }
    const vpHints = profile.voyaProfile?.strategy?.engineHints || null;
    const effAvoidWet = !!(profile.avoidWet || vpHints?.avoidWet);
    const effAvoidThrill = !!(profile.avoidThrill || vpHints?.avoidThrill);

    if (effAvoidWet && wet && !activeLL && raw.id !== pinnedId) {
      excluded.push({ name: raw.name, why: "Perfil Voya: prefere ficar seco" });
      continue;
    }
    if (effAvoidThrill && thrill >= 3 && !activeLL && raw.id !== pinnedId) {
      excluded.push({ name: raw.name, why: "Perfil Voya: prefere emoção sem radicais extremas" });
      continue;
    }

    const effectiveWait = activeLL ? Math.min(standbyWait ?? 15, 10) : standbyWait;

    if (!activeLL && Number.isFinite(effectiveWait) && effectiveWait > maxWait && raw.id !== pinnedId) {
      excluded.push({ name: raw.name, why: `Fila (${effectiveWait} min) acima do limite (${maxWait} min)` });
      continue;
    }

    const walkToAnchor = Number.isFinite(anchorMin) ? (walkMinutes(kbPark, land, anchorLand || land) ?? 8) : 0;
    const totalMin = walkMin + (effectiveWait ?? 25) + durationMin;
    const rawDeadline = raw.deadlineMin ?? kbRide?.deadlineMin ?? 1439;
    const deadline = Number.isFinite(closingMin) ? Math.min(rawDeadline, closingMin - 5) : rawDeadline;

    if (nowMin + walkMin + (effectiveWait ?? 25) > deadline) {
      excluded.push({ name: raw.name, why: `Não cabe antes do fechamento (${fmtMinutes(deadline)})` });
      continue;
    }
    if (Number.isFinite(anchorMin) && nowMin + totalMin + walkToAnchor + bufferMin > anchorMin) {
      excluded.push({ name: raw.name, why: `Sem folga para ${anchorLabel} (${fmtMinutes(anchorMin)})` });
      continue;
    }
    // Protege uma LL futura para não arriscar perder a janela de retorno
    if (!activeLL && upcomingLL) {
      const walkToLL = walkMinutes(kbPark, land, upcomingLLLand || land) ?? 8;
      if (nowMin + totalMin + walkToLL + 10 > upcomingLL.endMin) {
        excluded.push({ name: raw.name, why: `Risco de perder Lightning Lane de ${upcomingLL.rideName} (${fmtMinutes(upcomingLL.startMin)}–${fmtMinutes(upcomingLL.endMin)})` });
        continue;
      }
    }

    const typical = typicalWaitForHour(kbRide, nowMin);
    const waitDelta = (Number.isFinite(standbyWait) && Number.isFinite(typical) && typical > 0)
      ? Math.round(((standbyWait - typical) / typical) * 100)
      : null;
    const saveVsTypical = (Number.isFinite(standbyWait) && Number.isFinite(typical)) ? (typical - standbyWait) : 0;

    let score = walkMin * 1.4 + (effectiveWait ?? 25) + durationMin * 0.5;
    const reasons = [];

    if (activeLL) {
      const minsToExpire = Math.max(0, activeLL.endMin - nowMin);
      score -= 130;
      if (minsToExpire <= 25) score -= 60;
      const llTag = activeLL.type === "single" ? "Single Pass" : "Multi Pass";
      reasons.push(`⚡ Lightning Lane (${llTag}) ${fmtMinutes(activeLL.startMin)}–${fmtMinutes(activeLL.endMin)} · fila rápida (~${effectiveWait} min, vence em ${minsToExpire} min)`);
    }
    if (raw.priority && !activeLL) { score -= 22; reasons.push("prioridade do grupo"); }
    if (vpHints && !activeLL) {
      const rn = String(raw.name || "").toLowerCase();
      if ((vpHints.boostKeywords || []).some(kw => rn.includes(kw))) {
        score -= 18;
        reasons.push("combina com seu perfil Voya");
      } else if ((vpHints.deprioritizeKeywords || []).some(kw => rn.includes(kw))) {
        score += 18;
      }
      if (vpHints.preferIndoorShows && indoor && durationMin >= 12) {
        score -= 8;
      }
      if (vpHints.paceMode === "relaxed" && walkMin >= 10) {
        score += 6;
      }
    }
    if (!activeLL && saveVsTypical >= 15 && waitDelta !== null && waitDelta <= -25) {
      score -= Math.min(28, saveVsTypical * 0.7);
      reasons.push(`fila ${Math.abs(waitDelta)}% abaixo da média deste horário (${typical} min)`);
    }
    if (currentLand && land === currentLand) { score -= 8; reasons.push(`na sua área atual (${land})`); }
    if (!activeLL && upcomingLL && upcomingLLLand && land === upcomingLLLand) {
      score -= 14;
      reasons.push(`fica em ${land}, já perto da sua Lightning Lane às ${fmtMinutes(upcomingLL.startMin)}`);
    }
    if ((effectiveCrisis === "high_heat" || effectiveCrisis === "tired_group" || fatigue >= 6) && indoor) {
      score -= 18; reasons.push("ambiente interno climatizado para recuperar energia");
    }
    if ((effectiveCrisis === "tired_group" || fatigue >= 6) && durationMin >= 14 && thrill === 1) {
      score -= 12; reasons.push("experiência sentada para descanso");
    }
    if (profile.kidsUnder120 && heightCm > 120) {
      if (kbRide?.childSwap) { score += 6; reasons.push("usar Rider Switch / Child Swap (<1,20m)"); }
      else score += 35;
    }
    if (Number.isFinite(closingMin) && closingMin - nowMin <= 60) {
      reasons.push(`última janela antes do fechamento (${fmtMinutes(closingMin)})`);
    } else if (deadline < 1439 && deadline - nowMin < 120) {
      score -= 25; reasons.push(`fecha cedo (${fmtMinutes(deadline)})`);
    }
    if (!reasons.length) reasons.push(`bom equilíbrio: ${walkMin} min a pé + ${effectiveWait ?? "?"} min de fila`);

    scored.push({
      item: {
        id: raw.id, name: raw.name, land, walkMin,
        waitMin: effectiveWait,
        standbyWaitMin: standbyWait,
        typicalWaitMin: typical, waitDeltaPct: waitDelta, durationMin,
        indoor, heightCm, singleRider: !!kbRide?.singleRider,
        childSwap: !!kbRide?.childSwap, lockers: kbRide?.lockers || "none",
        isLightningLane: !!activeLL,
        llWindow: activeLL ? { id: activeLL.id, startMin: activeLL.startMin, endMin: activeLL.endMin, type: activeLL.type } : null,
        llMinsLeft: activeLL ? Math.max(0, activeLL.endMin - nowMin) : null,
        arrivalTime: fmtMinutes(nowMin + walkMin),
        finishTime: fmtMinutes(nowMin + totalMin),
        marginToAnchorMin: Number.isFinite(anchorMin) ? anchorMin - (nowMin + totalMin + walkToAnchor) : null,
        kbRide,
      },
      score: Math.round(score * 10) / 10,
      reasons,
    });
  }

  scored.sort((a, b) => a.score - b.score || (a.item.waitMin ?? 999) - (b.item.waitMin ?? 999));

  let picked = scored[0] || null;
  let hysteresisHeld = false;
  if (pinnedId) {
    const pinEntry = scored.find(s => s.item.id === pinnedId);
    if (pinEntry) picked = pinEntry;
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
      primary: null, backup: null, excluded, upcomingShow: showMeta, pacingHint: null, llAlerts,
      reasons: ["Nenhuma atração pendente cabe na janela atual com as restrições ativas."],
      ragTags: [`park:${kbPark?.id || "generic"}`, ...(effectiveCrisis ? [`crisis:${effectiveCrisis}`] : [])],
    };
  }

  const backupEntry = scored.find(s => s.item.id !== picked.item.id) || null;
  const isOpportunity = picked.item.isLightningLane || (picked.item.waitDeltaPct !== null && picked.item.waitDeltaPct <= -25);
  const llUrgent = picked.item.isLightningLane && picked.item.llMinsLeft <= 25;

  // Sugestão proativa de pausa ou almoço (sem bloquear a recomendação principal)
  let pacingHint = null;
  if (!effectiveCrisis && !picked.item.isLightningLane) {
    if (nowMin >= 705 && nowMin <= 810 && doneCount >= 2 && !Number.isFinite(anchorMin)) {
      const diningSpot = kbPark?.diningSpots?.[currentLand] || Object.values(kbPark?.diningSpots || {})[0];
      pacingHint = {
        kind: "meal",
        crisisAction: "hungry_now",
        text: diningSpot
          ? `Janela de almoço: que tal pedir Mobile Order no ${diningSpot.name} antes do pico?`
          : "Horário de almoço chegando — bom momento para uma pausa com ar-condicionado.",
      };
    } else if (doneCount >= 4 && doneCount % 4 === 0) {
      pacingHint = {
        kind: "rest",
        crisisAction: "tired_group",
        text: `Vocês já fizeram ${doneCount} atrações seguidas — bom momento para água e uma atração sentada climatizada.`,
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
    upcomingLL: upcomingLL ? { ...upcomingLL, land: upcomingLLLand } : null,
    closingMin: Number.isFinite(closingMin) ? closingMin : null,
    rankedCount: scored.length,
  };
}
