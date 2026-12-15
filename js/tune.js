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
import * as chat from './chat.js'; // chat over the full-screen video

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
let watchMine = null; // null: follow what you both chose; true/false: this phone made the video big or small
let floatMine = false; // this phone floats the video as a small window over the app
let corner = 'tr'; // where the floating video sits: tl, tr, bl, br
let seen = null; // chat messages already known, so only new ones show over the full-screen video
let full = false; // this phone shows the video full screen
// Waiting for each other: when YouTube shows an ad (or the internet is slow) on one phone, the video
// stands still there. That phone pauses the other one at the same spot, and when its video moves
// again it starts both from there, so neither of you misses a bit.
const STUCK_MS = 2500;
const WAIT_GAP_MS = 15000; // don't ask the other phone to wait again straight away
let waitMine = false;
let stuckSince = 0;
let lastT = -1;
let lastWaitAt = 0;
let stallTimer = 0;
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
// 📺 Watch together: the same player, shown big. Turning it on shows the video big on both phones;
// either of you can make it small again just on your own phone.
const watching = () => joined && !needTap && (watchMine ?? !!cur?.watch);

export function init(appApi) {
  api = appApi;
  // Chat over the full-screen video: new messages (yours and theirs) show on top of it for a few seconds.
  seen = new Set(store.get().messages.map((m) => m.id));
  store.subscribe(() => {
    for (const m of store.get().messages) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      if (m.kind === 'text' && full && cur) showOverlay(m);
    }
  });
  link.on('tune', (d) => onRemote(d.s));
  link.on('tune-in', (d) => { partnerIn = !!d.on; paint(); });
  link.on('tune-q', (d) => mergeQueue(d.items, true));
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
    if ((store.get().tuneQ || []).length) sendQueue();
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
  if (mine.wait !== store.me()) waitMine = false;
  if (mine.watch && !cur?.watch) {
    watchMine = null;
    if (joined) toast(`📺 ${name()} turned the video on`);
  }
  cur = mine;
  ended = false;
  if (fresh && !joined) toast(`🎵 ${name()} is playing “${mine.title}”`, { onClick: () => join() });
  if (joined) follow();
  paint();
}

// Change the shared state from this phone and tell the other one.
function share(patch) {
  const t = now();
  cur = { ...cur, wait: null, ...patch, at: t, rev: t, who: store.me() };
  ended = false;
  link.send({ t: 'tune', s: cur });
}

/* ---------------- up next (the shared queue) ----------------
   Each song in the queue has its own id. Both phones keep a copy and merge what the other sends:
   new songs are added, and a song removed (or played) on either phone is removed on both. */

const KEEP_DONE_MS = 2 * 86400000;
const queue = () => (store.get().tuneQ || []).filter((x) => !x.del).sort((a, b) => a.ts - b.ts);

function mergeQueue(items, fromThem) {
  if (!Array.isArray(items)) return [];
  const added = [];
  store.update((s) => {
    const list = s.tuneQ || (s.tuneQ = []);
    for (const it of items) {
      if (!it?.q || !it.id) continue;
      const have = list.find((x) => x.q === it.q);
      if (!have) {
        list.push({ ...it });
        if (!it.del) added.push(it);
      } else if (it.del && !have.del) {
        have.del = it.del;
      }
    }
    s.tuneQ = list.filter((x) => !x.del || now() - x.del < KEEP_DONE_MS);
  });
  if (fromThem && added.length) {
    toast(added.length === 1 ? `🎵 ${name()} added “${added[0].title}” to Up next` : `🎵 ${name()} added ${added.length} songs to Up next`);
  }
  paint();
  sheetPaint?.();
  return added;
}

const sendQueue = () => link.send({ t: 'tune-q', items: store.get().tuneQ || [] });

function addToQueue(song) {
  const item = { q: now().toString(36) + Math.random().toString(36).slice(2, 6), id: song.id, title: song.title, by: song.by, len: song.len, who: store.me(), ts: now() };
  mergeQueue([item]);
  sendQueue();
}

function removeFromQueue(q) {
  store.update((s) => { const it = (s.tuneQ || []).find((x) => x.q === q); if (it) it.del = now(); });
  sendQueue();
  paint();
  sheetPaint?.();
}

