// Network first for the app's own files, so updates arrive at once; the cache makes it open offline.
const CACHE = 'chess-review-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('chess-review-') && x !== CACHE).map(x => caches.delete(x)))).then(() => clients.claim())))
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return
  if (e.request.url.endsWith('/stockfish-19-single.wasm')) return // the app stores this one itself
  e.respondWith((async () => {
    const cache = await caches.open(CACHE)
    // The engine is large and its file name carries the version.
    if (e.request.url.includes('/vendor/stockfish/')) { const hit = await cache.match(e.request); if (hit) return hit }
    try { const r = await fetch(e.request, { cache: 'no-cache' }); if (r.ok) e.waitUntil(cache.put(e.request, r.clone())); return r }
    catch (err) { const hit = await cache.match(e.request, { ignoreSearch: true }); if (hit) return hit; throw err }
  })())
})
