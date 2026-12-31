/* =========================================================
   VOYA PREMIUM PARK MAP v27.1.0 — Mapa Interativo de Guiamento
   - Dados oficiais gratuitos da ThemeParks.wiki (/children + /live):
     Atrações com fila ao vivo no pino, Alimentação, Shows e Grupo
   - MapLibre GL JS + OpenFreeMap vetorial 3D (grátis, todos os parques do mundo)
   - Linha de guiamento do seu GPS (ou área atual) até o destino selecionado
   - Busca instantânea, filtros por categoria, legenda clara e cartão de ação
   ========================================================= */
import { findKbRide, normParkText, typicalWaitForHour, fmtMinutes } from "./park-engine.js";
import { PARK_GPS_ANCHORS, haversineMeters } from "./group-presence.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

function haptic(ms = 12) {
  try {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) navigator.vibrate?.(ms);
  } catch {}
}

function shortLabel(name = "", max = 22) {
  const s = String(name || "")
    .replace(/^(Jurassic World|Harry Potter and the|Star Wars:|The Amazing Adventures of|Tomorrowland Transit Authority|Disney's|Walt Disney's)\s+/i, "")
    .split("–")[0]
    .split(" - ")[0]
    .trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

function waitTierClass(poi) {
  if (poi.cat !== "ride") return poi.cat;
  if (poi.status === "DOWN" || poi.status === "CLOSED" || poi.status === "REFURBISHMENT") return "closed";
  if (!Number.isFinite(poi.wait)) return "nodata";
  if (poi.wait <= 20) return "low";
  if (poi.wait <= 45) return "med";
  return "high";
}

function buildMapsWalkUrl(lat, lng, name = "") {
  const dest = (Number.isFinite(lat) && Number.isFinite(lng))
    ? `${lat.toFixed(6)},${lng.toFixed(6)}`
    : String(name || "");
  const params = new URLSearchParams({ api: "1", destination: dest, travelmode: "walking" });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function normalizeEntityCat(entityType, name = "") {
  const t = String(entityType || "").toUpperCase();
  if (t === "RESTAURANT" || t === "DINING") return "food";
  if (t === "SHOW" || t === "ENTERTAINMENT") return "show";
  if (t === "ATTRACTION") return "ride";
  if (/restaurante|cafe|café|grill|kitchen|tavern|cantina|bakery|ice cream|pub|inn|bar|dining|bistro|pizza|burger/i.test(name)) return "food";
  if (/show|parade|fireworks|spectacular|theater|theatre|fantasmic|festival/i.test(name)) return "show";
  return "other";
}

function buildFallbackPois(kbPark, items = [], nowMin = 600) {
  const anchor = kbPark?.id ? PARK_GPS_ANCHORS[kbPark.id] : null;
  if (!anchor) return [];
  const out = [];
  const usedCountByLand = {};
  const placeInLand = (land) => {
    const base = (land && anchor.lands?.[land]) || anchor.center;
    const idx = usedCountByLand[land || "_"] || 0;
    usedCountByLand[land || "_"] = idx + 1;
    const angle = idx * 2.39996;
    const radius = 0.00028 * Math.sqrt(idx + 1);
    return [+(base[0] + Math.cos(angle) * radius).toFixed(6), +(base[1] + Math.sin(angle) * radius).toFixed(6)];
  };

  for (const it of items) {
    const [lat, lng] = placeInLand(it.land);
    out.push({
      id: it.id,
      name: it.name,
      cat: "ride",
      status: it.status || "OPERATING",
      wait: Number.isFinite(it.wait) ? it.wait : null,
      waitSource: it.waitSource || (Number.isFinite(it.wait) ? "estimate" : "unknown"),
      single: null,
      vq: false,
      next: "",
      lat, lng,
      land: it.land || "",
      indoor: !!it.kbRide?.indoor,
      durationMin: it.durationMin || it.kbRide?.durationMin || 8,
      heightCm: Number(it.heightCm ?? it.kbRide?.heightCm ?? 0) || 0,
      approximatePos: true,
    });
  }

  for (const [land, spot] of Object.entries(kbPark?.diningSpots || {})) {
    const [lat, lng] = placeInLand(land);
    out.push({
      id: "kb-food-" + normParkText(spot.name),
      name: spot.name,
      cat: "food",
      status: "OPERATING",
      wait: null,
      waitSource: "unknown",
      next: "",
      lat, lng,
      land,
      mobileOrder: !!spot.mobileOrder,
      ac: !!spot.ac,
      tip: spot.tip || "",
      approximatePos: true,
    });
  }
  return out;
}

let activeMapCleanup = null;

export function closePremiumParkMap() {
  if (typeof activeMapCleanup === "function") {
    try { activeMapCleanup(); } catch {}
    activeMapCleanup = null;
  }
}

export async function openPremiumParkMap({
  parkName,
  kbPark = null,
  primary = null,
  backup = null,
  items = [],
  others = [],
  lightningLanes = [],
  currentLand = null,
  nowMin = 600,
  isSim = false,
  canEdit = true,
  initialFilter = "all",
  initialHeightCm = 0,
  loadParkMapData,
  loadMapLibre,
  mapStyles = {},
  onGoToRide = null,
  onSelectRideOnly = null,
  showToast = () => {},
}) {
  closePremiumParkMap();

  const overlay = document.createElement("div");
  overlay.className = "vpm-root";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", `Mapa de guiamento · ${kbPark?.name || parkName}`);

  let destroyed = false;
  let map = null;
  let gpsWatchId = null;
  let userGps = null; // { lat, lng, accuracy }
  let userMarker = null;
  let originMarker = null;
  let poiMarkers = [];
  let groupMarkers = [];
  let allPois = [];
  let selectedPoi = null;
  let filterCat = initialFilter || "all";
  let heightFilterCm = Number(initialHeightCm) > 0 ? Number(initialHeightCm) : 0;
  let testOrigin = null; // { lat, lng, label }
  let pickOriginMode = false;
  let originMenuOpen = false;
  const footRouteCache = new Map();
  let activeRouteInfo = null; // { targetId, coords, distM, walkMin, isRealPath }
  let routeReqSeq = 0;
  let searchQuery = "";
  let searchOpen = false;
  let darkStyle = false;
  let tilt3d = true;
  let legendOpen = false;
  let fetchedAt = 0;
  let dataMode = isSim ? "sim" : "loading";

  const LIGHT_STYLE = mapStyles.light || "https://tiles.openfreemap.org/styles/liberty";
  const DARK_STYLE = mapStyles.dark || "https://tiles.openfreemap.org/styles/dark";

  const cleanup = () => {
    if (destroyed) return;
    destroyed = true;
    if (gpsWatchId !== null && navigator.geolocation) {
      try { navigator.geolocation.clearWatch(gpsWatchId); } catch {}
      gpsWatchId = null;
    }
    poiMarkers.forEach(m => { try { m.marker.remove(); } catch {} });
    groupMarkers.forEach(m => { try { m.remove(); } catch {} });
    try { userMarker?.remove(); } catch {}
    try { originMarker?.remove(); } catch {}
    try { map?.remove(); } catch {}
    map = null;
    overlay.remove();
    document.body.classList.remove("vpm-open");
    window.removeEventListener("keydown", onKeyDown);
  };

  const onKeyDown = e => {
    if (e.key === "Escape") closePremiumParkMap();
  };
  window.addEventListener("keydown", onKeyDown);
  activeMapCleanup = cleanup;
  document.body.classList.add("vpm-open");

  const parkDisplay = kbPark?.name || parkName || "Parque";
  overlay.innerHTML = `
    <div class="vpm-stage">
      <div class="vpm-canvas" id="vpmCanvas"></div>
      <div class="vpm-loading" id="vpmLoading">
        <div class="vpm-spin"></div>
        <span>Carregando mapa e pontos de ${esc(parkDisplay)}…</span>
      </div>

      <!-- TOP HUD -->
      <header class="vpm-hud">
        <div class="vpm-bar">
          <button type="button" class="vpm-ibtn" id="vpmClose" aria-label="Fechar mapa">‹</button>
          <div class="vpm-title">
            <b>${esc(parkDisplay)}</b>
            <small id="vpmSub">Carregando pontos…</small>
          </div>
          <button type="button" class="vpm-ibtn" id="vpmSearchBtn" aria-label="Buscar no parque" title="Buscar">🔍</button>
          <button type="button" class="vpm-ibtn" id="vpmTiltBtn" aria-label="Alternar 3D" title="Alternar 3D/2D">3D</button>
          <button type="button" class="vpm-ibtn" id="vpmThemeBtn" aria-label="Alternar tema do mapa" title="Claro / Escuro">🌙</button>
        </div>

        <div class="vpm-search-wrap" id="vpmSearchWrap" hidden>
          <input type="search" id="vpmSearchIn" placeholder="Buscar atração, restaurante ou show…" autocomplete="off">
          <button type="button" id="vpmSearchClear" aria-label="Limpar busca">✕</button>
        </div>

        <div class="vpm-filters" id="vpmFilters" role="tablist" aria-label="Filtrar pontos do parque"></div>
      </header>

      <!-- RIGHT FLOATING MAP CONTROLS -->
      <div class="vpm-fab-col">
        <button type="button" class="vpm-mfab" id="vpmCenterTarget" title="Focar destino e rota" aria-label="Focar destino">🎯</button>
        <button type="button" class="vpm-mfab" id="vpmPickOrigin" title="Escolher ponto de partida (modo teste)" aria-label="Escolher ponto de partida">⚑</button>
        <button type="button" class="vpm-mfab" id="vpmCenterGps" title="Minha localização GPS" aria-label="Meu GPS">⌖</button>
        <button type="button" class="vpm-mfab" id="vpmFitAll" title="Ver parque inteiro" aria-label="Ver parque inteiro">⛶</button>
        <button type="button" class="vpm-mfab" id="vpmLegendBtn" title="Legenda de cores" aria-label="Legenda">ⓘ</button>
      </div>

      <!-- TEST MODE DEPARTURE PICKER -->
      <div class="vpm-origin-pop" id="vpmOriginPop" hidden></div>

      <!-- COMPACT LEGEND -->
      <div class="vpm-legend" id="vpmLegend" hidden>
        <span><i class="dot low"></i>≤20m</span>
        <span><i class="dot med"></i>21–45m</span>
        <span><i class="dot high"></i>&gt;45m</span>
        <span><i class="dot food"></i>Comida</span>
        <span><i class="dot show"></i>Show</span>
      </div>

      <!-- FLOATING DETAIL / GUIDANCE CARD -->
      <section class="vpm-card" id="vpmCard" hidden aria-live="polite"></section>

      <div class="vpm-credit">Mapa: OpenFreeMap · Pontos e filas: ThemeParks.wiki</div>
    </div>
  `;
  document.body.appendChild(overlay);

  const $m = sel => overlay.querySelector(sel);

  // Calcula origem real (GPS se dentro de 3km do parque) ou âncora da área atual
  function getParkCenter() {
    if (kbPark?.id && PARK_GPS_ANCHORS[kbPark.id]?.center) {
      return PARK_GPS_ANCHORS[kbPark.id].center; // [lat, lng]
    }
    const valid = allPois.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    if (valid.length) {
      const avgLat = valid.reduce((a, b) => a + b.lat, 0) / valid.length;
      const avgLng = valid.reduce((a, b) => a + b.lng, 0) / valid.length;
      return [avgLat, avgLng];
    }
    return [28.4188, -81.5812];
  }

  function getGuidanceOrigin() {
    const center = getParkCenter();
    if (userGps && Number.isFinite(userGps.lat) && Number.isFinite(userGps.lng)) {
      const distToPark = haversineMeters(userGps.lat, userGps.lng, center[0], center[1]);
      if (distToPark <= 3500) {
        return { lat: userGps.lat, lng: userGps.lng, isRealGps: true, label: "Sua posição (GPS)" };
      }
    }
    if (testOrigin && Number.isFinite(testOrigin.lat) && Number.isFinite(testOrigin.lng)) {
      return {
        lat: testOrigin.lat,
        lng: testOrigin.lng,
        isRealGps: false,
        isCustomOrigin: true,
        label: testOrigin.label || "Partida (modo teste)",
      };
    }
    const landCoords = (kbPark?.id && currentLand && PARK_GPS_ANCHORS[kbPark.id]?.lands?.[currentLand])
      || (kbPark?.id && PARK_GPS_ANCHORS[kbPark.id]?.center)
      || center;
    return {
      lat: landCoords[0],
      lng: landCoords[1],
      isRealGps: false,
      isCustomOrigin: false,
      label: currentLand ? `Referência: ${currentLand}` : "Referência: entrada do parque",
    };
  }

  function findItemIdForPoi(poi) {
    if (!poi) return null;
    const n = normParkText(poi.name);
    const hit = items.find(i => normParkText(i.name) === n || normParkText(i.name).includes(n) || n.includes(normParkText(i.name)));
    return hit?.id || null;
  }

  function isPrimaryPoi(poi) {
    if (!primary || !poi) return false;
    return normParkText(poi.name) === normParkText(primary.name);
  }

  function isBackupPoi(poi) {
    if (!backup || !poi) return false;
    return normParkText(poi.name) === normParkText(backup.name);
  }

  function hasActiveLL(poi) {
    if (!poi || poi.cat !== "ride") return false;
    const n = normParkText(poi.name);
    return (lightningLanes || []).some(ll => !ll.used && ll.endMin > nowMin && normParkText(ll.rideName) === n);
  }

  function matchesFilter(poi) {
    if (filterCat === "group") return false; // só amigos no modo grupo
    if (filterCat !== "all" && poi.cat !== filterCat) return false;
    if (heightFilterCm > 0 && poi.cat === "ride" && Number(poi.heightCm || 0) > heightFilterCm) return false;
    if (searchQuery) {
      const q = normParkText(searchQuery);
      const hay = normParkText(`${poi.name} ${poi.land || ""}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderFilterChips() {
    const counts = {
      all: allPois.length,
      ride: allPois.filter(p => p.cat === "ride").length,
      food: allPois.filter(p => p.cat === "food").length,
      show: allPois.filter(p => p.cat === "show").length,
      group: others.length,
    };
    const chips = [
      { id: "all", lbl: `Tudo`, n: counts.all },
      { id: "ride", lbl: `🎢 Atrações`, n: counts.ride },
      { id: "food", lbl: `🍽 Comida`, n: counts.food },
      { id: "show", lbl: `🎭 Shows`, n: counts.show },
      ...(counts.group > 0 ? [{ id: "group", lbl: `👥 Grupo`, n: counts.group }] : []),
    ];
    const hOpts = [0, 97, 102, 107, 112, 122, 130];
    $m("#vpmFilters").innerHTML = chips.map(c => `
      <button type="button" class="vpm-chip ${filterCat === c.id ? "on" : ""}" data-cat="${c.id}">
        ${c.lbl}${c.n ? ` <span>${c.n}</span>` : ""}
      </button>
    `).join("") + `
      <label class="vpm-chip vpm-hchip ${heightFilterCm > 0 ? "on" : ""}" title="Filtrar atrações por altura da criança">
        <span>Altura</span>
        <select id="vpmHeightSel" aria-label="Filtrar atrações por altura máxima da criança">
          ${hOpts.map(h => `<option value="${h}" ${heightFilterCm === h ? "selected" : ""}>${h === 0 ? "Todas" : `≤ ${h} cm`}</option>`).join("")}
        </select>
      </label>
    `;
    const hSel = $m("#vpmHeightSel");
    if (hSel) {
      hSel.onchange = e => {
        haptic(8);
        heightFilterCm = Number(e.target.value) || 0;
        renderFilterChips();
        syncMarkerVisibility();
        if (selectedPoi && !matchesFilter(selectedPoi)) {
          selectedPoi = null;
          renderDetailCard();
          updateRouteLine();
        }
      };
    }

    $m("#vpmFilters").querySelectorAll("[data-cat]").forEach(btn => {
      btn.onclick = () => {
        haptic(8);
        filterCat = btn.dataset.cat;
        renderFilterChips();
        syncMarkerVisibility();
        if (filterCat === "group" && others.length) {
          fitGroupBounds();
        } else if (selectedPoi && !matchesFilter(selectedPoi)) {
          selectedPoi = null;
          renderDetailCard();
          updateRouteLine();
        }
      };
    });
  }

  function setRouteGeoJson(coords, isRealPath = false) {
    if (!map || !map.isStyleLoaded()) return;
    const features = (Array.isArray(coords) && coords.length >= 2) ? [{
      type: "Feature",
      properties: { real: isRealPath ? 1 : 0 },
      geometry: { type: "LineString", coordinates: coords },
    }] : [];
    const geojson = { type: "FeatureCollection", features };
    const src = map.getSource("vpm-route");
    if (src) {
      src.setData(geojson);
      try {
        map.setPaintProperty("vpm-route-line", "line-dasharray", isRealPath ? [1, 0] : [1.8, 1.4]);
      } catch {}
    } else {
      map.addSource("vpm-route", { type: "geojson", data: geojson });
      map.addLayer({
        id: "vpm-route-glow",
        type: "line",
        source: "vpm-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#38bdf8", "line-width": 9, "line-opacity": 0.26 },
      });
      map.addLayer({
        id: "vpm-route-line",
        type: "line",
        source: "vpm-route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#38bdf8",
          "line-width": 4.2,
          "line-dasharray": isRealPath ? [1, 0] : [1.8, 1.4],
          "line-opacity": 0.96,
        },
      });
    }
  }

  function buildHubFallbackCoords(origin, target) {
    const center = getParkCenter();
    const direct = haversineMeters(origin.lat, origin.lng, target.lat, target.lng);
    if (direct > 240 && center) {
      const viaHub = haversineMeters(origin.lat, origin.lng, center[0], center[1]) + haversineMeters(center[0], center[1], target.lat, target.lng);
      if (viaHub <= direct * 1.38) {
        return [[origin.lng, origin.lat], [center[1], center[0]], [target.lng, target.lat]];
      }
    }
    return [[origin.lng, origin.lat], [target.lng, target.lat]];
  }

  async function fetchRealParkFootRoute(origin, target) {
    const key = `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}->${target.lat.toFixed(5)},${target.lng.toFixed(5)}`;
    if (footRouteCache.has(key)) return footRouteCache.get(key);
    if (typeof navigator !== "undefined" && !navigator.onLine) return null;

    const direct = haversineMeters(origin.lat, origin.lng, target.lat, target.lng);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2800);
    try {
      const url = `https://router.project-osrm.org/route/v1/foot/${origin.lng.toFixed(6)},${origin.lat.toFixed(6)};${target.lng.toFixed(6)},${target.lat.toFixed(6)}?overview=full&geometries=geojson`;
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) return null;
      const j = await res.json();
      const rt = j?.routes?.[0];
      const coords = rt?.geometry?.coordinates;
      const dist = Number(rt?.distance);
      if (Array.isArray(coords) && coords.length >= 2 && Number.isFinite(dist) && dist <= Math.max(direct * 2.8, direct + 350)) {
        const info = {
          coords,
          distM: Math.round(dist),
          walkMin: Math.max(1, Math.ceil(dist / 65)),
          isRealPath: true,
        };
        if (footRouteCache.size > 80) footRouteCache.clear();
        footRouteCache.set(key, info);
        return info;
      }
    } catch {}
    finally { clearTimeout(timer); }
    return null;
  }

  function updateRouteLine() {
    if (!map || !map.isStyleLoaded()) return;
    const target = selectedPoi || allPois.find(isPrimaryPoi) || null;
    const origin = getGuidanceOrigin();
    const seq = ++routeReqSeq;

    if (!target || !Number.isFinite(target.lat) || !Number.isFinite(target.lng) || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lng)) {
      activeRouteInfo = null;
      setRouteGeoJson([], false);
      return;
    }

    const dist = haversineMeters(origin.lat, origin.lng, target.lat, target.lng);
    if (dist <= 15 || dist >= 5000) {
      activeRouteInfo = null;
      setRouteGeoJson([], false);
      return;
    }

    const key = `${origin.lat.toFixed(5)},${origin.lng.toFixed(5)}->${target.lat.toFixed(5)},${target.lng.toFixed(5)}`;
    const cached = footRouteCache.get(key);
    if (cached) {
      activeRouteInfo = { targetId: target.id, ...cached };
      setRouteGeoJson(cached.coords, true);
      return;
    }

    const fbCoords = buildHubFallbackCoords(origin, target);
    activeRouteInfo = { targetId: target.id, coords: fbCoords, distM: Math.round(dist), walkMin: Math.max(1, Math.ceil(dist / 65)), isRealPath: false };
    setRouteGeoJson(fbCoords, false);

    fetchRealParkFootRoute(origin, target).then(realInfo => {
      if (destroyed || seq !== routeReqSeq || !realInfo) return;
      activeRouteInfo = { targetId: target.id, ...realInfo };
      setRouteGeoJson(realInfo.coords, true);
      if (selectedPoi && selectedPoi.id === target.id) {
        renderDetailCard();
      }
    });
  }

  function renderOriginMarker(L) {
    if (!map) return;
    const origin = getGuidanceOrigin();
    if (origin.isRealGps) {
      originMarker?.remove();
      originMarker = null;
      if (!userMarker) {
        const el = document.createElement("div");
        el.className = "vpm-gps-dot";
        el.innerHTML = `<i></i>`;
        userMarker = new L.Marker({ element: el, anchor: "center" }).setLngLat([origin.lng, origin.lat]).addTo(map);
      } else {
        userMarker.setLngLat([origin.lng, origin.lat]);
      }
    } else if (Number.isFinite(origin.lat) && Number.isFinite(origin.lng)) {
      if (!originMarker) {
        const el = document.createElement("div");
        el.className = "vpm-ref-dot";
        el.title = origin.label;
        el.innerHTML = `<span>Você</span>`;
        originMarker = new L.Marker({ element: el, anchor: "center" }).setLngLat([origin.lng, origin.lat]).addTo(map);
      } else {
        originMarker.setLngLat([origin.lng, origin.lat]);
      }
    }
  }

  function renderDetailCard() {
    const card = $m("#vpmCard");
    if (!card) return;
    if (!selectedPoi) {
      card.hidden = true;
      card.innerHTML = "";
      return;
    }
    const poi = selectedPoi;
    const isPrim = isPrimaryPoi(poi);
    const isBkp = isBackupPoi(poi);
    const origin = getGuidanceOrigin();
    const useRealRoute = activeRouteInfo && activeRouteInfo.targetId === poi.id;
    const distM = useRealRoute
      ? activeRouteInfo.distM
      : ((Number.isFinite(poi.lat) && Number.isFinite(poi.lng))
        ? Math.round(haversineMeters(origin.lat, origin.lng, poi.lat, poi.lng))
        : null);
    const walkMin = useRealRoute
      ? activeRouteInfo.walkMin
      : (Number.isFinite(distM) ? Math.max(1, Math.ceil(distM / 65)) : null);

    const catLabel = poi.cat === "ride"
      ? (isPrim ? "★ Sugestão do Concierge" : isBkp ? "Plano B" : "Atração")
      : poi.cat === "food"
        ? "Alimentação"
        : poi.cat === "show"
          ? "Show"
          : "Ponto do parque";

    const isClosed = poi.status === "CLOSED" || poi.status === "DOWN" || poi.status === "REFURBISHMENT";
    const statusLabel = poi.status === "DOWN"
      ? "Pausada"
      : poi.status === "CLOSED"
        ? "Fechada"
        : poi.status === "REFURBISHMENT"
          ? "Manutenção"
          : "Operando";

    const srcDot = poi.waitSource === "live" ? "live" : poi.waitSource === "estimate" ? "est" : "none";
    const srcText = poi.waitSource === "live"
      ? (isSim ? "Ensaio" : "Ao vivo")
      : poi.waitSource === "estimate"
        ? "Estimativa"
        : "Sem fila informada";

    const itemId = poi.cat === "ride" ? findItemIdForPoi(poi) : null;
    const mapsUrl = buildMapsWalkUrl(poi.lat, poi.lng, `${poi.name}, ${parkDisplay}`);
    const canGuideHere = poi.cat === "ride" && !isClosed && canEdit && (isPrim || !!itemId);

    const metric2Lbl = poi.cat === "show" ? "Próximo show" : poi.cat === "food" ? "Serviço" : (poi.waitSource === "estimate" ? "Fila est." : "Fila");
    const metric2Val = poi.cat === "show"
      ? (poi.next || "Ver horários")
      : poi.cat === "food"
        ? (poi.mobileOrder ? "Mobile Order" : (poi.ac ? "Climatizado" : "No parque"))
        : (isClosed ? statusLabel : (Number.isFinite(poi.wait) ? `${poi.wait} min` : "Sem dados"));

    const metric3Lbl = poi.cat === "ride"
      ? (Number.isFinite(poi.single) ? "Single Rider" : "Duração")
      : (poi.land ? "Região" : "Status");
    const metric3Val = poi.cat === "ride"
      ? (Number.isFinite(poi.single) ? `${poi.single} min` : `${poi.durationMin || 8} min`)
      : (poi.land || statusLabel);

    card.hidden = false;
    card.innerHTML = `
      <div class="vpm-c-top">
        <div class="vpm-c-badges">
          <span class="vpm-tag ${isPrim ? "pri" : poi.cat}">${esc(catLabel)}</span>
          ${poi.cat === "ride" ? `<span class="vpm-src ${srcDot}"><i></i>${esc(srcText)}</span>` : ""}
          ${poi.vq ? `<span class="vpm-tag vq">Fila Virtual</span>` : ""}
          ${poi.cat === "ride" && Number(poi.heightCm) > 0 ? `<span class="vpm-tag height">Mín. ${Number(poi.heightCm)} cm</span>` : ""}
        </div>
        <button type="button" class="vpm-c-close" id="vpmCardClose" aria-label="Recolher detalhes">✕</button>
      </div>

      <h3 class="vpm-c-name">${esc(poi.name)}</h3>
      ${poi.land || poi.tip ? `<p class="vpm-c-sub">${esc([poi.land, poi.tip].filter(Boolean).join(" · "))}</p>` : ""}

      <div class="vpm-c-metrics">
        <div>
          <span>${origin.isRealGps ? "De você" : (origin.isCustomOrigin ? "Da partida" : "Distância")}</span>
          <b>${Number.isFinite(distM) ? `${distM} m · ~${walkMin}m` : "—"}</b>
        </div>
        <div>
          <span>${esc(metric2Lbl)}</span>
          <b class="${poi.cat === "ride" ? waitTierClass(poi) : ""}">${esc(metric2Val)}</b>
        </div>
        <div>
          <span>${esc(metric3Lbl)}</span>
          <b>${esc(metric3Val)}</b>
        </div>
      </div>

      <div class="vpm-c-acts">
        ${canGuideHere ? `
          <button type="button" class="vpm-btn-pri" id="vpmGoRide">
            ${isPrim ? "→ Iniciar caminhada" : "→ Ir agora (guiar)"}
          </button>` : ""}
        <a class="vpm-btn-sec ${canGuideHere ? "" : "full"}" href="${esc(mapsUrl)}" target="_blank" rel="noopener">
          🗺 Rota a pé no Maps ↗
        </a>
      </div>
    `;

    card.querySelector("#vpmCardClose").onclick = () => {
      haptic(8);
      selectedPoi = null;
      syncSelectedClass();
      renderDetailCard();
      updateRouteLine();
    };

    card.querySelector("#vpmGoRide")?.addEventListener("click", () => {
      haptic(18);
      const targetId = isPrim ? primary?.id : itemId;
      closePremiumParkMap();
      if (targetId && typeof onGoToRide === "function") {
        onGoToRide(targetId, poi);
      } else if (targetId && typeof onSelectRideOnly === "function") {
        onSelectRideOnly(targetId);
      }
    });
  }

  function syncSelectedClass() {
    poiMarkers.forEach(({ poi, el }) => {
      const sel = selectedPoi && poi.id === selectedPoi.id;
      el.classList.toggle("selected", !!sel);
      const z = sel ? 40 : isPrimaryPoi(poi) ? 35 : isBackupPoi(poi) ? 28 : poi.cat === "ride" ? 15 : 10;
      el.style.zIndex = String(z);
    });
  }

  function syncZoomLabels() {
    if (!map) return;
    const z = map.getZoom();
    overlay.classList.toggle("vpm-zoom-detail", z >= 16.4);
  }

  function syncMarkerVisibility() {
    poiMarkers.forEach(({ poi, el }) => {
      const vis = matchesFilter(poi);
      el.style.display = vis ? "" : "none";
    });
    groupMarkers.forEach(m => {
      const el = m.getElement();
      if (el) el.style.display = (filterCat === "all" || filterCat === "group") ? "" : "none";
    });
  }

  function selectPoi(poi, fly = true) {
    selectedPoi = poi;
    syncSelectedClass();
    renderDetailCard();
    updateRouteLine();
    if (fly && map && poi && Number.isFinite(poi.lat) && Number.isFinite(poi.lng)) {
      map.easeTo({
        center: [poi.lng, poi.lat],
        zoom: Math.max(map.getZoom(), 17),
        padding: { top: 130, bottom: 230, left: 24, right: 24 },
        duration: 550,
      });
    }
  }

  function fitParkBounds(L) {
    if (!map || !allPois.length) return;
    const bounds = new L.LngLatBounds();
    let count = 0;
    allPois.forEach(p => {
      if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
        bounds.extend([p.lng, p.lat]);
        count++;
      }
    });
    if (count >= 2) {
      map.fitBounds(bounds, { padding: { top: 135, bottom: selectedPoi ? 235 : 90, left: 32, right: 56 }, maxZoom: 17.2, duration: 600 });
    } else if (count === 1) {
      const p = allPois[0];
      map.easeTo({ center: [p.lng, p.lat], zoom: 16.8, duration: 500 });
    }
  }

  function fitGroupBounds() {
    if (!map || !window.maplibregl || !others.length) return;
    const L = window.maplibregl;
    const bounds = new L.LngLatBounds();
    let count = 0;
    others.forEach(m => {
      if (Number.isFinite(m.lat) && Number.isFinite(m.lng)) {
        bounds.extend([m.lng, m.lat]);
        count++;
      }
    });
    const orig = getGuidanceOrigin();
    if (orig.isRealGps) { bounds.extend([orig.lng, orig.lat]); count++; }
    if (count >= 2) {
      map.fitBounds(bounds, { padding: { top: 140, bottom: 110, left: 40, right: 60 }, maxZoom: 17.5, duration: 600 });
    } else if (count === 1) {
      const m = others[0];
      map.easeTo({ center: [m.lng, m.lat], zoom: 17.2, duration: 500 });
    }
  }

  function fitTargetAndOrigin() {
    if (!map || !window.maplibregl) return;
    const target = selectedPoi || allPois.find(isPrimaryPoi) || allPois[0];
    if (!target) return;
    const origin = getGuidanceOrigin();
    const dist = haversineMeters(origin.lat, origin.lng, target.lat, target.lng);
    if (dist > 20 && dist < 4000) {
      const bounds = new window.maplibregl.LngLatBounds();
      bounds.extend([origin.lng, origin.lat]);
      bounds.extend([target.lng, target.lat]);
      map.fitBounds(bounds, { padding: { top: 150, bottom: 250, left: 55, right: 65 }, maxZoom: 17.6, duration: 600 });
    } else {
      map.easeTo({ center: [target.lng, target.lat], zoom: 17.2, duration: 500 });
    }
  }

  function buildMarkers(L) {
    poiMarkers.forEach(m => { try { m.marker.remove(); } catch {} });
    poiMarkers = [];

    for (const poi of allPois) {
      if (!Number.isFinite(poi.lat) || !Number.isFinite(poi.lng)) continue;
      const isPrim = isPrimaryPoi(poi);
      const isBkp = isBackupPoi(poi);
      const isLL = hasActiveLL(poi);
      const tier = waitTierClass(poi);

      const el = document.createElement("button");
      el.type = "button";
      el.className = `vpm-pin cat-${poi.cat} tier-${tier}${isPrim ? " is-primary" : ""}${isBkp ? " is-backup" : ""}`;
      el.setAttribute("aria-label", poi.name);

      let badgeHtml = "";
      if (poi.cat === "ride") {
        const txt = (poi.status === "DOWN" || poi.status === "CLOSED" || poi.status === "REFURBISHMENT")
          ? "✕"
          : (Number.isFinite(poi.wait) ? `${poi.wait}m` : "—");
        const prefix = isPrim ? "★ " : isLL ? "⚡ " : isBkp ? "B " : "";
        badgeHtml = `<span class="vpm-pill">${prefix}${esc(txt)}</span>`;
      } else if (poi.cat === "food") {
        badgeHtml = `<span class="vpm-dot-ic">🍽</span>`;
      } else if (poi.cat === "show") {
        badgeHtml = `<span class="vpm-dot-ic">🎭${poi.next ? `<b>${esc(poi.next)}</b>` : ""}</span>`;
      } else {
        badgeHtml = `<span class="vpm-dot-ic">•</span>`;
      }

      el.innerHTML = `${isPrim ? `<i class="vpm-halo"></i>` : ""}${badgeHtml}<span class="vpm-lbl">${esc(shortLabel(poi.name))}</span>`;
      el.addEventListener("click", ev => {
        ev.stopPropagation();
        haptic(10);
        selectPoi(poi, true);
      });

      const marker = new L.Marker({ element: el, anchor: "center" }).setLngLat([poi.lng, poi.lat]).addTo(map);
      poiMarkers.push({ poi, el, marker });
    }

    // Group radar markers
    groupMarkers.forEach(m => { try { m.remove(); } catch {} });
    groupMarkers = [];
    for (const m of others) {
      if (!Number.isFinite(m.lat) || !Number.isFinite(m.lng)) continue;
      const el = document.createElement("div");
      el.className = "vpm-grp-pin";
      el.style.setProperty("--pc", m.color || "#38bdf8");
      el.innerHTML = `<span class="vpm-gav">${esc((m.name || "?")[0].toUpperCase())}</span><span class="vpm-gnm">${esc(m.name || "Amigo")}</span>`;
      el.title = `${m.name || "Amigo"}${m.freshness ? " · " + m.freshness : ""}`;
      const mk = new L.Marker({ element: el, anchor: "center" }).setLngLat([m.lng, m.lat]).addTo(map);
      groupMarkers.push(mk);
    }

    syncSelectedClass();
    syncMarkerVisibility();
    syncZoomLabels();
  }

  function startGpsWatch(L, centerWhenFound = false) {
    if (!navigator.geolocation) {
      if (centerWhenFound) showToast("GPS indisponível neste aparelho.");
      return;
    }
    if (gpsWatchId !== null) {
      if (centerWhenFound && userGps && map) {
        map.easeTo({ center: [userGps.lng, userGps.lat], zoom: 17.4, duration: 500 });
      }
      return;
    }
    gpsWatchId = navigator.geolocation.watchPosition(
      pos => {
        if (destroyed) return;
        const firstFix = !userGps;
        userGps = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
        renderOriginMarker(L);
        updateRouteLine();
        if (selectedPoi) renderDetailCard();
        $m("#vpmCenterGps")?.classList.add("on");
        if (centerWhenFound && firstFix && map) {
          const c = getParkCenter();
          const d = haversineMeters(userGps.lat, userGps.lng, c[0], c[1]);
          if (d <= 4000) {
            map.easeTo({ center: [userGps.lng, userGps.lat], zoom: 17.4, duration: 550 });
          } else {
            showToast("Você está fora do parque — usando referência interna para o trajeto.");
          }
        }
      },
      () => {
        if (centerWhenFound) showToast("Não foi possível ler seu GPS agora.");
      },
      { enableHighAccuracy: true, maximumAge: 6000, timeout: 12000 }
    );
  }

  // Bind HUD controls immediately so user can close even while loading
  $m("#vpmClose").onclick = () => { haptic(8); closePremiumParkMap(); };
  $m("#vpmSearchBtn").onclick = () => {
    haptic(8);
    searchOpen = !searchOpen;
    $m("#vpmSearchWrap").hidden = !searchOpen;
    if (searchOpen) $m("#vpmSearchIn").focus();
    else {
      searchQuery = "";
      $m("#vpmSearchIn").value = "";
      syncMarkerVisibility();
    }
  };
  $m("#vpmSearchIn").addEventListener("input", e => {
    searchQuery = e.target.value.trim();
    if (searchQuery && filterCat === "group") {
      filterCat = "all";
      renderFilterChips();
    }
    syncMarkerVisibility();
    if (searchQuery.length >= 2) {
      const firstHit = allPois.find(matchesFilter);
      if (firstHit) selectPoi(firstHit, true);
    }
  });
  $m("#vpmSearchClear").onclick = () => {
    searchQuery = "";
    $m("#vpmSearchIn").value = "";
    syncMarkerVisibility();
    $m("#vpmSearchIn").focus();
  };
  $m("#vpmLegendBtn").onclick = () => {
    haptic(8);
    legendOpen = !legendOpen;
    $m("#vpmLegend").hidden = !legendOpen;
    $m("#vpmLegendBtn").classList.toggle("on", legendOpen);
  };
  $m("#vpmTiltBtn").onclick = () => {
    haptic(8);
    if (!map) return;
    tilt3d = !tilt3d;
    $m("#vpmTiltBtn").textContent = tilt3d ? "3D" : "2D";
    map.easeTo({ pitch: tilt3d ? 42 : 0, duration: 400 });
  };
  $m("#vpmThemeBtn").onclick = () => {
    haptic(8);
    if (!map) return;
    darkStyle = !darkStyle;
    $m("#vpmThemeBtn").textContent = darkStyle ? "☀" : "🌙";
    map.setStyle(darkStyle ? DARK_STYLE : LIGHT_STYLE);
    map.once("style.load", () => {
      if (!destroyed) updateRouteLine();
    });
  };
  $m("#vpmCenterTarget").onclick = () => { haptic(8); fitTargetAndOrigin(); };
  $m("#vpmFitAll").onclick = () => { haptic(8); if (window.maplibregl) fitParkBounds(window.maplibregl); };
  function renderOriginPopover() {
    const pop = $m("#vpmOriginPop");
    if (!pop) return;
    if (!originMenuOpen) { pop.hidden = true; return; }
    const anchor = kbPark?.id ? PARK_GPS_ANCHORS[kbPark.id] : null;
    const lands = anchor?.lands ? Object.entries(anchor.lands) : [];
    const curOrigin = getGuidanceOrigin();
    pop.hidden = false;
    pop.innerHTML = `
      <div class="vpm-op-head">
        <b>Partir de… (modo teste)</b>
        <button type="button" id="vpmOpClose" aria-label="Fechar">✕</button>
      </div>
      <div class="vpm-op-sub">Atual: ${esc(curOrigin.label)}</div>
      <div class="vpm-op-acts">
        <button type="button" class="vpm-op-tap ${pickOriginMode ? "on" : ""}" id="vpmOpTap">📍 Tocar em um ponto no mapa</button>
        ${testOrigin ? `<button type="button" class="vpm-op-rst" id="vpmOpReset">Voltar ao padrão</button>` : ""}
      </div>
      ${lands.length ? `
        <div class="vpm-op-lands">
          ${lands.map(([nm, coords]) => `<button type="button" data-opland="${esc(nm)}" data-olat="${coords[0]}" data-olng="${coords[1]}" class="${testOrigin?.label === nm ? "on" : ""}">${esc(nm)}</button>`).join("")}
        </div>` : ""}
    `;
    pop.querySelector("#vpmOpClose").onclick = () => { originMenuOpen = false; pop.hidden = true; };
    pop.querySelector("#vpmOpTap").onclick = () => {
      haptic(10);
      pickOriginMode = true;
      originMenuOpen = false;
      pop.hidden = true;
      $m("#vpmPickOrigin")?.classList.add("on");
      showToast("Toque em qualquer ponto do mapa para definir a partida.");
    };
    pop.querySelector("#vpmOpReset")?.addEventListener("click", () => {
      haptic(10);
      testOrigin = null;
      pickOriginMode = false;
      originMenuOpen = false;
      pop.hidden = true;
      $m("#vpmPickOrigin")?.classList.remove("on");
      if (map && mapLibRef) { renderOriginMarker(mapLibRef); updateRouteLine(); renderDetailCard(); }
      showToast("Ponto de partida restaurado.");
    });
    pop.querySelectorAll("[data-opland]").forEach(b => {
      b.onclick = () => {
        haptic(12);
        const lat = Number(b.dataset.olat), lng = Number(b.dataset.olng), lbl = b.dataset.opland;
        testOrigin = { lat, lng, label: lbl };
        pickOriginMode = false;
        originMenuOpen = false;
        pop.hidden = true;
        $m("#vpmPickOrigin")?.classList.add("on");
        if (map && mapLibRef) { renderOriginMarker(mapLibRef); updateRouteLine(); renderDetailCard(); }
        showToast(`Partida definida: ${lbl}`);
      };
    });
  }

  let mapLibRef = null;
  $m("#vpmPickOrigin")?.addEventListener("click", () => {
    haptic(10);
    if (pickOriginMode) {
      pickOriginMode = false;
      $m("#vpmPickOrigin")?.classList.toggle("on", !!testOrigin);
      showToast("Seleção por toque cancelada.");
      return;
    }
    originMenuOpen = !originMenuOpen;
    renderOriginPopover();
  });

  $m("#vpmCenterGps").onclick = () => {
    haptic(8);
    if (!window.maplibregl) return;
    if (userGps && map) {
      const c = getParkCenter();
      const d = haversineMeters(userGps.lat, userGps.lng, c[0], c[1]);
      if (d <= 4000) map.easeTo({ center: [userGps.lng, userGps.lat], zoom: 17.4, duration: 500 });
      else showToast("Você está fora do parque agora — rota simulada a partir da área atual.");
    } else {
      startGpsWatch(window.maplibregl, true);
    }
  };

  // Load MapLibre + ThemeParks.wiki catalog & live data in parallel
  try {
    const [L, rawCatalog] = await Promise.all([
      loadMapLibre(),
      typeof loadParkMapData === "function" ? loadParkMapData(parkName).catch(() => null) : Promise.resolve(null),
    ]);
    if (destroyed) return;

    const merged = [];
    const seen = new Set();

    if (rawCatalog?.pois?.length) {
      fetchedAt = rawCatalog.fetchedAt || Date.now();
      dataMode = isSim ? "sim" : (rawCatalog.hasLive ? "live" : "catalog");

      for (const raw of rawCatalog.pois) {
        if (!Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) continue;
        const cat = normalizeEntityCat(raw.entityType, raw.name);
        if (cat === "other") continue; // mantém o mapa limpo: atrações, comida e shows
        const key = `${cat}:${normParkText(raw.name)}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const kbRide = cat === "ride" ? findKbRide(kbPark, raw.name) : null;
        const itemMatch = cat === "ride" ? items.find(i => normParkText(i.name) === normParkText(raw.name)) : null;
        const diningKb = cat === "food"
          ? Object.entries(kbPark?.diningSpots || {}).find(([, sp]) => normParkText(sp.name) === normParkText(raw.name))
          : null;

        let wait = Number.isFinite(raw.wait) ? raw.wait : null;
        let status = raw.status || "OPERATING";
        let waitSource = Number.isFinite(wait) ? "live" : "unknown";

        if (isSim && itemMatch) {
          wait = Number.isFinite(itemMatch.wait) ? itemMatch.wait : wait;
          status = itemMatch.status || status;
          waitSource = itemMatch.waitSource || (Number.isFinite(wait) ? "live" : "unknown");
        } else if (cat === "ride" && !Number.isFinite(wait) && status !== "DOWN" && status !== "CLOSED" && status !== "REFURBISHMENT") {
          const typ = typicalWaitForHour(kbRide, nowMin);
          if (Number.isFinite(typ)) {
            wait = typ;
            waitSource = "estimate";
          }
        }

        merged.push({
          id: raw.id || key,
          name: raw.name,
          cat,
          status,
          wait,
          waitSource,
          single: Number.isFinite(raw.single) ? raw.single : null,
          vq: !!raw.vq,
          next: raw.next || "",
          lat: raw.lat,
          lng: raw.lng,
          land: kbRide?.land || itemMatch?.land || diningKb?.[0] || "",
          indoor: !!kbRide?.indoor,
          durationMin: kbRide?.durationMin || 8,
          heightCm: Number(kbRide?.heightCm ?? itemMatch?.heightCm ?? raw.heightCm ?? 0) || 0,
          mobileOrder: !!diningKb?.[1]?.mobileOrder,
          ac: !!diningKb?.[1]?.ac,
          tip: diningKb?.[1]?.tip || "",
        });
      }
    }

    if (!merged.length) {
      allPois = buildFallbackPois(kbPark, items, nowMin);
      dataMode = "fallback";
    } else {
      allPois = merged;
    }

    const center = getParkCenter();
    map = new L.Map({
      container: $m("#vpmCanvas"),
      style: LIGHT_STYLE,
      center: [center[1], center[0]],
      zoom: 16.3,
      pitch: 42,
      bearing: -10,
      maxPitch: 65,
      attributionControl: false,
    });

    map.on("zoom", syncZoomLabels);
    mapLibRef = L;
    map.on("click", ev => {
      if (pickOriginMode && ev?.lngLat) {
        pickOriginMode = false;
        testOrigin = { lat: ev.lngLat.lat, lng: ev.lngLat.lng, label: "Ponto escolhido no mapa" };
        $m("#vpmPickOrigin")?.classList.add("on");
        renderOriginMarker(L);
        updateRouteLine();
        renderDetailCard();
        showToast("Ponto de partida atualizado no mapa.");
        return;
      }
      if (originMenuOpen) {
        originMenuOpen = false;
        const pop = $m("#vpmOriginPop");
        if (pop) pop.hidden = true;
      }
      if (selectedPoi) {
        selectedPoi = null;
        syncSelectedClass();
        renderDetailCard();
        updateRouteLine();
      }
    });

    const rideCount = allPois.filter(p => p.cat === "ride").length;
    const foodCount = allPois.filter(p => p.cat === "food").length;
    const showCount = allPois.filter(p => p.cat === "show").length;
    const modeTag = dataMode === "live" ? "Ao vivo" : dataMode === "sim" ? "Modo ensaio" : dataMode === "catalog" ? "Catálogo oficial" : "Referência local";
    $m("#vpmSub").textContent = `${modeTag} · ${rideCount} atrações · ${foodCount} comida${showCount ? ` · ${showCount} shows` : ""}`;

    renderFilterChips();

    map.on("load", () => {
      if (destroyed) return;
      $m("#vpmLoading").hidden = true;
      buildMarkers(L);
      renderOriginMarker(L);

      // Foca automaticamente na sugestão da Clara (ou no grupo, se veio por "Encontrar o grupo")
      if (filterCat === "group" && others.length) {
        fitGroupBounds();
      } else {
        const primPoi = allPois.find(isPrimaryPoi) || null;
        if (primPoi) {
          selectedPoi = primPoi;
          syncSelectedClass();
          renderDetailCard();
          updateRouteLine();
          fitTargetAndOrigin();
        } else {
          fitParkBounds(L);
        }
      }

      // Inicia GPS silenciosamente em segundo plano se o usuário já estiver no parque
      startGpsWatch(L, false);
    });

    map.on("error", () => {
      if (!destroyed) $m("#vpmLoading").hidden = true;
    });
  } catch (err) {
    console.warn("PremiumParkMap", err);
    if (!destroyed) {
      $m("#vpmLoading").innerHTML = `<span>Não foi possível carregar o mapa agora. Verifique a conexão e tente de novo.</span>`;
    }
  }
}