// Play the first song in Up next for both of you. Called from a tap (Skip) or when a song ends.
function playNext() {
  const next = queue()[0];
  if (!next) return false;
  store.update((s) => { const it = (s.tuneQ || []).find((x) => x.q === next.q); if (it) it.del = now(); });
  sendQueue();
  share({ id: next.id, title: next.title, by: next.by, len: next.len, playing: true, pos: 0 });
  follow();
  sheetPaint?.();
  return true;
}

/* ---------------- the song sheet: search, now playing, up next ---------------- */

let sheetPaint = null;

export function open({ watch = false } = {}) {
  const d = document.createElement('dialog');
  d.className = 'sheet sheet--form sheet--tall';
  d.innerHTML = `
    <div class="sheet__bar">
      <span></span>
      <h2 class="sheet__heading">${watch ? 'Watch together' : 'Listen together'}</h2>
      <button type="button" class="sheet__btn sheet__btn--done" data-close>Done</button>
    </div>
    <div class="sheet__body">
      <form class="tune-search" role="search">
        <label class="sr-only" for="tune-q">Search for a song</label>
        <input class="input" id="tune-q" type="search" enterkeyhint="search" autocomplete="off" placeholder="${watch ? 'Search YouTube or paste a link' : 'Search songs or paste a YouTube link'}">
      </form>
      <div id="tune-home"></div>
      <div id="tune-found" hidden>
        <p class="group__foot" id="tune-note"></p>
        <ul class="tune-results" id="tune-results"></ul>
      </div>
    </div>`;
  const input = d.querySelector('#tune-q');
  const home = d.querySelector('#tune-home');
  const found = d.querySelector('#tune-found');
  const list = d.querySelector('#tune-results');
  const note = d.querySelector('#tune-note');
  let results = [];
  let seq = 0;
  let typeTimer = 0;

  const row = (it, trailing, attrs = '') => `<li class="tune-item" ${attrs}>
      <img class="tune-row__art" src="${thumb(it.id)}" alt="" loading="lazy">
      <span class="tune-row__text"><strong>${esc(it.title)}</strong><small>${esc(it.sub ?? `${it.by}${it.len ? ' · ' + it.len : ''}`)}</small></span>
      ${trailing}
    </li>`;

  // With nothing typed: what's playing and what's lined up next.
  const paintHome = () => {
    const q = queue();
    const playing = cur
      ? `<h3 class="group__title">Now playing</h3>
         <ul class="tune-results">${row({ ...cur, sub: ended ? 'Finished' : cur.playing ? `Playing · picked by ${cur.who === store.me() ? 'you' : name()}` : 'Paused' }, '')}</ul>`
      : '';
    const upNext = q.length
      ? `<ul class="tune-results">${q
          .map((it) => row(
            { ...it, sub: `${it.by}${it.len ? ' · ' + it.len : ''} · added by ${it.who === store.me() ? 'you' : name()}` },
            `<button type="button" class="tune-row__btn tune-row__btn--x" data-remove="${esc(it.q)}" aria-label="Remove “${esc(it.title)}” from Up next">✕</button>`
          ))
          .join('')}</ul>
         ${cur ? '<button type="button" class="btn btn--block" data-skip>⏭ Play the next song now</button>' : '<button type="button" class="btn btn--primary btn--block" data-skip>▶ Start Up next</button>'}`
      : `<p class="group__foot">Nothing lined up yet. Search for a song and tap <strong>＋</strong> to add it. When a song ends, the next one starts on both phones.</p>`;
    home.innerHTML = `${playing}<h3 class="group__title">Up next${q.length ? ` · ${q.length}` : ''}</h3>${upNext}`;
  };

  const showResults = () => {
    const ids = new Set(queue().map((x) => x.id));
    list.innerHTML = results
      .map((it, i) => row(
        it,
        `<button type="button" class="tune-row__btn" data-add="${i}" aria-label="Add “${esc(it.title)}” to Up next">${ids.has(it.id) ? '✓' : '＋'}</button>`,
        `data-i="${i}"`
      ))
      .join('');
  };

  sheetPaint = () => { if (d.open) { paintHome(); if (!found.hidden) showResults(); } };

  d.addEventListener('click', async (e) => {
    if (e.target === d) return d.close();
    const add = e.target.closest('[data-add]');
    const rm = e.target.closest('[data-remove]');
    const skip = e.target.closest('[data-skip]');
    const pick = e.target.closest('[data-i]');
    if (e.target.closest('[data-close]')) return d.close();
    if (rm) return removeFromQueue(rm.dataset.remove);
    if (skip) {
      if (!cur) { const first = queue()[0]; if (first) { removeFromQueue(first.q); d.close(); start(first, { watch }); } return; }
      playNext();
      return;
    }
    if (add) {
      const song = results[Number(add.dataset.add)];
      if (!cur) {
        // Nothing playing yet: ＋ just starts it.
        d.close();
        return start(song, { watch });
      }
      addToQueue(song);
      toast(`Added to Up next 🎵`, { ms: 1800 });
      return;
    }
    if (pick) {
      d.close();
      start(results[Number(pick.dataset.i)], { watch });
    }
  });

  const search = async () => {
    const q = input.value.trim();
    found.hidden = !q;
    home.hidden = !!q;
    if (!q) return paintHome();
    const id = idFromLink(q);
    if (id) {
      results = [{ id, title: 'YouTube video', by: 'From your link', len: '' }];
      note.textContent = 'Tap to play it now, or ＋ to add it to Up next.';
      return showResults();
    }
    const mySeq = ++seq;
    note.textContent = 'Searching…';
    try {
      // A slow or dropped connection gets one more try before we give up.
      const get = async () => (await fetch(SEARCH + encodeURIComponent(q))).json();
      const { items = [] } = await get().catch(() => new Promise((r) => setTimeout(r, 700)).then(get));
      if (mySeq !== seq) return;
      results = items;
      const thing = watch ? 'video' : 'song';
      note.textContent = items.length
        ? cur ? `Tap a ${thing} to play it now, or ＋ to add it to Up next.` : watch ? 'Tap a video to watch it together.' : 'Tap a song to play it for both of you.'
        : watch ? 'Nothing found. Try different words.' : 'Nothing found. Try the artist and song name.';
      showResults();
    } catch {
      if (mySeq === seq) note.textContent = 'Couldn’t search right now. Check your internet, or paste a YouTube link.';
    }
  };

  d.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); input.blur(); search(); });
  input.addEventListener('input', () => { clearTimeout(typeTimer); typeTimer = setTimeout(search, 450); });
  d.addEventListener('close', () => { sheetPaint = null; d.remove(); });
  document.body.appendChild(d);
  d.showModal();
  paintHome();
  if (!cur && !queue().length) setTimeout(() => input.focus(), 50);
}

