import { QUIZ_QUESTIONS } from './decks.js';
import { pick, scoreline } from './shared.js';

let question = null; // the one you're looking at: it stays until you ask it or roll another

const fresh = () => ({ phase: 'ask', asker: 'a', q: '', ans: '', guess: '', score: { a: 0, b: 0 } });

export default {
  id: 'quiz',
  title: 'How Well Do You Know Me?',
  short: 'Know Me?',
  emoji: '💭',
  blurb: 'Guess each other’s answers',
  rounds: 'solo', // points for a right guess, no forfeit
  status(s, me, them) {
    if (!s) return 'Tap to play';
    const guesser = s.asker === 'a' ? 'b' : 'a';
    if (s.phase === 'ask') return s.asker === me ? 'Your turn to ask ✨' : `${them} is writing a question…`;
    if (s.phase === 'guess') return guesser === me ? 'Your move: guess the answer ✨' : `Waiting for ${them} to guess…`;
    return s.asker === me ? 'Your move: was it right? ✨' : `${them} is checking your guess…`;
  },
  render(el, ctx) {
    const s = ctx.get() || fresh();
    const me = ctx.me();
    const esc = ctx.esc;
    const asker = s.asker;
    const guesser = asker === 'a' ? 'b' : 'a';
    const askerName = esc(ctx.name(asker));
    const guesserName = esc(ctx.name(guesser));
    let body = '';

    if (s.phase === 'ask') {
      if (asker === me) {
        question ??= QUIZ_QUESTIONS[pick(QUIZ_QUESTIONS)];
        body = `
          <p class="game-status">Ask ${guesserName} about you</p>
          <form class="stack" id="ask-form">
            <div class="prompt-card ask-card">
              <label class="sr-only" for="ask-q">Question (you can change it)</label>
              <textarea id="ask-q" name="q" rows="2" maxlength="140" required>${esc(question)}</textarea>
              <button class="ask-card__roll" type="button" id="reroll">🎲 Another one</button>
            </div>
            <label class="field">
              <span class="field__label">Your secret answer</span>
              <input class="input" name="ans" maxlength="140" required autocomplete="off" placeholder="${guesserName} has to guess this">
            </label>
            <button class="btn btn--primary btn--block" type="submit">Ask ${guesserName}</button>
          </form>`;
      } else {
        body = `<p class="prompt-card">${esc(ctx.emoji(asker))} ${askerName} is picking a question about themselves…</p>`;
      }
    } else if (s.phase === 'guess') {
      if (guesser === me) {
        body = `
          <p class="game-status">${askerName} asks:</p>
          <p class="prompt-card">${esc(s.q)}</p>
          <form class="stack" id="guess-form">
            <label class="field">
              <span class="field__label">Your guess</span>
              <input class="input" name="guess" maxlength="140" required autocomplete="off">
            </label>
            <button class="btn btn--primary btn--block" type="submit">Lock in my guess</button>
          </form>`;
      } else {
        body = `<p class="game-status">Waiting for ${guesserName} to guess…</p><p class="prompt-card">${esc(s.q)}</p>`;
      }
    } else {
      body = `
        <p class="prompt-card">${esc(s.q)}</p>
        <div class="reveal">
          <div><p class="label">${askerName}’s answer</p><p>${esc(s.ans)}</p></div>
          <div><p class="label">${guesserName}’s guess</p><p>${esc(s.guess)}</p></div>
        </div>
        ${
          asker === me
            ? `<p class="game-status">Did ${guesserName} get it?</p>
               <div class="btn-row">
                 <button class="btn btn--primary" type="button" data-right="1">🎉 Yes!</button>
                 <button class="btn" type="button" data-right="0">😅 Not quite</button>
               </div>`
            : `<p class="game-status">Waiting for ${askerName} to judge… 🤞</p>`
        }`;
    }

    const last = s.phase === 'ask' && s.last;
    const recap = last ? `<p class="recap ${last.ok ? 'recap--yes' : 'recap--no'}">${last.ok ? '✅' : '😅'} <span><strong>${esc(last.q)}</strong> ${esc(ctx.name(last.by))} ${last.ok ? 'got it' : 'missed it'}: ${esc(last.ans)}</span></p>` : '';
    el.innerHTML = `${scoreline(ctx, s.score, { turn: s.phase === 'guess' ? guesser : asker })}${recap}${body}`;

    const askForm = el.querySelector('#ask-form');
    if (askForm) {
      el.querySelector('#reroll').addEventListener('click', () => {
        askForm.q.value = question = QUIZ_QUESTIONS[pick(QUIZ_QUESTIONS, QUIZ_QUESTIONS.indexOf(askForm.q.value))];
      });
      askForm.addEventListener('submit', (e) => {
        e.preventDefault();
        question = null;
        ctx.set({ ...s, last: null, phase: 'guess', q: askForm.q.value.trim(), ans: askForm.ans.value.trim(), guess: '' }, { card: true });
      });
    }
    el.querySelector('#guess-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      ctx.set({ ...s, phase: 'reveal', guess: e.target.guess.value.trim() }, { card: true });
    });
    el.querySelectorAll('[data-right]').forEach((b) =>
      b.addEventListener('click', () => {
        const score = { ...s.score };
        if (b.dataset.right === '1') score[guesser] = (score[guesser] || 0) + 1;
        ctx.sound(b.dataset.right === '1' ? 'right' : 'wrong');
        ctx.set({ phase: 'ask', asker: guesser, q: '', ans: '', guess: '', score, last: { q: s.q, ans: s.ans, by: guesser, ok: b.dataset.right === '1' } }, { card: true });
      })
    );
  },
};
