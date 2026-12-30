/* =========================================================
   VOYA TRENDS FEED v28.7.0 — Em Alta Multi-Cidade (Abas por Cidade)
   - Busca todas as cidades da viagem em paralelo no Cloudflare Worker (/trends?destination=...)
   - Separa automaticamente por cidade da viagem (ex.: Todas | Miami | Orlando | Nova York)
   - Evita mistura quando uma cidade ainda não tem feed próprio (fallback trends:all filtrado por cidade)
   - Ícones vetoriais SVG unificados + botão Atualizar cache + "+ No roteiro" inteligente
   ========================================================= */

const TRENDS_WORKER_URL = "https://voya-travel-rag-dev.cuiatec.workers.dev/trends";
const LOCAL_TRENDS_URL = "./data/trends-feed.json";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

const CITY_SLUG_ALIASES = {
  orlando: "orlando",
  kissimmee: "orlando",
  "lake buena vista": "orlando",
  "bay lake": "orlando",
  "nova york": "nova-york",
  "nova iorque": "nova-york",
  "new york": "nova-york",
  "new york city": "nova-york",
  nyc: "nova-york",
  manhattan: "nova-york",
  brooklyn: "nova-york",
  miami: "miami",
  "miami beach": "miami",
  paris: "paris",
  londres: "londres",
  london: "londres",
  roma: "roma",
  rome: "roma",
  lisboa: "lisboa",
  lisbon: "lisboa",
  porto: "porto",
  madri: "madri",
  madrid: "madri",
  barcelona: "barcelona",
  amsterda: "amsterda",
  amsterdam: "amsterda",
  toquio: "toquio",
  tokyo: "toquio",
  "buenos aires": "buenos-aires",
  santiago: "santiago",
  cancun: "cancun",
  "las vegas": "las-vegas",
  "los angeles": "los-angeles",
  "san francisco": "san-francisco",
  "sao francisco": "san-francisco",
  chicago: "chicago",
  boston: "boston",
  dubai: "dubai",
  "punta cana": "punta-cana",
  bariloche: "bariloche",
  "rio de janeiro": "rio-de-janeiro",
  gramado: "gramado",
  florianopolis: "florianopolis",
  fortaleza: "fortaleza",
  maceio: "maceio",
  salvador: "salvador",
  "foz do iguacu": "foz-do-iguacu",
};

export function cityToDestSlug(city) {
  const n = norm(city);
  if (!n) return "";
  if (CITY_SLUG_ALIASES[n]) return CITY_SLUG_ALIASES[n];
  return n.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function itemDestSlug(it) {
  if (it?.destination) {
    const d = cityToDestSlug(it.destination);
    if (d) return d;
  }
  if (it?.city) {
    const c = cityToDestSlug(it.city);
    if (c) return c;
  }
  return "";
}

function itemMatchesCity(it, cityName) {
  const targetSlug = cityToDestSlug(cityName);
  if (!targetSlug) return false;
  const itSlug = itemDestSlug(it);
  if (itSlug && itSlug === targetSlug) return true;
  const nc = norm(cityName);
  const ic = norm(it?.city || "");
  if (ic && (ic === nc || ic.includes(nc) || nc.includes(ic))) return true;
  return false;
}

const destCache = new Map(); // slug -> { ts, data }
const CACHE_TTL_MS = 300_000; // 5 min

async function fetchOneDestination(slug, force = false) {
  const key = slug || "all";
  const hit = !force ? destCache.get(key) : null;
  if (hit && (Date.now() - hit.ts) < CACHE_TTL_MS) return hit.data;

  if (navigator.onLine) {
    try {
      const url = slug
        ? `${TRENDS_WORKER_URL}?destination=${encodeURIComponent(slug)}`
        : TRENDS_WORKER_URL;
      const r = await fetch(url, { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j.items)) {
          const data = { ...j, live: !!j.live };
          destCache.set(key, { ts: Date.now(), data });
          return data;
        }
      }
    } catch {}
  }
  return null;
}

