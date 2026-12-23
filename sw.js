/* Roteiro — service worker: abre sem internet e pega sempre a versão nova quando há conexão */
const V = "roteiro-v13.31.9";
const API = "roteiro-api";
const CORE = ["./", "./index.html", "./app.css", "./app.js", "./money.js", "./manifest.json", "./icon-192.png", "./icon-512.png"];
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
    if (url.pathname.endsWith("version.json")) return;           // sempre direto da rede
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
