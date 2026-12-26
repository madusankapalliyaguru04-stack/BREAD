const CACHE_NAME = 'bread-bakery-pwa-v5';
const TILE_CACHE = 'bread-map-tiles-v1'; // downloaded map (js/offline-map.js) — survives app updates
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/theme.js',
  './js/i18n.js',
  './js/store.js',
  './js/offline-map.js',
  './js/map.js',
  './js/firebase-config.js',
  './js/cloud.js',
  './js/auth.js',
  './js/settings.js',
  './js/app.js',
  './js/vendor/leaflet.js',
  './js/vendor/leaflet.css',
  './js/vendor/images/marker-icon.png',
  './js/vendor/images/marker-icon-2x.png',
  './js/vendor/images/marker-shadow.png',
  './js/vendor/protomaps-leaflet.js',
  './js/vendor/firebase.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/favicon-64.png'
];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== TILE_CACHE)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Network-first so installed PWAs get the newest version, but with one bar of signal a request
// can hang for a minute: after 2.5 s use the cached copy and let the download finish behind it.
async function networkFirst(event) {
  const cached = await caches.match(event.request, { ignoreSearch: event.request.mode === 'navigate' });
  const network = fetch(event.request).then(async (response) => {
    if (response && response.status === 200) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(event.request, response.clone());
    }
    return response;
  });
  if (!cached) return network;
  event.waitUntil(network.catch(() => {}));
  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), 2500));
  return Promise.race([network.catch(() => cached), timeout]);
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // Everything else (Firebase, map tiles) goes straight to the network.
  if (url.origin === self.location.origin || FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(networkFirst(event));
  }
});
