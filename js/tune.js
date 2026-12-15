// 🎵 Listen together: one of you picks a song and it plays on both phones at the same moment.
// The music comes from YouTube (any song). A small player sits above the tabs like Apple Music's mini
// player, so it keeps going while you chat, play games or move around the app.
//
// How the two phones stay together: every change (a new song, play, pause) is sent as a snapshot,
// "at this moment the song was at this second, playing or paused". Each phone works out where the song
// should be now and nudges its own player if it drifts more than a moment. Phones' clocks can be a
// little apart, so we measure the difference with a quick ping first.
import * as store from './store.js';
import * as link from './link.js';
import * as push from './push.js';
import { esc, toast } from './ui.js';

const SEARCH = 'https://sweetnest-box.eth--ata--ub--ridge.workers.dev/yt?q=';
const DRIFT_S = 0.8; // how far apart (seconds) before we nudge the player
const CHECK_MS = 4000;
const TAP_WAIT_MS = 1800; // if the song hasn't started by then, the phone wants a tap on the video

let api;
let cur = null; // { id, title, by, len, playing, pos, at (my clock), rev, who }
let joined = false; // this phone is playing along
let needTap = false;
let ended = false;
let partnerIn = false;
let skew = 0; // their clock minus mine, in ms
let bestRtt = Infinity;
let player = null;
let playerReady = null;
let loadedId = '';
let checkTimer = 0;
let tapTimer = 0;

const name = () => store.nameOf(store.them());
const now = () => Date.now();
const thumb = (id) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
const expected = () => (cur ? (cur.playing ? cur.pos + (now() - cur.at) / 1000 : cur.pos) : 0);

export function init(appApi) {
  api = appApi;
  link.on('tune', (d) => onRemote(d.s));
  link.on('tune-in', (d) => { partnerIn = !!d.on; paint(); });
  link.on('tune-ping', (d) => link.send({ t: 'tune-pong', a: d.a, b: now() }));
  link.on('tune-pong', (d) => {
    const rtt = now() - d.a;
    if (rtt < 0 || rtt > 5000) return;
    // Keep the measurement from the quickest round trip: it's the most accurate.
    if (rtt <= bestRtt) {
      bestRtt = rtt;
      skew = d.b - (d.a + rtt / 2);
    }
  });
  link.on('_open', () => {
    measure();
    // Tell the phone that just arrived what's playing.
    if (cur) setTimeout(() => cur && link.send({ t: 'tune', s: cur }), 400);
    link.send({ t: 'tune-in', on: joined });
  });
  link.onPresence((p) => { if (p !== 'together') partnerIn = false; paint(); });
}

function measure() {
  bestRtt = Infinity;
  [0, 350, 700].forEach((ms) => setTimeout(() => link.send({ t: 'tune-ping', a: now() }), ms));
}

// Times on the wire are in the sender's clock; the receiving phone converts them to its own.
function onRemote(s) {
  if (!s) {
    if (!cur) return;
    stopLocal();
    toast(`🎵 ${name()} stopped the music`);
    return;
  }
  const mine = { ...s, at: s.at - skew, rev: s.rev - skew };
  if (cur && mine.rev < cur.rev) return; // an older change crossed a newer one
  const fresh = !cur || cur.id !== mine.id;
  cur = mine;
  ended = false;
  if (fresh && !joined) toast(`🎵 ${name()} is playing “${mine.title}”`, { onClick: () => join() });
  if (joined) follow();
  paint();
}

// Change the shared state from this phone and tell the other one.
function share(patch) {
  const t = now();
  cur = { ...cur, ...patch, at: t, rev: t, who: store.me() };
  ended = false;
  link.send({ t: 'tune', s: cur });
}

/* ---------------- picking a song ---------------- */

