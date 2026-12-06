// Everything is saved on this device only (localStorage). No database.
// Add ?profile=x to the URL to keep a separate copy (handy for testing two people on one computer).
const profile = new URLSearchParams(location.search).get('profile');
const KEY = 'sweetnest.v1' + (profile ? '.' + profile : '');
const MAX_MESSAGES = 600;

const DEFAULTS = {
  pair: null, // { code, role: 'a' | 'b' }
  people: {
    a: { name: 'Honey', emoji: '🍯' },
    b: { name: 'Sugar', emoji: '🍬' },
    ts: 0,
  },
  messages: [], // { id, from, text, kind, ts, st }
  unread: 0,
  autoShare: false,
  sound: true,
  locs: { a: null, b: null }, // { lat, lng, acc, ts }
  games: {},
  lastSeen: 0,
  push: { send: true, preview: true, setupDone: false },
  partnerIOS: null,
  pendingAsk: 0,
};

const clone = (o) => JSON.parse(JSON.stringify(o));

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      return { ...clone(DEFAULTS), ...saved, people: { ...clone(DEFAULTS.people), ...saved.people }, push: { ...DEFAULTS.push, ...saved.push } };
    }
  } catch { /* fall through to defaults */ }
  return clone(DEFAULTS);
}

let state = load();
const listeners = new Set();

export const get = () => state;

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ }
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

export function reset() {
  localStorage.removeItem(KEY);
  state = clone(DEFAULTS);
}

export const me = () => state.pair?.role;
export const them = () => (state.pair?.role === 'a' ? 'b' : 'a');
export const person = (role) => state.people[role];
export const nameOf = (role) => state.people[role]?.name || (role === 'a' ? 'Honey' : 'Sugar');
export const emojiOf = (role) => state.people[role]?.emoji || '💗';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
