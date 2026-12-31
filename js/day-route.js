/* =========================================================
   VOYA DAY ROUTE v31.7.0 — Geocoding Photon + Rota Real do Dia (OSRM)
   - Resolve paradas da cidade via Worker (/geo/resolve) com fallback
     automático direto no Photon (OpenStreetMap) quando offline/antigo
   - Limpa prefixos em PT-BR e expande abreviações comuns (AMNH, 9/11, etc.)
   - Traça rota real pelas ruas (A pé / Carro) em 1 requisição multi-ponto
     no OSRM, devolvendo distância e duração de cada trecho entre paradas
   ========================================================= */

const GEO_WORKER_URL = "https://voya-travel-rag-dev.cuiatec.workers.dev/geo/resolve";
const PHOTON_DIRECT_URL = "https://photon.komoot.io/api/";
const OSRM_BASE_URL = "https://router.project-osrm.org/route/v1";

const CITY_EN_MAP = {
  "nova york": "New York",
  "nova iorque": "New York",
  "londres": "London",
  "roma": "Rome",
  "lisboa": "Lisbon",
  "toquio": "Tokyo",
  "tóquio": "Tokyo",
  "amsterda": "Amsterdam",
  "amsterdã": "Amsterdam",
  "madri": "Madrid",
  "veneza": "Venice",
  "florenca": "Florence",
  "florença": "Florence",
  "milao": "Milan",
  "milão": "Milan",
  "zurique": "Zurich",
  "genebra": "Geneva",
  "moscou": "Moscow",
  "pequim": "Beijing",
  "seul": "Seoul",
  "estados unidos": "United States",
};

const LANDMARK_HINTS = [
  [/\bamnh\b|museu de hist[oó]ria natural/i, "American Museum of Natural History"],
  [/\b(?:9\/11|11\/09|memorial 11|memorial 9)\b/i, "National September 11 Memorial"],
  [/\bpeak with priceless\b|\bthe edge\b|\bedge nyc\b/i, "Edge Hudson Yards"],
  [/\bsummit one\b|\bsummit vanderbilt\b/i, "SUMMIT One Vanderbilt"],
  [/\btop of the rock\b/i, "Top of the Rock"],
  [/\bponte do brooklyn\b/i, "Brooklyn Bridge"],
  [/\bbondinho de roosevelt\b|\broosevelt island tram/i, "Roosevelt Island Tramway"],
  [/\best[aá]tua da liberdade\b/i, "Statue of Liberty"],
  [/\btimes square church\b/i, "Times Square Church"],
  [/\bsawgrass\b/i, "Sawgrass Mills"],
  [/\bdolphin mall\b/i, "Dolphin Mall"],
  [/\bwynwood\b/i, "Wynwood Walls"],
  [/\bdisney springs\b/i, "Disney Springs"],
  [/\bcitywalk\b/i, "Universal CityWalk Orlando"],
  [/\bpremium outlets? international\b/i, "Orlando International Premium Outlets"],
  [/\bpremium outlets? vineland\b/i, "Orlando Vineland Premium Outlets"],
  [/\bflorida mall\b/i, "The Florida Mall"],
  [/\bmillenia\b/i, "The Mall at Millenia"],
  [/\bicon park\b/i, "ICON Park Orlando"],
  [/\btorre eiffel\b/i, "Eiffel Tower"],
  [/\bcoliseu\b/i, "Colosseum"],
  [/\bsagrada fam[ií]lia\b/i, "Sagrada Familia"],
];

const POI_KEYS = new Set(["tourism", "amenity", "leisure", "shop", "historic", "railway", "aeroway", "building"]);
const routeCache = new Map();

const normText = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const rad = x => x * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function cleanPlaceForGeo(raw) {
  let s = String(raw || "").trim();
  // Remove observações entre parênteses (ex.: "(2h a 3h)", "(chega 18:55)")
  s = s.replace(/\s*\([^)]{0,60}\)\s*/g, " ").trim();
  // Remove prefixos comuns de ações de roteiro em português
  s = s.replace(
    /^(?:almo[çc]o|almo[çc]ar|jantar|caf[ée](?:\s+da\s+manh[ãa])?|lanche|entrada|visita(?:r)?|passeio|passear|compras|comprar|check-?in|check-?out|ida|ir|chegada|sa[íi]da|retorno|volta|culto|show|retirada(?:\s+do\s+carro)?|devolu[çc][ãa]o(?:\s+do\s+carro)?|pegar\s+carro|alugar\s+carro|parada|foto(?:s)?)\s*(?:[:—–-]\s*|\b(?:no|na|nos|nas|em|ao|à|às|pelo|pela|do|da|de|at|to)\s+)/i,
    ""
  ).trim();
  // Remove traços residuais no início/fim
  s = s.replace(/^[:—–-]+\s*|\s*[:—–-]+$/g, "").trim();
  return s;
}

