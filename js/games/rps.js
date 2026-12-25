import { scoreline } from './shared.js';

const HANDS = { rock: '✊', paper: '✋', scissors: '✌️' };
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
const REVEAL_MS = 1150; // "rock, paper, scissors…" then the hands show

const fresh = (score = { a: 0, b: 0 }, round = 1) => ({ picks: { a: null, b: null }, score, round });
const winnerOf = (p) => (!p?.a || !p?.b || p.a === p.b ? null : BEATS[p.a] === p.b ? 'a' : 'b');
const settled = (s) => !!(s?.picks?.a && s?.picks?.b);

export default {
  id: 'rps',
  title: 'Rock Paper Scissors',
  emoji: '✊',
  blurb: 'Pick in secret, then reveal',
  stage: true, // your hand waits until you tap Send
  sound: 'whoosh',
  revealMs: REVEAL_MS,
  settled,
  // You can both pick at the same moment: keep both hands, and score the round if that completes it.
  merge(local, remote) {
    const lr = local.round || 1;
    const rr = remote.round || 1;
    if (lr !== rr) return lr > rr ? local : remote;
    const picks = {};
    const score = {};
    for (const r of ['a', 'b']) {
      picks[r] = local.picks?.[r] || remote.picks?.[r] || null;
      score[r] = Math.max(local.score?.[r] || 0, remote.score?.[r] || 0);
    }
    const out = { ...remote, picks, score, ts: Math.max(local.ts || 0, remote.ts || 0) };
    const w = winnerOf(picks);
    if (w && !settled(local) && !settled(remote)) score[w]++;
    return out;
  },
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
    const prev = ctx.prev();
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const themName = esc(ctx.name(them));
    const mine = s.picks[me];
    const theirs = s.picks[them];
    const drafting = ctx.drafting(); // not sent yet: their hand stays secret
    const both = mine && theirs && !drafting;
    const reveal = both && prev?.picks && (ctx.prevDraft() || !settled(prev) || prev.round !== s.round);
    const result = !both ? null : mine === theirs ? 'draw' : BEATS[mine] === theirs ? 'me' : 'them';

    const verdict = result === 'draw' ? 'Same hand: it’s a draw 🤝' : result === 'me' ? 'You win this round! 🎉' : `${themName} wins this round 😅`;
    const status = both ? (reveal ? 'Rock, paper, scissors…' : verdict)
      : mine ? `Waiting for ${themName}… 🤫`
      : theirs ? `${themName} has picked. Your turn!` : `Round ${s.round}: pick your hand`;

    const hand = (k, side) => `<span class="hand hand--${side} ${reveal ? 'hand--reveal' : ''} ${both && result === (side === 'me' ? 'me' : 'them') ? 'hand--won' : ''}">
        ${reveal ? '<b class="hand__fist" aria-hidden="true">✊</b>' : ''}<b class="hand__show">${k}</b></span>`;
    const themShows = both ? HANDS[theirs] : theirs ? '🤫' : '💭';
    // While the hands shake, the score still shows how it was.
    const w = winnerOf(s.picks);
    const before = reveal && w ? { ...s.score, [w]: s.score[w] - 1 } : drafting && w && theirs ? { ...s.score, [w]: s.score[w] - 1 } : s.score;

    el.innerHTML = `
      ${scoreline(ctx, before)}
      <p class="game-status" aria-live="polite">${status}</p>
      <div class="arena">
        <div class="arena__side">${hand(mine ? HANDS[mine] : '❔', 'me')}<small>You</small></div>
        <span class="arena__vs" aria-hidden="true">vs</span>
        <div class="arena__side">${hand(themShows, 'them')}<small>${both ? themName : theirs ? `${themName} is ready` : themName}</small></div>
      </div>
      ${both
        ? '<div class="game-foot"><button class="btn btn--primary btn--block" type="button" id="next">Next round</button></div>'
        : mine && !drafting ? ''
        : `<div class="rps">
            ${Object.entries(HANDS).map(([k, e]) => `<button type="button" data-h="${k}" aria-pressed="${mine === k}" ${mine ? 'disabled' : ''}><b>${e}</b><small>${k}</small></button>`).join('')}
          </div>`}`;

    el.querySelectorAll('[data-h]').forEach((b) =>
      b.addEventListener('click', () => {
        if (s.picks[me]) return;
        const picks = { ...s.picks, [me]: b.dataset.h };
        const score = { ...s.score };
        const winner = winnerOf(picks);
        if (winner) score[winner] = (score[winner] || 0) + 1;
        ctx.play({ ...s, picks, score });
      })
    );
    el.querySelector('#next')?.addEventListener('click', () => ctx.set(fresh(s.score, (s.round || 1) + 1)));

    if (!reveal) return;
    const t = setTimeout(() => {
      el.querySelector('.game-status').textContent = verdict;
      el.querySelectorAll('.hand__fist').forEach((x) => x.remove());
      el.querySelectorAll('.hand--reveal').forEach((x) => x.classList.replace('hand--reveal', 'hand--open'));
      if (!w) return;
      const num = el.querySelector(`.vs__side--${w} .vs__num`);
      num.textContent = s.score[w];
      num.classList.add('vs__num--up');
    }, REVEAL_MS);
    return () => clearTimeout(t);
  },
};
