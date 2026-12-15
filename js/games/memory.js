import { scoreline } from './shared.js';

const FACES = ['💖', '🌹', '🍓', '🧸', '🌙', '🍫', '🦋', '💍'];
const PEEK_MS = 1100;

function shuffled() {
  const cards = [...FACES, ...FACES];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

const fresh = (starter = 'a', score = { a: 0, b: 0 }, wins = { a: 0, b: 0 }) => ({
  cards: shuffled(), matched: Array(16).fill(null), open: [], turn: starter, starter, score, wins, miss: false,
});

let hideTimer = null;

export default {
  id: 'memory',
  title: 'Memory Match',
  emoji: '🃏',
  blurb: 'Find the pairs, take turns',
  scoreKey: 'wins', // score counts pairs; round wins are in wins
  render(el, ctx) {
    const s = ctx.get() || fresh();
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const pairsLeft = s.matched.filter((x) => !x).length / 2;
    const done = pairsLeft === 0;
    const canPlay = !done && !s.miss && s.turn === me && s.open.length < 2;

    let status;
    if (done) {
      const a = s.score.a || 0;
      const b = s.score.b || 0;
      status = a === b ? 'It’s a tie! 🤝' : (a > b ? 'a' : 'b') === me ? 'You found the most pairs! 🎉' : `${esc(ctx.name(a > b ? 'a' : 'b'))} wins! 🏆`;
    } else if (s.miss) status = s.turn === me ? 'Not a match… 🙈' : `Not a match for ${esc(ctx.name(s.turn))}`;
    else status = s.turn === me ? 'Your turn — flip two cards ✨' : `${esc(ctx.name(s.turn))} is flipping…`;

    el.innerHTML = `
      ${scoreline(ctx, s.score)}
      <p class="game-sub">Games won: ${esc(ctx.emoji('a'))} ${s.wins?.a || 0} · ${esc(ctx.emoji('b'))} ${s.wins?.b || 0}</p>
      <p class="game-status" aria-live="polite">${status}</p>
      <div class="mem">
        ${s.cards
          .map((face, i) => {
            const up = s.open.includes(i) || s.matched[i];
            return `<button type="button" data-i="${i}" class="${up ? 'up' : ''} ${s.matched[i] ? 'done' : ''}"
              aria-label="${up ? face : 'Hidden card'}" ${!canPlay || up ? 'disabled' : ''}>${up ? face : '?'}</button>`;
          })
          .join('')}
      </div>
      <button class="btn btn--block ${done ? 'btn--primary' : ''}" type="button" id="again">${done ? 'Play again' : s.matched.some(Boolean) ? 'Give up game' : 'New game'}</button>`;

    el.querySelector('.mem').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b || b.disabled || !canPlay) return;
      const i = +b.dataset.i;
      const open = [...s.open, i];
      ctx.sound('flip');
      if (open.length < 2) return ctx.set({ ...s, open });

      const [x, y] = open;
      if (s.cards[x] === s.cards[y]) {
        const matched = [...s.matched];
        matched[x] = matched[y] = me;
        const score = { ...s.score, [me]: (s.score[me] || 0) + 1 };
        const wins = { ...(s.wins || { a: 0, b: 0 }) };
        if (matched.every(Boolean) && score.a !== score.b) {
          const w = score.a > score.b ? 'a' : 'b';
          wins[w] = (wins[w] || 0) + 1;
        }
        setTimeout(() => ctx.sound('right'), 120);
        return ctx.set({ ...s, matched, score, wins, open: [] }); // a match: go again
      }
      // Not a match: show both cards for a moment, then pass the turn.
      const shown = { ...s, open, miss: true };
      ctx.set(shown);
      clearTimeout(hideTimer);
      const stamp = ctx.get().ts;
      hideTimer = setTimeout(() => {
        if (ctx.get()?.ts === stamp) ctx.set({ ...shown, open: [], miss: false, turn: them }, { card: true });
      }, PEEK_MS);
    });

    el.querySelector('#again').addEventListener('click', () => {
      const next = fresh(s.starter === 'a' ? 'b' : 'a', { a: 0, b: 0 }, s.wins || { a: 0, b: 0 });
      if (!done && s.matched.some(Boolean)) return ctx.giveUp(next); // costs points
      ctx.set(next);
    });
  },
};
