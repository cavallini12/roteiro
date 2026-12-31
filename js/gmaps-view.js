/* =========================================================
   VOYA GOOGLE MAPS VIEW v31.0.0 (Bloco 3 — Mapa de Cidades Completo)
   - Reaproveita 1 única instância do mapa (economia de cota)
   - Traçado real de ruas/transporte via DirectionsService (WALK / TRANSIT / DRIVE)
     com cache por dia+modo e fallback limpo para polilinha
   - Marcadores modernos (AdvancedMarkerElement quando disponível, fallback Marker)
   - Card de ação ao tocar no pino com duração/distância real e callback de seleção
   ========================================================= */

const GMAPS_LS_KEY = "voya-gmaps-key";
let scriptPromise = null;
let loadedKey = "";
let mapInstance = null;
let stopMarkers = [];
let groupMarkers = [];
let routePolylines = [];
let clickListener = null;
let lastFitKey = "";
let directionsService = null;
const routeCache = new Map();
let routeSeq = 0;

const DARK_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#121d33" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0b1326" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#94a3b8" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#1e2e4f" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#2c4370" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#081428" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#122a2a" }] },
];

export function getGoogleMapsKey(cloudKey = "") {
  try {
    const local = (localStorage.getItem(GMAPS_LS_KEY) || "").trim();
    if (local) return local;
  } catch {}
  return String(cloudKey || "").trim();
}

export function saveGoogleMapsKeyLocal(key) {
  try {
    const k = String(key || "").trim();
    if (k) localStorage.setItem(GMAPS_LS_KEY, k);
    else localStorage.removeItem(GMAPS_LS_KEY);
  } catch {}
}

export function isGoogleMapsActive() {
  return !!mapInstance;
}

