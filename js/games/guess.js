// Draw & Guess: one of you draws a secret word, the other guesses it.
// Together on a call: the guesser watches every line appear live. Apart: the drawing is saved,
// so your love can open it later and guess.
import { GUESS_WORDS } from './decks.js';
import { scoreline } from './shared.js';

const COLORS = [['#3a1b29', 'dark'], ['#c72c66', 'raspberry'], ['#e8901c', 'orange'], ['#ffd23f', 'yellow'], ['#3bb273', 'green'], ['#3a86ff', 'blue'], ['#8f4ff0', 'purple'], ['#ffffff', 'eraser']];
const SIZES = [['S', 0.008], ['M', 0.018], ['L', 0.04]];
const SEND_EVERY_MS = 40;
const SAVE_AFTER_MS = 1200;
const MAX_STROKES = 300;
const ORDER = { pick: 0, draw: 1, reveal: 2 };

const fresh = (drawer = 'a', score = { a: 0, b: 0 }, round = 1) => ({
  round, phase: 'pick', drawer, word: '', strokes: [], guesses: [], solved: false, score,
});

let live = { round: 0, strokes: [] }; // strokes arriving live from the other phone this round
let drawn = { round: 0, strokes: [] }; // what I've drawn this round (kept across screen refreshes)
let saveTimer = null;
let draft = { round: 0, text: '', focused: false }; // a half-typed guess survives screen refreshes
let repaint = null;
let color = COLORS[0][0];
let size = SIZES[1][1];

