// Everything is saved on this device only (localStorage). No database.
// One phone can hold several nests. Each nest keeps its own code, partner, chat, games and settings;
// only the open (active) nest is connected at a time.
// Add ?profile=x to the URL to keep a separate copy (handy for testing two people on one computer).
const profile = new URLSearchParams(location.search).get('profile');
const BASE = 'sweetnest.v1' + (profile ? '.' + profile : '');
const REGISTRY_KEY = BASE + '.nests';
const dataKey = (id) => `${BASE}.n.${id}`;
const MAX_MESSAGES = 600;

const DEFAULTS = {
  pair: null, // { code, role: 'a' | 'b', made: true if this phone created the nest }
  met: false, // true once the two phones have connected at least once
  movedSeat: false,
  boxSince: '', // the last mailbox message picked up // true once this phone has switched from Honey to Sugar (or back) to fix a mix-up
  // Your names, picked by each of you (Honey and Sugar until then), and the nest's own name.
  // Each part has its own time, so a change to one name never undoes a change to the other.
  people: {
    a: { name: 'Honey', emoji: '🍯', ts: 0 },
    b: { name: 'Sugar', emoji: '🍬', ts: 0 },
    nest: { name: '', ts: 0 },
    ts: 0,
  },
  messages: [], // { id, from, text, kind, ts, st }
  unread: 0,
  autoShare: true, // location sharing is on by default; each person can turn it off in Us
  sound: true,
  locs: { a: null, b: null }, // { lat, lng, acc, ts }
  games: {},
  tasks: [], // things to get done, for yourself or each other (see tasks.js)
  lastSeen: 0,
  push: { send: true, preview: true, setupDone: false, on: false }, // on = built-in notifications set up on this phone
  partnerIOS: null,
  partnerNotif: null, // has their phone turned on notifications? (null = don't know yet)
  pendingAsk: 0,
  createdAt: 0,
  moods: { a: null, b: null }, // { e, ts }
  special: { since: '', label: '', date: '', ts: 0 },
  together: [], // days ('YYYY-MM-DD') when both of you were in the app
  daily: {}, // 'YYYY-MM-DD' -> { a: answer, b: answer }
  rituals: {}, // 'YYYY-MM-DD' -> { a: true, b: true } when each said good morning or good night
  letters: [], // "Open when…" letters { id, from, title, text, unlockAt, ts, openedAt, del }
  ledger: [], // love points and forfeits from games (see points.js)
  bucket: [], // bucket list { id, text, by, done, doneAt, ts, del }
  tuneQ: [], // Listen together "Up next" { q, id, title, by, len, who, ts, del }
  readReceipts: true, // tell each other when messages have been read (both need it on to see "Read")
  readTs: 0, // they've read my messages up to this time…
  readAt: 0, // …and when they did
  readSent: 0, // I've told them I read theirs up to this time
  // Lifetime counts (they keep going even when old messages are tidied out of the chat)
  counts: { from: 0, msg: { a: 0, b: 0 }, voice: { a: 0, b: 0 }, photo: { a: 0, b: 0 }, night: { a: 0, b: 0 } }, // from: when counting began
  scheduled: [], // "Send later" texts waiting for their moment { id, text, at, ts, posted } (see later.js)
  // The rest is in extras.js
  stars: [], // messages kept in "Best of us" { id, from, kind, text, media, dur, ts, by, sts, del }
  callLog: [], // the calls you've had { id, ts, dur, by, missed }
  wishes: [], // shared gift wishlist { id, text, by, got, gotAt, ts, del }
  giftsMine: [], // my private gift ideas for my love { id, text, done, ts }: never sent anywhere, not even to the backup
  visit: { date: '', ts: 0 }, // our next visit's date (last one to change it wins)
  visitItems: [], // packing list for the visit { id, text, by, done, doneAt, ts, del }
  sleepNights: {}, // 'YYYY-MM-DD' -> { a: startTs, b: startTs, aEnd: 0, bEnd: 0 } when you fell asleep together
  badges: [], // ids of badges you've earned (see badges.js); they never un-earn
};

