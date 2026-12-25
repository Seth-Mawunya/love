// Same Brain: five quick prompts, both write the first thing that comes to mind, then see where you matched.
import { SAME_BRAIN } from './decks.js';
import { apart, fives } from './shared.js';

const NEED = 2; // matches for you both to score
const squash = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\b(a|an|the|my|our|your|some)\b/g, ' ').trim().replace(/\s+/g, ' ');
const root = (w) => w.replace(/^(.{3,}?)[seiy]+$/, '$1'); // berry, berries → berr

// "Mango", "mangoes" and "a ripe mango" are the same thing.
export function same(x, y) {
  const a = squash(x).split(' ').map(root);
  const b = squash(y).split(' ').map(root);
  if (!a[0] || !b[0]) return false;
  const [A, B] = [a.join(''), b.join('')];
  if (A === B || (Math.min(A.length, B.length) >= 5 && apart(A, B) <= 1)) return true;
  const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  return few.every((w) => many.includes(w));
}

const game = fives({ deck: SAME_BRAIN, same, need: NEED });
let mine = { key: '', list: [] }; // what you've written so far this round

export const recapFive = (ctx, cards, last, same5, show) => `
  <ul class="fives">${cards.map((q, k) => `<li class="${same5[k] ? 'fives--yes' : ''}" style="--i:${k}">
    <small>${ctx.esc(q)}</small>
    <span>${['a', 'b'].map((r) => `<b><i aria-hidden="true">${ctx.face(r)}</i>${show(last.ans[r][k])}</b>`).join('')}</span></li>`).join('')}</ul>`;
export const dotsFive = (at) => `<p class="fives-dots" aria-label="Card ${at + 1} of 5">${[0, 1, 2, 3, 4].map((k) => `<i class="${k < at ? 'done' : k === at ? 'now' : ''}"></i>`).join('')}</p>`;

export default {
  id: 'brain',
  title: 'Same Brain',
  emoji: '🧠',
  blurb: 'Think of the same thing',
  isNew: true,
  rounds: 'team',
  settled: game.settled,
  merge: game.merge,
  status: game.status,
  // Their answers landing while you type must not touch your keyboard.
  patch(el, ctx, prev) {
    const s = ctx.get();
    const f = el.querySelector('#brain-form');
    if (!f || !s || (prev?.n || 1) !== s.n || game.settled(s) || s.ans[ctx.me()]) return false;
    el.querySelector('.game-sub').textContent = s.ans[ctx.them()] ? `${ctx.name(ctx.them())} is done and waiting 👀` : '';
    return true;
  },
  render(el, ctx) {
    const s = ctx.get() || game.fresh();
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const themName = esc(ctx.name(them));
    const cards = game.cards(s.n);
    const show = (t) => esc(t);

    if (game.settled(s)) {
      const hit = game.matches(s.ans);
      const n = hit.filter(Boolean).length;
      el.innerHTML = `
        <p class="game-status">${n >= 4 ? 'One brain! 🧠💞' : n >= NEED ? `${n} of 5 the same! 💞` : n ? 'Just one this time 😄' : 'Two very different brains 😂'}</p>
        ${recapFive(ctx, cards, s, hit, show)}
        <div class="game-foot"><button class="btn btn--primary btn--block" type="button" id="next">Next five</button></div>`;
      el.querySelector('#next').addEventListener('click', () => ctx.set(game.fresh(s)));
      return;
    }

    const last = s.last?.ans?.a && s.last?.ans?.b
      ? `<details class="more game-rules"><summary>Last round</summary>${recapFive(ctx, game.cards(s.last.n), s.last, game.matches(s.last.ans), show)}</details>` : '';
    if (s.ans[me]) {
      el.innerHTML = `
        <p class="game-status">Waiting for ${themName}…</p>
        <ul class="fives fives--mine">${cards.map((q, k) => `<li><small>${esc(q)}</small><span><b>${esc(s.ans[me][k])}</b></span></li>`).join('')}</ul>${last}`;
      return;
    }

    const key = me + s.n;
    if (mine.key !== key) mine = { key, list: [] };
    el.innerHTML = `
      ${dotsFive(mine.list.length)}
      <p class="prompt-card fives-card">${esc(cards[mine.list.length])}</p>
      <form class="gchat__form" id="brain-form">
        <label class="sr-only" for="brain-in">The first thing you think of</label>
        <input class="input" id="brain-in" name="w" maxlength="30" required autocomplete="off" placeholder="First thing you think of…" enterkeyhint="next">
        <button class="btn btn--primary" type="submit">Next</button>
      </form>
      <p class="game-sub">${s.ans[them] ? `${themName} is done and waiting 👀` : `Don’t think, just write. Match ${NEED} and you both score.`}</p>${last}`;
    const f = el.querySelector('#brain-form');
    f.querySelector('button').addEventListener('pointerdown', (e) => e.preventDefault()); // keep the keyboard open
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const w = f.w.value.trim();
      if (!squash(w)) { f.w.value = ''; return; }
      mine.list.push(w);
      f.w.value = '';
      if (mine.list.length === 5) {
        ctx.set(game.answer(ctx.get() || s, me, mine.list), { card: true });
        return;
      }
      ctx.sound('select');
      const card = el.querySelector('.fives-card');
      card.textContent = cards[mine.list.length];
      card.classList.remove('deal');
      void card.offsetWidth;
      card.classList.add('deal');
      el.querySelector('.fives-dots').outerHTML = dotsFive(mine.list.length);
    });
  },
};
