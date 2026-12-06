// Direct phone-to-phone link using WebRTC (PeerJS).
// The free public PeerJS server only introduces the two phones; messages go straight between them.
import * as store from './store.js';

const PREFIX = 'sweetnest-v1-';
const TICK_MS = 3000;
const DEAD_AFTER_MS = 15000;
const CONNECT_TIMEOUT_MS = 10000;

const handlers = {};
const statusListeners = new Set();

let peer = null;
let conn = null;
let pending = null;
let pendingAt = 0;
let lastRx = 0;
let holdUntil = 0;
let timer = null;
let status = 'connecting'; // connecting | online | offline | taken | broken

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
}

export function send(msg) {
  if (!conn || !conn.open) return false;
  try {
    conn.send(msg);
    return true;
  } catch {
    return false;
  }
}

function ids() {
  const { code, role } = store.get().pair;
  const other = role === 'a' ? 'b' : 'a';
  return { mine: `${PREFIX}${code}-${role}`, theirs: `${PREFIX}${code}-${other}` };
}

export function start() {
  if (typeof window.Peer === 'undefined') {
    setStatus('broken');
    return;
  }
  makePeer();
  timer = setInterval(tick, TICK_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) tick();
  });
  window.addEventListener('online', tick);
}

export function stop() {
  clearInterval(timer);
  try { conn?.close(); } catch { /* ignore */ }
  try { peer?.destroy(); } catch { /* ignore */ }
  peer = conn = pending = null;
}

function makePeer() {
  if (peer) {
    try { peer.destroy(); } catch { /* ignore */ }
  }
  const { mine, theirs } = ids();
  if (!conn?.open) setStatus('connecting');
  const p = new window.Peer(mine, { debug: 0 });
  peer = p;

  p.on('open', () => {
    if (peer !== p) return;
    if (!conn?.open) setStatus('offline');
    tryConnect();
  });

  p.on('connection', (c) => {
    if (peer !== p) return;
    if (c.peer !== theirs) {
      c.close();
      return;
    }
    adopt(c);
  });

  p.on('disconnected', () => {
    if (peer !== p || p.destroyed) return;
    if (!conn?.open) setStatus('connecting');
  });

  p.on('error', (err) => {
    if (peer !== p) return;
    if (err.type === 'peer-unavailable') {
      pending = null; // the other phone isn't open right now
      return;
    }
    if (err.type === 'unavailable-id') {
      // This nest is already open in another tab, or the server still remembers us. Wait, then retry.
      holdUntil = Date.now() + 8000;
      setStatus('taken');
      return;
    }
    console.warn('link error', err.type);
  });
}

function tick() {
  if (Date.now() < holdUntil) return;
  if (!peer || peer.destroyed) {
    makePeer();
    return;
  }
  if (peer.disconnected) {
    try { peer.reconnect(); } catch { makePeer(); }
    return;
  }
  if (conn?.open) {
    send({ t: 'ping' });
    if (Date.now() - lastRx > DEAD_AFTER_MS) drop(conn);
  } else {
    tryConnect();
  }
}

// Only "a" dials; "b" waits for the call. That avoids two crossing connections.
function tryConnect() {
  if (store.me() !== 'a') return;
  if (!peer || !peer.open || peer.disconnected) return;
  if (conn?.open) return;
  if (pending && Date.now() - pendingAt < CONNECT_TIMEOUT_MS) return;
  const c = peer.connect(ids().theirs, { reliable: true, serialization: 'json' });
  if (!c) return;
  pending = c;
  pendingAt = Date.now();
  adopt(c);
}

function adopt(c) {
  c.on('open', () => {
    if (conn && conn !== c) {
      const old = conn;
      conn = null;
      try { old.close(); } catch { /* ignore */ }
    }
    conn = c;
    if (pending === c) pending = null;
    lastRx = Date.now();
    setStatus('online');
    emit('_open', {});
  });
  c.on('data', (d) => {
    if (c !== conn) return;
    lastRx = Date.now();
    if (!d || typeof d !== 'object' || typeof d.t !== 'string') return;
    if (d.t === 'ping') return;
    emit(d.t, d);
  });
  c.on('close', () => drop(c));
  c.on('error', () => drop(c));
}

function drop(c) {
  if (pending === c) pending = null;
  if (conn === c) {
    conn = null;
    store.update((s) => { s.lastSeen = Date.now(); });
    setStatus(peer && peer.open && !peer.disconnected ? 'offline' : 'connecting');
    emit('_close', {});
  }
  try { c.close(); } catch { /* ignore */ }
}
