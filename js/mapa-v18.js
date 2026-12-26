/* =========================================================
   VOYA • MAPA LIVE v18.0.0
   - Filtro "👥 Só o grupo" (mostra apenas os outros integrantes)
   - Compartilhamento opt-in por dia + "Atualizar minha posição"
   - Clara 100% em texto (zero áudio falado)
   - Conectado ao Live Simulator (?sim=1)
   ========================================================= */
import { findKbPark, typicalWaitForHour, walkMinutes, normParkText } from "./park-engine.js";
import { loadParkKB } from "./park-rag.js";
import { MAP_PRESETS, buildCurvePath } from "./park-live.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let kbCache = null;
let mode3d = true;
let activeFilter = "rides"; // rides | group | food | indoor | lockers
let selectedId = null;
let searchQ = "";

export function setMapa3DMode(v) { mode3d = !!v; }
export function getMapaFilter() { return activeFilter; }
export function setMapaFilter(f) { activeFilter = f; }

export async function renderMapaLiveV18(ctx) {
  const {
    host, parkName, presence, sim,
    onSwitchToVector, onStartNav, onAskClara, showToast,
  } = ctx;
  if (!host || !parkName) return false;

  if (!kbCache) kbCache = await loadParkKB();
  const kbPark = findKbPark(kbCache, parkName);
  const preset = kbPark && MAP_PRESETS[kbPark.id];
  if (!kbPark || !preset || !mode3d) {
    host.innerHTML = "";
    host.classList.add("hidden");
    return false;
  }

  host.classList.remove("hidden");
  const isSim = !!sim?.isActive?.();
  const nowMin = isSim ? sim.getNowMin() : 600;
  const q = normParkText(searchQ);

  // Outros integrantes do grupo (reais via Firestore ou simulados no modo ensaio)
  const others = isSim
    ? (sim.getOthers() || [])
    : (presence?.getOthers({ parkId: kbPark.id }) || []);
  const isSharing = !!presence?.isSharing?.();

  const rides = kbPark.rides
    .filter(r => !q || normParkText(r.name).includes(q) || normParkText(r.land).includes(q))
    .map(r => {
      const coords = preset.rides[r.id] || preset.lands[r.land] || { x: 50, y: 40 };
      const simSt = isSim ? sim.getRideSimState(r) : null;
      return {
        ...r,
        x: coords.x, y: coords.y,
        wait: simSt ? simSt.wait : typicalWaitForHour(r, nowMin),
        status: simSt ? simSt.status : "OPERATING",
      };
    });

  const sel = rides.find(r => r.id === selectedId) || rides[0];
  if (sel) selectedId = sel.id;
  const me = preset.me;
  const walk = sel ? (walkMinutes(kbPark, kbPark.lands[0], sel.land) ?? 5) : 4;
  const onlyGroup = activeFilter === "group";
  const routeD = (!onlyGroup && sel) ? buildCurvePath(me, sel) : "";

  const diningPins = Object.entries(kbPark.diningSpots || {}).map(([land, spot], idx) => {
    const c = preset.lands[land] || { x: 50, y: 45 };
    return { id: "din-" + idx, name: spot.name, land, waitLabel: spot.mobileOrder ? "Mobile Order" : "Quick Service", x: c.x, y: c.y, tip: spot.tip };
  });

  const pinsToShow = onlyGroup ? [] : (activeFilter === "food" ? diningPins : rides.slice(0, 5));

  // Posiciona os outros integrantes na área correspondente do mapa ilustrado
  const groupPins = others.map((m, idx) => {
    const base = (m.land && preset.lands[m.land]) || preset.lands[kbPark.lands[(idx + 1) % kbPark.lands.length]] || { x: 50, y: 50 };
    const dx = (idx % 2 === 0 ? -3 : 3) * (idx > 1 ? 1.4 : 1);
    const dy = (idx % 3 - 1) * 3.5;
    return { ...m, x: Math.max(10, Math.min(90, base.x + dx)), y: Math.max(12, Math.min(86, base.y + dy)) };
  });

  host.innerHTML = `
    <div class="vm16">
      <div class="vm16-top">
        <div class="vm16-title-row">
          <h2>Mapa Live ${isSim ? '<span class="v18-sim-tag">ENSAIO</span>' : ""}</h2>
          <button type="button" class="vm16-mode-pill" id="vm16Vec">🗺 Mapa GPS</button>
        </div>
        <div class="vm16-search">
          <span>🔍</span>
          <input type="text" id="vm16Q" value="${esc(searchQ)}" placeholder="Buscar atração ou área…">
        </div>
        <div class="vm16-filters">
          <button type="button" class="vm16-fchip ${onlyGroup ? "on group-on" : ""}" data-mf="group">👥 Só o grupo${others.length ? " (" + others.length + ")" : ""}</button>
          <button type="button" class="vm16-fchip ${activeFilter === "rides" ? "on" : ""}" data-mf="rides">🎢 Atrações</button>
          <button type="button" class="vm16-fchip ${activeFilter === "food" ? "on" : ""}" data-mf="food">🍔 Comida</button>
          <button type="button" class="vm16-fchip ${activeFilter === "indoor" ? "on" : ""}" data-mf="indoor">🏠 Cobertas</button>
          <button type="button" class="vm16-fchip ${activeFilter === "lockers" ? "on" : ""}" data-mf="lockers">🔐 Armários</button>
        </div>
      </div>

      <div class="vm16-canvas">
        <img class="vm16-img" src="${preset.jpg}" alt="Mapa 3D ${esc(kbPark.name)}" onerror="this.onerror=null;this.src='${preset.svg}'">
        ${routeD ? `<svg class="vg-route-svg" viewBox="0 0 400 300" preserveAspectRatio="none">
          <path class="vg-route-glow" d="${routeD}"/>
          <path class="vg-route-line" d="${routeD}"/>
        </svg>` : ""}
        ${!onlyGroup ? `<div class="vg-me-dot" style="left:${me.x}%;top:${me.y}%"></div>` : ""}

        <!-- Pinos de atracoes (ocultos quando "So o grupo" esta ativo) -->
        ${pinsToShow
          .filter(p => activeFilter === "indoor" ? p.indoor : activeFilter === "lockers" ? (p.lockers && p.lockers !== "none") : true)
          .map(pin => {
            const isSel = sel && pin.id === sel.id;
            const label = pin.name.split(":")[0].replace(/^(Jurassic World|Harry Potter and the|Star Wars:|The Amazing Adventures of)\s*/i, "").slice(0, 22);
            return `<button type="button" class="vg-pin ${isSel ? "active" : ""} ${pin.status === "DOWN" ? "paused" : ""}" style="left:${pin.x}%;top:${pin.y}%" data-mpin="${esc(pin.id)}">
              <b>${esc(label)}: ${pin.status === "DOWN" ? "Parada" : (pin.waitLabel ? esc(pin.waitLabel) : pin.wait + " min")}</b>
              ${isSel && pin.status !== "DOWN" ? `<span class="vg-pin-tag">✓ Recomendado Agora</span>` : ""}
            </button>`;
          }).join("")}

        <!-- Pinos das OUTRAS pessoas do grupo -->
        ${groupPins.map(m => `
          <div class="v18-person-pin" style="left:${m.x}%;top:${m.y}%;--pc:${esc(m.color)}" title="${esc(m.name)} · ${esc(m.land || "no parque")} · ${esc(m.freshness)}">
            <span class="v18-av">${esc((m.name || "?")[0].toUpperCase())}</span>
            <span class="v18-plbl"><b>${esc(m.name)}</b><small>${esc(m.freshness)}</small></span>
          </div>
        `).join("")}

        <div class="vm16-float-tools">
          <button type="button" class="vm16-ftool" id="vm16To2d" title="Abrir GPS Real">GPS</button>
          <button type="button" class="vm16-ftool" id="vm16Center" title="Atualizar minha posição">⌖</button>
        </div>
      </div>

      ${onlyGroup ? `
      <section class="vm16-sheet">
        <h3>👥 Radar do Grupo · ${esc(kbPark.name)}</h3>
        <div class="vm16-sheet-meta">
          ${others.length
            ? `Mostrando apenas os outros ${others.length} integrante(s) com posição recente.${isSim ? " (Modo Ensaio)" : ""}`
            : "Ninguém do grupo compartilhou a posição nos últimos 60 min."}
        </div>
        ${others.length ? `
          <div class="v18-grp-list">
            ${others.map(m => `<div class="v18-grp-row">
              <i style="background:${esc(m.color)}">${esc((m.name || "?")[0].toUpperCase())}</i>
              <div><b>${esc(m.name)}</b><small>${esc(m.land || "Área do parque")} · ${esc(m.freshness)}</small></div>
              ${m.simulated ? '<span class="v18-sim-mini">sim</span>' : ""}
            </div>`).join("")}
          </div>` : ""}
        <div class="vm16-sheet-btns">
          ${isSim
            ? `<button type="button" class="v16-cta" id="vm18MoveGrp">👥 Mover grupo (ensaio)</button>`
            : `<button type="button" class="${isSharing ? "vm16-btn-sec" : "v16-cta"}" id="vm18Share">${isSharing ? "⏸ Pausar minha posição" : "📍 Compartilhar minha posição"}</button>`}
          <button type="button" class="vm16-btn-sec" id="vm18Ping">${isSim ? "🗺 Ver no GPS" : "↻ Atualizar agora"}</button>
        </div>
      </section>` : sel ? `
      <section class="vm16-sheet">
        <h3>A Caminho: ${esc(sel.name)} • ${sel.wait} min</h3>
        <div class="vm16-sheet-meta">🚶 ${walk} min a pé · Área: ${esc(sel.land)} · ${sel.indoor ? "Coberta" : "Externa"}</div>
        <div class="vm16-sheet-clara">Concierge: “${esc(sel.tips?.[0] || kbPark.ropeDropStrategy)}”</div>
        <div class="vm16-sheet-btns">
          <button type="button" class="v16-cta" id="vm16Go">→ Iniciar Live Walk</button>
          <button type="button" class="vm16-btn-sec" id="vm16Ask">💬 Perguntar</button>
        </div>
      </section>` : ""}
    </div>
  `;

  host.querySelector("#vm16Vec").onclick = () => { mode3d = false; onSwitchToVector(); };
  host.querySelector("#vm16To2d").onclick = () => { mode3d = false; onSwitchToVector(); };
  host.querySelector("#vm16Center").onclick = () => {
    if (isSim) { sim.moveGroup(kbCache); showToast("Posições simuladas atualizadas"); }
    else presence?.refreshNow(kbPark.id);
  };
  host.querySelector("#vm16Q").oninput = e => { searchQ = e.target.value; renderMapaLiveV18(ctx); };
  host.querySelectorAll("[data-mf]").forEach(b => { b.onclick = () => { activeFilter = b.dataset.mf; renderMapaLiveV18(ctx); }; });
  host.querySelectorAll("[data-mpin]").forEach(b => { b.onclick = () => { selectedId = b.dataset.mpin; renderMapaLiveV18(ctx); }; });
  host.querySelector("#vm16Go")?.addEventListener("click", () => onStartNav(sel?.name || kbPark.name));
  host.querySelector("#vm16Ask")?.addEventListener("click", () => onAskClara(kbPark.name, sel?.name || ""));
  host.querySelector("#vm18Share")?.addEventListener("click", () => presence?.setSharing(!isSharing, kbPark.id));
  host.querySelector("#vm18MoveGrp")?.addEventListener("click", () => sim?.moveGroup(kbCache));
  host.querySelector("#vm18Ping")?.addEventListener("click", () => {
    if (isSim) { mode3d = false; onSwitchToVector(); }
    else presence?.refreshNow(kbPark.id);
  });
  return true;
}