const clone = (o) => JSON.parse(JSON.stringify(o));
export const nestIdOf = (pair) => `${pair.code}-${pair.role}`;

function readRegistry() {
  try {
    const r = JSON.parse(localStorage.getItem(REGISTRY_KEY));
    if (r && Array.isArray(r.list)) return r;
  } catch { /* fall through */ }
  return null;
}

function writeRegistry() {
  try { localStorage.setItem(REGISTRY_KEY, JSON.stringify(registry)); } catch { /* storage blocked */ }
}

// Older versions kept one nest under BASE. Move it into the list of nests.
function loadRegistry() {
  const existing = readRegistry();
  if (existing) return existing;
  const reg = { active: null, list: [] };
  const old = localStorage.getItem(BASE);
  if (old) {
    try {
      const s = JSON.parse(old);
      if (s.pair) {
        const id = nestIdOf(s.pair);
        localStorage.setItem(dataKey(id), old);
        reg.active = id;
        reg.list.push({ id, code: s.pair.code, role: s.pair.role });
      }
      localStorage.removeItem(BASE);
    } catch { /* leave the old data where it is */ }
  }
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(reg));
  return reg;
}

function loadNest(id) {
  try {
    const raw = id && localStorage.getItem(dataKey(id));
    if (raw) {
      const saved = JSON.parse(raw);
      return {
        ...clone(DEFAULTS),
        ...saved,
        people: { ...clone(DEFAULTS.people), ...saved.people, nest: { ...DEFAULTS.people.nest, ...saved.people?.nest } },
        push: { ...DEFAULTS.push, ...saved.push },
      };
    }
  } catch { /* fall through to defaults */ }
  return clone(DEFAULTS);
}

let registry = loadRegistry();
if (registry.active && !registry.list.some((n) => n.id === registry.active)) registry.active = registry.list[0]?.id || null;
let state = loadNest(registry.active);
const listeners = new Set();
if (state.pair) save(); // keeps the list of nests up to date with names

export const get = () => state;

export function save() {
  if (!state.pair) return;
  const id = nestIdOf(state.pair);
  try { localStorage.setItem(dataKey(id), JSON.stringify(state)); } catch { /* storage full or blocked */ }
  const other = state.pair.role === 'a' ? 'b' : 'a';
  const summary = {
    id,
    code: state.pair.code,
    role: state.pair.role,
    me: state.people[state.pair.role],
    partner: state.people[other],
    nest: state.people.nest?.name || '',
    lastSeen: state.lastSeen,
    createdAt: state.createdAt,
  };
  const i = registry.list.findIndex((n) => n.id === id);
  if (i >= 0) registry.list[i] = summary;
  else registry.list.push(summary);
  registry.active = id;
  writeRegistry();
}

export function update(fn) {
  fn(state);
  if (state.messages.length > MAX_MESSAGES) state.messages = state.messages.slice(-MAX_MESSAGES);
  save();
  listeners.forEach((l) => l(state));
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/* ---- nests on this phone ---- */

export const nests = () => registry.list.slice();
export const activeId = () => registry.active;
export const hasNest = (id) => registry.list.some((n) => n.id === id);

// Start a blank nest in memory. It's saved (and becomes active) once it gets a code.
export function startNew() {
  state = clone(DEFAULTS);
}

export function switchTo(id) {
  if (!hasNest(id)) return;
  registry.active = id;
  writeRegistry();
}

export function removeNest(id) {
  localStorage.removeItem(dataKey(id));
  registry.list = registry.list.filter((n) => n.id !== id);
  if (registry.active === id) registry.active = registry.list[0]?.id || null;
  writeRegistry();
}

/* ---- seats ----
   Each nest has two seats, Honey (a) and Sugar (b). If someone joins in a seat that's already taken,
   the phone that hasn't met its partner yet moves to the free seat. */

export const isFresh = () =>
  !state.met && !state.lastSeen && !state.messages.some((m) => m.from === them());

export function markMet() {
  if (!state.met) update((s) => { s.met = true; });
}

// Move this nest to the other seat. Only for a nest that hasn't connected yet, so nothing shared is lost:
// my waiting messages come along; names, moods and games start fresh and sync from my love.
export function takeOtherSeat() {
  const old = state.pair;
  const role = old.role === 'a' ? 'b' : 'a';
  const fresh = clone(DEFAULTS);
  state = {
    ...fresh,
    pair: { code: old.code, role },
    createdAt: state.createdAt,
    autoShare: state.autoShare,
    sound: state.sound,
    special: state.special,
    // Keep the name I picked: it moves with me to the other seat.
    people: { ...fresh.people, [role]: { ...state.people[old.role], ts: Date.now() }, nest: state.people.nest || fresh.people.nest, ts: Date.now() },
    movedSeat: true,
    messages: state.messages.map((m) => ({ ...m, from: role, react: undefined })),
  };
  removeNest(nestIdOf(old));
  save();
  return role;
}

const DEVICE_KEY = BASE + '.device';
export function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = uid();
    try { localStorage.setItem(DEVICE_KEY, id); } catch { /* storage blocked */ }
  }
  return id;
}

