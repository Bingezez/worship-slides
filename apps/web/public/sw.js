/* Service Worker Worship Slides: показ має працювати, якщо під час служіння зник інтернет (розділ 9.4).
 *
 *  - медіа (/api/v1/files/…) і статика Next (/_next/static/…) — cache-first (вони незмінні);
 *  - сторінки — network-first із запасним варіантом із кешу;
 *  - решта API — лише мережа (дека і стан зберігаються застосунком у localStorage).
 */
const VERSION = 'v1';
const MEDIA = `ws-media-${VERSION}`;
const STATIC = `ws-static-${VERSION}`;
const PAGES = `ws-pages-${VERSION}`;
const KEEP = [MEDIA, STATIC, PAGES];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => !KEEP.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Передзавантаження медіа сетліста на запит пульта / екрана.
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'PRECACHE' || !Array.isArray(data.urls)) return;
  event.waitUntil(
    caches.open(MEDIA).then(async (cache) => {
      for (const url of data.urls) {
        try {
          if (await cache.match(url)) continue;
          const response = await fetch(url, { credentials: 'same-origin' });
          if (response.ok && response.status === 200) await cache.put(url, response);
        } catch {
          // немає мережі — спробуємо наступного разу
        }
      }
    }),
  );
});

/** Відео просить діапазони байтів: вирізаємо їх із повної копії в кеші. */
async function rangeFromCache(request, cached) {
  const header = request.headers.get('range');
  const match = header && /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match) return cached;
  const blob = await cached.blob();
  const size = blob.size;
  const start = match[1] === '' ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  const end = match[1] !== '' && match[2] !== '' ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start > end || start >= size) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'application/octet-stream',
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
    },
  });
}

async function mediaFirst(request) {
  const cache = await caches.open(MEDIA);
  const url = request.url.split('?')[0];
  const cached = await cache.match(url);
  if (cached) return rangeFromCache(request, cached);
  const response = await fetch(request);
  // Часткові відповіді (206) у кеш не кладемо — повну копію завантажить PRECACHE.
  if (response.ok && response.status === 200) cache.put(url, response.clone()).catch(() => undefined);
  return response;
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone()).catch(() => undefined);
  return response;
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone()).catch(() => undefined);
    return response;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/api/v1/files/')) {
    if (url.searchParams.has('token')) return; // приватні завантаження (експорт) не кешуємо
    event.respondWith(mediaFirst(request));
  } else if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) {
    return;
  } else if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(request, STATIC));
  } else {
    event.respondWith(networkFirst(request, request.mode === 'navigate' ? PAGES : STATIC));
  }
});
