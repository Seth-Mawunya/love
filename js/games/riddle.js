// Emoji Riddle: say it with emojis only, and your love guesses the song, film, food or memory.
import { RIDDLES } from './decks.js';
import { scoreline, apart, pick } from './shared.js';

const KINDS = { film: '🎬 Film', song: '🎵 Song', food: '🍽️ Food', us: '💞 About us' };
const ORDER = { make: 0, guess: 1, reveal: 2 };
const MAX = 12; // emojis in a clue
const QUICK = [...'❤️ 😍 😘 😂 😭 😡 😴 🥶 🥵 👻 👑 💍 👰 🤵 👶 👩 👨 💃 🕺 🏃 👀 👂 👄 🖐️ 🐶 🐱 🦁 🐟 🐔 🐄 🦋 🐘 🌹 🌴 🌍 ☀️ 🌙 ⭐ 🌧️ ❄️ 🔥 🌊 🍚 🍗 🌶️ 🍌 🍎 🥚 🍞 🍕 🍦 🎂 🍫 🥥 🍺 ☕ 🚗 ✈️ 🚢 🏠 🏖️ 🛏️ 📞 💌 🎵 🎤 🎬 📚 💰 💎 ⏰ 🎁 💣 🔪 ➕ ➖ ❌ ➡️'.split(' ')];
const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter() : null;
const pieces = (t) => (seg ? [...seg.segment(t)].map((x) => x.segment) : [...t]);
// Only the emojis in what was typed: letters and numbers would give it away.
export const emojis = (t) => pieces(String(t || '')).filter((x) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(x));

const fresh = (setter, score = { a: 0, b: 0 }, n = 1, last = null) => ({ n, phase: 'make', setter, kind: 'film', clue: [], answer: '', guesses: [], solved: false, score, last });
const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/^(the|a|an|our)\s+/, '').replace(/[^a-z0-9]/g, '');
const right = (a, b) => a === b || (b.length >= 5 && apart(a, b) <= (b.length >= 10 ? 2 : 1));
const warm = (a, b) => a.length > 2 && (b.includes(a) || a.includes(b) || apart(a, b) <= 2);
let draft = { key: '', kind: 'film', clue: [], answer: '' }; // the riddle you're writing

// One line per letter. After two misses the first letters show, after four every other one.
const blanks = (answer, missed, esc) => answer.trim().split(/\s+/).map((w) => `<span>${[...w].map((c, i) =>
  !/[\p{L}\p{N}]/u.test(c) || (missed >= 2 && i === 0) || (missed >= 4 && i % 2 === 0) ? `<b>${esc(c.toUpperCase())}</b>` : '<i></i>').join('')}</span>`).join('');
const wrong = (s) => (s.guesses || []).filter((g) => !g.ok);
const missesHtml = (s, esc) => (wrong(s).length ? `Not it: ${wrong(s).slice(-5).map((g) => `<span class="dg-miss">${esc(g.text)}</span>`).join(' ')}` : '');

