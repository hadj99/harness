// Keeps the app opening offline, so on-device models work without a connection.
const CACHE = "harness-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  const save = (res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  };
  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(save)));
  } else {
    e.respondWith(fetch(e.request).then(save).catch(() => caches.match(e.request).then((hit) => hit || Response.error())));
  }
});
// Warm the cache with the files needed to run offline.
self.addEventListener("message", (e) => {
  if (Array.isArray(e.data)) caches.open(CACHE).then((c) => Promise.allSettled(e.data.map((u) => c.add(u))));
});
