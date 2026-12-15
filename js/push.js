// Notifications when the app is closed. Built in: the phone gives Sweet Nest a private notification
// address, the app leaves it on our own server (server/), and the server rings it when your love
// sends something. No extra app needed. On iPhone this works once Sweet Nest is on the Home Screen (iOS 16.4+).
// Older phones can still use the free ntfy app instead (see Settings); it's used when built-in isn't set up.
import * as store from './store.js';
import * as link from './link.js';
import { isIOS, isStandalone } from './ui.js';
import { nestPath, VAPID_PUBLIC } from './server.js';

const NTFY = 'https://ntfy.sh';
const SITE = location.origin + location.pathname.replace(/index\.html$/, '');
const GAME_PUSH_GAP_MS = 60000;

let partnerHidden = false;
const lastGamePush = {};
const topicCache = {};

export function init() {
  link.on('_open', () => {
    partnerHidden = false;
    sendVisibility();
  });
  link.on('_close', () => { partnerHidden = false; });
  link.on('vis', (d) => {
    partnerHidden = !!d.hidden;
    if (typeof d.ios === 'boolean' && d.ios !== store.get().partnerIOS) {
      store.update((s) => { s.partnerIOS = d.ios; });
    }
    if (typeof d.notif === 'boolean' && d.notif !== store.get().partnerNotif) {
      store.update((s) => { s.partnerNotif = d.notif; });
    }
  });
  document.addEventListener('visibilitychange', sendVisibility);
  // Tapping a notification while the app is already open: go to the right screen.
  navigator.serviceWorker?.addEventListener('message', (e) => {
    if (e.data?.t === 'go' && typeof e.data.path === 'string') location.hash = e.data.path;
  });
  refresh();
}

function sendVisibility() {
  link.send({ t: 'vis', hidden: document.hidden, ios: isIOS(), notif: state() === 'on' });
}

/* ---------- built-in notifications ---------- */

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// on | off | blocked | install-first (iPhone outside the Home Screen app) | unsupported
export function state() {
  if (isIOS() && !isStandalone()) return 'install-first';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && store.get().push.on ? 'on' : 'off';
}

const keyBytes = () => {
  const t = VAPID_PUBLIC.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
};

async function subscription(create) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() });
  return sub;
}

async function register(sub) {
  const res = await fetch(`${await nestPath(store.get().pair.code)}/sub/${store.me()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sub.toJSON()),
  });
  if (!res.ok) throw new Error('server ' + res.status);
}

// Must run from a tap (phones only ask for permission then). Returns '' when it worked, otherwise why not.
export async function enable() {
  const st = state();
  if (st === 'install-first') return 'Add Sweet Nest to your Home Screen first, then turn notifications on from there.';
  if (st === 'unsupported') return 'This browser can’t show notifications. Try Chrome, or use the ntfy app below.';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'Notifications are blocked. Allow them for Sweet Nest in your phone’s settings, then try again.';
  try {
    await register(await subscription(true));
  } catch {
    return 'Couldn’t reach the Sweet Nest server. Check your internet and try again.';
  }
  store.update((s) => { s.push.on = true; s.push.setupDone = true; });
  sendVisibility(); // let their phone know notifications now reach this one
  return '';
}

export async function disable() {
  store.update((s) => { s.push.on = false; });
  sendVisibility();
  try {
    const sub = await subscription(false);
    if (sub) {
      await fetch(`${await nestPath(store.get().pair.code)}/sub/${store.me()}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
    }
  } catch { /* fine */ }
}

// Each time the app opens: make sure the server still has this phone's current notification address.
async function refresh() {
  if (state() !== 'on' || !store.get().pair) return;
  try { await register(await subscription(true)); } catch { /* next time */ }
}

/* ---------- sending ---------- */

// True when the other phone can't see things live: app closed, or open but in the background.
export const partnerAway = () => !link.isOnline() || partnerHidden;

async function ring(role, note) {
  try {
    const res = await fetch(`${await nestPath(store.get().pair.code)}/notify/${role}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(note),
    });
    return res.ok ? (await res.json()).sent || 0 : 0;
  } catch {
    return 0;
  }
}

export async function notifyPartner({ title, body, path = '#/home', game }) {
  if (!store.get().push.send || !store.get().pair) return false;
  if (!partnerAway()) return false;
  if (game) {
    if (Date.now() - (lastGamePush[game] || 0) < GAME_PUSH_GAP_MS) return false;
    lastGamePush[game] = Date.now();
  }
  const them = store.them();
  if (await ring(them, { title, body, path, tag: path.split('/')[1] || 'home' })) return true;
  return ntfyPost(await topicFor(them), { title, body, path }); // their phone uses ntfy instead
}

export async function testMine() {
  const note = { title: '💞 Sweet Nest', body: `It works! You'll get notes from ${store.nameOf(store.them())} here.`, path: '#/settings', tag: 'test' };
  if (state() === 'on' && (await ring(store.me(), note))) return true;
  return ntfyPost(await topicFor(store.me()), note);
}

export const preview = (text) => (store.get().push.preview ? text : 'sent you something sweet 💌');

/* ---------- ntfy, for phones that can't do built-in notifications ---------- */

export async function topicFor(role) {
  const code = store.get().pair.code;
  const key = code + role;
  if (topicCache[key]) return topicCache[key];
  const bytes = new TextEncoder().encode(`sweetnest:${code}:${role}`);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  topicCache[key] = 'sweetnest-' + hex.slice(0, 20);
  return topicCache[key];
}

async function ntfyPost(topic, { title, body, path }) {
  const params = new URLSearchParams({ title });
  // Android opens the installed app from the link. iPhone would open Safari instead, so we leave it out there.
  if (path && store.get().partnerIOS === false) params.set('click', SITE + path);
  try {
    const res = await fetch(`${NTFY}/${topic}?${params}`, { method: 'POST', body: body || ' ' });
    return res.ok;
  } catch {
    return false;
  }
}
