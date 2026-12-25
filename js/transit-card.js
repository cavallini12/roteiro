/* =========================================================
   VOYA TRANSIT CARD v25.0.0 — Janelinha "Próxima atração"
   - Enxuta, sem botão "Consultar" (evita depender de faturamento Routes API)
   - Botão direto "🗺 Rota ↗" gerando rota no Google Maps do local atual
     até a próxima atração selecionada
   - Setinhas compactas ‹ › para ir clicando pelas atrações do dia
   - Mantém queryTransitRoute exportado para uso futuro se reativar API
   ========================================================= */

const WORKER_BASE = "https://voya-travel-rag-dev.cuiatec.workers.dev";
const TRANSIT_WORKER_URL = WORKER_BASE + "/transit";

const routeCache = new Map();
const cardUiState = new Map();

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clip = (s, n = 40) => {
  const str = String(s || "").trim();
  return str.length > n ? str.slice(0, n - 1).trimEnd() + "…" : str;
};

function haptic(ms = 12) {
  try {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.(ms);
  } catch {}
}

export function buildGoogleMapsDirUrl({ origin = "", destination = "", mode = "DRIVE" }) {
  const travelmode = mode === "WALK" ? "walking" : mode === "TRANSIT" ? "transit" : "driving";
  const params = new URLSearchParams({ api: "1", destination: String(destination || ""), travelmode });
  if (origin && String(origin).trim()) params.set("origin", String(origin).trim());
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

// Mantido exportado caso queira religar consulta de linhas ao vivo no futuro
export async function queryTransitRoute({ origin, destination, mode = "TRANSIT", getToken, isToday = false }) {
  const originKey = typeof origin === "string" ? origin : `${origin.lat},${origin.lng}`;
  const cacheKey = `${originKey}|${destination}|${mode}`;
  const ttl = isToday ? 120_000 : 900_000;
  const cached = routeCache.get(cacheKey);
  if (cached && (Date.now() - cached.ts) < ttl) return cached.data;
  const token = typeof getToken === "function" ? await getToken().catch(() => null) : null;
  if (!token) return { ok: false, code: "no_auth", message: "Faça login para consultar." };
  try {
    const r = await fetch(TRANSIT_WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
      body: JSON.stringify({
        origin: typeof origin === "string" ? { address: origin } : origin,
        destination: typeof destination === "string" ? { address: destination } : destination,
        mode,
        languageCode: "pt-BR",
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.found) return { ok: false, code: j.error || ("http_" + r.status), message: j.message || "Sem rota." };
    const result = { ok: true, ...j };
    routeCache.set(cacheKey, { ts: Date.now(), data: result });
    return result;
  } catch {
    return { ok: false, code: "network", message: "Sem conexão." };
  }
}

function buildDayStops({ day, agenda, placeQ, parkList }) {
  const stops = [];
  const seen = new Set();
  const push = (label, query, time = "", done = false, itemId = "") => {
    const q = String(query || "").trim();
    if (!q || seen.has(q.toLowerCase())) return;
    seen.add(q.toLowerCase());
    stops.push({
      id: itemId || "",
      label: String(label || q).slice(0, 80),
      query: q,
      time: time || "",
      done: !!done,
    });
  };
  for (const item of (agenda || [])) {
    if (!item?.txt) continue;
    push(item.txt, placeQ(item, day.city), item.t || "", !!item.done, item.id || "");
  }
  for (const pk of (parkList?.(day) || [])) {
    push(pk, placeQ({ txt: pk, place: pk }, day.city), "", false, "");
  }
  return stops;
}

export function selectDayTransitStop(stateScope, dayId, matchText) {
  const skey = `${stateScope}:${dayId}`;
  const st = cardUiState.get(skey);
  if (!st || !Array.isArray(st._stops)) return false;
  const normTxt = String(matchText || "").trim().toLowerCase();
  const idx = st._stops.findIndex(s => s.label.trim().toLowerCase() === normTxt);
  if (idx >= 0) {
    st.destIdx = idx;
    st._redraw?.();
    return true;
  }
  return false;
}

export function mountDayTransitCard({
  host,
  day,
  isToday,
  nowHM,
  agenda,
  placeQ,
  parkList,
  stateScope = "focus",
  defaultOpen = false,
  onSelectStop = null,
}) {
  if (!host || !day) return;
  const stops = buildDayStops({ day, agenda, placeQ, parkList });
  if (!stops.length) return;

  let defaultIdx = 0;
  if (isToday) {
    const nextIdx = stops.findIndex(s => !s.done && (!s.time || s.time >= nowHM));
    if (nextIdx >= 0) defaultIdx = nextIdx;
  } else {
    const firstPending = stops.findIndex(s => !s.done);
    if (firstPending >= 0) defaultIdx = firstPending;
  }

  const skey = `${stateScope}:${day.id}`;
  let st = cardUiState.get(skey);
  if (!st) {
    let savedMode = "";
    try { savedMode = sessionStorage.getItem("v25-tmode-" + (day.city || "").toLowerCase()) || ""; } catch {}
    const cityNorm = String(day.city || "").toLowerCase();
    const defaultCityMode = /nova york|new york|paris|londres|london|t[oó]quio|tokyo|lisboa|roma/.test(cityNorm) ? "TRANSIT" : "DRIVE";
    st = {
      open: !!defaultOpen,
      mode: ["TRANSIT", "WALK", "DRIVE"].includes(savedMode) ? savedMode : defaultCityMode,
      destIdx: defaultIdx,
    };
    cardUiState.set(skey, st);
  }
  if (st.destIdx >= stops.length) st.destIdx = 0;
  st._stops = stops;

  let box = host.querySelector(".v20-transit");
  if (!box) {
    box = document.createElement("section");
    box.className = "v20-transit v25-next-box";
    box.setAttribute("aria-label", "Próxima atração e como chegar");
    const btns = host.querySelector(".fc-btns");
    if (btns) btns.before(box);
    else host.append(box);
  }

  function draw() {
    const target = stops[st.destIdx] || stops[0];
    // Sem origin fixo: o Google Maps traça a rota direto do local atual (GPS) para a próxima atração
    const mapsRouteUrl = buildGoogleMapsDirUrl({
      origin: "",
      destination: target.query,
      mode: st.mode,
    });
    const modeIcon = st.mode === "WALK" ? "🚶" : st.mode === "TRANSIT" ? "🚇" : "🚗";
    const modeLabel = st.mode === "WALK" ? "A pé" : st.mode === "TRANSIT" ? "Transporte" : "Carro";
    const hasMany = stops.length > 1;

    box.classList.toggle("open", !!st.open);
    box.innerHTML = `
      <div class="v25-nx-top">
        <span class="v25-nx-kicker">📍 Próxima atração${target.time ? " · " + esc(target.time) : ""}</span>
        ${hasMany ? `
          <div class="v25-nx-step">
            <button type="button" data-tr-step="-1" ${st.destIdx <= 0 ? "disabled" : ""} aria-label="Atração anterior">‹</button>
            <span>${st.destIdx + 1}/${stops.length}</span>
            <button type="button" data-tr-step="1" ${st.destIdx >= stops.length - 1 ? "disabled" : ""} aria-label="Próxima atração">›</button>
          </div>` : ""}
      </div>

      <div class="v20-tr-head">
        <button type="button" class="v20-tr-toggle" data-tr-toggle aria-expanded="${!!st.open}">
          <span class="v20-tr-ic" title="${esc(modeLabel)}">${modeIcon}</span>
          <span class="v20-tr-title">
            <b>${esc(clip(target.label, 38))}</b>
            <small>Como chegar · ${esc(modeLabel)} ${st.open ? "▴" : "▾"}</small>
          </span>
        </button>
        <div class="v20-tr-quick">
          <a class="v20-tr-maps v25-rota-btn" href="${esc(mapsRouteUrl)}" target="_blank" rel="noopener" title="Abrir rota do seu local atual até esta atração no Google Maps">🗺 Rota ↗</a>
        </div>
      </div>

      ${st.open ? `
        <div class="v20-tr-body">
          ${hasMany ? `
            <div class="v20-tr-pick">
              <label for="v25DestSel-${esc(stateScope)}">Atração</label>
              <select id="v25DestSel-${esc(stateScope)}" data-tr-dest>
                ${stops.map((s, idx) => `<option value="${idx}" ${idx === st.destIdx ? "selected" : ""}>${s.time ? esc(s.time) + " · " : ""}${esc(clip(s.label, 38))}</option>`).join("")}
              </select>
            </div>` : ""}

          <div class="v20-tr-modes" role="tablist" aria-label="Meio de transporte">
            <button type="button" class="${st.mode === "DRIVE" ? "on" : ""}" data-tr-mode="DRIVE">🚗 Carro</button>
            <button type="button" class="${st.mode === "TRANSIT" ? "on" : ""}" data-tr-mode="TRANSIT">🚇 Transporte</button>
            <button type="button" class="${st.mode === "WALK" ? "on" : ""}" data-tr-mode="WALK">🚶 A pé</button>
          </div>
        </div>` : ""}
    `;

    onSelectStop?.(target);

    box.querySelector("[data-tr-toggle]")?.addEventListener("click", () => {
      haptic();
      st.open = !st.open;
      draw();
    });
    box.querySelectorAll("[data-tr-step]").forEach(btn => {
      btn.addEventListener("click", () => {
        haptic();
        const delta = Number(btn.dataset.trStep) || 0;
        const next = Math.max(0, Math.min(stops.length - 1, st.destIdx + delta));
        if (next !== st.destIdx) {
          st.destIdx = next;
          draw();
        }
      });
    });
    box.querySelector("[data-tr-dest]")?.addEventListener("change", e => {
      haptic();
      st.destIdx = Number(e.target.value) || 0;
      draw();
    });
    box.querySelectorAll("[data-tr-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        haptic();
        st.mode = btn.dataset.trMode;
        try { sessionStorage.setItem("v25-tmode-" + (day.city || "").toLowerCase(), st.mode); } catch {}
        draw();
      });
    });
  }

  st._redraw = draw;
  draw();
}
