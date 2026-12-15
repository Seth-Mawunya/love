import './wipe.js'; // must stay first: clears old nests before they're loaded
import { showGuide } from './install-guide.js';
import * as store from './store.js';
import * as link from './link.js';
import { esc, toast, ask, isStandalone, isIOS, ago } from './ui.js';
import * as chat from './chat.js';
import * as where from './where.js';
import * as games from './games/index.js';
import * as push from './push.js';
import * as update from './update.js';
import * as love from './love.js';
import * as together from './together.js';
import * as voice from './voice.js';
import { ICONS } from './icons.js';

const THEME_KEY = 'sweetnest.theme';
const THEMES = [['pink', 'Pink', '#c72c66'], ['lavender', 'Lavender', '#7046cf'], ['ocean', 'Ocean', '#1a6fa3'], ['sunset', 'Sunset', '#c24a17'], ['mint', 'Mint', '#187a5c']];
const applyTheme = (t) => {
  if (t && t !== 'pink') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
};
applyTheme(localStorage.getItem(THEME_KEY));

const app = document.getElementById('app');
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const EMOJIS = ['🍯', '🍬', '🧸', '🐻', '🐰', '🦋', '🌸', '🌻', '🍓', '🍒', '🧁', '🍩', '☀️', '🌙', '⭐', '👑', '🐱', '🐶', '💎', '🦄'];
const SITE = location.origin + location.pathname.replace(/index\.html$/, '');

let deferredInstall = null;
let current = { route: null, cleanup: null };

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

function boot() {
  update.init({ isBusy });
  // An invite link for a nest this phone isn't in yet: offer to add it.
  const invite = cleanCode((location.hash.match(/join=([A-Za-z0-9-]+)/) || [])[1]);
  const known = store.nests().some((n) => n.code === invite);
  if (!store.get().pair) renderWelcome();
  else if (invite && !known) {
    store.startNew();
    renderWelcome({ adding: true });
  } else startApp();
}

/* ---------------- pairing ---------------- */

const newCode = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
};
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const prettyCode = (c) => c.slice(0, 4) + '-' + c.slice(4);

function inviteText(code) {
  const nest = store.nestName();
  const from = store.nameOf(store.me());
  const extra = `&from=${encodeURIComponent(from)}${nest ? `&nest=${encodeURIComponent(nest)}` : ''}`;
  return (
    `💕 Join me on Sweet Nest${nest ? `, in our nest “${nest}”` : ''}!\n\n` +
    `Our code: ${prettyCode(code)}\n\n` +
    `Already have Sweet Nest on your Home Screen? Copy the code, open the app and tap “Paste code”.\n\n` +
    `Not yet? Open ${SITE}#join=${code}${extra} and follow the steps.`
  );
}

// Names that came with an invite link: who invited you and the nest's name.
function inviteInfo() {
  const h = location.hash;
  const get = (k) => {
    const m = h.match(new RegExp(`[&?]${k}=([^&]*)`));
    try { return m ? decodeURIComponent(m[1]).slice(0, 40) : ''; } catch { return ''; }
  };
  return { from: get('from'), nest: get('nest') };
}

const ROLE_LABEL = { a: 'I started the nest', b: 'I joined with a code' };

async function shareInvite(code) {
  const text = inviteText(code);
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Sweet Nest', text });
      return;
    } catch { /* cancelled — fall back to copy */ }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('Invite copied — paste it to your love 💌');
  } catch {
    toast('Copy this code: ' + prettyCode(code));
  }
}

const LOCATION_NOTE = '📍 Location sharing starts on: your love can see where you are when they tap “Where are you?” while Sweet Nest is open on your phone. You’ll get a note each time, and you can turn it off in Settings.';

// Open the nest that is now active. The first time we start the app here; after that a reload gives a clean start.
function enterNest() {
  history.replaceState(null, '', location.pathname + location.search + '#/chat');
  if (started) location.reload();
  else startApp();
}

// On a phone, the Home Screen app keeps its own storage, apart from the browser (and from the browser inside
// WhatsApp or Instagram). A nest set up in the browser never shows up in the app, so we send people to the app first.
const inPhoneBrowser = () => !isStandalone() && (isIOS() || /android/i.test(navigator.userAgent));

function homeScreenSteps() {
  return isIOS()
    ? `<ol class="steps">
        <li>If this opened inside WhatsApp, Instagram or another app, tap <strong>•••</strong> and choose <strong>Open in Safari</strong>.</li>
        <li>In Safari, tap <strong>Share ⬆️</strong>, then <strong>Add to Home Screen</strong>.</li>
        <li>Close this, then open <strong>Sweet Nest</strong> from your Home Screen.</li>
      </ol>
      <button class="btn btn--primary btn--block" type="button" data-guide>Show me how</button>`
    : `<ol class="steps">
        <li>If this opened inside WhatsApp, Instagram or another app, tap <strong>⋮</strong> and choose <strong>Open in Chrome</strong>.</li>
        <li>Tap <strong>Install</strong> below, or Chrome’s menu <strong>⋮</strong> → <strong>Install app</strong> / <strong>Add to Home screen</strong>.</li>
        <li>Open <strong>Sweet Nest</strong> from your Home Screen.</li>
      </ol>
      <button class="btn btn--block" type="button" id="install" hidden>Install Sweet Nest</button>`;
}

