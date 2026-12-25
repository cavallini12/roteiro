/* =========================================================
   VOYA EXPLORE HUB v21.0.0 — Hub do Concierge no Cartão do Dia
   - Centraliza ações do Concierge, Dicas dos Reels (Instagram),
     Oportunidades, Radar de Parque, Ponto de Encontro e Perto de você
   ========================================================= */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

export function renderExploreHubHtml({
  day,
  anchor,
  cachedAi,
  nearAiHtml,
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
  const parkCard = hasPark && parkName ? `
    <div class="near-box v21-hub-park" id="nearPark">
      <h4>🎢 ${esc(parkName)} agora</h4>
      <div class="skel" style="height:54px;margin:4px 0"></div>
    </div>` : "";

  const quickActions = `
    <div class="v21-hub-acts" aria-label="Ações rápidas do Concierge">
      <button type="button" class="v21-hact pri" data-hub="ask">
        <span>💬</span>
        <b>Perguntar à Clara</b>
      </button>
      <button type="button" class="v21-hact" data-near-ai title="Eventos, horários de pico e 3 sugestões perto de você">
        <span>🔭</span>
        <b>Raio-X do Dia</b>
      </button>
      <button type="button" class="v21-hact reels" data-hub="reels">
        <span>🎬</span>
        <b>Reels & Em Alta</b>
      </button>
      <button type="button" class="v21-hact" data-hub="map">
        <span>🗺</span>
        <b>Mapa + Grupo</b>
      </button>
    </div>
  `;

  const opsCard = opportunities.length ? `
    <div class="near-box v21-hub-ops">
      <h4>⚡ Oportunidades do Concierge</h4>
      ${opportunities.map(x => `
        <button type="button" class="cg-nrow" data-cgo="${esc(x.id)}">
          ${ic(x.icon || "clock")}
          <span>${esc(x.title)}</span>
          ${ic("chev")}
        </button>`).join("")}
    </div>` : "";

  const reelsCard = `
    <div class="near-box v21-hub-reels">
      <div class="v21-hub-rhead">
        <h4>🎬 Dicas dos Reels por perto</h4>
        <div style="display:flex;gap:5px"><button type="button" class="v21-hub-rbtn" data-hub="trends">🔥 Em Alta</button><button type="button" class="v21-hub-rbtn" data-hub="reels">${reelsTips.length ? "Ver todos" : "+ Reel"}</button></div>
      </div>
      ${reelsTips.length
        ? reelsTips.map(x => `
            <a class="cg-nrow" href="${mapsSearch(x.p.nome + ", " + x.city)}" target="_blank" rel="noopener">
              <span class="v21-r-dot">▶</span>
              <span><b>${esc(x.p.nome)}</b>${x.p.dica ? `<small style="display:block">${esc(x.p.dica.slice(0, 72))}</small>` : (x.p.tipo ? ` <small>· ${esc(x.p.tipo)}</small>` : "")}</span>
              ${ic("pin")}
            </a>`).join("")
        : `<p class="v21-hub-empty">Salve vídeos do Instagram Reels de ${esc(day.city || "sua viagem")} pelo botão <b>Reels</b> e seus lugares aparecem aqui prontos para visitar.</p>`}
    </div>
  `;

  const nearbyCard = `
    <div class="near-box">
      <div class="v21-hub-rhead">
        <h4>🧭 Perto de ${esc(anchor.label)}</h4>
        <button type="button" class="v21-hub-geo" data-near-geo>${nearGeoPos ? "📍 GPS ativo" : "📍 Meu GPS"}</button>
      </div>
      <div class="near-grid">
        ${nearCats.map(([e, l, q]) => `<a href="${nearMapUrl(q, anchor)}" target="_blank" rel="noopener"><span>${e}</span>${l}</a>`).join("")}
      </div>
      <div class="near-meta">Abre no Google Maps grátis já mostrando lotação ao vivo e horários de pico.</div>
    </div>
  `;

  return `
    <div class="v21-hub">
      ${quickActions}
      ${parkCard}
      ${opsCard}
      ${reelsCard}
      <div id="nearAi">${cachedAi ? nearAiHtml(cachedAi) : ""}</div>
      ${meetHtml}
      ${nearbyCard}
      ${hasPark ? `<div class="near-credit">Filas: Powered by <a href="https://www.themeparks.wiki/" target="_blank" rel="noopener">ThemeParks.wiki</a></div>` : ""}
    </div>
  `;
}
