/* 存钱小账本 v2 · Service Worker
   策略：
   - 导航 / HTML 走 network-first：GitHub Pages 一更新，用户下次打开就能拿到新版；
     离线时回退到缓存里的 index.html。
   - 图标、manifest 走 stale-while-revalidate：先用缓存，后台顺手更新。
   - 新版本安装后不自动接管，等页面点「更新」发来 SKIP_WAITING 再切换，
     避免用户正在输入时被强制刷新。
*/
const VERSION = '2.0.0';
const CACHE = 'saving-ledger-v2';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE.map((url) => new Request(url, { cache: 'reload' }))))
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE && k.indexOf('saving-ledger') === 0).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isHTMLRequest(request, url) {
  if (request.mode === 'navigate') return true;
  if (request.destination === 'document') return true;
  const p = url.pathname;
  return p.endsWith('/') || p.endsWith('.html') || p.endsWith('.htm');
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(request, { cache: 'no-store' });
    if (fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch (err) {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    const shell = await cache.match('./index.html') || await cache.match('./');
    if (shell) return shell;
    return new Response('离线了，打开一次应用就能缓存。', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then((res) => {
      if (res && res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => null);
  return hit || (await network) || new Response('', { status: 504 });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isHTMLRequest(request, url)) {
    event.respondWith(networkFirst(request));
    return;
  }
  if (url.pathname.indexOf('/icon-') >= 0 || url.pathname.endsWith('manifest.webmanifest') || url.pathname.endsWith('.png')) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
