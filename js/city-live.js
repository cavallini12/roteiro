/* =========================================================
   VOYA AGORA (CIDADE) v31.2.0 — Copiloto Contextual (Bloco 1)
   - Mesma gramática do Parque: 1 decisão principal, 3 números grandes,
     Hora de sair determinística em degraus, "Por que agora?", seletor
     rápido de transporte (A pé / Transporte / Carro) e alternância
     entre opções sem duplicar cartão de transporte dentro do cartão.
   ========================================================= */
import { buildGoogleMapsDirUrl } from "./transit-card.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const cityUiState = new Map(); // dayId -> { idx, mode }

function parseHM(hm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hm || "").trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function fmtMin(totalMin) {
  const v = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
}

function computeCityDecision({ isToday, nowHM, target, altNext, wx, isOffline, cityName, mode, placeQ, liveFlightLeg = null }) {
  if (!target) {
    return {
      state: "empty",
      reasons: [],
      metrics: ["—", "—", wx ? `${Math.round(wx.max)}°` : "—"],
      metricLabels: ["Trajeto", "Janela", "Clima"],
    };
  }

  const revisedLocalHM = liveFlightLeg?.departure?.revisedLocal || "";
  const rawTargetMin = parseHM(revisedLocalHM || target.t);
  const flightDelayMin = Number(liveFlightLeg?.delayMin) || 0;
  const targetMin = rawTargetMin;
  const nowMin = isToday ? parseHM(nowHM) : null;
  const rainProb = Number(wx?.rain ?? 0);
  const isRainRisk = rainProb >= 55;
  const isFixedBooking = /reserv|ingresso|voo|check-?in|show|mirante|embarque|mesa|tour|aeroporto/i.test(`${target.txt} ${target.place || ""}`);
  const isFlight = /^voo\b|\bvoo\s+[a-z0-9]{2}\d{2,4}/i.test(target.txt || "");
  const bufferMin = isFlight ? 90 : (isFixedBooking ? 15 : 10);
  const estTravelMin = mode === "DRIVE" ? 15 : mode === "TRANSIT" ? 20 : (target.place ? 12 : 8);
  const travelLabel = mode === "DRIVE" ? "De carro" : mode === "TRANSIT" ? "Transporte" : "A pé";

  let state = "normal";
  let alertBanner = null;
  let windowMetric = "Livre";
  let windowLabel = "Janela";
  let headline = target.txt;
  let subtitle = target.place ? target.place : `Próxima etapa em ${cityName || "cidade"}`;
  const reasons = [];

  if (targetMin !== null && nowMin !== null) {
    const minsUntil = targetMin - nowMin;
    const leaveAtMin = targetMin - estTravelMin - bufferMin;
    const minsToLeave = leaveAtMin - nowMin;

    if (minsUntil < 0) {
      const lateMin = Math.abs(minsUntil);
      state = "alert";
      windowMetric = `+${lateMin}m`;
      windowLabel = "Atraso";
      headline = `${target.txt} (${target.t} passou)`;
      subtitle = altNext ? `Considere seguir para ${altNext.txt} ou confirmar no canal oficial.` : "Revalide com o grupo se ainda vale manter.";
      alertBanner = { tone: "late", text: `Horário marcado para ${target.t} · vencido há ${lateMin} min` };
      reasons.push(`O horário agendado (${target.t}) já passou em ${lateMin} min.`);
    } else if (minsToLeave <= 5) {
      state = "alert";
      windowMetric = `Saia ${fmtMin(leaveAtMin)}`;
      windowLabel = "Hora de sair";
      headline = `Sair agora para ${target.txt}`;
      subtitle = `Chegada estimada ~${fmtMin(nowMin + estTravelMin)} (${travelLabel.toLowerCase()}) · horário ${target.t}.`;
      alertBanner = { tone: "urgent", text: `Hora de sair: faltam ${Math.max(0, minsUntil)} min para ${target.t}` };
      reasons.push(`Trajeto estimado (${estTravelMin} min) + ${bufferMin} min de margem exige saída agora.`);
    } else if (minsToLeave <= 25) {
      state = "alert";
      windowMetric = `${minsToLeave}m`;
      windowLabel = "P/ sair";
      headline = `${target.txt} · sair às ${fmtMin(leaveAtMin)}`;
      subtitle = `Faltam ${minsUntil} min para o horário das ${target.t}.`;
      alertBanner = { tone: "soon", text: `Prepare a saída em ${minsToLeave} min (às ${fmtMin(leaveAtMin)})` };
      reasons.push(`Reservamos ${bufferMin} min de folga antes de ${target.t} além do deslocamento.`);
    } else {
      const slack = minsUntil - estTravelMin;
      windowMetric = `${slack}m`;
      windowLabel = "Folga";
      reasons.push(`Há ${minsUntil} min até ${target.t} — margem confortável saindo até ${fmtMin(leaveAtMin)}.`);
    }
  } else if (targetMin !== null) {
    windowMetric = target.t;
    windowLabel = "Horário";
    reasons.push(`Prévia do dia: compromisso programado para ${target.t} (margem recomendada de ${bufferMin} min).`);
  } else {
    state = "indefinite";
    windowMetric = "Sem hora";
    windowLabel = "Janela";
    reasons.push("Atividade sem horário fixo — você decide a ordem e o ritmo.");
  }

  if (liveFlightLeg) {
    const gatePart = liveFlightLeg.departure?.gate ? ` · Portão ${liveFlightLeg.departure.gate}` : "";
    const termPart = liveFlightLeg.departure?.terminal ? ` · Term. ${liveFlightLeg.departure.terminal}` : "";
    if (flightDelayMin >= 15) {
      state = "alert";
      alertBanner = { tone: "soon", text: `Voo ${liveFlightLeg.number}: atraso de +${flightDelayMin} min${termPart}${gatePart}` };
      reasons.unshift(`Horário recalculado pelo status ao vivo (${liveFlightLeg.departure?.revisedLocal || target.t}).`);
    } else if (liveFlightLeg.status === "Canceled") {
      state = "alert";
      alertBanner = { tone: "late", text: `Voo ${liveFlightLeg.number} marcado como CANCELADO — verifique a companhia.` };
      reasons.unshift("Status ao vivo aponta cancelamento do voo.");
    } else {
      reasons.unshift(`Voo ${liveFlightLeg.number}: ${liveFlightLeg.statusLabel}${termPart}${gatePart}.`);
    }
  }

  if (isRainRisk) {
    if (state === "normal") state = "alert";
    alertBanner = alertBanner || { tone: "soon", text: `Chuva provável (${rainProb}%) — priorize opções cobertas` };
    reasons.push(`Previsão de ${rainProb}% de chuva no dia.`);
  }

  if (isOffline && state === "normal") {
    state = "offline";
    reasons.push("Modo offline: roteiro salvo no aparelho (trânsito ao vivo indisponível).");
  } else if (isOffline) {
    reasons.push("Modo offline: estimativas calculadas localmente.");
  }

  if (altNext) {
    reasons.push(`Próxima opção na fila: ${altNext.txt}${altNext.t ? ` (${altNext.t})` : ""}.`);
  }

  const tempMetric = wx && Number.isFinite(wx.max) ? `${Math.round(wx.max)}°` : "—";
  const mapsUrl = buildGoogleMapsDirUrl({
    origin: "",
    destination: typeof placeQ === "function" ? placeQ(target, cityName) : (target.place || target.txt),
    mode,
  });

  return {
    state,
    headline,
    subtitle,
    alertBanner,
    reasons,
    mapsUrl,
    metrics: [`~${estTravelMin}m`, windowMetric, tempMetric],
    metricLabels: [travelLabel, windowLabel, "Clima"],
  };
}

