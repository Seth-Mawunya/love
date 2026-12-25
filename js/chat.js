import * as store from './store.js';
import * as link from './link.js';
import * as media from './media.js';
import { esc, toast, hearts, vibrate, chime, time, ask } from './ui.js';
import * as push from './push.js';
import * as mailbox from './mailbox.js';
import { ICONS } from './icons.js';
import * as sfx from './sound.js';
import * as tune from './tune.js';
import * as lock from './lock.js';

const BUZZ_TEXT = {
  love: ['💗', 'is thinking of you', 'You sent “thinking of you”'],
  kiss: ['😘', 'sent you a kiss', 'You sent a kiss'],
  hug: ['🤗', 'sent you a big hug', 'You sent a big hug'],
  miss: ['🥺', 'misses you', 'You said you miss them'],
  morning: ['☀️', 'says good morning', 'You said good morning'],
  night: ['🌙', 'says good night, sweet dreams', 'You said good night'],
};
const KINDS = ['text', 'buzz', 'photo', 'voice', 'game', 'loc', 'task'];
let gameInfo = () => null; // set by the games: what a game card shows right now
export const setGameInfo = (fn) => { gameInfo = fn; };
// Set by where.js: the location card ({ html, sig }) and "share and ask" for the + menu.
let locCard = { view: () => null, share: () => {} };
export const setLocation = (l) => { locCard = l; };
// Set by tasks.js: what a task card shows right now ({ html, sig }), and "give a task" for the + menu.
let taskCard = { card: () => null, give: () => {}, open: () => {} };
export const setTasks = (t) => { taskCard = t; };
// Set by later.js: write a message for later, the ones waiting, and the strip that says so.
let later = { compose: () => {}, open: () => {}, bar: () => null };
export const setLater = (l) => { later = l; };
// Set by extras.js: messages kept in "Best of us" ⭐.
let stars = { has: () => false, toggle: () => {}, drop: () => {} };
export const setStars = (s) => { stars = s; };
const REACT = '❤️';
const DOUBLE_TAP_MS = 350;
const GROUP_MS = 3 * 60000; // messages from the same person this close together sit in one group, like iMessage
const STAMP_MS = 60 * 60000; // a centred time line shows after an hour of quiet
// Only emoji (up to 3) shows big with no bubble, like iMessage
const BIG_EMOJI = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u;
// The + tray: little extras, like the apps row in iMessage
const TRAY = [
  ['photo', ICONS.camera, 'Photos'],
  ['buzz:love', '💗', 'Thinking of you'],
  ['buzz:kiss', '😘', 'Kiss'],
  ['buzz:hug', '🤗', 'Hug'],
  ['buzz:miss', '🥺', 'Miss you'],
  ['tune', '🎵', 'Listen together'],
  ['watch', '📺', 'Watch together'],
  ['go:#/games', '🎮', 'Games'],
  ['loc', '📍', 'Location'],
  ['task', '📝', 'Give a task'],
  ['go:#/love', '💌', 'Love notes'],
  ['later', '⏰', 'Send later'],
];

let api;
let replyTo = null; // the message being answered (its id), shown above the typing box
let setReply = null;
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
  link.on('unsend', (d) => typeof d.id === 'string' && removeMessage(d.id, store.them(), +d.ts));
  link.on('read', (d) => {
    const ts = +d.ts || 0;
    if (ts > store.get().readTs) store.update((s) => { s.readTs = ts; s.readAt = +d.at || Date.now(); s.readOn = d.on !== false; });
    else if (d.on === false && store.get().readOn !== false) store.update((s) => { s.readOn = false; });
  });
  link.on('reacts', (d) => Array.isArray(d.list) && applyReactions(d.list));
  // 3 wrong codes on the lock screen: tell them, with a photo of who was trying (see lock.js).
  lock.setIntruderHandler(async ({ photo, at }) => {
    const mine = store.nameOf(store.me());
    add(`🚨 Someone typed the wrong code 3 times on ${mine}’s phone at ${time(at)}.${photo ? ' This is who was trying:' : ' No photo: the camera wasn’t allowed on this phone.'}`, 'text');
    if (photo) await sendMedia('photo', photo, {}, { quiet: true });
    push.notifyPartner({ title: '🚨 Sweet Nest', body: `Someone is trying to open ${mine}’s Sweet Nest`, path: '#/chat' });
  });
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

