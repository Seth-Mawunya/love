// App lock: a 4-digit code asked for when Sweet Nest opens, and when you come back after a minute away.
// The code never leaves this phone; only a scrambled (hashed) copy of it is saved.
// It's meant to stop someone who picks up the phone from reading your chat, not a determined expert.
import { toast, vibrate, time } from './ui.js';

const profile = new URLSearchParams(location.search).get('profile');
const KEY = 'sweetnest.lock' + (profile ? '.' + profile : '');
const AWAY_MS = 60000; // back within a minute: no code needed
const RESET_MS = 3600000; // "Forgot code?" turns the lock off by itself after an hour
const MAX_TRIES = 5;
const WAIT_MS = 30000; // after 5 wrong codes, wait 30 seconds

const read = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
};
const write = (v) => {
  try { v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch { /* storage blocked */ }
};

export const isOn = () => !!read()?.hash;
export const isLocked = () => !!screen;
export const snapOn = () => !!read()?.snap;
export function setSnap(on) {
  const l = read();
  if (l) write({ ...l, snap: !!on });
}

// Photo after 3 wrong codes: the front camera takes a picture of whoever is trying, and the chat sends it
// to your love (the chat sets this up, so this file doesn't need to know about messages).
const SNAP_AFTER = 3;
let onIntruder = null;
export const setIntruderHandler = (fn) => { onIntruder = fn; };
let snapped = false; // one photo each time the lock screen is up

async function snapPhoto() {
  try {
    // Only if the camera is already allowed: a camera question on the lock screen would give it away.
    const perm = await navigator.permissions?.query({ name: 'camera' }).catch(() => null);
    if (perm && perm.state !== 'granted') return null;
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 960 } }, audio: false });
    try {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.srcObject = stream;
      await v.play();
      await new Promise((r) => setTimeout(r, 700)); // let the camera adjust to the light
      const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(v.videoWidth * scale);
      c.height = Math.round(v.videoHeight * scale);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.75);
    } finally {
      stream.getTracks().forEach((t) => t.stop());
    }
  } catch {
    return null;
  }
}

async function hashOf(code, salt) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${code}`));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function setCode(code) {
  const salt = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
  write({ ...(read() || {}), salt, hash: await hashOf(code, salt), fails: 0, waitUntil: 0, resetAt: 0 }); // keeps the photo setting
}

async function matches(code) {
  const l = read();
  return !!l && (await hashOf(code, l.salt)) === l.hash;
}

export function turnOff() {
  write(null);
}

// The number pad, like a phone's own lock screen.
function makePad({ title, cancel = false }) {
  const d = document.createElement('dialog');
  d.className = 'lock';
  d.innerHTML = `
    ${cancel ? '<button type="button" class="lock__cancel" data-k="cancel">Cancel</button>' : ''}
    <div class="lock__top">
      <div class="lock__icon" aria-hidden="true">🔒</div>
      <h2 class="lock__title"></h2>
      <p class="lock__sub" aria-live="polite"></p>
      <div class="lock__dots" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
    </div>
    <div class="lock__pad">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="lock__key" data-k="${n}">${n}</button>`).join('')}
      <span></span>
      <button type="button" class="lock__key" data-k="0">0</button>
      <button type="button" class="lock__key lock__key--del" data-k="del" aria-label="Delete">⌫</button>
    </div>
    <div class="lock__foot"></div>`;
  const titleEl = d.querySelector('.lock__title');
  const sub = d.querySelector('.lock__sub');
  const dotsBox = d.querySelector('.lock__dots');
  const dots = [...dotsBox.children];
  const pad = d.querySelector('.lock__pad');
  let code = '';
  let busy = false;
  let onCode = null;
  const paint = () => dots.forEach((x, i) => x.classList.toggle('on', i < code.length));
  const press = async (k) => {
    if (k === 'cancel') return d.close();
    if (busy || pad.classList.contains('lock__pad--off')) return;
    if (k === 'del') { code = code.slice(0, -1); return paint(); }
    if (!/^\d$/.test(k) || code.length >= 4) return;
    code += k;
    paint();
    if (code.length < 4) return;
    busy = true;
    await new Promise((r) => setTimeout(r, 120)); // let the fourth dot show
    await onCode?.(code);
    code = '';
    paint();
    busy = false;
  };
  d.addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (b) press(b.dataset.k);
  });
  d.addEventListener('keydown', (e) => {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
  });
  titleEl.textContent = title;
  return {
    d,
    foot: d.querySelector('.lock__foot'),
    setTitle: (t) => { titleEl.textContent = t; },
    setSub: (t, bad = false) => {
      sub.textContent = t;
      sub.classList.toggle('lock__sub--bad', bad);
    },
    shake: () => {
      dotsBox.classList.remove('lock__dots--shake');
      void dotsBox.offsetWidth;
      dotsBox.classList.add('lock__dots--shake');
      vibrate([60, 40, 60]);
    },
    padOff: (off) => pad.classList.toggle('lock__pad--off', off),
    onCode: (fn) => { onCode = fn; },
  };
}

// ---- the lock screen ----

let screen = null;
let tickTimer = 0;
let hiddenAt = 0;
let quiet = false; // locked only because the app was hidden; opens again by itself if you're back quickly

