import {
  TRUTHS, DARES, FLIRTY_TRUTHS, FLIRTY_DARES, DEEP_TRUTHS, DEEP_DARES, NAUGHTY_TRUTHS, NAUGHTY_DARES,
} from './decks.js';
import { deal } from './shared.js';

// Four levels. Naughty is for two adults: it only unlocks once you've BOTH switched it on, and either of you
// can switch it off again at any time (which drops the game back to Flirty).
const LEVELS = [
  { id: 'sweet', label: '💗 Sweet', truths: TRUTHS, dares: DARES },
  { id: 'flirty', label: '😏 Flirty', truths: FLIRTY_TRUTHS, dares: FLIRTY_DARES },
  { id: 'deep', label: '🌙 Deep', truths: DEEP_TRUTHS, dares: DEEP_DARES },
  { id: 'naughty', label: '🔥 Naughty', truths: NAUGHTY_TRUTHS, dares: NAUGHTY_DARES },
];
const levelOf = (id) => LEVELS.find((l) => l.id === id) || LEVELS[0];
const off = () => ({ on: false, ts: 0 });
const unlocked = (s) => !!(s.unlock?.a?.on && s.unlock?.b?.on);

export default {
  id: 'tod',
  title: 'Truth or Dare',
  emoji: '🎯',
  blurb: 'Sweet, flirty, deep… or naughty',
  status(s, me, them) {
    if (!s) return 'Tap to play';
    if (s.turn !== me) return s.kind ? `${them} is doing a ${s.kind}…` : `${them} is choosing…`;
    return s.kind ? `Your ${s.kind} is waiting ✨` : 'Your move: truth or dare? ✨';
  },
  merge(local, remote) {
    const base = (local.ts || 0) > (remote.ts || 0) ? local : remote;
    const unlock = {};
    for (const r of ['a', 'b']) {
      const L = local.unlock?.[r] || off();
      const R = remote.unlock?.[r] || off();
      unlock[r] = (L.ts || 0) > (R.ts || 0) ? L : R;
    }
    const out = { ...base, unlock };
    if (out.level === 'naughty' && !unlocked(out)) Object.assign(out, { level: 'flirty', kind: null, i: null });
    return out;
  },
  render(el, ctx) {
    const s = { turn: 'a', kind: null, i: null, level: 'sweet', unlock: { a: off(), b: off() }, ...(ctx.get() || {}) };
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const mine = s.turn === me;
    const who = mine ? 'You' : esc(ctx.name(s.turn));
    const naughtyOk = unlocked(s);
    const level = levelOf(s.level === 'naughty' && !naughtyOk ? 'flirty' : s.level);
    const deck = s.kind === 'truth' ? level.truths : level.dares;
    const myOn = !!s.unlock?.[me]?.on;
    const theirOn = !!s.unlock?.[them]?.on;

    const draw = (kind, avoid) => {
      const key = level.id + kind[0];
      const d = deal(kind === 'truth' ? level.truths : level.dares, [...(s.seen?.[key] || []), ...(avoid ?? [])]);
      return { kind, i: d.i, seen: { ...s.seen, [key]: d.seen } };
    };
    const fresh = s.kind && ctx.prev() && (ctx.prev().i !== s.i || ctx.prev().kind !== s.kind);

    const levels = `
      <div class="level-row" role="group" aria-label="Level">
        ${LEVELS.map((l) => {
          const locked = l.id === 'naughty' && !naughtyOk;
          return `<button type="button" class="level" data-level="${l.id}" aria-pressed="${l.id === level.id}" ${locked || s.kind ? 'disabled' : ''}><b aria-hidden="true">${locked ? '🔒' : l.label.split(' ')[0]}</b>${l.label.split(' ')[1]}</button>`;
        }).join('')}
      </div>`;

    let body;
    if (!s.kind) {
      body = mine
        ? `<p class="game-status">Your turn, ${esc(ctx.name(me))}!</p>
           <div class="tod-pick">
             <button class="tod-card tod-card--truth" type="button" data-k="truth"><b aria-hidden="true">🫣</b>Truth</button>
             <button class="tod-card tod-card--dare" type="button" data-k="dare"><b aria-hidden="true">🔥</b>Dare</button>
           </div>`
        : `<p class="prompt-card">${esc(ctx.emoji(s.turn))} ${who} is choosing truth or dare…</p>`;
    } else {
      body = `
        <p class="game-status">${mine ? 'You picked' : `${who} picked`} ${s.kind === 'truth' ? '🫣 Truth' : '🔥 Dare'} · ${level.label}</p>
        <p class="prompt-card tod-show ${fresh ? 'deal' : ''} ${level.id === 'naughty' ? 'prompt-card--hot' : ''}">${esc(deck[s.i] || deck[0])}</p>
        <div class="btn-row">
          ${mine ? '<button class="btn" type="button" id="swap">🙈 Another one</button>' : ''}
          <button class="btn btn--primary" type="button" id="done">${mine ? 'Done ✓' : `${who} did it ✓`}</button>
        </div>`;
    }

    const naughty = `
      <details class="more tod-18" ${myOn || theirOn ? 'open' : ''}>
        <summary>🔞 Naughty level</summary>
        <p class="card__hint">Spicy cards for two adults. It unlocks only when you both switch it on, and either of you can switch it off anytime. Skip any card you don’t like, no questions asked.</p>
        <p class="card__hint"><strong>You: ${myOn ? 'on ✅' : 'off'} · ${esc(ctx.name(them))}: ${theirOn ? 'on ✅' : 'off'}</strong></p>
        <button class="btn ${myOn ? '' : 'btn--primary'} btn--block" type="button" id="naughty">${myOn ? 'Switch it off for me' : 'Switch it on for me'}</button>
      </details>`;

    el.innerHTML = `${levels}${body}${naughty}`;

    el.querySelectorAll('[data-level]').forEach((b) =>
      b.addEventListener('click', () => ctx.set({ ...s, level: b.dataset.level }))
    );
    el.querySelectorAll('[data-k]').forEach((b) =>
      b.addEventListener('click', () => {
        const kind = b.dataset.k;
        ctx.sound('select');
        ctx.set({ ...s, level: level.id, ...draw(kind) }, { card: true });
      })
    );
    el.querySelector('#swap')?.addEventListener('click', () => ctx.set({ ...s, ...draw(s.kind, [s.i]) }));
    el.querySelector('#done')?.addEventListener('click', () =>
      ctx.set({ ...s, turn: s.turn === 'a' ? 'b' : 'a', kind: null, i: null }, { card: true })
    );
    el.querySelector('#naughty').addEventListener('click', () => {
      const unlock = { ...s.unlock, [me]: { on: !myOn, ts: Date.now() } };
      const next = { ...s, unlock };
      if (myOn && s.level === 'naughty') Object.assign(next, { level: 'flirty', kind: null, i: null });
      ctx.set(next);
      if (!myOn) ctx.toast(theirOn ? '🔥 Naughty level unlocked!' : `Switched on for you. It unlocks when ${ctx.name(them)} switches it on too.`, { ms: 5000 });
    });
  },
};
