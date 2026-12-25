// Dots & Boxes: draw a line, close a box to keep it and go again.
import { scoreline, foot, rules } from './shared.js';

const N = 4; // boxes across and down
const ROWS = (N + 1) * N; // how many lines lie flat; the standing ones come after them

const other = (r) => (r === 'a' ? 'b' : 'a');
const fresh = (starter = 'a', score = { a: 0, b: 0 }) => ({
  lines: Array(ROWS * 2).fill(null), boxes: Array(N * N).fill(null), turn: starter, starter, winner: null, last: null, score,
});
const flat = (r, c) => r * N + c;
const tall = (r, c) => ROWS + r * (N + 1) + c;
const edges = (r, c) => [flat(r, c), flat(r + 1, c), tall(r, c), tall(r, c + 1)];

export function draw(s, i) {
  const me = s.turn;
  const lines = [...s.lines];
  lines[i] = me;
  const boxes = s.boxes.map((b, k) => b || (edges(Math.floor(k / N), k % N).every((e) => lines[e]) ? me : null));
  const closed = boxes.some((b, k) => b !== s.boxes[k]);
  const out = { ...s, lines, boxes, last: i, turn: closed ? me : other(me) };
  if (boxes.every(Boolean)) {
    const a = boxes.filter((b) => b === 'a').length;
    out.winner = a * 2 === boxes.length ? 'draw' : a * 2 > boxes.length ? 'a' : 'b';
    if (out.winner !== 'draw') out.score = { ...s.score, [out.winner]: (s.score[out.winner] || 0) + 1 };
  }
  return { out, closed };
}

export default {
  id: 'dots',
  title: 'Dots & Boxes',
  emoji: '🔲',
  blurb: 'Close a box, go again',
  isNew: true,
  render(el, ctx) {
    const s = ctx.get() || fresh(ctx.me()); // whoever opens it first starts
    const prev = ctx.prev();
    const me = ctx.me();
    const esc = ctx.esc;
    const can = !s.winner && s.turn === me;
    const n = (r) => s.boxes.filter((b) => b === r).length;
    const isNew = (key, i) => (prev?.[key] ? s[key][i] && !prev[key][i] : key === 'lines' && i === s.last);

    const status = s.winner === 'draw' ? 'It’s a tie! 🤝'
      : s.winner ? (s.winner === me ? 'You win! 🎉' : `${esc(ctx.name(s.winner))} wins! 🏆`)
      : can ? (prev?.boxes && prev.turn === me && s.boxes.some((b, i) => isNew('boxes', i)) ? 'A box! Go again ✨' : 'Your turn: draw a line ✨')
      : `${esc(ctx.name(s.turn))}’s turn…`;

    let cells = '';
    for (let y = 0; y <= N * 2; y++) {
      for (let x = 0; x <= N * 2; x++) {
        const r = y >> 1;
        const c = x >> 1;
        if (y % 2 === 0 && x % 2 === 0) { cells += '<span class="db-dot"></span>'; continue; }
        if (y % 2 && x % 2) {
          const k = r * N + c;
          const b = s.boxes[k];
          cells += `<span class="db-box ${b ? 'db-box--' + b : ''} ${isNew('boxes', k) ? 'new' : ''}">${b ? `<i>${esc(ctx.emoji(b))}</i>` : ''}</span>`;
          continue;
        }
        const i = y % 2 ? tall(r, c) : flat(r, c);
        const who = s.lines[i];
        cells += `<button type="button" data-l="${i}" class="db-line ${y % 2 ? 'db-line--tall' : ''} ${who ? 'db-line--' + who : ''} ${isNew('lines', i) ? 'new' : ''} ${i === s.last ? 'last' : ''}"
          aria-label="Line ${i + 1}${who ? ', ' + esc(ctx.name(who)) : ''}" ${can && !who ? '' : 'disabled'}></button>`;
      }
    }

    el.innerHTML = `
      ${scoreline(ctx, s.score, { turn: s.winner ? null : s.turn })}
      <p class="game-status" aria-live="polite">${status}</p>
      <div class="db db--${me} ${can ? 'db--mine' : ''}" aria-label="Board">${cells}</div>
      <p class="game-sub">Boxes: ${esc(ctx.name('a'))} ${n('a')}, ${esc(ctx.name('b'))} ${n('b')}</p>
      ${foot({ over: s.winner, started: s.last !== null })}
      ${rules('Take turns drawing one line between two dots. Whoever draws the fourth side of a box keeps it and goes again. When every box is taken, the most boxes wins.')}`;

    el.querySelector('.db').addEventListener('click', (e) => {
      const b = e.target.closest('[data-l]');
      if (!b || b.disabled || !can) return;
      const { out, closed } = draw(s, +b.dataset.l);
      ctx.sound(closed ? 'right' : 'mark');
      ctx.set(out, { card: !closed || !!out.winner });
    });
    el.querySelector('#again')?.addEventListener('click', () => {
      const next = fresh(other(s.starter), s.score);
      if (!s.winner) return ctx.giveUp(next); // costs points
      ctx.set(next);
    });
  },
};
