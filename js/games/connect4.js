import { scoreline, foot } from './shared.js';

const COLS = 7;
const ROWS = 6;

const fresh = (starter = 'a', score = { a: 0, b: 0 }) => ({
  board: Array(COLS * ROWS).fill(null), turn: starter, starter, winner: null, line: null, score,
});

function judge(board, idx) {
  const who = board[idx];
  const r0 = Math.floor(idx / COLS);
  const c0 = idx % COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [idx];
    for (const sign of [1, -1]) {
      let r = r0 + dr * sign;
      let c = c0 + dc * sign;
      while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[r * COLS + c] === who) {
        line.push(r * COLS + c);
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= 4) return { winner: who, line };
  }
  return board.every(Boolean) ? { winner: 'draw', line: null } : null;
}

export default {
  id: 'c4',
  title: 'Connect Four',
  emoji: '🔴',
  blurb: 'Drop discs, line up four',
  stage: true, // your disc waits until you tap Send
  sound: 'drop',
  preview(s) {
    return `<span class="mini mini--c4">${s.board.map((v, i) => `<i class="${v || ''} ${s.line?.includes(i) ? 'win' : ''}"></i>`).join('')}</span>`;
  },
  render(el, ctx) {
    const prev = ctx.prev();
    const s = ctx.get() || fresh();
    const me = ctx.me();
    const esc = ctx.esc;
    let status;
    if (s.winner === 'draw') status = 'It’s a tie! 🤝';
    else if (s.winner) status = s.winner === me ? 'You win! 🎉' : `${esc(ctx.name(s.winner))} wins! 🏆`;
    else status = s.turn === me ? 'Your turn: tap a column ✨' : `${esc(ctx.name(s.turn))}’s turn…`;
    const canPlay = !s.winner && s.turn === me;

    el.innerHTML = `
      ${scoreline(ctx, s.score, { turn: s.winner ? null : s.turn })}
      <p class="game-status" aria-live="polite">${status}</p>
      <div class="c4 ${canPlay ? 'c4--mine' : ''}" aria-label="Board">
        ${s.board
          .map(
            (v, i) =>
              `<button type="button" data-c="${i % COLS}" aria-label="Column ${(i % COLS) + 1}${v ? ', ' + esc(ctx.name(v)) : ''}" ${canPlay ? '' : 'disabled'}>${
                v ? `<i class="${v} ${s.line?.includes(i) ? 'win' : ''} ${(prev?.board ? !prev.board[i] : i === s.last) ? 'new' : ''} ${i === s.last ? 'last' : ''}" style="--r:${Math.floor(i / COLS) + 1}"></i>` : ''
              }</button>`
          )
          .join('')}
      </div>
      ${foot({ over: s.winner, started: s.board.some(Boolean) })}`;

    el.querySelector('.c4').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-c]');
      if (!b || !canPlay) return;
      const c = +b.dataset.c;
      let idx = -1;
      for (let r = ROWS - 1; r >= 0; r--) {
        if (!s.board[r * COLS + c]) { idx = r * COLS + c; break; }
      }
      if (idx < 0) return ctx.toast('That column is full', { ms: 1500 });
      const board = [...s.board];
      board[idx] = me;
      const result = judge(board, idx);
      const score = { ...s.score };
      if (result && result.winner !== 'draw') score[result.winner] = (score[result.winner] || 0) + 1;
      ctx.play({ ...s, board, last: idx, turn: ctx.them(), winner: result?.winner || null, line: result?.line || null, score });
    });

    el.querySelector('#again')?.addEventListener('click', () => {
      const next = fresh(s.starter === 'a' ? 'b' : 'a', s.score);
      if (!s.winner && s.board.some(Boolean)) return ctx.giveUp(next); // costs points
      ctx.set(next);
    });
  },
};
