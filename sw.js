// Keeps the app files on the phone so it opens fast. Bump VERSION when you change files.
const VERSION = 'sweetnest-20261207-225234';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/theme.css',
  'css/app.css',
  'js/app.js',
  'js/store.js',
  'js/link.js',
  'js/ui.js',
  'js/chat.js',
  'js/where.js',
  'js/push.js',
  'js/version.js',
  'js/update.js', 'js/install-guide.js', 'js/mailbox.js', 'js/wipe.js', 'js/together.js',
  'js/games/index.js',
  'js/games/shared.js',
  'js/games/decks.js',
  'js/games/ttt.js',
  'js/games/connect4.js',
  'js/games/draw.js',
  'js/games/quiz.js',
  'js/games/wyr.js',
  'js/games/tod.js',
  'js/love.js',
  'js/media.js',
  'js/games/rps.js',
  'js/games/memory.js',
  'icons/icon-192.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.searchParams.has('check')) return; // update checks always go straight to the internet

  // Our own files: try the network first so updates arrive, fall back to the saved copy.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          if (res.ok) caches.open(VERSION).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./')))
    );
    return;
  }

  // Libraries from the CDN never change for a pinned version: use the saved copy when we have it.
  if (url.hostname === 'cdn.jsdelivr.net') {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone();
            if (res.ok) caches.open(VERSION).then((c) => c.put(req, copy));
            return res;
          })
      )
    );
  }
});
