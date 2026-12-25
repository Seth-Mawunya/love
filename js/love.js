// Little things on the home screen: days together, streak, moods, question of the day, and touching hearts.
import * as store from './store.js';
import * as link from './link.js';
import * as push from './push.js';
import { esc, toast } from './ui.js';
import * as sfx from './sound.js';
import * as haptic from './haptic.js';
import { DAILY_QUESTIONS } from './games/decks.js';
import * as chat from './chat.js';

export const MOODS = ['😊', '🥰', '😴', '🥳', '😢', '😤', '🤒', '🤔', '😋', '🙈'];
const DAY_MS = 86400000;
// A heartbeat you can hear and feel (see sound.js and haptic.js).
const heartbeat = () => { sfx.play('heartbeat'); haptic.beat(); };

let api;
let partnerTouching = false;
let meTouching = false;
let touchTimer = null;
let touchStart = 0;
let lastTouchToast = 0;
let paintTouch = null;

/* ---------- dates ---------- */
export function dayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
const fromKey = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const daysBetween = (a, b) => Math.round((fromKey(dayKey(b)) - fromKey(dayKey(a))) / DAY_MS);

/* ---------- good morning / good night ---------- */
const RITUALS = ['morning', 'night'];

function markRitual(role, ts = Date.now()) {
  const day = dayKey(new Date(ts));
  if (store.get().rituals[day]?.[role]) return;
  store.update((s) => {
    s.rituals[day] = { ...(s.rituals[day] || {}), [role]: true };
    const keys = Object.keys(s.rituals).sort();
    keys.slice(0, Math.max(0, keys.length - 400)).forEach((k) => delete s.rituals[k]);
  });
}

// Say good morning or good night: a buzz in the chat that counts toward the streak.
export function say(ritual) {
  chat.sendBuzz(ritual);
  markRitual(store.me());
}

// Days in a row when you both said good morning or good night.
export function ritualStreak() {
  const r = store.get().rituals;
  const both = (d) => r[dayKey(d)]?.a && r[dayKey(d)]?.b;
  let d = new Date();
  if (!both(d)) d = new Date(Date.now() - DAY_MS);
  let n = 0;
  while (both(d)) {
    n++;
    d = new Date(d.getTime() - DAY_MS);
  }
  return n;
}

function ritualHtml() {
  const today = store.get().rituals[dayKey()] || {};
  const me = store.me();
  const name = esc(store.nameOf(store.them()));
  const n = ritualStreak();
  const hour = new Date().getHours();
  const fire = n ? `🔥 ${n}-day streak` : '';
  let hint;
  if (today[me] && today[store.them()]) hint = `${fire || '🔥 1-day streak'} — you both said it today 💞`;
  else if (today[me]) hint = `Waiting for ${name}… ${fire ? `(${fire})` : ''}`;
  else if (today[store.them()]) hint = `${name} already said it today — say it back! ${fire ? `(${fire})` : ''}`;
  else hint = n ? `Say it today to keep your ${fire} going` : 'Say it every day. When you both do, your streak grows 🔥';
  return `
    <section class="group">
      <h2 class="group__title">Morning &amp; night</h2>
      <div class="card">
        <div class="btn-row">
          <button class="btn ${hour < 12 ? 'btn--primary' : ''}" type="button" data-ritual="morning">☀️ Good morning</button>
          <button class="btn ${hour >= 17 ? 'btn--primary' : ''}" type="button" data-ritual="night">🌙 Good night</button>
        </div>
      </div>
      <p class="group__foot">${hint}</p>
    </section>`;
}

export function streak() {
  const days = new Set(store.get().together);
  let d = new Date();
  if (!days.has(dayKey(d))) d = new Date(Date.now() - DAY_MS);
  let n = 0;
  while (days.has(dayKey(d))) {
    n++;
    d = new Date(d.getTime() - DAY_MS);
  }
  return n;
}

function markTogether() {
  const today = dayKey();
  if (store.get().together.includes(today)) return;
  store.update((s) => {
    s.together.push(today);
    s.together = s.together.slice(-400);
  });
  if (api?.route() === 'home') api.rerender();
}

export function todaysQuestion() {
  const n = Math.floor(fromKey(dayKey()).getTime() / DAY_MS);
  return DAILY_QUESTIONS[((n % DAILY_QUESTIONS.length) + DAILY_QUESTIONS.length) % DAILY_QUESTIONS.length];
}

