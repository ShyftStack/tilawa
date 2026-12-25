// Offline support. The app's own files are saved when it is first opened, so it
// starts without a connection from then on. Recitation audio is saved the first
// time it is fetched, so verses already heard also play offline.
//
// VERSION and FILES are filled in by the build (see vite.config.ts).
const VERSION = "3383856e5a";
const FILES = ["./","./apple-touch-icon.png","./assets/figtree-latin-ext-wght-italic-Q0qr0lrZ.woff2","./assets/figtree-latin-ext-wght-normal-DCwSJGxG.woff2","./assets/figtree-latin-wght-italic-BEAWuiTz.woff2","./assets/figtree-latin-wght-normal-D_ZTVpCC.woff2","./assets/index-D8MgLVel.css","./assets/index-dn-5929q.js","./assets/quran-CsW5J1EX.js","./assets/scheherazade-new-arabic-400-normal-BQFftFrr.woff2","./favicon-48.png","./icon-192.png","./icon-512.png","./icon-maskable-512.png","./icon.svg","./manifest.webmanifest"];
// Names start with "qr-" so only this app's caches are ever cleared: several apps can share one address.
const SHELL = `qr-shell-${VERSION}`;
const AUDIO = 'qr-recitation-v1';
const OURS = /^(qr-|tilawa-)/;
const AUDIO_HOSTS = ['verses.quran.com', 'audio.qurancdn.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => OURS.test(k) && k !== SHELL && k !== AUDIO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Players ask for audio in byte ranges and some (Safari) refuse a whole file in
// reply, so a stored file is cut to the range that was asked for.
function slice(buffer, type, range) {
  const size = buffer.byteLength;
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  let end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || start > end)
    return new Response(null, { status: 416, statusText: 'Range Not Satisfiable', headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(buffer.slice(start, end + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': type,
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes'
    }
  });
}

async function audio(request) {
  const cache = await caches.open(AUDIO);
  let stored = await cache.match(request.url);
  if (!stored) {
    // Always fetch the whole file, whatever range was asked for, so it can be kept.
    const res = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
    if (res.status !== 200) return res;
    await cache.put(request.url, res.clone());
    stored = res;
  }
  const range = request.headers.get('range');
  if (!range) return stored;
  const type = stored.headers.get('Content-Type') || 'audio/mpeg';
  return slice(await stored.arrayBuffer(), type, range) || new Response(await (await cache.match(request.url)).blob(), { headers: { 'Content-Type': type } });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (AUDIO_HOSTS.includes(url.hostname)) {
    // If anything about caching fails, fall back to the plain request.
    e.respondWith(audio(req).catch(() => fetch(req)));
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // Network first for the page so updates arrive; the saved copy when offline.
    e.respondWith(
      fetch(req)
        .then((res) => (res.ok || res.status === 404 ? res : Promise.reject(new Error('bad response'))))
        .catch(() => caches.match('./', { cacheName: SHELL, ignoreVary: true }).then((hit) => hit || Response.error()))
    );
    return;
  }

  // Built files have their contents in their names, so a saved copy is always right.
  // ignoreVary: some hosts answer with "Vary: Origin", which would hide the saved copy from
  // the page's own script and style requests.
  e.respondWith(
    caches.match(req, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL).then((c) => c.put(req, copy));
          }
          return res;
        })
    )
  );
});