export function open() {
  const d = document.createElement('dialog');
  d.className = 'sheet sheet--form sheet--tall';
  d.innerHTML = `
    <div class="sheet__bar">
      <button type="button" class="sheet__btn" data-close>Cancel</button>
      <h2 class="sheet__heading">Listen together</h2>
      <span></span>
    </div>
    <div class="sheet__body">
      <form class="tune-search" role="search">
        <label class="sr-only" for="tune-q">Search for a song</label>
        <input class="input" id="tune-q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Search songs or paste a YouTube link">
      </form>
      <p class="group__foot" id="tune-note">Pick a song and it plays on both phones at the same time. ${esc(name())} gets a note to join.</p>
      <ul class="tune-results" id="tune-results"></ul>
    </div>`;
  const input = d.querySelector('#tune-q');
  const list = d.querySelector('#tune-results');
  const note = d.querySelector('#tune-note');
  let seq = 0;
  let typeTimer = 0;

  const show = (items) => {
    list.innerHTML = items
      .map(
        (it, i) => `<li><button type="button" class="tune-row" data-i="${i}">
          <img class="tune-row__art" src="${thumb(it.id)}" alt="" loading="lazy">
          <span class="tune-row__text"><strong>${esc(it.title)}</strong><small>${esc(it.by)}${it.len ? ' · ' + esc(it.len) : ''}</small></span>
        </button></li>`
      )
      .join('');
    list.onclick = (e) => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      d.close();
      start(items[Number(b.dataset.i)]);
    };
  };

  const search = async () => {
    const q = input.value.trim();
    if (!q) return show([]);
    const id = idFromLink(q);
    if (id) return show([{ id, title: 'YouTube video', by: 'From your link', len: '' }]);
    const mySeq = ++seq;
    note.textContent = 'Searching…';
    try {
      const r = await fetch(SEARCH + encodeURIComponent(q));
      const { items = [] } = await r.json();
      if (mySeq !== seq) return;
      note.textContent = items.length ? 'Tap a song to play it for both of you.' : 'Nothing found. Try the artist and song name.';
      show(items);
    } catch {
      if (mySeq === seq) note.textContent = 'Couldn’t search right now. Check your internet, or paste a YouTube link.';
    }
  };

  d.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); input.blur(); search(); });
  input.addEventListener('input', () => { clearTimeout(typeTimer); typeTimer = setTimeout(search, 450); });
  d.querySelector('[data-close]').addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d);
  d.showModal();
  setTimeout(() => input.focus(), 50);
}

function idFromLink(text) {
  const m = text.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|music\.youtube\.com\/watch\?(?:.*&)?v=)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

// Called from a tap, so the phone lets the music start.
async function start(song) {
  if (!cur) measure();
  share({ id: song.id, title: song.title, by: song.by, len: song.len, playing: true, pos: 0 });
  await join();
  if (!link.isTogether()) {
    push.notifyPartner({ title: `🎵 ${store.nameOf(store.me())}`, body: `wants to listen to “${song.title}” with you`, path: '#/home' });
  }
}

/* ---------------- the player ---------------- */

function loadApi() {
  if (playerReady) return playerReady;
  playerReady = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return playerReady;
}

async function makePlayer(id, at) {
  await loadApi();
  paint(); // makes sure the slot exists
  return new Promise((resolve) => {
    player = new window.YT.Player('tune-yt', {
      videoId: id,
      width: 160,
      height: 90,
      playerVars: { playsinline: 1, controls: 1, rel: 0, fs: 0, disablekb: 1, iv_load_policy: 3, start: Math.floor(at), origin: location.origin },
      events: {
        onReady: () => resolve(),
        onStateChange: onState,
        onError: onError,
      },
    });
    loadedId = id;
  });
}

// Make this phone's player match the shared state.
async function follow() {
  if (!cur || !joined) return;
  if (!player) await makePlayer(cur.id, expected());
  else if (loadedId !== cur.id) {
    loadedId = cur.id;
    if (cur.playing) player.loadVideoById(cur.id, expected());
    else player.cueVideoById(cur.id, expected());
  } else if (Math.abs((player.getCurrentTime?.() || 0) - expected()) > DRIFT_S) {
    player.seekTo(expected(), true);
  }
  if (cur.playing) {
    player.playVideo();
    clearTimeout(tapTimer);
    tapTimer = setTimeout(() => {
      // Still not playing: this phone (usually an iPhone) wants a tap on the video itself, or YouTube is
      // showing an ad first. Either way the video grows so its ▶ or Skip is easy to tap; once the song
      // really starts, it jumps to where the two of you are.
      if (joined && cur?.playing && player?.getPlayerState?.() !== 1 && player?.getPlayerState?.() !== 3) {
        needTap = true;
        paint();
      }
    }, TAP_WAIT_MS);
  } else {
    player.pauseVideo();
  }
  clearInterval(checkTimer);
  checkTimer = setInterval(check, CHECK_MS);
  paint();
}

function check() {
  if (!player || !cur || !joined || ended) return;
  const st = player.getPlayerState?.();
  if (cur.playing && st === 1) {
    const diff = (player.getCurrentTime() || 0) - expected();
    if (Math.abs(diff) > DRIFT_S) player.seekTo(expected(), true);
  } else if (cur.playing && st === 2) {
    player.playVideo(); // paused by the phone (a call, another app's sound): pick it back up
  } else if (!cur.playing && st === 1) {
    player.pauseVideo();
  }
}