function idFromLink(text) {
  const m = text.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|music\.youtube\.com\/watch\?(?:.*&)?v=)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

// Called from a tap, so the phone lets the music start.
async function start(song, { watch } = {}) {
  if (!cur) measure();
  const patch = { id: song.id, title: song.title, by: song.by, len: song.len, playing: true, pos: 0 };
  if (watch) { patch.watch = true; watchMine = null; }
  share(patch);
  await join();
  if (!link.isTogether()) {
    const what = cur.watch ? `wants to watch “${song.title}” with you` : `wants to listen to “${song.title}” with you`;
    push.notifyPartner({ title: `${cur.watch ? '📺' : '🎵'} ${store.nameOf(store.me())}`, body: what, path: '#/home' });
  }
}

// Big video on: for both of you. Small: only on this phone.
function toggleWatch() {
  if (!cur) return;
  if (watching()) {
    watchMine = false;
    full = false;
  } else if (!cur.watch) {
    share({ watch: true, pos: player?.getCurrentTime?.() ?? expected() });
    watchMine = null;
  } else {
    watchMine = true;
  }
  paint();
}

function toggleFull() {
  full = !full;
  paint();
}

function showOverlay(m) {
  const list = document.querySelector('#tunebar .tunechat__list');
  if (!list) return;
  const li = document.createElement('li');
  li.className = `tunechat__msg${m.from === store.me() ? ' tunechat__msg--me' : ''}`;
  li.innerHTML = `<b>${esc(store.nameOf(m.from))}</b> ${esc(m.text)}`;
  list.appendChild(li);
  while (list.children.length > 4) list.firstElementChild.remove();
  setTimeout(() => li.classList.add('tunechat__msg--out'), 8000);
  setTimeout(() => li.remove(), 8600);
}

