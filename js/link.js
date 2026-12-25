// Direct phone-to-phone link using WebRTC (PeerJS).
// The free public PeerJS server only introduces the two phones; messages go straight between them.
//
// How it stays steady:
// - Both phones dial each other, so whoever opens the app connects straight away. If both calls get
//   through, both phones keep the one Honey ("a") started and close the other, so they always agree.
// - Heartbeats every few seconds. A connection that goes quiet, or whose network path fails, is dropped
//   and redialled within seconds.
// - Coming back to the app checks the connection is really alive before trusting it.
// - iPhone silently kills the app's line to the introduction server while it's in the background, and the
//   app can't tell. So after a long time away, or when calls go unanswered by the server, we start a fresh line.
// - Closing the app says goodbye, so the other phone knows at once.
// - When the other phone is away, redials slow down (2s → 15s) to save battery and data.
import * as store from './store.js';
import * as mailbox from './mailbox.js';

const PREFIX = 'sweetnest-v1-';
const TICK_MS = 2000;
const PING_MS = 2500;
const DEAD_AFTER_MS = 9000;
const PROBE_MS = 3000;
const CONNECT_TIMEOUT_MS = 8000;
const BACKOFF_MAX_MS = 15000;
const TAKEN_GRACE_MS = 75000; // the server forgets a dead line after about a minute
const FRESH_AFTER_HIDDEN_MS = 45000; // away this long: start a fresh line to the server when coming back
const REBUILD_GAP_MS = 30000;
const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
  // PeerJS's free relay, for networks that block direct connections (common on mobile data).
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
];

const handlers = {};
const statusListeners = new Set();

let peer = null;
let conn = null;
let pending = null;
let pendingAt = 0;
let lastRx = 0;
let lastPing = 0;
let probeFrom = 0;
let holdUntil = 0;
let takenSince = 0;
let dialFails = 0;
let nextDialAt = 0;
let timer = null;
let status = 'connecting'; // connecting | online | offline | taken | nonet | broken
let probing = false;
let hiddenAt = 0;
let wokeAt = 0;
let dialTimeouts = 0; // dials the server never answered: its line is probably dead
let lastRebuild = 0;
let lastProbeAt = 0;
const PROBE_EVERY_MS = 15000;

export function on(type, fn) {
  (handlers[type] ||= []).push(fn);
}

function emit(type, data) {
  (handlers[type] || []).forEach((fn) => {
    try { fn(data); } catch (e) { console.error('handler failed', type, e); }
  });
}

export function onStatus(fn) {
  statusListeners.add(fn);
  fn(status);
  return () => statusListeners.delete(fn);
}

export const getStatus = () => status;
export const isOnline = () => status === 'online';

function setStatus(s) {
  if (s === status) return;
  status = s;
  statusListeners.forEach((fn) => fn(s));
  calm(s);
}

/* ---------- what people see ----------
   The connection changes state often (reconnecting, short blips). People only need to know one thing:
   are we together right now? "together" shows straight away; "away" and "offline" only once they've
   lasted a few seconds, so a blip never flickers on screen. Starts as null (not decided yet). */
const AWAY_AFTER_MS = 8000;
const STARTUP_MS = 6000;
const loadedAt = Date.now();
const presenceListeners = new Set();
let presence = null; // null | together | away | offline | taken
let calmTimer = null;

function showPresence(p) {
  if (p === presence) return;
  presence = p;
  presenceListeners.forEach((fn) => fn(p));
}

function calm(s) {
  clearTimeout(calmTimer);
  if (s === 'online') return showPresence('together');
  const want = s === 'nonet' ? 'offline' : s === 'taken' ? 'taken' : 'away';
  const wait = presence === 'together' ? AWAY_AFTER_MS : Math.max(0, STARTUP_MS - (Date.now() - loadedAt));
  calmTimer = setTimeout(() => showPresence(want), wait);
}

