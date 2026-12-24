/* =========================================================
   VOYA TRENDS FEED v22.0.0 — Aba "Em Alta / Novidades" (Premium)
   - Lê /trends do Cloudflare Worker (quando Cron YouTube+RSS estiver ativo)
     com fallback instantâneo para ./data/trends-feed.json
   - Prioriza itens das cidades e parques da viagem atual
   - Botão "+ No roteiro" salva direto em um dia real da viagem
   ========================================================= */

const TRENDS_WORKER_URL = "https://voya-travel-rag-dev.cuiatec.workers.dev/trends";
const LOCAL_TRENDS_URL = "./data/trends-feed.json";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

let cachedFeed = null;

export async function loadTrendsFeed(destination = "") {
  if (cachedFeed && (Date.now() - cachedFeed.ts) < 600_000) return cachedFeed.data;
  // Tenta feed ao vivo no Worker (se Cron estiver ativo); senão usa curadoria local
  if (navigator.onLine) {
    try {
      const url = destination ? `${TRENDS_WORKER_URL}?destination=${encodeURIComponent(destination)}` : TRENDS_WORKER_URL;
      const r = await fetch(url, { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j.items) && j.items.length) {
          cachedFeed = { ts: Date.now(), data: j };
          return j;
        }
      }
    } catch {}
  }
  try {
    const r = await fetch(LOCAL_TRENDS_URL);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    cachedFeed = { ts: Date.now(), data: j };
    return j;
  } catch {
    return { updatedAt: "", items: [] };
  }
}

const CATS = [
  ["all", "🔥 Tudo"],
  ["novidades", "🆕 Novidades"],
  ["mais_vistos", "▶ Vídeos"],
  ["reels", "🎬 Reels em alta"],
  ["reformas", "⚠️ Reformas"],
];

function badgeEmoji(src) {
  if (src === "youtube") return "▶";
  if (src === "reels") return "🎬";
  if (src === "alerta") return "⚠️";
  return "✨";
}

export async function renderTrendsPanel({
  container,
  tripCities = [],
  tripParks = [],
  days = [],
  focusDayId = "",
  shortDate,
  onAddToDay,
}) {
  if (!container) return;
  let activeCat = container.dataset.trCat || "all";
  let pickerItemId = null;

  container.innerHTML = `<div class="v22-tr-loading"><div class="skel" style="height:82px;border-radius:16px"></div><div class="skel" style="height:82px;border-radius:16px;margin-top:8px"></div></div>`;

  const normCities = new Set(tripCities.map(norm));
  const normParks = new Set(tripParks.map(norm));
  const primaryDest = [...normCities].some(c => /orlando|kissimmee/.test(c)) ? "orlando"
    : [...normCities].some(c => /nova york|new york/.test(c)) ? "nova-york"
    : [...normCities].some(c => /paris/.test(c)) ? "paris" : "";

  const feed = await loadTrendsFeed(primaryDest);
  const allItems = Array.isArray(feed.items) ? feed.items : [];

  // Ordena priorizando itens que batem com parques/cidades da viagem atual
  const scored = allItems.map(it => {
    const matchPark = it.park && [...normParks].some(p => p.includes(norm(it.park)) || norm(it.park).includes(p));
    const matchCity = it.city && [...normCities].some(c => c.includes(norm(it.city)) || norm(it.city).includes(c));
    return { ...it, _match: matchPark ? 2 : matchCity ? 1 : 0 };
  }).sort((a, b) => b._match - a._match);

  const hasLocalMatches = scored.some(x => x._match > 0);
  const relevant = hasLocalMatches ? scored.filter(x => x._match > 0) : scored;

  function draw() {
    container.dataset.trCat = activeCat;
    const vis = activeCat === "all" ? relevant : relevant.filter(x => x.category === activeCat);
    const defaultDay = days.find(d => d.id === focusDayId) || days[0];

    container.innerHTML = `
      <div class="v22-tr-wrap">
        <div class="v22-tr-banner">
          <div>
            <b>✨ Radar Em Alta · Curadoria Premium</b>
            <small>${feed.live ? "Atualizado ao vivo (YouTube + Portais)" : `Base curada${feed.updatedAt ? " · " + esc(feed.updatedAt) : ""} · pronta para Cron automático`}</small>
          </div>
          <span class="v22-pro-pill">PRO</span>
        </div>

        <div class="v22-tr-chips" role="tablist" aria-label="Filtrar novidades">
          ${CATS.map(([k, lbl]) => `<button type="button" class="chip ${activeCat === k ? "on" : ""}" data-trcat="${k}">${lbl}</button>`).join("")}
        </div>

        ${vis.length ? `<div class="v22-tr-list">
          ${vis.map(it => {
            const picking = pickerItemId === it.id;
            const smartDay = days.find(d => it.park && (d.parks || []).some(p => norm(p).includes(norm(it.park))))
              || days.find(d => it.city && norm(d.city) === norm(it.city))
              || defaultDay;
            return `<article class="v22-tr-card ${it.category === "reformas" ? "warn" : ""}">
              <div class="v22-tr-meta">
                <span class="v22-tr-src ${esc(it.sourceType || "")}">${badgeEmoji(it.sourceType)} ${esc(it.sourceLabel || "Destaque")}</span>
                ${it.park ? `<span class="v22-tr-tag">${esc(it.park)}</span>` : (it.city ? `<span class="v22-tr-tag">${esc(it.city)}</span>` : "")}
                ${it.metric ? `<small class="v22-tr-met">${esc(it.metric)}</small>` : ""}
              </div>
              <h4>${esc(it.title)}</h4>
              <p>${esc(it.summary)}</p>
              ${picking && days.length ? `
                <div class="v22-tr-pickday">
                  <select data-trday="${esc(it.id)}">
                    ${days.map(d => `<option value="${esc(d.id)}" ${d.id === smartDay?.id ? "selected" : ""}>${esc(shortDate(d.id))} · ${esc(d.city)}</option>`).join("")}
                  </select>
                  <button type="button" class="pri" data-trconfirm="${esc(it.id)}">Salvar no dia</button>
                  <button type="button" data-trcancel>Cancelar</button>
                </div>
              ` : `
                <div class="v22-tr-acts">
                  ${days.length ? `<button type="button" class="pri" data-tradd="${esc(it.id)}">+ No roteiro</button>` : ""}
                  ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">Ver fonte ↗</a>` : ""}
                </div>
              `}
            </article>`;
          }).join("")}
        </div>` : `<div class="tip-empty">Nenhum item nesta categoria para o destino atual.</div>`}
      </div>
    `;

    container.querySelectorAll("[data-trcat]").forEach(btn => {
      btn.onclick = () => { activeCat = btn.dataset.trcat; pickerItemId = null; draw(); };
    });
    container.querySelectorAll("[data-tradd]").forEach(btn => {
      btn.onclick = () => { pickerItemId = btn.dataset.tradd; draw(); };
    });
    container.querySelectorAll("[data-trcancel]").forEach(btn => {
      btn.onclick = () => { pickerItemId = null; draw(); };
    });
    container.querySelectorAll("[data-trconfirm]").forEach(btn => {
      btn.onclick = async () => {
        const id = btn.dataset.trconfirm;
        const item = vis.find(x => x.id === id);
        const sel = container.querySelector(`[data-trday="${id}"]`);
        const dayId = sel?.value;
        if (!item || !dayId) return;
        btn.disabled = true;
        btn.textContent = "Salvando…";
        await onAddToDay?.(dayId, item);
        pickerItemId = null;
        draw();
      };
    });
  }

  draw();
}