// The floating video: drag it to any corner and it snaps there; a tap makes it big again.
function onFloatDown(e) {
  const bar = e.currentTarget;
  if (getComputedStyle(bar).position !== 'absolute' || e.button > 0) return;
  e.preventDefault(); // keep the keyboard open while you move it
  const x0 = e.clientX;
  const y0 = e.clientY;
  let moved = false;
  bar.setPointerCapture?.(e.pointerId);
  bar.classList.add('tunebar--drag');
  const move = (ev) => {
    const dx = ev.clientX - x0;
    const dy = ev.clientY - y0;
    if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
    bar.style.translate = `${dx}px ${dy}px`;
  };
  const up = () => {
    bar.removeEventListener('pointermove', move);
    bar.removeEventListener('pointerup', up);
    bar.removeEventListener('pointercancel', up);
    bar.classList.remove('tunebar--drag');
    if (!moved) {
      bar.style.translate = '';
      if (floatMine) { floatMine = false; paint(); }
      else document.activeElement?.blur(); // floating because of the keyboard: close it to see the video big
      return;
    }
    const before = bar.getBoundingClientRect();
    const box = bar.parentElement.getBoundingClientRect();
    const cx = before.left + before.width / 2 - box.left;
    const cy = before.top + before.height / 2 - box.top;
    corner = (cy < box.height / 2 ? 't' : 'b') + (cx < box.width / 2 ? 'l' : 'r');
    bar.dataset.corner = corner;
    bar.style.translate = '';
    const after = bar.getBoundingClientRect();
    bar.style.translate = `${before.left - after.left}px ${before.top - after.top}px`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      bar.style.transition = 'translate 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)';
      bar.style.translate = '0px 0px';
      setTimeout(() => { bar.style.transition = ''; bar.style.translate = ''; }, 450);
    }));
  };
  bar.addEventListener('pointermove', move);
  bar.addEventListener('pointerup', up);
  bar.addEventListener('pointercancel', up);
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
      // YouTube's privacy-enhanced player: no tracking cookies, so fewer personalised ads.
      host: 'https://www.youtube-nocookie.com',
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
  clearInterval(stallTimer);
  stallTimer = setInterval(watchStall, 1000);
  paint();
}

function watchStall() {
  if (cur?.wait && cur.wait !== store.me()) paint(); // keeps "Waiting for …" up to date
  if (!player || !cur || !joined || ended || needTap) { stuckSince = 0; return; }
  const t = player.getCurrentTime?.() || 0;
  const moving = Math.abs(t - lastT) > 0.25;
  lastT = t;
  if (waitMine) {
    // The ad is over (or the video loaded): carry on, both of you, from here.
    if (moving && player.getPlayerState?.() === 1) {
      waitMine = false;
      share({ playing: true, pos: t });
      paint();
    }
    return;
  }
  if (!cur.playing || moving || !partnerIn) { stuckSince = 0; return; }
  stuckSince ||= now();
  if (now() - stuckSince > STUCK_MS && now() - lastWaitAt > WAIT_GAP_MS) {
    waitMine = true;
    lastWaitAt = now();
    stuckSince = 0;
    share({ playing: false, pos: t, wait: store.me() });
    paint();
  }
}