export function renderCityLive(ctx) {
  const {
    root,
    days = [],
    activeDayId,
    todayId,
    nowHM,
    agOrder,
    placeQ,
    parkList,
    parkEligible,
    weatherOfDay,
    reelsForCity,
    shortDate,
    weekday,
    isOffline = false,
    onSelectDay,
    onToggleDone,
    onOpenPark,
    onOpenConcierge,
    onOpenReels,
    onOpenMap,
    onEditDay,
    onOpenContas,
    onOpenRoteiro,
    whoBadge,
    flightCodeOf,
    cachedFlightOf,
    onOpenFlight,
  } = ctx;

  if (!root || !days.length) return;
  const d = days.find(x => x.id === activeDayId) || days.find(x => x.id === todayId) || days[0];
  if (!d) return;

  const isToday = d.id === todayId;
  const lastDay = days[days.length - 1];
  const isTripEnded = !!(lastDay?.id && lastDay.id < todayId);
  const dayIdx = days.findIndex(x => x.id === d.id);
  const nextDay = dayIdx >= 0 && dayIdx < days.length - 1 ? days[dayIdx + 1] : null;

  const ag = agOrder(d.agenda || []);
  const pending = ag.filter(x => !x.done);
  const doneCount = ag.filter(x => x.done).length;
  const isDayDone = ag.length > 0 && pending.length === 0;

  let st = cityUiState.get(d.id);
  if (!st) {
    const defIdx = isToday ? Math.max(0, pending.findIndex(x => x.t && x.t >= nowHM)) : 0;
    const savedMode = (() => { try { return sessionStorage.getItem("v25-tmode-" + (d.city || "").toLowerCase()); } catch { return ""; } })();
    st = { idx: defIdx, mode: ["WALK", "TRANSIT", "DRIVE"].includes(savedMode) ? savedMode : "WALK" };
    cityUiState.set(d.id, st);
  }
  if (st.idx >= pending.length) st.idx = 0;

  const target = pending.length ? pending[st.idx] : null;
  const altNext = pending.length > 1 ? pending[(st.idx + 1) % pending.length] : null;

  const wx = weatherOfDay?.(d);
  const parks = parkList?.(d) || [];
  const reels = (reelsForCity?.(d.city) || []).slice(0, 3);
  const totalCities = new Set(days.map(x => x.city).filter(Boolean)).size;

  const targetFlightCode = (target && typeof flightCodeOf === "function" && /^voo\b|\bvoo\s+[a-z0-9]{2}\d{2,4}/i.test(target.txt || ""))
    ? flightCodeOf(target.txt)
    : "";
  const liveFlightData = (targetFlightCode && typeof cachedFlightOf === "function")
    ? cachedFlightOf(targetFlightCode, d.id)
    : null;
  const liveFlightLeg = liveFlightData?.found ? (liveFlightData.legs?.[0] || null) : null;

  const copilot = computeCityDecision({
    isToday,
    nowHM,
    target,
    altNext,
    wx,
    isOffline: !!isOffline || (typeof navigator !== "undefined" && !navigator.onLine),
    cityName: d.city,
    mode: st.mode,
    placeQ,
    liveFlightLeg,
  });

  const stateLabel = isTripEnded
    ? "ENCERRAMENTO"
    : copilot.state === "alert"
      ? "ALERTA · AGORA"
      : copilot.state === "offline"
        ? "OFFLINE · SALVO"
        : copilot.state === "indefinite"
          ? (isToday ? "HOJE · LIVRE" : "PRÉVIA · LIVRE")
          : (isToday ? "AGORA · HOJE" : "AGORA · PRÉVIA");

  root.innerHTML = `
    <div class="v21-live v30-live" data-copilot-state="${esc(copilot.state)}">
      <section class="v21-live-hero">
        <div class="v21-live-top">
          <span class="v21-live-pill"><i></i>${esc(stateLabel)}</span>
          ${wx ? `<span class="v21-live-wx">${Math.round(wx.max)}° / ${Math.round(wx.min)}°</span>` : ""}
        </div>
        <div class="v21-live-city-row">
          <div>
            <h2>${esc(d.city || "Sua viagem")}</h2>
            <small>${esc(weekday(d.id))}, ${esc(shortDate(d.id))}${ag.length ? ` · ${doneCount}/${ag.length} concluídas` : ""}</small>
          </div>
          <select id="v21LiveDay" aria-label="Escolher dia">
            ${days.map(x => { const pks = parkList?.(x) || []; const lbl = pks.length ? `🎢 ${pks.join(" + ")}` : `📍 ${x.city}`; return `<option value="${esc(x.id)}" ${x.id === d.id ? "selected" : ""}>${esc(lbl)} · ${esc(shortDate(x.id))}</option>`; }).join("")}
          </select>
        </div>

        ${parks.length && parkEligible ? `
          <button type="button" class="v21-live-park-cta" id="v21GoPark">
            <div>
              <b>🎢 Dia de Parque: ${esc(parks.join(" + "))}</b>
              <small>Abrir filas ao vivo, Lightning Lane e Modo Andar</small>
            </div>
            <span>Abrir →</span>
          </button>` : ""}
      </section>

      <section class="v21-live-card v30-copilot-card state-${esc(copilot.state)}">
        <div class="v30-card-top">
          <span class="v21-live-kicker">${target
            ? (copilot.state === "alert" ? "DECISÃO · HORA DE SAIR" : (isToday ? "PRÓXIMA DECISÃO" : "PRIMEIRA PARADA DO DIA"))
            : isTripEnded
              ? "RESUMO DA VIAGEM"
              : isDayDone
                ? "DIA CONCLUÍDO"
                : "DIA LIVRE"}</span>
          ${pending.length > 1 ? `<span class="v30-step-cnt">${st.idx + 1}/${pending.length}</span>` : ""}
        </div>

        ${copilot.alertBanner ? `
          <div class="v30-alert-strip ${esc(copilot.alertBanner.tone)}" role="status">
            <span>${esc(copilot.alertBanner.text)}</span>
          </div>` : ""}

        ${target ? `
          <div class="v30-decision-head">
            <div class="v30-dh-main">
              <b>${esc(copilot.headline)}</b>
              ${typeof whoBadge === "function" ? whoBadge(target) : ""}
              <small>${esc(copilot.subtitle)}</small>
            </div>
            <button type="button" class="v21-live-done" data-v21done="${esc(target.id)}" title="Marcar como concluída">✓ Feito</button>
          </div>

          <div class="v30-metrics-3" aria-label="Indicadores da próxima etapa">
            ${copilot.metrics.map((val, idx) => `
              <div><b>${esc(val)}</b><span>${esc(copilot.metricLabels[idx])}</span></div>
            `).join("")}
          </div>

          <div class="v30-mode-bar" role="tablist" aria-label="Meio de deslocamento">
            ${[["WALK", "A pé"], ["TRANSIT", "Transporte"], ["DRIVE", "Carro"]].map(([k, lbl]) => `
              <button type="button" class="${st.mode === k ? "on" : ""}" data-c30-mode="${k}">${lbl}</button>
            `).join("")}
          </div>

          <div class="v30-actions-2">
            ${targetFlightCode
              ? `<button type="button" class="v30-act-pri v315-fl-cta" id="v314LiveFlightBtn"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 19.5h19"/><path d="M4.2 14.2l14.6-4.6a1.6 1.6 0 0 0-.9-3l-4.6 1.4-4-4-1.7.6 1.9 4.5-3.4 1.1-1.9-1.5-1.3.5 2.1 5z"/></svg><span>Voo ${esc(targetFlightCode)}</span></button>`
              : `<a class="v30-act-pri" href="${esc(copilot.mapsUrl)}" target="_blank" rel="noopener">Traçar rota ↗</a>`}
            ${targetFlightCode
              ? `<a class="v30-act-sec" href="${esc(copilot.mapsUrl)}" target="_blank" rel="noopener">Rota ↗</a>`
              : (altNext
                ? `<button type="button" class="v30-act-sec" id="v30AltBtn">Outra opção</button>`
                : `<button type="button" class="v30-act-sec" id="v30AskBtn">Pedir ideia</button>`)}
          </div>

          <details class="v30-why">
            <summary>Por que agora?</summary>
            <ul>
              ${copilot.reasons.map(r => `<li>${esc(r)}</li>`).join("")}
            </ul>
          </details>
        ` : isTripEnded ? `
          <div class="v29-done-box">
            <b>Esta viagem já foi concluída ✓</b>
            <p>${totalCities} cidade${totalCities > 1 ? "s" : ""} · ${days.length} dia${days.length > 1 ? "s" : ""}${ag.length ? ` · ${doneCount}/${ag.length} concluídas neste dia` : ""}.</p>
            <div class="v29-done-acts">
              <button type="button" class="v29-done-pri" id="v29LiveContas">Revisar contas</button>
              <button type="button" class="v29-done-sec" id="v29LiveRot">Ver roteiro</button>
            </div>
          </div>
        ` : isDayDone ? `
          <div class="v29-done-box">
            <b>Todas as ${doneCount} atividades deste dia foram concluídas ✓</b>
            <p>${nextDay ? `Próximo dia: ${esc(nextDay.city)} (${esc(shortDate(nextDay.id))}).` : "Último dia do roteiro concluído."}</p>
            <div class="v29-done-acts">
              ${nextDay ? `<button type="button" class="v29-done-pri" id="v29LiveNextDay">Ver ${esc(shortDate(nextDay.id))} · ${esc(nextDay.city)}</button>` : `<button type="button" class="v29-done-pri" id="v29LiveContas">Revisar contas</button>`}
            </div>
          </div>
        ` : `
          <p class="v21-live-empty">Nenhuma atividade pendente neste dia. Peça ideias ao Concierge ou abra suas dicas dos Reels.</p>
        `}
      </section>

      <section class="v21-live-grid">
        <button type="button" class="v21-lbtn" id="v21LiveClara"><span class="v285-lbtn-ic t-pro"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5c-1.3 0-2.5-.3-3.6-.9L4 19.5l1.4-4.5A7.4 7.4 0 0 1 4.5 11.5a7.5 7.5 0 1 1 15.5 0z"/></svg></span><b>Concierge</b><small>Perguntas do agora</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveMap"><span class="v285-lbtn-ic t-near"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg></span><b>Mapa & Grupo</b><small>Ver pinos e radar</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveReels"><span class="v285-lbtn-ic t-reels"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M10 9.2v5.6l4.8-2.8z"/></svg></span><b>Dicas dos Reels</b><small>${reels.length ? reels.length + " salva(s) aqui" : "Importar do Instagram"}</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveEdit"><span class="v285-lbtn-ic t-ai"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="m13.5 6.5 3 3"/></svg></span><b>Editar dia</b><small>Ajustar horários</small></button>
      </section>

      ${ag.length ? `
        <section class="v21-live-card">
          <div class="v21-live-kicker">ROTEIRO DO DIA (${doneCount}/${ag.length})</div>
          <div class="v21-live-list">
            ${ag.map(item => `
              <div class="v21-live-row ${item.done ? "done" : ""} ${target && item.id === target.id ? "is-next" : ""}">
                <span class="t">${item.t ? esc(item.t) : "•"}</span>
                <span class="tx">${esc(item.txt)}${typeof whoBadge === "function" ? whoBadge(item) : ""}</span>
                <button type="button" class="ckb" data-v21done="${esc(item.id)}" aria-label="Marcar como concluído">${item.done ? "✓" : ""}</button>
              </div>
            `).join("")}
          </div>
        </section>` : ""}
    </div>
  `;

  root.querySelector("#v21LiveDay")?.addEventListener("change", e => onSelectDay(e.target.value));
  root.querySelector("#v21GoPark")?.addEventListener("click", () => onOpenPark(d.id));
  root.querySelector("#v21LiveClara")?.addEventListener("click", () => onOpenConcierge(d));
  root.querySelector("#v30AskBtn")?.addEventListener("click", () => onOpenConcierge(d));
  root.querySelector("#v21LiveMap")?.addEventListener("click", () => onOpenMap(d.id));
  root.querySelector("#v21LiveReels")?.addEventListener("click", () => onOpenReels());
  root.querySelector("#v21LiveEdit")?.addEventListener("click", () => onEditDay(d.id));
  root.querySelector("#v29LiveContas")?.addEventListener("click", () => onOpenContas?.());
  root.querySelector("#v29LiveRot")?.addEventListener("click", () => onOpenRoteiro?.());
  root.querySelector("#v29LiveNextDay")?.addEventListener("click", () => { if (nextDay) onSelectDay(nextDay.id); });
  root.querySelector("#v314LiveFlightBtn")?.addEventListener("click", () => {
    if (targetFlightCode && typeof onOpenFlight === "function") {
      onOpenFlight(targetFlightCode, d.id, target?.txt || "", target?.t || "");
    }
  });
  root.querySelector("#v30AltBtn")?.addEventListener("click", () => {
    st.idx = (st.idx + 1) % pending.length;
    renderCityLive(ctx);
  });
  root.querySelectorAll("[data-c30-mode]").forEach(btn => {
    btn.addEventListener("click", () => {
      st.mode = btn.dataset.c30Mode;
      try { sessionStorage.setItem("v25-tmode-" + (d.city || "").toLowerCase(), st.mode); } catch {}
      renderCityLive(ctx);
    });
  });
  root.querySelectorAll("[data-v21done]").forEach(btn => {
    btn.addEventListener("click", () => onToggleDone(d.id, btn.dataset.v21done));
  });
}
