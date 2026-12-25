// Keeps the app files on the phone so it opens fast. Bump VERSION when you change files.
const VERSION = 'sweetnest-20261225-060035';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/theme.css',
  'css/app.css',
  'css/fx.css',
  'css/games.css',
  'js/app.js',
  'js/store.js',
  'js/link.js',
  'js/ui.js',
  'js/chat.js',
  'js/icons.js',
  'js/sound.js',
  'js/haptic.js',
  'js/points.js',
  'js/where.js',
  'js/tune.js',
  'js/lock.js',
  'js/backup.js',
  'js/push.js',
  'js/server.js',
  'js/voice.js',
  'js/version.js',
  'js/update.js', 'js/install-guide.js', 'js/mailbox.js', 'js/wipe.js', 'js/together.js', 'js/tasks.js', 'js/later.js', 'js/extras.js', 'js/extras-ui.js', 'js/badges.js',
  'js/games/index.js',
  'js/games/shared.js',
  'js/games/pad.js',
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
  'js/games/ttl.js',
  'js/games/wordle.js',
  'js/games/guess.js',
  'js/games/visit.js',
  'js/games/dots.js',
  'js/games/brain.js',
  'js/games/likely.js',
  'js/games/riddle.js',
  'js/games/dice.js',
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

// A notification from your love (sent by Sweet Nest's server while the app is closed).
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || '💞 Sweet Nest', {
      body: d.body || '',
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: d.tag || 'sweetnest',
      renotify: true,
      data: { path: d.path || '#/home' },
    })
  );
});

// Tapping it opens Sweet Nest on the right screen (or brings the open app forward).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const path = e.notification.data?.path || '#/home';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope));
      if (open) {
        open.postMessage({ t: 'go', path });
        return open.focus();
      }
      return self.clients.openWindow(new URL('./' + path, self.registration.scope).href);
    })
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
