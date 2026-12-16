// 簡單的離線快取：一律 network-first，沒網路時才用快取（避免舊版程式卡住）
const CACHE = 'cc-shell-v3';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'engine.js', 'sanitize.js', 'config.js', 'data/v2/benefits.json', 'data/v2/merchants.json'];
// 允許寫入快取的來源：自己的網域，以及權益資料的發布網域
const ALLOWED = [self.location.origin, 'https://kaixun0206.github.io'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });

function cacheable(req, res) {
  const u = new URL(req.url);
  return (u.protocol === 'https:' || u.protocol === 'http:') && ALLOWED.indexOf(u.origin) >= 0 &&
    res && res.status === 200 && res.type !== 'opaque';
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return;
  e.respondWith(fetch(e.request).then((r) => {
    if (cacheable(e.request, r)) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
