// The Love tab: sealed "Open when…" letters, our bucket list and a date night spinner.
// Everything lives on your two phones and syncs straight between them, or through the mailbox when apart.
import * as store from './store.js';
import * as link from './link.js';
import * as push from './push.js';
import * as chat from './chat.js';
import { esc, toast, hearts, ago, ask } from './ui.js';
import { DATE_IDEAS } from './games/decks.js';

const OPEN_WHEN = ['you miss me', 'you can’t sleep', 'you’re sad', 'you need a smile', 'you’re stressed', 'it’s our anniversary'];
const MAX_LETTER = 1000;
const MAX_ITEM = 120;
const KEEP = 200;
const SPIN_MS = 900;
const PLACES = [['home', '🏠 Home'], ['out', '🌆 Out'], ['far', '📱 Apart']];

let api;
let view = null;
let place = 'home';
let idea = '';

const them = () => store.them();
const theirName = () => store.nameOf(them());
const uidOk = (id) => typeof id === 'string' && id.length > 0 && id.length <= 40;
const fmtDay = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/* ---------- sync ---------- */

export function init(appApi) {
  api = appApi;
  link.on('_open', () => {
    const s = store.get();
    const me = store.me();
    s.letters.filter((l) => l.from === me).forEach((l) => link.send({ t: 'letter', l }));
    s.letters.filter((l) => l.from !== me && l.openedAt).forEach((l) => link.send({ t: 'letter-open', id: l.id, at: l.openedAt }));
    if (s.bucket.length) link.send({ t: 'bucket', items: s.bucket });
  });
  link.on('letter', onLetter);
  link.on('letter-open', onLetterOpened);
  link.on('bucket', (d) => Array.isArray(d.items) && mergeBucket(d.items, true));
}

function onLetter({ l }) {
  if (!l || !uidOk(l.id) || l.from !== them()) return;
  const clean = {
    id: l.id,
    from: l.from,
    title: String(l.title || '').slice(0, 80),
    text: String(l.text || '').slice(0, MAX_LETTER),
    unlockAt: +l.unlockAt || 0,
    ts: +l.ts || Date.now(),
    del: !!l.del,
  };
  let isNew = false;
  store.update((s) => {
    const i = s.letters.findIndex((x) => x.id === clean.id);
    if (i < 0) {
      s.letters.push({ ...clean, openedAt: 0 });
      isNew = !clean.del;
    } else if (clean.ts > s.letters[i].ts) {
      s.letters[i] = { ...s.letters[i], ...clean };
    }
    s.letters = s.letters.slice(-KEEP);
  });
  if (isNew) toast(`💌 ${theirName()} left you a letter: “Open when ${clean.title}”`, { onClick: () => api.go('#/love') });
  repaint();
}

function onLetterOpened({ id, at }) {
  let opened = null;
  store.update((s) => {
    const l = s.letters.find((x) => x.id === id && x.from === store.me());
    if (l && !l.openedAt) {
      l.openedAt = +at || Date.now();
      opened = l;
    }
  });
  if (opened) toast(`💞 ${theirName()} opened your letter “Open when ${opened.title}”`);
  repaint();
}

// Each item keeps whichever version was changed last, so both lists end up the same.
function mergeBucket(items, fromThem) {
  const added = [];
  store.update((s) => {
    items.forEach((it) => {
      if (!it || !uidOk(it.id)) return;
      const clean = {
        id: it.id,
        text: String(it.text || '').slice(0, MAX_ITEM),
        by: it.by === 'a' ? 'a' : 'b',
        done: !!it.done,
        doneAt: +it.doneAt || 0,
        ts: +it.ts || 0,
        del: !!it.del,
      };
      const i = s.bucket.findIndex((x) => x.id === clean.id);
      if (i < 0) {
        s.bucket.push(clean);
        if (fromThem && !clean.del && !clean.done) added.push(clean);
      } else if (clean.ts > s.bucket[i].ts) {
        if (fromThem && clean.done && !s.bucket[i].done) toast(`🎉 ${theirName()} ticked off “${clean.text}”`);
        s.bucket[i] = clean;
      }
    });
    s.bucket = s.bucket.slice(-KEEP);
  });
  if (added.length === 1) toast(`✨ ${theirName()} added to our bucket list: “${added[0].text}”`, { onClick: () => api.go('#/love') });
  else if (added.length > 1) toast(`✨ ${theirName()} added ${added.length} things to our bucket list`);
  repaint();
}