export const getPresence = () => presence;
export const isTogether = () => presence === 'together';
export function onPresence(fn) {
  presenceListeners.add(fn);
  fn(presence);
  return () => presenceListeners.delete(fn);
}

// Things worth delivering later. Live-only things (typing, the touch heart, live drawing) are skipped.
const MAILABLE = new Set(['chat', 'ack', 'react', 'game', 'mood', 'special', 'daily', 'people', 'loc-req', 'loc', 'loc-no', 'letter', 'letter-open', 'bucket', 'pts', 'unsend', 'read', 'star', 'stars', 'call', 'wish', 'visit', 'sleep-rec', 'task']);

// Straight to the other phone when you're both in the app; otherwise into the mailbox if it can wait.
export function send(msg) {
  if (conn?.open) {
    try {
      conn.send(msg);
      return true;
    } catch { /* fall through to the mailbox */ }
  }
  if (started && MAILABLE.has(msg?.t)) {
    mailbox.post(msg);
    return true;
  }
  return false;
}

// Mail picked up from the mailbox is handled exactly like a message from the other phone.
function deliver(d) {
  if (!d || typeof d !== 'object' || typeof d.t !== 'string' || !MAILABLE.has(d.t)) return;
  emit(d.t, d);
}

function ids() {
  const { code, role } = store.get().pair;
  const other = role === 'a' ? 'b' : 'a';
  return { mine: `${PREFIX}${code}-${role}`, theirs: `${PREFIX}${code}-${other}` };
}

let started = false;

export function start() {
  started = true;
  mailbox.start(deliver);
  calm(status);
  if (typeof window.Peer === 'undefined') {
    setStatus('broken');
    return;
  }
  makePeer();
  timer = setInterval(tick, TICK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else wake();
  });
  window.addEventListener('online', wake);
  window.addEventListener('offline', () => setStatus('nonet'));
  window.addEventListener('pagehide', () => send({ t: 'bye' }));
}

// Starts a voice call to my love over the same phone-to-phone link. Null if we're not both in the app.
export function call(stream, metadata = { kind: 'voice' }) {
  if (!peer || !peer.open || peer.disconnected || !conn?.open) return null;
  return peer.call(ids().theirs, stream, { metadata });
}

export function stop() {
  clearInterval(timer);
  send({ t: 'bye' });
  try { conn?.close(); } catch { /* ignore */ }
  try { peer?.destroy(); } catch { /* ignore */ }
  peer = conn = pending = null;
}

// Back on screen or back online: dial now, and make sure a connection that looks open really is.
function wake() {
  const away = hiddenAt ? Date.now() - hiddenAt : 0;
  hiddenAt = 0;
  wokeAt = Date.now();
  dialFails = 0;
  nextDialAt = 0;
  if (conn?.open) {
    probeFrom = Date.now();
    send({ t: 'ping' });
  } else if (away > FRESH_AFTER_HIDDEN_MS && Date.now() >= holdUntil) {
    rebuild(); // the old server line very likely died while we were away
    return;
  }
  tick();
}

// Start a fresh line to the introduction server (the old one is dead but doesn't know it).
function rebuild() {
  lastRebuild = Date.now();
  dialTimeouts = 0;
  pending = null;
  makePeer();
}