export async function loadTrendsFeed(destinations = "", force = false) {
  const list = Array.isArray(destinations)
    ? [...new Set(destinations.map(cityToDestSlug).filter(Boolean))]
    : [cityToDestSlug(destinations)].filter(Boolean);
  const targets = list.length ? list : ["orlando"];

  const results = await Promise.all(targets.map(slug => fetchOneDestination(slug, force)));

  const seenKeys = new Set();
  const merged = [];
  let anyLive = false;
  let latestLabel = "";
  let latestIso = "";

  for (const res of results) {
    if (!res) continue;
    if (res.live) anyLive = true;
    if (res.generatedIso && (!latestIso || res.generatedIso > latestIso)) {
      latestIso = res.generatedIso;
      if (res.updatedAt) latestLabel = res.updatedAt;
    } else if (!latestLabel && res.updatedAt) {
      latestLabel = res.updatedAt;
    }
    for (const it of (res.items || [])) {
      if (!it || !it.title) continue;
      const dedupeKey = it.url ? `u:${String(it.url).trim().toLowerCase()}` : `i:${it.id || it.title}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      merged.push(it);
    }
  }

  if (merged.length) {
    return { live: anyLive, updatedAt: latestLabel, items: merged };
  }

  // Fallback local se estiver offline ou o Worker ainda não tiver itens
  try {
    const r = await fetch(LOCAL_TRENDS_URL);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    return { live: false, updatedAt: j.updatedAt || "", items: Array.isArray(j.items) ? j.items : [] };
  } catch {
    return { live: false, updatedAt: "", items: [] };
  }
}

const CATS = [
  ["all", "Tudo", "trending"],
  ["reels", "Reels", "reel"],
  ["novidades", "Novidades", "spark"],
  ["mais_vistos", "Vídeos", "play"],
  ["reformas", "Alertas", "alert"],
];

function badgeIcon(src, icFn) {
  if (typeof icFn === "function") {
    if (src === "youtube") return icFn("play");
    if (src === "reels") return icFn("reel");
    if (src === "alerta") return icFn("alert");
    return icFn("spark");
  }
  return "";
}

export async function renderTrendsPanel({
  container,
  tripCities = [],
  tripParks = [],
  days = [],
  focusDayId = "",
  initialCity = "",
  cityColor,
  ic,
  shortDate,
  onAddToDay,
}) {
  if (!container) return;

  // Cidades únicas na ordem do roteiro
  const uniqueCities = [];
  const seenCitySlugs = new Set();
  for (const c of tripCities) {
    const sl = cityToDestSlug(c);
    if (!sl || seenCitySlugs.has(sl)) continue;
    seenCitySlugs.add(sl);
    uniqueCities.push(c);
  }

  const multiCity = uniqueCities.length > 1;
  let activeCity = container.dataset.trCity || "all";
  if (initialCity && uniqueCities.some(c => cityToDestSlug(c) === cityToDestSlug(initialCity))) {
    activeCity = uniqueCities.find(c => cityToDestSlug(c) === cityToDestSlug(initialCity));
  }
  if (activeCity !== "all" && !uniqueCities.some(c => cityToDestSlug(c) === cityToDestSlug(activeCity))) {
    activeCity = "all";
  }

  let activeCat = container.dataset.trCat || "all";
  let pickerItemId = null;
  let feed = { live: false, updatedAt: "", items: [] };
  let relevant = [];

  const normParks = new Set(tripParks.map(norm));

  function computeScored(rawItems) {
    const tripSlugSet = new Set(uniqueCities.map(cityToDestSlug));
    const mapped = rawItems.map(it => {
      const itSlug = itemDestSlug(it);
      const matchCity = !tripSlugSet.size || tripSlugSet.has(itSlug) || uniqueCities.some(c => itemMatchesCity(it, c));
      const matchPark = it.park && [...normParks].some(p => p.includes(norm(it.park)) || norm(it.park).includes(p));
      const isReel = it.sourceType === "reels" || it.category === "reels";
      const ts = it.publishedAt ? Date.parse(it.publishedAt) || 0 : 0;
      const priority = (isReel ? 4 : 0) + (matchPark ? 2 : 0) + (matchCity ? 1 : 0);
      return { ...it, _matchCity: matchCity, _priority: priority, _ts: ts };
    });

    const filtered = uniqueCities.length
      ? mapped.filter(x => x._matchCity)
      : mapped;
    const base = filtered.length ? filtered : mapped;
    return base.sort((a, b) => (b._priority - a._priority) || (b._ts - a._ts));
  }

  async function loadAndDraw(force = false) {
    container.innerHTML = `<div class="v22-tr-loading"><div class="skel" style="height:82px;border-radius:16px"></div><div class="skel" style="height:82px;border-radius:16px;margin-top:8px"></div></div>`;
    feed = await loadTrendsFeed(uniqueCities, force);
    relevant = computeScored(Array.isArray(feed.items) ? feed.items : []);

    // Se abriu pré-focado numa cidade que ainda não tem itens, cai suavemente para "Todas"
    if (initialCity && activeCity !== "all" && !relevant.some(it => itemMatchesCity(it, activeCity))) {
      activeCity = "all";
    }
    draw();
  }

  function draw() {
    container.dataset.trCity = activeCity;
    container.dataset.trCat = activeCat;

    const cityScoped = activeCity === "all"
      ? relevant
      : relevant.filter(it => itemMatchesCity(it, activeCity));

    const vis = activeCat === "all"
      ? cityScoped
      : cityScoped.filter(it => it.category === activeCat);

    const defaultDay = days.find(d => d.id === focusDayId) || days[0];
    const hasReels = relevant.some(it => it.sourceType === "reels");

    const cityTabsHtml = multiCity ? `
      <div class="v22-tr-cities" role="tablist" aria-label="Cidades da viagem">
        <button type="button" class="v22-tr-city ${activeCity === "all" ? "on" : ""}" data-trcity="all" role="tab" aria-selected="${activeCity === "all"}">
          <span>Todas</span>
          <em>${relevant.length}</em>
        </button>
        ${uniqueCities.map(c => {
          const count = relevant.filter(it => itemMatchesCity(it, c)).length;
          const isOn = activeCity !== "all" && cityToDestSlug(activeCity) === cityToDestSlug(c);
          const col = typeof cityColor === "function" ? cityColor(c) : "#6366f1";
          return `<button type="button" class="v22-tr-city ${isOn ? "on" : ""} ${count === 0 ? "muted" : ""}" data-trcity="${esc(c)}" style="--cp:${esc(col)}" role="tab" aria-selected="${isOn}">
            <i class="v22-tr-cdot" aria-hidden="true"></i>
            <span>${esc(c)}</span>
            <em>${count}</em>
          </button>`;
        }).join("")}
      </div>
    ` : "";

    const emptyMsg = activeCity !== "all" && cityScoped.length === 0
      ? `Ainda não há destaques publicados para <b>${esc(activeCity)}</b>. Assim que o radar atualizar esta cidade, os Reels e novidades aparecem aqui.`
      : `Nenhum item nesta categoria${activeCity !== "all" ? ` para ${esc(activeCity)}` : ""}.`;

    container.innerHTML = `
      <div class="v22-tr-wrap">
        <div class="v22-tr-banner">
          <div>
            <b>Radar Em Alta · Curadoria</b>
            <small>${feed.live
              ? `Ao vivo${hasReels ? " (Reels + YouTube + Portais)" : " (YouTube + Portais)"}${feed.updatedAt ? " · " + esc(feed.updatedAt) : ""}`
              : `Base curada${feed.updatedAt ? " · " + esc(feed.updatedAt) : ""}`}</small>
          </div>
          <div class="v22-tr-bacts">
            <button type="button" class="v22-tr-ref" id="v22TrRefresh" title="Atualizar agora" aria-label="Atualizar Em Alta">${typeof ic === "function" ? ic("refresh") : "↻"}</button>
            <span class="v22-pro-pill">PRO</span>
          </div>
        </div>

        ${cityTabsHtml}

        <div class="v22-tr-chips" role="tablist" aria-label="Filtrar por tipo">
          ${CATS.map(([k, lbl, icoName]) => {
            const cnt = k === "all" ? cityScoped.length : cityScoped.filter(it => it.category === k).length;
            return `<button type="button" class="chip v287-tr-chip ${activeCat === k ? "on" : ""}" data-trcat="${k}">${typeof ic === "function" ? ic(icoName) : ""}<span>${lbl}</span>${cnt > 0 && k !== "all" ? `<i>${cnt}</i>` : ""}</button>`;
          }).join("")}
        </div>

        ${vis.length ? `<div class="v22-tr-list">
          ${vis.map(it => {
            const picking = pickerItemId === it.id;
            const smartDay = days.find(d => it.park && (d.parks || []).some(p => norm(p).includes(norm(it.park))))
              || days.find(d => it.city && cityToDestSlug(d.city) === itemDestSlug(it))
              || defaultDay;
            const srcTag = badgeIcon(it.sourceType, ic);
            const openLabel = it.sourceType === "reels" ? "Abrir Reel ↗" : "Ver fonte ↗";
            return `<article class="v22-tr-card ${it.category === "reformas" ? "warn" : ""}">
              <div class="v22-tr-meta">
                <span class="v22-tr-src ${esc(it.sourceType || "")}">${srcTag}<span>${esc(it.sourceLabel || "Destaque")}</span></span>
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
                  ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${openLabel}</a>` : ""}
                </div>
              `}
            </article>`;
          }).join("")}
        </div>` : `<div class="tip-empty">${emptyMsg}</div>`}
      </div>
    `;

    container.querySelector("#v22TrRefresh")?.addEventListener("click", () => loadAndDraw(true));
    container.querySelectorAll("[data-trcity]").forEach(btn => {
      btn.onclick = () => {
        activeCity = btn.dataset.trcity;
        pickerItemId = null;
        draw();
      };
    });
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

  await loadAndDraw(false);
}
