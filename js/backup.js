// Backups: so a lost, broken or new phone doesn't mean losing your chats.
// A few minutes after something changes (at most every 10 minutes), the whole nest (chat, letters, bucket
// list, points, games, moods, special days) is locked with your nest code on this phone and kept on
// Sweet Nest's own server, along with the chat's photos and voice notes. Only your two phones know the
// code, so the server only ever holds scrambled data. Each of you has your own backup; either one can
// bring the chat back, because it's the same chat seen from two sides.
import * as store from './store.js';
import * as media from './media.js';
import { nestPath } from './server.js';
import { toast, ask } from './ui.js';

const SALT = 'sweetnest-backup-v1';
const PART = 900000; // characters per piece (the server takes up to 1,000,000)
const MAX_MEDIA_PARTS = 12;
const AFTER_CHANGE_MS = 3 * 60000;
const MIN_GAP_MS = 10 * 60000;
const DAY_MS = 86400000;
// Things that belong to this phone, not the nest: never brought back from a backup.
// giftsMine (your secret gift ideas) never leaves this phone at all — not even in your own backup.
const DEVICE_ONLY = ['pair', 'push', 'boxSince', 'unread', 'pendingAsk', 'readSent', 'movedSeat', 'partnerNotif', 'partnerIOS', 'giftsMine'];
// From your love's backup, only what you share (not their settings).
const SHARED = ['messages', 'letters', 'bucket', 'ledger', 'together', 'daily', 'rituals', 'special', 'games', 'moods', 'tuneQ', 'createdAt', 'locs', 'met', 'stars', 'callLog', 'wishes', 'visit', 'visitItems', 'sleepNights', 'badges', 'counts', 'tasks'];
const enc = new TextEncoder();
const dec = new TextDecoder();
const profile = new URLSearchParams(location.search).get('profile');
const metaKey = () => `sweetnest.backup${profile ? '.' + profile : ''}.${store.activeId()}`;
const readMeta = () => {
  try { return { on: true, last: 0, size: 0, err: '', ...JSON.parse(localStorage.getItem(metaKey())) }; } catch { return { on: true, last: 0, size: 0, err: '' }; }
};
const writeMeta = (patch) => {
  try { localStorage.setItem(metaKey(), JSON.stringify({ ...readMeta(), ...patch })); } catch { /* storage blocked */ }
};
export const info = () => readMeta();
export function setAuto(on) {
  writeMeta({ on: !!on });
  if (on) schedule();
}

/* ---------- locking ---------- */

let keyFor = { code: null, key: null };
function key() {
  const code = store.get().pair.code;
  if (keyFor.code !== code) {
    keyFor = {
      code,
      key: crypto.subtle
        .importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey'])
        .then((k) => crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: enc.encode(SALT), iterations: 100000, hash: 'SHA-256' },
          k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
        )),
    };
  }
  return keyFor.key;
}
const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function seal(textIn) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), enc.encode(textIn)));
  const out = new Uint8Array(12 + data.length);
  out.set(iv);
  out.set(data, 12);
  return toB64(out);
}
async function open(b64) {
  const all = fromB64(b64.trim());
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await key(), all.slice(12)));
}
const split = (s) => {
  const out = [];
  for (let i = 0; i < s.length; i += PART) out.push(s.slice(i, i + PART));
  return out;
};

/* ---------- talking to the server ---------- */

