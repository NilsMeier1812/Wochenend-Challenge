/* Service Worker für Teamchallenge.
 *
 * Regeln:
 *  - Supabase (und alles Fremd-Origin): NIEMALS cachen. Sonst sieht man
 *    veraltete Fortschritte, und die Realtime-Logik wird unberechenbar.
 *  - Gehashte Build-Assets (/assets/*): Cache-First, sie ändern sich nie.
 *  - HTML-Navigationen: Network-First mit Cache-Fallback. Damit startet die
 *    App offline, zieht aber nach einem Deploy sofort die neue Version.
 */

const VERSION = 'v1';
const SHELL_CACHE = `teamchallenge-shell-${VERSION}`;
const ASSET_CACHE = `teamchallenge-assets-${VERSION}`;

const SHELL_URLS = ['/', '/app', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      // Einzeln, damit ein fehlender Pfad nicht die ganze Installation kippt.
      .then((cache) => Promise.allSettled(SHELL_URLS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Fremde Origins (Supabase REST, Realtime, Storage) laufen ungefiltert durch.
  if (url.origin !== self.location.origin) return;

  // Vercel Analytics liegt zwar auf derselben Origin, gehört aber nicht zur
  // App-Shell: weder Skript noch Beacons dürfen aus dem Cache kommen.
  if (url.pathname.startsWith('/_vercel/')) return;

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request, ASSET_CACHE));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
});

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(cacheName);
    cache.put(request, response.clone());
  }
  return response;
}

async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    const cached = (await caches.match(request)) ?? (await caches.match('/app')) ?? (await caches.match('/'));
    if (cached) return cached;
    throw error;
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cached = await caches.match(request);
  const network = fetch(request)
    .then(async (response) => {
      if (response.ok) {
        const cache = await caches.open(cacheName);
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => cached);
  return cached ?? network;
}
