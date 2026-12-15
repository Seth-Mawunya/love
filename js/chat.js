import * as store from './store.js';
import * as link from './link.js';
import * as media from './media.js';
import { esc, toast, hearts, vibrate, chime, time } from './ui.js';
import * as push from './push.js';
import * as mailbox from './mailbox.js';

const BUZZ_TEXT = {
  love: ['💗', 'is thinking of you', 'You sent “thinking of you”'],
  kiss: ['😘', 'sent you a kiss', 'You sent a kiss'],
  hug: ['🤗', 'sent you a big hug', 'You sent a big hug'],
  miss: ['🥺', 'misses you', 'You said you miss them'],
  morning: ['☀️', 'says good morning', 'You said good morning'],
  night: ['🌙', 'says good night, sweet dreams', 'You said good night'],
};
const KINDS = ['text', 'buzz', 'photo', 'voice'];
const REACT = '❤️';
const DOUBLE_TAP_MS = 350;

let api;
let typingTimer = null;
let lastTypingSent = 0;
let onTyping = null;
let flushing = false;
// When each waiting message last went out on the current connection. A message the other phone hasn't
// confirmed goes again after a few seconds (photos and voice notes wait longer: they take a while to arrive).
const sentAt = new Map();
const RETRY_MS = 6000;
const MEDIA_RETRY_MS = 30000;

export function init(appApi) {
  api = appApi;
  link.on('_open', () => {
    media.dropPartial();
    sentAt.clear(); // a new connection: send everything still waiting
    flush();
    sendMyReactions();
  });
  link.on('chat', receive);
  link.on('mchunk', (p) => media.onPiece(p, () => {}));
  link.on('ack', (d) => {
    const ids = new Set(d.ids || []);
    ids.forEach((id) => sentAt.delete(id));
    store.update((s) => s.messages.forEach((m) => { if (ids.has(m.id)) m.st = 'sent'; }));
  });
  link.on('typing', () => onTyping?.());
  setInterval(flush, 3000);
  link.on('react', (d) => applyReactions([[d.id, d.e]]));
  link.on('reacts', (d) => Array.isArray(d.list) && applyReactions(d.list));
}

function applyReactions(list) {
  const them = store.them();
  const byId = new Map(list.filter((x) => Array.isArray(x)).map(([id, e]) => [id, typeof e === 'string' ? e.slice(0, 8) : null]));
  let changed = false;
  const s = store.get();
  s.messages.forEach((m) => {
    if (!byId.has(m.id)) return;
    const e = byId.get(m.id);
    if ((m.react?.[them] || null) === e) return;
    m.react = { ...(m.react || {}) };
    if (e) m.react[them] = e;
    else delete m.react[them];
    changed = true;
    if (e && m.from === store.me()) toast(`${e} ${store.nameOf(them)} loved your message`);
  });
  if (changed) store.update(() => {});
}

function sendMyReactions() {
  const me = store.me();
  const list = store
    .get()
    .messages.slice(-150)
    .filter((m) => m.react?.[me])
    .map((m) => [m.id, m.react[me]]);
  if (list.length) link.send({ t: 'reacts', list });
}

function toggleReaction(id) {
  const me = store.me();
  let e = null;
  store.update((s) => {
    const m = s.messages.find((x) => x.id === id);
    if (!m || m.kind === 'buzz') return;
    m.react = { ...(m.react || {}) };
    if (m.react[me]) delete m.react[me];
    else m.react[me] = e = REACT;
  });
  link.send({ t: 'react', id, e });
  if (e) hearts(e, 5);
}

function add(text, kind, extra = {}) {
  const m = { id: store.uid(), from: store.me(), text, kind, ts: Date.now(), st: 'queued', ...extra };
  store.update((s) => { s.messages.push(m); });
  flush();
  return m;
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
  toast(`${emoji} Sent to ${store.nameOf(store.them())}`);
}