function codeToCarry(code, roleLabel) {
  return `
    <p class="code-display">${prettyCode(code)}</p>
    <button class="btn btn--primary btn--block" type="button" data-copy-code="${code}">📋 Copy code</button>
    <p class="card__hint center">Then open the app, tap <strong>Paste code</strong>${roleLabel ? ` and pick <strong>${roleLabel}</strong>` : ''}.</p>`;
}

function browserWarning(code, role) {
  const label = ROLE_LABEL[role];
  return `
    <section class="card card--alert">
      <h2>⚠️ You’re in the browser, not the app</h2>
      <p class="card__hint">This nest only lives in this browser. The Sweet Nest app on your Home Screen keeps its own nests, so open it and join this same nest there:</p>
      ${codeToCarry(code, label)}
      <details class="more">
        <summary>How to add it to your Home Screen</summary>
        ${homeScreenSteps()}
      </details>
    </section>`;
}

function bindCopyCode(root) {
  root.querySelectorAll('[data-copy-code]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(prettyCode(b.dataset.copyCode));
        toast('Code copied 📋');
      } catch {
        toast('Write this code down: ' + prettyCode(b.dataset.copyCode));
      }
    })
  );
}

function renderWelcome({ adding = false } = {}) {
  const hashCode = cleanCode((location.hash.match(/join=([A-Za-z0-9-]+)/) || [])[1]);
  const gate = inPhoneBrowser() && !adding;
  const invited = inviteInfo();
  const standalone = isStandalone();
  const createCard = `
      <section class="card" ${hashCode ? 'hidden' : ''} id="create-card">
        <h2>Start our nest</h2>
        <p class="card__hint">Only <strong>one</strong> of you creates the nest. If your love already sent you a code, join with it instead.</p>
        <form id="create-form" class="stack">
          <label class="field">
            <span class="field__label">Your name</span>
            <input class="input" name="me" required maxlength="24" autocomplete="nickname" placeholder="What should your love call you?">
          </label>
          <label class="field">
            <span class="field__label">Name your nest <small>(optional)</small></span>
            <input class="input" name="nest" maxlength="40" placeholder="Like “Seth &amp; Dorcy” or “Our little world”">
          </label>
          <p class="card__hint">You’ll get a secret code to send to your love. You can change names any time.</p>
          <button class="btn btn--primary btn--block" type="submit" id="create">Create our nest</button>
        </form>
      </section>`;
  const joinCard = `
      <section class="card">
        <h2>Join with a code</h2>
        <form id="join-form" class="stack">
          <label class="field">
            <span class="field__label">Our secret code</span>
            <input class="input input--code" name="code" required autocomplete="off" autocapitalize="characters"
              placeholder="XXXX-XXXX" maxlength="9" value="${hashCode ? prettyCode(hashCode) : ''}">
          </label>
          ${navigator.clipboard?.readText ? '<button class="btn btn--block" type="button" id="paste-code">📋 Paste code</button>' : ''}
          ${invited.from || invited.nest ? `<p class="card__hint center">💌 ${invited.from ? `<strong>${esc(invited.from)}</strong> invited you` : 'You’re invited'}${invited.nest ? ` to “${esc(invited.nest)}”` : ''}</p>` : ''}
          <label class="field">
            <span class="field__label">Your name</span>
            <input class="input" name="me" required maxlength="24" autocomplete="nickname" placeholder="What should your love call you?">
          </label>
          <details class="more">
            <summary>Joining again on a new phone?</summary>
            <fieldset class="field fieldset">
              <legend class="field__label">Who were you?</legend>
              <div class="segmented">
                <label><input type="radio" name="role" value="a"><span>${ROLE_LABEL.a}</span></label>
                <label><input type="radio" name="role" value="b" checked><span>${ROLE_LABEL.b}</span></label>
              </div>
              <p class="card__hint">If you pick the wrong one, Sweet Nest fixes it as soon as you’re both in the app.</p>
            </fieldset>
          </details>
          <button class="btn btn--primary btn--block" type="submit">Join our nest</button>
          <p class="card__hint">${standalone ? 'Got an invite link or already set up a nest in your browser? Type that code here.' : 'Got a new phone? Join again with the same code and pick who you were.'}</p>
        </form>
      </section>`;
  app.innerHTML = `
    <main class="welcome">
      ${adding ? '<button class="btn btn--ghost" type="button" id="back">← Back to my nest</button>' : ''}
      <header class="welcome__hero">
        <span class="welcome__logo" aria-hidden="true">💞</span>
        <h1 class="welcome__title">${adding ? 'Add another nest' : 'Sweet Nest'}</h1>
        <p class="welcome__sub">${adding ? 'Start a new nest or join one with a code. Your other nests stay safe.' : 'A tiny place just for the two of you.'}</p>
      </header>

      ${gate && hashCode ? `
      <section class="card card--alert">
        <h2>💌 Open this invite in the app</h2>
        <p class="card__hint">Links always open in the browser, so carry the code over:</p>
        ${codeToCarry(hashCode, '')}
        <details class="more">
          <summary>Don’t have Sweet Nest on your Home Screen yet?</summary>
          ${homeScreenSteps()}
        </details>
      </section>
      <details class="card more">
        <summary>Use it in this browser instead</summary>
        <p class="card__hint">Only if you’ll always use Sweet Nest from this browser.</p>
        ${joinCard}
      </details>` : gate ? `
      <section class="card card--alert">
        <h2>📲 First, open Sweet Nest from your Home Screen</h2>
        <p class="card__hint">Your nest has to live in the Home Screen app. A nest made here in the browser stays here and won’t show up in the app.</p>
        ${homeScreenSteps()}
      </section>
      <details class="card more">
        <summary>Use it in this browser instead</summary>
        <p class="card__hint">Only if you’ll always use Sweet Nest from this browser.</p>
        ${createCard}${joinCard}
      </details>` : `${adding ? '' : installCard()}
      ${standalone ? joinCard + createCard : createCard + joinCard}`}
      <p class="card__hint center">${LOCATION_NOTE}</p>
    </main>`;

  bindInstall(app);
  bindCopyCode(app);
  app.querySelector('#back')?.addEventListener('click', () => {
    history.replaceState(null, '', location.pathname + location.search + '#/chat');
    location.reload();
  });

  app.querySelector('#create-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const code = newCode();
    store.update((s) => { s.pair = { code, role: 'a', made: true }; s.createdAt = Date.now(); });
    store.setPeople({ a: { name: fd.get('me') }, nest: fd.get('nest') });
    renderCreated(code);
  });

  // Reads a code (or a whole invite message) from the clipboard. An invite always comes from whoever started
  // the nest, so you're the one who joined. A pasted invite also brings their name and the nest's name.
  app.querySelector('#paste-code')?.addEventListener('click', async () => {
    const form = app.querySelector('#join-form');
    try {
      const text = await navigator.clipboard.readText();
      const found = (text.match(/join=([A-Za-z0-9]{8})/) || [])[1] ||
        (text.toUpperCase().match(/\b([A-Z0-9]{4})-([A-Z0-9]{4})\b/) || []).slice(1).join('') ||
        text.trim();
      const code = cleanCode(found);
      if (code.length !== 8) {
        toast('No code found — copy it first, or type it in');
        return;
      }
      form.code.value = prettyCode(code);
      if (/join=|Our code:/i.test(text)) form.role.value = 'b';
      const pick = (k) => { try { return decodeURIComponent((text.match(new RegExp(`[&?]${k}=([^&\\s]*)`)) || [])[1] || '').slice(0, 40); } catch { return ''; } };
      invited.from = pick('from') || invited.from;
      invited.nest = pick('nest') || invited.nest;
      toast('Code pasted 💕 Now tap “Join our nest”');
    } catch {
      toast('Couldn’t read the clipboard — type the code instead');
    }
  });

  app.querySelector('#join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const code = cleanCode(fd.get('code'));
    if (code.length !== 8) {
      toast('The code has 8 letters and numbers, like ABCD-2345');
      return;
    }
    const pair = { code, role: fd.get('role') };
    if (store.hasNest(store.nestIdOf(pair))) {
      store.switchTo(store.nestIdOf(pair));
      toast('You’re already in this nest — opening it');
      if (started) setTimeout(enterNest, 800);
      else location.reload();
      return;
    }
    store.update((s) => { s.pair = pair; s.createdAt = Date.now(); });
    // My own name now; their name and the nest name from the invite until their phone sends the real ones.
    store.setPeople({ [pair.role]: { name: fd.get('me') } });
    const other = pair.role === 'a' ? 'b' : 'a';
    if (invited.from || invited.nest) {
      store.mergePeople({
        ...(invited.from && other === 'a' ? { a: { name: invited.from, emoji: '🍯', ts: 1 } } : {}),
        ...(invited.nest ? { nest: { name: invited.nest, ts: 1 } } : {}),
      });
    }
    enterNest();
  });
}

