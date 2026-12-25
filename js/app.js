import './wipe.js'; // must stay first: clears old nests before they're loaded
import * as lock from './lock.js'; // straight after: the lock screen covers the app before anything shows

// Keyboard: fit the app into the part of the screen the keyboard leaves free, so the typing box,
// the newest messages and the video all stay in view (iPhone and newer Android otherwise slide the page up).
if (window.visualViewport) {
  const vv = window.visualViewport;
  const root = document.documentElement;
  const fit = () => {
    const kb = vv.scale < 1.05 && innerHeight - vv.height > 120;
    root.classList.toggle('kb', kb);
    root.style.setProperty('--app-h', kb ? `${Math.round(vv.height)}px` : '');
    if (kb && (scrollY || vv.offsetTop)) scrollTo(0, 0);
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
}

// Slower phones (few cores or little memory) get a lighter look: no background blur, no moving aurora.
if ((navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 2) document.documentElement.classList.add('lite');
import { showGuide } from './install-guide.js';
import * as store from './store.js';
import * as link from './link.js';
import { esc, toast, ask, isStandalone, isIOS, ago, face } from './ui.js';
import * as chat from './chat.js';
import * as where from './where.js';
import * as games from './games/index.js';
import * as tune from './tune.js';
import * as backup from './backup.js';
import * as push from './push.js';
import * as update from './update.js';
import * as love from './love.js';
import * as together from './together.js';
import * as tasks from './tasks.js';
import * as later from './later.js';
import * as extras from './extras.js';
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
    setTimeout(() => backup.offerRestore(), 1500); // a new phone: bring back the chats if there's a backup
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
// Screens opened from another one (the Us page, or a card in the chat): they get a back button.
const PUSHED = ['where', 'tasks', ...Object.keys(extras.SCREENS)];
const ROUTES = [...TABS.map((t) => t[0]), ...PUSHED];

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
          <a class="icon-btn" href="#/where" id="pin-btn" aria-label="Where are you?">${ICONS.pin}</a>
          <button class="icon-btn" type="button" id="call-btn" aria-label="Voice call">${ICONS.phone}</button>
        </div>
        <span class="pill" id="status" role="status"></span>
      </header>
      <div class="tunebar" id="tunebar" hidden></div>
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
    later.init(appApi);
    extras.init(appApi);
    chat.init(appApi);
    where.init(appApi);
    games.init(appApi);
    together.init(appApi);
    tasks.init(appApi);
    tune.init(appApi);
    backup.init();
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
    setTimeout(() => import('./extras-ui.js').catch(() => {}), 5000); // badges, and screens that open at once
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
  editSheet: (o) => editSheet(o),
};

function parseHash() {
  const [route = 'chat', arg = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { route: ROUTES.includes(route) ? route : 'chat', arg };
}

const TAB_ORDER = ['chat', 'home', 'games', 'love', 'settings'];
let cameFrom = 'home'; // a pushed screen opens from the Us page or the chat; back goes there

// Best of us, Wishlist… their screens load the first time one opens.
const extraScreen = (view, arg, route) => {
  let off = null;
  let gone = false;
  import('./extras-ui.js').then((m) => { if (!gone) off = m.render(view, route); }, () => {
    if (!gone) view.innerHTML = '<p class="card__hint center">This screen couldn’t load. Check your internet and open it again.</p>';
  });
  return () => { gone = true; off?.(); };
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function render() {
  if (!store.get().pair) return;
  const view = document.getElementById('view');
  if (!view) return;
  const { route, arg } = parseHash();
  const was = current.route;
  const moved = !!was && (route !== was || arg !== current.arg);
  if (!moved || calm.matches || !document.startViewTransition || document.hidden) return paint(view, route, arg, moved);
  // A new screen: slide forward (a tab to the right, or into a game or Location) or back, like a native app.
  const rank = (r, a) => (PUSHED.includes(r) || a ? 10 : TAB_ORDER.indexOf(r));
  document.documentElement.dataset.nav = rank(route, arg) < rank(was, current.arg) ? 'back' : 'forward';
  document.startViewTransition(() => paint(view, route, arg, true));
}

function paint(view, route, arg, moved) {
  current.cleanup?.();
  if (PUSHED.includes(route) && current.route !== route) cameFrom = current.route === 'chat' || route === 'where' ? 'chat' : 'home';
  current = { route, arg, cleanup: null };
  view.className = moved ? 'view view--enter' : 'view'; // the cards arrive one after another
  document.querySelector('.shell')?.setAttribute('data-route', route);
  document.querySelector('.shell')?.toggleAttribute('data-pushed', PUSHED.includes(route));
  view.innerHTML = '';
  view.scrollTop = 0;
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.route === route) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const screens = { home: renderHome, chat: chat.render, where: where.render, love: together.render, tasks: tasks.render, games: games.render, settings: renderSettings };
  const cleanup = (screens[route] || extraScreen)(view, arg, route);
  current.cleanup = typeof cleanup === 'function' ? cleanup : null;
  refreshTitle();
}

function refreshTitle() {
  const t = document.getElementById('title');
  if (!t) return;
  const them = store.nameOf(store.them());
  const titles = { home: 'Us', chat: them, where: 'Location', tasks: 'Tasks', love: 'Love Notes', games: 'Games', settings: 'Settings', ...extras.SCREENS };
  const isChat = current.route === 'chat';
  const inGame = current.route === 'games' && !!current.arg;
  // A screen opened from another one (like a game, or Location) gets the iPhone's back button and a small
  // title in the middle; the main tabs get a large title.
  const pushed = PUSHED.includes(current.route) || inGame;
  t.textContent = inGame ? games.titleOf(current.arg) || 'Games' : titles[current.route] || 'Sweet Nest';
  document.title = `Sweet Nest · ${t.textContent}`;
  // The chat gets an iMessage-style header: their picture and name in the middle, call and location on the right.
  t.hidden = isChat;
  document.getElementById('contact').hidden = !isChat;
  document.getElementById('actions').hidden = !(isChat || inGame);
  document.getElementById('pin-btn').hidden = !isChat;
  // Their status shows where it matters (the chat header, the Us page), like in Messages and WhatsApp.
  document.getElementById('status').hidden = true;
  const back = document.getElementById('back');
  back.hidden = !pushed;
  const toUs = !inGame && cameFrom === 'home';
  back.href = inGame ? '#/games' : toUs ? '#/home' : '#/chat';
  back.querySelector('span').textContent = inGame ? 'Games' : toUs ? 'Us' : 'Chat';
  document.getElementById('topbar').classList.toggle('topbar--chat', isChat);
  document.getElementById('topbar').classList.toggle('topbar--pushed', pushed);
  document.getElementById('contact-avatar').innerHTML = face(store.them());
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
    if (seen) {
      seen.textContent = seenText();
      seen.classList.toggle('us-card__status--on', p === 'together');
    }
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

function renderHome(view) {
  const me = store.me();
  const them = store.them();
  const unread = store.get().unread;
  const extra = love.homeCards();
  view.innerHTML = `
    ${inPhoneBrowser() ? browserWarning(store.get().pair.code, me) : ''}
    ${push.state() === 'off' ? `
    <section class="card card--tip" id="notify-card">
      <span class="card--tip__icon" aria-hidden="true">🔔</span>
      <div class="card--tip__text">
        <strong>Turn on notifications</strong>
        <small>Know the moment ${esc(store.nameOf(them))} sends you something, even when Sweet Nest is closed.</small>
      </div>
      <button class="btn btn--primary btn--small" type="button" id="notify-on">Turn on</button>
    </section>` : ''}

    <!-- Like a contact card: the two of you on top, your status, then round buttons for what you do most. -->
    <section class="us-card" aria-label="Us">
      <button class="us-card__faces" type="button" data-edit aria-label="Edit names">
        <span class="avatar avatar--${me}" aria-hidden="true">${face(me)}</span>
        <span class="avatar avatar--${them}" aria-hidden="true">${face(them)}</span>
        <span class="couple__heart ${link.isTogether() ? '' : 'couple__heart--away'}" aria-hidden="true">💞</span>
      </button>
      <h2 class="us-card__name">${esc(store.nestName() || `${store.nameOf(me)} & ${store.nameOf(them)}`)}</h2>
      <p class="us-card__status ${link.isTogether() ? 'us-card__status--on' : ''}" id="seen">${esc(seenText())}</p>
      <nav class="quick" aria-label="Quick actions">
        <a class="quick__btn" href="#/chat"><span class="quick__icon" aria-hidden="true">${ICONS.chat}${unread ? `<span class="badge">${unread}</span>` : ''}</span>Message</a>
        <button class="quick__btn" type="button" id="quick-call"><span class="quick__icon" aria-hidden="true">${ICONS.phone}</span>Call</button>
        <button class="quick__btn" type="button" id="quick-music"><span class="quick__icon" aria-hidden="true">${ICONS.music}</span>Music</button>
        <a class="quick__btn" href="#/where"><span class="quick__icon" aria-hidden="true">${ICONS.pin}</span>Location</a>
        <a class="quick__btn" href="#/games"><span class="quick__icon" aria-hidden="true">${ICONS.games}</span>Play</a>
      </nav>
    </section>
    ${extra.top}
    ${tasks.homeCard()}
    ${extras.homeCard()}

    <section class="group">
      <h2 class="group__title">Send a little something</h2>
      <div class="buzz-row">
        ${BUZZES.map(
          ([k, e, l]) => `<button class="buzz" type="button" data-buzz="${k}"><span class="buzz__emoji" aria-hidden="true">${e}</span>${l}</button>`
        ).join('')}
      </div>
    </section>
    ${extra.bottom}
    ${inPhoneBrowser() ? '' : installCard()}`;

  view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => appApi.go('#/settings')));
  view.querySelector('#quick-call').addEventListener('click', () => document.getElementById('call-btn').click());
  view.querySelector('#quick-music').addEventListener('click', () => tune.open());
  view.querySelectorAll('[data-buzz]').forEach((b) =>
    b.addEventListener('click', () => chat.sendBuzz(b.dataset.buzz))
  );
  tasks.bindHome(view);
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

/* ---------------- settings ----------------
   Laid out like the iPhone's own Settings: your profile on top, then grouped rows with a ›, switches for
   on/off things, and red rows at the bottom for the careful ones. Tapping a row opens a small sheet to edit it. */

const fmtDate = (d) => {
  if (!d) return '';
  try { return new Date(d + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return d; }
};

// One row in a group. kind: 'nav' (opens something, shows ›), 'switch', 'action' (coloured text), 'danger'.
function row({ id = '', icon = '', tint = '', label, value = '', kind = 'nav', checked = false, attrs = '' }) {
  const ico = icon ? `<span class="row__icon" style="--tint:${tint || 'var(--c-primary)'}" aria-hidden="true">${icon}</span>` : '';
  if (kind === 'switch') {
    return `<label class="row" ${attrs}>${ico}<span class="row__label">${label}</span>
      <input class="switch" type="checkbox" switch id="${id}" ${checked ? 'checked' : ''}></label>`;
  }
  return `<button type="button" class="row row--${kind}" ${id ? `id="${id}"` : ''} ${attrs}>${ico}
    <span class="row__label">${label}</span>
    ${value ? `<span class="row__value">${value}</span>` : ''}
    ${kind === 'nav' ? `<span class="row__chev" aria-hidden="true">${ICONS.chevron}</span>` : ''}
  </button>`;
}

const group = (title, rows, foot = '') => `
  <section class="group">
    ${title ? `<h2 class="group__title">${title}</h2>` : ''}
    <div class="group__box">${rows.join('')}</div>
    ${foot ? `<p class="group__foot">${foot}</p>` : ''}
  </section>`;

// A bottom sheet with a few fields and Cancel / Save, like editing a contact.
function editSheet({ title, body, onOpen, done = 'Save' }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'sheet sheet--form';
    d.innerHTML = `
      <form method="dialog" class="sheet__form">
        <div class="sheet__bar">
          <button type="button" class="sheet__btn" data-cancel>Cancel</button>
          <h2 class="sheet__heading">${esc(title)}</h2>
          <button type="submit" class="sheet__btn sheet__btn--done">${done}</button>
        </div>
        <div class="sheet__body">${body}</div>
      </form>`;
    let value = null;
    const form = d.querySelector('form');
    d.querySelector('[data-cancel]').addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      value = Object.fromEntries(new FormData(form));
      d.close();
    });
    d.addEventListener('close', () => { d.remove(); resolve(value); });
    document.body.appendChild(d);
    d.showModal();
    onOpen?.(d);
  });
}

