// The screens for Best of us, Wishlist, Next visit, Sleep together, Calls and Badges (see extras.js).
import * as store from './store.js';
import * as media from './media.js';
import * as chat from './chat.js';
import * as x from './extras.js';
import * as badges from './badges.js';
import { ICONS } from './icons.js';
import { esc, toast, hearts, ago, ask, time } from './ui.js';
import { dayKey } from './love.js';

const them = () => store.them();
const theirName = () => esc(store.nameOf(them()));
const live = (list) => list.filter((i) => !i.del);
const day = (ts) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(ts).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const dayName = (k) => { const n = -x.daysTo(k); return n === 0 ? 'Tonight' : n === 1 ? 'Last night' : x.fmtDay(k); };
const empty = (icon, title, text) => `<section class="card empty"><span class="empty__icon" aria-hidden="true">${icon}</span><strong>${title}</strong><p class="card__hint">${text}</p></section>`;

const addForm = (label, placeholder) => `
  <form class="chat__form" data-add>
    <label class="sr-only" for="add-text">${label}</label>
    <input class="input" id="add-text" maxlength="${x.MAX_ITEM}" autocomplete="off" placeholder="${placeholder}" required>
    <button class="btn btn--primary" type="submit">Add</button>
  </form>`;
const removeBtn = (it) => `<button class="btn btn--ghost btn--icon" type="button" data-remove="${esc(it.id)}" aria-label="Remove “${esc(it.text)}”">✕</button>`;
const tickRow = (it, on, sub) => `
  <li class="nest-item ${on ? 'nest-item--done' : ''}">
    <label class="check"><input type="checkbox" data-tick="${esc(it.id)}" ${on ? 'checked' : ''}>
      <span class="nest-item__text"><span>${esc(it.text)}</span>${sub ? `<small>${sub}</small>` : ''}</span></label>
    ${removeBtn(it)}
  </li>`;

function bindList(el, { add, tick, remove }) {
  el.querySelector('[data-add]')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = el.querySelector('#add-text');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    add(text);
    el.querySelector('#add-text')?.focus(); // ready for the next one
  });
  el.querySelectorAll('[data-tick]').forEach((c) => c.addEventListener('change', () => tick(c.dataset.tick, c.checked)));
  el.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => remove(b.dataset.remove)));
}
const sure = (title, text) => ask({ title, text, actions: [{ label: 'Remove', value: true, style: 'danger' }, { label: 'Keep it', value: false, style: 'ghost' }] });

/* ---------- ⭐ Best of us ---------- */

function best(el) {
  const list = live(store.get().stars).sort((a, b) => b.ts - a.ts);
  if (!list.length) {
    el.innerHTML = empty('⭐', 'Keep the ones that matter', 'In the chat, hold a message, photo or voice note and tap <strong>Keep in Best of us</strong>. It stays here for both of you, even when the chat gets long.');
    return;
  }
  el.innerHTML = `<ul class="best">${list.map((m) => `
    <li class="card best__item">
      ${m.kind === 'photo' ? `<button type="button" class="best__photo" data-open="${esc(m.media)}"><img data-media="${esc(m.media)}" alt="Photo from ${esc(store.nameOf(m.from))}"></button>`
        : m.kind === 'voice' ? `<audio controls preload="metadata" data-media="${esc(m.media)}"></audio>`
        : `<p class="best__text">${esc(m.text)}</p>`}
      <div class="best__foot"><small>${esc(store.nameOf(m.from))} · ${day(m.ts)}, ${time(m.ts)}</small>
        <button class="btn btn--ghost btn--icon" type="button" data-unstar="${esc(m.id)}" aria-label="Remove from Best of us">⭐</button></div>
    </li>`).join('')}</ul>
    <p class="group__foot">You both see these. Tap a ⭐ to take one out.</p>`;
  el.querySelectorAll('[data-media]').forEach((n) => media.get(n.dataset.media).then((src) => {
    if (src) n.src = src;
    else if (n.tagName === 'IMG') n.alt = 'This photo isn’t on this phone';
    else n.replaceWith(Object.assign(document.createElement('p'), { className: 'card__hint', textContent: '🎤 This voice note isn’t on this phone' }));
  }));
  el.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => chat.openPhoto(b.dataset.open)));
  el.querySelectorAll('[data-unstar]').forEach((b) => b.addEventListener('click', () => x.toggleStar(b.dataset.unstar)));
}

/* ---------- 🎁 Wishlist ---------- */