function renderCreated(code) {
  app.innerHTML = `
    <main class="welcome">
      <header class="welcome__hero">
        <span class="welcome__logo" aria-hidden="true">🪺</span>
        <h1 class="welcome__title">Our nest is ready</h1>
        <p class="welcome__sub">Send this to your love so they can join.</p>
      </header>
      <section class="card">
        <h2>Our secret code</h2>
        <p class="code-display">${prettyCode(code)}</p>
        <ol class="steps">
          <li>They open the link you send.</li>
          <li>They add Sweet Nest to their Home Screen.</li>
          <li>They open it and join with this code.</li>
        </ol>
        <button class="btn btn--primary btn--block" type="button" id="share">💌 Send the invite</button>
        <button class="btn btn--block" type="button" id="go">Go to our nest</button>
      </section>
      ${inPhoneBrowser() ? browserWarning(code, 'a') : ''}
    </main>`;
  bindCopyCode(app);
  bindInstall(app);
  app.querySelector('#share').addEventListener('click', () => shareInvite(code));
  app.querySelector('#go').addEventListener('click', enterNest);
}

function notifyControls() {
  const st = push.state();
  const say = {
    on: '✅ On for this phone.',
    off: '',
    blocked: 'Notifications are blocked for Sweet Nest. Allow them in your phone’s settings, then come back here.',
    'install-first': 'On iPhone, notifications work from the Home Screen app. Add Sweet Nest to your Home Screen, open it from there, and turn them on.',
    unsupported: 'This browser can’t show notifications. Use the ntfy app below instead.',
  }[st];
  return `
      ${say ? `<p class="card__hint"><strong>${say}</strong></p>` : ''}
      ${st === 'off' ? '<button class="btn btn--primary btn--block" type="button" id="notify-on">Turn on notifications</button>' : ''}
      <div class="btn-row">
        <button class="btn" type="button" id="test-push">Send me a test</button>
        ${st === 'on' ? '<button class="btn btn--ghost" type="button" id="notify-off">Turn off</button>' : ''}
      </div>`;
}

