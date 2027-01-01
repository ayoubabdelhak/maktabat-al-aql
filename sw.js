/* مكتبة العقل — service worker
   ------------------------------------------------------------------
   CACHE_VERSION: ارفع هذا الرقم عند كل نشر. تغييره يجعل المتصفح يثبّت
   نسخة جديدة من العامل، ويعيد تحميل قشرة الموقع، ويمحو الكاش القديم.
   ------------------------------------------------------------------
   الاستراتيجية:
   - صفحات الموقع (navigate) وصفحة index.html: الشبكة أولاً، وعند انقطاعها
     نسخة الكاش. فلا يُحبَس زائر على نسخة قديمة من الموقع.
   - data.json و summaries.json و أدلة القراءة وملفات الكتب: الشبكة أولاً
     مع الكاش كاحتياط. الكتاب الذي فُتح مرة يُقرأ بلا إنترنت، وأي تعديل
     في الموقع يظهر في أول تحميل.
   - الأنماط والأيقونات والخطوط: الكاش أولاً مع تحديث في الخلفية (سريع،
     ويُحدَّث عند الزيارة التالية).
*/

const CACHE_VERSION = '2027-01-01.1';
const PREFIX = 'mta-';
const SHELL_CACHE = PREFIX + 'shell-' + CACHE_VERSION;
const DATA_CACHE = PREFIX + 'data-' + CACHE_VERSION;
const ASSET_CACHE = PREFIX + 'asset-' + CACHE_VERSION;

const SHELL = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

/* بيانات تُخزَّن مع التثبيت حتى يجد التطبيق رفّاً ولو فُتح بلا إنترنت */
const SEED = ['./data.json', './summaries.json'];

/* مسارات تُخدم بالشبكة أولاً: كل ما يتغيّر مع الكتب */
const NETWORK_FIRST = [
  /\/data\.json$/,
  /\/summaries\.json$/,
  /\/guide-[^/]+\.json$/,
  /\/books\/[^?]*\.json$/
];

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const shell = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(async function (url) {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await shell.put(url, res);
      } catch (e) { /* أصل مفقود لا يوقف التثبيت */ }
    }));

    const data = await caches.open(DATA_CACHE);
    await Promise.all(SEED.map(async function (url) {
      try {
        const res = await fetch(new Request(url, { cache: 'reload' }));
        if (res && res.ok) await data.put(url, res);
      } catch (e) { /* بلا إنترنت عند التثبيت: يُخزَّن لاحقاً عند الفتح */ }
    }));

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keep = [SHELL_CACHE, DATA_CACHE, ASSET_CACHE];
    const names = await caches.keys();
    await Promise.all(names.map(function (name) {
      if (name.indexOf(PREFIX) === 0 && keep.indexOf(name) === -1) return caches.delete(name);
      return null;
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  /* فتح التطبيق أو الانتقال بين صفحاته */
  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, SHELL_CACHE, './index.html'));
    return;
  }

  if (url.origin === self.location.origin) {
    const isData = NETWORK_FIRST.some(function (re) { return re.test(url.pathname); });
    if (isData) { event.respondWith(networkFirst(req, DATA_CACHE)); return; }
    event.respondWith(staleWhileRevalidate(req, ASSET_CACHE, SHELL_CACHE));
    return;
  }

  if (/(^|\.)fonts\.googleapis\.com$/.test(url.hostname) || /(^|\.)fonts\.gstatic\.com$/.test(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req, ASSET_CACHE));
  }
});

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      try { await cache.put(req, res.clone()); } catch (e) {}
    }
    return res;
  } catch (e) {
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) {
      const shell = await caches.open(SHELL_CACHE);
      const page = await shell.match(fallbackUrl, { ignoreSearch: true });
      if (page) return page;
    }
    return new Response(
      '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>بلا اتصال — مكتبة العقل</title>' +
      '<body style="font-family:system-ui,sans-serif;background:#F7F1E4;color:#16241D;' +
      'display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px">' +
      '<div><h1 style="font-size:20px;margin:0 0 8px">لا اتصال بالإنترنت</h1>' +
      '<p style="color:#55655B;margin:0">افتح الصفحة مرة واحدة وأنت متصل، ثم تُقرأ الكتب المحمّلة بلا شبكة.</p></div>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function staleWhileRevalidate(req, cacheName, fallbackCacheName) {
  const cache = await caches.open(cacheName);
  let cached = await cache.match(req);
  /* الأنماط والأيقونات تأتي مع التثبيت في كاش القشرة قبل أن يُفتح الموقع */
  if (!cached && fallbackCacheName) {
    const shell = await caches.open(fallbackCacheName);
    cached = await shell.match(req, { ignoreSearch: true });
  }
  const fresh = fetch(req).then(async function (res) {
    if (res && (res.ok || res.type === 'opaque')) {
      try { await cache.put(req, res.clone()); } catch (e) {}
    }
    return res;
  }).catch(function () { return null; });
  if (cached) return cached;
  const res = await fresh;
  return res || new Response('', { status: 504, statusText: 'Offline' });
}
