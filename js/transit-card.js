/* =========================================================
   VOYA TRANSIT CARD v20.0.0 — Deslocamento & Transporte Público
   - Sob demanda no Cartão do Dia (0 chamadas até o usuário tocar)
   - Consulta POST /transit no Cloudflare Worker (Google Routes API Essentials)
   - Botão "Maps ↗" sempre gratuito (abre a rota pronta no app do Google Maps)
   - Funciona em qualquer cidade do mundo, no Claro Editorial e Escuro Midnight
   ========================================================= */

const TRANSIT_WORKER_URL = "https://voya-travel-rag-dev.cuiatec.workers.dev/transit";
const routeCache = new Map(); // key -> { ts, data }
const cardUiState = new Map(); // dayId -> { open, mode, destIdx, useGps, loading, error, data, lastKey }

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function haptic(ms = 12) {
  try {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.(ms);
  } catch {}
}

export function buildGoogleMapsDirUrl({ origin = "", destination = "", mode = "TRANSIT" }) {
  const travelmode = mode === "WALK" ? "walking" : mode === "DRIVE" ? "driving" : "transit";
  const params = new URLSearchParams({ api: "1", destination: String(destination || ""), travelmode });
  if (origin && String(origin).trim()) params.set("origin", String(origin).trim());
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function getCurrentGps(timeoutMs = 7000) {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      pos => resolve({ lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 60000, timeout: timeoutMs }
    );
  });
}

function formatCountdown(isoTime) {
  if (!isoTime) return "";
  const ms = Date.parse(isoTime) - Date.now();
  if (!Number.isFinite(ms)) return "";
  const mins = Math.round(ms / 60000);
  if (mins <= 0 && mins >= -2) return "saindo agora";
  if (mins > 0 && mins <= 90) return `passa em ${mins} min`;
  try {
    const hm = new Date(isoTime).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return `sai às ${hm}`;
  } catch {
    return "";
  }
}

function formatHeadway(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "";
  const m = Math.max(1, Math.round(sec / 60));
  return `a cada ${m} min`;
}

function vehicleEmoji(type) {
  const t = String(type || "").toUpperCase();
  if (t.includes("SUBWAY") || t.includes("METRO")) return "🚇";
  if (t.includes("TRAM") || t.includes("LIGHT_RAIL") || t.includes("MONORAIL")) return "🚊";
  if (t.includes("TRAIN") || t.includes("RAIL")) return "🚆";
  if (t.includes("FERRY")) return "⛴";
  if (t.includes("BUS") || t.includes("TROLLEY")) return "🚌";
  return "Transit" === t ? "🚇" : "🚌";
}

function isReadableColor(hex) {
  return typeof hex === "string" && /^#[0-9a-f]{3,6}$/i.test(hex.trim());
}