function installCard() {
  if (isStandalone()) return '';
  const ios = isIOS();
  return `
    <section class="card" id="install-card">
      <h2>📲 Put it on your Home Screen</h2>
      <p class="card__hint">${
        ios
          ? 'Add it from Safari’s Share menu so it opens like a real app. It takes three taps.'
          : 'Install it so it opens like a real app: tap the button below, or open your browser menu and choose “Install app” or “Add to Home screen”.'
      }</p>
      ${ios ? '<button class="btn btn--primary btn--block" type="button" data-guide>Show me how</button>' : '<button class="btn btn--block" type="button" id="install" hidden>Install Sweet Nest</button>'}
    </section>`;
}

function bindInstall(root) {
  root.querySelectorAll('[data-guide]').forEach((b) => b.addEventListener('click', showGuide));
  const btn = root.querySelector('#install');
  if (!btn) return;
  const show = () => { if (deferredInstall) btn.hidden = false; };
  show();
  window.addEventListener('beforeinstallprompt', show);
  btn.addEventListener('click', async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null;
    btn.hidden = true;
  });
}

/* ---------------- app shell ---------------- */

// Like an iPhone app: the chat comes first. "Where" opens from the chat's top bar or the + tray.
const TABS = [
  ['chat', 'chat', 'Chat'],
  ['home', 'heart', 'Us'],
  ['games', 'games', 'Games'],
  ['love', 'letter', 'Love'],
  ['settings', 'gear', 'Settings'],
];
const ROUTES = [...TABS.map((t) => t[0]), 'where'];

let started = false;

function startApp() {
  app.innerHTML = `
    <div class="shell">
      <header class="topbar" id="topbar">
        <a class="topbar__back" id="back" href="#/chat" hidden>${ICONS.back}<span>Chat</span></a>
        <h1 class="topbar__title" id="title">Sweet Nest</h1>
        <a class="contact" id="contact" href="#/home" hidden aria-label="Open Us">
          <span class="contact__avatar avatar--${store.them()}" id="contact-avatar" aria-hidden="true"></span>
          <span class="contact__name"><span id="contact-name"></span>${ICONS.chevron}</span>
          <span class="contact__status" id="contact-status"></span>
        </a>
        <div class="topbar__actions" id="actions" hidden>
          <a class="icon-btn" href="#/where" aria-label="Where are you?">${ICONS.pin}</a>
          <button class="icon-btn" type="button" id="call-btn" aria-label="Voice call">${ICONS.phone}</button>
        </div>
        <span class="pill" id="status" role="status"></span>
      </header>
      <main class="view" id="view"></main>
      <div class="callbar" id="callbar" hidden></div>
      <nav class="tabbar" aria-label="Main">
        ${TABS.map(
          ([id, icon, label]) =>
            `<a href="#/${id}" data-route="${id}"><span class="tabbar__icon" aria-hidden="true">${ICONS[icon]}</span><span>${label}</span>${
              id === 'chat' ? '<span class="badge" id="unread" hidden></span>' : ''
            }</a>`
        ).join('')}
      </nav>
    </div>`;

  document.getElementById('call-btn').addEventListener('click', () => {
    if (voice.inCall()) return toast('You’re already on a call 📞');
    voice.start();
  });

  if (!started) {
    started = true;
    push.init();
    love.init(appApi);
    chat.init(appApi);
    where.init(appApi);
    games.init(appApi);
    together.init(appApi);
    voice.init();
    link.on('_open', () => {
      store.markMet();
      link.send({ t: 'people', people: store.get().people });
    });
    // Joined in a seat that was already taken (both picked Honey, say): move to the free one.
    link.on('_seat', () => {
      store.takeOtherSeat();
      sessionStorage.setItem('sweetnest.seatMoved', '1');
      location.reload();
    });
    link.on('people', (d) => {
      if (store.mergePeople(d.people)) {
        refreshTitle();
        if (current.route === 'home' || current.route === 'settings') render();
      }
    });
    link.onPresence(renderStatus);
    store.subscribe(renderUnread);
    window.addEventListener('hashchange', render);
    link.start();
  }
  renderStatus(link.getPresence());
  voice.paint();
  if (sessionStorage.getItem('sweetnest.seatMoved')) {
    sessionStorage.removeItem('sweetnest.seatMoved');
    toast('Your love was already in that seat, so Sweet Nest switched you to the other one 💕', { ms: 6000 });
  }
  renderUnread();
  render();
}

