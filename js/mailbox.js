// The mailbox: so things arrive even when you're not both in the app at the same time.
// When the direct phone-to-phone link is down, messages (texts, buzzes, game moves, moods…) are locked
// with your nest code and left on Sweet Nest's own little server (server/), which keeps them for 30 days
// until the other phone picks them up. Photos and voice notes go there too, locked the same way.
// Only your two phones know the code, so the server only ever sees scrambled text.
import * as store from './store.js';
import { nestPath, SERVER } from './server.js';

const MAX_BODY = 900000; // characters in one delivery
const PART = 900000; // characters in one piece of a photo or voice note
const BATCH_MS = 500; // gather what's sent in quick succession into one delivery
const RETRY_MS = 8000;
const DONE_MS = 3000;
const PING_MS = 25000;
const SALT = 'sweetnest-mailbox-v1';

const enc = new TextEncoder();
const dec = new TextDecoder();
let keyFor = { code: null, key: null };
let outbox = [];
let timer = null;
let sending = false;
let onMail = null;
let live = null;
let liveRetry = null;
let pinger = null;
let doneTimer = null;
let chain = Promise.resolve();
const seen = new Set();

const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function key() {
  const code = store.get().pair.code;
  if (keyFor.code !== code) {
    keyFor = {
      code,
      key: crypto.subtle
        .importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey'])
        .then((base) =>
          crypto.subtle.deriveKey(
            { name: 'PBKDF2', salt: enc.encode(SALT), iterations: 100000, hash: 'SHA-256' },
            base,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
          )
        ),
    };
  }
  return keyFor.key;
}

const base = () => nestPath(store.get().pair.code);

async function lock(obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), enc.encode(JSON.stringify(obj))));
  const out = new Uint8Array(iv.length + data.length);
  out.set(iv);
  out.set(data, iv.length);
  return toB64(out);
}

async function unlock(text) {
  const all = fromB64(text.trim());
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await key(), all.slice(12));
  return JSON.parse(dec.decode(plain));
}

// Roughly how big a batch becomes once locked: base64 grows by a third, plus the lock itself.
const lockedSize = (list) => Math.ceil((JSON.stringify({ from: 'a', list }).length + 28) * 4 / 3);

/* ---------- sending ---------- */

export function post(msg) {
  if (!store.get().pair) return;
  if (lockedSize([msg]) > MAX_BODY) return; // far too big; it goes when you're both in the app
  outbox.push(msg);
  clearTimeout(timer);
  timer = setTimeout(flush, BATCH_MS);
}

async function flush() {
  timer = null;
  if (sending) {
    timer = setTimeout(flush, BATCH_MS);
    return;
  }
  if (!outbox.length || !store.get().pair) return;
  sending = true;
  const list = outbox;
  outbox = [];
  const batches = [];
  let batch = [];
  for (const m of list) {
    if (batch.length && lockedSize([...batch, m]) > MAX_BODY) {
      batches.push(batch);
      batch = [];
    }
    batch.push(m);
  }
  if (batch.length) batches.push(batch);

  const url = `${await base()}/mail/${store.them()}`;
  for (let i = 0; i < batches.length; i++) {
    try {
      const body = await lock({ from: store.me(), list: batches[i] });
      const res = await fetch(url, { method: 'POST', body });
      if (!res.ok) throw new Error('mailbox ' + res.status);
    } catch {
      // No internet or the server is busy: keep what's left and try again shortly.
      outbox = batches.slice(i).flat().concat(outbox);
      clearTimeout(timer);
      timer = setTimeout(flush, RETRY_MS);
      break;
    }
  }
  sending = false;
  if (outbox.length && !timer) timer = setTimeout(flush, BATCH_MS);
}

/* ---------- send later ---------- */

// Can the server hold messages? False only when it answers and says it can't (an older server);
// with no internet we don't know, so the message is kept here and tried again.
let holds = false;
export async function canHold() {
  if (holds) return true;
  try { holds = !!(await (await fetch(SERVER + '/')).json()).later; } catch { return true; }
  return holds;
}