function saveItem(item) {
  mergeBucket([item], false);
  link.send({ t: 'bucket', items: [item] });
}

// Redraw if the Love tab is on screen, unless someone is typing there.
function repaint() {
  if (!view?.isConnected || api.route() !== 'love') return;
  const el = document.activeElement;
  if (el && view.contains(el) && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.value) return;
  render(view);
}

/* ---------- screen ---------- */

function letterRow(l, mine) {
  const now = Date.now();
  const locked = !mine && l.unlockAt > now;
  const icon = mine ? (l.openedAt ? '💞' : '✉️') : l.openedAt ? '💌' : locked ? '🔒' : '💝';
  const sub = mine
    ? l.openedAt ? `Opened ${ago(l.openedAt)}` : `Sealed${l.unlockAt > now ? ` · opens ${fmtDay(l.unlockAt)}` : ''} · not opened yet`
    : l.openedAt ? `Opened ${ago(l.openedAt)} · tap to read again` : locked ? `Opens on ${fmtDay(l.unlockAt)} — no peeking 🙈` : 'Sealed · tap to open';
  const body = `<span class="nest-item__icon" aria-hidden="true">${icon}</span>
    <span class="nest-item__text"><strong>Open when ${esc(l.title)}</strong><small>${sub}</small></span>`;
  if (mine) {
    return `<li class="nest-item">${body}${l.openedAt ? '' : `<button class="btn btn--ghost" type="button" data-take="${esc(l.id)}">Take back</button>`}</li>`;
  }
  return `<li><button class="nest-item nest-item--button" type="button" data-letter="${esc(l.id)}">${body}</button></li>`;
}

function bucketRow(it) {
  const who = it.by === store.me() ? 'you' : esc(theirName());
  const sub = it.done ? `Done ${ago(it.doneAt)} 🎉` : `Added by ${who}`;
  return `
    <li class="nest-item ${it.done ? 'nest-item--done' : ''}">
      <label class="check">
        <input type="checkbox" data-done="${esc(it.id)}" ${it.done ? 'checked' : ''}>
        <span class="nest-item__text"><span>${esc(it.text)}</span><small>${sub}</small></span>
      </label>
      <button class="btn btn--ghost btn--icon" type="button" data-remove="${esc(it.id)}" aria-label="Remove “${esc(it.text)}”">✕</button>
    </li>`;
}

