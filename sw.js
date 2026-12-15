/* Service worker: keeps the app shell available offline and caches map tiles
   the user has already viewed (no bulk tile downloading, per the OSM tile policy). */
const SHELL = 'hpm-shell-v19';
const TILES = 'hpm-tiles-v3';
const MAX_TILES = 3000;
const SHELL_FILES = [
  './', 'index.html', 'css/app.css', 'js/i18n.js', 'js/offline.js', 'js/backend.js', 'js/ml-model.js', 'js/ml.js', 'js/roads.js', 'js/cv-model.js', 'js/cv.js', 'js/app.js', 'icon.svg', 'manifest.webmanifest',
  // Leaflet is kept inside the app, so the map never depends on a CDN
  'js/vendor/leaflet/leaflet.js', 'js/vendor/leaflet/leaflet.css', 'js/vendor/leaflet/images/layers.png', 'js/vendor/leaflet/images/layers-2x.png',
  'js/vendor/leaflet/images/marker-icon.png', 'js/vendor/leaflet/images/marker-icon-2x.png', 'js/vendor/leaflet/images/marker-shadow.png',
  // the whole built-in map of Pakistan, stored on install so it works offline from the first visit
  'data/pk/base.json', 'data/pk/roads-1.json', 'data/pk/roads-2.json', 'data/pk/places.json', 'data/pk/areas.json',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => (k.startsWith('hpm-shell') && k !== SHELL) || (k.startsWith('hpm-tiles') && k !== TILES)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Python backend API: always live, never from the cache
  if (url.origin === location.origin && url.pathname.includes('/api/')) return;

  // Base map tiles (Esri World Street Map): network first (fresh), cached copy when offline
  if (url.hostname === 'server.arcgisonline.com') {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(TILES).then(c => c.put(req, copy)).then(trimTiles); }
      return res;
    }).catch(() => caches.match(req).then(r => r || new Response('', { status: 504 }))));
    return;
  }
  // Fonts: cache first
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => {
      const copy = res.clone(); caches.open(SHELL).then(c => c.put(req, copy)); return res;
    })));
    return;
  }
  // App shell: network first so edits show up, cache as fallback
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
  }
  // Everything else (routing, search, traffic APIs) goes straight to the network.
});
