/* =========================================================
   VOYA AGORA (CIDADE) v30.0.0 — Copiloto Contextual (Bloco 1)
   - Mesma gramática de decisão do Parque: faixa de contexto, 1 decisão
     principal, 3 números grandes, "Por quê?", 2 ações no polegar e
     lógica determinística de Hora de Sair (em degraus, sem spam).
   - Cinco estados explícitos: Normal, Alerta, Indefinição, Offline e Encerramento.
   ========================================================= */
import { mountDayTransitCard, buildGoogleMapsDirUrl } from "./transit-card.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function parseHM(hm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hm || "").trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function fmtMin(totalMin) {
  const v = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
}

function computeDepartureState({ isToday, nowHM, next, altNext, wx, isOffline, cityName }) {
  if (!next) return { state: "empty", reasons: [], metrics: ["—", "—", wx ? `${Math.round(wx.max)}°` : "—"], metricLabels: ["Caminhada", "Janela", "Clima"] };

  const targetMin = parseHM(next.t);
  const nowMin = isToday ? parseHM(nowHM) : null;
  const rainProb = Number(wx?.rain ?? 0);
  const isRainRisk = rainProb >= 55;
  const isFixedBooking = /reserv|ingresso|voo|check-?in|show|mirante|embarque|mesa|tour/i.test(`${next.txt} ${next.place || ""}`);
  const bufferMin = isFixedBooking ? 15 : 10;
  const estWalkMin = next.place ? 12 : 8;

  let state = "normal";
  let alertBanner = null;
  let windowMetric = "Livre";
  let windowLabel = "Janela";
  let headline = next.txt;
  let subtitle = next.place ? `Próxima parada em ${next.place}` : "Próxima etapa do roteiro urbano";
  const reasons = [];

  if (targetMin !== null && nowMin !== null) {
    const minsUntil = targetMin - nowMin;
    const leaveAtMin = targetMin - estWalkMin - bufferMin;
    const minsToLeave = leaveAtMin - nowMin;

    if (minsUntil < 0) {
      const lateMin = Math.abs(minsUntil);
      state = "alert";
      windowMetric = `+${lateMin}m`;
      windowLabel = "Atraso";
      headline = `Horário de ${next.txt} passou (${next.t})`;
      subtitle = altNext ? `Considere seguir para ${altNext.txt} ou confirmar no canal oficial.` : "Revalide com o grupo se ainda vale manter.";
      alertBanner = { tone: "late", text: `Compromisso marcado para ${next.t} · margem vencida há ${lateMin} min` };
      reasons.push(`O horário agendado (${next.t}) já passou em ${lateMin} min.`);
    } else if (minsToLeave <= 5) {
      state = "alert";
      windowMetric = `Saia ${fmtMin(leaveAtMin)}`;
      windowLabel = "Hora de sair";
      headline = `Sair agora para ${next.txt}`;
      subtitle = `Chegada estimada ~${fmtMin(nowMin + estWalkMin)} (compromisso às ${next.t}).`;
      alertBanner = { tone: "urgent", text: `Janela crítica: faltam ${Math.max(0, minsUntil)} min para ${next.t}` };
      reasons.push(`Deslocamento estimado de ${estWalkMin} min + ${bufferMin} min de margem exige saída imediata.`);
    } else if (minsToLeave <= 25) {
      state = "alert";
      windowMetric = `${minsToLeave}m`;
      windowLabel = "P/ sair";
      headline = `${next.txt} · saída às ${fmtMin(leaveAtMin)}`;
      subtitle = `Faltam ${minsUntil} min para o horário das ${next.t}.`;
      alertBanner = { tone: "soon", text: `Prepare a saída em ${minsToLeave} min (às ${fmtMin(leaveAtMin)})` };
      reasons.push(`Reservamos ${bufferMin} min de folga antes de ${next.t} além da caminhada.`);
    } else {
      const slack = minsUntil - estWalkMin;
      windowMetric = `${slack}m`;
      windowLabel = "Folga";
      reasons.push(`Há ${minsUntil} min até ${next.t} — margem confortável para o trajeto.`);
    }
  } else if (targetMin !== null) {
    windowMetric = next.t;
    windowLabel = "Horário";
    reasons.push(`Prévia do dia: compromisso programado para ${next.t}.`);
  } else {
    state = "indefinite";
    windowMetric = "Sem hora";
    windowLabel = "Janela";
    reasons.push("Atividade sem horário fixo — você controla o ritmo e a ordem.");
  }

  if (isRainRisk) {
    if (state === "normal") state = "alert";
    alertBanner = alertBanner || { tone: "soon", text: `Chuva provável (${rainProb}%) — priorize trechos cobertos em ${cityName || "cidade"}` };
    reasons.push(`Probabilidade de chuva de ${rainProb}% no dia; valide alternativas cobertas.`);
  }

  if (isOffline && state === "normal") {
    state = "offline";
    reasons.push("Sem conexão: exibindo roteiro salvo no aparelho (dados ao vivo indisponíveis).");
  } else if (isOffline) {
    reasons.push("Modo offline: tempos de trânsito são estimativas locais.");
  }

  if (altNext) {
    reasons.push(`Alternativa próxima na fila: ${altNext.txt}${altNext.t ? ` (${altNext.t})` : ""}.`);
  }

  const tempMetric = wx && Number.isFinite(wx.max) ? `${Math.round(wx.max)}°` : "—";
  const mapsUrl = buildGoogleMapsDirUrl({
    origin: "",
    destination: placeQ ? placeQ(next, cityName) : (next.place || next.txt),
    mode: "WALK",
  });

  return {
    state,
    headline,
    subtitle,
    alertBanner,
    reasons,
    mapsUrl,
    metrics: [`~${estWalkMin}m`, windowMetric, tempMetric],
    metricLabels: ["Caminhada", windowLabel, "Clima"],
  };
}

