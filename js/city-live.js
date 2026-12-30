/* =========================================================
   VOYA AGORA (CIDADE) v26.0.0 — Guia Live Universal (Qualquer Cidade)
   - Fica sempre visível na dock inferior: Roteiro · Live · [Parques] · Docs · Contas
   - Mostra o próximo passo do dia com contagem regressiva, clima,
     cartão de Transporte Público sob demanda, atalho para Parques (se for dia de parque),
     Dicas dos Reels da cidade e acesso rápido ao Concierge e Radar do Grupo.
   ========================================================= */
import { mountDayTransitCard } from "./transit-card.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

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
  // P1 Pós-viagem: nunca promover um item já concluído como "próxima parada" com rota ativa
  const next = pending.length
    ? (isToday ? (pending.find(x => x.t && x.t >= nowHM) || pending[0]) : pending[0])
    : null;
  const wx = weatherOfDay?.(d);
  const parks = parkList?.(d) || [];
  const reels = (reelsForCity?.(d.city) || []).slice(0, 3);
  const totalCities = new Set(days.map(x => x.city).filter(Boolean)).size;

  root.innerHTML = `
    <div class="v21-live">
      <section class="v21-live-hero">
        <div class="v21-live-top">
          <span class="v21-live-pill"><i></i>${isTripEnded ? "VIAGEM CONCLUÍDA" : (isToday ? "AGORA · HOJE" : "AGORA · PRÉVIA")}</span>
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

      <section class="v21-live-card">
        <div class="v21-live-kicker">${next
          ? (isToday ? "PRÓXIMO PASSO AGORA" : "PRIMEIRA PARADA DO DIA")
          : isTripEnded
            ? "RESUMO DA VIAGEM"
            : isDayDone
              ? "DIA CONCLUÍDO"
              : "DIA LIVRE"}</div>
        ${next ? `
          <div class="v21-live-next">
            <div class="v21-live-time">${next.t ? esc(next.t) : "•"}</div>
            <div class="v21-live-ntxt">
              <b>${esc(next.txt)}</b>
              ${typeof whoBadge === "function" ? whoBadge(next) : ""}
              ${next.place ? `<small>${esc(next.place)}</small>` : ""}
            </div>
            <button type="button" class="v21-live-done" data-v21done="${esc(next.id)}">✓ Feito</button>
          </div>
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
        <button type="button" class="v21-lbtn" id="v21LiveClara"><span class="v285-lbtn-ic t-pro"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5c-1.3 0-2.5-.3-3.6-.9L4 19.5l1.4-4.5A7.4 7.4 0 0 1 4.5 11.5a7.5 7.5 0 1 1 15.5 0z"/></svg></span><b>Concierge</b><small>Tirar dúvida do dia</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveMap"><span class="v285-lbtn-ic t-near"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg></span><b>Mapa & Grupo</b><small>Ver pinos e radar</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveReels"><span class="v285-lbtn-ic t-reels"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4.5"/><path d="M10 9.2v5.6l4.8-2.8z"/></svg></span><b>Dicas dos Reels</b><small>${reels.length ? reels.length + " salva(s) aqui" : "Importar do Instagram"}</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveEdit"><span class="v285-lbtn-ic t-ai"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="m13.5 6.5 3 3"/></svg></span><b>Editar dia</b><small>Ajustar horários</small></button>
      </section>

      ${ag.length ? `
        <section class="v21-live-card">
          <div class="v21-live-kicker">ROTEIRO DO DIA (${doneCount}/${ag.length})</div>
          <div class="v21-live-list">
            ${ag.map(item => `
              <div class="v21-live-row ${item.done ? "done" : ""}">
                <span class="t">${item.t ? esc(item.t) : "•"}</span>
                <span class="tx">${esc(item.txt)}${typeof whoBadge === "function" ? whoBadge(item) : ""}</span>
                <button type="button" class="ckb" data-v21done="${esc(item.id)}" aria-label="Marcar como concluído">${item.done ? "✓" : ""}</button>
              </div>
            `).join("")}
          </div>
        </section>` : ""}
    </div>
  `;

  // Monta o cartão de Transporte apenas quando há próxima parada pendente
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
  root.querySelectorAll("[data-v21done]").forEach(btn => {
    btn.addEventListener("click", () => onToggleDone(d.id, btn.dataset.v21done));
  });
}
