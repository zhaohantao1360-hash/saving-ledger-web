/* 存钱小账本 v2.3.3 · Service Worker
   策略：
   - 导航 / HTML 走 network-first：GitHub Pages 一更新，用户下次打开就能拿到新版；
     离线时回退到缓存里的 index.html。
   - 图标、manifest 走 stale-while-revalidate：先用缓存，后台顺手更新。
   - 新版本安装后不自动接管，等页面点「更新」发来 SKIP_WAITING 再切换，
     避免用户正在输入时被强制刷新。
*/
const VERSION = '2.3.3';
const CACHE = 'saving-ledger-v2.3.3';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 逐个缓存，单个资源失败不影响其他资源
    await Promise.allSettled(
      CORE.map((url) => cache.add(new Request(url, { cache: 'reload' })))
    );
    // 从 v1 升上来的用户，旧 SW 是 cache-first，不立刻接管的话可能一直看到旧页面；
    // v2 之后的更新仍然等页面点「更新」再切换，不打断正在输入的人。
    try {
      const keys = await caches.keys();
      if (keys.indexOf('saving-ledger-v1') >= 0) await self.skipWaiting();
    } catch (e) {}
  })());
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
