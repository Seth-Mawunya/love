// ✅ Tasks: things to get done, for yourself or given to each other. Ticking one off earns love points 💗.
// Both of you see both lists. Whoever wrote a task can change or remove it; only the person it's for can
// tick it off. Those are two separate parts with their own times (ts and dts), so changing a task and
// ticking it off at the same moment on two phones never undoes the other.
//
// A task: { id, title, by, for, pts, due: 'YYYY-MM-DD' | '', rep: '' | 'daily', ts, del,
//           doneAt, doneDay, got, n, dts }
//   got  the points it earned (taken back if it's unticked), n  how many times it was ticked or unticked
import * as store from './store.js';
import * as link from './link.js';
import * as push from './push.js';
import * as chat from './chat.js';
import * as points from './points.js';
import * as sfx from './sound.js';
import { dayKey } from './love.js';
import { esc, toast, hearts, ago, ask } from './ui.js';

const MAX_TITLE = 120;
const KEEP = 300;
const SIZES = [[5, 'Quick'], [10, 'Medium'], [20, 'Big']];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

let api;
let view = null; // the Tasks screen, while it's open
let whose = 'me'; // which list is showing: 'me' | 'them'

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const theirName = () => store.nameOf(store.them());
const all = () => (store.get().tasks || []).filter((t) => !t.del);
const find = (id) => all().find((t) => t.id === id);

// An everyday task starts fresh each morning.
const isDone = (t) => (t.rep === 'daily' ? t.doneDay === dayKey() : t.doneAt > 0);
const doneToday = (t) => isDone(t) && dayKey(new Date(t.doneAt)) === dayKey();
const isLate = (t) => !isDone(t) && !!t.due && t.due < dayKey();
const isLater = (t) => !!t.due && t.due > dayKey();

/* ---------- sync ---------- */

export function init(appApi) {
  api = appApi;
  link.on('_open', () => {
    const list = store.get().tasks || [];
    if (list.length) link.send({ t: 'task', items: list });
  });
  link.on('task', (d) => Array.isArray(d.items) && merge(d.items, true));
  chat.setTasks({ card, give: () => edit(null, 'them'), open });
}

function clean(x) {
  if (!x || typeof x.id !== 'string' || !/^[a-z0-9]{6,18}$/.test(x.id) || !/^[ab]$/.test(x.for) || !/^[ab]$/.test(x.by)) return null;
  const pts = Math.round(+x.pts || 0);
  return {
    id: x.id,
    title: String(x.title || '').slice(0, MAX_TITLE),
    by: x.by,
    for: x.for,
    pts: SIZES.some(([p]) => p === pts) ? pts : SIZES[0][0],
    due: DAY_RE.test(x.due) ? x.due : '',
    rep: x.rep === 'daily' ? 'daily' : '',
    ts: +x.ts || 0,
    del: !!x.del,
    doneAt: +x.doneAt || 0,
    doneDay: DAY_RE.test(x.doneDay) ? x.doneDay : '',
    got: Math.max(0, Math.min(50, Math.round(+x.got || 0))),
    n: Math.max(0, Math.round(+x.n || 0)),
    dts: +x.dts || 0,
  };
}

const donePart = ({ doneAt, doneDay, got, n, dts }) => ({ doneAt, doneDay, got, n, dts });

function merge(items, fromThem) {
  const me = store.me();
  const given = [];
  const ticked = [];
  let changed = false;
  const got = items.map(clean).filter(Boolean);
  const have = new Map((store.get().tasks || []).map((t) => [t.id, t]));
  const next = new Map(have);
  for (const x of got) {
    const mine = next.get(x.id);
    if (!mine) {
      next.set(x.id, x);
      changed = true;
      if (fromThem && !x.del && !isDone(x) && x.for === me && x.by !== me) given.push(x);
      continue;
    }
    const wasDone = isDone(mine);
    const t = {
      ...(x.ts > mine.ts ? x : mine),
      ...donePart(x.dts > mine.dts ? x : mine),
    };
    if (x.ts <= mine.ts && x.dts <= mine.dts) continue;
    next.set(x.id, t);
    changed = true;
    if (fromThem && !t.del && t.by === me && t.for !== me && !wasDone && isDone(t)) ticked.push(t);
  }
  if (!changed) return;
  let list = [...next.values()];
  if (list.length > KEEP) {
    // Make room by letting go of the oldest finished or removed ones, never something still to do.
    const old = list.filter((t) => t.del || (t.doneAt && !t.rep)).sort((a, b) => a.ts - b.ts).slice(0, list.length - KEEP);
    const drop = new Set(old.map((t) => t.id));
    list = list.filter((t) => !drop.has(t.id));
  }
  store.update((s) => { s.tasks = list; });
  if (given.length) {
    sfx.play('receive');
    toast(given.length === 1 ? `📝 ${theirName()} gave you a task: “${given[0].title}” · +${given[0].pts} 💗` : `📝 ${theirName()} gave you ${given.length} tasks`, { onClick: () => open() });
  }
  if (ticked.length) {
    hearts('🎉', 14);
    sfx.play('right');
    toast(ticked.length === 1 ? `✅ ${theirName()} did “${ticked[0].title}” · +${ticked[0].got} 💗` : `✅ ${theirName()} did ${ticked.length} of the tasks you gave`, { onClick: () => open(ticked[0].id) });
  }
  repaint();
}