export function render(el) {
  view = el;
  const s = store.get();
  const me = store.me();
  const name = esc(theirName());
  const forMe = s.letters.filter((l) => l.from !== me && !l.del).reverse();
  const fromMe = s.letters.filter((l) => l.from === me && !l.del).reverse();
  const items = s.bucket.filter((x) => !x.del);
  const todo = items.filter((x) => !x.done).sort((a, b) => b.ts - a.ts);
  const done = items.filter((x) => x.done).sort((a, b) => b.doneAt - a.doneAt);

  el.innerHTML = `
    <section class="group">
      <h2 class="group__title">“Open when…” letters</h2>
      <div class="card">
      ${forMe.length ? `<ul class="nest-list">${forMe.map((l) => letterRow(l, false)).join('')}</ul>` : `<p class="card__hint">No letters from ${name} yet. Write one first — maybe they’ll write back 😉</p>`}
      <button class="btn btn--primary btn--block" type="button" id="write">✍️ Write a letter for ${name}</button>
      ${fromMe.length ? `
      <details class="more">
        <summary>Letters you wrote (${fromMe.length})</summary>
        <ul class="nest-list">${fromMe.map((l) => letterRow(l, true)).join('')}</ul>
      </details>` : ''}
      </div>
      <p class="group__foot">Sealed letters for the right moment. ${name} can’t read them until they tap to open, and you’ll know when they do.</p>
    </section>

    <section class="group">
      <h2 class="group__title">Date night idea</h2>
      <div class="card">
      <div class="segmented" role="radiogroup" aria-label="Where">
        ${PLACES.map(([k, label]) => `<label><input type="radio" name="place" value="${k}" ${k === place ? 'checked' : ''}><span>${label}</span></label>`).join('')}
      </div>
      <p class="prompt-card prompt-card--small" id="idea" aria-live="polite">${idea ? esc(idea) : 'Tap spin and let fate plan your date ✨'}</p>
      <button class="btn btn--primary btn--block" type="button" id="spin">🎲 Spin</button>
      <div class="btn-row">
        <button class="btn" type="button" id="send-idea" ${idea ? '' : 'disabled'}>💬 Send to ${name}</button>
        <button class="btn" type="button" id="keep-idea" ${idea ? '' : 'disabled'}>＋ Bucket list</button>
      </div>
      </div>
    </section>

    <section class="group">
      <h2 class="group__title">Our bucket list</h2>
      <div class="card">
      <p class="card__hint">${items.length ? `${done.length} of ${items.length} done${done.length && done.length === items.length ? ' — dream bigger! 🌟' : ''}` : 'Things you want to do together, big or small.'}</p>
      <form class="chat__form" id="bucket-form">
        <label class="sr-only" for="bucket-text">Something to do together</label>
        <input class="input" id="bucket-text" maxlength="${MAX_ITEM}" autocomplete="off" placeholder="Something to do together…" required>
        <button class="btn btn--primary" type="submit">Add</button>
      </form>
      ${todo.length || done.length ? `<ul class="nest-list">${todo.concat(done).map(bucketRow).join('')}</ul>` : ''}
      </div>
    </section>`;

  el.querySelector('#write').addEventListener('click', writeLetter);
  el.querySelectorAll('[data-letter]').forEach((b) => b.addEventListener('click', () => readLetter(b.dataset.letter)));
  el.querySelectorAll('[data-take]').forEach((b) => b.addEventListener('click', () => takeBack(b.dataset.take)));

  el.querySelectorAll('input[name="place"]').forEach((r) => r.addEventListener('change', () => { place = r.value; }));
  el.querySelector('#spin').addEventListener('click', spin);
  el.querySelector('#send-idea').addEventListener('click', () => {
    if (!idea) return;
    chat.sendText(`🎲 Date idea: ${idea} — want to? 💕`);
    toast(`💬 Sent to ${theirName()}`);
  });
  el.querySelector('#keep-idea').addEventListener('click', () => {
    if (!idea) return;
    addItem(idea);
    toast('✨ Added to our bucket list');
  });

  el.querySelector('#bucket-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = el.querySelector('#bucket-text');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    addItem(text);
  });
  el.querySelectorAll('[data-done]').forEach((c) =>
    c.addEventListener('change', () => {
      const it = store.get().bucket.find((x) => x.id === c.dataset.done);
      if (!it) return;
      saveItem({ ...it, done: c.checked, doneAt: c.checked ? Date.now() : 0, ts: Date.now() });
      if (c.checked) {
        hearts('🎉', 14);
        push.notifyPartner({ title: `🎉 ${store.nameOf(store.me())}`, body: `ticked off “${it.text}” on our bucket list`, path: '#/love' });
      }
    })
  );
  el.querySelectorAll('[data-remove]').forEach((b) =>
    b.addEventListener('click', async () => {
      const it = store.get().bucket.find((x) => x.id === b.dataset.remove);
      if (!it) return;
      const ok = await ask({
        title: 'Remove from our list?',
        text: `“${it.text}” will be removed on both phones.`,
        actions: [{ label: 'Remove', value: true, style: 'danger' }, { label: 'Keep it', value: false, style: 'ghost' }],
      });
      if (ok) saveItem({ ...it, del: true, ts: Date.now() });
    })
  );

  return () => { view = null; };
}

function addItem(text) {
  saveItem({ id: store.uid(), text: text.slice(0, MAX_ITEM), by: store.me(), done: false, doneAt: 0, ts: Date.now(), del: false });
}

function spin() {
  const list = DATE_IDEAS[place] || DATE_IDEAS.home;
  const out = view.querySelector('#idea');
  const pick = () => {
    let next;
    do next = list[Math.floor(Math.random() * list.length)];
    while (list.length > 1 && next === idea);
    return next;
  };
  const finish = () => {
    idea = pick();
    render(view);
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
  const started = Date.now();
  const roll = setInterval(() => {
    if (!out.isConnected) return clearInterval(roll);
    out.textContent = list[Math.floor(Math.random() * list.length)];
    if (Date.now() - started > SPIN_MS) {
      clearInterval(roll);
      finish();
    }
  }, 80);
}

/* ---------- letters ---------- */

function sheet(html) {
  const d = document.createElement('dialog');
  d.className = 'sheet';
  d.innerHTML = html;
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d);
  d.showModal();
  return d;
}

