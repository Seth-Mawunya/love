// Draw together on one shared canvas, live.
import { DRAW_IDEAS } from './decks.js';
import { pick } from './shared.js';

const COLORS = [['#3a1b29', 'dark'], ['#c72c66', 'raspberry'], ['#ff8fb1', 'pink'], ['#e8901c', 'orange'], ['#ffd23f', 'yellow'], ['#3bb273', 'green'], ['#3a86ff', 'blue'], ['#8f4ff0', 'purple'], ['#ffffff', 'eraser white']];
const SIZES = [['S', 0.008], ['M', 0.018], ['L', 0.04]];
const SEND_EVERY_MS = 40;

let strokes = []; // { id, c, w, p: [[x, y], ...] } in 0..1 coordinates
let repaint = null;
let lastNotice = 0;

function addPoints(id, c, w, pts) {
  let s = strokes.find((x) => x.id === id);
  if (!s) {
    s = { id, c, w, p: [] };
    strokes.push(s);
  }
  const from = s.p.length ? s.p[s.p.length - 1] : null;
  s.p.push(...pts);
  return from;
}

export default {
  id: 'draw',
  title: 'Draw Together',
  emoji: '🎨',
  blurb: 'One canvas, two artists',
  live: true,
  init(ctx) {
    ctx.on('draw', (d) => {
      if (!Array.isArray(d.p) || !d.id) return;
      const pts = d.p.filter((q) => Array.isArray(q) && q.length === 2).map(([x, y]) => [+x, +y]);
      const from = addPoints(String(d.id), String(d.c), +d.w || 0.01, pts);
      if (repaint) repaint.segment(from, pts, String(d.c), +d.w || 0.01);
      else if (Date.now() - lastNotice > 60000) {
        lastNotice = Date.now();
        ctx.toast(`🎨 ${ctx.name(ctx.them())} is drawing — come see!`);
      }
    });
    ctx.on('draw-clear', () => {
      strokes = [];
      repaint?.all();
    });
    ctx.on('draw-sync', (d) => {
      if (!strokes.length && Array.isArray(d.strokes)) {
        strokes = d.strokes.slice(-400);
        repaint?.all();
      }
    });
    ctx.on('draw-guess', () => {
      ctx.toast(`🎨 ${ctx.name(ctx.them())} is drawing something secret — guess it in the chat!`);
    });
    ctx.on('_open', () => {
      if (strokes.length) ctx.send({ t: 'draw-sync', strokes: strokes.slice(-400) });
    });
  },
  render(el, ctx) {
    let color = COLORS[1][0];
    let size = SIZES[1][1];
    el.innerHTML = `
      <div class="draw-wrap"><canvas class="draw-canvas" aria-label="Drawing canvas"></canvas></div>
      <div class="swatches" role="group" aria-label="Colour">
        ${COLORS.map(([c, n]) => `<button type="button" class="swatch" data-c="${c}" style="background:${c}" aria-label="${n}" aria-pressed="${c === color}"></button>`).join('')}
      </div>
      <div class="btn-row">
        ${SIZES.map(([l, w]) => `<button type="button" class="btn" data-w="${w}" aria-pressed="${w === size}">${l}</button>`).join('')}
        <button type="button" class="btn btn--danger" id="clear">Clear</button>
      </div>
      <button type="button" class="btn btn--ghost btn--block" id="idea">🎲 Give me something secret to draw</button>
      <p class="game-sub" id="idea-text"></p>`;

    const canvas = el.querySelector('canvas');
    const g = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;

    const line = (pts, c, w, from) => {
      const W = canvas.width;
      const H = canvas.height;
      g.strokeStyle = c;
      g.fillStyle = c;
      g.lineWidth = Math.max(1, w * W);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      const all = from ? [from, ...pts] : pts;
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
      strokes.forEach((s) => line(s.p, s.c, s.w));
    };

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      all();
    };

    repaint = { all, segment: (from, pts, c, w) => line(pts, c, w, from) };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // drawing
    let cur = null;
    let buffer = [];
    let lastSend = 0;
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return [+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4)];
    };
    const flush = () => {
      if (!cur || !buffer.length) return;
      ctx.send({ t: 'draw', id: cur.id, c: cur.c, w: cur.w, p: buffer });
      buffer = [];
      lastSend = Date.now();
    };

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      const p = pos(e);
      cur = { id: ctx.me() + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), c: color, w: size };
      addPoints(cur.id, cur.c, cur.w, [p]);
      line([p], cur.c, cur.w);
      buffer = [p];
      flush();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!cur) return;
      const p = pos(e);
      const from = addPoints(cur.id, cur.c, cur.w, [p]);
      line([p], cur.c, cur.w, from);
      buffer.push(p);
      if (Date.now() - lastSend > SEND_EVERY_MS) flush();
    });
    const end = () => {
      flush();
      cur = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    el.querySelector('.swatches').addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      color = b.dataset.c;
      el.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    el.querySelectorAll('[data-w]').forEach((b) =>
      b.addEventListener('click', () => {
        size = +b.dataset.w;
        el.querySelectorAll('[data-w]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      })
    );
    el.querySelector('#clear').addEventListener('click', () => {
      strokes = [];
      all();
      ctx.send({ t: 'draw-clear' });
    });
    el.querySelector('#idea').addEventListener('click', () => {
      el.querySelector('#idea-text').textContent = `🤫 Draw: ${DRAW_IDEAS[pick(DRAW_IDEAS)]} — ${ctx.name(ctx.them())} guesses in the chat.`;
      ctx.send({ t: 'draw-guess' });
    });

    return () => {
      ro.disconnect();
      repaint = null;
    };
  },
};