function check() {
  if (!player || !cur || !joined || ended || waitMine) return; // never touch the player during its own ad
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
    // Only for the song that's meant to be playing (not one we just switched away from).
    const endedId = player.getVideoData?.().video_id;
    if (cur && endedId && endedId !== cur.id) return;
    if (playNext()) return; // Up next: on to the next song, on both phones
    ended = true;
    if (cur) cur = { ...cur, playing: false, pos: 0, at: now() };
    paint();
    sheetPaint?.();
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
  waitMine = false;
  clearInterval(stallTimer);
  watchMine = null;
  full = false;
  floatMine = false;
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
  bar.classList.toggle('tunebar--watch', !!cur && watching());
  bar.classList.toggle('tunebar--full', !!cur && watching() && full);
  bar.classList.toggle('tunebar--float', !!cur && watching() && !full && floatMine);
  bar.dataset.corner = corner;
  document.body.classList.toggle('watching-full', !!cur && watching() && full);
  if (!cur) return;
  // The video slot is built once and kept: moving or rebuilding it would restart the song.
  if (!bar.querySelector('.tunebar__video')) {
    bar.innerHTML = `
      <div class="tunebar__video"><div id="tune-yt"></div><img class="tunebar__art" alt=""></div>
      <button type="button" class="tunebar__text" data-tune="pick"><strong></strong><small></small></button>
      <div class="tunebar__btns"></div>
      <div class="tunechat">
        <ol class="tunechat__list" aria-live="polite"></ol>
        <form class="tunechat__form">
          <input class="tunechat__input" maxlength="2000" autocomplete="off" enterkeyhint="send" aria-label="Message">
          <button type="submit" class="tunechat__send" aria-label="Send">↑</button>
        </form>
      </div>`;
    bar.addEventListener('pointerdown', onFloatDown);
    bar.querySelector('.tunechat__form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = bar.querySelector('.tunechat__input');
      const text = input.value.trim();
      if (!text) return;
      chat.sendText(text);
      input.value = '';
    });
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tune]');
      if (!b) return;
      const act = b.dataset.tune;
      if (act === 'pick') open();
      else if (act === 'join') join();
      else if (act === 'toggle') togglePlay();
      else if (act === 'next') playNext();
      else if (act === 'watch') toggleWatch();
      else if (act === 'full') toggleFull();
      else if (act === 'float') { floatMine = true; full = false; paint(); }
      else if (act === 'stop') stopBoth();
      else if (act === 'dismiss') stopLocal();
    });
  }
  bar.querySelector('.tunechat__input').placeholder = `Message ${name()}`;
  const art = bar.querySelector('.tunebar__art');
  art.hidden = joined;
  if (!joined) art.src = thumb(cur.id);
  bar.querySelector('.tunebar__video').classList.toggle('tunebar__video--big', needTap);
  const by = cur.who === store.me() ? 'You' : name();
  bar.querySelector('.tunebar__text strong').textContent = cur.title;
  const waitingFor = cur.wait && cur.wait !== store.me() && !cur.playing;
  bar.querySelector('.tunebar__text small').textContent = waitMine
    ? `Ad or slow internet · ${name()} is waiting for you`
    : waitingFor && joined
      ? now() - cur.at > 45000 ? `Still waiting for ${name()} · tap ▶ to carry on` : `⏳ Waiting for ${name()} (an ad or slow internet)…`
    : needTap
    ? 'Tap ▶ on the video (or Skip the ad) to listen along'
    : !joined
      ? by === 'You' ? `Still playing for ${name()} · tap Listen to join` : `${by} picked this · tap Listen to join`
      : ended
        ? 'Finished · tap ↻ to play it again'
        : queue().length && !needTap
          ? `${partnerIn ? `🎧 With ${name()}` : `Waiting for ${name()}`} · ${queue().length} up next`
        : partnerIn
          ? watching() ? `📺 Watching with ${name()}` : `🎧 Listening with ${name()}`
          : `Waiting for ${name()} to join`;
  const btns = bar.querySelector('.tunebar__btns');
  const playIcon = ended ? '↻' : cur.playing ? '❚❚' : '▶';
  btns.innerHTML = joined
    ? `<button type="button" class="tunebar__btn" data-tune="toggle" aria-label="${ended ? 'Play again' : cur.playing ? 'Pause for both' : 'Play for both'}">${playIcon}</button>
       ${queue().length ? '<button type="button" class="tunebar__btn" data-tune="next" aria-label="Next in Up next">⏭</button>' : ''}
       ${watching()
         ? `${full ? '' : '<button type="button" class="tunebar__btn" data-tune="float" aria-label="Float the video so you can chat">⧉</button>'}
            <button type="button" class="tunebar__btn" data-tune="full" aria-label="${full ? 'Exit full screen' : 'Full screen'}">${full ? '⤡' : '⛶'}</button>
            <button type="button" class="tunebar__btn" data-tune="watch" aria-label="Make the video small">▾</button>`
         : '<button type="button" class="tunebar__btn" data-tune="watch" aria-label="Watch the video together">📺</button>'}
       <button type="button" class="tunebar__btn tunebar__btn--x" data-tune="stop" aria-label="Stop for both">✕</button>`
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