function cityToEn(city) {
  const raw = String(city || "").trim();
  const k = normText(raw);
  return CITY_EN_MAP[k] || raw;
}

export function buildGeoCandidates(stop, city) {
  const cityEn = cityToEn(city);
  const rawPlace = String(stop?.x?.place || "").trim();
  const rawTxt = String(stop?.x?.txt || stop?.label || "").trim();
  const cleanedPlace = /^https?:\/\//i.test(rawPlace) ? "" : cleanPlaceForGeo(rawPlace);
  const cleanedTxt = cleanPlaceForGeo(rawTxt);
  const primary = cleanedPlace || cleanedTxt || rawTxt;

  const list = [];
  const push = v => {
    const t = String(v || "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
    if (t.length >= 2 && !/^https?:\/\//i.test(t) && !list.includes(t)) list.push(t);
  };

  // 1. Expansão de landmarks conhecidos (ex.: AMNH -> American Museum of Natural History)
  for (const [re, target] of LANDMARK_HINTS) {
    if (re.test(primary) || re.test(rawTxt)) {
      push(cityEn ? `${target}, ${cityEn}` : target);
    }
  }

  // 2. Nome limpo + cidade em inglês
  if (primary) {
    const alreadyHasCity = cityEn && normText(primary).includes(normText(cityEn));
    push(alreadyHasCity ? primary : (cityEn ? `${primary}, ${cityEn}` : primary));
    // Se tiver separador (ex.: "Peak — Edge"), tenta a parte principal antes/depois
    if (/[—–\-|/]/.test(primary)) {
      const parts = primary.split(/\s*[—–\-|/]\s*/).filter(p => p.length >= 3);
      for (const p of parts.slice(0, 2)) {
        push(cityEn ? `${p}, ${cityEn}` : p);
      }
    }
    push(primary);
  }

  return list.slice(0, 3);
}

function pickBestPhotonFeature(features, bias) {
  if (!Array.isArray(features) || !features.length) return null;
  const hasBias = bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lon);
  let best = null;
  let bestScore = -1e9;

  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const coords = f?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    let distKm = 0;
    if (hasBias) {
      distKm = haversineMeters(bias.lat, bias.lon, lat, lon) / 1000;
      if (distKm > 65) continue;
    }

    const p = f.properties || {};
    const isPoi = POI_KEYS.has(String(p.osm_key || "").toLowerCase());
    let score = (10 - i) * 2 + (isPoi ? 4 : 0) + (p.name ? 2 : 0);
    if (hasBias) score -= distKm * 0.25;

    if (score > bestScore) {
      bestScore = score;
      const label = [p.name, p.street && p.street !== p.name ? p.street : "", p.district || p.city || ""]
        .filter(Boolean)
        .slice(0, 2)
        .join(" · ");
      best = {
        lat: Math.round(lat * 1e6) / 1e6,
        lon: Math.round(lon * 1e6) / 1e6,
        name: String(label || p.name || "No mapa").slice(0, 90),
        src: "photon",
      };
    }
  }
  return best;
}

async function directPhotonLookup(candidates, bias) {
  for (const qText of candidates.slice(0, 3)) {
    const u = new URL(PHOTON_DIRECT_URL);
    u.searchParams.set("q", qText);
    u.searchParams.set("limit", "5");
    if (bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lon)) {
      u.searchParams.set("lat", bias.lat.toFixed(5));
      u.searchParams.set("lon", bias.lon.toFixed(5));
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3800);
    try {
      const r = await fetch(u.toString(), { signal: ctrl.signal });
      if (!r.ok) continue;
      const j = await r.json();
      const hit = pickBestPhotonFeature(j?.features || [], bias);
      if (hit) return hit;
    } catch {}
    finally { clearTimeout(timer); }
  }
  return { none: true, src: "photon" };
}