const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z]/g, '');
function close(a, b) {
  if (a === b) return true;
  if (b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  // one typo is fine for longer words
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length] <= 1;
}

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
  merge(local, remote) {
    const lr = local.round || 1;
    const rr = remote.round || 1;
    if (lr !== rr) return lr > rr ? local : remote;
    const phase = ORDER[local.phase] >= ORDER[remote.phase] ? local.phase : remote.phase;
    return {
      ...remote,
      phase,
      word: remote.word || local.word,
      // a cleared canvas (higher page) wins; otherwise keep every line from both phones
      page: Math.max(local.page || 0, remote.page || 0),
      strokes: (local.page || 0) !== (remote.page || 0)
        ? ((local.page || 0) > (remote.page || 0) ? local : remote).strokes || []
        : unionBy(local.strokes, remote.strokes, longer).slice(-MAX_STROKES),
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
      const from = st.p[st.p.length - 1] || null;
      const pts = d.p.filter((q) => Array.isArray(q) && q.length === 2).map(([x, y]) => [+x, +y]);
      st.p.push(...pts);
      repaint?.segment(from, pts, st.c, st.w);
    });
    ctx.on('dg-clear', (d) => {
      live = { round: d.r, strokes: [] };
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
      el.innerHTML = `${scoreline(ctx, s.score)}${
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
        ctx.set({ ...s, phase: 'draw', word, strokes: [], guesses: [], solved: false }, { card: true });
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

    const wrong = s.guesses.filter((g) => !g.ok);
    let top;
    if (s.phase === 'reveal') {
      top = `<p class="game-status">${s.solved ? `${guesserName} got it! 🎉` : 'Nobody got it 😅'} It was <strong>${esc(s.word)}</strong></p>`;
    } else if (iDraw) {
      top = `<p class="game-status">Draw: <strong>${esc(s.word)}</strong></p><p class="game-sub">${guesserName} is guessing. No letters or numbers allowed 😄</p>`;
    } else {
      top = `<p class="game-status">What is ${drawerName} drawing? 🤔</p>`;
    }

    el.innerHTML = `
      ${scoreline(ctx, s.score)}
      ${top}
      <div class="draw-wrap"><canvas class="draw-canvas" aria-label="Drawing"></canvas></div>
      ${
        iDraw && s.phase === 'draw'
          ? `<div class="swatches" role="group" aria-label="Colour">
               ${COLORS.map(([c, n]) => `<button type="button" class="swatch" data-c="${c}" style="background:${c}" aria-label="${n}" aria-pressed="${c === color}"></button>`).join('')}
             </div>
             <div class="btn-row">
               ${SIZES.map(([l, w]) => `<button type="button" class="btn" data-size="${w}" aria-pressed="${w === size}">${l}</button>`).join('')}
               <button type="button" class="btn btn--danger" id="clear">Clear</button>
             </div>`
          : ''
      }
      ${
        !iDraw && s.phase === 'draw'
          ? `<form class="gchat__form" id="guess-form">
               <label class="sr-only" for="dg-guess">Your guess</label>
               <input class="input" id="dg-guess" maxlength="40" placeholder="Type your guess…" autocomplete="off" enterkeyhint="send">
               <button class="btn btn--primary" type="submit">Guess</button>
             </form>`
          : ''
      }
      ${wrong.length ? `<p class="game-sub">Wrong guesses: ${wrong.slice(-8).map((g) => `<span class="dg-miss">${esc(g.text)}</span>`).join(' ')}</p>` : ''}
      <div class="btn-row">
        ${s.phase === 'draw' ? `<button class="btn" type="button" id="giveup">${iDraw ? 'Skip this word' : 'Give up 🏳️'}</button>` : ''}
        ${s.phase === 'reveal' ? `<button class="btn btn--primary" type="button" id="next">Next round: ${guesserName} draws</button>` : ''}
      </div>`;

    // ---- canvas ----
    const canvas = el.querySelector('canvas');
    const g = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    // Mine: what's saved plus anything drawn here that isn't saved yet.
    drawn.strokes = unionBy(s.strokes || [], drawn.strokes, longer);
    const allStrokes = () => unionBy(drawn.strokes, live.strokes, longer);
    const line = (pts, c, w, from) => {
      const W = canvas.width;
      const H = canvas.height;
      g.strokeStyle = c;
      g.fillStyle = c;
      g.lineWidth = Math.max(1, w * W);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const all = from ? [from, ...pts] : pts;
      if (!all.length) return;
      if (all.length === 1) {
        g.beginPath();
        g.arc(all[0][0] * W, all[0][1] * H, g.lineWidth / 2, 0, Math.PI * 2);
        g.fill();
        return;
      }
      g.beginPath();
      g.moveTo(all[0][0] * W, all[0][1] * H);
      for (let i = 1; i < all.length; i++) g.lineTo(all[i][0] * W, all[i][1] * H);
      g.stroke();
    };
    const all = () => {
      g.clearRect(0, 0, canvas.width, canvas.height);
      allStrokes().forEach((x) => line(x.p, x.c, x.w));
    };
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      all();
    };
    repaint = iDraw ? null : { all, segment: (from, pts, c, w) => line(pts, c, w, from) };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    if (iDraw && s.phase === 'draw') {
      const round = s.round;
      const save = () => {
        const cur = ctx.get();
        if (!cur || cur.round !== round || cur.phase !== 'draw') return;
        ctx.set({ ...cur, strokes: drawn.strokes.slice(-MAX_STROKES) });
      };
      let cur = null;
      let buffer = [];
      let lastSend = 0;
      const pos = (e) => {
        const r = canvas.getBoundingClientRect();
        return [+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4)];
      };
      const flush = () => {
        if (!cur || !buffer.length) return;
        ctx.send({ t: 'dg', r: s.round, id: cur.id, c: cur.c, w: cur.w, p: buffer });
        buffer = [];
        lastSend = Date.now();
      };
      canvas.classList.add('draw-canvas--live');
      canvas.addEventListener('pointerdown', (e) => {
        canvas.setPointerCapture(e.pointerId);
        clearTimeout(saveTimer);
        const p = pos(e);
        cur = { id: me + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), c: color, w: size, p: [p] };
        drawn.strokes.push(cur);
        line([p], cur.c, cur.w);
        buffer = [p];
        flush();
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!cur) return;
        const p = pos(e);
        const from = cur.p[cur.p.length - 1];
        cur.p.push(p);
        line([p], cur.c, cur.w, from);
        buffer.push(p);
        if (Date.now() - lastSend > SEND_EVERY_MS) flush();
      });
      const end = () => {
        if (!cur) return;
        flush();
        cur = null;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(save, SAVE_AFTER_MS); // saved for later too, in case they're not watching live
      };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);

      el.querySelector('.swatches').addEventListener('click', (e) => {
        const b = e.target.closest('[data-c]');
        if (!b) return;
        color = b.dataset.c;
        el.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      });
      el.querySelectorAll('[data-size]').forEach((b) =>
        b.addEventListener('click', () => {
          size = +b.dataset.size;
          el.querySelectorAll('[data-size]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        })
      );
      el.querySelector('#clear').addEventListener('click', () => {
        drawn = { round: s.round, page: (s.page || 0) + 1, strokes: [] };
        live = { round: s.round, strokes: [] };
        all();
        ctx.send({ t: 'dg-clear', r: s.round });
        const cur = ctx.get() || s;
        ctx.set({ ...cur, page: (cur.page || 0) + 1, strokes: [] });
      });
    }

    // ---- guessing ----
    const gi = el.querySelector('#dg-guess');
    if (gi) {
      if (draft.round === s.round) {
        gi.value = draft.text;
        if (draft.focused) gi.focus({ preventScroll: true });
      } else draft = { round: s.round, text: '', focused: false };
      gi.addEventListener('input', () => { draft.text = gi.value; });
      gi.addEventListener('focus', () => { draft.focused = true; });
      gi.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement?.id !== 'dg-guess') draft.focused = false; }, 0); });
    }
    el.querySelector('#guess-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const input = el.querySelector('#dg-guess');
      const text = input.value.trim().slice(0, 40);
      if (!text) return;
      draft.text = '';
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
        ctx.toast(`Not “${text}”, try again!`, { ms: 1800 });
      }
    });
    el.querySelector('#giveup')?.addEventListener('click', () => ctx.set({ ...(ctx.get() || s), phase: 'reveal', solved: false }));
    el.querySelector('#next')?.addEventListener('click', () => ctx.set(fresh(guesser, s.score, (s.round || 1) + 1)));

    return () => {
      ro.disconnect(); // a pending save still runs, so nothing drawn is lost
      repaint = null;
    };
  },
};
