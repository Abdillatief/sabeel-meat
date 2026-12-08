/* Sabeel installable app — service worker.
   The version token is replaced at build time to bust the asset cache. There
   is no in-app "refresh" update prompt: installed APKs are notified through
   Firebase Cloud Messaging and decide for themselves when to download. */
const VERSION = '__SABEEL_VERSION__';
const CACHE = 'sabeel-' + VERSION;
const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/sabeel-icon.svg',
  '/icon-192.png',
  '/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(SHELL.map((url) => cache.add(url).catch(() => undefined)));
      // First install activates immediately; later versions simply replace
      // the cached shell on the next visit, without reloading an open lesson.
      if (!self.registration.active) await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('sabeel-') && key !== CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  // The APK is a large, changing download. Always take it from the network so
  // an updated package is never hidden by an old service-worker cache entry.
  if (url.pathname.endsWith('.apk')) return;

  // Pages: always prefer the network so a fresh deploy is seen at once; the
  // cached shell is only an offline fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            const cache = await caches.open(CACHE);
            cache.put('/index.html', response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(CACHE);
          return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error();
        }
      })()
    );
    return;
  }

  // Hashed assets never change under the same name, so cache-first is safe.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      // Right after a deploy the edge can answer a brand-new chunk with the SPA
      // fallback (index.html). Caching that HTML under a .js URL breaks the page
      // on every later visit with a MIME error, so only real assets are stored.
      const contentType = response.headers.get('content-type') || '';
      if (response.ok && !contentType.includes('text/html')) {
        cache.put(request, response.clone());
      }
      return response;
    })()
  );
});
