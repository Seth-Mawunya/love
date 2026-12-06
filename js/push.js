// Notifications when the app is closed, through the free ntfy app (https://ntfy.sh). No account, no database.
// Each person subscribes in ntfy to their own private channel name. It's made from your secret nest code,
// so only your two phones can work it out.
import * as store from './store.js';
import * as link from './link.js';
import { isIOS } from './ui.js';

const SERVER = 'https://ntfy.sh';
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
  });
  document.addEventListener('visibilitychange', sendVisibility);
}

function sendVisibility() {
  link.send({ t: 'vis', hidden: document.hidden, ios: isIOS() });
}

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

// True when the other phone can't see things live: app closed, or open but in the background.
export const partnerAway = () => !link.isOnline() || partnerHidden;

async function post(topic, { title, body, path }) {
  const params = new URLSearchParams({ title });
  // Android opens the installed app from the link. iPhone would open Safari instead, so we leave it out there.
  if (path && store.get().partnerIOS === false) params.set('click', SITE + path);
  try {
    const res = await fetch(`${SERVER}/${topic}?${params}`, { method: 'POST', body: body || ' ' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function notifyPartner({ title, body, path = '#/home', game }) {
  if (!store.get().push.send || !store.get().pair) return false;
  if (!partnerAway()) return false;
  if (game) {
    if (Date.now() - (lastGamePush[game] || 0) < GAME_PUSH_GAP_MS) return false;
    lastGamePush[game] = Date.now();
  }
  return post(await topicFor(store.them()), { title, body, path });
}

export async function testMine() {
  const me = store.me();
  return post(await topicFor(me), {
    title: `💞 Sweet Nest`,
    body: `It works! You'll get notes from ${store.nameOf(store.them())} here.`,
  });
}

export const preview = (text) => (store.get().push.preview ? text : 'sent you something sweet 💌');
