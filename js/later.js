// ⏰ Send later: write a message now, pick when it goes. It's locked with the nest code and waits on
// Sweet Nest's own server (server/), so it's delivered on time even if this phone is off. Until then you
// can change it, send it now or delete it. If the server couldn't be reached, the message waits here and
// goes out from this phone the next time the app is open at or after that moment.
import * as store from './store.js';
import * as link from './link.js';
import * as mailbox from './mailbox.js';
import * as push from './push.js';
import * as chat from './chat.js';
import * as sfx from './sound.js';
import { esc, toast, ask, time } from './ui.js';
import { dayKey } from './love.js';

const CHECK_MS = 5000;
const RETRY_MS = 30000;
const SOONEST_MS = 60000;
const LATEST_MS = 365 * 86400000;
const MAX_WAITING = 50;

let api;
let lastTry = 0;
let posting = false;

const waiting = () => (store.get().scheduled || []).slice().sort((a, b) => a.at - b.at);
const find = (id) => (store.get().scheduled || []).find((x) => x.id === id);
const drop = (id) => store.update((s) => { s.scheduled = s.scheduled.filter((x) => x.id !== id); });

export function init(appApi) {
  api = appApi;
  chat.setLater({ compose: (text, done) => compose({ text }, done), open, bar });
  check(); // anything whose moment passed while the app was closed joins the chat first…
  // …and if their phone confirms one before this phone's clock gets there, it joins right away.
  link.on('ack', (d) => (d.ids || []).forEach((id) => { const x = find(id); if (x?.posted) deliver(x); }));
  setInterval(check, CHECK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}

// Its moment came: it becomes a normal message in the chat.
function deliver(x) {
  drop(x.id);
  chat.addScheduled({ id: x.id, text: x.text, ts: x.posted ? x.at : Date.now(), posted: x.posted });
}

function check() {
  if (!store.get().pair) return;
  const now = Date.now();
  waiting().filter((x) => x.at <= now).forEach(deliver);
  if (now - lastTry > RETRY_MS && waiting().some((x) => !x.posted)) postAll();
}

async function post(x) {
  const note = store.get().push.send ? { title: `💬 ${store.nameOf(store.me())}`, body: 'sent you a message 💌', path: '#/chat', tag: 'chat' } : null;
  await mailbox.hold({ t: 'chat', msgs: [{ id: x.id, text: x.text, kind: 'text', ts: x.at }] }, { id: x.id, at: x.at, note });
  // Only if it wasn't changed or deleted meanwhile.
  store.update((s) => { const y = s.scheduled.find((z) => z.id === x.id); if (y && y.ts === x.ts) y.posted = true; });
}

async function postAll() {
  if (posting) return;
  posting = true;
  lastTry = Date.now();
  try {
    for (const x of waiting()) if (!x.posted && find(x.id)) await post({ ...x });
  } catch { /* no internet: again in a bit */ } finally {
    posting = false;
  }
}

/* ---------- when ---------- */

export function when(at) {
  const d = new Date(at);
  const day = dayKey(d);
  if (day === dayKey()) return `${d.getHours() >= 18 ? 'tonight' : 'today'} at ${time(at)}`;
  if (day === dayKey(new Date(Date.now() + 86400000))) return `tomorrow at ${time(at)}`;
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} at ${time(at)}`;
}

const two = (n) => String(n).padStart(2, '0');
const at = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return +d; };
const quick = () => [['Tonight 9 PM', at(0, 21)], ['Tomorrow 7 AM', at(1, 7)], ['Tomorrow 8 PM', at(1, 20)]].filter(([, t]) => t > Date.now() + 5 * 60000);

/* ---------- writing one ---------- */

// done() runs once it's scheduled (the chat empties its typing box then).
async function compose({ text = '', at: start = 0, id = '' }, done) {
  if (!(await mailbox.canHold())) return toast('Send later isn’t switched on yet. It’s coming soon ⏰');
  if (!id && waiting().length >= MAX_WAITING) return toast('That’s a lot of messages waiting. Let some go out first.');
  const d0 = new Date(start || quick()[0][1]);
  const got = await api.editSheet({
    title: id ? 'Change message' : 'Send later',
    done: id ? 'Save' : 'Schedule',
    body: `
      <label class="field">
        <span class="field__label">Your message</span>
        <textarea class="input" name="text" rows="3" maxlength="2000" required placeholder="Good morning, my love…">${esc(text)}</textarea>
      </label>
      <div class="field"><span class="field__label">When should it arrive?</span>
        <div class="btn-row">${quick().map(([label, t]) => `<button type="button" class="btn btn--small" data-at="${t}">${label}</button>`).join('')}</div>
      </div>
      <div class="later__when">
        <label class="field"><span class="field__label">Day</span><input class="input" type="date" name="day" required value="${dayKey(d0)}" min="${dayKey()}"></label>
        <label class="field"><span class="field__label">Time</span><input class="input" type="time" name="time" required value="${two(d0.getHours())}:${two(d0.getMinutes())}"></label>
      </div>
      <p class="card__hint">It arrives on time even if your phone is off. ${esc(store.nameOf(store.them()))} won’t see that it was scheduled.</p>`,
    onOpen(d) {
      d.querySelectorAll('[data-at]').forEach((b) => b.addEventListener('click', () => {
        const t = new Date(+b.dataset.at);
        d.querySelector('[name="day"]').value = dayKey(t);
        d.querySelector('[name="time"]').value = `${two(t.getHours())}:${two(t.getMinutes())}`;
      }));
    },
  });
  if (!got) return;
  const words = got.text.trim();
  if (!words) return;
  const t = +new Date(`${got.day}T${got.time}`);
  if (!(t >= Date.now() + SOONEST_MS) || t > Date.now() + LATEST_MS) {
    toast(t > Date.now() ? (t > Date.now() + LATEST_MS ? 'Pick a day within the next year' : 'That’s less than a minute away. Pick a later time.') : 'That time has already passed. Pick a later one.');
    return compose({ text: words, at: t || start, id }, done);
  }
  if (id && !find(id)) return toast('That one was already sent');
  const before = id ? { ...find(id) } : null;
  const x = { id: id || store.uid(), text: words, at: t, ts: Date.now(), posted: false };
  store.update((s) => { s.scheduled = [...s.scheduled.filter((y) => y.id !== x.id), x]; });
  done?.();
  try {
    await post(x);
    sfx.play('send');
    toast(`⏰ It arrives ${when(t)}`);
  } catch {
    if (before?.posted) {
      // The server still has the earlier version, so keep showing that one.
      store.update((s) => { s.scheduled = s.scheduled.map((y) => (y.id === id ? before : y)); });
      return toast('Couldn’t reach the server, so the message wasn’t changed. Try again when you’re online.', { ms: 6000 });
    }
    lastTry = Date.now();
    toast(`⏰ Saved for ${when(t)}. You’re offline, so keep Sweet Nest open until it’s back online.`, { ms: 6000 });
  }
}

/* ---------- the ones waiting ---------- */

// The strip above the typing box: { text } or null when nothing is waiting.
function bar() {
  const list = waiting();
  if (!list.length) return null;
  const n = list.length;
  return { text: n === 1 ? `Goes out ${when(list[0].at)}` : `${n} messages waiting · next ${when(list[0].at)}` };
}

const short = (s, n = 60) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

async function open() {
  const list = waiting();
  if (!list.length) return;
  const id = list.length === 1 ? list[0].id : await ask({
    title: 'Waiting to go out',
    actions: [
      ...list.slice(0, 8).map((x) => ({ label: `${short(x.text, 34)} · ${when(x.at)}`, value: x.id })),
      { label: 'Close', value: null, style: 'ghost' },
    ],
  });
  const x = id && find(id);
  if (!x) return;
  const pick = await ask({
    title: `Goes out ${when(x.at)}`,
    text: `“${short(x.text, 240)}”${x.posted ? '' : ' · Not on the server yet: waiting for the internet.'}`,
    actions: [
      { label: 'Change it', value: 'edit' },
      { label: 'Send it now', value: 'now' },
      { label: 'Delete', value: 'del', style: 'danger' },
      { label: 'Close', value: null, style: 'ghost' },
    ],
  });
  if (pick === 'edit') return find(id) ? compose(x) : toast('That one was already sent');
  if (!pick) return;
  const cur = find(id);
  if (!cur) return toast('That one was already sent');
  try {
    // Even one we think isn't on the server might be (the answer got lost), so always ask.
    const gone = await mailbox.release(id);
    if (!gone && cur.posted) { if (find(id)) deliver(cur); return toast('Too late, it was already sent'); }
  } catch {
    return toast('Couldn’t reach the server. Check your internet and try again.');
  }
  drop(id);
  if (pick === 'now') {
    chat.addScheduled({ id: store.uid(), text: cur.text, ts: Date.now(), posted: false });
    push.notifyPartner({ title: `💬 ${store.nameOf(store.me())}`, body: push.preview(cur.text.slice(0, 200)), path: '#/chat' });
    sfx.play('send');
  } else toast('Deleted. It won’t be sent.');
}
