// Offline support. App files are served from the cache first and refreshed in the
// background, so a new version shows up the next time the app is opened.
const CACHE = 'my-cycle-v3';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './img/logo.svg',
  './img/perfume.svg',
  './img/lipstick.svg',
  './img/nailpolish.svg',
  './img/flowers.svg',
  './img/handbag.svg',
  './img/tea.svg',
  './img/macarons.svg',
  './img/candle.svg',
  './img/ring.svg',
  './img/hotwater.svg',
  './img/spotting.svg',
  './img/cupcake.svg',
];
// Google Fonts (Fraunces + Nunito) are cached after the first visit so they work offline too
const CDN_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !CDN_HOSTS.includes(url.hostname)) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? './index.html' : req;
    const cached = await cache.match(key, { ignoreSearch: sameOrigin });
    const network = fetch(req)
      .then((res) => {
        if (res && (res.ok || res.type === 'opaque')) cache.put(key, res.clone());
        return res;
      })
      .catch(() => cached);
    if (cached) { e.waitUntil(network); return cached; }
    return network;
  })());
});