export function lockNow({ soft = false } = {}) {
  if (!isOn()) return;
  if (screen) { if (!soft) quiet = false; return; }
  quiet = soft;
  const p = makePad({ title: 'Enter your code' });
  screen = p;
  p.d.classList.add('lock--screen');
  p.d.addEventListener('cancel', (e) => e.preventDefault()); // Esc / back doesn't open it
  p.d.addEventListener('close', () => {
    if (screen === p && !p.d.open) p.d.showModal(); // only the right code opens it
  });
  p.onCode(async (c) => {
    const l = read();
    if (!l) return unlock();
    if (l.waitUntil > Date.now()) return;
    if (await matches(c)) {
      write({ ...read(), fails: 0, waitUntil: 0, resetAt: 0 });
      return unlock();
    }
    const fails = (l.fails || 0) + 1;
    const tooMany = fails >= MAX_TRIES;
    write({ ...l, fails: tooMany ? 0 : fails, waitUntil: tooMany ? Date.now() + WAIT_MS : 0 });
    if (fails === SNAP_AFTER && l.snap && !snapped) {
      snapped = true;
      const at = Date.now();
      snapPhoto().then((photo) => {
        write({ ...read(), caught: at });
        onIntruder?.({ photo, at });
      });
    }
    p.shake();
    p.setSub('Wrong code', true);
    tick();
  });
  p.foot.addEventListener('click', (e) => {
    const k = e.target.closest('[data-f]')?.dataset.f;
    if (k === 'forgot') {
      p.foot.innerHTML = `<p>Forgot your code? The lock turns off by itself one hour from now. Then you can choose a new code in Settings.</p>
        <button type="button" class="lock__link" data-f="start">Start the hour</button>
        <button type="button" class="lock__link lock__link--muted" data-f="back">Cancel</button>`;
      p.foot.dataset.mode = 'ask';
    } else if (k === 'start') {
      write({ ...read(), resetAt: Date.now() + RESET_MS });
      p.foot.dataset.mode = '';
      tick();
    } else if (k === 'back' || k === 'keep') {
      if (k === 'keep') write({ ...read(), resetAt: 0 });
      p.foot.dataset.mode = '';
      tick();
    }
  });
  document.body.appendChild(p.d);
  p.d.showModal();
  tick();
  tickTimer = setInterval(tick, 1000);
}

function unlock() {
  const p = screen;
  if (!p) return;
  screen = null;
  quiet = false;
  snapped = false;
  clearInterval(tickTimer);
  const l = read();
  if (l?.caught) {
    write({ ...l, caught: 0 });
    setTimeout(() => toast(`🚨 Someone typed a wrong code 3 times at ${time(l.caught)}. The photo is in your chat.`, { ms: 8000 }), 400);
  }
  p.d.close();
  p.d.remove();
  window.dispatchEvent(new Event('sweetnest-unlock')); // the chat can now count as read
}

function tick() {
  const p = screen;
  if (!p) return;
  const l = read();
  if (!l) return unlock();
  if (l.resetAt && Date.now() >= l.resetAt) {
    turnOff();
    unlock();
    toast('🔓 App lock is off. You can choose a new code in Settings.', { ms: 7000 });
    return;
  }
  const wait = (l.waitUntil || 0) - Date.now();
  p.padOff(wait > 0);
  if (wait > 0) p.setSub(`Too many tries. Try again in ${Math.ceil(wait / 1000)}s`, true);
  else if (p.d.querySelector('.lock__sub').textContent.startsWith('Too many')) p.setSub('');
  if (p.foot.dataset.mode === 'ask') return;
  const html = l.resetAt
    ? `<p>The lock turns off at ${time(l.resetAt)}.</p><button type="button" class="lock__link" data-f="keep">I remember it, keep the lock</button>`
    : '<button type="button" class="lock__link" data-f="forgot">Forgot code?</button>';
  if (p.foot.innerHTML !== html) p.foot.innerHTML = html;
}

// A sheet or message that opens while locked must not show above the lock screen.
new MutationObserver((list) => {
  if (!screen) return;
  const other = list.some((r) => [...r.addedNodes].some((n) => n.tagName === 'DIALOG' && n !== screen.d));
  if (other) {
    const d = screen.d;
    d.close(); // the close handler brings it straight back, on top
    if (!d.open) d.showModal();
  }
}).observe(document.body, { childList: true });

// Leaving the app hides it straight away (so it's not on show in the app switcher);
// back within a minute, it opens by itself.
document.addEventListener('visibilitychange', () => {
  if (!isOn()) return;
  if (document.hidden) {
    hiddenAt = Date.now();
    lockNow({ soft: true });
  } else if (screen && quiet && Date.now() - hiddenAt <= AWAY_MS) {
    unlock();
  } else {
    quiet = false;
  }
});

if (isOn()) lockNow();

// ---- Settings: choose, check and change the code ----

function padSheet({ title, sub, onCode }) {
  return new Promise((resolve) => {
    const p = makePad({ title, cancel: true });
    let done = false;
    p.setSub(sub || '');
    p.onCode(async (c) => {
      const r = await onCode(c, p);
      if (r === true) {
        done = true;
        p.d.close();
      }
    });
    p.d.addEventListener('close', () => {
      p.d.remove();
      resolve(done);
    });
    document.body.appendChild(p.d);
    p.d.showModal();
  });
}

export function chooseCode() {
  let first = null;
  return padSheet({
    title: 'Choose a 4-digit code',
    sub: 'You’ll enter it when you open Sweet Nest.',
    onCode: async (c, p) => {
      if (!first) {
        first = c;
        p.setTitle('Enter it again');
        p.setSub('');
        return false;
      }
      if (c !== first) {
        first = null;
        p.shake();
        p.setTitle('Choose a 4-digit code');
        p.setSub('The codes didn’t match. Try again.', true);
        return false;
      }
      await setCode(c);
      return true;
    },
  });
}

export function confirmCode(title) {
  return padSheet({
    title,
    onCode: async (c, p) => {
      if (await matches(c)) return true;
      p.shake();
      p.setSub('Wrong code', true);
      return false;
    },
  });
}