export default {
  id: 'riddle',
  title: 'Emoji Riddle',
  emoji: '🧩',
  blurb: 'Say it in emojis only',
  isNew: true,
  rounds: 'team', // a good clue and a good guess: you both score
  status(s, me, them) {
    if (!s) return 'Tap to play';
    if (s.phase === 'make') return s.setter === me ? 'Your move: make a riddle ✨' : `${them} is making a riddle…`;
    if (s.phase === 'guess') return s.setter === me ? `${them} is guessing your riddle…` : `Your move: guess ${them}’s riddle ✨`;
    return s.solved ? 'Solved it! 🎉' : `It was ${s.answer}`;
  },
  preview: (s) => (s.clue?.length ? `<span class="mini mini--text">${s.clue.map((e) => String(e).replace(/[<&]/g, '')).join(' ')}</span>` : ''),
  // A guess and an extra clue can cross each other: keep both.
  merge(local, remote) {
    if (local.n !== remote.n) return local.n > remote.n ? local : remote;
    const base = ORDER[local.phase] > ORDER[remote.phase] ? local : ORDER[remote.phase] > ORDER[local.phase] ? remote : (local.ts || 0) > (remote.ts || 0) ? local : remote;
    const g = new Map([...(local.guesses || []), ...(remote.guesses || [])].map((x) => [x.id, x]));
    const clue = (local.clue?.length || 0) > (remote.clue?.length || 0) ? local.clue : remote.clue;
    return { ...base, clue: base.phase === 'make' ? base.clue : clue || [], guesses: [...g.values()].sort((x, y) => x.ts - y.ts).slice(-30), solved: !!(local.solved || remote.solved), ts: Math.max(local.ts || 0, remote.ts || 0) };
  },
  // A new clue slips in without closing the guesser's keyboard.
  patch(el, ctx, prev) {
    const s = ctx.get();
    if (!s || prev?.phase !== 'guess' || s.phase !== 'guess' || s.n !== prev.n || !el.querySelector('.riddle')) return false;
    if (s.clue.length !== prev.clue.length) {
      el.querySelector('.riddle').innerHTML = s.clue.map((e, i) => `<span class="${i >= prev.clue.length ? 'new' : ''}">${ctx.esc(e)}</span>`).join('');
      if (s.setter !== ctx.me()) ctx.toast('🧩 A new clue!', { ms: 1500 });
    }
    const b = el.querySelector('.dg-blanks');
    if (b) b.innerHTML = blanks(s.answer, wrong(s).length, ctx.esc);
    el.querySelector('#rd-misses').innerHTML = missesHtml(s, ctx.esc);
    return true;
  },
  render(el, ctx) {
    const s = ctx.get() || fresh(ctx.me());
    const me = ctx.me();
    const esc = ctx.esc;
    const setter = s.setter;
    const guesser = setter === 'a' ? 'b' : 'a';
    const mine = setter === me;
    const setterName = esc(ctx.name(setter));
    const guesserName = esc(ctx.name(guesser));
    const line = (turn) => scoreline(ctx, s.score, { turn });
    const clueHtml = `<p class="riddle" aria-label="The clue">${s.clue.map((e) => `<span>${esc(e)}</span>`).join('')}</p>`;

    if (s.phase === 'make') {
      const last = s.last ? `<p class="recap ${s.last.ok ? 'recap--yes' : ''}">${s.last.ok ? '✅' : '😅'} <span>${esc(s.last.clue.join(' '))} was <strong>${esc(s.last.answer)}</strong></span></p>` : '';
      if (!mine) {
        el.innerHTML = `${line(setter)}${last}<p class="prompt-card">${esc(ctx.emoji(setter))} ${setterName} is making a riddle for you… 🤫</p>`;
        return;
      }
      const key = me + s.n;
      if (draft.key !== key) draft = { key, kind: 'film', clue: [], answer: '' };
      el.innerHTML = `
        ${line(setter)}${last}
        <p class="game-status">Make a riddle for ${guesserName}</p>
        <div class="level-row" role="group" aria-label="What is it?">${Object.entries(KINDS).map(([k, l]) => `<button type="button" class="level" data-kind="${k}" aria-pressed="${k === draft.kind}"><b aria-hidden="true">${l.split(' ')[0]}</b>${l.split(' ').slice(1).join(' ')}</button>`).join('')}</div>
        <form class="stack" id="rd-make">
          <div class="gchat__form">
            <label class="sr-only" for="rd-answer">The secret answer</label>
            <input class="input" id="rd-answer" name="answer" maxlength="40" autocomplete="off" placeholder="The secret answer">
            <button class="btn" type="button" id="idea">🎲 Idea</button>
          </div>
          <div class="riddle-make"><p class="riddle" id="rd-clue" aria-live="polite"></p><button class="pad-btn" type="button" id="rd-back" aria-label="Remove the last emoji">⌫</button></div>
          <div class="emoji-tray" aria-label="Emojis">${QUICK.map((e) => `<button type="button" data-e="${e}">${e}</button>`).join('')}</div>
          <input class="input" id="rd-more" autocomplete="off" placeholder="More from your emoji keyboard 😊" aria-label="More emojis from your keyboard">
          <button class="btn btn--primary btn--block" type="submit">Send to ${guesserName}</button>
        </form>`;
      const f = el.querySelector('#rd-make');
      const clueEl = el.querySelector('#rd-clue');
      const showClue = () => {
        clueEl.innerHTML = draft.clue.length ? draft.clue.map((e) => `<span>${esc(e)}</span>`).join('') : '<small>Tap emojis to build your clue</small>';
      };
      const add = (list) => {
        if (draft.clue.length + list.length > MAX) ctx.toast(`${MAX} emojis is the most`, { ms: 1500 });
        draft.clue = [...draft.clue, ...list].slice(0, MAX);
        showClue();
      };
      f.answer.value = draft.answer;
      showClue();
      f.answer.addEventListener('input', () => { draft.answer = f.answer.value; });
      el.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
        draft.kind = b.dataset.kind;
        el.querySelectorAll('[data-kind]').forEach((x) => x.setAttribute('aria-pressed', x === b));
        ctx.sound('tap');
      }));
      el.querySelector('#idea').addEventListener('click', () => {
        const deck = RIDDLES[draft.kind];
        f.answer.value = draft.answer = deck[pick(deck, deck.indexOf(draft.answer))];
        ctx.sound('select');
      });
      el.querySelector('.emoji-tray').addEventListener('click', (e) => {
        const b = e.target.closest('[data-e]');
        if (b) { ctx.sound('key'); add([b.dataset.e]); }
      });
      el.querySelector('#rd-back').addEventListener('click', () => { draft.clue.pop(); ctx.sound('undo'); showClue(); });
      const more = el.querySelector('#rd-more');
      more.addEventListener('input', () => {
        const got = emojis(more.value);
        if (got.length) add(got);
        else if (/[a-z0-9]/i.test(more.value)) ctx.toast('Emojis only 😄', { ms: 1500 });
        more.value = '';
      });
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const answer = f.answer.value.trim();
        if (!norm(answer)) { ctx.toast('Write the secret answer first'); f.answer.focus(); return; }
        if (!draft.clue.length) { ctx.toast('Add at least one emoji'); return; }
        ctx.set({ ...s, phase: 'guess', kind: draft.kind, clue: draft.clue, answer, guesses: [], solved: false }, { card: true });
        draft = { key: '', kind: 'film', clue: [], answer: '' };
      });
      return;
    }

    if (s.phase === 'reveal') {
      el.innerHTML = `
        ${line(null)}
        <p class="game-status">${s.solved ? `${guesser === me ? 'You' : guesserName} got it! 🎉` : 'Nobody got it 😅'}</p>
        ${clueHtml}
        <p class="riddle-answer">${esc(s.answer)}</p>
        <div class="game-foot"><button class="btn btn--primary btn--block" type="button" id="next">Next riddle: ${guesser === me ? 'your turn' : guesserName + '’s turn'}</button></div>`;
      el.querySelector('#next').addEventListener('click', () => ctx.set(fresh(guesser, s.score, s.n + 1, { clue: s.clue, answer: s.answer, ok: s.solved })));
      return;
    }

    el.innerHTML = `
      ${line(guesser)}
      <p class="game-status">${mine ? `${guesserName} is guessing: ${esc(s.answer)}` : `Which ${{ film: 'film', song: 'song', food: 'food', us: 'thing about us' }[s.kind] || 'thing'} is this?`}</p>
      ${clueHtml}
      ${mine
        ? `<form class="gchat__form" id="rd-extra"><input class="input" name="e" autocomplete="off" placeholder="Add one more emoji to help 😊" aria-label="Add an emoji"><button class="btn" type="submit">Add</button></form>`
        : `<p class="dg-blanks" aria-label="${s.answer.length} letters">${blanks(s.answer, wrong(s).length, esc)}</p>
           <form class="gchat__form" id="guess-form">
             <label class="sr-only" for="rd-guess">Your guess</label>
             <input class="input" id="rd-guess" name="g" maxlength="40" placeholder="Type your guess…" autocomplete="off" enterkeyhint="send">
             <button class="btn btn--primary" type="submit">Guess</button>
           </form>`}
      <p class="game-sub" id="rd-misses">${missesHtml(s, esc)}</p>
      <div class="game-foot"><button class="game-quit" type="button" id="stop">${mine ? 'Skip this riddle' : 'Tell me the answer 🏳️'}</button></div>`;
    el.querySelector('#rd-extra')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const got = emojis(e.target.e.value);
      e.target.e.value = '';
      if (!got.length) return ctx.toast('Emojis only 😄', { ms: 1500 });
      const cur = ctx.get();
      if (cur.clue.length >= MAX) return ctx.toast(`${MAX} emojis is the most`);
      ctx.sound('send');
      ctx.set({ ...cur, clue: [...cur.clue, ...got].slice(0, MAX) });
    });
    el.querySelector('#guess-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = e.target.g;
      const text = input.value.trim();
      if (!norm(text)) return;
      input.value = '';
      const cur = ctx.get();
      const ok = right(norm(text), norm(cur.answer));
      const guesses = [...(cur.guesses || []), { id: me + Date.now().toString(36), text, ok, ts: Date.now() }];
      if (ok) {
        ctx.set({ ...cur, guesses, phase: 'reveal', solved: true, score: { a: (cur.score.a || 0) + 1, b: (cur.score.b || 0) + 1 } }, { card: true });
        return;
      }
      ctx.sound('wrong');
      ctx.set({ ...cur, guesses });
      const n = guesses.filter((g) => !g.ok).length;
      ctx.toast(n === 2 || n === 4 ? '💡 Here are some letters' : warm(norm(text), norm(cur.answer)) ? `🔥 “${text}” is so close!` : `Not “${text}”, try again!`, { ms: 1800 });
    });
    el.querySelector('#stop').addEventListener('click', () => ctx.set({ ...ctx.get(), phase: 'reveal', solved: false }));
  },
};
