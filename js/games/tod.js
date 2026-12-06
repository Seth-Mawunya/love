import { TRUTHS, DARES } from './decks.js';
import { pick } from './shared.js';

export default {
  id: 'tod',
  title: 'Truth or Dare',
  emoji: '🎯',
  blurb: 'Sweet truths and cheeky dares',
  render(el, ctx) {
    const s = ctx.get() || { turn: 'a', kind: null, i: null };
    const me = ctx.me();
    const esc = ctx.esc;
    const mine = s.turn === me;
    const who = mine ? 'You' : esc(ctx.name(s.turn));
    const deck = s.kind === 'truth' ? TRUTHS : DARES;

    let body;
    if (!s.kind) {
      body = mine
        ? `<p class="prompt-card">Your turn! Truth or dare?</p>
           <div class="choice-row">
             <button class="choice" type="button" data-k="truth">🫣 Truth</button>
             <button class="choice" type="button" data-k="dare">🔥 Dare</button>
           </div>`
        : `<p class="prompt-card">${esc(ctx.emoji(s.turn))} ${who} is choosing truth or dare…</p>`;
    } else {
      body = `
        <p class="game-status">${who} picked ${s.kind === 'truth' ? '🫣 Truth' : '🔥 Dare'}</p>
        <p class="prompt-card">${esc(deck[s.i] || deck[0])}</p>
        <div class="btn-row">
          ${mine ? '<button class="btn" type="button" id="swap">🙈 Another one</button>' : ''}
          <button class="btn btn--primary" type="button" id="done">Done — next turn</button>
        </div>`;
    }
    el.innerHTML = body;

    el.querySelectorAll('[data-k]').forEach((b) =>
      b.addEventListener('click', () => {
        const kind = b.dataset.k;
        ctx.set({ ...s, kind, i: pick(kind === 'truth' ? TRUTHS : DARES) });
      })
    );
    el.querySelector('#swap')?.addEventListener('click', () => ctx.set({ ...s, i: pick(deck, s.i) }));
    el.querySelector('#done')?.addEventListener('click', () =>
      ctx.set({ turn: s.turn === 'a' ? 'b' : 'a', kind: null, i: null })
    );
  },
};