function makePeer() {
  if (peer) {
    try { peer.destroy(); } catch { /* ignore */ }
  }
  const { mine, theirs } = ids();
  if (!conn?.open && status !== 'taken') setStatus('connecting');
  const p = new window.Peer(mine, { debug: 0, config: { iceServers: ICE_SERVERS } });
  peer = p;

  p.on('open', () => {
    if (peer !== p) return;
    takenSince = 0;
    if (!conn?.open) setStatus('offline');
    dial();
  });

  p.on('connection', (c) => {
    if (peer !== p) return;
    if (c.peer !== theirs) {
      answerVisitor(c);
      return;
    }
    adopt(c, store.them());
  });

  // A voice call from my love (see voice.js). Anyone else calling is hung up on.
  p.on('call', (mc) => {
    if (peer !== p) return;
    if (mc.peer !== theirs) {
      try { mc.close(); } catch { /* ignore */ }
      return;
    }
    emit('_call', mc);
  });

  p.on('disconnected', () => {
    if (peer !== p || p.destroyed) return;
    if (!conn?.open && status !== 'taken') setStatus('connecting');
  });

  p.on('error', (err) => {
    if (peer !== p) return;
    if (err.type === 'peer-unavailable') {
      // The other phone isn't open right now. Try again later, a bit slower each time.
      // (The server answered, so our line to it works.)
      pending = null;
      dialTimeouts = 0;
      dialFails++;
      nextDialAt = Date.now() + Math.min(TICK_MS * 2 ** Math.min(dialFails - 1, 3), BACKOFF_MAX_MS);
      return;
    }
    if (err.type === 'unavailable-id') {
      // Usually the server still remembers this phone from a moment ago. Wait and retry;
      // only say "open somewhere else" if it keeps happening.
      takenSince ||= Date.now();
      holdUntil = Date.now() + 5000;
      probeSeat();
      setStatus(Date.now() - takenSince > TAKEN_GRACE_MS ? 'taken' : 'connecting');
      return;
    }
    console.warn('link error', err.type);
  });
}

/* ---------- seat mix-ups ----------
   My seat (Honey or Sugar) is taken. Ask whoever holds it who they are:
   - nobody answers: it's a leftover of this phone from a moment ago; it clears by itself.
   - it's this same phone (another tab): nothing to fix.
   - otherwise whoever hasn't met their partner yet moves to the free seat. If both are new,
     the person who created the nest keeps Honey. */
function probeSeat() {
  const now = Date.now();
  if (probing || now - lastProbeAt < PROBE_EVERY_MS) return;
  probing = true;
  lastProbeAt = now;
  const visitor = new window.Peer({ debug: 0, config: { iceServers: ICE_SERVERS } });
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    probing = false;
    setTimeout(() => { try { visitor.destroy(); } catch { /* ignore */ } }, 1500);
  };
  setTimeout(finish, 10000);
  visitor.on('error', finish);
  visitor.on('open', () => {
    const c = visitor.connect(ids().mine, { reliable: true, serialization: 'json' });
    c.on('open', () => c.send({ t: 'who' }));
    c.on('data', (d) => {
      if (d?.t !== 'who-reply' || done) return;
      decideSeat(d, c);
      finish();
    });
  });
}

function decideSeat(holder, c) {
  if (holder.device === store.deviceId()) return;
  const s = store.get();
  const iMayMove = store.isFresh() && !s.movedSeat;
  const holderMayMove = holder.fresh && !holder.moved;
  const iKeepHoney = s.pair.made && holderMayMove && !holder.made;
  if (iMayMove && !iKeepHoney) emit('_seat', { move: true });
  else if (holderMayMove) c.send({ t: 'take-other-seat' });
  // Otherwise both seats really are in use (or someone is on two phones): status turns to "taken".
}

// Someone other than my love connected to my seat: answer "who is here?" and nothing else.
function answerVisitor(c) {
  c.on('data', (d) => {
    const s = store.get();
    if (d?.t === 'who') {
      c.send({ t: 'who-reply', device: store.deviceId(), fresh: store.isFresh(), made: !!s.pair.made, moved: !!s.movedSeat });
    } else if (d?.t === 'take-other-seat' && store.isFresh() && !s.movedSeat && !conn?.open) {
      emit('_seat', { move: true });
    }
  });
  setTimeout(() => { try { c.close(); } catch { /* ignore */ } }, 10000);
}

