// Keeps a copy of the app on the phone so it opens with no signal.
// Do not edit VERSION or FILES by hand. Run `node release.mjs` before publishing.
const VERSION = 'land-map-16';
const FILES = {
  "index.html": "44b2bf9aed6c5c780b0a1332525a49a4807ddc3aeb86a0d76df2ab2ee1054e36",
  "style.css": "3e8a58743297922885c016515b91b3a41111182e770bca583b64a06050c94efc",
  "rescue.js": "8a6df86313fb8c3edcd1c22903ecf6be570ae9c21b8e5445289e35b868582fc4",
  "app.js": "e8ae028ec86059b96fe2b825af9e8395bff091904ab27b6d8c07e96591861870",
  "config.js": "e5c0d708e1bd0b48d0bc59aecda5a7159f2ea8f8efec0ca9f81b6fd97d502330",
  "states.js": "24ea066dbffcfbda59f426ec11141b465a8309ed30b23a174892b7c9be7ec422",
  "outlines.js": "ae21febd6b9539e4dda0d58df92c610dffc56c6926f6eae930e72ec731319e41",
  "towns.js": "57fb1a9f1979e164ce6245727302964ee29f353a969bc28aa92d3f0fd25e1b43",
  "streets.js": "f655432d8133928dbb9c5f9c4ef5a1eed7e88e9e401d9ebd07df71f3f459b893",
  "search.js": "4fcfc9a94570f02a3da47139c4310f67f4f05d4005c86f230fa341f0efb07c93",
  "share.js": "bfb2dc636a1820414c3884ccdc2604b0183c8bd4c7a02b61c5ef53ebba74cbc6",
  "forage.js": "7a744dae101c8b990c93707bea7b24352e4060fb5ba3932a7d760c6b242a8971",
  "seasons.js": "4256c1eb601a316fbf1345a8c60d2d4ddbd51e1ed02520947e11e9ec6658273d",
  "sugar.js": "75f66c30ac896f79a8a9eb855b91e701fe486c1f63cc0dc7e927bff37db32e66",
  "land.js": "62e44433451205069d821a015506b0829b4593f887b873fdbdccfa902de134b3",
  "geo.js": "462c27efb6f5fad802dfba27cc2391a4ba36c22fa0ddeed009c46c1411ac5410",
  "db.js": "185fba408b6fab30bfc0bc261892167ec409c9513d060bbf3d916a5bfc17c3ec",
  "files.js": "e51fe6df2c1e74cba9f3629673663dac215eae19b5dc6ce797695692c9eca8c8",
  "manifest.webmanifest": "017db00e2516db31fec5889be30fc6b4f6c06f3afa6084854a02879fb57362be",
  "vendor/leaflet.js": "db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a",
  "vendor/leaflet.css": "a7837102824184820dfa198d1ebcd109ff6d0ff9a2672a074b9a1b4d147d04c6",
  "icons/icon-192.png": "5acd112fb537d752c3d31e59e542651aa2f38b134af8866faeb0f158fc09dfad",
  "icons/icon-512.png": "fc1c2f712a3cb277e57d4df2337ff921cd77216a7231c8d8478ab71413f5ac04"
};
const print = async r => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
// Install all of the new version or none of it. If a file is missing, damaged or still the old one,
// the phone keeps the version it has and tries again next time.
async function install() {
  const got = await Promise.all(Object.entries(FILES).map(async ([f, want]) => {
    const r = await fetch(f, { cache: 'reload' });
    if (!r.ok || await print(r.clone()) !== want) throw new Error(`${f} is not ready`);
    return [f, r];
  }));
  const c = await caches.open(VERSION);
  for (const [f, r] of got) { if (f === 'index.html') await c.put('./', r.clone()); await c.put(f, r); }
  return self.skipWaiting();
}
self.addEventListener('install', e => e.waitUntil(install()));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('land-map-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
