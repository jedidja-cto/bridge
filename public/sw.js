const CACHE = "bridge-sync-v1";
const SHELL = ["/", "/manifest.webmanifest"];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request).then((response) => {
    const path = new URL(request.url).pathname;
    if (response.ok && (request.mode === "navigate" || SHELL.includes(path) || path.startsWith("/_next/static/"))) {
      const copy = response.clone();
      void caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  }).catch(async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    return request.mode === "navigate" ? (await caches.match("/")) || Response.error() : Response.error();
  }));
});
async function requestSync() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) client.postMessage({ type: "bridge:sync-request" });
}
self.addEventListener("sync", (event) => { if (event.tag === "bridge-sync") event.waitUntil(requestSync()); });
self.addEventListener("message", (event) => { if (event.data?.type === "bridge:sync-request") void requestSync(); });
