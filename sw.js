// Service worker : garde l'app en mémoire pour qu'elle marche sans internet.
// Changer VERSION à chaque mise à jour : l'iPad détecte alors la nouvelle version.
const VERSION = '1.3.2';
const CACHE = `caca-${VERSION}`;
const FICHIERS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './app.js',
  './db.js',
  './backup.js',
  './commun.js',
  './chrono.js',
  './cartes.js',
  './outils.js',
  './zip.js',
  './icon.svg',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './nunito-latin-400-normal.woff2',
  './nunito-latin-600-normal.woff2',
  './nunito-latin-700-normal.woff2',
  './nunito-latin-800-normal.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FICHIERS.map((f) => new Request(f, { cache: 'reload' }))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((c) => c.startsWith('caca-') && c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

// La nouvelle version attend l'accord de l'utilisatrice (bouton « Mettre à jour »).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(caches.match('./index.html').then((r) => r || fetch(req)));
    return;
  }
  event.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});