export async function queryTransitRoute({ origin, destination, mode = "TRANSIT", getToken, isToday = false }) {
  const originKey = typeof origin === "string" ? origin : `${origin.lat},${origin.lng}`;
  const cacheKey = `${originKey}|${destination}|${mode}`;
  const ttl = isToday ? 120_000 : 900_000;
  const cached = routeCache.get(cacheKey);
  if (cached && (Date.now() - cached.ts) < ttl) {
    return cached.data;
  }

  if (!navigator.onLine) {
    return { ok: false, code: "offline", message: "Sem conexão agora. Abra no Google Maps quando voltar o sinal." };
  }

  const token = typeof getToken === "function" ? await getToken().catch(() => null) : null;
  if (!token) {
    return { ok: false, code: "no_auth", message: "Faça login para consultar horários ao vivo ou abra direto no Maps." };
  }

  try {
    const r = await fetch(TRANSIT_WORKER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`,
      },
      body: JSON.stringify({
        origin: typeof origin === "string" ? { address: origin } : origin,
        destination: typeof destination === "string" ? { address: destination } : destination,
        mode,
        languageCode: "pt-BR",
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 501 || j.error === "not_configured") {
      return {
        ok: false,
        code: "not_configured",
        message: "Ative a chave GOOGLE_ROUTES_API_KEY no Worker para ver linhas e horários aqui dentro — enquanto isso, use o atalho grátis do Maps.",
      };
    }
    if (!r.ok) {
      return {
        ok: false,
        code: j.error || ("http_" + r.status),
        message: j.message || "Não foi possível consultar a rota agora. Abra direto no Google Maps.",
      };
    }
    if (!j.found) {
      return {
        ok: false,
        code: "no_route",
        message: mode === "TRANSIT"
          ? "Sem linha de transporte público encontrada para este trecho. Tente Carro ou A pé."
          : "Nenhuma rota encontrada para este endereço.",
      };
    }
    const result = { ok: true, ...j };
    routeCache.set(cacheKey, { ts: Date.now(), data: result });
    return result;
  } catch {
    return {
      ok: false,
      code: "network",
      message: "Falha ao conectar ao serviço de rotas. Você pode abrir direto no Google Maps sem custo.",
    };
  }
}

function buildDayStops({ day, agenda, placeQ, parkList }) {
  const stops = [];
  const seen = new Set();
  const push = (label, query, time = "", done = false) => {
    const q = String(query || "").trim();
    if (!q || seen.has(q.toLowerCase())) return;
    seen.add(q.toLowerCase());
    stops.push({ label: String(label || q).slice(0, 64), query: q, time: time || "", done: !!done });
  };
  for (const pk of (parkList?.(day) || [])) {
    push(pk, placeQ({ txt: pk, place: pk }, day.city), "", false);
  }
  for (const item of (agenda || [])) {
    if (!item?.txt) continue;
    push(item.txt, placeQ(item, day.city), item.t || "", !!item.done);
  }
  return stops;
}

export function mountDayTransitCard({ host, day, isToday, nowHM, agenda, placeQ, parkList, getToken, showToast }) {
  if (!host || !day) return;
  const stops = buildDayStops({ day, agenda, placeQ, parkList });
  if (!stops.length) return;

  // Pick smart default destination: next pending stop today, or first stop on preview
  let defaultIdx = 0;
  if (isToday) {
    const nextIdx = stops.findIndex(s => !s.done && (!s.time || s.time >= nowHM));
    if (nextIdx >= 0) defaultIdx = nextIdx;
  } else if (stops.length > 1) {
    defaultIdx = 1;
  }

  let st = cardUiState.get(day.id);
  if (!st) {
    // Remember last mode for this city during session
    let savedMode = "TRANSIT";
    try { savedMode = sessionStorage.getItem("v20-tmode-" + (day.city || "").toLowerCase()) || "TRANSIT"; } catch {}
    st = {
      open: false,
      mode: ["TRANSIT", "WALK", "DRIVE"].includes(savedMode) ? savedMode : "TRANSIT",
      destIdx: defaultIdx,
      useGps: !!isToday,
      loading: false,
      result: null,
    };
    cardUiState.set(day.id, st);
  }
  if (st.destIdx >= stops.length) st.destIdx = 0;

  let box = host.querySelector(".v20-transit");
  if (!box) {
    box = document.createElement("section");
    box.className = "v20-transit";
    box.setAttribute("aria-label", "Transporte público e deslocamento");
    const btns = host.querySelector(".fc-btns");
    if (btns) btns.before(box);
    else host.append(box);
  }

  function getOriginContext() {
    const idx = st.destIdx;
    if (st.useGps) return { mode: "gps", label: "Sua localização atual (GPS)", address: "" };
    if (idx > 0 && stops[idx - 1]) {
      return { mode: "prev", label: `Saindo de: ${stops[idx - 1].label}`, address: stops[idx - 1].query };
    }
    const cityFallback = day.city ? `Centro, ${day.city}` : "";
    return { mode: "city", label: day.city ? `Saindo de: ${day.city}` : "Origem automática", address: cityFallback };
  }

  async function runQuery() {
    const target = stops[st.destIdx] || stops[0];
    if (!target) return;
    st.loading = true;
    st.result = null;
    draw();

    let originPayload = null;
    if (st.useGps) {
      const gps = await getCurrentGps();
      if (gps) {
        originPayload = gps;
      } else {
        // Fallback gracefully if GPS denied/unavailable
        const ctxO = getOriginContext();
        if (ctxO.address) {
          originPayload = ctxO.address;
        } else if (day.city) {
          originPayload = day.city;
        } else {
          st.loading = false;
          st.result = {
            ok: false,
            code: "no_gps",
            message: "Não foi possível ler seu GPS agora. Toque em 'Abrir no Google Maps' para traçar a rota.",
          };
          draw();
          return;
        }
      }
    } else {
      const ctxO = getOriginContext();
      originPayload = ctxO.address || day.city || target.query;
    }

    const res = await queryTransitRoute({
      origin: originPayload,
      destination: target.query,
      mode: st.mode,
      getToken,
      isToday,
    });
    st.loading = false;
    st.result = res;
    draw();
  }

  function renderStepsHtml(res) {
    if (!res?.steps?.length) return "";
    return `<ol class="v20-tr-steps">${res.steps.map(step => {
      if (step.mode === "TRANSIT" && step.transit) {
        const t = step.transit;
        const bg = isReadableColor(t.color) ? t.color : "#4f46e5";
        const fg = isReadableColor(t.textColor) ? t.textColor : "#ffffff";
        const cd = formatCountdown(t.departureTime);
        const hw = formatHeadway(t.headwaySec);
        const lineTxt = t.lineShortName || t.lineName || "Linha";
        return `<li class="v20-tr-step transit">
          <div class="v20-tr-line-row">
            <span class="v20-tr-badge" style="background:${esc(bg)};color:${esc(fg)}">${vehicleEmoji(t.vehicleType)} ${esc(lineTxt)}</span>
            ${cd ? `<strong class="v20-tr-cd">${esc(cd)}</strong>` : ""}
            ${hw ? `<small class="v20-tr-hw">${esc(hw)}</small>` : ""}
          </div>
          <div class="v20-tr-detail">
            ${t.headsign ? `<span>Sentido <b>${esc(t.headsign)}</b></span>` : ""}
            ${t.departureStop && t.arrivalStop ? `<span>${esc(t.departureStop)} → ${esc(t.arrivalStop)}${t.stopCount ? ` (${t.stopCount} paradas)` : ""}</span>` : ""}
          </div>
        </li>`;
      }
      const icMode = step.mode === "WALK" ? "🚶" : step.mode === "DRIVE" ? "🚗" : "➜";
      const txt = step.instruction || (step.mode === "WALK" ? `Caminhe ${step.durationText || ""}` : `Siga ${step.durationText || ""}`);
      return `<li class="v20-tr-step">
        <span class="v20-tr-walk">${icMode} ${esc(txt)}${step.durationText && !txt.includes(step.durationText) ? ` · <b>${esc(step.durationText)}</b>` : ""}</span>
      </li>`;
    }).join("")}</ol>`;
  }

  function draw() {
    const target = stops[st.destIdx] || stops[0];
    const originCtx = getOriginContext();
    const mapsUrl = buildGoogleMapsDirUrl({
      origin: st.useGps ? "" : originCtx.address,
      destination: target.query,
      mode: st.mode,
    });
    const modeIcon = st.mode === "WALK" ? "🚶" : st.mode === "DRIVE" ? "🚗" : "🚇";

    box.classList.toggle("open", !!st.open);
    box.innerHTML = `
      <div class="v20-tr-head">
        <button type="button" class="v20-tr-toggle" data-tr-toggle>
          <span class="v20-tr-ic">${modeIcon}</span>
          <span class="v20-tr-title">
            <b>Como chegar${target.time ? " · " + esc(target.time) : ""}</b>
            <small>${esc(target.label)}</small>
          </span>
        </button>
        <div class="v20-tr-quick">
          <button type="button" class="v20-tr-qbtn" data-tr-query>${st.open ? (st.loading ? "…" : "↻") : "Consultar"}</button>
          <a class="v20-tr-maps" href="${esc(mapsUrl)}" target="_blank" rel="noopener" title="Abrir rota grátis no Google Maps">Maps ↗</a>
        </div>
      </div>

      ${st.open ? `
        <div class="v20-tr-body">
          ${stops.length > 1 ? `
            <div class="v20-tr-pick">
              <label>Destino</label>
              <select data-tr-dest>
                ${stops.map((s, idx) => `<option value="${idx}" ${idx === st.destIdx ? "selected" : ""}>${s.time ? esc(s.time) + " · " : ""}${esc(s.label)}</option>`).join("")}
              </select>
            </div>` : ""}

          <div class="v20-tr-modes" role="tablist" aria-label="Meio de transporte">
            <button type="button" class="${st.mode === "TRANSIT" ? "on" : ""}" data-tr-mode="TRANSIT">🚇 Transporte</button>
            <button type="button" class="${st.mode === "WALK" ? "on" : ""}" data-tr-mode="WALK">🚶 A pé</button>
            <button type="button" class="${st.mode === "DRIVE" ? "on" : ""}" data-tr-mode="DRIVE">🚗 Carro</button>
          </div>

          <div class="v20-tr-orig">
            <span>${st.useGps ? "📍 Origem: sua localização atual" : "🚩 " + esc(originCtx.label)}</span>
            <button type="button" data-tr-orig-toggle>${st.useGps ? "Usar roteiro" : "Usar meu GPS"}</button>
          </div>

          ${st.loading ? `
            <div class="v20-tr-skel" aria-busy="true">
              <i class="skel"></i>
              <i class="skel" style="width:74%"></i>
            </div>` : st.result?.ok ? `
            <div class="v20-tr-res">
              <div class="v20-tr-summary">
                <b>${esc(st.result.durationText || "Rota pronta")}</b>
                <span>${esc(st.result.distanceText || "")}</span>
              </div>
              ${renderStepsHtml(st.result)}
              <div class="v20-tr-foot">
                <small>Dados: Google Maps</small>
                <a class="v20-tr-open" href="${esc(mapsUrl)}" target="_blank" rel="noopener">Abrir rota no Google Maps ↗</a>
              </div>
            </div>` : st.result ? `
            <div class="v20-tr-msg">
              <p>${esc(st.result.message)}</p>
              <div class="v20-tr-msg-acts">
                ${st.result.code === "no_route" && st.mode === "TRANSIT"
                  ? `<button type="button" data-tr-mode="DRIVE">🚗 Ver de carro</button>` : ""}
                <a class="v20-tr-open" href="${esc(mapsUrl)}" target="_blank" rel="noopener">Abrir no Google Maps (grátis) ↗</a>
              </div>
            </div>` : `
            <div class="v20-tr-msg">
              <button type="button" class="v20-tr-go" data-tr-query>🔎 Consultar linha e horário agora</button>
            </div>`}
        </div>` : ""}
    `;

    box.querySelector("[data-tr-toggle]")?.addEventListener("click", () => {
      haptic();
      st.open = !st.open;
      if (st.open && !st.result && !st.loading) runQuery();
      else draw();
    });
    box.querySelectorAll("[data-tr-query]").forEach(btn => {
      btn.addEventListener("click", () => {
        haptic();
        st.open = true;
        runQuery();
      });
    });
    box.querySelector("[data-tr-dest]")?.addEventListener("change", e => {
      haptic();
      st.destIdx = Number(e.target.value) || 0;
      st.result = null;
      runQuery();
    });
    box.querySelectorAll("[data-tr-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        haptic();
        st.mode = btn.dataset.trMode;
        try { sessionStorage.setItem("v20-tmode-" + (day.city || "").toLowerCase(), st.mode); } catch {}
        st.result = null;
        runQuery();
      });
    });
    box.querySelector("[data-tr-orig-toggle]")?.addEventListener("click", () => {
      haptic();
      st.useGps = !st.useGps;
      st.result = null;
      runQuery();
    });
  }

  draw();
}
