import * as store from './store.js';
import * as link from './link.js';
import { esc, toast, hearts, vibrate, chime, time } from './ui.js';
import * as push from './push.js';

const BUZZ_TEXT = {
  love: ['💗', 'is thinking of you', 'You sent “thinking of you”'],
  kiss: ['😘', 'sent you a kiss', 'You sent a kiss'],
  hug: ['🤗', 'sent you a big hug', 'You sent a big hug'],
  miss: ['🥺', 'misses you', 'You said you miss them'],
};

let api;
let typingTimer = null;
let lastTypingSent = 0;
let onTyping = null;

export function init(appApi) {
  api = appApi;
  link.on('_open', flush);
  link.on('chat', receive);
  link.on('ack', (d) => {
    const ids = new Set(d.ids || []);
    store.update((s) => s.messages.forEach((m) => { if (ids.has(m.id)) m.st = 'sent'; }));
  });
  link.on('typing', () => onTyping?.());
}

function add(text, kind) {
  const m = { id: store.uid(), from: store.me(), text, kind, ts: Date.now(), st: 'queued' };
  store.update((s) => { s.messages.push(m); });
  flush();
}

export function sendText(text) {
  add(text, 'text');
  push.notifyPartner({ title: `💬 ${store.nameOf(store.me())}`, body: push.preview(text.slice(0, 200)), path: '#/chat' });
}

export function sendBuzz(k) {
  const [emoji, words] = BUZZ_TEXT[k] || BUZZ_TEXT.love;
  add(k, 'buzz');
  push.notifyPartner({ title: `${emoji} ${store.nameOf(store.me())}`, body: words, path: '#/chat' });
  hearts(emoji, 8);
  toast(link.isOnline() ? `${emoji} Sent to ${store.nameOf(store.them())}` : `${emoji} Saved — it’ll fly over when you’re both here`);
}

// Send anything still waiting. Messages wait on this phone until both apps are open.
function flush() {
  if (!link.isOnline()) return;
  const me = store.me();
  const q = store.get().messages.filter((m) => m.from === me && m.st === 'queued');
  if (!q.length) return;
  link.send({ t: 'chat', msgs: q.map(({ id, text, kind, ts }) => ({ id, text, kind, ts })) });
}

function receive(d) {
  const them = store.them();
  const have = new Set(store.get().messages.map((m) => m.id));
  const incoming = (d.msgs || []).filter(
    (m) => m && typeof m.id === 'string' && typeof m.text === 'string' && !have.has(m.id)
  );
  link.send({ t: 'ack', ids: (d.msgs || []).map((m) => m.id) });
  if (!incoming.length) return;

  const onChat = api.route() === 'chat' && !document.hidden;
  store.update((s) => {
    incoming.forEach((m) =>
      s.messages.push({ id: m.id, from: them, text: m.text.slice(0, 4000), kind: m.kind === 'buzz' ? 'buzz' : 'text', ts: +m.ts || Date.now(), st: 'got' })
    );
    s.messages.sort((a, b) => a.ts - b.ts);
    if (!onChat) s.unread += incoming.length;
  });

  const name = store.nameOf(them);
  const latest = incoming[incoming.length - 1];
  const freshBuzz = incoming.find((m) => m.kind === 'buzz' && Date.now() - m.ts < 120000);
  if (freshBuzz) {
    const [emoji, words] = BUZZ_TEXT[freshBuzz.text] || BUZZ_TEXT.love;
    hearts(emoji, 22);
    vibrate([200, 100, 200, 100, 300]);
    chime('buzz');
    toast(`${emoji} ${name} ${words}`, { onClick: () => api.go('#/chat') });
  } else {
    chime('msg');
    vibrate(80);
    if (!onChat) toast(`💬 ${name}: ${latest.text.slice(0, 80)}`, { onClick: () => api.go('#/chat') });
  }
}

function dayLabel(ts) {
  const d = new Date(ts);
  const today = new Date();
  const yest = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yest.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

function messageHtml(m, me) {
  const mine = m.from === me;
  let body = esc(m.text);
  if (m.kind === 'buzz') {
    const [emoji, words, mineWords] = BUZZ_TEXT[m.text] || BUZZ_TEXT.love;
    body = `${emoji} ${esc(mine ? mineWords : `${store.nameOf(m.from)} ${words}`)}`;
  }
  const tick = mine ? (m.st === 'queued' ? ' · 🕓 waiting' : ' · ✓✓') : '';
  return `<li class="msg ${mine ? 'msg--me' : ''} ${m.kind === 'buzz' ? 'msg--buzz' : ''}">
    <p class="msg__bubble">${body}</p>
    <span class="msg__meta">${time(m.ts)}${tick}</span>
  </li>`;
}

export function render(view) {
  view.classList.add('view--fill');
  const them = store.them();
  view.innerHTML = `
    <section class="chat" aria-label="Chat with ${esc(store.nameOf(them))}">
      <ol class="chat__list" id="msgs"></ol>
      <p class="chat__typing" id="typing" aria-live="polite"></p>
      <form class="chat__form" id="chat-form">
        <label class="sr-only" for="msg">Message</label>
        <input class="input" id="msg" autocomplete="off" maxlength="2000" placeholder="Say something sweet…" enterkeyhint="send">
        <button class="btn btn--primary" type="submit">Send</button>
      </form>
    </section>`;

  const list = view.querySelector('#msgs');
  const input = view.querySelector('#msg');
  const typing = view.querySelector('#typing');

  const draw = () => {
    const me = store.me();
    const msgs = store.get().messages.slice(-300);
    if (!msgs.length) {
      list.innerHTML = `<li class="chat__empty">No messages yet.<br>Send ${esc(store.nameOf(them))} something sweet 💌<br><br><small>Messages wait on your phone until you’re both in the app.</small></li>`;
      return;
    }
    let lastDay = '';
    let html = '';
    msgs.forEach((m) => {
      const day = dayLabel(m.ts);
      if (day !== lastDay) {
        html += `<li class="chat__day">${day}</li>`;
        lastDay = day;
      }
      html += messageHtml(m, me);
    });
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
    list.innerHTML = html;
    if (nearBottom || !draw.done) list.scrollTop = list.scrollHeight;
    draw.done = true;
  };

  const clearUnread = () => {
    if (store.get().unread && !document.hidden) store.update((s) => { s.unread = 0; });
  };

  draw();
  clearUnread();
  const unsub = store.subscribe(() => {
    draw();
    clearUnread();
  });
  const onVis = () => clearUnread();
  document.addEventListener('visibilitychange', onVis);

  onTyping = () => {
    typing.textContent = `${store.nameOf(them)} is typing…`;
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => { typing.textContent = ''; }, 3500);
  };

  input.addEventListener('input', () => {
    if (Date.now() - lastTypingSent > 2500) {
      lastTypingSent = Date.now();
      link.send({ t: 'typing' });
    }
  });

  view.querySelector('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    sendText(text);
    input.value = '';
    input.focus();
    list.scrollTop = list.scrollHeight;
  });

  return () => {
    unsub();
    document.removeEventListener('visibilitychange', onVis);
    onTyping = null;
  };
}
