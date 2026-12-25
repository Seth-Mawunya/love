// Voice calls while you play (or anywhere in the app). The sound goes straight between the two phones
// over the same link as live chat. A call bar above the tabs shows the call, so you can keep talking
// while you switch screens.
//
// Leaving the app doesn't end the call. If the connection drops (you switched apps, the phone paused us),
// the call goes on hold and reconnects by itself when you're both back, for up to HOLD_MS.
// Note: iPhone pauses a web app's microphone while it's in the background, so there your love hears you
// again once you come back. Android usually keeps talking in the background.
import * as store from './store.js';
import * as link from './link.js';
import * as push from './push.js';
import { esc, toast, vibrate, chime } from './ui.js';

const RING_EVERY_MS = 2500;
const GIVE_UP_MS = 40000;
const HOLD_MS = 3 * 60000; // how long a dropped call waits on hold for you both to come back
const REDIAL_MS = 8000; // a reconnect attempt that hasn't brought sound back by then is tried again

let state = 'idle'; // idle | calling | ringing | joining | live | held
let mc = null;
let local = null;
let startedAt = 0;
let muted = false;
let ringTimer = null;
let giveUp = null;
let clock = null;
let sound = null;
let holdTimer = null;
let retryTimer = null;
let dialedAt = 0;
let redialing = false;
let theyLeft = false; // my love stepped out of the app during the call
let callId = ''; // both phones know a call by the same id, so it's in the call list once
let callBy = null; // who called
let log = () => {}; // set by extras.js: keeps the call list
export const setLog = (fn) => { log = fn; };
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
  mediaSession(s === 'live' || s === 'held');
  listeners.forEach((fn) => fn(s));
}

// Shows the call on the lock screen / notification shade (where the phone supports it), with hang-up and
// mute buttons. Playing call audio this way also helps Android keep the call going in the background.
function mediaSession(on) {
  const ms = navigator.mediaSession;
  if (!ms) return;
  const actions = { hangup: hangUp, togglemicrophone: toggleMute };
  try {
    if (on) {
      ms.metadata = new MediaMetadata({
        title: `📞 Call with ${name()}`,
        artist: 'Sweet Nest',
        artwork: [{ src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      });
      ms.playbackState = 'playing';
      ms.setMicrophoneActive?.(!muted);
    } else {
      ms.metadata = null;
      ms.playbackState = 'none';
    }
    for (const [a, fn] of Object.entries(actions)) {
      try { ms.setActionHandler(a, on ? fn : null); } catch { /* this phone doesn't have that button */ }
    }
  } catch { /* not supported: fine */ }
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
    if (state === 'live' || state === 'held') return hold(); // wait for each other instead of hanging up
    toast('📞 The call dropped: you’re not connected any more');
    end(false);
  });
  link.on('_open', () => tryResume());
  link.on('call-away', () => { theyLeft = true; paint(); });
  link.on('call-back', () => { theyLeft = false; paint(); });
  link.on('call-resume', () => {
    if (state === 'live') hold(); // they lost the sound but we didn't notice: reconnect
    else if (state === 'held') tryResume();
  });
  document.addEventListener('visibilitychange', () => {
    if (state === 'idle') return;
    if (document.hidden) link.send({ t: 'call-away' });
    else comeBack();
  });
  // Only a real close of the app ends the call (not the phone putting it aside for a moment).
  window.addEventListener('pagehide', (e) => { if (!e.persisted) end(true); });
}

/* ---------- leaving the app and coming back ---------- */

const micLive = () => {
  const t = local?.getAudioTracks()[0];
  return !!t && t.readyState === 'live' && !t.muted;
};

// A working microphone: keep the one we have, or get a new one if the phone took it away.
async function freshMic() {
  if (micLive()) return false;
  const next = await mic();
  stopLocal();
  local = next;
  local.getAudioTracks().forEach((t) => { t.enabled = !muted; });
  return true;
}

async function comeBack() {
  link.send({ t: 'call-back' });
  sound?.play().catch(() => {});
  if (state === 'held') return tryResume();
  if (state !== 'live') return;
  // iPhone hands the microphone back a moment after you return; if it doesn't, take a new one.
  await new Promise((r) => setTimeout(r, 900));
  if (state !== 'live' || micLive()) return;
  try {
    if (!(await freshMic())) return;
    const sender = mc?.peerConnection?.getSenders().find((x) => !x.track || x.track.kind === 'audio');
    if (sender) await sender.replaceTrack(local.getAudioTracks()[0]);
    else hold();
  } catch (e) {
    toast(micError(e));
  }
}

// The sound stopped (connection dropped, or one of you left the app): hold the call and reconnect.
function hold() {
  if (state === 'calling' || state === 'ringing' || state === 'joining') return end(false);
  if (state !== 'live' && state !== 'held') return;
  const c = mc;
  mc = null;
  try { c?.close(); } catch { /* ignore */ }
  if (state === 'live') set('held');
  clearTimeout(holdTimer);
  holdTimer = setTimeout(() => {
    if (state !== 'held') return;
    toast(`📞 The call ended: couldn’t reach ${name()} again`, { ms: 5000 });
    end(true);
  }, HOLD_MS);
  clearInterval(retryTimer);
  retryTimer = setInterval(() => {
    if (state !== 'held') return clearInterval(retryTimer);
    if (mc && Date.now() - dialedAt < REDIAL_MS) return; // still trying
    if (mc) {
      const old = mc;
      mc = null;
      try { old.close(); } catch { /* ignore */ }
    }
    tryResume();
  }, 3000);
  tryResume();
}

