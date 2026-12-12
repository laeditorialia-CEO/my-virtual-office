const CACHE_NAME = "mvo-shell-v59";
const CORE_FILES = ["./", "./index.html", "./trading/", "./manifest.webmanifest", "./icon.svg"];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_FILES).then(() => cache.addAll(["./backend-adapter.js?v=mvo26", "./owner-panel.js?v=21", "./metricool-connect.js?v=4"])) )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("mvo-shell-") && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Trading scanner snapshots are live data: never retain one cache entry per refresh or serve a stale snapshot.
  if (url.pathname.endsWith("/trading/data/opportunities.json")) {
    event.respondWith(fetch(request, {cache:"no-store"}));
    return;
  }

  // Navigation: prefer the newest deployed page; use the cached shell offline.
  if (request.mode === "navigate") {
    const tradingRoute = url.pathname.endsWith("/trading/") || url.pathname.endsWith("/trading");
    const offlineFallback = tradingRoute ? "./trading/" : "./index.html";
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const exact = await caches.match(request);
          if (exact) return exact;
          const fallback = await caches.match(offlineFallback);
          if (fallback) return fallback;
          if (tradingRoute) return new Response("Trading Intelligence no está disponible sin conexión en este dispositivo todavía.", {status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
          return caches.match("./index.html");
        })
    );
    return;
  }

  // Static app assets: cache first, then network and update the cache.
  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }))
  );
});