// Asks the server to hold a message, locked, and deliver it at `at` (see later.js). The same id replaces
// an earlier one. Throws if it couldn't.
export async function hold(msg, { id, at, note = null }) {
  const body = await lock({ from: store.me(), list: [msg] });
  const res = await fetch(`${await base()}/later/${store.them()}/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ at, note, body }) });
  if (!res.ok) throw new Error('later ' + res.status);
}

// Takes it back. False if it had already gone out. Throws if the server can't be reached.
export async function release(id) {
  const res = await fetch(`${await base()}/later/${store.them()}/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('later ' + res.status);
  return !!(await res.json()).gone;
}

/* ---------- photos and voice notes ---------- */

// Leaves a locked copy of a photo or voice note on the server. Throws if it couldn't (try again later).
export async function putBlob(id, data) {
  const locked = await lock(data);
  const n = Math.ceil(locked.length / PART);
  const url = `${await base()}/blob/${encodeURIComponent(id)}`;
  for (let i = 0; i < n; i++) {
    const res = await fetch(`${url}/${i}?n=${n}`, { method: 'PUT', body: locked.slice(i * PART, (i + 1) * PART) });
    if (!res.ok) throw new Error('upload ' + res.status);
  }
}

// Picks up a photo or voice note left by the other phone. Null if it isn't there.
export async function getBlob(id) {
  const res = await fetch(`${await base()}/blob/${encodeURIComponent(id)}`);
  if (!res.ok) return null;
  const data = await unlock(await res.text());
  return typeof data === 'string' && /^data:(image|audio)\//.test(data) ? data : null;
}

/* ---------- receiving ---------- */

const lastId = () => +store.get().boxSince || 0;

async function handle({ id, body }) {
  id = +id;
  if (!id || seen.has(id) || id <= lastId()) return;
  seen.add(id);
  if (seen.size > 500) seen.delete(seen.values().next().value);
  let mail = null;
  try {
    mail = await unlock(body);
  } catch { /* not locked with our code: skip it */ }
  store.get().boxSince = String(id); // remember where we got to, so the next pick-up starts after it
  store.save();
  if (mail && mail.from === store.them() && Array.isArray(mail.list)) mail.list.forEach((d) => onMail?.(d));
  clearTimeout(doneTimer);
  doneTimer = setTimeout(tidy, DONE_MS);
}

// One at a time and in order, so nothing is handled twice or out of turn.
const take = (rows) => {
  (rows || []).forEach((r) => { chain = chain.then(() => handle(r)).catch(() => {}); });
  return chain;
};

// Tell the server it can throw away what this phone has already picked up.
async function tidy() {
  const upto = lastId();
  if (!upto || !store.get().pair) return;
  try { await fetch(`${await base()}/done/${store.me()}?upto=${upto}`, { method: 'POST' }); } catch { /* next time */ }
}

// Pick up anything waiting (also works where live connections are blocked).
export async function pull() {
  if (!store.get().pair) return;
  try {
    const res = await fetch(`${await base()}/mail/${store.me()}?after=${lastId()}`);
    if (res.ok) await take((await res.json()).mail);
  } catch { /* offline */ }
}

// Listen while the app is on screen: the server hands over anything waiting, then new mail as it lands.
async function openLive() {
  closeLive();
  if (document.hidden || !store.get().pair || typeof WebSocket === 'undefined') return;
  await chain;
  const url = `${(await base()).replace(/^http/, 'ws')}/live/${store.me()}?after=${lastId()}`;
  if (document.hidden || live) return;
  let ws;
  try {
    ws = new WebSocket(url);
  } catch {
    liveRetry = setTimeout(openLive, RETRY_MS);
    return;
  }
  live = ws;
  ws.onmessage = (e) => {
    if (e.data === 'pong') return;
    try { take(JSON.parse(e.data).mail); } catch { /* ignore */ }
  };
  ws.onopen = () => {
    clearInterval(pinger);
    pinger = setInterval(() => { try { ws.send('ping'); } catch { /* closing */ } }, PING_MS);
  };
  ws.onclose = () => {
    if (live !== ws) return;
    live = null;
    clearInterval(pinger);
    pull();
    liveRetry = setTimeout(openLive, RETRY_MS);
  };
}

function closeLive() {
  clearTimeout(liveRetry);
  clearInterval(pinger);
  const ws = live;
  live = null;
  try { ws?.close(); } catch { /* ignore */ }
}

export function start(deliver) {
  onMail = deliver;
  openLive();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) closeLive();
    else openLive();
  });
  window.addEventListener('online', () => {
    openLive();
    flush();
  });
}
