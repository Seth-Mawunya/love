// "Where are you?" — tap to ask, the other phone answers with its GPS position.
// Location is only sent while Sweet Nest is open on that phone, and only if that person allows it.
import * as store from './store.js';
import * as link from './link.js';
import { esc, toast, ask, ago } from './ui.js';
import * as push from './push.js';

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

const fmtDist = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : km < 20 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`);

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
    if (mine) html += ` · <strong>${fmtDist(distanceKm(mine, theirs))}</strong> from you`;
    html += ` · <a href="https://www.google.com/maps/search/?api=1&query=${theirs.lat},${theirs.lng}" target="_blank" rel="noopener">Open in Maps</a>`;
  } else html = `Tap the button to ask ${name} where they are.`;
  infoEl.innerHTML = html;
}

function pinIcon(role) {
  return window.L.divIcon({
    className: `pin pin--${role}`,
    html: `<span class="pin__emoji"><span>${esc(store.emojiOf(role))}</span></span>`,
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
  if (window.L) {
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
  } else {
    el.innerHTML = '<p>The map couldn’t load. Check your internet.</p>';
  }
  updateInfo();
  const ticker = setInterval(updateInfo, 30000);

  return () => {
    clearInterval(ticker);
    if (map) {
      try { map.stop(); map.remove(); } catch { /* map was mid-animation */ }
    }
    map = null;
    markers = {};
    infoEl = null;
  };
}
