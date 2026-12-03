/* Roteiro EUA 2027 — service worker (permite abrir o app sem internet) */
const V = "roteiro-v8";
const API = V + "-api";
const CORE = ["./", "./index.html", "./manifest.json", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(V).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== V && k !== API).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Arquivos do próprio site: tenta a rede (pega a versão nova); sem internet, usa a cópia salva
  if (url.origin === self.location.origin) {
    e.respondWith(
      fetch(req).then(r => {
        if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put(req, cp)); }
        return r;
      }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match("./index.html")))
    );
    return;
  }
  // Bibliotecas do Firebase: guarda uma cópia (não mudam)
  if (url.hostname === "www.gstatic.com") {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      const cp = res.clone(); caches.open(V).then(c => c.put(req, cp)); return res;
    })));
    return;
  }
  // Clima: rede primeiro; sem internet, a última resposta salva
  if (url.hostname.endsWith("open-meteo.com")) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const cp = res.clone(); caches.open(API).then(c => c.put(req, cp)); }
      return res;
    }).catch(() => caches.match(req)));
  }
  // Demais (Firestore, filas ao vivo): passam direto
});
