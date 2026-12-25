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
}) {
  if (!root || !days.length) return;
  const d = days.find(x => x.id === activeDayId) || days.find(x => x.id === todayId) || days[0];
  if (!d) return;

  const isToday = d.id === todayId;
  const ag = agOrder(d.agenda || []);
  const pending = ag.filter(x => !x.done);
  const next = isToday
    ? (pending.find(x => x.t && x.t >= nowHM) || pending[0] || null)
    : (pending[0] || ag[0] || null);
  const doneCount = ag.filter(x => x.done).length;
  const wx = weatherOfDay?.(d);
  const parks = parkList?.(d) || [];
  const reels = (reelsForCity?.(d.city) || []).slice(0, 3);

  root.innerHTML = `
    <div class="v21-live">
      <section class="v21-live-hero">
        <div class="v21-live-top">
          <span class="v21-live-pill"><i></i>${isToday ? "AGORA · HOJE" : "AGORA · PRÉVIA"}</span>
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
        <div class="v21-live-kicker">${next ? (isToday ? "PRÓXIMO PASSO AGORA" : "PRIMEIRA PARADA DO DIA") : "DIA LIVRE"}</div>
        ${next ? `
          <div class="v21-live-next">
            <div class="v21-live-time">${next.t ? esc(next.t) : "•"}</div>
            <div class="v21-live-ntxt">
              <b>${esc(next.txt)}</b>
              ${next.place ? `<small>${esc(next.place)}</small>` : ""}
            </div>
            ${!next.done ? `<button type="button" class="v21-live-done" data-v21done="${esc(next.id)}">✓ Feito</button>` : `<span class="v21-live-ok">✓</span>`}
          </div>
        ` : `
          <p class="v21-live-empty">Nenhuma atividade pendente neste dia. Peça ideias ao Concierge ou abra suas dicas dos Reels.</p>
        `}
        <div id="v21LiveTransit"></div>
      </section>

      <section class="v21-live-grid">
        <button type="button" class="v21-lbtn" id="v21LiveClara"><span>💬</span><b>Concierge</b><small>Tirar dúvida do dia</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveMap"><span>🗺</span><b>Mapa & Grupo</b><small>Ver pinos e radar</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveReels"><span>🎬</span><b>Dicas dos Reels</b><small>${reels.length ? reels.length + " salva(s) aqui" : "Importar do Instagram"}</small></button>
        <button type="button" class="v21-lbtn" id="v21LiveEdit"><span>✏️</span><b>Editar dia</b><small>Ajustar horários</small></button>
      </section>

      ${ag.length ? `
        <section class="v21-live-card">
          <div class="v21-live-kicker">ROTEIRO DO DIA (${doneCount}/${ag.length})</div>
          <div class="v21-live-list">
            ${ag.map(item => `
              <div class="v21-live-row ${item.done ? "done" : ""}">
                <span class="t">${item.t ? esc(item.t) : "•"}</span>
                <span class="tx">${esc(item.txt)}</span>
                <button type="button" class="ckb" data-v21done="${esc(item.id)}" aria-label="Marcar como concluído">${item.done ? "✓" : ""}</button>
              </div>
            `).join("")}
          </div>
        </section>` : ""}
    </div>
  `;

  // Monta o cartão de Transporte Público sob demanda dentro do Live
  const trHost = root.querySelector("#v21LiveTransit");
  if (trHost && ag.length) {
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
  root.querySelectorAll("[data-v21done]").forEach(btn => {
    btn.addEventListener("click", () => onToggleDone(d.id, btn.dataset.v21done));
  });
}