function save(t) {
  merge([t], false);
  link.send({ t: 'task', items: [t] });
}

// Open the Tasks screen on the list this task is in.
const open = (id) => {
  const t = id ? find(id) : null;
  whose = t && t.for !== store.me() ? 'them' : 'me';
  api.go('#/tasks');
};

/* ---------- ticking off ---------- */

function tick(id, on) {
  const t = find(id);
  if (!t || t.for !== store.me() || isDone(t) === on) return;
  const now = Date.now();
  const n = t.n + 1;
  // Each tick (and untick) is its own entry in the love points, so both phones add up the same.
  points.award(`${t.id}-${n}`, t.for, on ? t.pts : -t.got);
  save({ ...t, doneAt: on ? now : 0, doneDay: on ? dayKey() : '', got: on ? t.pts : 0, n, dts: Math.max(now, t.dts + 1) });
  if (!on) return;
  hearts('💗', 12);
  sfx.play('right');
  toast(`✅ Done! +${t.pts} 💗`);
  if (t.by !== t.for) push.notifyPartner({ title: `✅ ${store.nameOf(store.me())}`, body: push.preview(`did “${t.title}”`), path: '#/tasks' });
}

/* ---------- adding and changing ---------- */

const seg = (name, options, value) => `
  <div class="segmented" role="radiogroup">
    ${options.map(([v, label]) => `<label><input type="radio" name="${name}" value="${v}" ${String(v) === String(value) ? 'checked' : ''}><span>${label}</span></label>`).join('')}
  </div>`;

async function edit(id, forWhom = 'me') {
  const me = store.me();
  const t = id ? find(id) : null;
  if (id && (!t || t.by !== me)) return;
  const them = store.them();
  const got = await api.editSheet({
    title: t ? 'Change task' : 'New task',
    body: `
      <label class="field">
        <span class="field__label">What needs doing?</span>
        <input class="input" name="title" value="${esc(t?.title || '')}" maxlength="${MAX_TITLE}" autocomplete="off" placeholder="Finish the assignment" required>
      </label>
      ${t ? '' : `<div class="field"><span class="field__label">Who is it for?</span>${seg('for', [[me, 'Me'], [them, esc(store.nameOf(them))]], forWhom === 'them' ? them : me)}</div>`}
      <div class="field"><span class="field__label">How big is it?</span>${seg('pts', SIZES.map(([p, l]) => [p, `${l} +${p}`]), t?.pts || 5)}</div>
      <div class="field"><span class="field__label">How often?</span>${seg('rep', [['', 'Once'], ['daily', 'Every day']], t?.rep || '')}</div>
      <label class="field" data-due>
        <span class="field__label">Do it by (you can leave this empty)</span>
        <input class="input" type="date" name="due" value="${esc(t?.due || '')}">
      </label>
      ${t ? '<button type="button" class="btn btn--danger btn--block" data-remove>Remove task</button>' : ''}`,
    onOpen(d) {
      const due = d.querySelector('[data-due]');
      const sync = () => { due.hidden = d.querySelector('input[name="rep"]:checked').value === 'daily'; };
      d.querySelectorAll('input[name="rep"]').forEach((r) => r.addEventListener('change', sync));
      sync();
      d.querySelector('[data-remove]')?.addEventListener('click', async () => {
        d.close();
        const ok = await ask({
          title: 'Remove this task?',
          text: `“${t.title}” goes away on both phones. Points already earned stay.`,
          actions: [{ label: 'Remove', value: true, style: 'danger' }, { label: 'Keep it', value: false, style: 'ghost' }],
        });
        const now = find(t.id);
        if (ok && now) save({ ...now, del: true, ts: Date.now() });
      });
    },
  });
  const title = got?.title.trim();
  if (!title) return;
  const rep = got.rep === 'daily' ? 'daily' : '';
  const parts = { title, pts: +got.pts, rep, due: rep ? '' : got.due || '', ts: Date.now() };
  if (t) {
    const now = find(t.id); // it may have been ticked off while the sheet was open
    if (now) save({ ...now, ...parts });
    return;
  }
  const task = { id: uid(), by: me, for: got.for === them ? them : me, del: false, doneAt: 0, doneDay: '', got: 0, n: 0, dts: 0, ...parts };
  save(task);
  whose = task.for === me ? 'me' : 'them';
  repaint();
  if (task.for === me) return;
  chat.sendTaskCard(task.id, title);
  push.notifyPartner({ title: `📝 ${store.nameOf(me)}`, body: push.preview(`gave you a task: “${title}” · +${task.pts} 💗`), path: '#/tasks' });
  toast(`📝 Given to ${theirName()}`);
}

