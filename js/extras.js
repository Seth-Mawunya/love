// The little extras you share: messages kept in "Best of us" ⭐, the wishlist 🎁, your next visit ✈️,
// falling asleep together 🌙, the call list 📞 and badges 🏅. This file keeps them and syncs them between
// your phones; their screens are in extras-ui.js, which only loads once the app has settled (or when you
// open one), so none of this slows down starting the app.
import * as store from './store.js';
import * as link from './link.js';
import * as push from './push.js';
import * as chat from './chat.js';
import * as voice from './voice.js';
import * as lock from './lock.js';
import * as love from './love.js';
import { ICONS } from './icons.js';
import { esc, toast, hearts, ask } from './ui.js';

const { dayKey } = love;
const DAY_MS = 86400000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9_-]{4,40}$/;
const KEEP = 300;
const SLICE = 50; // items in one delivery
export const MAX_ITEM = 120;
export const SCREENS = { best: 'Best of us', wishes: 'Wishlist', visit: 'Next visit', sleep: 'Sleep together', calls: 'Calls', badges: 'Badges' };

let api;
const theirName = () => store.nameOf(store.them());
const role = (r) => (r === 'a' ? 'a' : 'b');
export const count = (n, one, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function init(appApi) {
  api = appApi;
  startCounting();
  chat.setStars({ has: (id) => starred().has(id), toggle: toggleStar, drop: dropStar });
  voice.setLog(logCall);

  link.on('_open', () => {
    const s = store.get();
    slices(s.stars).forEach((items) => link.send({ t: 'stars', items }));
    slices(s.wishes).forEach((items) => link.send({ t: 'wish', items }));
    if (s.visit.ts || s.visitItems.length) link.send({ t: 'visit', visit: s.visit, items: s.visitItems });
    if (s.callLog.length) link.send({ t: 'call', items: s.callLog.slice(-SLICE) });
    const nights = lastNights(14);
    if (nights.length) link.send({ t: 'sleep-rec', nights });
  });
  link.on('star', (d) => mergeStars(d.items, true));
  link.on('stars', (d) => mergeStars(d.items, false));
  link.on('wish', (d) => mergeWishes(d.items, true));
  link.on('visit', onVisit);
  link.on('call', (d) => mergeCalls(d.items, true));
  link.on('sleep-rec', onSleep);

  // Woke up and opened the app: offer to say good morning.
  const morning = () => setTimeout(askAwake, 1200);
  morning();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) morning(); });
  window.addEventListener('sweetnest-unlock', morning);

  store.subscribe(repaintHome);
}

const slices = (list) => {
  const out = [];
  for (let i = 0; i < (list || []).length; i += SLICE) out.push(list.slice(i, i + SLICE));
  return out;
};

// Merge a list where the version changed last wins. Returns what's new and what changed: [[now, before]].
function mergeList(key, items, clean, stamp = 'ts') {
  const news = [];
  const by = new Map((store.get()[key] || []).map((x) => [x.id, x]));
  for (const raw of Array.isArray(items) ? items : []) {
    const x = raw && ID_RE.test(raw.id) ? clean(raw) : null;
    if (!x) continue;
    const was = by.get(x.id);
    if (was && x[stamp] <= was[stamp]) continue;
    by.set(x.id, x);
    news.push([x, was]);
  }
  if (!news.length) return news;
  let list = [...by.values()];
  if (list.length > KEEP) list = list.filter((x) => !x.del).slice(-KEEP);
  store.update((s) => { s[key] = list; });
  return news;
}

/* ---------- counting messages (for the badges) ---------- */

// The first time: start from the messages already in the chat.
function startCounting() {
  if (!store.get().pair || store.get().counts.from) return;
  store.update((s) => {
    const c = { from: Date.now(), msg: { a: 0, b: 0 }, voice: { a: 0, b: 0 }, photo: { a: 0, b: 0 }, night: { a: 0, b: 0 } };
    s.messages.forEach((m) => {
      if (['game', 'loc', 'task'].includes(m.kind)) return;
      c.msg[m.from]++;
      if (m.kind === 'photo' || m.kind === 'voice') c[m.kind][m.from]++;
      else if (m.kind === 'buzz' && m.text === 'night') c.night[m.from]++;
    });
    s.counts = c;
  });
}

/* ---------- ⭐ Best of us ---------- */

let starSet = { of: null, ids: new Set() };
function starred() {
  const list = store.get().stars;
  if (starSet.of !== list) starSet = { of: list, ids: new Set(list.filter((x) => !x.del).map((x) => x.id)) };
  return starSet.ids;
}

