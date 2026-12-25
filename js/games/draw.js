// Draw together on one shared canvas, live.
import { DRAW_IDEAS } from './decks.js';
import { pick } from './shared.js';
import * as pad from './pad.js';

let strokes = []; // both of your lines, oldest first
let repaint = null;
let lastNotice = 0;

export default {
  id: 'draw',
  title: 'Draw Together',
  emoji: '🎨',
  blurb: 'One canvas, two artists',
  live: true,
  init(ctx) {
    ctx.on('draw', (d) => {
      if (!Array.isArray(d.p) || !d.id) return;
      let st = strokes.find((x) => x.id === d.id);
      if (!st) strokes.push((st = { id: String(d.id), c: String(d.c), w: +d.w || 0.01, p: [] }));
      const from = st.p.length;
      st.p.push(...pad.cleanPoints(d.p));
      if (repaint) repaint.segment(st, from);
      else if (Date.now() - lastNotice > 60000) {
        lastNotice = Date.now();
        ctx.toast(`🎨 ${ctx.name(ctx.them())} is drawing. Come see!`);
      }
    });
    ctx.on('draw-clear', () => {
      strokes = [];
      repaint?.all();
    });
    ctx.on('draw-undo', (d) => {
      strokes = strokes.filter((x) => x.id !== d.id);
      repaint?.all();
    });
    ctx.on('draw-sync', (d) => {
      if (!strokes.length && Array.isArray(d.strokes)) {
        strokes = d.strokes.slice(-400);
        repaint?.all();
      }
    });
    ctx.on('draw-guess', () => {
      ctx.toast(`🎨 ${ctx.name(ctx.them())} is drawing something secret. Guess it in the chat!`);
    });
    ctx.on('_open', () => {
      if (strokes.length) ctx.send({ t: 'draw-sync', strokes: strokes.slice(-400) });
    });
  },
  render(el, ctx) {
    const me = ctx.me();
    el.innerHTML = `
      <div class="draw-wrap"><canvas class="draw-canvas" aria-label="Drawing canvas"></canvas></div>
      ${pad.tools()}
      <button type="button" class="game-quit" id="idea">🎲 Give me something secret to draw</button>
      <p class="game-sub" id="idea-text"></p>`;

    const canvas = el.querySelector('canvas');
    repaint = pad.board(canvas, () => strokes);
    const sheet = repaint;
    pad.drawable(canvas, sheet, me, {
      start: (line) => strokes.push(line),
      send: (line, p) => ctx.send({ t: 'draw', id: line.id, c: line.c, w: line.w, p }),
      end: () => {},
    });
    let wiped = null;
    pad.wireTools(el, {
      undo() {
        if (wiped) { // straight after Clear, Undo brings the drawing back on both phones
          strokes = wiped;
          wiped = null;
          sheet.all();
          ctx.send({ t: 'draw-sync', strokes: strokes.slice(-400) });
          return ctx.sound('undo');
        }
        const i = strokes.map((x) => x.id[0]).lastIndexOf(me); // only your own lines
        if (i < 0) return;
        const [gone] = strokes.splice(i, 1);
        sheet.all();
        ctx.sound('undo');
        ctx.send({ t: 'draw-undo', id: gone.id });
      },
      clear() {
        if (!strokes.length) return;
        wiped = strokes;
        strokes = [];
        sheet.all();
        ctx.send({ t: 'draw-clear' });
        ctx.toast('Cleared. Tap Undo to bring it back', { ms: 2500 });
      },
    });
    canvas.addEventListener('pointerdown', () => { wiped = null; });
    el.querySelector('#idea').addEventListener('click', () => {
      el.querySelector('#idea-text').textContent = `🤫 Draw: ${DRAW_IDEAS[pick(DRAW_IDEAS)]}. ${ctx.name(ctx.them())} guesses in the chat.`;
      ctx.send({ t: 'draw-guess' });
    });

    return () => {
      sheet.destroy();
      repaint = null;
    };
  },
};
