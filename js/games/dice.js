// Love Dice: roll two dice, do what they say for your love, then it's their turn.
import { DICE } from './decks.js';

const MODES = { apart: '📱 Apart', together: '🫶 Together' };
const other = (r) => (r === 'a' ? 'b' : 'a');
// How to turn the cube so each face looks at you.
const FACE = ['0deg, 0deg', '0deg, -90deg', '0deg, 180deg', '0deg, 90deg', '-90deg, 0deg', '90deg, 0deg'].map((x) => x.split(', '));
const at = (i, spins = 0) => `rotateX(calc(${FACE[i][0]} + ${spins * 360}deg)) rotateY(calc(${FACE[i][1]} + ${spins * 360}deg))`;
const six = () => Math.floor(Math.random() * 6);

export default {
  id: 'dice',
  title: 'Love Dice',
  emoji: '🎲',
  blurb: 'Roll, then do it for them',
  isNew: true,
  status(s, me, them) {
    if (!s) return 'Tap to play';
    if (s.turn !== me) return s.roll ? `${them} rolled: something for you 💗` : `Waiting for ${them} to roll…`;
    return s.roll ? 'Your move: do what the dice say ✨' : 'Your move: roll the dice ✨';
  },
  render(el, ctx) {
    const s = ctx.get() || { turn: ctx.me(), mode: 'apart', roll: null, n: 0, again: false };
    const me = ctx.me();
    const esc = ctx.esc;
    const mine = s.turn === me;
    const who = esc(ctx.name(s.turn));
    const prev = ctx.prev();
    const set = DICE[s.mode] || DICE.apart;
    const roll = s.roll || [0, 0];
    const rolled = s.roll && prev && prev.n !== s.n;
    const die = (list, v, k) => `<div class="die"><div class="die__cube" data-die="${k}" style="transform:${at(v)}">${list.map(([e], i) => `<span style="transform:${{ 0: '', 1: 'rotateY(90deg)', 2: 'rotateY(180deg)', 3: 'rotateY(-90deg)', 4: 'rotateX(90deg)', 5: 'rotateX(-90deg)' }[i]} translateZ(calc(var(--die) / 2))">${e}</span>`).join('')}</div></div>`;
    const text = s.roll ? `${set.what[roll[0]][1]} ${set.how[roll[1]][1]}` : '';

    el.innerHTML = `
      <div class="level-row level-row--two" role="group" aria-label="Where are you?">${Object.entries(MODES).map(([k, l]) => `<button type="button" class="level" data-mode="${k}" aria-pressed="${k === s.mode}" ${s.roll ? 'disabled' : ''}>${l}</button>`).join('')}</div>
      <p class="game-status">${s.roll ? (mine ? `${esc(ctx.name(ctx.them()))} says:` : `${who} has to do this for you`) : mine ? 'Your turn to roll!' : `${who}’s turn to roll…`}</p>
      <div class="dice" aria-hidden="true">${die(set.what, roll[0], 0)}${die(set.how, roll[1], 1)}</div>
      ${s.roll ? `<p class="dice-text ${rolled ? 'dice-text--new' : ''}" aria-live="polite">${esc(text)}</p>` : '<p class="dice-text dice-text--idle">One die says what, the other says how</p>'}
      ${s.roll
        ? `<div class="btn-row">${mine && !s.again ? '<button class="btn" type="button" id="reroll">🎲 Roll once more</button>' : ''}<button class="btn btn--primary" type="button" id="done">${mine ? 'Done ✓' : `${who} did it ✓`}</button></div>`
        : mine ? '<button class="btn btn--primary btn--block" type="button" id="roll">🎲 Roll</button>' : ''}`;

    if (rolled) {
      const cubes = [...el.querySelectorAll('.die__cube')];
      const from = prev.roll || [0, 0];
      cubes.forEach((c, k) => { c.style.transform = at(from[k]); });
      void el.offsetWidth; // start from the old faces, then tumble to the new ones
      cubes.forEach((c, k) => { c.classList.add('die__cube--roll'); c.style.transform = at(roll[k], 2 + k); });
      ctx.sound('whoosh');
      const t = setTimeout(() => ctx.sound('drop'), 1000);
      wire();
      return () => clearTimeout(t);
    }
    wire();

    function wire() {
      const go = (again) => ctx.set({ ...s, roll: [six(), six()], n: (s.n || 0) + 1, again }, { card: !again });
      el.querySelector('#roll')?.addEventListener('click', () => go(false));
      el.querySelector('#reroll')?.addEventListener('click', () => go(true));
      el.querySelector('#done')?.addEventListener('click', () => ctx.set({ ...s, turn: other(s.turn), roll: null, again: false }, { card: mine }));
      el.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => ctx.set({ ...s, mode: b.dataset.mode })));
    }
  },
};