const cleanStar = (x) => ({
  id: x.id,
  from: role(x.from),
  kind: ['photo', 'voice'].includes(x.kind) ? x.kind : 'text',
  text: String(x.text || '').slice(0, 1000),
  media: ID_RE.test(x.media) ? x.media : '',
  dur: Math.min(600, +x.dur || 0),
  ts: +x.ts || 0,
  by: role(x.by),
  sts: +x.sts || 0,
  del: !!x.del,
});

function mergeStars(items, live) {
  const news = mergeList('stars', items, cleanStar, 'sts');
  if (!live) return;
  const x = news.map(([n]) => n).find((n) => !n.del && n.by === store.them());
  if (x) toast(`⭐ ${theirName()} kept ${x.from === store.me() ? 'your message' : 'a message'} in Best of us`, { onClick: () => api.go('#/best') });
}

function saveStar(x) {
  mergeStars([x], false);
  link.send({ t: 'star', items: [x] });
}

export function toggleStar(id) {
  const had = store.get().stars.find((x) => x.id === id);
  if (had && !had.del) {
    saveStar({ ...had, del: true, sts: Date.now(), by: store.me() });
    return toast('Removed from Best of us');
  }
  const m = store.get().messages.find((x) => x.id === id);
  if (!m || m.del) return;
  saveStar({ id, from: m.from, kind: m.kind, text: m.text, media: m.media || '', dur: m.dur || 0, ts: m.ts, by: store.me(), sts: Date.now(), del: false });
  hearts('⭐', 6);
  toast('⭐ Kept in Best of us', { onClick: () => api.go('#/best') });
}

// The message was unsent: nothing of it stays here either. Each phone does this for itself.
function dropStar(id) {
  if (!store.get().stars.some((x) => x.id === id && !x.del)) return;
  store.update((s) => { s.stars = s.stars.map((x) => (x.id === id ? { ...x, text: '', media: '', del: true, sts: Date.now() } : x)); });
}

/* ---------- 🎁 Wishlist ---------- */

const cleanWish = (x) => ({ id: x.id, text: String(x.text || '').slice(0, MAX_ITEM), by: role(x.by), got: !!x.got, gotAt: +x.gotAt || 0, ts: +x.ts || 0, del: !!x.del });

function mergeWishes(items, fromThem) {
  const news = mergeList('wishes', items, cleanWish);
  if (!fromThem) return;
  const theirs = news.filter(([x]) => x.by === store.them() && !x.del);
  const added = theirs.filter(([x, was]) => !was && !x.got);
  const got = theirs.find(([x, was]) => was && x.got && !was.got);
  const onClick = () => api.go('#/wishes');
  if (added.length) toast(added.length === 1 ? `🎁 ${theirName()} is wishing for “${added[0][0].text}”` : `🎁 ${theirName()} added ${added.length} wishes`, { onClick });
  if (got) toast(`🎉 ${theirName()} got “${got[0].text}”`, { onClick });
}

export function saveWish(x) {
  mergeWishes([x], false);
  link.send({ t: 'wish', items: [x] });
}

export function addWish(text) {
  saveWish({ id: store.uid(), text: text.slice(0, MAX_ITEM), by: store.me(), got: false, gotAt: 0, ts: Date.now(), del: false });
  push.notifyPartner({ title: `🎁 ${store.nameOf(store.me())}`, body: 'added something to the wishlist', path: '#/wishes' });
}

// Gift ideas for my love stay on this phone: no syncing, no backup, no notification.
export const addIdea = (text) => store.update((s) => { s.giftsMine = [...s.giftsMine, { id: store.uid(), text: text.slice(0, MAX_ITEM), done: false, ts: Date.now() }].slice(-KEEP); });
export const changeIdea = (id, patch) => store.update((s) => { s.giftsMine = s.giftsMine.map((x) => (x.id === id ? { ...x, ...patch } : x)); });
export const removeIdea = (id) => store.update((s) => { s.giftsMine = s.giftsMine.filter((x) => x.id !== id); });

/* ---------- ✈️ Next visit ---------- */

const cleanPack = (x) => ({ id: x.id, text: String(x.text || '').slice(0, MAX_ITEM), by: role(x.by), done: !!x.done, doneAt: +x.doneAt || 0, ts: +x.ts || 0, del: !!x.del });

