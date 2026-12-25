// Two Truths & a Lie: one of you writes three things, the other spots the lie. Then swap.
import { scoreline, pick } from './shared.js';

const THEMES = [
  'about your childhood', 'about today', 'about your school days', 'about your family', 'about food',
  'about something embarrassing', 'about your secret talents', 'about your dreams', 'about your first crush',
  'about what you think of me', 'about your worst habit', 'about a trip you took', 'about your work',
];

const fresh = (teller = 'a', score = { a: 0, b: 0 }) => ({ phase: 'write', teller, items: [], lie: null, guess: null, score });

let themeIdx = pick(THEMES);
let hunch = null; // the one you think is the lie, before you lock it in

export default {
  id: 'ttl',
  title: 'Two Truths & a Lie',
  emoji: '🤥',
  blurb: 'Spot the lie, catch the bluff',
  status(s, me, them) {
    if (!s) return 'Tap to play';
    const guesser = s.teller === 'a' ? 'b' : 'a';
    if (s.phase === 'write') return s.teller === me ? 'Your move: write 2 truths & a lie ✨' : `${them} is writing… 🤫`;
    if (s.phase === 'guess') return guesser === me ? 'Your move: spot the lie ✨' : `Waiting for ${them} to guess…`;
    return s.guess === s.lie ? (guesser === me ? 'You caught the lie! 🕵️' : `${them} caught your lie 🕵️`) : guesser === me ? `${them} fooled you 😏` : `You fooled ${them} 😏`;
  },
  render(el, ctx) {
    const s = ctx.get() || fresh();
    const me = ctx.me();
    const esc = ctx.esc;
    const teller = s.teller;
    const guesser = teller === 'a' ? 'b' : 'a';
    const tellerName = esc(ctx.name(teller));
    const guesserName = esc(ctx.name(guesser));
    let body;

    if (s.phase === 'write') {
      body =
        teller === me
          ? `
          <p class="game-status">Write two truths and one lie</p>
          <p class="game-sub">Need an idea? Make them <strong id="theme">${esc(THEMES[themeIdx])}</strong>
            <button class="btn btn--ghost btn--small" type="button" id="theme-btn" aria-label="Another idea">🎲</button></p>
          <form class="stack" id="ttl-form">
            ${[0, 1, 2]
              .map(
                (i) => `
              <div class="ttl-row">
                <input class="input" name="s${i}" maxlength="160" required autocomplete="off" aria-label="Statement ${i + 1}" placeholder="${['Something true', 'Another one', 'And one more'][i]}">
                <label class="ttl-lie"><input type="radio" name="lie" value="${i}"><span>🤥 Lie</span></label>
              </div>`
              )
              .join('')}
            <p class="game-sub">Tap 🤥 next to the lie. ${guesserName} sees them in a shuffled order.</p>
            <button class="btn btn--primary btn--block" type="submit">Send to ${guesserName}</button>
          </form>`
          : `<p class="prompt-card">${esc(ctx.emoji(teller))} ${tellerName} is writing two truths and a lie… 🤫</p>`;
    } else if (s.phase === 'guess') {
      body =
        guesser === me
          ? `
          <p class="game-status">Which one is the lie? 🕵️</p>
          <div class="ttl-list">
            ${s.items.map((t, i) => `<button class="choice ttl-option" type="button" data-g="${i}" aria-pressed="${hunch === i}">${esc(t)}</button>`).join('')}
          </div>
          <button class="btn btn--primary btn--block" type="button" id="lock" ${hunch === null ? 'disabled' : ''}>${hunch === null ? 'Tap the one you don’t believe' : 'That’s the lie! 🤥'}</button>`
          : `
          <p class="game-status">Waiting for ${guesserName} to spot the lie…</p>
          <ol class="ttl-list ttl-list--plain">${s.items.map((t, i) => `<li class="${i === s.lie ? 'ttl-mine-lie' : ''}">${esc(t)}${i === s.lie ? ' <small>(your lie)</small>' : ''}</li>`).join('')}</ol>`;
    } else {
      const caught = s.guess === s.lie;
      body = `
        <p class="game-status">${caught ? `${guesserName} caught the lie! 🕵️` : `${tellerName} fooled ${guesserName}! 😏`}</p>
        <ol class="ttl-list ttl-list--plain ${ctx.prev()?.phase === 'guess' ? 'ttl-list--reveal' : ''}">
          ${s.items
            .map(
              (t, i) => `<li class="${i === s.lie ? 'ttl-lie-item' : 'ttl-true-item'}">
                <span>${i === s.lie ? '🤥 Lie' : '✅ True'}${i === s.guess ? ' · 👉 picked' : ''}</span>${esc(t)}</li>`
            )
            .join('')}
        </ol>
        <p class="game-sub">Now tell the story behind the truths 😄</p>
        <button class="btn btn--primary btn--block" type="button" id="next">Next round: ${guesserName} writes</button>`;
    }

    el.innerHTML = `${scoreline(ctx, s.score, { turn: s.phase === 'write' ? teller : s.phase === 'guess' ? guesser : null })}${body}`;

    el.querySelector('#theme-btn')?.addEventListener('click', () => {
      themeIdx = pick(THEMES, themeIdx);
      el.querySelector('#theme').textContent = THEMES[themeIdx];
    });
    el.querySelector('#ttl-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target;
      const list = [0, 1, 2].map((i) => ({ t: f[`s${i}`].value.trim(), lie: f.lie.value === String(i) }));
      if (list.some((x) => !x.t)) return ctx.toast('Fill in all three', { ms: 1800 });
      if (!f.lie.value) return ctx.toast('Now tap 🤥 next to the lie', { ms: 2200 });
      hunch = null;
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      ctx.set({ ...s, phase: 'guess', items: list.map((x) => x.t), lie: list.findIndex((x) => x.lie), guess: null }, { card: true });
    });
    el.querySelectorAll('[data-g]').forEach((b) =>
      b.addEventListener('click', () => { hunch = +b.dataset.g; ctx.sound('tap'); ctx.repaint(); })
    );
    el.querySelector('#lock')?.addEventListener('click', () => {
        const g = hunch;
        if (g === null) return;
        hunch = null;
        const score = { ...s.score };
        const winner = g === s.lie ? guesser : teller;
        score[winner] = (score[winner] || 0) + 1;
        ctx.sound(g === s.lie ? 'right' : 'wrong');
        ctx.set({ ...s, phase: 'reveal', guess: g, score }, { card: true });
    });
    el.querySelector('#next')?.addEventListener('click', () => ctx.set(fresh(guesser, s.score)));
  },
};
