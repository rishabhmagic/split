/* The app opens offline from this cache; group data always comes from the server when online. */
const CACHE = 'split-v1';
const SHELL = ['./', 'app.js', 'money.js', 'app.css', 'tokens.css', 'base.css', 'fonts/public-sans.css', 'manifest.webmanifest', 'icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); } return r; }).catch(async () => await caches.match(e.request) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
