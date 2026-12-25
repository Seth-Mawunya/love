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
