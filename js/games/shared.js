import { esc, face } from '../ui.js';

/* helpers shared by the games */

// The two of you, your scores, and whose turn it is (their side glows).
export function scoreline(ctx, score, { turn = null } = {}) {
  const was = ctx.prev()?.[ctx.scoreKey];
  if (ctx.drafting()) turn = ctx.me(); // still yours until you tap Send
  const side = (r) => {
    const n = score?.[r] || 0;
    const up = was && n > (was[r] || 0);
    return `<span class="vs__side vs__side--${r} ${turn === r ? 'vs__side--turn' : ''}">
      <span class="vs__face" aria-hidden="true">${face(r)}</span>
      <span class="vs__name">${esc(ctx.name(r))}</span>
      <strong class="vs__num ${up ? 'vs__num--up' : ''}">${n}</strong>
    </span>`;
  };
  return `<div class="vs">${side('a')}${side('b')}</div>`;
}

// Under a board: a big "Play again" once a round is over, a quiet "Give up" while it's on, nothing before.
export function foot({ over, started, play = 'Play again', quit = 'Give up round' }) {
  if (over) return `<div class="game-foot"><button class="btn btn--primary btn--block" type="button" id="again">${play}</button></div>`;
  return started ? `<div class="game-foot"><button class="game-quit" type="button" id="again">${quit}</button></div>` : '';
}

export const pick = (arr, avoid = -1) => {
  if (arr.length < 2) return 0;
  let i;
  do i = Math.floor(Math.random() * arr.length);
  while (i === avoid);
  return i;
};

// Pick a card you haven't had lately: seen is the list of the last ones, newest at the end.
export function deal(deck, seen = []) {
  const recent = seen.slice(-Math.floor(deck.length * 0.7));
  const left = deck.map((_, i) => i).filter((i) => !recent.includes(i));
  const i = left[Math.floor(Math.random() * left.length)] ?? 0;
  return { i, seen: [...recent, i] };
}

// How many letters apart two words are.
export function apart(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// The rules, folded away under a game.
export const rules = (text) => `<details class="more game-rules"><summary>How to play</summary><p>${text}</p></details>`;

// The same "random" numbers on both phones, from a number you both know (like the round).
export function seeded(n) {
  let x = (n * 2654435761) >>> 0 || 1;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Games where you both answer the same five cards in secret, then compare (Same Brain, Who's More Likely).
// The cards come from the round number, so both phones always have the same ones, even apart.
export function fives({ deck, same, need }) {
  const rnd = seeded(7);
  const order = deck.map((_, i) => [rnd(), i]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const settled = (s) => s?.ans?.a != null && s?.ans?.b != null;
  const cards = (n) => Array.from({ length: 5 }, (_, k) => deck[order[((n - 1) * 5 + k) % deck.length]]);
  const matches = (ans) => ans.a.map((x, k) => same(x, ans.b[k]));
  const finish = (s) => {
    if (!settled(s) || matches(s.ans).filter(Boolean).length < need) return s;
    return { ...s, score: { a: (s.score?.a || 0) + 1, b: (s.score?.b || 0) + 1 } };
  };
  return {
    settled, cards, matches,
    fresh: (last) => ({ n: (last?.n || 0) + 1, ans: { a: null, b: null }, score: last?.score || { a: 0, b: 0 }, last: last ? { n: last.n, ans: last.ans } : null }),
    answer: (s, me, mine) => finish({ ...s, ans: { ...s.ans, [me]: mine } }),
    // You can both finish at the same moment: keep both sets.
    merge(local, remote) {
      if (local.n !== remote.n) return local.n > remote.n ? local : remote;
      const base = settled(local) ? local : remote;
      const ans = { a: local.ans.a ?? remote.ans.a, b: local.ans.b ?? remote.ans.b };
      const out = { ...base, ans, ts: Math.max(local.ts || 0, remote.ts || 0) };
      return settled(out) && !settled(base) ? finish(out) : out;
    },
    status(s, me, them) {
      if (!s) return 'Tap to play';
      const other = me === 'a' ? 'b' : 'a';
      if (settled(s)) return `You matched ${matches(s.ans).filter(Boolean).length} of 5 💞`;
      if (s.ans[me]) return `Waiting for ${them}…`;
      return s.ans[other] ? `${them} is done: your move ✨` : 'Your move ✨';
    },
  };
}
