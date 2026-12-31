/* =========================================================
   VOYA FLIGHT MONITOR v31.5.0 — Híbrido Econômico (Unslopped)
   - Leitura 100% de cache do servidor (0 unidades por consulta)
   - Ativação consciente ("Monitorar voo"): 6 marcos automáticos <= 48h
   - Google Search como consulta em tempo real sob demanda
   - Zero texto longo perto dos botões · Contraste WCAG AA · Alvos >= 44px
   ========================================================= */

const WORKER_BASE = "https://voya-travel-rag-dev.cuiatec.workers.dev";
const FLIGHT_STATUS_URL = WORKER_BASE + "/flight/status";
const FLIGHT_WATCH_URL = WORKER_BASE + "/flight/watch";
const CLIENT_CACHE_TTL_MS = 120_000;

const flightClientCache = new Map();
let activeSheetEl = null;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

const SVG_CLOSE = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const SVG_PLANE = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 19.5h19"/><path d="M4.2 14.2l14.6-4.6a1.6 1.6 0 0 0-.9-3l-4.6 1.4-4-4-1.7.6 1.9 4.5-3.4 1.1-1.9-1.5-1.3.5 2.1 5z"/></svg>';
const SVG_EXT   = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 14 20 4M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>';
const SVG_BELL  = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M10.3 20a2 2 0 0 0 3.4 0"/></svg>';

export function normalizeFlightCode(raw) {
  const s = String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = /^([A-Z]{2}|[A-Z]\d|\d[A-Z])(\d{1,4})$/.exec(s);
  return m ? (m[1] + m[2]) : "";
}

export function getCachedFlightStatus(code, date) {
  const c = normalizeFlightCode(code);
  if (!c || !date) return null;
  return flightClientCache.get(`${c}|${date}`)?.data || null;
}

function fmtClockSp(ms) {
  if (!Number.isFinite(ms)) return "";
  try {
    const d = new Date(ms);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    const hhmm = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(d);
    if (sameDay) return hhmm;
    const ddmm = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(d);
    return `${ddmm} ${hhmm}`;
  } catch {
    return "";
  }
}

async function callFlightEndpoint(url, payload, getToken, fallbackUrl) {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { ok: false, error: "offline", fallbackUrl };
  }
  const token = typeof getToken === "function" ? await getToken().catch(() => null) : null;
  if (!token) return { ok: false, error: "no_auth", fallbackUrl };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const j = await res.json().catch(() => ({}));
    return { ...j, httpStatus: res.status, fallbackUrl: j.fallbackUrl || fallbackUrl };
  } catch {
    return { ok: false, error: "network", fallbackUrl };
  }
}

export async function fetchFlightStatus({ code, date, schedTime = "", getToken, force = false }) {
  const c = normalizeFlightCode(code);
  if (!c) return { ok: false, error: "invalid_code" };
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? String(date) : "";
  const key = `${c}|${d}`;
  const hit = !force ? flightClientCache.get(key) : null;
  if (hit && (Date.now() - hit.ts) < CLIENT_CACHE_TTL_MS) return hit.data;

  const fallbackUrl = `https://www.google.com/search?q=${encodeURIComponent("voo " + c)}`;
  const data = await callFlightEndpoint(FLIGHT_STATUS_URL, { code: c, date: d, schedTime }, getToken, fallbackUrl);
  if (data.ok) {
    flightClientCache.set(key, { ts: Date.now(), data });
    return data;
  }
  return hit?.data ? { ...hit.data, offlineStale: true } : { ...data, code: c, date: d };
}

export async function toggleFlightWatch({ code, date, schedTime = "", active, getToken }) {
  const c = normalizeFlightCode(code);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? String(date) : "";
  const fallbackUrl = `https://www.google.com/search?q=${encodeURIComponent("voo " + c)}`;
  const data = await callFlightEndpoint(FLIGHT_WATCH_URL, { code: c, date: d, schedTime, active: !!active }, getToken, fallbackUrl);
  if (data.ok) {
    flightClientCache.set(`${c}|${d}`, { ts: Date.now(), data });
  }
  return data;
}

export function closeFlightLiveModal() {
  if (activeSheetEl) {
    activeSheetEl.remove();
    activeSheetEl = null;
  }
}