function onVisit(d) {
  const v = d.visit;
  if (v && (+v.ts || 0) > store.get().visit.ts) {
    const date = DAY_RE.test(v.date) ? v.date : '';
    const was = store.get().visit.date;
    store.update((s) => { s.visit = { date, ts: +v.ts }; });
    if (date && date !== was) toast(`✈️ ${theirName()} set our next visit: ${fmtDay(date)}`, { onClick: () => api.go('#/visit') });
  }
  mergeList('visitItems', d.items, cleanPack);
}

export const fmtDay = (k) => new Date(k + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' });
export const daysTo = (k) => Math.round((new Date(k + 'T12:00') - new Date(dayKey() + 'T12:00')) / DAY_MS);

export function setVisit(date) {
  const visit = { date: DAY_RE.test(date) ? date : '', ts: Date.now() };
  store.update((s) => { s.visit = visit; });
  link.send({ t: 'visit', visit });
  if (visit.date) push.notifyPartner({ title: `✈️ ${store.nameOf(store.me())}`, body: `set our next visit: ${fmtDay(visit.date)}`, path: '#/visit' });
}

export function savePack(...items) {
  mergeList('visitItems', items, cleanPack);
  link.send({ t: 'visit', items });
}
export const addPack = (text) => savePack({ id: store.uid(), text: text.slice(0, MAX_ITEM), by: store.me(), done: false, doneAt: 0, ts: Date.now(), del: false });

/* ---------- 🌙 Falling asleep together ---------- */

const MAX_NIGHT_MS = 16 * 3600000;
// A night runs from noon to noon, so falling asleep after midnight still counts for the evening before.
const nightKey = (ts = Date.now()) => dayKey(new Date(ts - 12 * 3600000));
const END = { a: 'aEnd', b: 'bEnd' };

// Tonight's record if this person is asleep now: { key, since }, otherwise null.
export function asleep(who) {
  for (const key of [nightKey(), nightKey(Date.now() - DAY_MS)]) {
    const n = store.get().sleepNights[key];
    if (n?.[who] && !n[END[who]] && Date.now() - n[who] < MAX_NIGHT_MS) return { key, since: n[who] };
  }
  return null;
}

const lastNights = (n) => {
  const me = store.me();
  return Object.entries(store.get().sleepNights).sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, n)
    .filter(([, x]) => x[me]).map(([day, x]) => ({ day, start: x[me], end: x[END[me]] || 0 }));
};

function setNight(day, who, start, end) {
  store.update((s) => {
    s.sleepNights = { ...s.sleepNights, [day]: { a: 0, b: 0, aEnd: 0, bEnd: 0, ...s.sleepNights[day], [who]: start, [END[who]]: end } };
    const keys = Object.keys(s.sleepNights).sort();
    keys.slice(0, Math.max(0, keys.length - 400)).forEach((k) => delete s.sleepNights[k]);
  });
}

export function goToSleep() {
  if (asleep(store.me())) return;
  const day = nightKey();
  const now = Date.now();
  setNight(day, store.me(), now, 0);
  link.send({ t: 'sleep-rec', nights: [{ day, start: now, end: 0 }], live: true });
  love.say('night'); // also tells them, in the chat and with a notification
}

export function wakeUp({ hello = false } = {}) {
  const n = asleep(store.me());
  if (!n) return;
  const end = Date.now();
  setNight(n.key, store.me(), n.since, end);
  link.send({ t: 'sleep-rec', nights: [{ day: n.key, start: n.since, end }], live: true });
  if (hello) love.say('morning');
}

function onSleep(d) {
  const them = store.them();
  (Array.isArray(d.nights) ? d.nights.slice(0, 20) : []).forEach((n) => {
    if (!n || !DAY_RE.test(n.day) || !(+n.start > 0)) return;
    const cur = store.get().sleepNights[n.day];
    const end = Math.max(+n.end || 0, 0);
    if (cur?.[them] === +n.start && (cur[END[them]] || 0) >= end) return;
    if (cur?.[them] > +n.start) return; // an older record of the same night
    setNight(n.day, them, +n.start, end);
  });
  if (d.live && asleep(them) && asleep(store.me())) toast(`🌙 ${theirName()} is falling asleep with you`);
}

export function nights() {
  return Object.entries(store.get().sleepNights)
    .filter(([, n]) => n.a && n.b)
    .map(([day, n]) => ({ day, ...n, both: n.aEnd && n.bEnd ? Math.max(0, Math.min(n.aEnd, n.bEnd) - Math.max(n.a, n.b)) : 0 }))
    .sort((x, y) => (x.day < y.day ? 1 : -1));
}