/* ---- people ---- */

export const me = () => state.pair?.role;
export const them = () => (state.pair?.role === 'a' ? 'b' : 'a');
export const person = (role) => state.people[role];
export const nestName = () => state.people.nest?.name || '';
const PEOPLE_KEYS = ['a', 'b', 'nest'];
const partTs = (p, k) => p?.[k]?.ts ?? p?.ts ?? 0;
// A profile photo travels as a small round JPEG (about 20 KB); anything else is ignored.
const okPhoto = (s) => (typeof s === 'string' && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 200000 ? s : '');

// Names (and the nest name) from the other phone: keep whichever version of each part is newer.
// Returns true if anything changed.
export function mergePeople(incoming) {
  if (!incoming || typeof incoming !== 'object') return false;
  const cur = state.people;
  const next = { ...cur };
  let changed = false;
  for (const k of PEOPLE_KEYS) {
    const inc = incoming[k];
    if (!inc || typeof inc.name !== 'string') continue;
    if (partTs(incoming, k) > partTs(cur, k)) {
      next[k] = k === 'nest'
        ? { name: inc.name.slice(0, 40), ts: partTs(incoming, k) }
        : { name: inc.name.slice(0, 24) || cur[k].name, emoji: String(inc.emoji || cur[k].emoji).slice(0, 8), photo: okPhoto(inc.photo), ts: partTs(incoming, k) };
      changed = true;
    }
  }
  if (!changed) return false;
  next.ts = Math.max(...PEOPLE_KEYS.map((k) => partTs(next, k)));
  update((s) => { s.people = next; });
  return true;
}

// Change names here: { a: {name, emoji}, b: {...}, nest: 'Our nest' }. Only parts that really changed get a new time.
export function setPeople(changes) {
  const now = Date.now();
  const next = { ...state.people };
  for (const k of PEOPLE_KEYS) {
    if (!(k in changes)) continue;
    if (k === 'nest') {
      const name = String(changes.nest || '').trim().slice(0, 40);
      if (name !== (next.nest?.name || '')) next.nest = { name, ts: now };
    } else {
      const photo = 'photo' in changes[k] ? okPhoto(changes[k].photo) : next[k].photo || '';
      const p = { name: String(changes[k].name || '').trim().slice(0, 24) || next[k].name, emoji: changes[k].emoji || next[k].emoji, photo };
      if (p.name !== next[k].name || p.emoji !== next[k].emoji || p.photo !== (next[k].photo || '')) next[k] = { ...p, ts: now };
    }
  }
  next.ts = Math.max(...PEOPLE_KEYS.map((k) => partTs(next, k)));
  update((s) => { s.people = next; });
  return next;
}

export const nameOf = (role) => state.people[role]?.name || (role === 'a' ? 'Honey' : 'Sugar');
export const emojiOf = (role) => state.people[role]?.emoji || '💗';
export const photoOf = (role) => state.people[role]?.photo || '';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