// Unsend: the message turns into "… unsent a message" on both phones, and its photo or voice note is deleted.
function removeMessage(id, from, ts) {
  let mediaId = null;
  store.update((s) => {
    let m = s.messages.find((x) => x.id === id);
    if (!m) {
      // Not here yet (it's still on its way): keep a marker so it's dropped when it arrives.
      m = { id, from, kind: 'text', text: '', ts: ts || Date.now(), st: 'got' };
      s.messages.push(m);
      s.messages.sort((a, b) => a.ts - b.ts);
    }
    if (m.from !== from) return; // only the sender can unsend
    mediaId = m.media || null;
    m.del = true;
    m.text = '';
    delete m.media;
    delete m.react;
    delete m.re;
    if (m.st === 'queued') m.st = 'sent'; // never went out: nothing more to send
  });
  stars.drop(id); // unsent means gone from "Best of us" too
  if (mediaId) media.remove(mediaId).catch(() => {});
}

export function unsend(id) {
  const m = store.get().messages.find((x) => x.id === id);
  if (!m || m.from !== store.me() || m.del) return;
  removeMessage(id, store.me());
  link.send({ t: 'unsend', id, ts: m.ts });
}

// "Read": once their newest messages are on my screen, tell their phone.
function markRead() {
  const s = store.get();
  const them = store.them();
  let newest = 0;
  for (let i = s.messages.length - 1; i >= 0; i--) {
    const m = s.messages[i];
    if (m.from === them && !m.del) { newest = m.ts; break; }
  }
  if (!newest || newest <= s.readSent) return;
  store.update((x) => { x.readSent = newest; });
  link.send(s.readReceipts ? { t: 'read', ts: newest, at: Date.now() } : { t: 'read', on: false });
}

// One line about a message, for the reply quote: the words, or what it was.
function snippet(m) {
  if (!m) return 'Original message not found';
  if (m.del) return 'Unsent message';
  if (m.kind === 'photo') return '📷 Photo';
  if (m.kind === 'voice') return `🎤 Voice note${m.dur ? ' · ' + fmtDur(m.dur) : ''}`;
  if (m.kind === 'buzz') return (BUZZ_TEXT[m.text] || BUZZ_TEXT.love)[0];
  if (m.kind === 'game') return `🎮 ${m.text}`;
  if (m.kind === 'loc') return '📍 Location';
  if (m.kind === 'task') return `📝 ${m.text}`;
  return m.text.slice(0, 120);
}

// Lifetime counts, for the badges: they keep going when old messages are tidied out of the chat.
function count(s, m) {
  if (['game', 'loc', 'task'].includes(m.kind)) return;
  const c = s.counts;
  c.msg[m.from]++;
  if (m.kind === 'photo' || m.kind === 'voice') c[m.kind][m.from]++;
  else if (m.kind === 'buzz' && m.text === 'night') c.night[m.from]++;
}

// A "Send later" message whose moment came. posted: the server already delivered it, so nothing to send.
export function addScheduled({ id, text, ts, posted }) {
  if (store.get().messages.some((m) => m.id === id)) return;
  const m = { id, from: store.me(), text, kind: 'text', ts, st: 'queued', ...(posted ? { boxed: Date.now() } : {}) };
  store.update((s) => { s.messages.push(m); s.messages.sort((a, b) => a.ts - b.ts); count(s, m); });
  flush();
}

function add(text, kind, extra = {}) {
  const m = { id: store.uid(), from: store.me(), text, kind, ts: Date.now(), st: 'queued', ...extra };
  store.update((s) => { s.messages.push(m); count(s, m); });
  flush();
  return m;
}

export function sendText(text, re) {
  add(text, 'text', re ? { re } : {});
  sfx.play('send');
  push.notifyPartner({ title: `💬 ${store.nameOf(store.me())}`, body: push.preview(text.slice(0, 200)), path: '#/chat' });
}

// A game card in the chat, like iMessage games. Only the newest card of each game is shown,
// and it always shows the game as it is now, so the chat doesn't fill up with old moves.
export function sendGameCard(gameId, title) {
  add(title, 'game', { g: gameId });
}