// Busy = in a game, typing, or answering a question. We don't reload the app under you then.
function isBusy() {
  if (document.querySelector('dialog[open]')) return true;
  if (voice.inCall()) return true; // never reload in the middle of a call
  if (current.route === 'games' && current.arg) return true;
  if ((document.querySelector('#msg')?.value || '').trim()) return true;
  const el = document.activeElement;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && !!el.value;
}

const appApi = {
  route: () => current.route,
  go: (hash) => { location.hash = hash; },
  rerender: () => render(),
};

function parseHash() {
  const [route = 'chat', arg = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { route: ROUTES.includes(route) ? route : 'chat', arg };
}

function render() {
  if (!store.get().pair) return;
  const view = document.getElementById('view');
  if (!view) return;
  const { route, arg } = parseHash();
  current.cleanup?.();
  current = { route, arg, cleanup: null };
  view.className = 'view';
  document.querySelector('.shell')?.setAttribute('data-route', route);
  view.innerHTML = '';
  view.scrollTop = 0;
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.route === route) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const screens = { home: renderHome, chat: chat.render, where: where.render, love: together.render, games: games.render, settings: renderSettings };
  const cleanup = screens[route](view, arg);
  current.cleanup = typeof cleanup === 'function' ? cleanup : null;
  refreshTitle();
}

function refreshTitle() {
  const t = document.getElementById('title');
  if (!t) return;
  const them = store.nameOf(store.them());
  const titles = { home: 'Us', chat: them, where: 'Location', love: 'Love Notes', games: 'Games', settings: 'Settings' };
  const isChat = current.route === 'chat';
  t.textContent = titles[current.route] || 'Sweet Nest';
  document.title = `Sweet Nest · ${t.textContent}`;
  // The chat gets an iMessage-style header: their picture and name in the middle, call and location on the right.
  t.hidden = isChat;
  document.getElementById('contact').hidden = !isChat;
  document.getElementById('actions').hidden = !isChat;
  document.getElementById('status').hidden = isChat;
  document.getElementById('back').hidden = current.route !== 'where';
  document.getElementById('topbar').classList.toggle('topbar--chat', isChat);
  document.getElementById('contact-avatar').textContent = store.emojiOf(store.them());
  document.getElementById('contact-name').textContent = them;
  renderStatus(link.getPresence());
}

// Just one calm answer: together or not. Nothing shows until it's clear, so opening the app doesn't flicker.
function renderStatus(p) {
  const el = document.getElementById('status');
  if (!el) return;
  const them = store.nameOf(store.them());
  const map = {
    together: ['pill--online', 'Together now'],
    away: ['pill--away', `${them} is away`],
    offline: ['pill--away', 'You’re offline'],
    taken: ['pill--away', 'In use on another phone'],
  };
  const [cls, label] = map[p] || ['pill--quiet', '…'];
  el.className = 'pill ' + cls;
  el.textContent = label;
  const sub = document.getElementById('contact-status');
  if (sub) {
    sub.textContent = p === 'together' ? 'Here now' : p === 'offline' ? 'You’re offline' : lastHere();
    sub.classList.toggle('contact__status--on', p === 'together');
  }
  if (current.route === 'home') {
    const heart = document.querySelector('.couple__heart');
    heart?.classList.toggle('couple__heart--away', p !== 'together');
    const seen = document.getElementById('seen');
    if (seen) seen.textContent = seenText();
  }
}

function renderUnread() {
  const b = document.getElementById('unread');
  if (!b) return;
  const n = store.get().unread;
  b.hidden = !n;
  b.textContent = n > 9 ? '9+' : String(n);
}

function lastHere() {
  const last = store.get().lastSeen;
  return last ? `Last here ${ago(last)}` : 'Hasn’t opened Sweet Nest yet';
}

function seenText() {
  const them = store.nameOf(store.them());
  if (link.isTogether()) return `${them} is here with you right now 💞`;
  const last = store.get().lastSeen;
  return last ? `${them} was last here ${ago(last)}.` : `Waiting for ${them} to open Sweet Nest.`;
}

/* ---------------- home ---------------- */

const BUZZES = [
  ['love', '💗', 'Thinking of you'],
  ['kiss', '😘', 'Kiss'],
  ['hug', '🤗', 'Hug'],
  ['miss', '🥺', 'Miss you'],
];

