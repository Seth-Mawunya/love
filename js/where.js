// "Where are you?" — tap to ask, the other phone answers with its GPS position.
// Location is only sent while Sweet Nest is open on that phone, and only if that person allows it.
import * as store from './store.js';
import * as link from './link.js';
import { esc, toast, ask, ago, face } from './ui.js';
import * as push from './push.js';
import * as chat from './chat.js';
import { SERVER } from './server.js';

let api;
let map = null;
let markers = {};
let waiting = false;
let waitTimer = null;
let infoEl = null;
let promptOpen = false;

const ASK_KEEP_MS = 15 * 60000;

export function init(appApi) {
  api = appApi;
  chat.setLocation({ view: cardView, share: shareAndAsk });
  // If I asked while they were away, ask again as soon as they open the app.
  link.on('_open', () => {
    if (Date.now() - store.get().pendingAsk < ASK_KEEP_MS) {
      link.send({ t: 'loc-req', ts: store.get().pendingAsk });
      waiting = true;
      updateInfo();
    }
  });
  link.on('loc-req', onRequest);
  link.on('loc', onLocation);
  link.on('loc-no', (d) => {
    stopWaiting();
    store.update((s) => { s.pendingAsk = 0; });
    const name = store.nameOf(store.them());
    const why = d.reason === 'declined' ? `${name} said “not right now” 🙈` : `${name}’s phone couldn’t get a location (${d.reason || 'unknown'}).`;
    toast(why);
    updateInfo();
  });
}

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('location not supported'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy), ts: Date.now() }),
      (e) => reject(new Error(e.code === 1 ? 'permission denied' : e.code === 3 ? 'timed out' : 'not available')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 15000 }
    );
  });
}

async function shareMine({ silent = false } = {}) {
  try {
    const loc = await getPosition();
    store.update((s) => { s.locs[store.me()] = loc; });
    link.send({ t: 'loc', ...loc });
    chat.sendLocCard(); // the card in the chat: where you both are, which way, how far, how long by car
    if (!silent) toast(`📍 Sent your location to ${store.nameOf(store.them())}`);
    refreshMap();
  } catch (e) {
    link.send({ t: 'loc-no', reason: e.message });
    if (!silent) toast(`Couldn’t get your location: ${e.message}`);
  }
}

async function onRequest(d) {
  if (d?.ts && Date.now() - d.ts > ASK_KEEP_MS) return; // an old request picked up from the mailbox
  const name = store.nameOf(store.them());
  if (store.get().autoShare) {
    shareMine({ silent: true });
    toast(`📍 ${name} peeked at where you are`);
    return;
  }
  if (promptOpen) return;
  promptOpen = true;
  const choice = await ask({
    title: `${store.emojiOf(store.them())} ${name} wants to see where you are`,
    text: 'Share your location from this phone?',
    actions: [
      { label: '📍 Share now', value: 'once', style: 'primary' },
      { label: 'Always let them see', value: 'always' },
      { label: 'Not right now', value: 'no', style: 'ghost' },
    ],
  });
  promptOpen = false;
  if (choice === 'always') store.update((s) => { s.autoShare = true; });
  if (choice === 'once' || choice === 'always') shareMine();
  else link.send({ t: 'loc-no', reason: 'declined' });
}

function onLocation(d) {
  const lat = +d.lat, lng = +d.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  store.update((s) => { s.locs[store.them()] = { lat, lng, acc: +d.acc || 0, ts: +d.ts || Date.now() }; s.pendingAsk = 0; });
  const wasWaiting = waiting;
  stopWaiting();
  if (api.route() === 'where') {
    refreshMap(true);
  } else {
    toast(`📍 ${store.nameOf(store.them())} shared where they are`, { onClick: () => api.go('#/where') });
  }
  if (wasWaiting) updateInfo();
}

function stopWaiting() {
  waiting = false;
  clearTimeout(waitTimer);
}

