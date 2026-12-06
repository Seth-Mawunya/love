// Checks for a new version of Sweet Nest and updates the app.
// - When the app opens or comes back on screen, it updates straight away (unless you're busy).
// - While you're using it, it shows a "New version" button instead, so it never reloads mid-game.
import { APP_VERSION, FILES } from './version.js';

const CHECK_EVERY_MS = 5 * 60 * 1000;
const RETRY_GUARD_MS = 2 * 60 * 1000;
const GUARD_KEY = 'sweetnest.updatedTo';

let isBusy = () => false;
let bar = null;
let applying = false;

export function init(opts = {}) {
  if (opts.isBusy) isBusy = opts.isBusy;
  check(true);
  setInterval(() => check(false), CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) check(true);
  });
  window.addEventListener('online', () => check(false));
}

async function latestVersion() {
  const res = await fetch(`js/version.js?check=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) return null;
  const m = (await res.text()).match(/APP_VERSION\s*=\s*'([^']+)'/);
  return m ? m[1] : null;
}

async function check(mayApplyNow) {
  if (applying || !navigator.onLine) return;
  let latest;
  try {
    latest = await latestVersion();
  } catch {
    return;
  }
  if (!latest || latest === APP_VERSION) return;

  // Don't loop: if we just reloaded for this version and still don't have it, ask instead.
  const guard = JSON.parse(sessionStorage.getItem(GUARD_KEY) || 'null');
  const justTried = guard && guard.v === latest && Date.now() - guard.at < RETRY_GUARD_MS;

  if (mayApplyNow && !isBusy() && !justTried) apply(latest);
  else showBar(latest);
}

function showBar(latest) {
  if (bar) return;
  bar = document.createElement('button');
  bar.type = 'button';
  bar.className = 'update-bar';
  bar.textContent = '✨ New version of Sweet Nest — tap to update';
  bar.addEventListener('click', () => apply(latest));
  document.body.appendChild(bar);
}

export async function apply(latest) {
  if (applying) return;
  applying = true;
  if (bar) bar.textContent = '✨ Updating…';
  sessionStorage.setItem(GUARD_KEY, JSON.stringify({ v: latest, at: Date.now() }));
  // Pull fresh copies of every file so the reload can't pick up old ones.
  await Promise.all(FILES.map((f) => fetch(f, { cache: 'reload' }).catch(() => {})));
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch { /* no service worker */ }
  location.reload();
}
