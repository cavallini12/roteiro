/* =========================================================
   VOYA PARK SESSION v19.0.0 — Cloud Continuity (Firestore)
   - 1 sessão única por grupo/dia: trips/{tripId}/parkSessions/{dayId}
   - Colaborativo por padrão + trava opcional "Só organizador edita" (leaderOnly)
   - UI Otimista (<16ms): atualiza local + grava em background no Firestore
   - Fallback offline-first via localStorage; ZERO escritas no modo ?sim=1
   ========================================================= */

export const DEFAULT_SHARED_STATE = {
  done: [],
  skip: [],
  active: true,
  pin: null,
  prevPin: null,
  land: null,
  step: "idle", // idle | going | arrived | queued
  queueStartAt: 0,
  crisis: null,
  kids: false,
  minChildHeightCm: 0,
  singleRider: true,
  lightningLanes: [], // [{ id, rideName, startMin, endMin, type: "multi"|"single", used: false }]
  leaderOnly: false,
  updatedBy: "",
  updatedByUid: "",
  updatedAction: "",
  updatedAt: 0,
};

export const DEFAULT_LOCAL_PREFS = {
  walkMode: false,
  walkMinimized: false,
  walkDark: false,
  showOnlyGroup: false,
};

function sanitizeShared(raw = {}) {
  return {
    ...DEFAULT_SHARED_STATE,
    done: Array.isArray(raw.done) ? [...new Set(raw.done.filter(Boolean))] : [],
    skip: Array.isArray(raw.skip) ? [...new Set(raw.skip.filter(Boolean))] : [],
    active: raw.active !== false,
    pin: raw.pin || null,
    prevPin: raw.prevPin || null,
    land: raw.land || null,
    step: ["idle", "going", "arrived", "queued"].includes(raw.step) ? raw.step : "idle",
    queueStartAt: Number(raw.queueStartAt) || 0,
    crisis: raw.crisis || null,
    kids: !!raw.kids,
    minChildHeightCm: Number.isFinite(Number(raw.minChildHeightCm)) && Number(raw.minChildHeightCm) > 0
      ? Math.min(200, Math.round(Number(raw.minChildHeightCm))) : 0,
    singleRider: raw.singleRider !== false,
    lightningLanes: Array.isArray(raw.lightningLanes)
      ? raw.lightningLanes
          .filter(x => x && x.id && x.rideName && Number.isFinite(x.startMin) && Number.isFinite(x.endMin))
          .map(x => ({
            id: String(x.id),
            rideName: String(x.rideName).slice(0, 80),
            startMin: Number(x.startMin),
            endMin: Number(x.endMin),
            type: x.type === "single" ? "single" : "multi",
            used: !!x.used,
          }))
      : [],
    leaderOnly: !!raw.leaderOnly,
    updatedBy: String(raw.updatedBy || ""),
    updatedByUid: String(raw.updatedByUid || ""),
    updatedAction: String(raw.updatedAction || ""),
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

export function createParkSession() {
  const listeners = new Set();
  let unsub = null;
  let ctx = null;
  let shared = { ...DEFAULT_SHARED_STATE };
  let simShared = null;
  let localPrefs = { ...DEFAULT_LOCAL_PREFS };
  let synced = false;
  let fromCache = true;
  let lastNotifiedAt = 0;

  const emit = () => listeners.forEach(fn => { try { fn(); } catch {} });

  function localPrefsKey() {
    return ctx ? `${ctx.storageKey}-local-v19` : "";
  }
  function cacheKey() {
    return ctx ? `${ctx.storageKey}-cloud-cache-v19` : "";
  }

  function loadLocalStorage() {
    if (!ctx) return;
    try {
      const p = JSON.parse(localStorage.getItem(localPrefsKey()) || "{}");
      localPrefs = { ...DEFAULT_LOCAL_PREFS, ...p };
    } catch {
      localPrefs = { ...DEFAULT_LOCAL_PREFS };
    }
    try {
      const c = JSON.parse(localStorage.getItem(cacheKey()) || localStorage.getItem(ctx.storageKey) || "{}");
      shared = sanitizeShared(c);
    } catch {
      shared = { ...DEFAULT_SHARED_STATE };
    }
  }

  function saveCache() {
    if (!ctx) return;
    try { localStorage.setItem(cacheKey(), JSON.stringify(shared)); } catch {}
  }

  function saveLocalPrefs() {
    if (!ctx) return;
    try { localStorage.setItem(localPrefsKey(), JSON.stringify(localPrefs)); } catch {}
  }

  function attach(newCtx) {
    // Avoid re-subscribing if already attached to the exact same tripId + dayId + uid
    if (
      ctx && unsub &&
      ctx.tripId === newCtx.tripId &&
      ctx.dayId === newCtx.dayId &&
      ctx.user?.uid === newCtx.user?.uid
    ) {
      ctx = { ...ctx, ...newCtx };
      return;
    }
    detach();
    ctx = newCtx;
    synced = false;
    fromCache = true;
    lastNotifiedAt = Date.now();
    loadLocalStorage();

    if (ctx?.db && ctx?.fs && ctx?.tripId && ctx?.dayId && ctx?.user) {
      const ref = ctx.fs.doc(ctx.db, "trips", ctx.tripId, "parkSessions", ctx.dayId);
      unsub = ctx.fs.onSnapshot(
        ref,
        { includeMetadataChanges: true },
        snap => {
          fromCache = !!snap.metadata?.fromCache;
          synced = !fromCache;
          if (snap.exists()) {
            const incoming = sanitizeShared(snap.data());
            const isOther = incoming.updatedByUid && incoming.updatedByUid !== ctx.user.uid;
            const isNewer = incoming.updatedAt > lastNotifiedAt;
            shared = incoming;
            saveCache();
            if (isOther && isNewer && incoming.updatedAction) {
              lastNotifiedAt = incoming.updatedAt;
              ctx.showToast?.(`☁ ${incoming.updatedBy || "Grupo"}: ${incoming.updatedAction}`);
            }
          }
          emit();
        },
        err => {
          console.warn("[Voya ParkSession]", err.code || err);
          synced = false;
          emit();
        }
      );
    }
    emit();
  }

  function detach() {
    try { unsub?.(); } catch {}
    unsub = null;
    ctx = null;
    synced = false;
    fromCache = true;
  }

  function getState(isSim = false) {
    const base = isSim ? (simShared || (simShared = sanitizeShared(shared))) : shared;
    return { ...base, ...localPrefs };
  }

  function resetSimState() {
    simShared = sanitizeShared({
      ...DEFAULT_SHARED_STATE,
      kids: shared.kids,
      singleRider: shared.singleRider,
    });
    emit();
  }

  function isOwner() {
    return !!(ctx?.user && ctx?.tripOwner && ctx.user.uid === ctx.tripOwner);
  }

  function canEdit(isSim = false) {
    if (isSim) return true;
    return !shared.leaderOnly || isOwner();
  }

  function setLocalPref(partial) {
    localPrefs = { ...localPrefs, ...partial };
    saveLocalPrefs();
    emit();
  }

  async function patchShared(partial, actionLabel = "", { isSim = false } = {}) {
    if (isSim) {
      const cur = simShared || sanitizeShared(shared);
      simShared = sanitizeShared({
        ...cur,
        ...partial,
        updatedBy: ctx?.meName || "Ensaio",
        updatedAction: actionLabel,
        updatedAt: Date.now(),
      });
      emit();
      return true;
    }

    // Only the trip owner can toggle leaderOnly
    if ("leaderOnly" in partial && !isOwner()) {
      ctx?.showToast?.("Apenas o organizador da viagem pode alterar esta trava.");
      return false;
    }
    if (!canEdit(false)) {
      ctx?.showToast?.("🔒 Sessão travada: somente o organizador pode editar agora.");
      return false;
    }

    const now = Date.now();
    const prev = { ...shared };
    shared = sanitizeShared({
      ...shared,
      ...partial,
      updatedBy: ctx?.meName || ctx?.user?.displayName?.split(" ")[0] || "Grupo",
      updatedByUid: ctx?.user?.uid || "",
      updatedAction: actionLabel || "atualizou a sessão",
      updatedAt: now,
    });
    lastNotifiedAt = now;
    saveCache();
    emit(); // UI otimista imediata (<16ms)

    if (ctx?.db && ctx?.fs && ctx?.tripId && ctx?.dayId && ctx?.user) {
      try {
        const ref = ctx.fs.doc(ctx.db, "trips", ctx.tripId, "parkSessions", ctx.dayId);
        await ctx.fs.setDoc(ref, {
          dayId: ctx.dayId,
          parkName: ctx.parkName || "",
          ...shared,
        }, { merge: true });
      } catch (err) {
        console.warn("[Voya ParkSession write]", err);
        if (err.code === "permission-denied") {
          shared = prev;
          saveCache();
          emit();
          ctx?.showToast?.("Sem permissão para salvar sessão no Firestore.");
          return false;
        }
      }
    }
    return true;
  }

  function getMeta(isSim = false) {
    const st = isSim ? (simShared || shared) : shared;
    return {
      synced: isSim ? false : synced,
      fromCache,
      isSim,
      isOwner: isOwner(),
      leaderOnly: !!st.leaderOnly,
      canEdit: canEdit(isSim),
      updatedBy: st.updatedBy || "",
      updatedAction: st.updatedAction || "",
      updatedAt: st.updatedAt || 0,
    };
  }

  return {
    attach,
    detach,
    getState,
    resetSimState,
    setLocalPref,
    patchShared,
    canEdit,
    isOwner,
    getMeta,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
