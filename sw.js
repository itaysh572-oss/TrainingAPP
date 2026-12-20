// Offline cache. Bump VERSION whenever files change so phones pick up the update.
const VERSION = 'lifts-v35';
const FILES = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/core.js', 'js/program.js', 'js/store.js', 'js/insights.js', 'js/version.js', 'changelog.json', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // The changelog always comes from the network when it can, so Check for updates sees the newest one.
  if (new URL(e.request.url).pathname.endsWith('/changelog.json')) {
    e.respondWith(caches.open(VERSION).then(c => fetch(e.request, { cache: 'no-store' }).then(r => { if (r.ok) c.put('changelog.json', r.clone()); return r; }).catch(() => c.match('changelog.json'))));
    return;
  }
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
