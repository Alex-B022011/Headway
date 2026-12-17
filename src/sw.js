const APP = "headway-__VERSION__", TILES = "headway-tiles-1", FILES = __FILES__, MAX_TILES = 900;

self.addEventListener("install", (e) => e.waitUntil(caches.open(APP).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("headway-") && k !== APP && k !== TILES).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== "GET") return;
  if (url.hostname === "tiles.openfreemap.org") return e.respondWith(url.pathname.endsWith(".pbf") ? tile(request) : newest(request));
  if (url.origin !== location.origin) return;
  if (request.mode === "navigate") return e.respondWith(fetch(request).catch(() => caches.match("./", { ignoreVary: true })));
  e.respondWith(caches.match(request, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(request)));
});
/** The tile index changes weekly, so prefer the network and keep the last copy for underground. */
async function newest(request) {
  const cache = await caches.open(TILES);
  try { const res = await fetch(request); if (res.ok) await cache.put(request, res.clone()); return res; }
  catch (err) { const hit = await cache.match(request); if (hit) return hit; throw err; }
}
async function tile(request) {
  const cache = await caches.open(TILES), hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    await cache.put(request, res.clone());
    const keys = await cache.keys();
    if (keys.length > MAX_TILES) await Promise.all(keys.slice(0, 100).map((k) => cache.delete(k)));
  }
  return res;
}