async function sendMedia(kind, data, extra = {}) {
  const id = store.uid();
  await media.put(id, data);
  add('', kind, { media: id, ...extra });
  const what = kind === 'photo' ? '📷 sent you a photo' : '🎤 sent you a voice note';
  push.notifyPartner({ title: `${kind === 'photo' ? '📷' : '🎤'} ${store.nameOf(store.me())}`, body: what.slice(3), path: '#/chat' });
}

// Send anything still waiting.
const REBOX_MS = 3 * 86400000; // the mailbox keeps things 30 days; post again if still unconfirmed after 3
let boxing = false;

// Apart: everything goes to the mailbox. Photos and voice notes are uploaded first, then the message.
async function boxFlush() {
  if (boxing) return;
  boxing = true;
  try {
    const me = store.me();
    const now = Date.now();
    const due = store.get().messages.filter((m) => m.from === me && m.st === 'queued' && now - (m.boxed || 0) > REBOX_MS);
    const q = [];
    for (const m of due) {
      if (m.media && !m.up) {
        const data = await media.get(m.media);
        if (!data) continue;
        try {
          await mailbox.putBlob(m.media, data);
        } catch {
          continue; // no internet right now: try again on the next round
        }
        store.update((s) => { const x = s.messages.find((y) => y.id === m.id); if (x) x.up = true; });
      }
      q.push(m);
    }
    if (!q.length || link.isOnline()) return;
    link.send({ t: 'chat', msgs: q.map(({ id, text, kind, ts, media: mid, dur }) => ({ id, text, kind, ts, media: mid, dur })) });
    const ids = new Set(q.map((m) => m.id));
    store.update((s) => s.messages.forEach((m) => { if (ids.has(m.id)) m.boxed = now; }));
  } finally {
    boxing = false;
  }
}

// A photo or voice note that came through the mailbox: fetch it from the server, then take the message.
const fetching = new Set();
function fetchMedia(list) {
  list.forEach((m) => {
    if (fetching.has(m.media)) return;
    fetching.add(m.media);
    mailbox
      .getBlob(m.media)
      .then(async (data) => {
        if (!data || media.has(m.media)) return;
        await media.put(m.media, data);
        receive({ msgs: [m] });
      })
      .catch(() => {})
      .finally(() => fetching.delete(m.media));
  });
}

async function flush() {
  if (!link.isOnline()) return boxFlush();
  if (flushing) return;
  flushing = true;
  try {
    const me = store.me();
    const now = Date.now();
    const due = (m) => now - (sentAt.get(m.id) || 0) >= (m.media ? MEDIA_RETRY_MS : RETRY_MS);
    const q = store.get().messages.filter((m) => m.from === me && m.st === 'queued' && due(m));
    if (!q.length) return;
    q.forEach((m) => sentAt.set(m.id, now));
    for (const m of q) {
      if (!m.media) continue;
      const data = await media.get(m.media);
      if (data) media.sendPieces(link.send, m.media, data);
    }
    link.send({ t: 'chat', msgs: q.map(({ id, text, kind, ts, media: mid, dur }) => ({ id, text, kind, ts, media: mid, dur })) });
  } finally {
    flushing = false;
  }
}