async function call(path, { method = 'GET', body, json = true } = {}) {
  const base = await nestPath(store.get().pair.code);
  const r = await fetch(base + path, {
    method,
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json' } } : {}),
  });
  if (!r.ok) {
    const e = new Error(r.status === 404 ? 'none' : `server said ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return json ? r.json() : r.text();
}

/* ---------- backing up ---------- */

let running = null;
let dirty = false;
let timer = 0;

// Photos and voice notes the nest still needs: the chat's, plus any kept in "Best of us" ⭐
const mediaIds = (s) => [
  ...new Set([...s.messages.filter((m) => m.media && !m.del).map((m) => m.media), ...(s.stars || []).filter((x) => x.media && !x.del).map((x) => x.media)]),
];

// force: replace the backup even if it holds more than this phone (Settings asks first).
export function backUp({ force = false } = {}) {
  if (!running) running = doBackUp(force).finally(() => { running = null; });
  return running;
}

// A phone that has never backed up this nest, while the server holds a bigger backup of the same seat:
// probably a new phone that hasn't restored yet. It must not cover that backup with a nearly empty one.
export class Bigger extends Error {
  constructor(b) { super('bigger backup'); this.backup = b; }
}

async function doBackUp(force) {
  const s = store.get();
  if (!s.pair) return null;
  dirty = false;
  try {
    const state = Object.fromEntries(Object.entries(s).filter(([k]) => !DEVICE_ONLY.includes(k)));
    const sealed = await seal(JSON.stringify({ v: 1, role: s.pair.role, at: Date.now(), state }));
    if (!force && !readMeta().last) {
      const theirs = (await call('/binfo'))[s.pair.role];
      if (theirs && theirs.size > sealed.length) throw new Bigger(theirs);
    }
    // Photos and voice notes first (each only once: the server says which it already has).
    const ids = mediaIds(s);
    const { have = [] } = await call('/bhave', { method: 'POST', body: { ids } });
    const kept = new Set(have);
    for (const id of ids) {
      if (kept.has(id)) continue;
      const data = await media.get(id);
      if (!data) continue; // never arrived on this phone
      const parts = split(await seal(data));
      if (parts.length > MAX_MEDIA_PARTS) continue;
      for (let i = 0; i < parts.length; i++) await call(`/bmedia/${id}/${i}?n=${parts.length}`, { method: 'PUT', body: parts[i] });
    }
    // Then the nest itself.
    const parts = split(sealed);
    const v = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const role = s.pair.role;
    for (let i = 0; i < parts.length; i++) await call(`/bstate/${role}/${i}?v=${v}`, { method: 'PUT', body: parts[i] });
    const r = await call(`/bdone/${role}`, { method: 'POST', body: { v, n: parts.length, ids } });
    writeMeta({ last: Date.now(), size: r.size || 0, err: '' });
    return true;
  } catch (e) {
    if (e instanceof Bigger) {
      writeMeta({ err: 'bigger' });
      throw e;
    }
    dirty = true;
    writeMeta({ err: navigator.onLine === false ? 'No internet' : String(e.message || e) });
    throw e;
  }
}

function schedule() {
  if (timer || !readMeta().on || !store.get().pair) return;
  const wait = Math.max(AFTER_CHANGE_MS, readMeta().last + MIN_GAP_MS - Date.now());
  timer = setTimeout(() => {
    timer = 0;
    if (dirty) backUp().catch((e) => { if (!(e instanceof Bigger)) schedule(); }); // no internet: try again later
  }, wait);
}

export function init() {
  store.subscribe(() => {
    dirty = true;
    schedule();
  });
  // Leaving the app is a good moment, if something changed and it's been a while.
  document.addEventListener('visibilitychange', () => {
    const m = readMeta();
    if (document.hidden && dirty && m.on && store.get().pair && Date.now() - m.last > 60000) backUp().catch(() => {});
  });
  // And at least once a day.
  setTimeout(() => {
    const m = readMeta();
    if (m.on && store.get().pair && Date.now() - m.last > DAY_MS) { dirty = true; backUp().catch(() => {}); }
  }, 20000);
}

/* ---------- bringing it back ---------- */

export async function whatsThere() {
  try { return await call('/binfo'); } catch { return {}; }
}

const keyOf = (x) => (x && typeof x === 'object' ? x.id ?? x.q ?? JSON.stringify(x) : x);
function union(older, newer) {
  const by = new Map();
  older.forEach((x) => by.set(keyOf(x), x));
  newer.forEach((x) => by.set(keyOf(x), x)); // what's on this phone wins
  return [...by.values()];
}

function apply(b, fromPartner) {
  const me = store.me();
  const fresh = store.isFresh();
  // In your love's backup, your messages show as theirs-received and theirs as sent: turn that around.
  if (fromPartner && Array.isArray(b.messages)) b = { ...b, messages: b.messages.map((m) => ({ ...m, st: m.from === me ? 'sent' : 'got' })) };
  const keys = (fromPartner ? SHARED : Object.keys(b)).filter((k) => !DEVICE_ONLY.includes(k) && k !== 'people' && k in b);
  store.update((s) => {
    for (const k of keys) {
      const cur = s[k];
      const got = b[k];
      if (Array.isArray(cur) && Array.isArray(got)) s[k] = union(got, cur);
      else if (fresh) s[k] = got;
      else if (cur && got && typeof cur === 'object' && typeof got === 'object') s[k] = { ...got, ...cur };
    }
    s.messages.sort((x, y) => x.ts - y.ts);
    s.unread = 0;
  });
  if (b.people) store.mergePeople(b.people);
}

// Brings back the newest backup of this seat (or, if there's none, your love's) and adds it to this phone.
// Nothing on this phone is deleted.
export async function restore({ onProgress } = {}) {
  const there = await whatsThere();
  const me = store.me();
  const them = store.them();
  const role = there[me] ? me : there[them] ? them : null;
  if (!role) throw new Error('There’s no backup of this nest yet');
  const snap = JSON.parse(await open(await call(`/bstate/${role}`, { json: false })));
  apply(snap.state || {}, role !== me);
  // Then the photos and voice notes this phone doesn't have.
  const ids = mediaIds(store.get());
  const missing = [];
  for (const id of ids) if (!(await media.get(id))) missing.push(id);
  let got = 0;
  for (const id of missing) {
    try {
      await media.put(id, await open(await call(`/bmedia/${id}`, { json: false })));
      got++;
    } catch { /* not in the backup: it stays "still arriving" */ }
    onProgress?.(got, missing.length);
  }
  store.update(() => {}); // the chat draws the photos that just came back
  return { messages: store.get().messages.length, media: got, at: snap.at, fromPartner: role !== me };
}

const when = (ts) => new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const mb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const describe = (b) => `${when(b.ts)} · ${mb(b.size)}`;

export async function runRestore() {
  toast('☁️ Bringing back your nest…', { ms: 3000 });
  try {
    const r = await restore({
      onProgress: (n, of) => { if (n === of || n % 5 === 0) toast(`☁️ Photos and voice notes: ${n} of ${of}`, { ms: 2500 }); },
    });
    toast(`✅ Restored from the backup of ${when(r.at)}${r.media ? `, with ${r.media} photos and voice notes` : ''}`, { ms: 6000 });
    return true;
  } catch (e) {
    toast(e.status ? 'Couldn’t restore right now. Check your internet and try again.' : e.message || 'Couldn’t restore', { ms: 6000 });
    return false;
  }
}

// A phone that just joined a nest: if there's a backup, offer to bring it back.
export async function offerRestore() {
  if (!store.get().pair) return;
  const there = await whatsThere();
  const b = there[store.me()] || there[store.them()];
  if (!b) return;
  const yes = await ask({
    title: 'Bring back your chats?',
    text: `There’s a backup of this nest from ${describe(b)}: messages, photos, voice notes, letters and games. It’s added to this phone.`,
    actions: [{ label: 'Restore', value: true }, { label: 'Not now', value: false, style: 'ghost' }],
  });
  if (yes) runRestore();
}