/* ---------- sync ---------- */
export function init(appApi) {
  api = appApi;

  // Their good morning / good night counts toward the streak, however it arrives.
  link.on('chat', (d) => {
    let changed = false;
    (d.msgs || []).forEach((m) => {
      if (m?.kind === 'buzz' && RITUALS.includes(m.text) && !store.get().rituals[dayKey(new Date(+m.ts || Date.now()))]?.[store.them()]) {
        markRitual(store.them(), +m.ts || Date.now());
        changed = true;
      }
    });
    if (changed && api?.route() === 'home') api.rerender();
  });

  link.on('_open', () => {
    markTogether();
    const s = store.get();
    link.send({ t: 'mood', mood: s.moods[store.me()] });
    link.send({ t: 'special', special: s.special });
    // Re-send my answers from the last few days in case they missed them.
    const me = store.me();
    Object.entries(s.daily)
      .filter(([k]) => daysBetween(fromKey(k), new Date()) <= 3)
      .forEach(([date, ans]) => ans[me] && link.send({ t: 'daily', date, text: ans[me] }));
    if (meTouching) link.send({ t: 'touch', on: true });
  });

  link.on('_close', () => {
    partnerTouching = false;
    paintTouch?.();
  });

  link.on('mood', (d) => {
    const them = store.them();
    const m = d.mood;
    if (!m || typeof m.e !== 'string') return;
    const cur = store.get().moods[them];
    if (cur && cur.ts >= m.ts) return;
    store.update((s) => { s.moods[them] = { e: m.e.slice(0, 8), ts: +m.ts || Date.now() }; });
    if (d.live) toast(`${m.e} ${store.nameOf(them)} is feeling ${m.e} right now`);
    if (api.route() === 'home') api.rerender();
  });

  link.on('special', (d) => {
    const sp = d.special;
    if (!sp || (sp.ts || 0) <= (store.get().special.ts || 0)) return;
    store.update((s) => {
      s.special = { since: String(sp.since || ''), label: String(sp.label || '').slice(0, 40), date: String(sp.date || ''), ts: sp.ts };
    });
    if (api.route() === 'home' || api.route() === 'settings') api.rerender();
  });

  link.on('daily', (d) => {
    if (typeof d.date !== 'string' || typeof d.text !== 'string') return;
    const them = store.them();
    const had = store.get().daily[d.date]?.[them];
    store.update((s) => {
      s.daily[d.date] = { ...(s.daily[d.date] || {}), [them]: d.text.slice(0, 300) };
      const keys = Object.keys(s.daily).sort();
      keys.slice(0, Math.max(0, keys.length - 30)).forEach((k) => delete s.daily[k]);
    });
    if (!had && d.date === dayKey()) {
      if (api.route() === 'home') api.rerender();
      else toast(`💭 ${store.nameOf(them)} answered today’s question`, { onClick: () => api.go('#/home') });
    }
  });

  link.on('touch', (d) => {
    const was = partnerTouching;
    partnerTouching = !!d.on;
    // They just started holding it: one soft heartbeat, so you notice.
    if (partnerTouching && !was && !meTouching && api.route() === 'home') heartbeat();
    if (partnerTouching && api.route() !== 'home' && Date.now() - lastTouchToast > 60000) {
      lastTouchToast = Date.now();
      toast(`💓 ${store.nameOf(store.them())} is holding the heart — come touch it!`, { onClick: () => api.go('#/home') });
    }
    paintTouch?.();
  });
}

export function setMood(e) {
  const mood = { e, ts: Date.now() };
  store.update((s) => { s.moods[store.me()] = mood; });
  link.send({ t: 'mood', mood, live: true });
}

export function saveSpecial({ since, label, date }) {
  const special = { since, label: label.trim().slice(0, 40), date, ts: Date.now() };
  store.update((s) => { s.special = special; });
  link.send({ t: 'special', special });
}

/* ---------- home cards ---------- */
function statsHtml() {
  const sp = store.get().special;
  const parts = [];
  if (sp.since) {
    const n = daysBetween(fromKey(sp.since), new Date());
    if (n >= 0) parts.push(`<div class="stat"><span class="stat__num">${n.toLocaleString()}</span><span class="stat__label">days together 💞</span></div>`);
  }
  const s = streak();
  parts.push(`<div class="stat"><span class="stat__num">${s}${s ? '🔥' : ''}</span><span class="stat__label">day streak</span></div>`);
  if (sp.date && sp.label) {
    let target = fromKey(sp.date);
    const k = daysBetween(new Date(), target);
    const when = k === 0 ? 'today! 🎉' : k > 0 ? `in ${k} day${k === 1 ? '' : 's'}` : `${-k} days ago`;
    parts.push(`<div class="stat"><span class="stat__num">${k > 0 ? k : '🎉'}</span><span class="stat__label">${esc(sp.label)} ${when}</span></div>`);
  }
  return `<section class="card stats" aria-label="Our numbers">${parts.join('')}</section>
    ${sp.since ? '' : '<p class="group__foot center"><a href="#/settings">Add the day you got together</a> to count your days 💞</p>'}`;
}

function moodHtml() {
  const s = store.get();
  const mine = s.moods[store.me()]?.e;
  const theirs = s.moods[store.them()];
  return `
    <section class="group">
      <h2 class="group__title">How are you feeling?</h2>
      <div class="card">
        <div class="mood-picker" role="group" aria-label="My mood">
          ${MOODS.map((e) => `<button type="button" data-mood="${e}" aria-pressed="${e === mine}">${e}</button>`).join('')}
        </div>
      </div>
      <p class="group__foot">${
        theirs ? `${esc(store.nameOf(store.them()))} is feeling ${esc(theirs.e)}` : `${esc(store.nameOf(store.them()))} hasn’t picked a mood yet.`
      }</p>
    </section>`;
}

