// Word Duel: Wordle for two. Each of you picks a secret word (4 to 7 letters) for the other to crack in 6 tries.
// Both puzzles run at the same time, so moves from both phones are merged.
import { scoreline } from './shared.js';

const TRIES = 6;
const WORD_RE = /^[A-Z]{4,7}$/;
const KEYS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
const blank = () => ({ word: '', hint: '', guesses: [], done: false, won: false, ts: 0 });
const fresh = () => ({ for: { a: blank(), b: blank() }, score: { a: 0, b: 0 } });

let typed = '';
let view = null; // the side you chose to look at (null: whichever needs you)
let keyHandler = null;

// g = right letter, right place · y = in the word, wrong place · x = not in the word
export function marks(guess, word) {
  const out = Array(guess.length).fill('x');
  const left = {};
  for (let i = 0; i < guess.length; i++) {
    if (guess[i] === word[i]) out[i] = 'g';
    else left[word[i]] = (left[word[i]] || 0) + 1;
  }
  for (let i = 0; i < guess.length; i++) {
    if (out[i] !== 'g' && left[guess[i]] > 0) {
      out[i] = 'y';
      left[guess[i]]--;
    }
  }
  return out;
}

const RANK = { x: 1, y: 2, g: 3 };
function keyColours(p) {
  const best = {};
  p.guesses.forEach((w) =>
    marks(w, p.word).forEach((m, i) => {
      if ((RANK[m] || 0) > (RANK[best[w[i]]] || 0)) best[w[i]] = m;
    })
  );
  return best;
}

function grid(p, showTyping, was = p.guesses.length) {
  const n = p.word.length;
  const rows = [];
  for (let r = 0; r < TRIES; r++) {
    const w = p.guesses[r];
    let cells;
    if (w) {
      const m = marks(w, p.word);
      const fresh = r >= was; // tiles you haven't seen yet turn over one by one
      cells = [...w].map((c, i) => `<span class="wd-cell wd-${m[i]} ${fresh ? 'wd-turn' : ''}" style="--i:${i}">${c}</span>`).join('');
    } else if (showTyping && r === p.guesses.length) {
      cells = Array.from({ length: n }, (_, i) => `<span class="wd-cell ${typed[i] ? 'wd-typed' : ''}">${typed[i] || ''}</span>`).join('');
    } else {
      cells = Array.from({ length: n }, () => '<span class="wd-cell"></span>').join('');
    }
    rows.push(`<div class="wd-row" style="--n:${n}">${cells}</div>`);
  }
  return `<div class="wd-grid" aria-label="Guesses">${rows.join('')}</div>`;
}

