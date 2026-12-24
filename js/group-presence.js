/* =========================================================
   VOYA GROUP PRESENCE v18.0.0 — Radar do Grupo no Mapa
   - Opt-in por dia (desligado por padrão)
   - Throttle econômico: grava só se andou >= 25m OU passou >= 60s com tela aberta
   - Exibe SOMENTE os outros integrantes (uid !== user.uid), expirando em 60 min
   - Suporta modo ensaio (?sim=1) com integrantes fictícios sem tocar no Firestore
   ========================================================= */

export const PARK_GPS_ANCHORS = {
  mk: {
    center: [28.4188, -81.5812],
    lands: {
      "Main Street": [28.4177, -81.5812],
      "Adventureland": [28.4185, -81.5842],
      "Frontierland": [28.4197, -81.5844],
      "Liberty Square": [28.4201, -81.5825],
      "Fantasyland": [28.4209, -81.5806],
      "Tomorrowland": [28.4189, -81.5784],
    },
  },
  ioa: {
    center: [28.4718, -81.4712],
    lands: {
      "Port of Entry": [28.4701, -81.4728],
      "Marvel": [28.4714, -81.4737],
      "Toon Lagoon": [28.4728, -81.4735],
      "Jurassic Park": [28.4735, -81.4714],
      "Hogsmeade": [28.4726, -81.4686],
      "Seuss Landing": [28.4706, -81.4702],
    },
  },
  epic: {
    center: [28.4408, -81.4480],
    lands: {
      "Celestial Park": [28.4408, -81.4480],
      "Super Nintendo World": [28.4398, -81.4465],
      "Ministry of Magic": [28.4422, -81.4470],
      "Dark Universe": [28.4421, -81.4498],
      "Isle of Berk": [28.4396, -81.4496],
    },
  },
  epc: {
    center: [28.3747, -81.5494],
    lands: {
      "World Celebration": [28.3747, -81.5494],
      "World Discovery": [28.3740, -81.5471],
      "World Nature": [28.3740, -81.5517],
      "World Showcase": [28.3694, -81.5494],
    },
  },
  hs: {
    center: [28.3575, -81.5583],
    lands: {
      "Hollywood Blvd": [28.3579, -81.5594],
      "Sunset Boulevard": [28.3596, -81.5597],
      "Echo Lake": [28.3569, -81.5586],
      "Toy Story Land": [28.3558, -81.5612],
      "Galaxy’s Edge": [28.3547, -81.5616],
    },
  },
  ak: {
    center: [28.3597, -81.5913],
    lands: {
      "Discovery Island": [28.3576, -81.5906],
      "Pandora": [28.3563, -81.5937],
      "Africa": [28.3612, -81.5931],
      "Asia": [28.3607, -81.5880],
    },
  },
  usf: {
    center: [28.4750, -81.4665],
    lands: {
      "Minion Land": [28.4737, -81.4675],
      "New York": [28.4753, -81.4680],
      "San Francisco": [28.4765, -81.4673],
      "Diagon Alley": [28.4783, -81.4658],
      "World Expo": [28.4766, -81.4648],
      "Hollywood": [28.4743, -81.4656],
    },
  },
};

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const rad = x => x * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function nearestLandForCoords(parkId, lat, lng) {
  const anchor = PARK_GPS_ANCHORS[parkId];
  if (!anchor || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best = null, bestD = Infinity;
  for (const [land, [aLat, aLng]] of Object.entries(anchor.lands)) {
    const d = haversineMeters(lat, lng, aLat, aLng);
    if (d < bestD) { bestD = d; best = land; }
  }
  return bestD < 2500 ? { land: best, meters: Math.round(bestD) } : null;
}

export function freshnessLabel(ts) {
  if (!ts) return "sem horário";
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 1) return "agora";
  if (mins === 1) return "há 1 min";
  if (mins <= 10) return `há ${mins} min`;
  return `há ${mins} min · última posição`;
}

