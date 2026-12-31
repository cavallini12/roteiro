/* Roteiro / Voya v31.8.0 — service worker: offline-first + no-store + safe MIME fallback */
const V = "roteiro-v31.8.0";
const API = "roteiro-api";
const CORE = [
  "./",
  "./index.html",
  "./styles/tokens.css",
  "./app.css",
  "./styles/voya-v28.css",
  "./app.js",
  "./money.js",
  "./js/park-engine.js",
  "./js/park-rag.js",
  "./js/group-presence.js",
  "./js/live-sim.js",
  "./js/park-session.js",
  "./js/park-quiz.js",
  "./js/transit-card.js",
  "./js/gmaps-view.js",
  "./js/explore-hub.js",
  "./js/city-live.js",
  "./js/flight-monitor.js",
  "./js/day-route.js",
  "./js/trends-feed.js",
  "./js/onboarding-tour.js",
  "./js/ig-clipboard.js",
  "./js/park-map.js",
  "./js/park-live.js",
  "./js/mapa-v18.js",
  "./data/park-rag-kb.json",
  "./data/trends-feed.json",
  "./assets/map-ioa.jpg",
  "./assets/map-mk.jpg",
  "./assets/map-ioa.svg",
  "./assets/map-mk.svg",
  "./Voya_Park_Simulator_v2.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./assets/voya-logo.svg",
  "./assets/voya-icon.svg"
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(CORE.map(u => c.add(new Request(u, { cache:"reload" })).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("roteiro-v") && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.endsWith("version.json")) return;
    e.respondWith(
      fetch(req, { cache:"no-store" }).then(r => {
        if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put(req, cp)); }
        return r;
      }).catch(() => caches.match(req, { ignoreSearch:true }).then(r => r || (req.mode === "navigate" ? caches.match("./index.html") : Response.error())))
    );
    return;
  }
  if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => { const cp = res.clone(); caches.open(V).then(c => c.put(req, cp)); return res; })));
    return;
  }
  if (url.hostname.endsWith("open-meteo.com")) {
    e.respondWith(fetch(req).then(res => { if (res.ok) { const cp = res.clone(); caches.open(API).then(c => c.put(req, cp)); } return res; }).catch(() => caches.match(req)));
  }
});