/* ---------- the card in the chat ---------- */

// What a task card shows right now ({ html, sig }), or null if the task hasn't arrived here yet.
function card(id) {
  const t = (store.get().tasks || []).find((x) => x.id === id);
  if (!t) return null;
  if (t.del) {
    return {
      sig: 'removed',
      html: `<span class="tcard__icon" aria-hidden="true">📝</span><span class="gcard__cap"><span class="gcard__status">${esc(store.nameOf(t.by))} removed this task</span></span>`,
    };
  }
  const mine = t.for === store.me();
  const done = isDone(t);
  const status = done
    ? `${mine ? 'You did it' : `${esc(theirName())} did it`} · +${t.got} 💗`
    : `${mine ? 'For you' : `For ${esc(theirName())}`} · +${t.pts} 💗${t.rep ? ' · every day' : t.due ? ` · ${dueText(t)}` : ''}`;
  return {
    sig: [t.title, status, done].join('~'),
    html: `<span class="tcard__icon" aria-hidden="true">${done ? '✅' : '📝'}</span>
      <span class="gcard__cap"><strong>${esc(t.title)}</strong><span class="gcard__status">${status}</span><small>${done ? 'Tap to open' : mine ? 'Tap to tick it off' : 'Tap to see it'}</small></span>`,
  };
}

/* ---------- screens ---------- */

function dueText(t) {
  const days = Math.round((new Date(t.due + 'T12:00') - new Date(dayKey() + 'T12:00')) / DAY_MS);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'was due yesterday';
  const date = new Date(t.due + 'T12:00').toLocaleDateString(undefined, { weekday: days > 0 && days < 7 ? 'long' : undefined, day: 'numeric', month: 'short' });
  return days < 0 ? `was due ${date}` : `by ${date}`;
}