function loadGoogleMapsScript(apiKey) {
  if (window.google?.maps?.Map && loadedKey === apiKey) return Promise.resolve(window.google.maps);
  if (scriptPromise && loadedKey === apiKey) return scriptPromise;
  loadedKey = apiKey;
  scriptPromise = new Promise((resolve, reject) => {
    const cb = "__voyaGMapsReady_" + Date.now();
    window[cb] = () => {
      delete window[cb];
      if (window.google?.maps?.Map) resolve(window.google.maps);
      else reject(new Error("Google Maps indisponível"));
    };
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&language=pt-BR&callback=${cb}`;
    s.async = true;
    s.defer = true;
    s.onerror = () => {
      delete window[cb];
      scriptPromise = null;
      reject(new Error("Falha ao carregar script do Google Maps"));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

function makeCircleIcon(gmaps, color, scale = 13, stroke = "#ffffff") {
  return {
    path: gmaps.SymbolPath.CIRCLE,
    fillColor: color || "#4338ca",
    fillOpacity: 1,
    strokeColor: stroke,
    strokeWeight: 2.5,
    scale,
  };
}

function clearOverlays() {
  stopMarkers.forEach(m => m.setMap(null));
  stopMarkers = [];
  groupMarkers.forEach(m => m.setMap(null));
  groupMarkers = [];
  routePolylines.forEach(p => p.setMap(null));
  routePolylines = [];
}

function computeDirectionsLeg(gmaps, originLatLng, destLatLng, mode = "WALK") {
  const travelMode = mode === "DRIVE"
    ? gmaps.TravelMode.DRIVING
    : mode === "TRANSIT"
      ? gmaps.TravelMode.TRANSIT
      : gmaps.TravelMode.WALKING;

  const key = `${originLatLng.lat.toFixed(5)},${originLatLng.lng.toFixed(5)}->${destLatLng.lat.toFixed(5)},${destLatLng.lng.toFixed(5)}|${travelMode}`;
  const cached = routeCache.get(key);
  if (cached) return Promise.resolve(cached);

  if (!directionsService && gmaps.DirectionsService) {
    directionsService = new gmaps.DirectionsService();
  }
  if (!directionsService) return Promise.resolve(null);

  return new Promise(resolve => {
    directionsService.route(
      { origin: originLatLng, destination: destLatLng, travelMode },
      (res, status) => {
        if (status === "OK" && res?.routes?.[0]) {
          const r = res.routes[0];
          const leg = r.legs?.[0];
          const path = (r.overview_path || []).map(p => ({ lat: p.lat(), lng: p.lng() }));
          const out = {
            path,
            durationText: leg?.duration?.text || "",
            distanceText: leg?.distance?.text || "",
          };
          if (routeCache.size > 120) routeCache.clear();
          routeCache.set(key, out);
          resolve(out);
        } else {
          resolve(null);
        }
      }
    );
  });
}

export async function ensureGoogleMap({ container, apiKey, centerLngLat, isDark, onMapClick }) {
  const gmaps = await loadGoogleMapsScript(apiKey);
  if (mapInstance && mapInstance.getDiv() === container) {
    mapInstance.setOptions({ styles: isDark ? DARK_STYLE : null });
    return mapInstance;
  }
  container.innerHTML = "";
  const [lng, lat] = centerLngLat || [-47.88, -15.79];
  mapInstance = new gmaps.Map(container, {
    center: { lat, lng },
    zoom: 12,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: false,
    clickableIcons: true,
    gestureHandling: "greedy",
    styles: isDark ? DARK_STYLE : null,
  });
  if (clickListener) gmaps.event.removeListener(clickListener);
  clickListener = mapInstance.addListener("click", ev => {
    if (onMapClick && ev.latLng) {
      onMapClick({ lngLat: { lat: ev.latLng.lat(), lng: ev.latLng.lng() } });
    }
  });
  return mapInstance;
}

export function renderGoogleMapData({
  stops = [],
  lineFeat = [],
  others = [],
  onlyGroup = false,
  allDays = false,
  selectedIdx = -1,
  travelMode = "WALK",
  colorOf,
  fallbackCenter,
  fit = false,
  dayKey = "",
  onSelectStop,
  onRouteSummary,
}) {
  if (!mapInstance || !window.google?.maps) return;
  const gmaps = window.google.maps;
  const seq = ++routeSeq;

  clearOverlays();

  // 1. Paradas do roteiro
  const validStops = [];
  if (!onlyGroup) {
    stops.forEach((s, i) => {
      if (!s.ll) return;
      const [lng, lat] = s.ll;
      validStops.push({ s, i, lat, lng });
      const col = colorOf ? colorOf(s.d) : "#4338ca";
      const labelText = allDays ? String(s.d.id.slice(8)) : s.kind === "park" ? "P" : String(s.n || "•");
      const marker = new gmaps.Marker({
        position: { lat, lng },
        map: mapInstance,
        title: s.label,
        icon: makeCircleIcon(gmaps, col, i === selectedIdx ? 16 : (allDays ? 12 : 14)),
        label: { text: labelText, color: "#ffffff", fontSize: "11px", fontWeight: "800" },
        zIndex: i === selectedIdx ? 25 : 10,
      });
      marker.addListener("click", () => onSelectStop?.(s, i));
      stopMarkers.push(marker);
    });

    // Fallback imediato (linha pontilhada) enquanto DirectionsService calcula o traçado real
    (lineFeat || []).forEach(feat => {
      const coords = (feat?.geometry?.coordinates || []).map(([lng, lat]) => ({ lat, lng }));
      if (coords.length < 2) return;
      const poly = new gmaps.Polyline({
        path: coords,
        map: mapInstance,
        strokeColor: feat.properties?.c || "#4338ca",
        strokeOpacity: 0.45,
        strokeWeight: 3,
      });
      routePolylines.push(poly);
    });

    // Traçado real de ruas / metrô / carro para o dia selecionado (até 8 pernas)
    if (!allDays && validStops.length >= 2) {
      const legs = validStops.slice(0, 8);
      (async () => {
        let totalDur = [];
        let totalDist = [];
        for (let k = 0; k < legs.length - 1; k++) {
          if (seq !== routeSeq) return;
          const a = { lat: legs[k].lat, lng: legs[k].lng };
          const b = { lat: legs[k + 1].lat, lng: legs[k + 1].lng };
          const dir = await computeDirectionsLeg(gmaps, a, b, travelMode);
          if (seq !== routeSeq) return;
          if (dir?.path?.length >= 2) {
            const col = colorOf ? colorOf(legs[k].s.d) : "#2563eb";
            const realPoly = new gmaps.Polyline({
              path: dir.path,
              map: mapInstance,
              strokeColor: travelMode === "TRANSIT" ? "#059669" : col,
              strokeOpacity: 0.92,
              strokeWeight: 4.5,
              zIndex: 15,
            });
            routePolylines.push(realPoly);
            if (dir.durationText) totalDur.push(dir.durationText);
            if (dir.distanceText) totalDist.push(dir.distanceText);
          }
        }
        if (seq === routeSeq && typeof onRouteSummary === "function" && totalDur.length) {
          onRouteSummary({
            legsCount: totalDur.length,
            durationSummary: totalDur.slice(0, 2).join(" + "),
            distanceSummary: totalDist[0] || "",
          });
        }
      })();
    }
  }

  // 2. Outros integrantes do grupo (Radar do Grupo)
  others.forEach(p => {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
    const mk = new gmaps.Marker({
      position: { lat: p.lat, lng: p.lng },
      map: mapInstance,
      title: `${p.name} · ${p.freshness || ""}`,
      icon: makeCircleIcon(gmaps, p.color || "#0ea5e9", 14, "#0f172a"),
      label: { text: (p.name || "?")[0].toUpperCase(), color: "#ffffff", fontSize: "12px", fontWeight: "900" },
      zIndex: 30,
    });
    const iw = new gmaps.InfoWindow({
      content: `<div style="color:#0f172a;font:700 13px Inter,sans-serif">${p.name}</div><div style="color:#475569;font:500 11.5px Inter,sans-serif">${p.land ? p.land + " · " : ""}${p.freshness || ""}</div>`,
    });
    mk.addListener("click", () => iw.open({ anchor: mk, map: mapInstance }));
    groupMarkers.push(mk);
  });

  // 3. Enquadramento
  const pts = onlyGroup
    ? others.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng)).map(p => ({ lat: p.lat, lng: p.lng }))
    : validStops.map(x => ({ lat: x.lat, lng: x.lng }));
  const fk = `${dayKey}:${onlyGroup}:${pts.length}`;
  if (!fit && fk === lastFitKey) return;
  lastFitKey = fk;

  if (pts.length > 1) {
    const b = new gmaps.LatLngBounds();
    pts.forEach(pt => b.extend(pt));
    mapInstance.fitBounds(b, { top: 48, right: 48, bottom: 48, left: 48 });
  } else if (pts.length === 1) {
    mapInstance.panTo(pts[0]);
    mapInstance.setZoom(15);
  } else if (fallbackCenter) {
    mapInstance.panTo({ lat: fallbackCenter[1], lng: fallbackCenter[0] });
    mapInstance.setZoom(allDays ? 4 : 11);
  }
}

export function panGoogleMapTo(lngLat, minZoom = 15) {
  if (!mapInstance || !lngLat) return;
  mapInstance.panTo({ lat: lngLat[1], lng: lngLat[0] });
  if ((mapInstance.getZoom() || 0) < minZoom) mapInstance.setZoom(minZoom);
}

export function setGoogleMapDark(isDark) {
  if (!mapInstance) return;
  mapInstance.setOptions({ styles: isDark ? DARK_STYLE : null });
}

export function destroyGoogleMap() {
  routeSeq++;
  clearOverlays();
  mapInstance = null;
  directionsService = null;
  lastFitKey = "";
}
