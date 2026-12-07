// The mailbox: so things still arrive when you're not both in the app at the same time.
// When the direct phone-to-phone link is down, small messages (texts, buzzes, game moves, moods…) are
// locked with your nest code and left on the free ntfy.sh service, which keeps them for about 12 hours.
// The other phone picks them up as soon as Sweet Nest is open. Only your two phones know the code,
// so nobody else can read them. Nothing here is a database: ntfy forgets everything after 12 hours.
import * as store from './store.js';

const SERVER = 'https://ntfy.sh';
const MAX_BODY = 3800; // ntfy turns bigger messages into attachments; we stay below that
const BATCH_MS = 700; // gather what's sent in quick succession into one delivery
const RETRY_MS = 10000;
const SALT = 'sweetnest-mailbox-v1';

const enc = new TextEncoder();
const dec = new TextDecoder();
const topics = {};
let keyFor = { code: null, key: null };
let outbox = [];
let timer = null;
let sending = false;
let onMail = null;
let live = null;
let liveRetry = null;
const seen = new Set();

const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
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

async function topic(role) {
  const id = `${store.get().pair.code}:${role}`;
  if (!topics[id]) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('sweetnest-box:' + id)));
    topics[id] = 'snbox-' + Array.from(hash.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return topics[id];
}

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
  if (lockedSize([msg]) > MAX_BODY) return; // too big for the mailbox; it goes when you're both in the app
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
  if (!outbox.length) return;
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

  const to = await topic(store.them());
  for (let i = 0; i < batches.length; i++) {
    try {
      const body = await lock({ from: store.me(), list: batches[i] });
      const res = await fetch(`${SERVER}/${to}`, { method: 'POST', body });
      if (!res.ok) throw new Error('ntfy ' + res.status);
    } catch {
      // No internet or ntfy is busy: keep what's left and try again shortly.
      outbox = batches.slice(i).flat().concat(outbox);
      clearTimeout(timer);
      timer = setTimeout(flush, RETRY_MS);
      break;
    }
  }
  sending = false;
  if (outbox.length && !timer) timer = setTimeout(flush, BATCH_MS);
}

/* ---------- receiving ---------- */

async function handle(m) {
  if (!m || m.event !== 'message' || typeof m.message !== 'string' || seen.has(m.id)) return;
  seen.add(m.id);
  if (seen.size > 500) seen.delete(seen.values().next().value);
  const s = store.get();
  s.boxSince = m.id; // remember where we got to, so the next pick-up starts after it
  store.save();
  let mail;
  try {
    mail = await unlock(m.message);
  } catch {
    return; // not locked with our code: ignore
  }
  if (mail.from !== store.them() || !Array.isArray(mail.list)) return;
  mail.list.forEach((d) => onMail?.(d));
}

// Listen while the app is on screen. ntfy first hands over anything waiting, then new mail as it comes.
async function openLive() {
  closeLive();
  if (document.hidden || !store.get().pair || typeof EventSource === 'undefined') return;
  const since = store.get().boxSince || '12h';
  const es = new EventSource(`${SERVER}/${await topic(store.me())}/sse?since=${encodeURIComponent(since)}`);
  live = es;
  es.onmessage = (e) => {
    try { handle(JSON.parse(e.data)); } catch { /* ignore */ }
  };
  es.onerror = () => {
    if (live !== es) return;
    closeLive();
    liveRetry = setTimeout(openLive, 5000);
  };
}

function closeLive() {
  clearTimeout(liveRetry);
  live?.close();
  live = null;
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