function tick() {
  const now = Date.now();
  if (!navigator.onLine) {
    setStatus('nonet');
    return;
  }
  if (status === 'nonet') setStatus(conn?.open ? 'online' : 'connecting');
  if (now < holdUntil) return;
  if (!peer || peer.destroyed) {
    makePeer();
    return;
  }
  if (peer.disconnected) {
    try { peer.reconnect(); } catch { makePeer(); }
    // An open phone-to-phone connection keeps working even while the server link is down.
    if (!conn?.open) return;
  }
  if (conn?.open) {
    if (now - lastPing >= PING_MS) {
      lastPing = now;
      send({ t: 'ping' });
    }
    const quiet = now - lastRx > DEAD_AFTER_MS;
    const probeFailed = probeFrom && now - probeFrom > PROBE_MS && lastRx < probeFrom;
    if (quiet || probeFailed) drop(conn);
  } else {
    dial();
  }
}

function dial() {
  const now = Date.now();
  if (!peer || !peer.open || peer.disconnected) return;
  if (conn?.open) return;
  if (pending) {
    if (now - pendingAt < CONNECT_TIMEOUT_MS) return;
    try { pending.close(); } catch { /* ignore */ }
    pending = null;
    // Neither connected nor told "not here": the server never answered. Right after coming back,
    // once is enough to tell; otherwise wait for two in a row.
    dialTimeouts++;
    const justWoke = now - wokeAt < 20000;
    if ((justWoke || dialTimeouts >= 2) && now - lastRebuild > REBUILD_GAP_MS) {
      rebuild();
      return;
    }
  }
  if (now < nextDialAt) return;
  const c = peer.connect(ids().theirs, { reliable: true, serialization: 'json' });
  if (!c) return;
  pending = c;
  pendingAt = now;
  adopt(c, store.me());
}

// When two connections are open at once, both phones keep the one Honey ("a") started.
const preferred = (x, y) => (x.startedBy === 'a' ? x : y.startedBy === 'a' ? y : y);

function adopt(c, startedBy) {
  c.startedBy = startedBy;
  c.on('open', () => {
    if (pending === c) pending = null;
    if (conn && conn !== c && conn.open) {
      if (preferred(conn, c) === conn) {
        try { c.close(); } catch { /* ignore */ }
        return;
      }
      const old = conn;
      conn = null;
      try { old.close(); } catch { /* ignore */ }
    }
    conn = c;
    dialTimeouts = 0;
    lastRx = Date.now();
    lastPing = 0;
    probeFrom = 0;
    dialFails = 0;
    nextDialAt = 0;
    watchNetworkPath(c);
    setStatus('online');
    emit('_open', {});
  });
  c.on('data', (d) => {
    if (c !== conn) return;
    lastRx = Date.now();
    if (!d || typeof d !== 'object' || typeof d.t !== 'string') return;
    if (d.t === 'ping') {
      send({ t: 'pong' });
      return;
    }
    if (d.t === 'pong') return;
    if (d.t === 'bye') {
      drop(c);
      return;
    }
    emit(d.t, d);
  });
  c.on('close', () => drop(c));
  c.on('error', () => drop(c));
}

// The browser tells us when the network path between the phones breaks; react before heartbeats would.
function watchNetworkPath(c) {
  const pc = c.peerConnection;
  if (!pc) return;
  pc.addEventListener('iceconnectionstatechange', () => {
    const st = pc.iceConnectionState;
    if (st === 'failed' || st === 'closed') drop(c);
    else if (st === 'disconnected') {
      setTimeout(() => {
        if (pc.iceConnectionState === 'disconnected') drop(c);
      }, 3000);
    }
  });
}

function drop(c) {
  if (pending === c) pending = null;
  if (conn === c) {
    conn = null;
    probeFrom = 0;
    store.update((s) => { s.lastSeen = Date.now(); });
    setStatus(!navigator.onLine ? 'nonet' : peer && peer.open && !peer.disconnected ? 'offline' : 'connecting');
    emit('_close', {});
    nextDialAt = 0; // redial straight away; it may have been a blip
  }
  try { c.close(); } catch { /* ignore */ }
}
