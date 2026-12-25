// Love points 💗 and forfeits, shared by both phones.
// Every point (and every forfeit) is an entry with its own id. The phone where it happened makes it and
// sends it over; the other phone adds the ones it doesn't have yet. So both phones always add up the same,
// even when you play apart and catch up later.
//   win      +10 to whoever won a round
//   draw     +3 each
//   giveup   −5 to whoever gave up a round half-way
//   forfeit  a little task for whoever lost; they tap "Done" once they've done it
//   task     +5 to +20 for ticking off a task (and the same back if it's unticked, see tasks.js)
import * as store from './store.js';
import * as link from './link.js';
import { FORFEITS } from './games/decks.js';

export const WIN = 10;
export const DRAW = 3;
export const GIVE_UP = 5;

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function init() {
  link.on('pts', (d) => merge(Array.isArray(d.items) ? d.items : []));
  link.on('_open', () => {
    const all = store.get().ledger || [];
    if (all.length) link.send({ t: 'pts', items: all });
  });
}

function clean(x) {
  if (!x || typeof x.id !== 'string' || !/^[ab]$/.test(x.who)) return null;
  return {
    id: x.id.slice(0, 24),
    ts: +x.ts || 0,
    g: String(x.g || '').slice(0, 12),
    who: x.who,
    kind: ['win', 'draw', 'giveup', 'forfeit', 'task'].includes(x.kind) ? x.kind : 'win',
    pts: Math.max(-50, Math.min(50, Math.round(+x.pts || 0))),
    ...(x.kind === 'forfeit' ? { text: String(x.text || '').slice(0, 200), done: !!x.done } : {}),
  };
}

function merge(items) {
  const got = items.map(clean).filter(Boolean);
  if (!got.length) return;
  let changed = false;
  const s0 = store.get();
  const have = new Map((s0.ledger || []).map((x) => [x.id, x]));
  for (const x of got) {
    const mine = have.get(x.id);
    if (!mine) changed = true;
    else if (x.kind === 'forfeit' && x.done && !mine.done) changed = true;
  }
  if (!changed) return;
  store.update((s) => {
    s.ledger ||= [];
    const byId = new Map(s.ledger.map((x) => [x.id, x]));
    for (const x of got) {
      const mine = byId.get(x.id);
      if (!mine) s.ledger.push(x);
      else if (x.kind === 'forfeit' && x.done) mine.done = true;
    }
  });
}

// Add entries here and send them to the other phone.
function record(items) {
  if (!items.length) return;
  store.update((s) => { (s.ledger ||= []).push(...items); });
  link.send({ t: 'pts', items });
}

// Points for a task. The id is the same however often it's sent, so it never counts twice.
export function award(id, who, pts) {
  if (!pts || (store.get().ledger || []).some((x) => x.id === id)) return;
  record([{ id, ts: Date.now(), g: 'task', who, kind: 'task', pts }]);
}

// Points earned from tasks since Monday.
export function taskWeek() {
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
  const t = { a: 0, b: 0 };
  (store.get().ledger || []).forEach((x) => { if (x.g === 'task' && x.ts >= +from) t[x.who] += x.pts || 0; });
  return t;
}

const randomForfeit = () => FORFEITS[Math.floor(Math.random() * FORFEITS.length)];

// Ids and a forfeit both phones come up with on their own, for a round that ended on both at once.
const sharedId = (g, ts) => { let n = 0; return () => `${g.slice(0, 6)}-${ts.toString(36)}-${n++}`; };
const sharedForfeit = (ts) => FORFEITS[Math.floor(ts / 7) % FORFEITS.length];

// A round just ended in a move made on this phone: give out points and a forfeit for the loser.
// winner: 'a' | 'b' | 'draw' | 'both'. gaveUp: the role that gave up half-way, if any.
// mode: 'duel' (the loser gets a forfeit), 'solo' (points only: quiz, Word Duel), 'team' (Draw & Guess).
export function roundOver(g, ts, winner, { gaveUp = null, mode = 'duel', shared = false } = {}) {
  const id = shared ? sharedId(g, ts) : uid;
  const both = winner === 'both';
  const items = [];
  if (winner === 'draw') {
    ['a', 'b'].forEach((who) => items.push({ id: id(), ts, g, who, kind: 'draw', pts: DRAW }));
  } else if (both) {
    // Teamwork rounds (Draw & Guess): you both score, nobody loses.
    ['a', 'b'].forEach((who) => items.push({ id: id(), ts, g, who, kind: 'win', pts: WIN / 2 }));
  } else if (winner) {
    const loser = winner === 'a' ? 'b' : 'a';
    items.push({ id: id(), ts, g, who: winner, kind: 'win', pts: WIN });
    if (gaveUp) items.push({ id: id(), ts, g, who: gaveUp, kind: 'giveup', pts: -GIVE_UP });
    if (mode === 'duel') items.push({ id: id(), ts, g, who: loser, kind: 'forfeit', pts: 0, text: shared ? sharedForfeit(ts) : randomForfeit(), done: false });
  }
  const have = new Set((store.get().ledger || []).map((x) => x.id));
  record(items.filter((x) => !have.has(x.id)));
}

export function markDone(id) {
  const x = (store.get().ledger || []).find((y) => y.id === id);
  if (!x || x.done) return;
  store.update((s) => { const y = s.ledger.find((z) => z.id === id); if (y) y.done = true; });
  link.send({ t: 'pts', items: [{ ...x, done: true }] });
}

export function totals() {
  const t = { a: 0, b: 0 };
  (store.get().ledger || []).forEach((x) => { t[x.who] += x.pts || 0; });
  return t;
}

// Forfeits not done yet, newest first.
export const owed = () => (store.get().ledger || []).filter((x) => x.kind === 'forfeit' && !x.done).sort((x, y) => y.ts - x.ts);

// How the round that ended at this exact game state went: { winner, pts, forfeit, gaveUp } or null.
export function resultAt(g, ts) {
  if (!ts) return null;
  const here = (store.get().ledger || []).filter((x) => x.g === g && x.ts === ts);
  if (!here.length) return null;
  const draw = here.some((x) => x.kind === 'draw');
  const win = here.find((x) => x.kind === 'win');
  const both = here.filter((x) => x.kind === 'win').length === 2;
  return {
    winner: draw ? 'draw' : both ? 'both' : win?.who || null,
    pts: draw ? DRAW : win?.pts || 0,
    forfeit: here.find((x) => x.kind === 'forfeit') || null,
    gaveUp: here.find((x) => x.kind === 'giveup')?.who || null,
  };
}
