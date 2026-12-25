// Who's More Likely? Five cards, both point at one of you in secret, then see if you agree.
import { MORE_LIKELY } from './decks.js';
import { fives } from './shared.js';
import { recapFive, dotsFive } from './brain.js';

const NEED = 4; // times you must agree for you both to score
const game = fives({ deck: MORE_LIKELY, same: (x, y) => x === y, need: NEED });
let mine = { key: '', list: [] }; // your picks so far this round

export default {
  id: 'likely',
  title: 'Who’s More Likely?',
  short: 'More Likely?',
  emoji: '👉',
  blurb: 'Point at each other',
  isNew: true,
  rounds: 'team',
  settled: game.settled,
  merge: game.merge,
  status: game.status,
  render(el, ctx) {
    const s = ctx.get() || game.fresh();
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const themName = esc(ctx.name(them));
    const cards = game.cards(s.n);
    const show = (r) => esc(ctx.name(r));

    if (game.settled(s)) {
      const hit = game.matches(s.ans);
      const n = hit.filter(Boolean).length;
      el.innerHTML = `
        <p class="game-status">${n === 5 ? 'You agree on everything! 💞' : n >= NEED ? 'You know each other well 💞' : `You agree on ${n} of 5. Discuss! 😂`}</p>
        ${recapFive(ctx, cards.map((c) => `More likely to ${c.slice(1)}`), s, hit, show)}
        <div class="game-foot"><button class="btn btn--primary btn--block" type="button" id="next">Next five</button></div>`;
      el.querySelector('#next').addEventListener('click', () => ctx.set(game.fresh(s)));
      return;
    }

    const last = s.last?.ans?.a && s.last?.ans?.b
      ? `<details class="more game-rules"><summary>Last round</summary>${recapFive(ctx, game.cards(s.last.n).map((c) => `More likely to ${c.slice(1)}`), s.last, game.matches(s.last.ans), show)}</details>` : '';
    if (s.ans[me]) {
      el.innerHTML = `
        <p class="game-status">Waiting for ${themName}…</p>
        <ul class="fives fives--mine">${cards.map((q, k) => `<li><small>More likely to ${esc(q.slice(1))}</small><span><b>${show(s.ans[me][k])}</b></span></li>`).join('')}</ul>${last}`;
      return;
    }

    const key = me + s.n;
    const dealt = mine.key === key && mine.fresh;
    if (mine.key !== key) mine = { key, list: [] };
    mine.fresh = false;
    el.innerHTML = `
      ${dotsFive(mine.list.length)}
      <div class="prompt-card fives-card ${dealt ? 'deal' : ''}"><p><small>Who’s more likely to</small>${esc(cards[mine.list.length])}</p></div>
      <div class="point">${['a', 'b'].map((r) => `<button type="button" class="point--${r}" data-who="${r}"><b aria-hidden="true">${ctx.face(r)}</b>${r === me ? 'Me' : esc(ctx.name(r))}</button>`).join('')}</div>
      <p class="game-sub">${s.ans[them] ? `${themName} is done and waiting 👀` : `Pick in secret. Agree on ${NEED} and you both score.`}</p>${last}`;
    el.querySelectorAll('[data-who]').forEach((b) => b.addEventListener('click', () => {
      if (mine.list.length >= 5) return;
      mine.list.push(b.dataset.who);
      if (mine.list.length === 5) return ctx.set(game.answer(ctx.get() || s, me, mine.list), { card: true });
      mine.fresh = true;
      ctx.sound('select');
      ctx.repaint();
    }));
  },
};