function dailyHtml() {
  const date = dayKey();
  const ans = store.get().daily[date] || {};
  const me = store.me();
  const them = store.them();
  const theirName = esc(store.nameOf(them));
  let body;
  if (!ans[me]) {
    body = `
      <form class="chat__form" id="daily-form">
        <label class="sr-only" for="daily">Your answer</label>
        <input class="input" id="daily" maxlength="300" autocomplete="off" placeholder="Your answer…" required>
        <button class="btn btn--primary" type="submit">Send</button>
      </form>
      <p class="card__hint">${ans[them] ? `${theirName} already answered — answer to see it 👀` : `Answer, then see what ${theirName} says.`}</p>`;
  } else if (!ans[them]) {
    body = `<div class="reveal"><div><p class="label">You</p><p>${esc(ans[me])}</p></div><div><p class="label">${theirName}</p><p>🤫 waiting…</p></div></div>`;
  } else {
    body = `<div class="reveal"><div><p class="label">You</p><p>${esc(ans[me])}</p></div><div><p class="label">${theirName}</p><p>${esc(ans[them])}</p></div></div>`;
  }
  return `
    <section class="group">
      <h2 class="group__title">Question of the day</h2>
      <div class="card">
        <p class="prompt-card prompt-card--small">${esc(todaysQuestion())}</p>
        ${body}
      </div>
    </section>`;
}

function touchHtml() {
  return `
    <section class="group">
      <h2 class="group__title">Hold the heart together</h2>
      <div class="card touch" id="touch">
        <button class="touch__heart" type="button" id="touch-btn" aria-label="Hold the heart">💗</button>
        <p class="touch__text" id="touch-text" aria-live="polite"></p>
      </div>
    </section>`;
}

export function homeCards() {
  return { top: statsHtml(), bottom: `${touchHtml()}${ritualHtml()}${dailyHtml()}${moodHtml()}` };
}

export function bindHome(view) {
  view.querySelectorAll('[data-ritual]').forEach((b) =>
    b.addEventListener('click', () => {
      say(b.dataset.ritual);
      api.rerender();
    })
  );

  view.querySelectorAll('[data-mood]').forEach((b) =>
    b.addEventListener('click', () => {
      setMood(b.dataset.mood);
      view.querySelectorAll('[data-mood]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    })
  );

  view.querySelector('#daily-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = view.querySelector('#daily').value.trim();
    if (!text) return;
    const date = dayKey();
    store.update((s) => { s.daily[date] = { ...(s.daily[date] || {}), [store.me()]: text }; });
    link.send({ t: 'daily', date, text });
    push.notifyPartner({ title: `💭 ${store.nameOf(store.me())}`, body: 'answered today’s question — your turn!', path: '#/home' });
    api.rerender();
  });

  // touching hearts
  const btn = view.querySelector('#touch-btn');
  const text = view.querySelector('#touch-text');
  const card = view.querySelector('#touch');
  const name = store.nameOf(store.them());

  paintTouch = () => {
    if (!card.isConnected) return;
    const both = meTouching && partnerTouching && link.isOnline();
    card.classList.toggle('touch--both', both);
    card.classList.toggle('touch--partner', partnerTouching && !meTouching);
    card.classList.toggle('touch--me', meTouching && !partnerTouching);
    if (!link.isOnline()) text.textContent = `Hold it together when ${name} is here 💞`;
    else if (both) text.textContent = `💞 Hearts touching… ${Math.floor((Date.now() - touchStart) / 1000)}s`;
    else if (partnerTouching) text.textContent = `${name} is holding the heart — hold it too!`;
    else if (meTouching) text.textContent = `Waiting for ${name} to hold it…`;
    else text.textContent = `Press and hold. When you both hold it, you’ll feel each other’s heartbeat.`;

    clearInterval(touchTimer);
    if (both) {
      if (!touchStart) {
        // Your hearts just met.
        touchStart = Date.now();
        sfx.play('hearts');
        haptic.buzz();
        setTimeout(() => { if (touchStart) heartbeat(); }, 450);
      }
      touchTimer = setInterval(() => {
        if (!card.isConnected) return clearInterval(touchTimer);
        heartbeat();
        text.textContent = `💞 Hearts touching… ${Math.floor((Date.now() - touchStart) / 1000)}s`;
      }, 1000);
    } else touchStart = 0;
  };

  const press = (on) => {
    if (meTouching === on) return;
    meTouching = on;
    if (on) haptic.tap(25); // feel the press, like a real button
    link.send({ t: 'touch', on });
    paintTouch();
  };
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    btn.setPointerCapture?.(e.pointerId);
    press(true);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => btn.addEventListener(ev, () => press(false)));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  paintTouch();

  return () => {
    press(false);
    clearInterval(touchTimer);
    paintTouch = null;
  };
}