// A profile photo: drag to move it, slide to zoom; it's saved as a small round picture (about 20 KB).
// Resolves with a function that makes the picture once you tap Save.
function photoCropper(box, zoom, file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture couldn’t be opened. Try another one.')); };
    img.onload = () => {
      const B = box.clientWidth;
      const base = B / Math.min(img.naturalWidth, img.naturalHeight); // the picture just fills the circle
      let z = 1;
      let x = 0; // where the middle of the picture is, from the middle of the circle
      let y = 0;
      img.className = 'crop__img';
      img.alt = '';
      img.draggable = false;
      box.replaceChildren(img);
      const place = () => {
        const w = img.naturalWidth * base * z;
        const h = img.naturalHeight * base * z;
        x = Math.max(-(w - B) / 2, Math.min((w - B) / 2, x)); // never leave a gap in the circle
        y = Math.max(-(h - B) / 2, Math.min((h - B) / 2, y));
        img.style.width = `${w}px`;
        img.style.height = `${h}px`;
        img.style.transform = `translate(calc(-50% + ${x}px), calc(-50% + ${y}px))`;
      };
      place();
      let from = null;
      box.onpointerdown = (e) => { from = { px: e.clientX, py: e.clientY, x, y }; box.setPointerCapture?.(e.pointerId); };
      box.onpointermove = (e) => { if (!from) return; x = from.x + e.clientX - from.px; y = from.y + e.clientY - from.py; place(); };
      box.onpointerup = box.onpointercancel = () => { from = null; };
      zoom.value = '1';
      zoom.oninput = () => { z = +zoom.value; place(); };
      resolve(() => {
        const S = 320;
        const k = S / B;
        const c = document.createElement('canvas');
        c.width = c.height = S;
        const w = img.naturalWidth * base * z * k;
        const h = img.naturalHeight * base * z * k;
        c.getContext('2d').drawImage(img, S / 2 + x * k - w / 2, S / 2 + y * k - h / 2, w, h);
        let out = c.toDataURL('image/jpeg', 0.85);
        if (out.length > 150000) out = c.toDataURL('image/jpeg', 0.6);
        URL.revokeObjectURL(url);
        return out;
      });
    };
    img.src = url;
  });
}

