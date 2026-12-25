// Draw & Guess: one of you draws a secret word, the other guesses it.
// Together on a call: the guesser watches every line appear live. Apart: the drawing is saved,
// so your love can open it later and guess.
import { GUESS_WORDS } from './decks.js';
import { scoreline } from './shared.js';
import * as pad from './pad.js';

const SAVE_AFTER_MS = 1200;
const MAX_STROKES = 300;
const ORDER = { pick: 0, draw: 1, reveal: 2 };

const fresh = (drawer = 'a', score = { a: 0, b: 0 }, round = 1) => ({
  round, phase: 'pick', drawer, word: '', strokes: [], gone: [], guesses: [], solved: false, score,
});

let live = { round: 0, strokes: [] }; // strokes arriving live from the other phone this round
let drawn = { round: 0, strokes: [] }; // what I've drawn this round (kept across screen refreshes)
let saveTimer = null;
let repaint = null;

const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z]/g, '');
// How many letters apart two words are.
function apart(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// Right, or one typo away in a longer word.
const close = (a, b) => a === b || (b.length >= 5 && apart(a, b) <= 1);
const warm = (a, b) => a.length > 2 && (apart(a, b) <= 2 || b.includes(a) || a.includes(b));
// _ _ _ _ : how long the word is
const blanks = (w) => String(w).trim().split(/\s+/).map((x) => `<span>${'<i></i>'.repeat(x.length)}</span>`).join('');
const misses = (list, esc) => {
  const wrong = (list || []).filter((g) => !g.ok);
  return wrong.length ? `Not it: ${wrong.slice(-6).map((g) => `<span class="dg-miss">${esc(g.text)}</span>`).join(' ')}` : '';
};

function unionBy(a = [], b = [], better) {
  const m = new Map();
  [...a, ...b].forEach((x) => {
    const have = m.get(x.id);
    m.set(x.id, have ? better(have, x) : x);
  });
  return [...m.values()];
}
const longer = (x, y) => ((y.p?.length || 0) > (x.p?.length || 0) ? y : x);

function threeWords() {
  const out = new Set();
  while (out.size < 3) out.add(GUESS_WORDS[Math.floor(Math.random() * GUESS_WORDS.length)]);
  return [...out];
}
let choices = threeWords();

export default {
  id: 'guess',
  title: 'Draw & Guess',
  emoji: '🖍️',
  blurb: 'Draw a secret word, guess theirs',
  rounds: 'team', // you both score when it's guessed
  status(s, me, them) {
    if (!s) return 'Tap to play';
    const drawer = s.drawer;
    if (s.phase === 'pick') return drawer === me ? 'Your move: pick something to draw ✨' : `${them} is picking a word…`;
    if (s.phase === 'draw') return drawer === me ? `${them} is guessing your drawing…` : `Your move: guess ${them}’s drawing ✨`;
    return s.solved ? 'Guessed it! 🎉' : 'Nobody got it 😅';
  },
  // While you draw or guess, news from the other phone is slipped in without redrawing the screen,
  // so your line isn't cut off and your keyboard stays open.
  patch(el, ctx, prev) {
    const s = ctx.get();
    if (!s || prev?.phase !== 'draw' || s.phase !== 'draw' || s.round !== prev.round || s.drawer !== prev.drawer || !repaint) return false;
    el.querySelector('#dg-misses').innerHTML = misses(s.guesses, ctx.esc);
    if (s.drawer !== ctx.me()) repaint.sync(s);
    return true;
  },
  merge(local, remote) {
    const lr = local.round || 1;
    const rr = remote.round || 1;
    if (lr !== rr) return lr > rr ? local : remote;
    const gone = [...new Set([...(local.gone || []), ...(remote.gone || [])])].slice(-60); // lines taken back with Undo
    const phase = ORDER[local.phase] >= ORDER[remote.phase] ? local.phase : remote.phase;
    return {
      ...remote,
      phase,
      word: remote.word || local.word,
      // a cleared canvas (higher page) wins; otherwise keep every line from both phones
      page: Math.max(local.page || 0, remote.page || 0),
      strokes: (local.page || 0) !== (remote.page || 0)
        ? ((local.page || 0) > (remote.page || 0) ? local : remote).strokes || []
        : unionBy(local.strokes, remote.strokes, longer).filter((x) => !gone.includes(x.id)).slice(-MAX_STROKES),
      gone,
      guesses: unionBy(local.guesses, remote.guesses, (x) => x).sort((x, y) => x.ts - y.ts).slice(-30),
      solved: !!(local.solved || remote.solved),
      score: { a: Math.max(local.score?.a || 0, remote.score?.a || 0), b: Math.max(local.score?.b || 0, remote.score?.b || 0) },
      ts: Math.max(local.ts || 0, remote.ts || 0),
    };
  },
  init(ctx) {
    ctx.on('dg', (d) => {
      if (!Array.isArray(d.p) || !d.id) return;
      if (live.round !== d.r) live = { round: d.r, strokes: [] };
      let st = live.strokes.find((x) => x.id === d.id);
      if (!st) live.strokes.push((st = { id: String(d.id), c: String(d.c), w: +d.w || 0.01, p: [] }));
      const from = st.p.length;
      st.p.push(...pad.cleanPoints(d.p));
      repaint?.segment(st, from);
    });
    ctx.on('dg-clear', (d) => {
      live = { round: d.r, strokes: [] };
      if (drawn.round === d.r) drawn.strokes = [];
      repaint?.all();
    });
    ctx.on('dg-undo', (d) => {
      live.strokes = live.strokes.filter((x) => x.id !== d.id);
      drawn.strokes = drawn.strokes.filter((x) => x.id !== d.id);
      repaint?.all();
    });
  },
  render(el, ctx) {
    const s = { ...fresh(), ...(ctx.get() || {}) };
    const me = ctx.me();
    const esc = ctx.esc;
    const drawer = s.drawer;
    const guesser = drawer === 'a' ? 'b' : 'a';
    const iDraw = drawer === me;
    const drawerName = esc(ctx.name(drawer));
    const guesserName = esc(ctx.name(guesser));
    if (live.round !== s.round) live = { round: s.round, strokes: [] };
    if (drawn.round !== s.round || drawn.page !== (s.page || 0)) drawn = { round: s.round, page: s.page || 0, strokes: [] };

    // pick a word
    if (s.phase === 'pick') {
      el.innerHTML = `${scoreline(ctx, s.score, { turn: drawer })}${
        iDraw
          ? `<p class="game-status">Pick a secret word to draw 🤫</p>
             <div class="dg-words"></div>
             <button class="btn btn--ghost btn--block" type="button" id="more">🎲 Three other words</button>
             <form class="gchat__form" id="own"><input class="input" name="w" maxlength="30" placeholder="…or type your own" autocomplete="off"><button class="btn" type="submit">Draw it</button></form>`
          : `<p class="prompt-card">${esc(ctx.emoji(drawer))} ${drawerName} is picking something to draw… 🤫<br><small>Tap 📞 Talk and guess out loud too!</small></p>`
      }`;
      const start = (w) => {
        const word = String(w).trim().slice(0, 30);
        if (!norm(word)) return;
        choices = threeWords();
        ctx.set({ ...s, phase: 'draw', word, strokes: [], gone: [], guesses: [], solved: false }, { card: true });
      };
      const words = el.querySelector('.dg-words');
      const showWords = () => {
        if (!words) return;
        words.innerHTML = choices.map((w) => `<button class="choice" type="button" data-w="${esc(w)}">${esc(w)}</button>`).join('');
        words.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('click', () => start(b.dataset.w)));
      };
      showWords();
      el.querySelector('#more')?.addEventListener('click', () => { choices = threeWords(); showWords(); });
      el.querySelector('#own')?.addEventListener('submit', (e) => { e.preventDefault(); start(e.target.w.value); });
      return;
    }

    let top;
    if (s.phase === 'reveal') {
      top = `<p class="game-status">${s.solved ? `${guesserName} got it! 🎉` : 'Nobody got it 😅'} It was <strong>${esc(s.word)}</strong></p>`;
    } else if (iDraw) {
      top = `<p class="game-status">Draw: <strong>${esc(s.word)}</strong></p><p class="game-sub">${guesserName} is guessing. No writing letters 😄</p>`;
    } else {
      top = `<p class="game-status">What is ${drawerName} drawing? 🤔</p><p class="dg-blanks" aria-label="${s.word.length} letters">${blanks(s.word)}</p>`;
    }

    el.innerHTML = `
      ${scoreline(ctx, s.score, { turn: s.phase === 'draw' ? guesser : null })}
      ${top}
      <div class="draw-wrap"><canvas class="draw-canvas" aria-label="Drawing"></canvas></div>
      ${iDraw && s.phase === 'draw' ? pad.tools() : ''}
      ${
        !iDraw && s.phase === 'draw'
          ? `<form class="gchat__form" id="guess-form">
               <label class="sr-only" for="dg-guess">Your guess</label>
               <input class="input" id="dg-guess" maxlength="40" placeholder="Type your guess…" autocomplete="off" enterkeyhint="send">
               <button class="btn btn--primary" type="submit">Guess</button>
             </form>`
          : ''
      }
      <p class="game-sub" id="dg-misses">${misses(s.guesses, esc)}</p>
      <div class="game-foot">
        ${s.phase === 'draw' ? `<button class="game-quit" type="button" id="giveup">${iDraw ? 'Skip this word' : 'Give up 🏳️'}</button>` : ''}
        ${s.phase === 'reveal' ? `<button class="btn btn--primary btn--block" type="button" id="next">Next round: ${guesserName} draws</button>` : ''}
      </div>`;

    // ---- canvas ----
    // Mine: what's saved plus anything drawn here that isn't saved yet.
    drawn.strokes = unionBy(s.strokes || [], drawn.strokes, longer);
    const canvas = el.querySelector('canvas');
    const sheet = pad.board(canvas, () => unionBy(drawn.strokes, live.strokes, longer));
    repaint = {
      ...sheet,
      sync(now) {
        const page = now.page || 0;
        if (drawn.page !== page) { drawn = { round: now.round, page, strokes: [] }; live = { round: now.round, strokes: [] }; }
        const gone = now.gone || [];
        drawn.strokes = unionBy(now.strokes || [], drawn.strokes, longer).filter((x) => !gone.includes(x.id));
        live.strokes = live.strokes.filter((x) => !gone.includes(x.id));
        sheet.all();
      },
    };

    if (iDraw && s.phase === 'draw') {
      const round = s.round;
      const save = () => {
        const cur = ctx.get();
        if (!cur || cur.round !== round || cur.phase !== 'draw') return;
        ctx.set({ ...cur, strokes: drawn.strokes.slice(-MAX_STROKES) });
      };
      const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, SAVE_AFTER_MS); }; // saved too, in case they're not watching live
      pad.drawable(canvas, sheet, me, {
        start: (line) => { clearTimeout(saveTimer); drawn.strokes.push(line); },
        send: (line, p) => ctx.send({ t: 'dg', r: round, id: line.id, c: line.c, w: line.w, p }),
        end: saveSoon,
      });
      pad.wireTools(el, {
        undo() {
          const last = drawn.strokes.pop();
          if (!last) return;
          ctx.sound('undo');
          sheet.all();
          ctx.send({ t: 'dg-undo', r: round, id: last.id });
          const cur = ctx.get() || s;
          clearTimeout(saveTimer);
          ctx.set({ ...cur, gone: [...(cur.gone || []), last.id].slice(-60), strokes: drawn.strokes.slice(-MAX_STROKES) });
        },
        clear() {
          clearTimeout(saveTimer);
          const cur = ctx.get() || s;
          const page = (cur.page || 0) + 1;
          drawn = { round, page, strokes: [] };
          live = { round, strokes: [] };
          sheet.all();
          ctx.send({ t: 'dg-clear', r: round });
          ctx.set({ ...cur, page, gone: [], strokes: [] });
        },
      });
    }

    // ---- guessing ----
    el.querySelector('#guess-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = el.querySelector('#dg-guess');
      const text = input.value.trim().slice(0, 40);
      if (!text) return;
      input.value = '';
      const ok = close(norm(text), norm(s.word));
      const cur = ctx.get() || s;
      const guesses = [...(cur.guesses || []), { id: me + Date.now().toString(36), by: me, text, ok, ts: Date.now() }];
      if (ok) {
        const score = { ...cur.score, [guesser]: (cur.score?.[guesser] || 0) + 1, [drawer]: (cur.score?.[drawer] || 0) + 1 };
        ctx.sound('right');
        ctx.set({ ...cur, guesses, phase: 'reveal', solved: true, score }, { card: true });
      } else {
        ctx.sound('wrong');
        ctx.set({ ...cur, guesses });
        ctx.toast(warm(norm(text), norm(s.word)) ? `🔥 “${text}” is so close!` : `Not “${text}”, try again!`, { ms: 1800 });
      }
    });
    el.querySelector('#giveup')?.addEventListener('click', () => ctx.set({ ...(ctx.get() || s), phase: 'reveal', solved: false }));
    el.querySelector('#next')?.addEventListener('click', () => ctx.set(fresh(guesser, s.score, (s.round || 1) + 1)));

    return () => {
      sheet.destroy(); // a pending save still runs, so nothing drawn is lost
      repaint = null;
    };
  },
};