function requestTheirs() {
  const name = store.nameOf(store.them());
  if (!link.isOnline()) {
    store.update((s) => { s.pendingAsk = Date.now(); });
    link.send({ t: 'loc-req', ts: Date.now() }); // waits in the mailbox until they open the app
    push.notifyPartner({ title: `📍 ${store.nameOf(store.me())}`, body: 'wants to see where you are — open Sweet Nest to share', path: '#/where' });
    toast(`📍 Asked ${name} — you’ll see it when they share`);
    updateInfo();
    return;
  }
  link.send({ t: 'loc-req' });
  waiting = true;
  updateInfo();
  clearTimeout(waitTimer);
  waitTimer = setTimeout(() => {
    if (!waiting) return;
    waiting = false;
    toast(`No answer yet — ${name} may need to tap “Share”.`);
    updateInfo();
  }, 30000);
  // Show where I am too, so we can see the distance.
  getPosition()
    .then((loc) => {
      store.update((s) => { s.locs[store.me()] = loc; });
      refreshMap();
    })
    .catch(() => {});
}

function distanceKm(a, b) {
  const R = 6371;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Compass direction from me to them, in degrees (0 = north, 90 = east).
function bearing(a, b) {
  const toRad = (x) => (x * Math.PI) / 180;
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
const DIRS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const dirName = (deg) => DIRS[Math.round(deg / 45) % 8];

// How long by car, from the route planner (through Sweet Nest's server). Kept for each pair of spots.
const routes = new Map();
function drive(a, b) {
  const k = [a.lat, a.lng, b.lat, b.lng].map((x) => x.toFixed(3)).join(',');
  if (routes.has(k)) return routes.get(k);
  routes.set(k, { pending: true });
  fetch(`${SERVER}/route?from=${a.lat.toFixed(3)},${a.lng.toFixed(3)}&to=${b.lat.toFixed(3)},${b.lng.toFixed(3)}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('busy'))))
    .then((d) => {
      // A road route shorter than the straight line means the planner snapped somewhere else: no route.
      const ok = d.min != null && d.km >= distanceKm(a, b) * 0.9;
      routes.set(k, ok ? { min: d.min, km: d.km } : { none: true });
    })
    .catch(() => routes.delete(k)) // try again next time the card is drawn
    .finally(() => { store.update(() => {}); updateInfo(); });
  return routes.get(k);
}
export const fmtDrive = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);

// Everything the chat's location card shows, from this phone's side.
export function cardInfo() {
  const { locs } = store.get();
  const mine = locs[store.me()];
  const theirs = locs[store.them()];
  const out = { mine, theirs };
  if (mine && theirs) {
    out.km = distanceKm(mine, theirs);
    out.deg = bearing(mine, theirs);
    out.dir = dirName(out.deg);
    out.drive = out.km < 0.15 ? null : drive(mine, theirs);
  }
  return out;
}

// A little map for the card, made of OpenStreetMap tiles, with both of you on it.
const TILE = 256;
const px = (lat, lng, z) => {
  const n = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
};
export function miniMap(points, w = 230, h = 130) {
  if (!points.length) return '';
  let z = 15;
  if (points.length > 1) {
    for (z = 16; z > 1; z--) {
      const [p, q] = points.map((pt) => px(pt.lat, pt.lng, z));
      if (Math.abs(p.x - q.x) < w - 60 && Math.abs(p.y - q.y) < h - 50) break;
    }
  }
  const ps = points.map((pt) => px(pt.lat, pt.lng, z));
  const cx = ps.reduce((t, p) => t + p.x, 0) / ps.length;
  const cy = ps.reduce((t, p) => t + p.y, 0) / ps.length;
  const left = cx - w / 2;
  const top = cy - h / 2;
  const max = 2 ** z;
  let tiles = '';
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + w) / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + h) / TILE); ty++) {
      if (ty < 0 || ty >= max) continue;
      const wx = ((tx % max) + max) % max;
      tiles += `<img class="lmap__tile" alt="" loading="lazy" src="https://tile.openstreetmap.org/${z}/${wx}/${ty}.png" style="left:${Math.round(tx * TILE - left)}px;top:${Math.round(ty * TILE - top)}px">`;
    }
  }
  const at = ps.map((p) => ({ x: Math.round(p.x - left), y: Math.round(p.y - top) }));
  const line = at.length > 1 ? `<svg class="lmap__line" viewBox="0 0 ${w} ${h}" aria-hidden="true"><line x1="${at[0].x}" y1="${at[0].y}" x2="${at[1].x}" y2="${at[1].y}"/></svg>` : '';
  const pins = points.map((pt, i) => `<span class="lmap__pin pin--${pt.role}" style="left:${at[i].x}px;top:${at[i].y}px"><span>${face(pt.role)}</span></span>`).join('');
  return `<span class="lmap" style="width:${w}px;height:${h}px">${tiles}${line}${pins}</span>`;
}

// The location card in the chat, drawn from this phone's side (like a game card, the newest one always
// shows where you both are now).
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 19 20l-7-3.6L5 20z"/></svg>';
function cardView() {
  const i = cardInfo();
  const me = store.me();
  const them = store.them();
  const name = esc(store.nameOf(them));
  const pts = [];
  if (i.mine) pts.push({ ...i.mine, role: me });
  if (i.theirs) pts.push({ ...i.theirs, role: them });
  let lines = '';
  if (i.mine && i.theirs) {
    if (i.km < 0.05) lines = '<span class="gcard__status">💞 You’re together</span>';
    else {
      const d = i.drive;
      const car = i.km < 0.15 ? '🚶 Just a short walk'
        : d?.min != null ? `🚗 ${fmtDrive(d.min)} by car · ${d.km < 20 ? d.km : Math.round(d.km)} km`
        : d?.pending ? '🚗 Working out the drive…'
        : d?.none ? '🚗 No road between you'
        : '🚗 Drive time not available right now';
      lines = `<span class="lcard__dir"><span class="lcard__arrow" style="--deg:${Math.round(i.deg)}deg">${ARROW}</span><span>${name} is <b>${fmtDist(i.km)}</b> ${i.dir} of you</span></span>
        <span class="gcard__status">${car}</span>`;
    }
  } else if (i.mine) lines = `<span class="gcard__status">Waiting for ${name}’s location…</span>`;
  else if (i.theirs) lines = '<span class="gcard__status">Share yours to see how far apart you are</span>';
  const newest = [i.mine, i.theirs].filter(Boolean).sort((a, b) => b.ts - a.ts)[0];
  return {
    sig: JSON.stringify([i.mine?.ts, i.theirs?.ts, i.drive, store.emojiOf('a'), store.emojiOf('b'), store.photoOf('a').length, store.photoOf('b').length]),
    html: `<span class="gcard__art lcard__art">${miniMap(pts)}</span>
      <span class="gcard__cap">
        <strong>📍 Where we are</strong>
        ${lines}
        <small>${newest ? `Updated ${ago(newest.ts)} · ` : ''}Tap to open the map</small>
      </span>`,
  };
}

// From the chat's + menu: send where I am and ask where they are, all in one card.
export function shareAndAsk() {
  shareMine();
  if (store.get().locs[store.them()] && Date.now() - store.get().locs[store.them()].ts < 60000) return;
  requestTheirs();
}

export const fmtDist = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : km < 20 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`);

function updateInfo() {
  if (!infoEl) return;
  const { locs } = store.get();
  const them = store.them();
  const name = esc(store.nameOf(them));
  const theirs = locs[them];
  const mine = locs[store.me()];
  let html;
  if (waiting) html = `Asking ${name}… 💭`;
  else if (theirs) {
    html = `<strong>${name}</strong> was here ${ago(theirs.ts)}`;
    if (theirs.acc) html += ` (±${theirs.acc} m)`;
    if (mine) {
      const info = cardInfo();
      html += ` · <strong>${fmtDist(info.km)}</strong> ${info.dir} of you`;
      if (info.drive?.min != null) html += ` · 🚗 ${fmtDrive(info.drive.min)}`;
    }
    html += ` · <a href="https://www.google.com/maps/search/?api=1&query=${theirs.lat},${theirs.lng}" target="_blank" rel="noopener">Open in Maps</a>`;
  } else html = `Tap the button to ask ${name} where they are.`;
  infoEl.innerHTML = html;
}

function pinIcon(role) {
  return window.L.divIcon({
    className: `pin pin--${role}`,
    html: `<span class="pin__emoji"><span>${face(role)}</span></span>`,
    iconSize: [40, 40],
    iconAnchor: [20, 40],
  });
}

function refreshMap(focusTheirs = false) {
  if (!map) return;
  const { locs } = store.get();
  const pts = [];
  ['a', 'b'].forEach((role) => {
    const l = locs[role];
    if (!l) return;
    const label = `${store.nameOf(role)}${role === store.me() ? ' (you)' : ''} · ${ago(l.ts)}`;
    if (markers[role]) markers[role].setLatLng([l.lat, l.lng]).setIcon(pinIcon(role)).setTooltipContent(label);
    else markers[role] = window.L.marker([l.lat, l.lng], { icon: pinIcon(role) }).addTo(map).bindTooltip(label);
    pts.push([l.lat, l.lng]);
  });
  const theirs = locs[store.them()];
  if (focusTheirs && theirs && pts.length === 1) map.setView([theirs.lat, theirs.lng], 16, { animate: false });
  else if (pts.length > 1) map.fitBounds(pts, { padding: [50, 50], maxZoom: 16, animate: false });
  else if (pts.length === 1) map.setView(pts[0], 15, { animate: false });
  updateInfo();
}

// The map library (Leaflet) loads only when Location opens, so the app itself starts faster.
const LEAFLET = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet';
let leaflet = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (!leaflet) {
    leaflet = new Promise((resolve, reject) => {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = `${LEAFLET}.css`;
      css.crossOrigin = '';
      document.head.appendChild(css);
      const js = document.createElement('script');
      js.src = `${LEAFLET}.js`;
      js.crossOrigin = '';
      js.onload = () => resolve();
      js.onerror = () => { leaflet = null; reject(new Error('map failed')); };
      document.head.appendChild(js);
    });
  }
  return leaflet;
}

export function render(view) {
  view.classList.add('view--fill');
  const them = store.them();
  const name = esc(store.nameOf(them));
  view.innerHTML = `
    <section class="where">
      <div class="card">
        <p class="where__info" id="loc-info" aria-live="polite"></p>
        <div class="btn-row">
          <button class="btn btn--primary" type="button" id="ask">📍 Where are you, ${name}?</button>
          <button class="btn" type="button" id="mine">Send mine</button>
        </div>
      </div>
      <div class="map" id="map"><p>Loading map…</p></div>
    </section>`;

  infoEl = view.querySelector('#loc-info');
  view.querySelector('#ask').addEventListener('click', requestTheirs);
  view.querySelector('#mine').addEventListener('click', () => {
    shareMine();
  });

  const el = view.querySelector('#map');
  let gone = false;
  const build = () => {
    if (gone || !el.isConnected) return;
    el.innerHTML = '';
    map = window.L.map(el, { zoomControl: true, attributionControl: true }).setView([20, 0], 2);
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      subdomains: 'abc',
      attribution: '© OpenStreetMap',
    }).addTo(map);
    markers = {};
    setTimeout(() => map && map.invalidateSize(), 50);
    refreshMap(true);
  };
  loadLeaflet().then(build, () => { if (!gone) el.innerHTML = '<p>The map couldn’t load. Check your internet.</p>'; });
  updateInfo();
  const ticker = setInterval(updateInfo, 30000);

  return () => {
    gone = true;
    clearInterval(ticker);
    if (map) {
      try { map.stop(); map.remove(); } catch { /* map was mid-animation */ }
    }
    map = null;
    markers = {};
    infoEl = null;
  };
}