// The location card: like a game card, only the newest one shows, and it always shows where you are now.
export function sendLocCard() {
  add('Location', 'loc');
}

// A task you gave them. The card always shows the task as it is now: still to do, or done.
export function sendTaskCard(taskId, title) {
  add(title, 'task', { g: taskId });
}

export function sendBuzz(k) {
  const [emoji, words] = BUZZ_TEXT[k] || BUZZ_TEXT.love;
  add(k, 'buzz');
  push.notifyPartner({ title: `${emoji} ${store.nameOf(store.me())}`, body: words, path: '#/chat' });
  hearts(emoji, 8);
  toast(`${emoji} Sent to ${store.nameOf(store.them())}`);
}

async function sendMedia(kind, data, extra = {}, { quiet = false } = {}) {
  if (replyTo && !quiet) { extra = { ...extra, re: replyTo }; setReply?.(null); }
  const id = store.uid();
  await media.put(id, data);
  add('', kind, { media: id, ...extra });
  if (quiet) return;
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
    const due = store.get().messages.filter((m) => m.from === me && m.st === 'queued' && !m.del && now - (m.boxed || 0) > REBOX_MS);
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
    link.send({ t: 'chat', msgs: q.map(({ id, text, kind, ts, media: mid, dur, g, re }) => ({ id, text, kind, ts, media: mid, dur, g, re })) });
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
    const q = store.get().messages.filter((m) => m.from === me && m.st === 'queued' && !m.del && due(m));
    if (!q.length) return;
    q.forEach((m) => sentAt.set(m.id, now));
    for (const m of q) {
      if (!m.media) continue;
      const data = await media.get(m.media);
      if (data) media.sendPieces(link.send, m.media, data);
    }
    link.send({ t: 'chat', msgs: q.map(({ id, text, kind, ts, media: mid, dur, g, re }) => ({ id, text, kind, ts, media: mid, dur, g, re })) });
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
        ...(m.g ? { g: String(m.g).slice(0, 18) } : {}),
        ...(typeof m.re === 'string' ? { re: m.re.slice(0, 40) } : {}),
      })
    );
    incoming.forEach((m) => count(s, { from: them, kind: m.kind || 'text', text: m.text }));
    s.messages.sort((a, b) => a.ts - b.ts);
    if (!onChat) s.unread += incoming.length;
  });

  const name = store.nameOf(them);
  const latest = incoming[incoming.length - 1];
  if (incoming.every((m) => m.kind === 'game' || m.kind === 'loc' || m.kind === 'task')) return; // the game (or the map, or the task) makes its own sound and note
  const freshBuzz = incoming.find((m) => m.kind === 'buzz' && Date.now() - m.ts < 120000);
  if (freshBuzz) {
    const [emoji, words] = BUZZ_TEXT[freshBuzz.text] || BUZZ_TEXT.love;
    hearts(emoji, 22);
    vibrate([200, 100, 200, 100, 300]);
    chime('buzz');
    toast(`${emoji} ${name} ${words}`, { onClick: () => api.go('#/chat') });
  } else {
    sfx.play('receive');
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

function messageHtml(m, me, { tail, status, byId, fresh = false }) {
  const mine = m.from === me;
  let body;
  let cls = '';
  if (m.del) {
    cls = 'msg--gone';
    body = `<p class="msg__gone">${mine ? 'You' : esc(store.nameOf(m.from))} unsent a message</p>`;
  } else if (m.kind === 'buzz') {
    const [emoji, words, mineWords] = BUZZ_TEXT[m.text] || BUZZ_TEXT.love;
    cls = 'msg--buzz';
    body = `<div class="msg__buzz"><span class="msg__buzz-emoji" aria-hidden="true">${emoji}</span><span class="msg__buzz-text">${esc(mine ? mineWords : `${store.nameOf(m.from)} ${words}`)}</span></div>`;
  } else if (m.kind === 'photo') {
    cls = 'msg--photo';
    body = `<button type="button" class="msg__photo" data-open="${esc(m.media)}"><img data-media="${esc(m.media)}" alt="Photo from ${esc(store.nameOf(m.from))}"></button>`;
  } else if (m.kind === 'loc') {
    const v = locCard.view();
    cls = 'msg--game msg--loc';
    body = v ? `<button type="button" class="gcard lcard" data-where>${v.html}</button>` : '<p class="msg__bubble">📍 Location</p>';
  } else if (m.kind === 'task') {
    const v = taskCard.card(m.g);
    cls = 'msg--game msg--task';
    body = v ? `<button type="button" class="gcard tcard" data-task="${esc(m.g)}">${v.html}</button>` : `<p class="msg__bubble">📝 ${esc(m.text)}</p>`;
  } else if (m.kind === 'game') {
    const info = gameInfo(m.g);
    cls = 'msg--game';
    const who = mine ? 'You played' : `${esc(store.nameOf(m.from))} played`;
    body = info
      ? `<button type="button" class="gcard ${info.yours ? 'gcard--yours' : ''} ${info.result ? 'gcard--' + info.result : ''}" data-game="${esc(m.g)}">
          <span class="gcard__art">${info.preview || `<span class="gcard__emoji">${info.emoji}</span>`}
            ${info.result ? `<span class="gcard__stamp" aria-hidden="true">${info.result === 'won' ? '🏆' : info.result === 'lost' ? '<span class="gcard__x">✕</span>' : '🤝'}</span>` : ''}
          </span>
          <span class="gcard__cap">
            <strong>${info.emoji} ${esc(info.title)}</strong>
            <span class="gcard__status">${esc(info.status)}</span>
            ${info.forfeit ? `<span class="gcard__forfeit">😈 ${info.forfeit.mine ? 'Your forfeit' : `${esc(store.nameOf(store.them()))}’s forfeit`}${info.forfeit.done ? ' (done ✓)' : ''}: ${esc(info.forfeit.text)}</span>` : ''}
            <small>${who} · ${info.yours ? 'Tap to play' : 'Tap to open'}</small>
          </span>
        </button>`
      : `<p class="msg__bubble">🎮 ${esc(m.text)}</p>`;
  } else if (m.kind === 'voice') {
    body = `<div class="msg__bubble msg__voice"><span>${ICONS.mic} ${fmtDur(m.dur || 0)}</span><audio controls preload="metadata" data-media="${esc(m.media)}"></audio></div>`;
  } else if (BIG_EMOJI.test((m.text || '').trim())) {
    cls = 'msg--emoji';
    body = `<p class="msg__emoji">${esc(m.text.trim())}</p>`;
  } else {
    body = `<p class="msg__bubble">${esc(m.text)}</p>`;
  }
  const reacts = Object.values(m.react || {});
  if (!m.del && stars.has(m.id)) reacts.push('⭐');
  const orig = m.re && !m.del ? byId.get(m.re) : null;
  const quote = m.re && !m.del
    ? `<button type="button" class="msg__quote" data-goto="${esc(m.re)}"><strong>${orig ? (orig.from === me ? 'You' : esc(store.nameOf(orig.from))) : ''}</strong><span>${esc(snippet(orig))}</span></button>`
    : '';
  return `<li class="msg ${mine ? 'msg--me' : 'msg--them'} ${cls} ${tail ? 'msg--tail' : ''} ${quote ? 'msg--reply' : ''} ${fresh ? 'msg--new' : ''}" data-id="${esc(m.id)}">
    <div class="msg__wrap">
      ${quote}
      ${body}
      ${reacts.length ? `<span class="msg__react" aria-label="${reacts.includes('⭐') ? 'In Best of us' : 'Loved'}">${reacts.join('')}</span>` : ''}
    </div>
    <span class="msg__time">${time(m.ts)}</span>
    ${status ? `<span class="msg__status">${status}</span>` : ''}
  </li>`;
}

export function openPhoto(id) {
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
  view.classList.add('view--fill', 'view--chat');
  const them = store.them();
  view.innerHTML = `
    <section class="chat" aria-label="Chat with ${esc(store.nameOf(them))}">
      <div class="nudge" id="nudge" hidden></div>
      <ol class="chat__list" id="msgs"></ol>
      <div class="typing" id="typing" hidden><span class="typing__dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="sr-only" aria-live="polite" id="typing-text"></span></div>
      <div class="tray" id="tray" hidden>
        ${TRAY.map(([k, icon, label]) =>
          k === 'photo'
            ? `<label class="tray__item"><span class="tray__icon tray__icon--photo">${icon}</span><span>${label}</span><input type="file" accept="image/*" id="photo" hidden></label>`
            : `<button type="button" class="tray__item" data-tray="${k}"><span class="tray__icon">${icon}</span><span>${label}</span></button>`
        ).join('')}
      </div>
      <button class="laterbar" type="button" id="laterbar" hidden></button>
      <div class="replybar" id="replybar" hidden></div>
      <form class="composer" id="chat-form">
        <button class="composer__plus" type="button" id="plus" aria-label="More: photos, kisses, games" aria-expanded="false" aria-controls="tray">${ICONS.plus}</button>
        <div class="composer__field">
          <label class="sr-only" for="msg">Message</label>
          <input id="msg" autocomplete="off" maxlength="2000" placeholder="Message ${esc(store.nameOf(them))}" enterkeyhint="send">
          <button class="composer__send" type="submit" id="send" aria-label="Send" hidden>${ICONS.up}</button>
          <button class="composer__mic" type="button" id="mic" aria-label="Record a voice note">${ICONS.mic}</button>
        </div>
      </form>
      <div class="rec" id="rec" hidden>
        <button class="composer__plus" type="button" id="rec-cancel" aria-label="Cancel voice note">✕</button>
        <div class="rec__pill"><span class="rec__dot" aria-hidden="true"></span><span id="rec-time">0:00</span><span class="rec__hint">Recording…</span></div>
        <button class="composer__send composer__send--big" type="button" id="rec-send" aria-label="Send voice note">${ICONS.up}</button>
      </div>
    </section>`;

  const list = view.querySelector('#msgs');
  const input = view.querySelector('#msg');
  const nudge = view.querySelector('#nudge');
  // A banner at the top of the chat when notifications can't reach this phone, or theirs.
  const showNudge = () => {
    const name = esc(store.nameOf(them));
    const st = push.state();
    const snoozed = Date.now() - (store.get().push.nudgeTs || 0) < 3 * 86400000;
    let html = '';
    if (st === 'off' && !snoozed) {
      html = `<span class="nudge__icon" aria-hidden="true">🔔</span>
        <span class="nudge__text"><strong>Know when ${name} texts you</strong>Turn on notifications so you hear about messages and game moves when the app is closed.</span>
        <button class="nudge__btn" type="button" id="nudge-on">Turn on</button>
        <button class="nudge__x" type="button" id="nudge-x" aria-label="Not now">✕</button>`;
    } else if (st === 'blocked' && !snoozed) {
      html = `<span class="nudge__icon" aria-hidden="true">🔕</span>
        <span class="nudge__text"><strong>Notifications are blocked</strong>Open your phone’s Settings → Notifications → Sweet Nest and allow them.</span>
        <button class="nudge__x" type="button" id="nudge-x" aria-label="Hide">✕</button>`;
    } else if (store.get().partnerNotif === false) {
      html = `<span class="nudge__icon" aria-hidden="true">🔕</span>
        <span class="nudge__text"><strong>${name} won’t be notified yet</strong>${name} hasn’t turned on notifications, so they’ll see your messages when they open Sweet Nest.</span>`;
    }
    nudge.hidden = !html;
    if (nudge.innerHTML !== html) nudge.innerHTML = html;
  };
  nudge.addEventListener('click', async (e) => {
    if (e.target.closest('#nudge-x')) {
      store.update((s) => { s.push.nudgeTs = Date.now(); });
      return showNudge();
    }
    const on = e.target.closest('#nudge-on');
    if (!on) return;
    on.disabled = true;
    const why = await push.enable();
    on.disabled = false;
    if (why) return toast(why, { ms: 7000 });
    sfx.play('right');
    toast('🔔 Notifications are on');
    showNudge();
  });
  showNudge();
  const typing = view.querySelector('#typing');
  const form = view.querySelector('#chat-form');
  const recBar = view.querySelector('#rec');
  let lastSig = '';
  // When the keyboard (or the video) makes the list shorter, keep the newest message in view.
  const msgList = view.querySelector('#msgs');
  let lastH = msgList.clientHeight;
  const keepEnd = new ResizeObserver(() => {
    if (msgList.scrollHeight - msgList.scrollTop - lastH < 120) msgList.scrollTop = msgList.scrollHeight; // it was at the end
    lastH = msgList.clientHeight;
  });
  keepEnd.observe(msgList);
  let drawn = null; // ids already on screen: anything new springs in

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
    const all = store.get().messages.slice(-300);
    const newestCard = {};
    all.forEach((m, i) => { if (m.kind === 'game') newestCard[m.g] = i; else if (m.kind === 'loc') newestCard['@loc'] = i; });
    const msgs = all.filter((m, i) => (m.kind !== 'game' && m.kind !== 'loc') || newestCard[m.kind === 'loc' ? '@loc' : m.g] === i);
    const st = store.get();
    const seeRead = st.readReceipts && st.readOn !== false;
    const sig = (seeRead ? st.readTs : '') + '#' + msgs.map((m) => m.id + m.st + (m.del ? 'x' : '') + (stars.has(m.id) ? '*' : '') + JSON.stringify(m.react || '') + (m.kind === 'game' ? JSON.stringify(gameInfo(m.g)) : m.kind === 'loc' ? locCard.view()?.sig : m.kind === 'task' ? taskCard.card(m.g)?.sig : '')).join('|');
    if (sig === lastSig) return;
    lastSig = sig;
    if (!msgs.length) {
      list.innerHTML = `<li class="chat__empty">No messages yet.<br>Send ${esc(store.nameOf(them))} something sweet 💌<br><br><small>Messages, photos and voice notes arrive even when ${esc(store.nameOf(them))}’s app is closed. Double-tap a message to ❤️ it. Swipe it right to reply, or hold it for more.</small></li>`;
      return;
    }
    let html = '';
    let lastMine = -1;
    const fresh = drawn ? new Set(msgs.filter((m) => !drawn.has(m.id)).map((m) => m.id)) : new Set();
    drawn = new Set(msgs.map((m) => m.id));
    msgs.forEach((m, i) => { if (m.from === me && m.kind !== 'buzz' && !m.del) lastMine = i; });
    const byId = new Map(all.map((m) => [m.id, m]));
    msgs.forEach((m, i) => {
      const prev = msgs[i - 1];
      const next = msgs[i + 1];
      if (!prev || dayLabel(prev.ts) !== dayLabel(m.ts) || m.ts - prev.ts > STAMP_MS) {
        html += `<li class="chat__day"><strong>${dayLabel(m.ts)}</strong> ${time(m.ts)}</li>`;
      }
      const joined = next && next.from === m.from && next.kind !== 'buzz' && next.kind !== 'game' && m.kind !== 'game' && next.kind !== 'loc' && m.kind !== 'loc' && next.kind !== 'task' && m.kind !== 'task' && next.ts - m.ts < GROUP_MS && dayLabel(next.ts) === dayLabel(m.ts);
      const status = i !== lastMine ? ''
        : m.st === 'queued' ? 'Sent'
        : seeRead && m.ts <= st.readTs ? `Read ${time(st.readAt)}`
        : 'Delivered';
      html += messageHtml(m, me, { tail: !joined, status, byId, fresh: fresh.has(m.id) });
    });
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
    list.innerHTML = html;
    fillMedia();
    if (nearBottom || !draw.done) list.scrollTop = list.scrollHeight;
    draw.done = true;
  };

  const clearUnread = () => {
    if (document.hidden || lock.isLocked()) return; // nothing counts as read behind the lock screen
    if (store.get().unread) store.update((s) => { s.unread = 0; });
    markRead();
  };

  const laterBar = view.querySelector('#laterbar');
  const showLater = () => {
    const b = later.bar();
    laterBar.hidden = !b;
    if (b) laterBar.innerHTML = `<span aria-hidden="true">⏰</span><span class="laterbar__text">${esc(b.text)}</span>${ICONS.chevron}`;
  };
  laterBar.addEventListener('click', () => later.open());
  showLater();

  draw();
  clearUnread();
  const unsub = store.subscribe(() => {
    draw();
    showLater();
    clearUnread();
    showNudge();
  });
  const onVis = () => clearUnread();
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('sweetnest-unlock', onVis);

  // double-tap to ❤️, tap a photo to see it big
  let lastTap = { id: null, at: 0 };
  list.addEventListener('click', (e) => {
    if (suppressClick) { suppressClick = false; return; } // that was a hold or a swipe
    if (e.target.closest('audio')) return;
    const go = e.target.closest('[data-goto]');
    if (go) {
      // Tap a reply's quote: jump to the message it answers.
      const target = list.querySelector(`li[data-id="${CSS.escape(go.dataset.goto)}"]`);
      if (!target) return toast('That message is too far back');
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.classList.remove('msg--flash');
      void target.offsetWidth;
      target.classList.add('msg--flash');
      return;
    }
    if (e.target.closest('[data-where]')) {
      sfx.play('tap');
      api.go('#/where');
      return;
    }
    const task = e.target.closest('[data-task]');
    if (task) {
      sfx.play('tap');
      taskCard.open(task.dataset.task);
      return;
    }
    const card = e.target.closest('[data-game]');
    if (card) {
      sfx.play('tap');
      api.go('#/games/' + card.dataset.game);
      return;
    }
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
    setTimeout(() => {
      if (lastTap.id !== li.dataset.id) return; // it was a double tap
      if (photo) openPhoto(photo.dataset.open);
      else li.classList.toggle('msg--show-time'); // tap a message to see when it was sent
    }, DOUBLE_TAP_MS);
  });

  // Replying: a strip above the typing box shows which message you're answering.
  const replyBar = view.querySelector('#replybar');
  setReply = (id) => {
    replyTo = id;
    const m = id && store.get().messages.find((x) => x.id === id);
    if (!m) { replyTo = null; replyBar.hidden = true; replyBar.innerHTML = ''; return; }
    replyBar.innerHTML = `<div class="replybar__text"><strong>Replying to ${m.from === store.me() ? 'yourself' : esc(store.nameOf(m.from))}</strong><span>${esc(snippet(m))}</span></div>
      <button type="button" class="replybar__x" aria-label="Cancel reply">✕</button>`;
    replyBar.hidden = false;
    showTray(false);
    input.focus();
  };
  replyBar.addEventListener('click', (e) => { if (e.target.closest('.replybar__x')) setReply(null); });

  // Hold a message (or right-click it) for Love, Reply, Copy and Unsend, like WhatsApp and iMessage.
  let menuOpen = false;
  const openMenu = async (id) => {
    const m = store.get().messages.find((x) => x.id === id);
    if (!m || m.del || m.kind === 'game' || m.kind === 'loc' || m.kind === 'task' || menuOpen) return;
    menuOpen = true;
    const mine = m.from === store.me();
    const loved = !!m.react?.[store.me()];
    const actions = [
      { label: 'Reply', value: 'reply' },
      ...(m.kind !== 'buzz' ? [{ label: loved ? 'Remove ❤️' : 'Love ❤️', value: 'love' }] : []),
      ...(m.kind !== 'buzz' ? [{ label: stars.has(id) ? 'Remove from Best of us' : '⭐ Keep in Best of us', value: 'star' }] : []),
      ...(m.kind === 'text' ? [{ label: 'Copy', value: 'copy' }] : []),
      ...(mine ? [{ label: 'Unsend', value: 'unsend', style: 'danger' }] : []),
      { label: 'Cancel', value: null, style: 'ghost' },
    ];
    const pick = await ask({ title: snippet(m), actions });
    menuOpen = false;
    if (pick === 'reply') setReply(id);
    else if (pick === 'love') toggleReaction(id);
    else if (pick === 'star') stars.toggle(id);
    else if (pick === 'copy') {
      navigator.clipboard?.writeText(m.text).then(() => toast('Copied'), () => toast('Couldn’t copy'));
    } else if (pick === 'unsend') {
      const sure = await ask({
        title: 'Unsend this message?',
        text: `It disappears from both phones. ${store.nameOf(store.them())} sees “${store.nameOf(store.me())} unsent a message” instead.`,
        actions: [{ label: 'Unsend', value: true, style: 'danger' }, { label: 'Cancel', value: false, style: 'ghost' }],
      });
      if (sure) unsend(id);
    }
  };

  // Swipe a message right to reply; hold it for the menu.
  let press = null;
  let suppressClick = false;
  const SWIPE_PX = 56;
  list.addEventListener('pointerdown', (e) => {
    suppressClick = false;
    const li = e.target.closest('li.msg[data-id]');
    if (!li || e.button > 0 || li.classList.contains('msg--gone') || e.target.closest('audio, [data-game], [data-where], [data-task], [data-goto]')) return;
    press = { li, id: li.dataset.id, x: e.clientX, y: e.clientY, dx: 0, swiping: false, long: false, touch: e.pointerType !== 'mouse' };
    press.timer = setTimeout(() => {
      if (!press || press.swiping) return;
      press.long = true;
      vibrate(15);
      openMenu(press.id);
    }, 450);
  });
  list.addEventListener('pointermove', (e) => {
    if (!press) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (!press.swiping) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      clearTimeout(press.timer);
      if (press.touch && dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.5) press.swiping = true;
      else { press = null; return; }
    }
    press.dx = Math.max(0, Math.min(80, dx));
    press.li.style.transform = `translateX(${press.dx}px)`;
    press.li.classList.toggle('msg--swiped', press.dx >= SWIPE_PX);
  });
  const endPress = () => {
    if (!press) return;
    clearTimeout(press.timer);
    const { li, dx, swiping, long, id } = press;
    press = null;
    if (long) suppressClick = true;
    if (!swiping) return;
    suppressClick = true;
    li.style.transition = 'transform 0.2s';
    li.style.transform = '';
    li.classList.remove('msg--swiped');
    setTimeout(() => { li.style.transition = ''; }, 220);
    if (dx >= SWIPE_PX) { vibrate(10); setReply(id); }
  };
  list.addEventListener('pointerup', endPress);
  list.addEventListener('pointercancel', endPress);
  list.addEventListener('contextmenu', (e) => {
    const li = e.target.closest('li.msg[data-id]');
    if (!li || e.target.closest('audio')) return;
    e.preventDefault(); // Android's long-press and a computer's right-click both open our menu
    if (press) { clearTimeout(press.timer); press.long = true; }
    openMenu(li.dataset.id);
  });

  const typingText = view.querySelector('#typing-text');
  onTyping = () => {
    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
    typing.hidden = false;
    typingText.textContent = `${store.nameOf(them)} is typing…`;
    if (stick) list.scrollTop = list.scrollHeight;
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => { typing.hidden = true; typingText.textContent = ''; }, 3500);
  };

  // send arrow when there's text, microphone when empty (like iMessage)
  const sendBtn = view.querySelector('#send');
  const micBtn = view.querySelector('#mic');
  const paintSend = () => {
    const has = !!input.value.trim();
    sendBtn.hidden = !has;
    micBtn.hidden = has;
  };
  input.addEventListener('input', paintSend);

  // + tray
  const tray = view.querySelector('#tray');
  const plus = view.querySelector('#plus');
  const showTray = (on) => {
    tray.hidden = !on;
    plus.setAttribute('aria-expanded', String(on));
    plus.classList.toggle('composer__plus--open', on);
  };
  plus.addEventListener('click', () => showTray(tray.hidden));
  input.addEventListener('focus', () => showTray(false));
  tray.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tray]');
    if (!b) return;
    const [kind, arg] = b.dataset.tray.split(/:(.*)/);
    showTray(false);
    if (kind === 'buzz') sendBuzz(arg);
    else if (kind === 'go') api.go(arg);
    else if (kind === 'tune') tune.open();
    else if (kind === 'watch') tune.open({ watch: true });
    else if (kind === 'loc') locCard.share();
    else if (kind === 'task') taskCard.give();
    else if (kind === 'later') later.compose(input.value.trim(), () => { if (input.isConnected) { input.value = ''; paintSend(); } });
  });
  view.querySelector('#photo').addEventListener('click', () => setTimeout(() => showTray(false), 300));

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
    sendText(text, replyTo);
    setReply(null);
    input.value = '';
    paintSend();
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
    if (on) showTray(false);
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
    keepEnd.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('sweetnest-unlock', onVis);
    onTyping = null;
    setReply = null;
    replyTo = null;
    clearInterval(recTimer);
    rec?.cancel();
  };
}