export async function openFlightLiveModal({
  code,
  date,
  schedTime = "",
  title = "",
  getToken,
  shortDate,
  onUpdated,
}) {
  const cleanCode = normalizeFlightCode(code);
  const fallbackUrl = `https://www.google.com/search?q=${encodeURIComponent("voo " + (cleanCode || code || ""))}`;
  if (!cleanCode) {
    window.open(fallbackUrl, "_blank", "noopener");
    return;
  }

  closeFlightLiveModal();
  const bd = document.createElement("div");
  bd.className = "v314-fl-bd open";
  bd.setAttribute("role", "dialog");
  bd.setAttribute("aria-modal", "true");
  bd.setAttribute("aria-label", `Voo ${cleanCode}`);
  bd.innerHTML = `<section class="v314-fl-card" id="v314FlCard"></section>`;
  document.body.appendChild(bd);
  activeSheetEl = bd;

  const card = bd.querySelector("#v314FlCard");
  const dateLabel = (typeof shortDate === "function" && date) ? shortDate(date) : (date || "");
  let busyWatch = false;

  const close = () => closeFlightLiveModal();
  bd.addEventListener("click", e => { if (e.target === bd) close(); });
  const onEsc = e => {
    if (e.key === "Escape" && activeSheetEl === bd) {
      document.removeEventListener("keydown", onEsc);
      close();
    }
  };
  document.addEventListener("keydown", onEsc);

  function renderLoading(label = "Carregando…") {
    card.innerHTML = `
      <header class="v314-fl-head">
        <div>
          <span class="v314-fl-kicker">VOO</span>
          <h3>${esc(cleanCode)}${dateLabel ? ` · ${esc(dateLabel)}` : ""}</h3>
        </div>
        <button type="button" class="v314-fl-x" data-fl-close aria-label="Fechar">${SVG_CLOSE}</button>
      </header>
      <div class="v314-fl-load"><span class="spin"></span>${esc(label)}</div>
    `;
    card.querySelector("[data-fl-close]").onclick = close;
  }

  function renderData(data) {
    if (!bd.isConnected) return;
    const gUrl = data?.fallbackUrl || fallbackUrl;

    if (!data?.ok) {
      card.innerHTML = `
        <header class="v314-fl-head">
          <div>
            <span class="v314-fl-kicker">VOO</span>
            <h3>${esc(cleanCode)}${dateLabel ? ` · ${esc(dateLabel)}` : ""}</h3>
          </div>
          <button type="button" class="v314-fl-x" data-fl-close aria-label="Fechar">${SVG_CLOSE}</button>
        </header>
        <p class="v315-brief">${data?.error === "offline" ? "Sem conexão agora." : "Status indisponível no momento."}</p>
        <div class="v314-fl-acts">
          <a class="v314-fl-pri" href="${esc(gUrl)}" target="_blank" rel="noopener">Ver no Google ${SVG_EXT}</a>
        </div>
      `;
      card.querySelector("[data-fl-close]").onclick = close;
      return;
    }

    const hasLegs = data.found && Array.isArray(data.legs) && data.legs.length > 0;
    const monitored = Boolean(data.monitored);
    const st = data.monitoringStatus || "off";
    const lastTxt = data.fetchedAt ? fmtClockSp(data.fetchedAt) : "";
    const nextTxt = data.nextCheckAt ? fmtClockSp(data.nextCheckAt) : "";

    let metaLine = "";
    if (st === "done") metaLine = lastTxt ? `Encerrado · checado ${lastTxt}` : "Voo encerrado";
    else if (st === "scheduled") metaLine = nextTxt ? `Automático · inicia ${nextTxt}` : "Automático · inicia 48h antes";
    else if (st === "active") metaLine = [lastTxt ? `Checado ${lastTxt}` : "", nextTxt ? `próx. ${nextTxt}` : ""].filter(Boolean).join(" · ") || "Monitoramento ativo";
    else metaLine = data.beforeWindow ? "Checagens automáticas 48h antes" : "Ative para acompanhar portão e atrasos";

    const legsHtml = hasLegs ? data.legs.map(leg => {
      const depTime = leg.departure?.revisedLocal || leg.departure?.scheduledLocal || "—";
      const depOld = (leg.departure?.revisedLocal && leg.departure?.scheduledLocal && leg.departure.revisedLocal !== leg.departure.scheduledLocal)
        ? leg.departure.scheduledLocal : "";
      const arrTime = leg.arrival?.revisedLocal || leg.arrival?.scheduledLocal || "—";
      const arrOld = (leg.arrival?.revisedLocal && leg.arrival?.scheduledLocal && leg.arrival.revisedLocal !== leg.arrival.scheduledLocal)
        ? leg.arrival.scheduledLocal : "";
      return `
        <div class="v314-bp">
          <div class="v314-bp-top">
            <div>
              <b>${esc(leg.airline || leg.number)}</b>
              ${leg.aircraft ? `<small>${esc(leg.aircraft)}</small>` : ""}
            </div>
            <span class="v314-st ${esc(leg.statusTone || "ok")}">${esc(leg.statusLabel || "Previsto")}</span>
          </div>

          <div class="v314-bp-route">
            <div class="v314-bp-end">
              <strong>${esc(leg.departure?.iata || "---")}</strong>
              <span>${esc(leg.departure?.city || leg.departure?.airport || "Origem")}</span>
              <div class="v314-bp-time">${depOld ? `<s>${esc(depOld)}</s> ` : ""}<b>${esc(depTime)}</b></div>
            </div>
            <div class="v314-bp-mid" aria-hidden="true">${SVG_PLANE}</div>
            <div class="v314-bp-end right">
              <strong>${esc(leg.arrival?.iata || "---")}</strong>
              <span>${esc(leg.arrival?.city || leg.arrival?.airport || "Destino")}</span>
              <div class="v314-bp-time">${arrOld ? `<s>${esc(arrOld)}</s> ` : ""}<b>${esc(arrTime)}</b></div>
            </div>
          </div>

          <div class="v314-bp-grid">
            <div><span>Terminal</span><b>${esc(leg.departure?.terminal || "—")}</b></div>
            <div><span>Portão</span><b>${esc(leg.departure?.gate || "—")}</b></div>
            <div><span>Check-in</span><b>${esc(leg.departure?.checkInDesk || "—")}</b></div>
            <div><span>Esteira</span><b>${esc(leg.arrival?.baggageBelt || (leg.arrival?.terminal ? "T" + leg.arrival.terminal : "—"))}</b></div>
          </div>
        </div>
      `;
    }).join("") : "";

    const primaryIsWatch = !monitored && data.configured !== false && st !== "done";
    const actsHtml = primaryIsWatch
      ? `<button type="button" class="v314-fl-pri v315-watch-pro" id="v315WatchBtn" ${busyWatch ? "disabled" : ""}>${SVG_BELL}<span>Monitorar voo</span><span class="v285-pro-tag">PRO</span></button>
         <a class="v314-fl-sec" href="${esc(gUrl)}" target="_blank" rel="noopener">Google ${SVG_EXT}</a>`
      : `<a class="v314-fl-pri" href="${esc(gUrl)}" target="_blank" rel="noopener">Conferir no Google ${SVG_EXT}</a>
         ${monitored && st !== "done" ? `<button type="button" class="v314-fl-sec" id="v315WatchBtn" ${busyWatch ? "disabled" : ""}>Pausar</button>` : ""}`;

    card.innerHTML = `
      <header class="v314-fl-head">
        <div>
          <span class="v314-fl-kicker">${monitored ? "VOO · PRO" : "VOO"}</span>
          <h3>${esc(cleanCode)}${dateLabel ? ` · ${esc(dateLabel)}` : ""}</h3>
          ${title ? `<small class="v314-fl-sub">${esc(title)}</small>` : ""}
        </div>
        <button type="button" class="v314-fl-x" data-fl-close aria-label="Fechar">${SVG_CLOSE}</button>
      </header>
      ${legsHtml}
      <div class="v315-meta-row">
        <span class="v315-dot ${esc(st)}" aria-hidden="true"></span>
        <span>${esc(metaLine)}</span>
      </div>
      <div class="v314-fl-acts">${actsHtml}</div>
      ${hasLegs ? `<div class="v314-fl-foot"><span>Dados: <a href="https://aerodatabox.com" target="_blank" rel="noopener">AeroDataBox</a></span></div>` : ""}
    `;

    card.querySelector("[data-fl-close]").onclick = close;
    card.querySelector("#v315WatchBtn")?.addEventListener("click", async () => {
      if (busyWatch) return;
      busyWatch = true;
      renderLoading(monitored ? "Pausando…" : "Ativando monitoramento…");
      const next = await toggleFlightWatch({ code: cleanCode, date, schedTime, active: !monitored, getToken });
      busyWatch = false;
      renderData(next);
      if (next?.ok) onUpdated?.(next);
    });
  }

  renderLoading("Consultando cache…");
  const initial = await fetchFlightStatus({ code: cleanCode, date, schedTime, getToken, force: false });
  renderData(initial);
  if (initial?.ok && initial.found) onUpdated?.(initial);
}