export async function resolveBatchWithPhoton({ city, bias, queries, getToken }) {
  if (!queries?.length) return {};
  if (typeof navigator !== "undefined" && !navigator.onLine) return {};

  // 1. Tenta via Worker (cache compartilhado de 30 dias no KV)
  if (typeof getToken === "function") {
    try {
      const token = await getToken();
      if (token) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6500);
        try {
          const r = await fetch(GEO_WORKER_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ city, bias, queries: queries.slice(0, 10) }),
            signal: ctrl.signal,
          });
          if (r.ok) {
            const j = await r.json();
            if (j?.ok && j.results && typeof j.results === "object") {
              return j.results;
            }
          }
        } finally {
          clearTimeout(timer);
        }
      }
    } catch {}
  }

  // 2. Fallback direto ao Photon (funciona mesmo antes de redeploy do Worker)
  const out = {};
  for (const item of queries.slice(0, 8)) {
    out[item.key] = await directPhotonLookup(item.candidates || [], bias);
  }
  return out;
}

export function fmtDistPt(meters) {
  const m = Number(meters);
  if (!Number.isFinite(m) || m <= 0) return "";
  if (m < 1000) return `${Math.round(m / 10) * 10 || 10} m`;
  return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
}

export function fmtDurPt(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return "";
  const mins = Math.max(1, Math.round(s / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${h}h${String(rem).padStart(2, "0")}` : `${h}h`;
}

function buildFallbackMultiRoute(coordsLngLat, mode = "WALK") {
  const legs = [];
  let totalDistanceM = 0;
  let totalDurationS = 0;
  const speedMps = mode === "DRIVE" ? 8.5 : 1.2; // conservador urbano (~30 km/h carro, ~4.3 km/h a pé)
  const factor = 1.25; // compensação aproximada de malha viária vs linha reta
  for (let i = 0; i < coordsLngLat.length - 1; i++) {
    const [lon1, lat1] = coordsLngLat[i];
    const [lon2, lat2] = coordsLngLat[i + 1];
    const dist = Math.round(haversineMeters(lat1, lon1, lat2, lon2) * factor);
    const dur = Math.max(60, Math.round(dist / speedMps));
    legs.push({ distanceM: dist, durationS: dur, estimated: true });
    totalDistanceM += dist;
    totalDurationS += dur;
  }
  return {
    coordinates: coordsLngLat,
    legs,
    totalDistanceM,
    totalDurationS,
    isReal: false,
    mode,
  };
}

export async function fetchDayMultiRoute(coordsLngLat, mode = "WALK") {
  if (!Array.isArray(coordsLngLat) || coordsLngLat.length < 2) return null;
  const cleanMode = mode === "DRIVE" ? "DRIVE" : "WALK";
  const key = `${cleanMode}|` + coordsLngLat.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(";");
  if (routeCache.has(key)) return routeCache.get(key);

  const fallback = buildFallbackMultiRoute(coordsLngLat, cleanMode);
  if (typeof navigator !== "undefined" && !navigator.onLine) return fallback;

  // Se houver trechos muito longos (> 120 km), usa carro ou fallback sem quebrar o OSRM foot
  const maxStraightKm = coordsLngLat.slice(0, -1).reduce((mx, pt, i) => {
    const nxt = coordsLngLat[i + 1];
    return Math.max(mx, haversineMeters(pt[1], pt[0], nxt[1], nxt[0]) / 1000);
  }, 0);
  if (maxStraightKm > 250) return fallback;

  const profile = cleanMode === "DRIVE" ? "driving" : "foot";
  const coordStr = coordsLngLat.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(";");
  const url = `${OSRM_BASE_URL}/${profile}/${coordStr}?overview=full&geometries=geojson&steps=false`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return fallback;
    const j = await r.json();
    const rt = j?.routes?.[0];
    const coords = rt?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return fallback;

    const legs = (rt.legs || []).map(lg => ({
      distanceM: Math.round(Number(lg.distance) || 0),
      // OSRM foot costuma ser otimista (~5 km/h); ajusta a pé para ritmo de viagem (~4.2 km/h)
      durationS: cleanMode === "WALK"
        ? Math.max(60, Math.round((Number(lg.distance) || 0) / 1.18))
        : Math.max(60, Math.round(Number(lg.duration) || 0)),
      estimated: false,
    }));
    const totalDistanceM = Math.round(Number(rt.distance) || legs.reduce((a, b) => a + b.distanceM, 0));
    const totalDurationS = legs.reduce((a, b) => a + b.durationS, 0) || Math.round(Number(rt.duration) || 0);

    const out = {
      coordinates: coords,
      legs,
      totalDistanceM,
      totalDurationS,
      isReal: true,
      mode: cleanMode,
    };
    if (routeCache.size > 60) routeCache.clear();
    routeCache.set(key, out);
    return out;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