function personButton(role, tag) {
  return `
    <button class="person" type="button" data-edit aria-label="Edit names">
      <span class="avatar avatar--${role}" aria-hidden="true">${esc(store.emojiOf(role))}</span>
      <span class="person__name">${esc(store.nameOf(role))}</span>
      <span class="person__tag">${tag}${store.get().moods[role]?.e ? ` · ${esc(store.get().moods[role].e)}` : ''}</span>
    </button>`;
}

function renderHome(view) {
  const me = store.me();
  const them = store.them();
  const unread = store.get().unread;
  const extra = love.homeCards();
  view.innerHTML = `
    ${inPhoneBrowser() ? browserWarning(store.get().pair.code, me) : ''}
    ${store.nestName() ? `<h2 class="nest-title">🪺 ${esc(store.nestName())}</h2>` : ''}
    <section class="card couple" aria-label="Us">
      ${personButton(me, 'You')}
      <span class="couple__heart ${link.isTogether() ? '' : 'couple__heart--away'}" aria-hidden="true">💞</span>
      ${personButton(them, 'Your love')}
    </section>
    <p class="card__hint center" id="seen">${esc(seenText())}</p>
    ${extra.top}

    <section class="actions" aria-label="What to do">
      <a class="action" href="#/chat">
        <span class="action__icon" aria-hidden="true">💬</span>
        <span class="action__title">Chat</span>
        <span class="action__sub">${unread ? `${unread} new` : 'Say something sweet'}</span>
      </a>
      <a class="action" href="#/where">
        <span class="action__icon" aria-hidden="true">📍</span>
        <span class="action__title">Where are you?</span>
        <span class="action__sub">See ${esc(store.nameOf(them))} on the map</span>
      </a>
      <a class="action" href="#/love">
        <span class="action__icon" aria-hidden="true">💌</span>
        <span class="action__title">Love notes</span>
        <span class="action__sub">Letters, bucket list, date ideas</span>
      </a>
      <a class="action" href="#/games">
        <span class="action__icon" aria-hidden="true">🎮</span>
        <span class="action__title">Play together</span>
        <span class="action__sub">Twelve games to play</span>
      </a>
    </section>

    <section class="card">
      <h2>Send a little something</h2>
      <div class="buzz-row">
        ${BUZZES.map(
          ([k, e, l]) => `<button class="buzz" type="button" data-buzz="${k}"><span class="buzz__emoji" aria-hidden="true">${e}</span>${l}</button>`
        ).join('')}
      </div>
    </section>
    ${extra.bottom}
    ${push.state() === 'off' ? `
    <section class="card" id="notify-card">
      <h2>🔔 Get notified when the app is closed</h2>
      <p class="card__hint">Know the moment ${esc(store.nameOf(them))} sends you something, even when Sweet Nest is closed.</p>
      <button class="btn btn--primary btn--block" type="button" id="notify-on">Turn on notifications</button>
    </section>` : ''}
    ${inPhoneBrowser() ? '' : installCard()}`;

  view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => appApi.go('#/settings')));
  view.querySelectorAll('[data-buzz]').forEach((b) =>
    b.addEventListener('click', () => chat.sendBuzz(b.dataset.buzz))
  );
  bindInstall(view);
  bindCopyCode(view);
  view.querySelector('#notify-on')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const why = await push.enable();
    e.target.disabled = false;
    if (why) return toast(why, { ms: 6000 });
    toast('🔔 Notifications are on');
    view.querySelector('#notify-card')?.remove();
  });
  return love.bindHome(view);
}

/* ---------------- settings ---------------- */

function nameEditor(role, label) {
  const p = store.person(role);
  return `
    <fieldset class="field fieldset" data-role="${role}">
      <legend class="field__label">${label}</legend>
      <input class="input" name="name-${role}" value="${esc(p.name)}" maxlength="24" required aria-label="${label} name">
      <div class="emoji-picker" role="group" aria-label="${label} emoji">
        ${EMOJIS.map(
          (e) => `<button type="button" data-emoji="${e}" aria-pressed="${e === p.emoji}">${e}</button>`
        ).join('')}
      </div>
    </fieldset>`;
}

function nestsCard() {
  const active = store.activeId();
  const list = store.nests().sort((x, y) => (x.id === active ? -1 : y.id === active ? 1 : (y.lastSeen || 0) - (x.lastSeen || 0)));
  return `
    <section class="card" id="nests">
      <h2>🪺 My nests</h2>
      <p class="card__hint">${list.length > 1 ? `You have ${list.length} nests on this phone. Only the open one is connected.` : 'You can add more nests, each with its own code, chat and games.'}</p>
      <ul class="nest-list">
        ${list
          .map((n) => {
            const partner = n.partner || { name: n.role === 'a' ? 'Sugar' : 'Honey', emoji: '💗' };
            const meP = n.me || { name: n.role === 'a' ? 'Honey' : 'Sugar' };
            const isActive = n.id === active;
            return `
            <li class="nest-item">
              <span class="avatar avatar--small avatar--${n.role === 'a' ? 'b' : 'a'}" aria-hidden="true">${esc(partner.emoji)}</span>
              <span class="nest-item__text">
                <strong>${n.nest ? `${esc(n.nest)} <small>· with ${esc(partner.name)}</small>` : esc(partner.name)}</strong>
                <small>${prettyCode(n.code)} · you’re ${esc(meP.name)}${n.lastSeen ? ` · last together ${ago(n.lastSeen)}` : ''}</small>
              </span>
              ${isActive ? '<span class="pill pill--online">Open</span>' : `<button class="btn" type="button" data-switch="${esc(n.id)}">Open</button>`}
            </li>`;
          })
          .join('')}
      </ul>
      <button class="btn btn--block" type="button" id="add-nest">＋ Start or join another nest</button>
    </section>`;
}

