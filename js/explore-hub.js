/* =========================================================
   VOYA EXPLORE HUB v25.0.0 — Hub Enxuto com Abre/Fecha (Toggle)
   - Botões estilo "marcado/desmarcado": Raio-X do Dia, Reels por perto e Perto daqui
     abrem a janela no 1º toque e recolhem ao desmarcar no 2º toque
   - Ícone dos Reels corrigido (26x26 fixo, sem esticar)
   - Layout enxuto: sem despejar vários blocos abertos de uma vez
   ========================================================= */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

export function renderExploreHubHtml({
  day,
  anchor,
  cachedAi,
  nearAiHtml,
  openPanels = {},
  conciergeOpen = false,
  opportunities = [],
  reelsTips = [],
  parkName = "",
  hasPark = false,
  meetHtml = "",
  nearCats = [],
  nearMapUrl,
  mapsSearch,
  nearGeoPos,
  ic,
}) {
  const aiOn = !!openPanels.ai;
  const reelsOn = !!openPanels.reels;
  const nearOn = !!openPanels.near;
  const reelsCount = reelsTips.length;

  const quickActions = `
    <div class="v21-hub-acts" aria-label="Opções do Explorar">
      <button type="button" class="v21-hact toggle ${aiOn ? "on" : ""}" data-hub-toggle="ai" aria-pressed="${aiOn}">
        <span class="v25-ha-ic">🔭</span>
        <b class="v25-ha-lbl">Raio-X do Dia</b>
        <i class="v25-ha-st" aria-hidden="true">${aiOn ? "✓" : "▾"}</i>
      </button>
      <button type="button" class="v21-hact toggle reels ${reelsOn ? "on" : ""}" data-hub-toggle="reels" aria-pressed="${reelsOn}">
        <span class="v25-ha-ic">🎬</span>
        <b class="v25-ha-lbl">Reels${reelsCount ? ` (${reelsCount})` : ""}</b>
        <i class="v25-ha-st" aria-hidden="true">${reelsOn ? "✓" : "▾"}</i>
      </button>
      <button type="button" class="v21-hact toggle ${nearOn ? "on" : ""}" data-hub-toggle="near" aria-pressed="${nearOn}">
        <span class="v25-ha-ic">🧭</span>
        <b class="v25-ha-lbl">Perto daqui</b>
        <i class="v25-ha-st" aria-hidden="true">${nearOn ? "✓" : "▾"}</i>
      </button>
      <button type="button" class="v21-hact pri ${conciergeOpen ? "on" : ""}" data-hub="ask" aria-pressed="${conciergeOpen}">
        <span class="v25-ha-ic">💬</span>
        <b class="v25-ha-lbl">Perguntar ao Concierge</b>
      </button>
    </div>
  `;

  const aiPanel = `
    <div id="nearAi" class="v25-exp-pane" ${aiOn ? "" : "hidden"}>
      ${aiOn && cachedAi ? nearAiHtml(cachedAi) : ""}
    </div>
  `;

  const reelsPanel = reelsOn ? `
    <div class="near-box v21-hub-reels v25-exp-pane">
      <div class="v21-hub-rhead">
        <h4>🎬 Dicas dos Reels por perto</h4>
        <div class="v25-hub-rbtns">
          <button type="button" class="v21-hub-rbtn" data-hub="trends">🔥 Em Alta</button>
          <button type="button" class="v21-hub-rbtn" data-hub="reels">${reelsCount ? "Ver todos" : "+ Reel"}</button>
        </div>
      </div>
      ${reelsCount
        ? reelsTips.map(x => `
            <a class="cg-nrow v25-reel-row" href="${mapsSearch(x.p.nome + ", " + x.city)}" target="_blank" rel="noopener">
              <i class="v21-r-dot" aria-hidden="true">▶</i>
              <div class="v21-r-body">
                <b>${esc(x.p.nome)}</b>
                ${x.p.dica
                  ? `<small>${esc(x.p.dica.slice(0, 82))}</small>`
                  : (x.p.tipo ? `<small>${esc(x.p.tipo)}</small>` : "")}
              </div>
              ${ic("pin")}
            </a>`).join("")
        : `<p class="v21-hub-empty">Salve vídeos do Instagram Reels de ${esc(day.city || "sua viagem")} pelo botão <b>+ Reel</b> e os lugares aparecem aqui prontos para visitar.</p>`}
    </div>
  ` : "";

  const nearbyPanel = nearOn ? `
    <div class="near-box v25-exp-pane">
      <div class="v21-hub-rhead">
        <h4>🧭 Perto de ${esc(anchor.label)}</h4>
        <button type="button" class="v21-hub-geo" data-near-geo>${nearGeoPos ? "📍 GPS ativo" : "📍 Meu GPS"}</button>
      </div>
      <div class="near-grid">
        ${nearCats.map(([e, l, q]) => `<a href="${nearMapUrl(q, anchor)}" target="_blank" rel="noopener"><span>${e}</span>${l}</a>`).join("")}
      </div>
      <div class="near-meta">Abre no Google Maps grátis mostrando lotação ao vivo e horários de pico.</div>
    </div>
  ` : "";

  const parkCard = hasPark && parkName ? `
    <div class="near-box v21-hub-park" id="nearPark">
      <h4>🎢 ${esc(parkName)} agora</h4>
      <div class="skel" style="height:48px;margin:4px 0"></div>
    </div>` : "";

  const opsCard = opportunities.length ? `
    <div class="near-box v21-hub-ops">
      <h4>⚡ Oportunidades</h4>
      ${opportunities.map(x => `
        <button type="button" class="cg-nrow" data-cgo="${esc(x.id)}">
          ${ic(x.icon || "clock")}
          <span>${esc(x.title)}</span>
          ${ic("chev")}
        </button>`).join("")}
    </div>` : "";

  return `
    <div class="v21-hub">
      ${quickActions}
      ${aiPanel}
      ${reelsPanel}
      ${nearbyPanel}
      ${parkCard}
      ${opsCard}
      ${meetHtml}
      ${hasPark ? `<div class="near-credit">Filas: Powered by <a href="https://www.themeparks.wiki/" target="_blank" rel="noopener">ThemeParks.wiki</a></div>` : ""}
    </div>
  `;
}
