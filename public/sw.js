// Service worker: what makes Mind Mint installable and readable offline.
//
// Two different caching rules, because the brief and the app that renders it
// have opposite needs:
//
//   the app shell  — rarely changes, must load instantly   → cache first
//   data/brief.json — changes every morning, must be fresh → network first,
//                     falling back to the last one you successfully loaded
//
// So on a plane you get yesterday's brief rather than a blank page, and on
// wifi you always get today's.

const VERSION = 'mind-mint-v3';
const SHELL = `${VERSION}-shell`;
const DATA  = `${VERSION}-data`;
const FONTS = `${VERSION}-fonts`;

const SHELL_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'assets/css/brief.css',
  'assets/js/brief.js',
  'assets/js/store.js',
  'assets/js/sparkline.js',
  'assets/js/icons.js',
  'assets/icons/icon-192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // addAll fails the whole install if one file 404s, so add them
    // individually and let the page still install if an icon is missing.
    const shell = await caches.open(SHELL);
    await Promise.allSettled(SHELL_FILES.map((f) => shell.add(f)));

    // Cache the brief during install too. A newly registered worker doesn't
    // control the page that registered it, so it never sees that page's own
    // request for the brief — without this, the very first offline load has
    // an app shell and no data in it.
    try {
      const data = await caches.open(DATA);
      const res = await fetch('data/brief.json', { cache: 'no-store' });
      if (res.ok) await data.put(new URL('data/brief.json', self.location).href, res);
    } catch {
      /* Offline at install time. The first online load will fill it. */
    }

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // The brief. The page appends a cache-busting query, so store it under the
  // bare path — otherwise every load would write a new, never-read entry.
  if (url.pathname.endsWith('/data/brief.json')) {
    const key = url.origin + url.pathname;
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(DATA).then((c) => c.put(key, copy));
          return res;
        })
        .catch(() => caches.match(key).then((hit) => hit || Response.error()))
    );
    return;
  }

  // Google Fonts: serve what we have, refresh in the background.
  if (url.hostname.endsWith('gstatic.com') || url.hostname.endsWith('googleapis.com')) {
    event.respondWith(
      caches.match(request).then((hit) => {
        const live = fetch(request)
          .then((res) => { caches.open(FONTS).then((c) => c.put(request, res.clone())); return res; })
          .catch(() => hit);
        return hit || live;
      })
    );
    return;
  }

  // Everything else of ours: cache first, and navigations fall back to the
  // shell so a deep link still opens when offline.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((hit) =>
        hit || fetch(request)
          .then((res) => {
            if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(request, copy)); }
            return res;
          })
          .catch(() => (request.mode === 'navigate' ? caches.match('index.html') : Response.error()))
      )
    );
  }
});