function onState(e) {
  const YT = window.YT.PlayerState;
  if (e.data === YT.PLAYING) {
    if (needTap) {
      needTap = false;
      // They tapped play on the video: jump to where the song is for the two of you.
      if (cur && Math.abs(player.getCurrentTime() - expected()) > DRIFT_S) player.seekTo(expected(), true);
      if (cur && !cur.playing) player.pauseVideo();
    }
    clearTimeout(tapTimer);
    paint();
  } else if (e.data === YT.ENDED) {
    ended = true;
    if (cur) cur = { ...cur, playing: false, pos: 0, at: now() };
    paint();
  }
}

function onError(e) {
  const blocked = e.data === 101 || e.data === 150 || e.data === 100;
  toast(blocked ? 'This version can’t play inside other apps. Pick another one (a lyrics or audio version usually works).' : 'Couldn’t play that song. Try another one.', { ms: 6000 });
  if (cur?.who === store.me()) stopBoth();
}

/* ---------------- actions ---------------- */

async function join() {
  if (!cur) return;
  joined = true;
  ended = false;
  link.send({ t: 'tune-in', on: true });
  await follow();
}

function togglePlay() {
  if (!cur) return;
  if (ended) {
    share({ playing: true, pos: 0 });
  } else {
    const pos = player?.getCurrentTime?.() ?? expected();
    share({ playing: !cur.playing, pos });
  }
  follow();
}

function stopLocal() {
  cur = null;
  joined = false;
  needTap = false;
  ended = false;
  clearInterval(checkTimer);
  clearTimeout(tapTimer);
  try { player?.stopVideo(); } catch { /* not ready */ }
  paint();
}

function stopBoth() {
  link.send({ t: 'tune', s: null });
  link.send({ t: 'tune-in', on: false });
  stopLocal();
}

/* ---------------- the mini player ---------------- */

export function paint() {
  const bar = document.getElementById('tunebar');
  if (!bar) return;
  bar.hidden = !cur;
  bar.classList.toggle('tunebar--tap', needTap);
  if (!cur) return;
  // The video slot is built once and kept: moving or rebuilding it would restart the song.
  if (!bar.querySelector('.tunebar__video')) {
    bar.innerHTML = `
      <div class="tunebar__video"><div id="tune-yt"></div><img class="tunebar__art" alt=""></div>
      <button type="button" class="tunebar__text" data-tune="pick"><strong></strong><small></small></button>
      <div class="tunebar__btns"></div>`;
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tune]');
      if (!b) return;
      const act = b.dataset.tune;
      if (act === 'pick') open();
      else if (act === 'join') join();
      else if (act === 'toggle') togglePlay();
      else if (act === 'stop') stopBoth();
      else if (act === 'dismiss') stopLocal();
    });
  }
  const art = bar.querySelector('.tunebar__art');
  art.hidden = joined;
  if (!joined) art.src = thumb(cur.id);
  bar.querySelector('.tunebar__video').classList.toggle('tunebar__video--big', needTap);
  const by = cur.who === store.me() ? 'You' : name();
  bar.querySelector('.tunebar__text strong').textContent = cur.title;
  bar.querySelector('.tunebar__text small').textContent = needTap
    ? 'Tap ▶ on the video (or Skip the ad) to listen along'
    : !joined
      ? by === 'You' ? `Still playing for ${name()} · tap Listen to join` : `${by} picked this · tap Listen to join`
      : ended
        ? 'Finished · tap ↻ to play it again'
        : partnerIn
          ? `🎧 Listening with ${name()}`
          : `Waiting for ${name()} to join`;
  const btns = bar.querySelector('.tunebar__btns');
  const playIcon = ended ? '↻' : cur.playing ? '❚❚' : '▶';
  btns.innerHTML = joined
    ? `<button type="button" class="tunebar__btn" data-tune="toggle" aria-label="${ended ? 'Play again' : cur.playing ? 'Pause for both' : 'Play for both'}">${playIcon}</button>
       <button type="button" class="tunebar__btn tunebar__btn--x" data-tune="stop" aria-label="Stop the music for both">✕</button>`
    : `<button type="button" class="btn btn--primary btn--small" data-tune="join">Listen</button>
       <button type="button" class="tunebar__btn tunebar__btn--x" data-tune="dismiss" aria-label="Not now">✕</button>`;
}


// For checking sync while testing: where this phone's player is versus where the song should be.
export const status = () => ({
  playing: player?.getPlayerState?.() === 1,
  at: +(player?.getCurrentTime?.() || 0).toFixed(2),
  expected: +expected().toFixed(2),
  skew: Math.round(skew),
  joined,
  partnerIn,
  needTap,
});
