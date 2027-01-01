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
   - تحميل كتاب كامل للقراءة بلا إنترنت: الصفحة ترسل رسالة إلى العامل
     (book-download) فيجلب ملفات الكتاب ويضعها في كاش البيانات نفسه،
     ويسجّل قائمتها في مدخل واحد (__downloaded/<id>). لهذا صار كاش
     البيانات غير مرتبط برقم النسخة: التنزيلات تبقى بعد كل نشر، والشبكة
     أولاً تُحدّثها عند أول اتصال.
*/

const CACHE_VERSION = '2027-01-02.1';
const PREFIX = 'mta-';
const SHELL_CACHE = PREFIX + 'shell-' + CACHE_VERSION;
/* بلا رقم نسخة: كتب المستخدم المحمّلة تُحفظ هنا ولا تُمسح عند كل نشر */
const DATA_CACHE = PREFIX + 'data';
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

/* ------------------------------------------------------------------
   كتاب كامل بلا إنترنت
   ------------------------------------------------------------------ */

function bookKey(id){
  return new URL('__downloaded/' + id, self.registration.scope).toString();
}

async function bookStatus(id){
  const cache = await caches.open(DATA_CACHE);
  const man = await cache.match(bookKey(id));
  if (!man) return { type: 'status', id: id, state: 'none', done: 0, total: 0 };
  let info = null;
  try { info = await man.json(); } catch (e) { info = null; }
  const urls = (info && info.urls) || [];
  if (!urls.length) return { type: 'status', id: id, state: 'none', done: 0, total: 0 };
  let have = 0;
  for (const u of urls) {
    const r = await cache.match(u, { ignoreSearch: true });
    if (r) have++;
  }
  return {
    type: 'status', id: id,
    state: have === urls.length ? 'downloaded' : 'partial',
    done: have, total: urls.length, bytes: (info && info.bytes) || 0
  };
}

async function bookDownload(msg, port){
  const id = msg.id, urls = msg.urls || [], dir = msg.dir || '';
  const mode = msg.mode || 'full';
  const cache = await caches.open(DATA_CACHE);
  const key = bookKey(id);
  let prev = null;
  const prevRes = await cache.match(key);
  if (prevRes) { try { prev = await prevRes.json(); } catch (e) { prev = null; } }

  /* تحقّق سريع عند فتح صفحة كتاب محمّل: إن كان index.json هو نفسه وكل
     الملفات موجودة، لا يُعاد تحميل شيء. */
  if (mode === 'check' && prev && (prev.urls || []).length === urls.length) {
    try {
      const fresh = await fetch(new Request(urls[0], { cache: 'no-store' }));
      if (fresh && fresh.ok) {
        const newText = await fresh.text();
        const oldRes = await cache.match(urls[0], { ignoreSearch: true });
        const oldText = oldRes ? await oldRes.text() : '';
        if (newText === oldText) {
          let have = 0;
          for (const u of urls) {
            const r = await cache.match(u, { ignoreSearch: true });
            if (r) have++;
          }
          if (have === urls.length) {
            port.postMessage({ type: 'done', state: 'downloaded', unchanged: true, done: have, total: urls.length, bytes: prev.bytes || 0 });
            return;
          }
        }
      }
    } catch (e) { /* بلا اتصال: يُكمل التحميل العادي */ }
  }

  let done = 0, bytes = 0, failed = 0;
  for (const u of urls) {
    try {
      const res = await fetch(new Request(u, { cache: 'no-store' }));
      if (res && res.ok) {
        const buf = await res.clone().arrayBuffer();
        bytes += buf.byteLength;
        await cache.put(u, new Response(buf, {
          status: 200,
          statusText: 'OK',
          headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/json; charset=utf-8' }
        }));
      } else {
        failed++;
      }
    } catch (e) { failed++; }
    done++;
    port.postMessage({ type: 'progress', done: done, total: urls.length });
  }

  /* ملفات بقيت من نسخة سابقة من الكتاب (أجزاء حُذفت أو أُعيد ترقيمها) */
  if (dir) {
    const keep = new Set(urls);
    const keys = await cache.keys();
    for (const req of keys) {
      if (req.url.indexOf(dir) === 0 && !keep.has(req.url)) {
        try { await cache.delete(req); } catch (e) {}
      }
    }
  }

  await cache.put(key, new Response(JSON.stringify({
    id: id, dir: dir, urls: urls, bytes: bytes, failed: failed, savedAt: Date.now()
  }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } }));

  port.postMessage({
    type: 'done',
    state: failed ? 'partial' : 'downloaded',
    done: urls.length, total: urls.length, bytes: bytes, failed: failed
  });
}

async function bookRemove(msg){
  const id = msg.id;
  const cache = await caches.open(DATA_CACHE);
  const key = bookKey(id);
  const man = await cache.match(key);
  let info = null;
  if (man) { try { info = await man.json(); } catch (e) { info = null; } }
  if (info) {
    for (const u of (info.urls || [])) {
      try { await cache.delete(u); } catch (e) {}
    }
    if (info.dir) {
      const keys = await cache.keys();
      for (const req of keys) {
        if (req.url.indexOf(info.dir) === 0) { try { await cache.delete(req); } catch (e) {} }
      }
    }
  }
  await cache.delete(key);
  return { type: 'status', id: id, state: 'none', done: 0, total: 0 };
}

self.addEventListener('message', function (event) {
  const msg = event.data || {};
  const port = event.ports && event.ports[0];
  if (!port) return;

  if (msg.type === 'book-status') {
    event.waitUntil(bookStatus(msg.id).then(function (r) { port.postMessage(r); })
      .catch(function () { port.postMessage({ type: 'status', id: msg.id, state: 'none', done: 0, total: 0 }); }));
    return;
  }
  if (msg.type === 'book-download') {
    event.waitUntil(bookDownload(msg, port).catch(function () {
      port.postMessage({ type: 'done', state: 'partial', done: 0, total: (msg.urls || []).length });
    }));
    return;
  }
  if (msg.type === 'book-remove') {
    event.waitUntil(bookRemove(msg).then(function (r) { port.postMessage(r); })
      .catch(function () { port.postMessage({ type: 'status', id: msg.id, state: 'none', done: 0, total: 0 }); }));
  }
});
