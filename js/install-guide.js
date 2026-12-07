// iPhone and iPad can't add a website to the Home Screen from a button: Apple only allows it from Safari's
// Share menu. This guide shows the taps one by one, then points at the Share button on the screen.
import { esc, toast } from './ui.js';

const ua = navigator.userAgent;
const isIPad = /ipad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const otherBrowser = (ua.match(/CriOS|FxiOS|EdgiOS|OPiOS/) || [])[0];
const safariVersion = +((ua.match(/Version\/(\d+)/) || [])[1] || 0);
// Safari 26 moved Share into the ••• menu at the bottom right.
const shareInMenu = !otherBrowser && !isIPad && safariVersion >= 26;
const BROWSER_NAMES = { CriOS: 'Chrome', FxiOS: 'Firefox', EdgiOS: 'Edge', OPiOS: 'Opera' };

const HINT_MS = 12000;
let hintEl = null;

function shareStep() {
  if (otherBrowser) {
    return {
      title: `Tap <strong>Share ⬆️</strong> in ${BROWSER_NAMES[otherBrowser]}`,
      note: 'It’s in the address bar or the menu. If “Add to Home Screen” isn’t there, open this page in Safari instead.',
    };
  }
  if (isIPad) return { title: 'Tap <strong>Share ⬆️</strong> at the top right', note: '' };
  if (shareInMenu) return { title: 'Tap <strong>•••</strong> at the bottom right, then <strong>Share ⬆️</strong>', note: '' };
  return { title: 'Tap <strong>Share ⬆️</strong> at the bottom of the screen', note: 'If you don’t see the bar, scroll up a little.' };
}

export function showGuide() {
  const share = shareStep();
  const d = document.createElement('dialog');
  d.className = 'sheet guide';
  d.setAttribute('aria-labelledby', 'guide-title');
  d.innerHTML = `
    <h2 class="sheet__title" id="guide-title">📲 Add Sweet Nest to your Home Screen</h2>
    <aside class="guide__tip">
      <p><strong>Opened this from WhatsApp, Instagram or Messages?</strong> First tap <strong>🧭</strong> or <strong>•••</strong> and choose <strong>Open in Safari</strong>.</p>
      <button class="btn btn--block" type="button" id="guide-copy">Copy link to paste in Safari</button>
    </aside>
    <ol class="guide__steps">
      <li>
        <p>${share.title}</p>
        ${share.note ? `<p class="card__hint">${share.note}</p>` : ''}
        <div class="guide__mock guide__mock--bar" aria-hidden="true">
          ${shareInMenu ? '<span class="guide__key">•••</span><span>→</span>' : ''}<span class="guide__key">⬆️</span>
        </div>
      </li>
      <li>
        <p>Scroll down and tap <strong>Add to Home Screen</strong></p>
        <p class="card__hint">Not in the list? Tap <strong>View More</strong> or <strong>Edit Actions</strong> at the bottom.</p>
        <div class="guide__mock guide__mock--row" aria-hidden="true"><span class="guide__plus">＋</span> Add to Home Screen</div>
      </li>
      <li>
        <p>Keep <strong>Open as Web App</strong> on, then tap <strong>Add</strong></p>
      </li>
      <li>
        <p>Open <strong>Sweet Nest</strong> from your Home Screen</p>
        <div class="guide__mock guide__mock--icon" aria-hidden="true">
          <img src="icons/apple-touch-icon.png" alt="" width="60" height="60"><span>Sweet Nest</span>
        </div>
      </li>
    </ol>
    <div class="sheet__actions">
      <button class="btn btn--primary btn--block" type="button" id="guide-go">Show me the Share button</button>
      <button class="btn btn--ghost btn--block" type="button" id="guide-close">Close</button>
    </div>`;

  d.querySelector('#guide-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      toast('Link copied — open Safari and paste it in the address bar');
    } catch {
      toast('Copy the address from the top of this page');
    }
  });
  d.querySelector('#guide-go').addEventListener('click', () => {
    d.close();
    pointAtShare();
  });
  d.querySelector('#guide-close').addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d);
  d.showModal();
}

// A bouncing arrow at the edge of the page, pointing to where Share sits in the browser.
function pointAtShare() {
  hintEl?.remove();
  const where = isIPad ? 'top' : shareInMenu ? 'right' : otherBrowser ? 'top' : 'center';
  const label = shareInMenu ? 'Tap ••• then Share' : 'Tap Share ⬆️';
  hintEl = document.createElement('div');
  hintEl.className = `share-hint share-hint--${where}`;
  hintEl.setAttribute('role', 'status');
  hintEl.innerHTML = `<span class="share-hint__label">${esc(label)}</span><span class="share-hint__arrow" aria-hidden="true">${where === 'top' ? '⬆️' : '⬇️'}</span>`;
  const remove = () => { hintEl?.remove(); hintEl = null; };
  hintEl.addEventListener('click', remove);
  document.addEventListener('visibilitychange', remove, { once: true });
  setTimeout(remove, HINT_MS);
  document.body.appendChild(hintEl);
}