export function createGroupPresence() {
  const listeners = new Set();
  let unsub = null, watchId = null;
  let ctx = null; // { db, fs, tripId, user, meId, people, todayId, showToast }
  let rawDocs = [];
  let sharing = false;
  let lastWriteAt = 0, lastLat = null, lastLng = null;

  const prefKey = () => ctx ? `voya-share-pos-${ctx.user?.uid}-${ctx.tripId}-${ctx.todayId()}` : "";
  const emit = () => listeners.forEach(fn => { try { fn(); } catch {} });

  function getOthers({ parkId = null, maxAgeMs = 60 * 60 * 1000 } = {}) {
    if (!ctx?.user) return [];
    const now = Date.now(), today = ctx.todayId();
    const myUid = ctx.user.uid;
    return rawDocs
      .filter(d =>
        d && d.active !== false &&
        d.uid && d.uid !== myUid &&
        (!d.day || d.day === today) &&
        Number.isFinite(d.lat) && Number.isFinite(d.lng) &&
        (now - (d.updatedAt || 0)) <= maxAgeMs
      )
      .map(d => {
        const person = (ctx.people() || []).find(p => p.uid === d.uid || p.id === d.pid);
        const near = parkId ? nearestLandForCoords(parkId, d.lat, d.lng) : null;
        return {
          uid: d.uid,
          name: person?.name || d.name || "Viajante",
          color: person?.color || d.color || "#38bdf8",
          lat: d.lat,
          lng: d.lng,
          accuracy: d.accuracy || null,
          land: near?.land || d.land || null,
          updatedAt: d.updatedAt || now,
          freshness: freshnessLabel(d.updatedAt),
          simulated: false,
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function publishPosition(coords, { force = false, parkId = null } = {}) {
    if (!ctx?.user || !ctx.tripId || !navigator.onLine) return false;
    const now = Date.now();
    const lat = +coords.latitude.toFixed(6), lng = +coords.longitude.toFixed(6);
    const moved = (lastLat !== null && lastLng !== null) ? haversineMeters(lastLat, lastLng, lat, lng) : Infinity;
    const elapsed = now - lastWriteAt;
    if (!force && moved < 25 && elapsed < 60000) return false;
    if (force && elapsed < 5000) return false;

    const meP = (ctx.people() || []).find(p => p.uid === ctx.user.uid);
    const near = parkId ? nearestLandForCoords(parkId, lat, lng) : null;
    lastWriteAt = now; lastLat = lat; lastLng = lng;
    try {
      const ref = ctx.fs.doc(ctx.db, "trips", ctx.tripId, "presence", ctx.user.uid);
      await ctx.fs.setDoc(ref, {
        uid: ctx.user.uid,
        pid: meP?.id || "",
        name: meP?.name || ctx.user.displayName?.split(" ")[0] || "Viajante",
        color: meP?.color || "#2563eb",
        lat, lng,
        accuracy: Math.round(coords.accuracy || 0),
        land: near?.land || "",
        day: ctx.todayId(),
        active: true,
        updatedAt: now,
      }, { merge: true });
      emit();
      return true;
    } catch (err) {
      console.warn("[Voya Presence]", err);
      return false;
    }
  }

  function startWatch(parkId = null) {
    if (!navigator.geolocation || watchId !== null) return;
    watchId = navigator.geolocation.watchPosition(
      pos => {
        if (!document.hidden && sharing) publishPosition(pos.coords, { force: false, parkId });
      },
      err => {
        console.warn("[Voya Presence GPS]", err.code);
        if (err.code === 1) {
          ctx?.showToast?.("Permissão de localização negada no navegador.");
          setSharing(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 15000 }
    );
  }

  function stopWatch() {
    if (watchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
  }

  async function setSharing(on, parkId = null) {
    sharing = !!on;
    try { localStorage.setItem(prefKey(), sharing ? "1" : "0"); } catch {}
    if (sharing) {
      if (!navigator.geolocation) {
        sharing = false;
        ctx?.showToast?.("GPS indisponível neste aparelho.");
        emit();
        return false;
      }
      startWatch(parkId);
      navigator.geolocation.getCurrentPosition(
        pos => publishPosition(pos.coords, { force: true, parkId }),
        () => {},
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 10000 }
      );
      ctx?.showToast?.("Posição compartilhada com o grupo hoje ✓");
    } else {
      stopWatch();
      if (ctx?.user && ctx.tripId && navigator.onLine) {
        const ref = ctx.fs.doc(ctx.db, "trips", ctx.tripId, "presence", ctx.user.uid);
        ctx.fs.setDoc(ref, { active: false, updatedAt: Date.now() }, { merge: true }).catch(() => {});
      }
      ctx?.showToast?.("Compartilhamento de posição pausado");
    }
    emit();
    return sharing;
  }

  function refreshNow(parkId = null) {
    if (!navigator.geolocation) {
      ctx?.showToast?.("GPS indisponível neste aparelho.");
      return;
    }
    if (!sharing) {
      setSharing(true, parkId);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const ok = await publishPosition(pos.coords, { force: true, parkId });
        ctx?.showToast?.(ok ? "Sua posição foi atualizada ✓" : "Posição já está atualizada");
      },
      () => ctx?.showToast?.("Não foi possível ler seu GPS agora."),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );
  }

  function attach(newCtx) {
    detach();
    ctx = newCtx;
    if (!ctx?.tripId || !ctx?.user) return;
    try { sharing = localStorage.getItem(prefKey()) === "1"; } catch { sharing = false; }
    const col = ctx.fs.collection(ctx.db, "trips", ctx.tripId, "presence");
    unsub = ctx.fs.onSnapshot(col, snap => {
      rawDocs = snap.docs.map(d => d.data());
      emit();
    }, err => console.warn("[Voya Presence sub]", err.code || err));
    if (sharing) startWatch();
    emit();
  }

  function detach() {
    stopWatch();
    try { unsub?.(); } catch {}
    unsub = null;
    rawDocs = [];
    sharing = false;
    lastWriteAt = 0; lastLat = null; lastLng = null;
    ctx = null;
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopWatch();
    else if (sharing && ctx?.user) startWatch();
  });

  return {
    attach,
    detach,
    getOthers,
    isSharing: () => sharing,
    setSharing,
    refreshNow,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