// Late ones first, then by date, then everything without a date (newest first).
const order = (a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : b.ts - a.ts;

function rowHtml(t) {
  const me = store.me();
  const mine = t.for === me;
  const done = isDone(t);
  const bits = [
    `+${t.pts} 💗`,
    t.rep ? 'every day' : '',
    done ? `done ${ago(t.doneAt)}` : t.due ? dueText(t) : '',
    t.by !== t.for ? (t.by === me ? 'from you' : `from ${esc(store.nameOf(t.by))}`) : '',
  ].filter(Boolean).join(' · ');
  const text = `<span class="nest-item__text"><span>${esc(t.title)}</span><small>${bits}</small></span>`;
  return `
    <li class="nest-item task ${done ? 'nest-item--done' : ''} ${isLate(t) ? 'task--late' : ''}">
      ${mine
        ? `<label class="check"><input type="checkbox" data-tick="${esc(t.id)}" ${done ? 'checked' : ''}>${text}</label>`
        : `<span class="task__state" aria-hidden="true">${done ? '✅' : '⏳'}</span>${text}`}
      ${t.by === me ? `<button class="btn btn--ghost btn--icon" type="button" data-edit-task="${esc(t.id)}" aria-label="Change “${esc(t.title)}”">•••</button>` : ''}
    </li>`;
}

// Today for one of you: what's open now (nothing dated for later) plus what's been done today.
function today(role) {
  const mine = all().filter((t) => t.for === role);
  const left = mine.filter((t) => !isDone(t) && !isLater(t)).sort(order);
  const done = mine.filter(doneToday);
  const later = mine.filter((t) => !isDone(t) && isLater(t)).length;
  return { left, done, later, total: left.length + done.length, toEarn: left.reduce((n, t) => n + t.pts, 0) };
}

function ring(d) {
  const share = d.total ? d.done.length / d.total : 0;
  return `<span class="tring" style="--p:${share}" role="img" aria-label="${d.done.length} of ${d.total} done today"><span>${d.total ? `${d.done.length}/${d.total}` : '📝'}</span></span>`;
}

function headline(d) {
  if (!d.total) return ['Nothing to do today', d.later ? `${d.later} coming up later` : 'Add something small to get going'];
  if (!d.left.length) return ['All done today 🎉', `${d.done.length === 1 ? '1 task' : `${d.done.length} tasks`} ticked off`];
  return [`${d.left.length} to do today`, `${d.toEarn} 💗 up for grabs`];
}

// The card on the Us page: today at a glance, with your next three tasks to tick off right there.
export const homeCard = () => `<section class="group" id="home-tasks">${homeHtml()}</section>`;

function homeHtml() {
  const d = today(store.me());
  const [head, sub] = headline(d);
  return `
    <h2 class="group__title">Tasks</h2>
    <div class="card">
      <a class="tasks__top" href="#/tasks">
        ${ring(d)}
        <span class="tasks__head"><strong>${head}</strong><small>${sub}</small></span>
        <span class="tasks__all">See all</span>
      </a>
      ${d.left.length ? `<ul class="nest-list">${d.left.slice(0, 3).map(rowHtml).join('')}</ul>` : ''}
      <button class="btn btn--block" type="button" data-new-task>＋ New task</button>
    </div>`;
}

function bind(el) {
  el.querySelectorAll('[data-tick]').forEach((c) => c.addEventListener('change', () => tick(c.dataset.tick, c.checked)));
  el.querySelectorAll('[data-edit-task]').forEach((b) => b.addEventListener('click', () => edit(b.dataset.editTask)));
  el.querySelector('[data-new-task]')?.addEventListener('click', () => edit(null, el === view ? whose : 'me'));
  el.querySelector('a.tasks__top')?.addEventListener('click', () => { whose = 'me'; });
}

export function bindHome(el) {
  const box = el.querySelector('#home-tasks');
  if (box) bind(box);
}

// Redraw wherever tasks are showing: the Tasks screen, or the card on the Us page.
function repaint() {
  if (view?.isConnected && api.route() === 'tasks') {
    const at = view.scrollTop;
    render(view);
    view.scrollTop = at;
  }
  const box = document.getElementById('home-tasks');
  if (box) {
    box.innerHTML = homeHtml();
    bind(box);
  }
}

export function render(el) {
  view = el;
  const me = store.me();
  const role = whose === 'me' ? me : store.them();
  const name = esc(theirName());
  const d = today(role);
  const [head, sub] = headline(d);
  const list = all().filter((t) => t.for === role);
  const later = list.filter((t) => !isDone(t) && isLater(t)).sort(order);
  const done = list.filter(isDone).sort((a, b) => b.doneAt - a.doneAt).slice(0, 30);
  const count = (r) => { const n = today(r).left.length; return n ? ` (${n})` : ''; };
  const week = points.taskWeek();
  const section = (title, items) => (items.length ? `
    <section class="group">
      <h2 class="group__title">${title}</h2>
      <ul class="nest-list">${items.map(rowHtml).join('')}</ul>
    </section>` : '');

  el.innerHTML = `
    ${seg('whose', [['me', `Mine${count(me)}`], ['them', `${name}’s${count(store.them())}`]], whose)}

    <section class="card">
      <div class="tasks__top">
        ${ring(d)}
        <span class="tasks__head"><strong>${head}</strong><small>${sub}</small></span>
      </div>
      <button class="btn btn--primary btn--block" type="button" data-new-task>${whose === 'me' ? '＋ New task' : `＋ Give ${name} a task`}</button>
      <p class="card__hint">This week from tasks: you ${week[me]} 💗 · ${name} ${week[store.them()]} 💗</p>
    </section>

    ${section('Today', d.left)}
    ${section('Later', later)}
    ${done.length ? `
    <details class="more">
      <summary>Done (${done.length})</summary>
      <ul class="nest-list">${done.map(rowHtml).join('')}</ul>
    </details>` : ''}
    <p class="group__foot">You both see both lists. Points join your love points from the games. ${whose === 'me' ? `Only you can tick these off.` : `Only ${name} can tick these off.`}</p>`;

  el.querySelectorAll('input[name="whose"]').forEach((r) => r.addEventListener('change', () => { whose = r.value; repaint(); }));
  bind(el);
  return () => { view = null; };
}
