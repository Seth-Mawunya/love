// Voice calls while you play (or anywhere in the app). The sound goes straight between the two phones
// over the same link as live chat, so it only works while you're both in the app.
// A call bar above the tabs shows the call, so you can keep talking while you switch games.
import * as store from './store.js';
import * as link from './link.js';
import * as push from './push.js';
import { esc, toast, vibrate, chime } from './ui.js';

const RING_EVERY_MS = 2500;
const GIVE_UP_MS = 40000;

let state = 'idle'; // idle | calling | ringing | joining | live
let mc = null;
let local = null;
let startedAt = 0;
let muted = false;
let ringTimer = null;
let giveUp = null;
let clock = null;
let sound = null;
const listeners = new Set();

const name = () => store.nameOf(store.them());
export const getState = () => state;
export const inCall = () => state !== 'idle';
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function set(s) {
  state = s;
  paint();
  listeners.forEach((fn) => fn(s));
}

export function init() {
  sound = document.createElement('audio');
  sound.autoplay = true;
  sound.setAttribute('playsinline', '');
  document.body.appendChild(sound);

  link.on('_call', incoming);
  link.on('call-end', () => {
    if (state === 'ringing') toast(`📞 Missed call from ${name()}`);
    end(false);
  });
  link.on('call-no', () => {
    if (state === 'calling') toast(`📞 ${name()} can’t talk right now`);
    end(false);
  });
  link.on('_close', () => {
    if (state === 'idle') return;
    toast('📞 The call dropped: you’re not connected any more');
    end(false);
  });
  window.addEventListener('pagehide', () => end(true));
}

async function mic() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Calls aren’t supported in this browser');
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}

const micError = (e) =>
  e?.name === 'NotAllowedError' ? 'Allow the microphone to talk to each other' : e?.message || 'Couldn’t use the microphone';

function wire(c) {
  c.on('stream', (remote) => {
    if (mc !== c) return;
    sound.srcObject = remote;
    sound.play().catch(() => {});
    if (state === 'live') return;
    clearTimeout(giveUp);
    stopRing();
    startedAt = Date.now();
    set('live');
    vibrate(60);
  });
  c.on('close', () => { if (mc === c) end(false); });
  c.on('error', () => { if (mc === c) end(false); });
}

/* ---------- calling ---------- */

export async function start() {
  if (state !== 'idle') return;
  if (!link.isOnline()) {
    const sent = await push.notifyPartner({
      title: `📞 ${store.nameOf(store.me())}`,
      body: 'wants to talk while you play. Open Sweet Nest!',
      path: /^#\/[\w/-]*$/.test(location.hash) ? location.hash : '#/games',
    });
    toast(sent ? `${name()} isn’t in the app. I let them know you want to talk 📞` : `${name()} isn’t in the app right now. Calls work when you’re both here.`, { ms: 5000 });
    return;
  }
  try {
    local = await mic();
  } catch (e) {
    toast(micError(e));
    return;
  }
  const c = link.call(local);
  if (!c) {
    stopLocal();
    toast('Couldn’t start the call. Try again in a moment.');
    return;
  }
  mc = c;
  muted = false;
  wire(c);
  set('calling');
  giveUp = setTimeout(() => {
    if (state !== 'calling') return;
    toast(`📞 ${name()} didn’t answer`);
    end(true);
  }, GIVE_UP_MS);
}

function incoming(c) {
  if (state !== 'idle') {
    link.send({ t: 'call-no' });
    try { c.close(); } catch { /* ignore */ }
    return;
  }
  mc = c;
  muted = false;
  wire(c);
  set('ringing');
  startRing();
  giveUp = setTimeout(() => { if (state === 'ringing') end(false); }, GIVE_UP_MS + 5000);
}

export async function accept() {
  if (state !== 'ringing' || !mc) return;
  stopRing();
  set('joining');
  try {
    local = await mic();
  } catch (e) {
    toast(micError(e));
    decline();
    return;
  }
  if (!mc) return stopLocal(); // they hung up while we were getting the microphone
  mc.answer(local);
}

export function decline() {
  if (state === 'idle') return;
  link.send({ t: 'call-no' });
  end(false);
}

export function hangUp() {
  end(true);
}

export function toggleMute() {
  if (!local) return;
  muted = !muted;
  local.getAudioTracks().forEach((t) => { t.enabled = !muted; });
  paint();
}

function end(tellThem) {
  if (state === 'idle') return;
  if (tellThem) link.send({ t: 'call-end' });
  const wasLive = state === 'live';
  const c = mc;
  mc = null;
  clearTimeout(giveUp);
  stopRing();
  try { c?.close(); } catch { /* ignore */ }
  stopLocal();
  if (sound) sound.srcObject = null;
  if (wasLive) toast(`📞 Call ended · ${fmt(Date.now() - startedAt)}`);
  set('idle');
}

function stopLocal() {
  local?.getTracks().forEach((t) => t.stop());
  local = null;
}

/* ---------- ringing ---------- */

function startRing() {
  stopRing();
  const ring = () => {
    vibrate([300, 150, 300]);
    chime('buzz');
  };
  ring();
  ringTimer = setInterval(ring, RING_EVERY_MS);
}

function stopRing() {
  clearInterval(ringTimer);
  ringTimer = null;
}

/* ---------- the call bar ---------- */

const fmt = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function paint() {
  const bar = document.getElementById('callbar');
  if (!bar) return;
  clearInterval(clock);
  bar.hidden = state === 'idle';
  bar.classList.toggle('callbar--ringing', state === 'ringing');
  if (state === 'idle') {
    bar.innerHTML = '';
    return;
  }
  const who = esc(name());
  const views = {
    calling: [`📞 Calling ${who}…`, `<button class="btn btn--small" type="button" data-call="end">Cancel</button>`],
    ringing: [
      `📞 ${who} wants to talk`,
      `<button class="btn btn--small" type="button" data-call="no">Decline</button>
       <button class="btn btn--small btn--primary" type="button" data-call="yes">Accept</button>`,
    ],
    joining: ['📞 Connecting…', `<button class="btn btn--small" type="button" data-call="end">End</button>`],
    live: [
      `🔊 Talking with ${who} · <span id="call-time">${fmt(Date.now() - startedAt)}</span>`,
      `<button class="btn btn--small" type="button" data-call="mute" aria-pressed="${muted}">${muted ? '🔇 Unmute' : '🎤 Mute'}</button>
       <button class="btn btn--small btn--end" type="button" data-call="end">End</button>`,
    ],
  };
  const [text, buttons] = views[state];
  bar.innerHTML = `<p class="callbar__text" role="status">${text}</p>${buttons}`;
  bar.onclick = (e) => {
    const b = e.target.closest('[data-call]');
    if (!b) return;
    ({ end: hangUp, no: decline, yes: accept, mute: toggleMute })[b.dataset.call]?.();
  };
  if (state === 'live') {
    clock = setInterval(() => {
      const t = document.getElementById('call-time');
      if (t) t.textContent = fmt(Date.now() - startedAt);
    }, 1000);
  }
}
