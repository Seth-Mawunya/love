import { scoreline, foot } from './shared.js';

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

const fresh = (starter = 'a', score = { a: 0, b: 0 }) => ({
  board: Array(9).fill(null), turn: starter, starter, winner: null, line: null, score,
});

function judge(board) {
  for (const l of LINES) {
    const [x, y, z] = l;
    if (board[x] && board[x] === board[y] && board[x] === board[z]) return { winner: board[x], line: l };
  }
  return board.every(Boolean) ? { winner: 'draw', line: null } : null;
}

export default {
  id: 'ttt',
  title: 'Tic-Tac-Toe',
  emoji: '⭕',
  blurb: 'Three in a row, with your emojis',
  stage: true, // your mark waits until you tap Send
  sound: 'mark',
  preview(s, me, emoji) {
    return `<span class="mini mini--ttt">${s.board.map((v, i) => `<i class="${s.line?.includes(i) ? 'win' : ''}">${v ? emoji(v) : ''}</i>`).join('')}</span>`;
  },
  render(el, ctx) {
    const prev = ctx.prev();
    const s = ctx.get() || fresh();
    const me = ctx.me();
    const esc = ctx.esc;
    let status;
    if (s.winner === 'draw') status = 'It’s a tie! 🤝';
    else if (s.winner) status = s.winner === me ? 'You win! 🎉' : `${esc(ctx.name(s.winner))} wins! 🏆`;
    else status = s.turn === me ? 'Your turn ✨' : `${esc(ctx.name(s.turn))}’s turn…`;

    el.innerHTML = `
      ${scoreline(ctx, s.score, { turn: s.winner ? null : s.turn })}
      <p class="game-status" aria-live="polite">${status}</p>
      <div class="ttt" role="grid" aria-label="Board">
        ${s.board
          .map(
            (v, i) =>
              `<button type="button" data-i="${i}" class="${s.line?.includes(i) ? 'win' : ''} ${v ? 'is-' + v : ''} ${v && (prev?.board ? !prev.board[i] : i === s.last) ? 'new' : ''} ${i === s.last && !s.winner ? 'last' : ''}"
                aria-label="Square ${i + 1}${v ? ', ' + esc(ctx.name(v)) : ''}"
                ${v || s.winner || s.turn !== me ? 'disabled' : ''}>${v ? `<i>${esc(ctx.emoji(v))}</i>` : ''}</button>`
          )
          .join('')}
      </div>
      ${foot({ over: s.winner, started: s.board.some(Boolean) })}`;

    el.querySelector('.ttt').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b || b.disabled) return;
      const i = +b.dataset.i;
      if (s.board[i] || s.winner || s.turn !== me) return;
      const board = [...s.board];
      board[i] = me;
      const result = judge(board);
      const score = { ...s.score };
      if (result && result.winner !== 'draw') score[result.winner] = (score[result.winner] || 0) + 1;
      ctx.play({ ...s, board, last: i, turn: ctx.them(), winner: result?.winner || null, line: result?.line || null, score });
    });

    el.querySelector('#again')?.addEventListener('click', () => {
      const starter = s.starter === 'a' ? 'b' : 'a';
      if (!s.winner && s.board.some(Boolean)) return ctx.giveUp(fresh(starter, s.score)); // costs points
      ctx.set(fresh(starter, s.score));
    });
  },
};