export default {
  id: 'wordle',
  title: 'Word Duel',
  emoji: '🔤',
  blurb: 'Crack each other’s secret word',
  rounds: 'solo', // points for cracking the word, no forfeit
  status(s, me, them) {
    const other = me === 'a' ? 'b' : 'a';
    const mine = s?.for?.[me];
    const theirs = s?.for?.[other];
    if (mine?.word && !mine.done) return `Your move: crack ${them}’s word ✨`;
    if (!theirs?.word || theirs.done) return `Your move: pick a word for ${them} ✨`;
    return `${them} is cracking your word…`;
  },
  merge(local, remote) {
    const out = { ...remote, for: {}, score: {} };
    for (const r of ['a', 'b']) {
      const L = local.for?.[r] || blank();
      const R = remote.for?.[r] || blank();
      out.for[r] = (L.ts || 0) > (R.ts || 0) ? L : R;
      out.score[r] = Math.max(local.score?.[r] || 0, remote.score?.[r] || 0);
    }
    out.ts = Math.max(local.ts || 0, remote.ts || 0);
    return out;
  },
  render(el, ctx) {
    const s = ctx.get() || fresh();
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const themName = esc(ctx.name(them));
    const mine = s.for?.[me] || blank(); // the puzzle I'm solving
    const theirs = s.for?.[them] || blank(); // the puzzle I set for them
    if (typed.length > mine.word.length) typed = '';
    const prev = ctx.prev();
    if (!prev) view = null; // just opened
    const solving = !!mine.word && !mine.done;
    const needsWord = !theirs.word || theirs.done;
    const side = view || (solving ? 'solve' : 'set');
    const wasOf = (r, p) => (prev?.for?.[r]?.word === p.word ? prev.for[r].guesses.length : p.guesses.length);

    // My puzzle
    let solve;
    if (!mine.word) {
      solve = `<p class="prompt-card prompt-card--small">${themName} hasn’t picked a secret word for you yet 🤫</p>`;
    } else {
      const colours = keyColours(mine);
      const status = mine.done
        ? mine.won
          ? `You cracked it in ${mine.guesses.length}! 🎉`
          : `So close! It was <strong>${esc(mine.word)}</strong> 😅`
        : `${mine.word.length} letters · ${TRIES - mine.guesses.length} tries left`;
      solve = `
        ${mine.hint ? `<p class="game-sub">Hint from ${themName}: <strong>${esc(mine.hint)}</strong></p>` : ''}
        <p class="game-status" aria-live="polite">${status}</p>
        ${grid(mine, !mine.done, wasOf(me, mine))}
        ${
          mine.done
            ? needsWord ? `<button class="btn btn--primary btn--block" type="button" data-side="set">Now pick a word for ${themName} ›</button>` : ''
            : `<div class="wd-keys">
                ${KEYS.map((row, ri) => `<div class="wd-keyrow">
                  ${ri === 2 ? `<button type="button" class="wd-key wd-key--wide wd-key--go" data-k="enter" ${typed.length === mine.word.length ? 'data-ready' : ''}>Enter</button>` : ''}
                  ${[...row].map((k) => `<button type="button" class="wd-key ${colours[k] ? 'wd-' + colours[k] : ''}" data-k="${k}">${k}</button>`).join('')}
                  ${ri === 2 ? '<button type="button" class="wd-key wd-key--wide" data-k="back" aria-label="Delete">⌫</button>' : ''}
                </div>`).join('')}
              </div>`
        }`;
    }

    // The word I set for them
    let setter;
    if (!theirs.word || theirs.done) {
      const result = theirs.word
        ? `<p class="game-sub">${themName} ${theirs.won ? `cracked <strong>${esc(theirs.word)}</strong> in ${theirs.guesses.length} 🎉` : `couldn’t crack <strong>${esc(theirs.word)}</strong> 😏`}</p>`
        : '';
      setter = `
        ${result}
        <form class="stack" id="wd-set">
          <label class="field">
            <span class="field__label">Secret word for ${themName} (4 to 7 letters)</span>
            <input class="input wd-input" name="word" maxlength="7" minlength="4" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="LOVER">
          </label>
          <label class="field">
            <span class="field__label">Hint (optional)</span>
            <input class="input" name="hint" maxlength="60" autocomplete="off" placeholder="Something you love">
          </label>
          <button class="btn btn--primary btn--block" type="submit">Send secret word</button>
        </form>`;
    } else {
      setter = `
        <p class="game-sub">${themName} is cracking <strong>${esc(theirs.word)}</strong>: ${theirs.guesses.length} of ${TRIES} tries</p>
        ${grid(theirs, false, wasOf(them, theirs))}`;
    }

    el.innerHTML = `
      ${scoreline(ctx, s.score)}
      <div class="segmented" role="group" aria-label="Which word">
        <label><input type="radio" name="wd-side" value="solve" ${side === 'solve' ? 'checked' : ''}>Crack it${solving ? ' •' : ''}</label>
        <label><input type="radio" name="wd-side" value="set" ${side === 'set' ? 'checked' : ''}>${themName}’s word${needsWord ? ' •' : ''}</label>
      </div>
      ${side === 'solve' ? solve : setter}
      ${side === 'solve' && solving && !mine.guesses.length ? '<p class="game-sub">🟩 right spot · 🟨 in the word · ⬜ not in it. Fewer tries, more points.</p>' : ''}`;

    const show = (v) => { view = v; ctx.sound('tap'); ctx.repaint(); };
    el.querySelectorAll('[name="wd-side"]').forEach((x) => x.addEventListener('change', () => show(x.value)));
    el.querySelector('[data-side]')?.addEventListener('click', () => show('set'));

    const save = (patch, card = false) => ctx.set({ ...fresh(), ...s, for: { ...fresh().for, ...s.for, ...patch.for }, score: patch.score || s.score }, { card });

    const submit = () => {
      if (mine.done || !mine.word) return;
      const row = el.querySelector('.wd-grid')?.children[mine.guesses.length];
      const no = (why) => {
        row?.animate([0, -7, 7, -5, 5, 0].map((x) => ({ transform: `translateX(${x}px)` })), 320);
        ctx.toast(why, { ms: 1800 });
      };
      if (typed.length !== mine.word.length) return no(`It needs ${mine.word.length} letters`);
      if (mine.guesses.includes(typed)) return no('You tried that one already');
      view = 'solve'; // stay here to see how it went
      const guesses = [...mine.guesses, typed];
      const won = typed === mine.word;
      const done = won || guesses.length >= TRIES;
      const score = { ...s.score };
      if (won) score[me] = (score[me] || 0) + (TRIES + 1 - guesses.length);
      typed = '';
      ctx.sound(won ? 'right' : done ? 'wrong' : 'send');
      save({ for: { [me]: { ...mine, guesses, won, done, ts: Date.now() } }, score }, done);
    };
    const press = (k) => {
      if (!mine.word || mine.done) return;
      if (k === 'enter') return submit();
      if (k === 'back') typed = typed.slice(0, -1);
      else if (/^[A-Z]$/.test(k) && typed.length < mine.word.length) typed += k;
      else return;
      ctx.sound('key');
      el.querySelector('.wd-key--go')?.toggleAttribute('data-ready', typed.length === mine.word.length);
      const row = el.querySelectorAll('.wd-grid')[0]?.children[mine.guesses.length];
      if (row) [...row.children].forEach((c, i) => { c.textContent = typed[i] || ''; c.classList.toggle('wd-typed', !!typed[i]); });
    };

    el.querySelector('.wd-keys')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (b) press(b.dataset.k);
    });
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    keyHandler = (e) => {
      if (e.target.closest?.('input, textarea')) return;
      if (e.key === 'Enter') press('enter');
      else if (e.key === 'Backspace') press('back');
      else if (/^[a-z]$/i.test(e.key)) press(e.key.toUpperCase());
    };
    document.addEventListener('keydown', keyHandler);

    el.querySelector('#wd-set')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const word = e.target.word.value.trim().toUpperCase().replace(/[^A-Z]/g, '');
      if (!WORD_RE.test(word)) return ctx.toast('Use 4 to 7 letters, A to Z only');
      view = null;
      save({ for: { [them]: { ...blank(), word, hint: e.target.hint.value.trim(), ts: Date.now() } } }, true);
    });

    return () => {
      if (keyHandler) document.removeEventListener('keydown', keyHandler);
      keyHandler = null;
    };
  },
};