let asking = false;
async function askAwake() {
  const n = store.get().pair && asleep(store.me());
  if (!n || asking || document.hidden || lock.isLocked() || Date.now() - n.since < 3 * 3600000 || document.querySelector('dialog[open]')) return;
  asking = true;
  const pick = await ask({
    title: '☀️ Good morning!',
    text: asleep(store.them()) ? `${theirName()} is still asleep.` : 'Are you up?',
    actions: [
      { label: `Yes, say good morning to ${theirName()}`, value: 'hello', style: 'primary' },
      { label: 'Yes, I’m up', value: 'up' },
      { label: 'Still sleeping', value: null, style: 'ghost' },
    ],
  });
  asking = false;
  if (pick) wakeUp({ hello: pick === 'hello' });
}

/* ---------- 📞 Calls ---------- */

const cleanCall = (x) => ({ id: x.id, ts: +x.ts || 0, dur: Math.max(0, Math.min(86400, Math.round(+x.dur || 0))), by: role(x.by), missed: !!x.missed });

// Both phones write down the same call under the same id; if they saw it differently, talking beats missing it.
function mergeCalls(items, fromThem) {
  const by = new Map(store.get().callLog.map((x) => [x.id, x]));
  let missed = null;
  let changed = false;
  (Array.isArray(items) ? items : []).forEach((raw) => {
    if (!raw || !ID_RE.test(raw.id)) return;
    const x = cleanCall(raw);
    const was = by.get(x.id);
    if (was) {
      if (x.dur <= was.dur && (was.missed === x.missed || !was.missed)) return;
      by.set(x.id, { ...was, ts: Math.min(was.ts, x.ts), dur: Math.max(was.dur, x.dur), missed: was.missed && x.missed });
    } else {
      by.set(x.id, x);
      if (x.missed && x.by === store.them() && Date.now() - x.ts < DAY_MS) missed = x;
    }
    changed = true;
  });
  if (!changed) return;
  store.update((s) => { s.callLog = [...by.values()].sort((a, b) => a.ts - b.ts).slice(-KEEP); });
  if (fromThem && missed) toast(`📞 You missed a call from ${theirName()}`, { onClick: () => api.go('#/calls') });
}

function logCall(x) {
  const last = store.get().callLog.at(-1);
  if (x.missed && last?.missed && last.by === x.by && x.ts - last.ts < 60000) return; // tapping Call again and again is one try
  mergeCalls([x], false);
  link.send({ t: 'call', items: [x] });
}

export const talked = () => store.get().callLog.reduce((n, x) => n + x.dur, 0);
export function fmtTalk(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} h${m ? ` ${m} min` : ''}` : m ? `${m} min` : `${Math.round(sec)} sec`;
}

/* ---------- on the Us page ---------- */

export function visitText() {
  const { date } = store.get().visit;
  if (!date) return 'Pick a date';
  const n = daysTo(date);
  return n === 0 ? 'Today! 🎉' : n === 1 ? 'Tomorrow!' : n > 1 ? `In ${n} days` : 'Plan the next one';
}

function rows() {
  const s = store.get();
  const wishes = s.wishes.filter((x) => !x.del && !x.got).length;
  const n = nights().length;
  return [
    ['best', '⭐', '#ffb300', starred().size || 'Hold a message'],
    ['wishes', '🎁', '#ff2d55', wishes ? count(wishes, 'wish', 'wishes') : 'Add one'],
    ['visit', '✈️', '#007aff', visitText()],
    ['sleep', '🌙', '#5856d6', asleep(store.them()) ? `${theirName()} is asleep 💤` : n ? count(n, 'night') : ''],
    ['calls', '📞', '#34c759', talked() ? `${fmtTalk(talked())} together` : ''],
    ['badges', '🏅', '#ff9500', s.badges.length ? `${s.badges.length} earned` : ''],
  ];
}

const rowsHtml = () => rows().map(([k, icon, tint, value]) => `
  <a class="row" href="#/${k}"><span class="row__icon" style="--tint:${tint}" aria-hidden="true">${icon}</span>
    <span class="row__label">${SCREENS[k]}</span><span class="row__value">${esc(value)}</span><span class="row__chev" aria-hidden="true">${ICONS.chevron}</span></a>`).join('');

export const homeCard = () => `
  <section class="group">
    <h2 class="group__title">Just us</h2>
    <div class="group__box" id="home-extras">${rowsHtml()}</div>
  </section>`;

function repaintHome() {
  const box = document.getElementById('home-extras');
  if (!box) return;
  const html = rowsHtml();
  if (box.dataset.sig === html) return;
  box.innerHTML = html;
  box.dataset.sig = html;
}