function writeLetter() {
  const name = esc(theirName());
  const d = sheet(`
    <form class="stack" id="letter-form">
      <h2 class="sheet__title">✍️ A letter for ${name}</h2>
      <label class="field">
        <span class="field__label">Open when…</span>
        <select class="input" name="when">
          ${OPEN_WHEN.map((w) => `<option>${esc(w)}</option>`).join('')}
          <option value="">something else…</option>
        </select>
      </label>
      <label class="field" id="custom-when" hidden>
        <span class="field__label">Open when…</span>
        <input class="input" name="custom" maxlength="60" placeholder="you finish your exams" autocomplete="off">
      </label>
      <label class="field">
        <span class="field__label">Your letter</span>
        <textarea class="input" name="text" rows="6" maxlength="${MAX_LETTER}" required placeholder="My love…"></textarea>
      </label>
      <label class="field">
        <span class="field__label">Don’t open before (optional)</span>
        <input class="input" type="date" name="date">
      </label>
      <div class="sheet__actions">
        <button class="btn btn--primary btn--block" type="submit">Seal and send 💌</button>
        <button class="btn btn--ghost btn--block" type="button" id="cancel">Cancel</button>
      </div>
    </form>`);
  const form = d.querySelector('form');
  const custom = d.querySelector('#custom-when');
  form.when.addEventListener('change', () => {
    custom.hidden = form.when.value !== '';
    form.custom.required = !custom.hidden;
  });
  d.querySelector('#cancel').addEventListener('click', () => d.close());
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = (form.when.value || form.custom.value).trim().replace(/^open when\s*/i, '');
    const text = form.text.value.trim();
    if (!title || !text) return;
    const [y, m, day] = (form.date.value || '').split('-').map(Number);
    const unlockAt = y ? new Date(y, m - 1, day).getTime() : 0;
    const l = { id: store.uid(), from: store.me(), title, text, unlockAt, ts: Date.now(), openedAt: 0, del: false };
    store.update((s) => { s.letters.push(l); s.letters = s.letters.slice(-KEEP); });
    link.send({ t: 'letter', l });
    push.notifyPartner({ title: `💌 ${store.nameOf(store.me())}`, body: `left you a sealed letter: “Open when ${title}”`, path: '#/love' });
    d.close();
    hearts('💌', 10);
    toast(`💌 Sealed and sent to ${theirName()}`);
    repaint();
  });
}

function readLetter(id) {
  const l = store.get().letters.find((x) => x.id === id);
  if (!l) return;
  if (l.unlockAt > Date.now() && !l.openedAt) {
    toast(`🔒 This one opens on ${fmtDay(l.unlockAt)}. No peeking! 🙈`);
    return;
  }
  if (!l.openedAt) {
    const at = Date.now();
    store.update((s) => { const x = s.letters.find((y) => y.id === id); if (x) x.openedAt = at; });
    link.send({ t: 'letter-open', id, at });
    hearts('💕', 16);
  }
  const d = sheet(`
    <h2 class="sheet__title">💌 Open when ${esc(l.title)}</h2>
    <p class="letter">${esc(l.text)}</p>
    <p class="letter__sign">— ${esc(store.emojiOf(l.from))} ${esc(store.nameOf(l.from))}</p>
    <div class="sheet__actions"><button class="btn btn--primary btn--block" type="button">Close</button></div>`);
  d.querySelector('button').addEventListener('click', () => d.close());
  d.addEventListener('close', repaint);
}

async function takeBack(id) {
  const l = store.get().letters.find((x) => x.id === id);
  if (!l || l.openedAt) return;
  const ok = await ask({
    title: 'Take this letter back?',
    text: `“Open when ${l.title}” will disappear from ${theirName()}’s phone too.`,
    actions: [{ label: 'Take it back', value: true, style: 'danger' }, { label: 'Keep it', value: false, style: 'ghost' }],
  });
  if (!ok) return;
  const gone = { ...l, del: true, text: '', ts: Date.now() };
  store.update((s) => { const i = s.letters.findIndex((x) => x.id === id); if (i >= 0) s.letters[i] = gone; });
  link.send({ t: 'letter', l: gone });
  repaint();
}
