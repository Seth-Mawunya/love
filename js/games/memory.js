import { scoreline, foot } from './shared.js';

const FACES = ['💖', '🌹', '🍓', '🧸', '🌙', '🍫', '🦋', '💍'];
const PEEK_MS = 1400;
const STUCK_MS = 4000; // the phone that flipped them was closed before it could turn the cards back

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
let first = null; // the shuffled cards before anyone has moved: the same ones until the game starts

export default {
  id: 'memory',
  title: 'Memory Match',
  emoji: '🃏',
  blurb: 'Find the pairs, take turns',
  scoreKey: 'wins', // score counts pairs; round wins are in wins
  status(s, me, them) {
    if (!s) return 'Tap to play';
    const a = s.score?.a || 0;
    const b = s.score?.b || 0;
    if (s.matched.every(Boolean)) return a === b ? 'It’s a tie 🤝' : (a > b ? 'a' : 'b') === me ? 'You found the most pairs 🎉' : `${them} won 🏆`;
    return (s.turn === me) !== !!s.miss ? 'Your move: flip two cards ✨' : `Waiting for ${them}…`;
  },
  render(el, ctx) {
    const s = ctx.get() || (first ||= fresh());
    if (ctx.get()) first = null;
    const prev = ctx.prev();
    const me = ctx.me();
    const esc = ctx.esc;
    const done = s.matched.every(Boolean);
    const canPlay = !done && !s.miss && s.turn === me && s.open.length < 2;

    let status;
    if (done) {
      const a = s.score.a || 0;
      const b = s.score.b || 0;
      status = a === b ? 'It’s a tie! 🤝' : (a > b ? 'a' : 'b') === me ? 'You found the most pairs! 🎉' : `${esc(ctx.name(a > b ? 'a' : 'b'))} wins! 🏆`;
    } else if (s.miss) status = s.turn === me ? 'Not a match… 🙈' : `Not a match for ${esc(ctx.name(s.turn))} 🙈`;
    else if (s.turn !== me) status = `${esc(ctx.name(s.turn))} is flipping…`;
    else status = s.open.length ? 'Now find its twin 👀' : 'Your turn: flip two cards ✨';

    const same = prev?.cards && prev.cards.join() === s.cards.join();
    const wasUp = (i) => same && (prev.open.includes(i) || !!prev.matched[i]);
    el.innerHTML = `
      ${scoreline(ctx, s.score, { turn: done ? null : s.turn })}
      <p class="game-status" aria-live="polite">${status}</p>
      <div class="mem ${canPlay ? 'mem--mine' : ''}">
        ${s.cards
          .map((face, i) => {
            const up = s.open.includes(i) || !!s.matched[i];
            const move = !same || up === wasUp(i) ? '' : up ? 'turn-up' : 'turn-down';
            const won = s.matched[i] ? `done done--${s.matched[i]} ${same && !prev.matched[i] ? 'pop' : ''}` : '';
            return `<button type="button" data-i="${i}" class="${up ? 'up' : ''} ${move} ${won} ${s.miss && s.open.includes(i) ? 'miss' : ''}"
              aria-label="${up ? face : `Card ${i + 1}, hidden`}" ${!canPlay || up ? 'disabled' : ''}><span class="mem__card"><span class="mem__back" aria-hidden="true">💗</span><span class="mem__face" aria-hidden="true">${up || move ? face : ''}</span></span></button>`;
          })
          .join('')}
      </div>
      ${s.wins?.a || s.wins?.b ? `<p class="game-sub">Games won: ${esc(ctx.name('a'))} ${s.wins.a || 0}, ${esc(ctx.name('b'))} ${s.wins.b || 0}</p>` : ''}
      ${foot({ over: done, started: s.matched.some(Boolean), quit: 'Give up game' })}`;

    // Turn the two cards back and pass the turn.
    const hide = (stamp, wait) => {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        const now = ctx.get();
        if (now?.miss && now.ts === stamp) ctx.set({ ...now, open: [], miss: false, turn: now.turn === 'a' ? 'b' : 'a' }, { card: now.turn === me });
      }, wait);
    };
    if (s.miss && s.ts && s.turn !== me) hide(s.ts, Math.max(0, STUCK_MS - (Date.now() - s.ts)));
    else if (s.miss && s.ts) hide(s.ts, Math.max(0, PEEK_MS - (Date.now() - s.ts)));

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
        const over = matched.every(Boolean);
        if (over && score.a !== score.b) {
          const w = score.a > score.b ? 'a' : 'b';
          wins[w] = (wins[w] || 0) + 1;
        }
        setTimeout(() => ctx.sound('right'), 250);
        return ctx.set({ ...s, matched, score, wins, open: [], ...(over && score.a === score.b ? { winner: 'draw' } : {}) }, { card: over }); // a match: go again
      }
      ctx.set({ ...s, open, miss: true }); // not a match: both cards stay up for a moment (see hide above)
    });

    el.querySelector('#again')?.addEventListener('click', () => {
      const next = fresh(s.starter === 'a' ? 'b' : 'a', { a: 0, b: 0 }, s.wins || { a: 0, b: 0 });
      if (!done) return ctx.giveUp(next); // costs points
      ctx.set(next);
    });
  },
};