export function renderCityLive({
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
  getToken,
  showToast,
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
}) {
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
  const next = pending.length
    ? (isToday ? (pending.find(x => x.t && x.t >= nowHM) || pending[0]) : pending[0])
    : null;
  const altNext = next ? (pending.find(x => x.id !== next.id) || null) : null;

  const wx = weatherOfDay?.(d);
  const parks = parkList?.(d) || [];
  const reels = (reelsForCity?.(d.city) || []).slice(0, 3);
  const totalCities = new Set(days.map(x => x.city).filter(Boolean)).size;

  const copilot = computeDepartureState({
    isToday,
    nowHM,
    next,
    altNext,
    wx,
    isOffline: !!isOffline || (typeof navigator !== "undefined" && !navigator.onLine),
    cityName: d.city,
  });

  const stateLabel = isTripEnded
    ? "ENCERRAMENTO"
    : copilot.state === "alert"
      ? "ALERTA · AGORA"
      : copilot.state === "offline"
        ? "OFFLINE · SALVO"
        : copilot.state === "indefinite"
          ? (isToday ? "HOJE · SEM HORA" : "PRÉVIA · SEM HORA")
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
        <div class="v21-live-kicker">${next
          ? (copilot.state === "alert" ? "DECISÃO · HORA DE SAIR" : (isToday ? "PRÓXIMA DECISÃO" : "PRIMEIRA PARADA DO DIA"))
          : isTripEnded
            ? "RESUMO DA VIAGEM"
            : isDayDone
              ? "DIA CONCLUÍDO"
              : "DIA LIVRE"}</div>

        ${copilot.alertBanner ? `
          <div class="v30-alert-strip ${esc(copilot.alertBanner.tone)}" role="status">
            <span>${esc(copilot.alertBanner.text)}</span>
          </div>` : ""}

        ${next ? `
          <div class="v30-decision-head">
            <div class="v30-dh-main">
              <b>${esc(copilot.headline)}</b>
              ${typeof whoBadge === "function" ? whoBadge(next) : ""}
              <small>${esc(copilot.subtitle)}</small>
            </div>
            <span class="v30-time-pill">${next.t ? esc(next.t) : "Livre"}</span>
          </div>

          <div class="v30-metrics-3" aria-label="Indicadores da próxima etapa">
            ${copilot.metrics.map((val, idx) => `
              <div><b>${esc(val)}</b><span>${esc(copilot.metricLabels[idx])}</span></div>
            `).join("")}
          </div>

          <div class="v30-actions-2">
            <a class="v30-act-pri" href="${esc(copilot.mapsUrl)}" target="_blank" rel="noopener">Traçar rota ↗</a>
            ${altNext
              ? `<button type="button" class="v30-act-sec" id="v30AltBtn">Outra opção</button>`
              : `<button type="button" class="v30-act-sec" data-v21done="${esc(next.id)}">✓ Marcar feito</button>`}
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
        ${next ? `<div id="v21LiveTransit"></div>` : ""}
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
              <div class="v21-live-row ${item.done ? "done" : ""} ${next && item.id === next.id ? "is-next" : ""}">
                <span class="t">${item.t ? esc(item.t) : "•"}</span>
                <span class="tx">${esc(item.txt)}${typeof whoBadge === "function" ? whoBadge(item) : ""}</span>
                <button type="button" class="ckb" data-v21done="${esc(item.id)}" aria-label="Marcar como concluído">${item.done ? "✓" : ""}</button>
              </div>
            `).join("")}
          </div>
        </section>` : ""}
    </div>
  `;

  const trHost = root.querySelector("#v21LiveTransit");
  if (trHost && next && pending.length) {
    mountDayTransitCard({
      host: trHost,
      day: d,
      isToday,
      nowHM,
      agenda: ag,
      placeQ,
      parkList,
      getToken,
      showToast,
      stateScope: "live",
      defaultOpen: false,
    });
  }

  root.querySelector("#v21LiveDay")?.addEventListener("change", e => onSelectDay(e.target.value));
  root.querySelector("#v21GoPark")?.addEventListener("click", () => onOpenPark(d.id));
  root.querySelector("#v21LiveClara")?.addEventListener("click", () => onOpenConcierge(d));
  root.querySelector("#v21LiveMap")?.addEventListener("click", () => onOpenMap(d.id));
  root.querySelector("#v21LiveReels")?.addEventListener("click", () => onOpenReels());
  root.querySelector("#v21LiveEdit")?.addEventListener("click", () => onEditDay(d.id));
  root.querySelector("#v29LiveContas")?.addEventListener("click", () => onOpenContas?.());
  root.querySelector("#v29LiveRot")?.addEventListener("click", () => onOpenRoteiro?.());
  root.querySelector("#v29LiveNextDay")?.addEventListener("click", () => { if (nextDay) onSelectDay(nextDay.id); });
  root.querySelector("#v30AltBtn")?.addEventListener("click", () => {
    if (!altNext) return;
    showToast(`Alternativa: ${altNext.txt}${altNext.t ? ` (${altNext.t})` : ""} — toque no mapa ou em Editar dia para priorizar.`);
    onOpenMap(d.id);
  });
  root.querySelectorAll("[data-v21done]").forEach(btn => {
    btn.addEventListener("click", () => onToggleDone(d.id, btn.dataset.v21done));
  });
}
