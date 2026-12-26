/* =========================================================
   VOYA EXPLORE HUB v28.5.0 — Ícones Vetoriais Unificados + Check-up PRO
   - Ícones SVG minimalistas unificados (zero emojis avulsos)
   - Substitui "Perguntar ao Concierge" por "Conferir o dia" (PRO)
   - Destaque visual suave quando acionado pelo atalho da aba Programação
   ========================================================= */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

export function renderExploreHubHtml({
  day,
  anchor,
  cachedAi,
  nearAiHtml,
  openPanels = {},
  highlightCheckup = false,
  hasAgenda = false,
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
        <span class="v285-ic t-ai" aria-hidden="true">${ic("scan")}</span>
        <b class="v25-ha-lbl">Raio-X do Dia</b>
        <i class="v25-ha-st" aria-hidden="true">${aiOn ? "✓" : "▾"}</i>
      </button>
      <button type="button" class="v21-hact toggle reels ${reelsOn ? "on" : ""}" data-hub-toggle="reels" aria-pressed="${reelsOn}">
        <span class="v285-ic t-reels" aria-hidden="true">${ic("reel")}</span>
        <b class="v25-ha-lbl">Reels${reelsCount ? ` (${reelsCount})` : ""}</b>
        <i class="v25-ha-st" aria-hidden="true">${reelsOn ? "✓" : "▾"}</i>
      </button>
      <button type="button" class="v21-hact toggle ${nearOn ? "on" : ""}" data-hub-toggle="near" aria-pressed="${nearOn}">
        <span class="v285-ic t-near" aria-hidden="true">${ic("compass")}</span>
        <b class="v25-ha-lbl">Perto daqui</b>
        <i class="v25-ha-st" aria-hidden="true">${nearOn ? "✓" : "▾"}</i>
      </button>
      <button type="button" class="v21-hact pri checkup ${highlightCheckup ? "v285-pulse" : ""}" data-hub="checkup" title="${hasAgenda ? "Auditar horários, deslocamentos e ritmo deste dia" : "Adicione atividades no dia para conferir"}">
        <span class="v285-ic t-pro" aria-hidden="true">${ic("searchCheck")}</span>
        <b class="v25-ha-lbl">Conferir o dia</b>
        <span class="v285-pro-tag">PRO</span>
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
        <h4><span class="v285-h-ic">${ic("reel")}</span>Dicas dos Reels por perto</h4>
        <div class="v25-hub-rbtns">
          <button type="button" class="v21-hub-rbtn" data-hub="trends">${ic("trending")} Em Alta</button>
          <button type="button" class="v21-hub-rbtn" data-hub="reels">${reelsCount ? "Ver todos" : "+ Reel"}</button>
        </div>
      </div>
      ${reelsCount
        ? reelsTips.map(x => `
            <a class="cg-nrow v25-reel-row" href="${mapsSearch(x.p.nome + ", " + x.city)}" target="_blank" rel="noopener">
              <i class="v21-r-dot" aria-hidden="true">${ic("play")}</i>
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
        <h4><span class="v285-h-ic">${ic("compass")}</span>Perto de ${esc(anchor.label)}</h4>
        <button type="button" class="v21-hub-geo" data-near-geo>${ic("pin")} ${nearGeoPos ? "GPS ativo" : "Meu GPS"}</button>
      </div>
      <div class="near-grid">
        ${nearCats.map(([icoName, l, q]) => `<a href="${nearMapUrl(q, anchor)}" target="_blank" rel="noopener"><span class="v285-cat-ic">${ic(icoName)}</span>${l}</a>`).join("")}
      </div>
      <div class="near-meta">Abre no Google Maps grátis mostrando lotação ao vivo e horários de pico.</div>
    </div>
  ` : "";

  const parkCard = hasPark && parkName ? `
    <div class="near-box v21-hub-park" id="nearPark">
      <h4><span class="v285-h-ic">${ic("ride")}</span>${esc(parkName)} agora</h4>
      <div class="skel" style="height:48px;margin:4px 0"></div>
    </div>` : "";

  const opsCard = opportunities.length ? `
    <div class="near-box v21-hub-ops">
      <h4><span class="v285-h-ic">${ic("zap")}</span>Oportunidades</h4>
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