function renderSettings(view) {
  const s = store.get();
  const me = store.me();
  const them = store.them();
  const picked = { a: s.people.a.emoji, b: s.people.b.emoji };

  view.innerHTML = `
    ${nestsCard()}

    <form class="card" id="names">
      <h2>Our names</h2>
      <p class="card__hint">Call yourselves whatever you like. Either of you can change any name, and it updates on both phones.</p>
      <label class="field">
        <span class="field__label">🪺 Our nest’s name</span>
        <input class="input" name="nest" maxlength="40" placeholder="Like “Seth &amp; Dorcy” or “Our little world”" value="${esc(store.nestName())}">
      </label>
      ${nameEditor(me, 'You')}
      ${nameEditor(them, 'Your love')}
      <button class="btn btn--primary btn--block" type="submit">Save names</button>
    </form>

    <form class="card" id="special">
      <h2>💞 Our special days</h2>
      <label class="field">
        <span class="field__label">Together since</span>
        <input class="input" type="date" name="since" value="${esc(s.special.since)}" max="${love.dayKey()}">
      </label>
      <label class="field">
        <span class="field__label">Next special day</span>
        <input class="input" name="label" maxlength="40" placeholder="Anniversary, next date, birthday…" value="${esc(s.special.label)}">
      </label>
      <label class="field">
        <span class="field__label">Date</span>
        <input class="input" type="date" name="date" value="${esc(s.special.date)}">
      </label>
      <button class="btn btn--primary btn--block" type="submit">Save special days</button>
      <p class="card__hint">Shows on both phones: your days together and a countdown.</p>
    </form>

    <section class="card">
      <h2>🎨 Colours</h2>
      <div class="theme-picker" role="group" aria-label="Colour theme">
        ${THEMES.map(([id, label, c]) => `<button type="button" class="theme-chip" data-theme-pick="${id}" aria-pressed="${(localStorage.getItem(THEME_KEY) || 'pink') === id}"><span class="theme-chip__dot" style="background:${c}"></span>${label}</button>`).join('')}
      </div>
      <p class="card__hint">Just for this phone.</p>
    </section>

    <section class="card">
      <h2>Location</h2>
      <label class="toggle">
        <span>Share my location with ${esc(store.nameOf(them))} when they tap “Where are you?”</span>
        <input type="checkbox" id="auto" ${s.autoShare ? 'checked' : ''}>
      </label>
      <p class="card__hint">On by default. Your location is only sent while Sweet Nest is open on your phone, and you get a note each time ${esc(store.nameOf(them))} looks. Turn it off and your phone asks you first every time.</p>
    </section>

    <section class="card" id="notify">
      <h2>🔔 Notifications</h2>
      <p class="card__hint">Get a notification when ${esc(store.nameOf(them))} sends you something and Sweet Nest is closed.</p>
      ${notifyControls()}
      <label class="toggle">
        <span>Send ${esc(store.nameOf(them))} a notification when they’re not in the app</span>
        <input type="checkbox" id="push-send" ${s.push.send ? 'checked' : ''}>
      </label>
      <label class="toggle">
        <span>Show the message text in notifications</span>
        <input type="checkbox" id="push-preview" ${s.push.preview ? 'checked' : ''}>
      </label>
      <p class="card__hint">Turn off message text to send “sent you something sweet 💌” instead.</p>
      <details class="more">
        <summary>Phone can’t do it? Use the ntfy app instead</summary>
        <ol class="steps">
          <li>Install ntfy: <a href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noopener">App Store</a> · <a href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noopener">Google Play</a></li>
          <li>Open ntfy, tap <strong>+</strong> and subscribe to this name (keep the server as ntfy.sh):</li>
        </ol>
        <p class="code-display code-display--small" id="topic">…</p>
        <div class="btn-row">
          <button class="btn" type="button" id="copy-topic">Copy name</button>
          ${isIOS() ? '' : '<a class="btn" id="open-ntfy" href="#">Open in ntfy</a>'}
        </div>
      </details>
    </section>

    <section class="card">
      <h2>Sounds</h2>
      <label class="toggle">
        <span>Play a little chime for new messages</span>
        <input type="checkbox" id="sound" ${s.sound ? 'checked' : ''}>
      </label>
    </section>

    <section class="card">
      <h2>Our nest</h2>
      <p class="code-display">${prettyCode(s.pair.code)}</p>
      <p class="card__hint">You are ${esc(store.emojiOf(me))} ${esc(store.nameOf(me))} on this phone. Keep this code secret: it’s how your two phones find each other.</p>
      <button class="btn btn--block" type="button" id="invite">💌 Send the invite again</button>
    </section>

    <section class="card">
      <h2>Careful</h2>
      <div class="btn-row">
        <button class="btn btn--danger" type="button" id="clear">Clear chat on this phone</button>
        <button class="btn btn--danger" type="button" id="leave">Leave this nest</button>
      </div>
    </section>`;

  const form = view.querySelector('#names');
  form.querySelectorAll('.emoji-picker').forEach((picker) => {
    const role = picker.closest('[data-role]').dataset.role;
    picker.addEventListener('click', (e) => {
      const b = e.target.closest('[data-emoji]');
      if (!b) return;
      picked[role] = b.dataset.emoji;
      picker.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const people = store.setPeople({
      a: { name: fd.get('name-a'), emoji: picked.a },
      b: { name: fd.get('name-b'), emoji: picked.b },
      nest: fd.get('nest'),
    });
    link.send({ t: 'people', people });
    toast('Names saved 💕');
    refreshTitle();
  });

  view.querySelector('#special').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    love.saveSpecial({ since: String(fd.get('since') || ''), label: String(fd.get('label') || ''), date: String(fd.get('date') || '') });
    toast('Saved 💞');
  });
  view.querySelectorAll('[data-theme-pick]').forEach((b) =>
    b.addEventListener('click', () => {
      localStorage.setItem(THEME_KEY, b.dataset.themePick);
      applyTheme(b.dataset.themePick);
      view.querySelectorAll('[data-theme-pick]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    })
  );
  view.querySelector('#auto').addEventListener('change', (e) => store.update((st) => { st.autoShare = e.target.checked; }));
  push.topicFor(me).then((topic) => {
    const t = view.querySelector('#topic');
    if (t) t.textContent = topic;
    const open = view.querySelector('#open-ntfy');
    if (open) open.href = `ntfy://ntfy.sh/${topic}`;
    view.querySelector('#copy-topic').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(topic);
        toast('Name copied — paste it in ntfy');
      } catch {
        toast('Select the name above and copy it');
      }
    });
  });
  view.querySelector('#notify-on')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    const why = await push.enable();
    e.target.disabled = false;
    if (why) return toast(why, { ms: 6000 });
    toast('🔔 Notifications are on');
    render();
  });
  view.querySelector('#notify-off')?.addEventListener('click', async () => {
    await push.disable();
    toast('Notifications are off on this phone');
    render();
  });
  view.querySelector('#test-push').addEventListener('click', async (e) => {
    e.target.disabled = true;
    const ok = await push.testMine();
    e.target.disabled = false;
    if (ok) {
      store.update((st) => { st.push.setupDone = true; });
      toast('Sent! You should see it in a moment 🔔');
    } else toast('Couldn’t send it. Turn notifications on first, and check your internet.');
  });
  view.querySelector('#push-send').addEventListener('change', (e) => store.update((st) => { st.push.send = e.target.checked; }));
  view.querySelector('#push-preview').addEventListener('change', (e) => store.update((st) => { st.push.preview = e.target.checked; }));
  view.querySelector('#sound').addEventListener('change', (e) => store.update((st) => { st.sound = e.target.checked; }));
  view.querySelector('#invite').addEventListener('click', () => shareInvite(s.pair.code));

  view.querySelector('#clear').addEventListener('click', async () => {
    const ok = await ask({
      title: 'Clear chat?',
      text: 'This removes the messages from this phone only. It can’t be undone.',
      actions: [{ label: 'Clear chat', value: true, style: 'danger' }, { label: 'Keep it', value: false }],
    });
    if (ok) {
      store.update((st) => { st.messages = []; st.unread = 0; });
      toast('Chat cleared on this phone');
    }
  });

  view.querySelectorAll('[data-switch]').forEach((b) =>
    b.addEventListener('click', () => {
      link.stop();
      store.switchTo(b.dataset.switch);
      location.hash = '#/home';
      location.reload();
    })
  );
  view.querySelector('#add-nest').addEventListener('click', () => {
    current.cleanup?.();
    link.stop();
    store.startNew();
    history.replaceState(null, '', location.pathname + location.search);
    renderWelcome({ adding: true });
  });

  view.querySelector('#leave').addEventListener('click', async () => {
    const others = store.nests().length - 1;
    const ok = await ask({
      title: 'Leave this nest?',
      text: `This phone will forget this nest’s code, names and chat. You can join again with the same code.${others ? ` Your other ${others === 1 ? 'nest stays' : others + ' nests stay'}.` : ''}`,
      actions: [{ label: 'Leave', value: true, style: 'danger' }, { label: 'Stay', value: false }],
    });
    if (ok) {
      link.stop();
      store.removeNest(store.activeId());
      location.hash = '';
      location.reload();
    }
  });
}

boot();
