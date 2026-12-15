import { WOULD_YOU_RATHER } from './decks.js';
import { pick } from './shared.js';

const fresh = (avoid) => ({ i: pick(WOULD_YOU_RATHER, avoid), picks: { a: null, b: null }, matches: 0, rounds: 0 });

export default {
  id: 'wyr',
  title: 'Would You Rather',
  emoji: '🤔',
  blurb: 'Pick, then see if you match',
  stage: true, // your pick waits until you tap Send
  sound: 'select',
  status(s, me, them) {
    if (!s) return 'Tap to play';
    const other = me === 'a' ? 'b' : 'a';
    const mine = s.picks?.[me];
    const theirs = s.picks?.[other];
    if (mine != null && theirs != null) return mine === theirs ? 'You matched! 💞' : 'Opposites attract 😄';
    if (mine != null) return `Waiting for ${them}…`;
    return theirs != null ? `${them} picked: your move ✨` : 'Your move ✨';
  },
  preview(s) {
    const q = WOULD_YOU_RATHER[s.i] || WOULD_YOU_RATHER[0];
    const e = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return `<span class="mini mini--text"><small>Would you rather…</small>${e(q[0])}<small>or</small>${e(q[1])}</span>`;
  },
  render(el, ctx) {
    let s = ctx.get();
    if (!s) {
      s = fresh();
      ctx.set(s);
      return;
    }
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const [optA, optB] = WOULD_YOU_RATHER[s.i] || WOULD_YOU_RATHER[0];
    const mine = s.picks[me];
    const theirs = s.picks[them];
    const both = mine !== null && theirs !== null;

    let status;
    if (both) status = mine === theirs ? 'You match! 💞' : 'Opposites attract 😄';
    else if (mine !== null) status = `Waiting for ${esc(ctx.name(them))}…`;
    else status = theirs !== null ? `${esc(ctx.name(them))} picked — your turn!` : 'Make your pick';

    const who = (opt) =>
      both
        ? ['a', 'b'].filter((r) => s.picks[r] === opt).map((r) => esc(ctx.emoji(r))).join(' ')
        : mine === opt ? esc(ctx.emoji(me)) : '';

    el.innerHTML = `
      <p class="game-sub">Matches: ${s.matches || 0} of ${s.rounds || 0}</p>
      <p class="prompt-card">Would you rather…</p>
      <div class="choice-row">
        <button class="choice" type="button" data-o="0" aria-pressed="${mine === 0}" ${mine !== null ? 'disabled' : ''}>
          ${esc(optA)}<span class="choice__who">${who(0)}</span>
        </button>
        <button class="choice" type="button" data-o="1" aria-pressed="${mine === 1}" ${mine !== null ? 'disabled' : ''}>
          ${esc(optB)}<span class="choice__who">${who(1)}</span>
        </button>
      </div>
      <p class="game-status" aria-live="polite">${status}</p>
      <div class="btn-row">
        <button class="btn ${both ? 'btn--primary' : ''}" type="button" id="next">${both ? 'Next question' : 'Skip question'}</button>
      </div>`;

    el.querySelectorAll('.choice').forEach((b) =>
      b.addEventListener('click', () => {
        if (s.picks[me] !== null) return;
        const picks = { ...s.picks, [me]: +b.dataset.o };
        const done = picks.a !== null && picks.b !== null;
        ctx.play({
          ...s,
          picks,
          rounds: (s.rounds || 0) + (done ? 1 : 0),
          matches: (s.matches || 0) + (done && picks.a === picks.b ? 1 : 0),
        });
      })
    );
    el.querySelector('#next').addEventListener('click', () => {
      ctx.set({ ...fresh(s.i), matches: s.matches || 0, rounds: s.rounds || 0 });
    });
  },
};
