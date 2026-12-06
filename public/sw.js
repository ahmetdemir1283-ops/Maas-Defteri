// Cache the app shell and its built JS/CSS so the local-first app opens offline.
const CACHE_NAME = 'mesai-defteri-v4.0.6';
const APP_BASE = new URL('./', self.registration.scope);
const APP_URLS = [
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];
const BUILT_ASSETS = '__MESAI_PRECACHE_ASSETS__';

// Safari rejects navigation responses served by a service worker if the cached
// Response still carries the Fetch API's redirected flag. Rebuild redirected
// successful responses as ordinary 200 responses before caching or returning.
function withoutRedirect(response) {
  if (!response.redirected || !response.ok) return response;
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const indexUrl = new URL('./index.html', APP_BASE);
    const response = withoutRedirect(await fetch(indexUrl, { cache: 'reload' }));
    if (!response.ok) throw new Error('Uygulama başlangıç dosyası önbelleğe alınamadı.');
    await cache.put(indexUrl, response.clone());

    // Vite gives each production JS/CSS file a content hash. Read those exact
    // filenames from the generated HTML and cache them during installation.
    const html = await response.text();
    const assetUrls = [
      ...[...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))(?:\?[^"']*)?["']/gi)]
        .map((match) => new URL(match[1], APP_BASE)),
      ...JSON.parse(BUILT_ASSETS).map((path) => new URL(path, APP_BASE)),
    ];
    const shellAssets = [...new Map(assetUrls.map((url) => [url.href, url])).values()];
    await Promise.all(shellAssets.map(async (url) => {
      const asset = withoutRedirect(await fetch(url, { cache: 'reload' }));
      if (!asset.ok) throw new Error(`Uygulama dosyası önbelleğe alınamadı: ${url.pathname}`);
      await cache.put(url, asset);
    }));

    await Promise.all(APP_URLS.map(async (path) => {
      const url = new URL(path, APP_BASE);
      try {
        const file = withoutRedirect(await fetch(url, { cache: 'reload' }));
        if (file.ok) await cache.put(url, file);
      } catch {
        // A missing decorative asset must not stop the app from being cached.
      }
    }));

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('mesai-defteri-') && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    const indexUrl = new URL('./index.html', APP_BASE);
    const controller = new AbortController();
    const refreshTimeout = setTimeout(() => controller.abort(), 5000);
    const refresh = fetch(indexUrl, { signal: controller.signal })
      .then(async (networkResponse) => {
        const response = withoutRedirect(networkResponse);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(indexUrl, response.clone());
        }
        return response;
      })
      .catch(() => null)
      .finally(() => clearTimeout(refreshTimeout));
    event.waitUntil(refresh.then(() => undefined));
    event.respondWith((async () => {
      const cached = await caches.match(indexUrl);
      if (cached) return cached;
      return await refresh || new Response(
        'Mesai Defteri çevrimdışı kullanıma henüz hazır değil. İnternete bağlanıp uygulamayı bir kez açın.',
        { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
      );
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      const response = withoutRedirect(await fetch(request));
      if (response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return new Response('', { status: 503, statusText: 'Çevrimdışı' });
    }
  })());
});