// Honey's phone redials (so the two phones don't call each other at once); Sugar's phone asks it to.
function tryResume() {
  if (state !== 'held' || document.hidden || !link.isOnline() || mc) return;
  if (store.me() === 'a') redial();
  else link.send({ t: 'call-resume' });
}

async function redial() {
  if (state !== 'held' || redialing || mc) return;
  redialing = true;
  try {
    await freshMic();
  } catch (e) {
    redialing = false;
    toast(micError(e));
    return;
  }
  redialing = false;
  if (state !== 'held' || mc) return;
  const c = link.call(local, { kind: 'voice', resume: true });
  if (!c) return;
  mc = c;
  dialedAt = Date.now();
  wire(c);
}

async function answerResume(c) {
  const old = mc;
  mc = c;
  dialedAt = Date.now();
  if (old && old !== c) {
    try { old.close(); } catch { /* ignore */ }
  }
  wire(c);
  if (state === 'live') set('held');
  try {
    await freshMic();
  } catch (e) {
    toast(micError(e));
    return;
  }
  if (mc === c) c.answer(local);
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
    const resumed = state === 'held';
    clearTimeout(giveUp);
    clearTimeout(holdTimer);
    clearInterval(retryTimer);
    stopRing();
    if (!resumed) startedAt = Date.now();
    set('live');
    vibrate(60);
    if (resumed) toast(`📞 Back on the call with ${name()}`);
  });
  c.on('close', () => { if (mc === c) hold(); });
  c.on('error', () => { if (mc === c) hold(); });
  const pc = c.peerConnection;
  pc?.addEventListener?.('iceconnectionstatechange', () => {
    if (mc === c && pc.iceConnectionState === 'failed') hold();
  });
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
    log({ id: store.uid(), ts: Date.now(), dur: 0, by: store.me(), missed: true });
    toast(sent ? `${name()} isn’t in the app. I let them know you want to talk 📞` : `${name()} isn’t in the app right now. Calls work when you’re both here.`, { ms: 5000 });
    return;
  }
  try {
    local = await mic();
  } catch (e) {
    toast(micError(e));
    return;
  }
  callId = store.uid();
  callBy = store.me();
  const c = link.call(local, { kind: 'voice', id: callId });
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
  if (c.metadata?.resume) {
    // Reconnecting a call that dropped. If we're both redialling, Honey's call wins.
    if (state === 'live' || state === 'held') {
      if (mc && state === 'held' && store.me() === 'a' && Date.now() - dialedAt < REDIAL_MS) {
        try { c.close(); } catch { /* ignore */ }
        return;
      }
      answerResume(c);
    } else {
      link.send({ t: 'call-end' }); // that call is already over here
      try { c.close(); } catch { /* ignore */ }
    }
    return;
  }
  if (state !== 'idle') {
    link.send({ t: 'call-no' });
    try { c.close(); } catch { /* ignore */ }
    return;
  }
  mc = c;
  muted = false;
  callId = typeof c.metadata?.id === 'string' ? c.metadata.id.slice(0, 24) : store.uid();
  callBy = store.them();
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
  navigator.mediaSession?.setMicrophoneActive?.(!muted);
  paint();
}

function end(tellThem) {
  if (state === 'idle') return;
  if (tellThem) link.send({ t: 'call-end' });
  const wasLive = state === 'live' || state === 'held';
  const c = mc;
  mc = null;
  clearTimeout(giveUp);
  clearTimeout(holdTimer);
  clearInterval(retryTimer);
  theyLeft = false;
  stopRing();
  try { c?.close(); } catch { /* ignore */ }
  stopLocal();
  if (sound) sound.srcObject = null;
  log({ id: callId, ts: wasLive ? startedAt : Date.now(), dur: wasLive ? Math.round((Date.now() - startedAt) / 1000) : 0, by: callBy, missed: !wasLive });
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
    held: [
      `⏸️ On hold · reconnecting to ${who}…<small class="callbar__note">It picks up again by itself when you’re both in the app.</small>`,
      `<button class="btn btn--small btn--end" type="button" data-call="end">End</button>`,
    ],
    live: [
      `🔊 Talking with ${who} · <span id="call-time">${fmt(Date.now() - startedAt)}</span>${
        theyLeft ? `<small class="callbar__note">${who} stepped out of the app. You may not hear them until they’re back.</small>` : ''
      }`,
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
  if (state === 'live' || state === 'held') {
    clock = setInterval(() => {
      const t = document.getElementById('call-time');
      if (t) t.textContent = fmt(Date.now() - startedAt);
    }, 1000);
  }
}
