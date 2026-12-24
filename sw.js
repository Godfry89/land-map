// Keeps a copy of the app on the phone so it opens with no signal.
// Change VERSION whenever any app file changes, or phones keep the old one.
const VERSION = 'land-map-10';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'config.js', 'states.js', 'outlines.js', 'search.js', 'share.js', 'forage.js', 'seasons.js', 'sugar.js', 'geo.js', 'db.js', 'files.js', 'manifest.webmanifest',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('land-map-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
