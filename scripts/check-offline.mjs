import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const origin = 'https://mesai.test';
const appShellUrl = `${origin}/index.html`;
const assetUrl = `${origin}/assets/app.js`;
const entries = new Map([
  [appShellUrl, new Response('<!doctype html><title>Mesai Defteri</title>')],
  [assetUrl, new Response('window.appLoaded = true;')],
]);
const getUrl = (input) => new URL(typeof input === 'string' ? input : input.url ?? input.href).href;
const cache = {
  async match(input) {
    return entries.get(getUrl(input))?.clone();
  },
  async put(input, response) {
    entries.set(getUrl(input), response.clone());
  },
};
const caches = {
  async open() { return cache; },
  async match(input) { return cache.match(input); },
  async keys() { return ['mesai-defteri-v4.0.6']; },
};
const listeners = new Map();
const self = {
  registration: { scope: `${origin}/` },
  location: { origin },
  clients: { claim: async () => {} },
  addEventListener(type, listener) { listeners.set(type, listener); },
  skipWaiting: async () => {},
};
let networkCalls = 0;
let installing = false;
const fetch = async (input) => {
  if (installing) {
    const url = getUrl(input);
    if (url === appShellUrl) {
      const response = new Response('<!doctype html><title>Mesai Defteri</title><script type="module" src="./assets/app.js"></script>');
      return {
        ok: true,
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
        body: response.body,
        type: 'basic',
        redirected: true,
      };
    }
    if (url === assetUrl) return new Response('window.appLoaded = true;');
    return new Response('', { status: 404 });
  }
  networkCalls += 1;
  throw new Error('simulated offline network');
};
const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8').replace(
  "'__MESAI_PRECACHE_ASSETS__'",
  JSON.stringify(JSON.stringify(['./assets/app.js'])),
);
vm.runInNewContext(worker, {
  self,
  caches,
  fetch,
  URL,
  Response,
  AbortController,
  setTimeout,
  clearTimeout,
});

entries.clear();
installing = true;
const installEvent = {
  waitUntil(promise) { this.lifetime = promise; },
};
listeners.get('install')(installEvent);
await installEvent.lifetime;
installing = false;
assert.ok(entries.has(appShellUrl), 'install caches the app shell');
assert.ok(entries.has(assetUrl), 'install caches the built JavaScript asset');
assert.equal(entries.get(appShellUrl).redirected, false, 'redirected shell responses are normalized before caching');

async function requestThroughWorker(request) {
  const event = {
    request,
    respondWith(promise) { this.response = promise; },
    waitUntil(promise) { this.lifetime = promise; },
  };
  listeners.get('fetch')(event);
  const response = await event.response;
  await event.lifetime;
  return response;
}

const shell = await requestThroughWorker({ method: 'GET', mode: 'navigate', url: `${origin}/` });
assert.equal(shell.status, 200, 'offline navigation returns the cached app shell');
assert.match(await shell.text(), /Mesai Defteri/);

const asset = await requestThroughWorker({ method: 'GET', mode: 'cors', url: assetUrl });
assert.equal(asset.status, 200, 'offline JavaScript loads from cache');
assert.match(await asset.text(), /appLoaded/);
assert.equal(networkCalls, 1, 'cached app assets do not need network access');

entries.clear();
const unprepared = await requestThroughWorker({ method: 'GET', mode: 'navigate', url: `${origin}/` });
assert.equal(unprepared.status, 503, 'missing offline cache returns a clear unavailable response');
assert.match(await unprepared.text(), /henüz hazır değil/);

console.log('Offline Service Worker checks passed (install precache, cached shell/assets, missing-cache fallback).');
