const cacheName = "threadgraph-shell-v1";
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    u.origin !== location.origin ||
    u.pathname.startsWith("/api/") ||
    u.pathname.startsWith("/photos/")
  )
    return;
  e.respondWith(
    fetch(e.request)
      .then(async (r) => {
        if (r.ok) {
          const c = await caches.open(cacheName);
          await c.put(e.request, r.clone());
        }
        return r;
      })
      .catch(async () => (await caches.match(e.request)) || Response.error()),
  );
});
