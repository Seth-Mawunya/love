import { WOULD_YOU_RATHER } from './decks.js';
import { deal } from './shared.js';

// n counts the questions, so both phones know which one is newer.
const fresh = (last = {}) => ({
  ...deal(WOULD_YOU_RATHER, last.seen || (last.i !== undefined ? [last.i] : [])),
  n: (last.n || 0) + 1, picks: { a: null, b: null }, matches: last.matches || 0, rounds: last.rounds || 0,
});
const settled = (s) => s?.picks?.a != null && s?.picks?.b != null;

export default {
  id: 'wyr',
  title: 'Would You Rather',
  emoji: '🤔',
  blurb: 'Pick, then see if you match',
  stage: true, // your pick waits until you tap Send
  sound: 'select',
  settled,
  // You can both pick at the same moment: keep both picks.
  merge(local, remote) {
    const ln = local.n || 0;
    const rn = remote.n || 0;
    if (ln !== rn) return ln > rn ? local : remote;
    if (local.i !== remote.i) return (local.ts || 0) > (remote.ts || 0) ? local : remote;
    const picks = { a: local.picks?.a ?? remote.picks?.a ?? null, b: local.picks?.b ?? remote.picks?.b ?? null };
    const out = {
      ...remote, picks, ts: Math.max(local.ts || 0, remote.ts || 0),
      matches: Math.max(local.matches || 0, remote.matches || 0), rounds: Math.max(local.rounds || 0, remote.rounds || 0),
    };
    if (settled(out) && !settled(local) && !settled(remote)) {
      out.rounds++;
      if (picks.a === picks.b) out.matches++;
    }
    return out;
  },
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
    const prev = ctx.prev();
    const options = WOULD_YOU_RATHER[s.i] || WOULD_YOU_RATHER[0];
    const mine = s.picks[me];
    const theirs = s.picks[them];
    const both = mine !== null && theirs !== null && !ctx.drafting(); // not sent yet: their pick stays secret
    const match = both && mine === theirs;
    const revealed = both && prev?.picks && (ctx.prevDraft() || !settled(prev));
    if (revealed && match) ctx.celebrate('💞');

    let status;
    if (both) status = match ? 'You match! 💞' : 'Opposites attract 😄';
    else if (mine !== null) status = `Waiting for ${esc(ctx.name(them))}…`;
    else status = theirs !== null ? `${esc(ctx.name(them))} has picked. Your turn!` : 'Would you rather…';

    const option = (o) => {
      const who = both ? ['a', 'b'].filter((x) => s.picks[x] === o) : mine === o ? [me] : [];
      return `<button class="choice duo__card ${both && !who.length ? 'duo__card--out' : ''} ${match && who.length ? 'duo__card--match' : ''}" type="button" data-o="${o}" aria-pressed="${mine === o}" ${mine !== null ? 'disabled' : ''}>
          <span>${esc(options[o])}</span>
          <span class="duo__who ${revealed ? 'duo__who--new' : ''}">${who.map((x) => `<b title="${esc(ctx.name(x))}">${ctx.face(x)}</b>`).join('')}</span>
        </button>`;
    };

    el.innerHTML = `
      <p class="game-sub">${s.rounds && !ctx.drafting() ? `You’ve matched ${s.matches || 0} of ${s.rounds}` : 'Pick in secret, then see if you match'}</p>
      <p class="game-status" aria-live="polite">${status}</p>
      <div class="duo ${prev && prev.i !== s.i ? 'deal' : ''}">${option(0)}<span class="duo__or" aria-hidden="true">or</span>${option(1)}</div>
      <div class="game-foot">
        ${both ? '<button class="btn btn--primary btn--block" type="button" id="next">Next question</button>' : '<button class="game-quit" type="button" id="next">Skip this one</button>'}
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
      ctx.set(fresh(s));
    });
  },
};
