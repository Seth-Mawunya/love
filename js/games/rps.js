import { scoreline } from './shared.js';

const HANDS = { rock: '✊', paper: '✋', scissors: '✌️' };
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };

const fresh = (score = { a: 0, b: 0 }, round = 1) => ({ picks: { a: null, b: null }, score, round });

export default {
  id: 'rps',
  title: 'Rock Paper Scissors',
  emoji: '✊',
  blurb: 'Pick at the same time, then reveal',
  stage: true, // your hand waits until you tap Send
  sound: 'whoosh',
  status(s, me, them) {
    const other = me === 'a' ? 'b' : 'a';
    const mine = s?.picks?.[me];
    const theirs = s?.picks?.[other];
    if (mine && theirs) {
      if (mine === theirs) return 'Same hand: a draw 🤝';
      return BEATS[mine] === theirs ? 'You won the round! 🎉' : `${them} won the round 😅`;
    }
    if (mine) return `Waiting for ${them}… 🤫`;
    return theirs ? `${them} picked: your move ✨` : 'Your move ✨';
  },
  preview(s, me) {
    const other = me === 'a' ? 'b' : 'a';
    const both = s.picks?.[me] && s.picks?.[other];
    return `<span class="mini mini--rps"><b>${s.picks?.[me] ? HANDS[s.picks[me]] : '❔'}</b><small>vs</small><b>${both ? HANDS[s.picks[other]] : s.picks?.[other] ? '🤫' : '❔'}</b></span>`;
  },
  render(el, ctx) {
    const s = ctx.get() || fresh();
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const mine = s.picks[me];
    const theirs = s.picks[them];
    const both = mine && theirs;

    let middle;
    if (both) {
      const result = mine === theirs ? 'draw' : BEATS[mine] === theirs ? 'me' : 'them';
      middle = `
        <div class="rps-face">
          <div>${HANDS[mine]}<small>You</small></div>
          <div>${HANDS[theirs]}<small>${esc(ctx.name(them))}</small></div>
        </div>
        <p class="game-status">${result === 'draw' ? 'Same hand — it’s a draw 🤝' : result === 'me' ? 'You win this round! 🎉' : `${esc(ctx.name(them))} wins this round 😅`}</p>
        <button class="btn btn--primary btn--block" type="button" id="next">Next round</button>`;
    } else {
      middle = `
        <p class="game-status">${mine ? `Waiting for ${esc(ctx.name(them))}… 🤫` : theirs ? `${esc(ctx.name(them))} has picked — your turn!` : `Round ${s.round}: pick your hand`}</p>
        <div class="rps">
          ${Object.entries(HANDS)
            .map(([k, e]) => `<button type="button" data-h="${k}" aria-label="${k}" aria-pressed="${mine === k}" ${mine ? 'disabled' : ''}>${e}</button>`)
            .join('')}
        </div>`;
    }

    el.innerHTML = `${scoreline(ctx, s.score)}${middle}`;

    el.querySelectorAll('[data-h]').forEach((b) =>
      b.addEventListener('click', () => {
        if (s.picks[me]) return;
        const picks = { ...s.picks, [me]: b.dataset.h };
        const score = { ...s.score };
        if (picks.a && picks.b && picks.a !== picks.b) {
          const winner = BEATS[picks.a] === picks.b ? 'a' : 'b';
          score[winner] = (score[winner] || 0) + 1;
        }
        ctx.play({ ...s, picks, score });
      })
    );
    el.querySelector('#next')?.addEventListener('click', () => ctx.set(fresh(s.score, s.round + 1)));
  },
};