// Edit one person's name, emoji and photo.
async function editPerson(role, label) {
  const p = store.person(role);
  let emoji = p.emoji;
  let photo = p.photo || '';
  let makePhoto = null; // set while a new photo is being placed
  const got = await editSheet({
    title: label,
    body: `
      <div class="sheet__avatar avatar--${role}" id="sheet-avatar">${face(role)}</div>
      <div class="crop" id="crop" hidden></div>
      <input type="range" class="crop__zoom" id="crop-zoom" min="1" max="3" step="0.01" value="1" aria-label="Zoom" hidden>
      <p class="crop__hint" id="crop-hint" hidden>Drag to move · slide to zoom</p>
      <div class="photo-btns">
        <label class="btn btn--small" id="photo-pick">📷 <span>${photo ? 'Change photo' : 'Add a photo'}</span><input type="file" accept="image/*" id="photo-in" hidden></label>
        <button type="button" class="btn btn--small btn--ghost" id="photo-rm" ${photo ? '' : 'hidden'}>Remove photo</button>
      </div>
      <label class="field">
        <span class="field__label">Name</span>
        <input class="input" name="name" value="${esc(p.name)}" maxlength="24" required autocomplete="off">
      </label>
      <div class="emoji-picker" role="group" aria-label="Emoji">
        ${EMOJIS.map((e) => `<button type="button" data-emoji="${e}" aria-pressed="${e === p.emoji}">${e}</button>`).join('')}
      </div>`,
    onOpen(d) {
      const avatar = d.querySelector('#sheet-avatar');
      const crop = d.querySelector('#crop');
      const zoom = d.querySelector('#crop-zoom');
      const hint = d.querySelector('#crop-hint');
      const rm = d.querySelector('#photo-rm');
      const showCrop = (on) => { crop.hidden = zoom.hidden = hint.hidden = !on; avatar.hidden = on; };
      d.querySelector('.emoji-picker').addEventListener('click', (e) => {
        const b = e.target.closest('[data-emoji]');
        if (!b) return;
        emoji = b.dataset.emoji;
        if (!photo && !makePhoto) avatar.textContent = emoji;
        d.querySelectorAll('[data-emoji]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      });
      d.querySelector('#photo-in').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        showCrop(true);
        try {
          makePhoto = await photoCropper(crop, zoom, file);
          rm.hidden = false;
          d.querySelector('#photo-pick span').textContent = 'Change photo';
        } catch (err) {
          showCrop(false);
          toast(err.message);
        }
      });
      rm.addEventListener('click', () => {
        photo = '';
        makePhoto = null;
        showCrop(false);
        avatar.textContent = emoji;
        rm.hidden = true;
        d.querySelector('#photo-pick span').textContent = 'Add a photo';
      });
    },
  });
  if (!got) return false;
  if (makePhoto) photo = makePhoto();
  savePeople({ [role]: { name: got.name, emoji, photo } });
  return true;
}

function savePeople(changes) {
  const people = store.setPeople(changes);
  link.send({ t: 'people', people });
  refreshTitle();
}

function nestRows() {
  const active = store.activeId();
  const list = store.nests().sort((x, y) => (x.id === active ? -1 : y.id === active ? 1 : (y.lastSeen || 0) - (x.lastSeen || 0)));
  return list.map((n) => {
    const partner = n.partner || { name: n.role === 'a' ? 'Sugar' : 'Honey', emoji: '💗' };
    const isActive = n.id === active;
    return `<div class="row row--nest">
      <span class="avatar avatar--small avatar--${n.role === 'a' ? 'b' : 'a'}" aria-hidden="true">${face(null, partner)}</span>
      <span class="row__label">${esc(n.nest || partner.name)}<small>${n.nest ? `with ${esc(partner.name)} · ` : ''}${prettyCode(n.code)}</small></span>
      ${isActive ? '<span class="row__value">Open</span>' : `<button class="btn btn--small" type="button" data-switch="${esc(n.id)}">Open</button>`}
    </div>`;
  });
}

function renderSettings(view) {
  const bk = backup.info();
  const s = store.get();
  const me = store.me();
  const them = store.them();
  const themName = esc(store.nameOf(them));
  const st = push.state();
  const notifyValue = { on: 'On', off: 'Off', blocked: 'Blocked', 'install-first': 'Needs Home Screen', unsupported: 'Not on this phone' }[st];
  const notifyFoot = {
    on: `You’ll get a notification when ${themName} sends you something and Sweet Nest is closed. “Notify ${themName}” sends them one when they’re away.`,
    off: `Turn on to hear about ${themName}’s messages and game moves when Sweet Nest is closed.`,
    blocked: 'Notifications are blocked. Open your phone’s Settings → Notifications → Sweet Nest and allow them.',
    'install-first': 'On iPhone, notifications work from the Home Screen app. Add Sweet Nest to your Home Screen, open it from there, and turn them on.',
    unsupported: 'This browser can’t show notifications. Use the ntfy app instead (below).',
  }[st];
  const sp = s.special;

  view.innerHTML = `
    <button type="button" class="profile" id="edit-me">
      <span class="profile__avatar avatar--${me}" aria-hidden="true">${face(me)}</span>
      <span class="profile__text"><strong>${esc(store.nameOf(me))}</strong><small>Your name and picture</small></span>
      <span class="row__chev" aria-hidden="true">${ICONS.chevron}</span>
    </button>

    ${group('Our nest', [
      row({ id: 'edit-nest', icon: '🪺', tint: '#8e6c4a', label: 'Nest name', value: esc(store.nestName()) || 'Add a name' }),
      row({ id: 'edit-them', icon: face(them), tint: 'var(--c-b)', label: 'Your love', value: themName }),
      row({ id: 'copy-code', icon: '🔑', tint: '#8e8e93', label: 'Secret code', value: prettyCode(s.pair.code), kind: 'plain' }),
      row({ id: 'invite', icon: '💌', tint: '#ff2d55', label: 'Send the invite again' }),
    ], 'Keep your code secret: it’s how your two phones find each other. Names update on both phones.')}

    ${group('Special days', [
      row({ id: 'edit-since', icon: '💞', tint: '#ff375f', label: 'Together since', value: fmtDate(sp.since) || 'Add' }),
      row({ id: 'edit-next', icon: '📅', tint: '#ff9500', label: 'Next special day', value: sp.label ? `${esc(sp.label)}${sp.date ? ' · ' + fmtDate(sp.date) : ''}` : 'Add' }),
    ], 'Both phones show your days together and a countdown.')}

    ${group('Notifications', [
      st === 'on' || st === 'off'
        ? row({ id: 'notify-switch', icon: '🔔', tint: '#ff3b30', label: 'Notifications', kind: 'switch', checked: st === 'on' })
        : row({ icon: '🔔', tint: '#ff3b30', label: 'Notifications', value: notifyValue, kind: 'plain' }),
      row({ id: 'push-send', icon: '📣', tint: '#ff9500', label: `Notify ${themName}`, kind: 'switch', checked: s.push.send }),
      row({ id: 'push-preview', icon: '💬', tint: '#34c759', label: 'Show message text', kind: 'switch', checked: s.push.preview }),
      row({ id: 'test-push', label: 'Send me a test notification', kind: 'action' }),
    ], notifyFoot)}

    <details class="group more-ntfy">
      <summary class="group__foot">Phone can’t do notifications? Use the free ntfy app</summary>
      <div class="group__box group__box--pad">
        <ol class="steps">
          <li>Install ntfy: <a href="https://apps.apple.com/app/ntfy/id1625396347" target="_blank" rel="noopener">App Store</a> · <a href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noopener">Google Play</a></li>
          <li>Open ntfy, tap <strong>+</strong> and subscribe to this name (keep the server as ntfy.sh):</li>
        </ol>
        <p class="code-display code-display--small" id="topic">…</p>
        <div class="btn-row">
          <button class="btn" type="button" id="copy-topic">Copy name</button>
          ${isIOS() ? '' : '<a class="btn" id="open-ntfy" href="#">Open in ntfy</a>'}
        </div>
      </div>
    </details>

    ${group('Privacy', [
      row({ id: 'lock', icon: '🔒', tint: '#5856d6', label: 'App lock', kind: 'switch', checked: lock.isOn() }),
      ...(lock.isOn() ? [
        row({ id: 'lock-snap', icon: '📸', tint: '#ff3b30', label: 'Photo after 3 wrong codes', kind: 'switch', checked: lock.snapOn() }),
        row({ id: 'lock-change', label: 'Change code', kind: 'action' }),
      ] : []),
      row({ id: 'read-receipts', icon: '✓', tint: '#34c759', label: 'Read receipts', kind: 'switch', checked: s.readReceipts }),
      row({ id: 'auto', icon: '📍', tint: '#007aff', label: 'Share my location', kind: 'switch', checked: s.autoShare }),
    ], `App lock asks for a 4-digit code when you open Sweet Nest, and when you come back after a minute away. With Photo after 3 wrong codes, the front camera takes a picture of whoever is trying and sends it to ${themName}; you see it in the chat too. Read receipts show “Read” under your last message once ${themName} has seen it; turn them off and neither of you sees them. Share my location lets ${themName} see where you are by tapping “Where are you?”, only while Sweet Nest is open on your phone; when off, your phone asks you first.`)}

    ${group('Backup', [
      row({ id: 'backup-auto', icon: '☁️', tint: '#007aff', label: 'Back up automatically', kind: 'switch', checked: bk.on }),
      row({ id: 'backup-now', label: 'Back up now', value: bk.err === 'bigger' ? '⚠️ Restore first' : bk.err && Date.now() - bk.last > 86400000 ? '⚠️ Not backed up' : bk.last ? `Last: ${esc(new Date(bk.last).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}` : 'Never', kind: 'action' }),
      row({ id: 'backup-restore', label: 'Restore from backup', kind: 'action' }),
    ], `Your chat, photos, voice notes, letters and games are locked with your nest code on this phone, then kept on Sweet Nest’s server, so only your two phones can open them. On a new phone, join with the same code and pick the same name you had (Honey or Sugar): it offers to bring everything back. If you never backed up, ${themName}’s backup works too.`)}

    ${group('Sounds & look', [
      row({ id: 'sound', icon: '🔊', tint: '#ff2d55', label: 'Sounds', kind: 'switch', checked: s.sound }),
      `<div class="row row--themes"><span class="row__icon" style="--tint:#af52de" aria-hidden="true">🎨</span><span class="row__label">Colour</span>
        <span class="theme-dots" role="group" aria-label="Colour theme">
          ${THEMES.map(([id, label, c]) => `<button type="button" class="theme-dot" data-theme-pick="${id}" aria-label="${label}" aria-pressed="${(localStorage.getItem(THEME_KEY) || 'pink') === id}" style="--dot:${c}"></button>`).join('')}
        </span></div>`,
    ], 'Sounds for messages, games and the heart. The colour is just for this phone.')}

    ${group('My nests', [
      ...nestRows(),
      row({ id: 'add-nest', label: 'Start or join another nest', kind: 'action' }),
    ], 'Each nest has its own code, chat and games. Only the open one is connected.')}

    ${group('', [
      row({ id: 'clear', label: 'Clear chat on this phone', kind: 'danger' }),
      row({ id: 'leave', label: 'Leave this nest', kind: 'danger' }),
    ])}
    <p class="group__foot center">Sweet Nest 💞</p>`;

  const $ = (sel) => view.querySelector(sel);

  $('#edit-me').addEventListener('click', async () => { if (await editPerson(me, 'You')) { toast('Saved 💕'); render(); } });
  $('#edit-them').addEventListener('click', async () => { if (await editPerson(them, 'Your love')) { toast('Saved 💕'); render(); } });
  $('#edit-nest').addEventListener('click', async () => {
    const got = await editSheet({
      title: 'Nest name',
      body: `<label class="field"><span class="field__label">Our nest’s name</span>
        <input class="input" name="nest" maxlength="40" value="${esc(store.nestName())}" placeholder="Like “Seth &amp; Dorcy” or “Our little world”" autocomplete="off"></label>`,
    });
    if (!got) return;
    savePeople({ nest: got.nest });
    toast('Saved 🪺');
    render();
  });
  const saveSpecial = (patch) => {
    const cur = store.get().special;
    love.saveSpecial({ since: cur.since || '', label: cur.label || '', date: cur.date || '', ...patch });
    toast('Saved 💞');
    render();
  };
  $('#edit-since').addEventListener('click', async () => {
    const got = await editSheet({
      title: 'Together since',
      body: `<label class="field"><span class="field__label">The day you got together</span>
        <input class="input" type="date" name="since" value="${esc(sp.since)}" max="${love.dayKey()}"></label>`,
    });
    if (got) saveSpecial({ since: got.since });
  });
  $('#edit-next').addEventListener('click', async () => {
    const got = await editSheet({
      title: 'Next special day',
      body: `<label class="field"><span class="field__label">What is it?</span>
        <input class="input" name="label" maxlength="40" placeholder="Anniversary, next date, birthday…" value="${esc(sp.label)}"></label>
        <label class="field"><span class="field__label">Date</span>
        <input class="input" type="date" name="date" value="${esc(sp.date)}"></label>`,
    });
    if (got) saveSpecial({ label: got.label, date: got.date });
  });
  $('#copy-code').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prettyCode(s.pair.code));
      toast('Code copied 📋');
    } catch {
      toast('Your code: ' + prettyCode(s.pair.code));
    }
  });
  $('#invite').addEventListener('click', () => shareInvite(s.pair.code));

  $('#notify-switch')?.addEventListener('change', async (e) => {
    const sw = e.target;
    sw.disabled = true;
    if (sw.checked) {
      const why = await push.enable();
      sw.disabled = false;
      if (why) { sw.checked = false; return toast(why, { ms: 6000 }); }
      toast('🔔 Notifications are on');
    } else {
      await push.disable();
      sw.disabled = false;
      toast('Notifications are off on this phone');
    }
    render();
  });
  $('#test-push').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    const ok = await push.testMine();
    b.disabled = false;
    if (ok) {
      store.update((x) => { x.push.setupDone = true; });
      toast('Sent! You should see it in a moment 🔔');
    } else toast('Couldn’t send it. Turn notifications on first, and check your internet.');
  });
  $('#push-send').addEventListener('change', (e) => store.update((x) => { x.push.send = e.target.checked; }));
  $('#push-preview').addEventListener('change', (e) => store.update((x) => { x.push.preview = e.target.checked; }));
  $('#auto').addEventListener('change', (e) => store.update((x) => { x.autoShare = e.target.checked; }));
  $('#read-receipts').addEventListener('change', (e) => store.update((x) => { x.readReceipts = e.target.checked; x.readSent = 0; }));
  $('#lock').addEventListener('change', async (e) => {
    const on = e.target.checked;
    e.target.checked = !on; // stays as it was until the code is done
    if (on ? await lock.chooseCode() : await lock.confirmCode('Enter your code to turn the lock off')) {
      if (!on) lock.turnOff();
      toast(on ? '🔒 App lock is on' : '🔓 App lock is off');
      render();
    }
  });
  $('#backup-auto').addEventListener('change', (e) => backup.setAuto(e.target.checked));
  $('#backup-now').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    const v = b.querySelector('.row__value');
    b.disabled = true;
    if (v) v.textContent = 'Backing up…';
    try {
      await backup.backUp();
      toast('☁️ Backed up');
    } catch (err) {
      if (err instanceof backup.Bigger) {
        // This phone holds less than the backup (a new phone?): restoring first is almost always what's wanted.
        const pick = await ask({
          title: 'There’s a bigger backup',
          text: `The backup from ${backup.describe(err.backup)} has more in it than this phone. Restore it first, so nothing is lost?`,
          actions: [
            { label: 'Restore it', value: 'restore' },
            { label: 'Replace it with this phone', value: 'replace', style: 'danger' },
            { label: 'Cancel', value: null, style: 'ghost' },
          ],
        });
        if (pick === 'restore') await backup.runRestore();
        else if (pick === 'replace') await backup.backUp({ force: true }).then(() => toast('☁️ Backed up'), () => toast('Couldn’t back up right now'));
      } else toast('Couldn’t back up right now. Check your internet and try again.', { ms: 6000 });
    }
    b.disabled = false;
    render();
  });
  $('#backup-restore').addEventListener('click', async () => {
    const there = await backup.whatsThere();
    const b = there[me] || there[them];
    if (!b) return toast('There’s no backup of this nest yet');
    const yes = await ask({
      title: 'Restore from backup?',
      text: `The backup from ${backup.describe(b)}${there[me] ? '' : ` (${store.nameOf(them)}’s)`} is added to this phone: messages, photos, voice notes, letters and games. Nothing here is deleted.`,
      actions: [{ label: 'Restore', value: true }, { label: 'Cancel', value: false, style: 'ghost' }],
    });
    if (yes && (await backup.runRestore())) render();
  });
  $('#lock-snap')?.addEventListener('change', async (e) => {
    const on = e.target.checked;
    if (on) {
      // Ask for the camera now, so it never has to ask on the lock screen.
      try {
        const cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
        cam.getTracks().forEach((t) => t.stop());
      } catch {
        e.target.checked = false;
        return toast('Allow the camera for Sweet Nest to use this', { ms: 6000 });
      }
    }
    lock.setSnap(on);
    toast(on ? `📸 After 3 wrong codes, a photo goes to ${themName}` : 'Photo after wrong codes is off');
  });
  $('#lock-change')?.addEventListener('click', async () => {
    if (!(await lock.confirmCode('Enter your current code'))) return;
    if (await lock.chooseCode()) toast('🔒 New code saved');
  });
  $('#sound').addEventListener('change', (e) => store.update((x) => { x.sound = e.target.checked; }));
  view.querySelectorAll('[data-theme-pick]').forEach((b) =>
    b.addEventListener('click', () => {
      localStorage.setItem(THEME_KEY, b.dataset.themePick);
      applyTheme(b.dataset.themePick);
      view.querySelectorAll('[data-theme-pick]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    })
  );

  push.topicFor(me).then((topic) => {
    const t = $('#topic');
    if (!t) return;
    t.textContent = topic;
    const open = $('#open-ntfy');
    if (open) open.href = `ntfy://ntfy.sh/${topic}`;
    $('#copy-topic').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(topic);
        toast('Name copied — paste it in ntfy');
      } catch {
        toast('Select the name above and copy it');
      }
    });
  });

  $('#clear').addEventListener('click', async () => {
    const ok = await ask({
      title: 'Clear chat?',
      text: 'This removes the messages from this phone only. It can’t be undone.',
      actions: [{ label: 'Clear chat', value: true, style: 'danger' }, { label: 'Keep it', value: false }],
    });
    if (ok) {
      store.update((x) => { x.messages = []; x.unread = 0; });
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
  $('#add-nest').addEventListener('click', () => {
    current.cleanup?.();
    link.stop();
    store.startNew();
    history.replaceState(null, '', location.pathname + location.search);
    renderWelcome({ adding: true });
  });

  $('#leave').addEventListener('click', async () => {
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
