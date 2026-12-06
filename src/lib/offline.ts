export type OfflineCacheStatus = 'checking' | 'ready' | 'missing' | 'unsupported';

export async function checkOfflineCache(): Promise<OfflineCacheStatus> {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return 'unsupported';

  let timeout = 0;
  try {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => {
        timeout = window.setTimeout(() => resolve(null), 8000);
      }),
    ]);
    if (timeout) window.clearTimeout(timeout);
    if (!registration?.active) return 'missing';

    const pageUrl = new URL('./index.html', document.baseURI);
    const assets = [
      ...Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'), (item) => new URL(item.src)),
      ...Array.from(
        document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]'),
        (item) => new URL(item.href),
      ),
    ].filter((url) => url.origin === location.origin);
    const requiredUrls = [pageUrl, ...assets];
    const names = (await caches.keys())
      .filter((name) => name.startsWith('mesai-defteri-'))
      .sort()
      .reverse();

    for (const name of names) {
      const cache = await caches.open(name);
      const matches = await Promise.all(requiredUrls.map((url) => cache.match(url)));
      if (matches.every(Boolean)) return 'ready';
    }
    return 'missing';
  } catch {
    if (timeout) window.clearTimeout(timeout);
    return 'missing';
  }
}
