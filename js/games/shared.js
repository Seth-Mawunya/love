import { esc } from '../ui.js';

/* helpers shared by the board games */
export function scoreline(ctx, score) {
  return `<p class="scoreline">
    <span class="a">${esc(ctx.emoji('a'))} ${esc(ctx.name('a'))} ${score?.a || 0}</span>
    <span class="b">${esc(ctx.emoji('b'))} ${esc(ctx.name('b'))} ${score?.b || 0}</span>
  </p>`;
}

export const pick = (arr, avoid = -1) => {
  if (arr.length < 2) return 0;
  let i;
  do i = Math.floor(Math.random() * arr.length);
  while (i === avoid);
  return i;
};