let list = 'mine'; // mine | theirs | secret
function wishes(el) {
  const s = store.get();
  const all = live(s.wishes).sort((a, b) => a.got - b.got || b.ts - a.ts);
  const mine = all.filter((w) => w.by === store.me());
  const theirs = all.filter((w) => w.by === them());
  const planned = new Set(s.giftsMine.map((g) => g.text));
  const tabs = [['mine', 'Mine'], ['theirs', `${theirName()}’s`], ['secret', '🤫 Secret']];
  const body = {
    mine: `<section class="card">
        ${addForm('Something you’d love', 'Something you’d love…')}
        ${mine.length ? `<ul class="nest-list">${mine.map((w) => tickRow(w, w.got, w.got ? `Got it ${ago(w.gotAt)} 🎉` : '')).join('')}</ul>` : ''}
      </section>
      <p class="group__foot">${theirName()} sees this list. Tick a wish once you have it.</p>`,
    theirs: theirs.length ? `<ul class="nest-list">${theirs.map((w) => `
        <li class="nest-item ${w.got ? 'nest-item--done' : ''}"><span class="nest-item__icon" aria-hidden="true">${w.got ? '🎉' : '🎁'}</span>
          <span class="nest-item__text"><span>${esc(w.text)}</span><small>${w.got ? `Got it ${ago(w.gotAt)}` : `Added ${ago(w.ts)}`}</small></span>
          ${w.got ? '' : `<button class="btn btn--small" type="button" data-plan="${esc(w.id)}" ${planned.has(w.text) ? 'disabled' : ''}>${planned.has(w.text) ? 'Planned 🤫' : 'Plan it'}</button>`}
        </li>`).join('')}</ul>
      <p class="group__foot"><strong>Plan it</strong> puts a wish on your secret list. ${theirName()} won’t know.</p>`
      : empty('🎁', 'No wishes yet', `When ${theirName()} adds something, you’ll see it here.`),
    secret: `<section class="card">
        ${addForm(`A gift idea for ${theirName()}`, `A gift idea for ${theirName()}…`)}
        ${s.giftsMine.length ? `<ul class="nest-list">${s.giftsMine.slice().sort((a, b) => a.done - b.done || b.ts - a.ts).map((g) => tickRow(g, g.done, g.done ? 'Given 💝' : '')).join('')}</ul>` : ''}
      </section>
      <p class="group__foot">Only on this phone. It’s never sent to ${theirName()}, and it isn’t in the backup either, so it won’t move to a new phone.</p>`,
  }[list];
  el.innerHTML = `<div class="segmented" role="radiogroup" aria-label="Whose list">
      ${tabs.map(([k, l]) => `<label><input type="radio" name="list" value="${k}" ${k === list ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>${body}`;
  el.querySelectorAll('input[name="list"]').forEach((r) => r.addEventListener('change', () => { list = r.value; paint(true); }));
  el.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => {
    const w = theirs.find((i) => i.id === b.dataset.plan);
    if (w) { x.addIdea(w.text); toast('🤫 On your secret list'); }
  }));
  if (list === 'secret') {
    bindList(el, {
      add: x.addIdea,
      tick: (id, done) => { x.changeIdea(id, { done }); if (done) hearts('💝', 10); },
      remove: async (id) => { const g = store.get().giftsMine.find((i) => i.id === id); if (g && await sure('Remove this idea?', `“${g.text}”`)) x.removeIdea(id); },
    });
  } else {
    const change = (id, patch) => { const w = store.get().wishes.find((i) => i.id === id); if (w) x.saveWish({ ...w, ...patch, ts: Date.now() }); };
    bindList(el, {
      add: x.addWish,
      tick: (id, got) => { change(id, { got, gotAt: got ? Date.now() : 0 }); if (got) hearts('🎁', 12); },
      remove: async (id) => { const w = mine.find((i) => i.id === id); if (w && await sure('Remove this wish?', `“${w.text}” goes away on both phones.`)) change(id, { del: true }); },
    });
  }
}

/* ---------- ✈️ Next visit ---------- */

function visit(el) {
  const s = store.get();
  const { date } = s.visit;
  const n = date ? x.daysTo(date) : null;
  const items = live(s.visitItems).sort((a, b) => a.done - b.done || b.ts - a.ts);
  const packed = items.filter((i) => i.done).length;
  const head = !date ? ['When do you see each other next?', 'Pick the day and count down together.']
    : n === 0 ? ['Today!', `Go hug ${theirName()} 🤗`]
    : n > 0 ? [`${x.count(n, 'day')} to go`, x.fmtDay(date)]
    : ['Time to plan the next one', `Your last visit was ${x.fmtDay(date)}`];
  el.innerHTML = `
    <section class="card visit">
      <span class="visit__icon" aria-hidden="true">${n === 0 ? '🎉' : '✈️'}</span>
      <strong class="visit__days">${head[0]}</strong>
      <p class="card__hint">${head[1]}</p>
      <label class="field"><span class="field__label">${date && n >= 0 ? 'Change the day' : 'Pick the day'}</span>
        <input class="input" type="date" id="visit-date" min="${dayKey()}" value="${n >= 0 ? esc(date) : ''}"></label>
      ${date && n >= 0 ? '<button class="btn btn--ghost btn--block" type="button" id="visit-clear">Clear the date</button>' : ''}
    </section>
    <section class="group">
      <h2 class="group__title">Packing list</h2>
      <div class="card">
        <p class="card__hint">${items.length ? `${packed} of ${items.length} packed` : 'What do you two need to bring?'}</p>
        ${addForm('Something to pack', 'Something to pack…')}
        ${items.length ? `<ul class="nest-list">${items.map((i) => tickRow(i, i.done, `Added by ${i.by === store.me() ? 'you' : theirName()}`)).join('')}</ul>` : ''}
        ${packed ? '<button class="btn btn--block" type="button" id="unpack">Untick everything for the next trip</button>' : ''}
      </div>
      <p class="group__foot">You both see the date and the list, and you can both tick things off.</p>
    </section>`;
  el.querySelector('#visit-date').addEventListener('change', (e) => {
    const v = e.target.value;
    if (!v || v === store.get().visit.date) return;
    if (v < dayKey()) return toast('Pick today or a later day');
    x.setVisit(v);
    hearts('✈️', 8);
  });
  el.querySelector('#visit-clear')?.addEventListener('click', () => x.setVisit(''));
  const now = () => ({ ts: Date.now() });
  const get = (id) => store.get().visitItems.find((i) => i.id === id);
  el.querySelector('#unpack')?.addEventListener('click', () => x.savePack(...items.filter((i) => i.done).map((i) => ({ ...i, done: false, doneAt: 0, ...now() }))));
  bindList(el, {
    add: x.addPack,
    tick: (id, done) => get(id) && x.savePack({ ...get(id), done, doneAt: done ? Date.now() : 0, ...now() }),
    remove: async (id) => { const i = get(id); if (i && await sure('Remove from the packing list?', `“${i.text}” goes away on both phones.`)) x.savePack({ ...i, del: true, ...now() }); },
  });
}

/* ---------- 🌙 Sleep together ---------- */

function sleep(el) {
  const me = x.asleep(store.me());
  const they = x.asleep(them());
  const nights = x.nights();
  const text = me && they ? ['Asleep together', `You since ${time(me.since)}, ${theirName()} since ${time(they.since)}`]
    : me ? ['Sweet dreams', `You went to sleep at ${time(me.since)}.`]
    : they ? [`${theirName()} is asleep`, `Since ${time(they.since)}. Going to bed too?`]
    : ['Going to bed?', `Tap when you’re about to sleep. ${theirName()} gets your good night.`];
  el.innerHTML = `
    <section class="card night ${me ? 'night--on' : ''}">
      <span class="night__moon" aria-hidden="true">${me && they ? '💤' : '🌙'}</span>
      <strong class="visit__days">${text[0]}</strong>
      <p class="card__hint">${text[1]}</p>
      ${me ? `<button class="btn btn--primary btn--block" type="button" id="awake">☀️ I’m awake, good morning</button>
        <p class="card__hint">You can lock your phone now. Sweet Nest asks if you’re up when you open it in the morning.</p>`
        : '<button class="btn btn--primary btn--block" type="button" id="sleep">🌙 Good night, I’m going to sleep</button>'}
    </section>
    ${nights.length ? `
    <section class="group">
      <h2 class="group__title">${x.count(nights.length, 'night')} together</h2>
      <ul class="nest-list">${nights.slice(0, 30).map((n) => `
        <li class="nest-item"><span class="nest-item__icon" aria-hidden="true">🌙</span>
          <span class="nest-item__text"><span>${dayName(n.day)}</span><small>${['a', 'b'].map((r) => `${r === store.me() ? 'You' : theirName()} ${time(n[r])}`).join(' · ')}</small></span>
          ${n.both >= 60000 ? `<small class="nest-item__side">${x.fmtTalk(Math.round(n.both / 60000) * 60)}</small>` : ''}</li>`).join('')}</ul>
      <p class="group__foot">The time on the right is how long you were both asleep.</p>
    </section>` : '<p class="group__foot">When you both tap it on the same night, it counts as a night together.</p>'}`;
  el.querySelector('#sleep')?.addEventListener('click', () => { x.goToSleep(); hearts('🌙', 10); });
  el.querySelector('#awake')?.addEventListener('click', () => { x.wakeUp({ hello: true }); hearts('☀️', 10); });
}

/* ---------- 📞 Calls ---------- */

function calls(el) {
  const log = store.get().callLog.slice().reverse();
  const n = log.filter((c) => !c.missed).length;
  el.innerHTML = `
    <section class="card">
      <div class="tasks__top"><span class="visit__icon" aria-hidden="true">📞</span>
        <span class="tasks__head"><strong>${n ? `${x.fmtTalk(x.talked())} together` : 'No calls yet'}</strong><small>${n ? `in ${x.count(n, 'call')}` : 'Calls you make in Sweet Nest show up here.'}</small></span></div>
      <button class="btn btn--primary btn--block" type="button" id="call">${ICONS.phone} Call ${theirName()}</button>
    </section>
    ${log.length ? `<ul class="nest-list">${log.slice(0, 100).map((c) => {
      const mine = c.by === store.me();
      const label = c.missed ? (mine ? `${theirName()} didn’t answer` : 'Missed call') : mine ? 'You called' : `${theirName()} called`;
      return `<li class="nest-item ${c.missed && !mine ? 'call--missed' : ''}"><span class="call__way" aria-hidden="true">${mine ? '↗' : '↙'}</span>
        <span class="nest-item__text"><span>${label}</span><small>${day(c.ts)}, ${time(c.ts)}</small></span>
        ${c.missed ? '' : `<small class="nest-item__side">${x.fmtTalk(c.dur)}</small>`}</li>`;
    }).join('')}</ul>` : ''}`;
  el.querySelector('#call').addEventListener('click', () => document.getElementById('call-btn').click());
}

/* ---------- 🏅 Badges ---------- */

function badgeScreen(el) {
  const all = badges.all();
  const got = all.filter((b) => b.earned);
  const next = all.filter((b) => !b.earned).sort((a, b) => b.share - a.share);
  const tile = (b) => `
    <li class="badge-tile ${b.earned ? 'badge-tile--on' : ''}">
      <span class="badge-tile__icon" aria-hidden="true">${b.emoji}</span><strong>${b.name}</strong><small>${b.how}</small>
      ${b.earned ? '' : `<span class="badge-tile__bar" style="--p:${b.share}" role="img" aria-label="${b.progress}"></span><small>${b.progress}</small>`}
    </li>`;
  el.innerHTML = `
    <section class="card"><div class="tasks__top">
      <span class="tring" style="--p:${got.length / all.length}" aria-hidden="true"><span>🏅</span></span>
      <span class="tasks__head"><strong>${got.length} of ${all.length} earned</strong><small>You earn these together, and they never go away.</small></span></div></section>
    ${got.length ? `<section class="group"><h2 class="group__title">Earned</h2><ul class="badge-grid">${got.map(tile).join('')}</ul></section>` : ''}
    ${next.length ? `<section class="group"><h2 class="group__title">Up next</h2><ul class="badge-grid">${next.map(tile).join('')}</ul></section>` : ''}`;
}

/* ---------- showing them ---------- */

const DRAW = { best, wishes, visit, sleep, calls, badges: badgeScreen };
const PARTS = { best: ['stars'], wishes: ['wishes', 'giftsMine'], visit: ['visit', 'visitItems'], sleep: ['sleepNights'], calls: ['callLog'], badges: ['badges', 'counts'] };
let now = null; // { el, name, sig }

const sigOf = (name) => JSON.stringify([PARTS[name].map((k) => store.get()[k]), store.get().people.ts]);

function paint(force = false) {
  if (!now?.el.isConnected) return;
  const sig = sigOf(now.name);
  if (!force && sig === now.sig) return;
  // Keep half-typed words, the cursor and the place on the page when something new arrives.
  const box = now.el.querySelector('#add-text');
  const typed = force ? '' : box?.value || '';
  const focused = box && document.activeElement === box;
  const top = now.el.scrollTop;
  now.sig = sig;
  DRAW[now.name](now.el);
  now.el.scrollTop = top;
  const next = now.el.querySelector('#add-text');
  if (next && typed) next.value = typed;
  if (next && focused) next.focus();
}

export function render(el, name) {
  now = { el, name, sig: '' };
  paint(true);
  const off = store.subscribe(() => paint());
  return () => { off(); now = null; };
}
