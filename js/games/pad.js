// The drawing pad for Draw & Guess and Draw Together: smooth lines, colours, brush sizes, rubber, undo.
// A line is { id, c, w, p: [[x, y], ...] } with points from 0 to 1, so it fits any screen.
export const COLORS = [['#3a1b29', 'dark'], ['#c72c66', 'raspberry'], ['#ff8fb1', 'pink'], ['#e8901c', 'orange'], ['#ffd23f', 'yellow'], ['#3bb273', 'green'], ['#3a86ff', 'blue'], ['#8f4ff0', 'purple']];
const RUBBER = '#ffffff';
const SIZES = [['Thin', 0.008], ['Medium', 0.018], ['Thick', 0.04]];
const SEND_EVERY_MS = 40;
const MIN_STEP = 0.004; // skip points this close together: lighter to send, just as smooth

let color = COLORS[1][0];
let size = SIZES[1][1];

export const cleanPoints = (p) => p.filter((q) => Array.isArray(q) && q.length === 2).map(([x, y]) => [+x, +y]);

export const tools = () => `
  <div class="pad-tools">
    <div class="pad-colors" role="group" aria-label="Colour">
      ${COLORS.map(([c, n]) => `<button type="button" class="swatch" data-c="${c}" style="background:${c}" aria-label="${n}" aria-pressed="${c === color}"></button>`).join('')}
    </div>
    <div class="pad-row">
      ${SIZES.map(([l, w], i) => `<button type="button" class="pad-btn" data-size="${w}" aria-label="${l} brush" aria-pressed="${w === size}"><i style="--d:${[6, 12, 20][i]}px"></i></button>`).join('')}
      <button type="button" class="pad-btn" data-c="${RUBBER}" aria-label="Rubber" aria-pressed="${color === RUBBER}">🧽</button>
      <span class="pad-gap"></span>
      <button type="button" class="pad-btn pad-btn--text" data-undo>Undo</button>
      <button type="button" class="pad-btn pad-btn--text" data-clear>Clear</button>
    </div>
  </div>`;

// lines(): every line to show. Returns { all, segment, destroy }.
export function board(canvas, lines) {
  const g = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const X = (q) => q[0] * canvas.width;
  const Y = (q) => q[1] * canvas.height;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

  // Draw a line from point number `from` on. Curves run through the midpoints, so corners come out round.
  const segment = (st, from = 0, last = false) => {
    const p = st.p;
    if (!p.length) return;
    g.strokeStyle = g.fillStyle = st.c;
    g.lineWidth = Math.max(1, st.w * canvas.width);
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    if (p.length === 1) {
      g.arc(X(p[0]), Y(p[0]), g.lineWidth / 2, 0, Math.PI * 2);
      g.fill();
      return;
    }
    const i0 = Math.max(1, from);
    const start = i0 === 1 ? p[0] : mid(p[i0 - 2], p[i0 - 1]);
    g.moveTo(X(start), Y(start));
    for (let i = i0; i < p.length; i++) {
      const m = mid(p[i - 1], p[i]);
      g.quadraticCurveTo(X(p[i - 1]), Y(p[i - 1]), X(m), Y(m));
    }
    if (last) g.lineTo(X(p[p.length - 1]), Y(p[p.length - 1]));
    g.stroke();
  };
  const all = () => {
    g.clearRect(0, 0, canvas.width, canvas.height);
    lines().forEach((st) => segment(st, 0, true));
  };
  const resize = () => {
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h || (canvas.width === w && canvas.height === h)) return;
    canvas.width = w;
    canvas.height = h;
    all();
  };
  resize();
  all();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  return { all, segment, destroy: () => ro.disconnect() };
}

// Let a finger draw. start(line) when a line begins, send(line, points) a few times a second, end(line).
export function drawable(canvas, pad, me, { start, send, end }) {
  let cur = null;
  let buffer = [];
  let lastSend = 0;
  canvas.classList.add('draw-canvas--live');
  const pos = (e, r) => [+((e.clientX - r.left) / r.width).toFixed(3), +((e.clientY - r.top) / r.height).toFixed(3)];
  const flush = () => {
    if (!cur || !buffer.length) return;
    send(cur, buffer);
    buffer = [];
    lastSend = Date.now();
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (cur || e.button > 0) return; // a second finger or a palm doesn't start another line
    try { canvas.setPointerCapture(e.pointerId); } catch { /* fine without it */ }
    const p = pos(e, canvas.getBoundingClientRect());
    cur = { id: me + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), c: color, w: color === RUBBER ? size * 2 : size, p: [p], ptr: e.pointerId };
    const line = { id: cur.id, c: cur.c, w: cur.w, p: cur.p };
    cur.line = line;
    start(line);
    pad.segment(line);
    buffer = [p];
    flush();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!cur || e.pointerId !== cur.ptr) return;
    const r = canvas.getBoundingClientRect();
    const from = cur.p.length;
    const events = e.getCoalescedEvents?.() || [];
    for (const ev of events.length ? events : [e]) {
      const q = pos(ev, r);
      const l = cur.p[cur.p.length - 1];
      if (Math.hypot(q[0] - l[0], q[1] - l[1]) < MIN_STEP) continue;
      cur.p.push(q);
      buffer.push(q);
    }
    if (cur.p.length === from) return;
    pad.segment(cur.line, from);
    if (Date.now() - lastSend > SEND_EVERY_MS) flush();
  });
  const stop = (e) => {
    if (!cur || e.pointerId !== cur.ptr) return;
    flush();
    pad.segment(cur.line, cur.p.length - 1, true);
    const line = cur.line;
    cur = null;
    end(line);
  };
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
}

export function wireTools(el, { undo, clear }) {
  el.querySelector('.pad-tools').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.c) color = b.dataset.c;
    else if (b.dataset.size) size = +b.dataset.size;
    else if ('undo' in b.dataset) return undo();
    else if ('clear' in b.dataset) return clear();
    el.querySelectorAll('.pad-tools [data-c]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.c === color)));
    el.querySelectorAll('.pad-tools [data-size]').forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.size === size)));
  });
}
