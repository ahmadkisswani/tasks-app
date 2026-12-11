// Offline support for the Tasks web app.
//
// Flutter's generated flutter_service_worker.js only unregisters itself, so
// this worker provides caching instead. It relies on the build being made
// with `--web-content-hash` (which emits precache_manifest.json) and
// `--no-web-resources-cdn` (so the engine is served from this origin).
//
// Strategies:
//   - Content-hashed files never change: cache first.
//   - Pages and the bootstrap script: network first, so new deploys are
//     picked up, falling back to the cache when offline.
//   - Everything else from this origin (engine, icons): serve from cache
//     immediately and refresh in the background.
'use strict';

const CACHE = 'tasks-cache-v1';

// Small files needed to start the app; the engine variant the browser
// actually uses is cached the first time it is fetched.
const SHELL = ['./', 'index.html', 'flutter_bootstrap.js', 'flutter.js', 'manifest.json'];

async function loadManifest() {
  const response = await fetch('precache_manifest.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error(`precache_manifest.json: ${response.status}`);
  return response.json();
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const manifest = await loadManifest();
      const hashed = manifest.entries.filter((e) => e.urlHashed).map((e) => e.url);
      await cache.addAll([...SHELL, ...hashed]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Drop other cache versions and hashed files from previous deploys.
      for (const name of await caches.keys()) {
        if (name !== CACHE) await caches.delete(name);
      }
      try {
        const manifest = await loadManifest();
        const current = new Set(
          manifest.entries.filter((e) => e.urlHashed).map((e) => new URL(e.url, self.registration.scope).href),
        );
        const cache = await caches.open(CACHE);
        for (const request of await cache.keys()) {
          if (/\.[0-9a-f]{8}(\.|$)/.test(new URL(request.url).pathname) && !current.has(request.url)) {
            await cache.delete(request);
          }
        }
      } catch (_) {
        // Offline during activation: keep everything.
      }
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = await cache.match('index.html');
      if (shell) return shell;
    }
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(event.request);
  const refresh = fetch(event.request)
    .then((response) => {
      if (response.ok) cache.put(event.request, response.clone());
      return response;
    })
    .catch(() => undefined);
  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }
  const response = await refresh;
  if (response) return response;
  throw new Error(`Offline and not cached: ${event.request.url}`);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' || /\/(index\.html|flutter_bootstrap\.js)$/.test(url.pathname)) {
    event.respondWith(networkFirst(request));
  } else if (/\.[0-9a-f]{8}(\.|$)/.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(event));
  }
});