function receive(d) {
  const them = store.them();
  const have = new Set(store.get().messages.map((m) => m.id));
  const valid = (d.msgs || []).filter((m) => m && typeof m.id === 'string' && typeof m.text === 'string' && KINDS.includes(m.kind || 'text'));
  // Photos and voice notes only count once all their pieces are here; otherwise they get sent again.
  const ready = valid.filter((m) => !m.media || media.has(m.media));
  const missing = valid.filter((m) => typeof m.media === 'string' && !media.has(m.media));
  if (missing.length) fetchMedia(missing);
  link.send({ t: 'ack', ids: ready.map((m) => m.id) });
  const incoming = ready.filter((m) => !have.has(m.id));
  if (!incoming.length) return;

  const onChat = api.route() === 'chat' && !document.hidden;
  store.update((s) => {
    incoming.forEach((m) =>
      s.messages.push({
        id: m.id,
        from: them,
        text: m.text.slice(0, 4000),
        kind: m.kind || 'text',
        ts: +m.ts || Date.now(),
        st: 'got',
        ...(m.media ? { media: String(m.media) } : {}),
        ...(m.dur ? { dur: Math.min(600, +m.dur || 0) } : {}),
      })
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
    const label = latest.kind === 'photo' ? '📷 Photo' : latest.kind === 'voice' ? '🎤 Voice note' : latest.text.slice(0, 80);
    if (!onChat) toast(`💬 ${name}: ${label}`, { onClick: () => api.go('#/chat') });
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

const fmtDur = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function messageHtml(m, me) {
  const mine = m.from === me;
  let body;
  if (m.kind === 'buzz') {
    const [emoji, words, mineWords] = BUZZ_TEXT[m.text] || BUZZ_TEXT.love;
    body = `<p class="msg__bubble">${emoji} ${esc(mine ? mineWords : `${store.nameOf(m.from)} ${words}`)}</p>`;
  } else if (m.kind === 'photo') {
    body = `<button type="button" class="msg__photo" data-open="${esc(m.media)}"><img data-media="${esc(m.media)}" alt="Photo from ${esc(store.nameOf(m.from))}"></button>`;
  } else if (m.kind === 'voice') {
    body = `<div class="msg__bubble msg__voice">🎤 ${fmtDur(m.dur || 0)}<audio controls preload="metadata" data-media="${esc(m.media)}"></audio></div>`;
  } else {
    body = `<p class="msg__bubble">${esc(m.text)}</p>`;
  }
  const reacts = Object.values(m.react || {});
  const tick = mine ? (m.st === 'queued' ? ' · ✓' : ' · ✓✓') : '';
  return `<li class="msg ${mine ? 'msg--me' : ''} ${m.kind === 'buzz' ? 'msg--buzz' : ''}" data-id="${esc(m.id)}">
    ${body}
    ${reacts.length ? `<span class="msg__react" aria-label="Reactions">${reacts.join('')}</span>` : ''}
    <span class="msg__meta">${time(m.ts)}${tick}</span>
  </li>`;
}

function openPhoto(id) {
  media.get(id).then((src) => {
    if (!src) return;
    const d = document.createElement('dialog');
    d.className = 'photo-view';
    d.innerHTML = `<img alt="Photo"><button class="btn" type="button">Close</button>`;
    d.querySelector('img').src = src;
    d.addEventListener('click', () => d.close());
    d.addEventListener('close', () => d.remove());
    document.body.appendChild(d);
    d.showModal();
  });
}

export function render(view) {
  view.classList.add('view--fill');
  const them = store.them();
  view.innerHTML = `
    <section class="chat" aria-label="Chat with ${esc(store.nameOf(them))}">
      <ol class="chat__list" id="msgs"></ol>
      <p class="chat__typing" id="typing" aria-live="polite"></p>
      <form class="chat__form" id="chat-form">
        <label class="btn btn--icon" title="Send a photo">
          <span aria-hidden="true">📷</span><span class="sr-only">Send a photo</span>
          <input type="file" accept="image/*" id="photo" hidden>
        </label>
        <button class="btn btn--icon" type="button" id="mic" title="Record a voice note"><span aria-hidden="true">🎤</span><span class="sr-only">Record a voice note</span></button>
        <label class="sr-only" for="msg">Message</label>
        <input class="input" id="msg" autocomplete="off" maxlength="2000" placeholder="Say something sweet…" enterkeyhint="send">
        <button class="btn btn--primary" type="submit">Send</button>
      </form>
      <div class="rec" id="rec" hidden>
        <span class="rec__dot" aria-hidden="true"></span>
        <span id="rec-time">0:00</span>
        <button class="btn btn--ghost" type="button" id="rec-cancel">Cancel</button>
        <button class="btn btn--primary" type="button" id="rec-send">Send 🎤</button>
      </div>
    </section>`;

  const list = view.querySelector('#msgs');
  const input = view.querySelector('#msg');
  const typing = view.querySelector('#typing');
  const form = view.querySelector('#chat-form');
  const recBar = view.querySelector('#rec');
  let lastSig = '';

  const fillMedia = () => {
    list.querySelectorAll('[data-media]').forEach((el) => {
      if (el.getAttribute('src')) return;
      media.get(el.dataset.media).then((src) => {
        if (el.tagName === 'IMG') {
          el.addEventListener('load', () => {
            if (list.scrollHeight - list.scrollTop - list.clientHeight < el.clientHeight + 160) list.scrollTop = list.scrollHeight;
          }, { once: true });
        }
        if (src) el.src = src;
        else if (el.tagName === 'IMG') el.alt = 'Photo still arriving…';
      });
    });
  };

  const draw = () => {
    const me = store.me();
    const msgs = store.get().messages.slice(-300);
    const sig = msgs.map((m) => m.id + m.st + JSON.stringify(m.react || '')).join('|');
    if (sig === lastSig) return;
    lastSig = sig;
    if (!msgs.length) {
      list.innerHTML = `<li class="chat__empty">No messages yet.<br>Send ${esc(store.nameOf(them))} something sweet 💌<br><br><small>Messages, photos and voice notes arrive even when ${esc(store.nameOf(them))}’s app is closed. Double-tap a message to ❤️ it.</small></li>`;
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
    fillMedia();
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

  // double-tap to ❤️, tap a photo to see it big
  let lastTap = { id: null, at: 0 };
  list.addEventListener('click', (e) => {
    if (e.target.closest('audio')) return;
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const now = Date.now();
    if (lastTap.id === li.dataset.id && now - lastTap.at < DOUBLE_TAP_MS) {
      lastTap = { id: null, at: 0 };
      toggleReaction(li.dataset.id);
      return;
    }
    lastTap = { id: li.dataset.id, at: now };
    const photo = e.target.closest('[data-open]');
    if (photo) setTimeout(() => lastTap.id === li.dataset.id && openPhoto(photo.dataset.open), DOUBLE_TAP_MS);
  });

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

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    sendText(text);
    input.value = '';
    input.focus();
    list.scrollTop = list.scrollHeight;
  });

  // photos
  view.querySelector('#photo').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      toast('📷 Getting your photo ready…', { ms: 1500 });
      await sendMedia('photo', await media.compressPhoto(file));
      list.scrollTop = list.scrollHeight;
    } catch (err) {
      toast(err.message || 'Couldn’t send that photo');
    }
  });

  // voice notes
  let rec = null;
  let recTimer = null;
  const showRec = (on) => {
    recBar.hidden = !on;
    form.hidden = on;
    clearInterval(recTimer);
    if (on) {
      const t = view.querySelector('#rec-time');
      recTimer = setInterval(() => { t.textContent = fmtDur(Math.floor((Date.now() - rec.started) / 1000)); }, 250);
    }
  };
  view.querySelector('#mic').addEventListener('click', async () => {
    try {
      rec = await media.startRecording();
      showRec(true);
    } catch (err) {
      toast(err.name === 'NotAllowedError' ? 'Allow the microphone to send voice notes' : err.message || 'Couldn’t start recording');
    }
  });
  view.querySelector('#rec-cancel').addEventListener('click', async () => {
    showRec(false);
    await rec?.cancel();
    rec = null;
  });
  view.querySelector('#rec-send').addEventListener('click', async () => {
    showRec(false);
    const out = await rec?.stop();
    rec = null;
    if (out?.data) await sendMedia('voice', out.data, { dur: out.dur });
  });

  return () => {
    unsub();
    document.removeEventListener('visibilitychange', onVis);
    onTyping = null;
    clearInterval(recTimer);
    rec?.cancel();
  };
}
