/**
 * PWA service worker — makes the dashboard installable and usable offline.
 *
 *  - Pages and Next.js page payloads (client-side navigation fetches them
 *    with an `RSC` header): network first, falling back to the last copy, so
 *    every workspace screen you've opened before still opens offline.
 *  - Build assets (`/_next/static`, immutable): cache first.
 *  - API calls are never cached here; the app keeps its own offline copy of
 *    the workspace in IndexedDB and queues changes (lib/client/workspace.js).
 *
 * Bump CACHE_NAME when this file's strategy changes.
 */
const CACHE_NAME = 'hpt-dashboard-v4';
const STATIC_ASSETS = ['/manifest.json', '/icon-192.png', '/icon-512.png', '/icons/icon-48.png', '/icons/icon-128.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))));
  self.clients.claim();
});

/** RSC payloads differ by header, not just URL — key them separately. */
function cacheKey(request) {
  const isRsc = request.headers.get('RSC') === '1';
  if (!isRsc) return request;
  const u = new URL(request.url);
  u.searchParams.set('__rsc', request.headers.get('Next-Router-Prefetch') ? 'prefetch' : '1');
  return new Request(u.toString());
}

async function networkFirst(request) {
  const key = cacheKey(request);
  try {
    const res = await fetch(request);
    if (res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE_NAME).then((c) => c.put(key, copy));
    }
    return res;
  } catch {
    const hit = await caches.match(key);
    if (hit) return hit;
    // A full page we never opened: fall back to the app shell of a page we did.
    if (request.mode === 'navigate') {
      const cache = await caches.open(CACHE_NAME);
      const ws = new URL(request.url).pathname.match(/^\/w\/[^/]+/);
      const fallback = (ws && (await cache.match(new URL(ws[0], self.location.origin).toString()))) || (await cache.match('/'));
      if (fallback) return fallback;
    }
    return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (url.pathname.startsWith('/_next/static/') || STATIC_ASSETS.includes(url.pathname) || url.pathname.startsWith('/platforms/')) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE_NAME).then((c) => c.put(request, copy)); }
      return res;
    })));
    return;
  }

  event.respondWith(networkFirst(request));
});
