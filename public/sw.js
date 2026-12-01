/* SKYSHIFT ARENA IV PWA service worker for GitHub Pages project path. */
const BASE = '/SKYSHIFT-ARENA-IV/';
const CACHE_PREFIX = 'skyshift-arena-iv';
const SHELL_CACHE = `${CACHE_PREFIX}-shell-v2`;
const RUNTIME_CACHE = `${CACHE_PREFIX}-runtime-v2`;
const APP_SHELL = [BASE, BASE + 'index.html', BASE + 'manifest.webmanifest', BASE + 'pwa-icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(CACHE_PREFIX) && ![SHELL_CACHE, RUNTIME_CACHE].includes(key))
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  const relative = url.pathname.slice(BASE.length);
  if (relative.startsWith('api/') || relative === 'ws') return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) { const copy = response.clone(); caches.open(SHELL_CACHE).then((cache) => cache.put(BASE + 'index.html', copy)); }
      return response;
    }).catch(async () => (await caches.match(BASE + 'index.html')) || Response.error()));
    return;
  }
  if (relative.startsWith('assets/') || relative.startsWith('src/assets/')) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) { const copy = response.clone(); caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)); }
      return response;
    })));
  }
});
