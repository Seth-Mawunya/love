import * as store from './store.js';

// Someone's picture: their profile photo if they have one, otherwise their emoji.
export const face = (role, person = store.person(role)) =>
  person?.photo ? `<img class="face" src="${person.photo}" alt="">` : esc(person?.emoji || '💗');

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(text, { onClick, ms = 4000 } = {}) {
  const box = document.getElementById('toasts');
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'toast';
  el.textContent = text;
  el.addEventListener('click', () => {
    el.remove();
    onClick?.();
  });
  box.appendChild(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), ms);
}

export function hearts(emoji = '💗', count = 16) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.getElementById('hearts');
  for (let i = 0; i < count; i++) {
    const h = document.createElement('span');
    h.className = 'heart-fly';
    h.textContent = emoji;
    h.style.left = Math.random() * 92 + '%';
    h.style.animationDelay = Math.random() * 0.9 + 's';
    h.style.setProperty('--spin', (Math.random() * 60 - 30).toFixed(0) + 'deg');
    box.appendChild(h);
    setTimeout(() => h.remove(), 4000);
  }
}

export function vibrate(pattern = [180, 80, 180]) {
  try { navigator.vibrate?.(pattern); } catch { /* not supported (iPhone) */ }
}

let audio;
export function chime(kind = 'msg') {
  if (!store.get().sound) return;
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'buzz' ? [660, 880, 1100] : [880, 1175];
    notes.forEach((f, i) => {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t = audio.currentTime + i * 0.11;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g).connect(audio.destination);
      o.start(t);
      o.stop(t + 0.3);
    });
  } catch { /* audio blocked */ }
}

export function ago(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const time = (ts) => new Date(ts).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

// A small <dialog> with buttons. Resolves with the chosen value (or null if dismissed).
export function ask({ title, text = '', actions }) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'sheet';
    d.innerHTML = `
      <h2 class="sheet__title">${esc(title)}</h2>
      ${text ? `<p class="sheet__text">${esc(text)}</p>` : ''}
      <div class="sheet__actions">
        ${actions
          .map(
            (a, i) =>
              `<button type="button" class="btn btn--block ${a.style ? 'btn--' + a.style : ''}" data-i="${i}">${esc(a.label)}</button>`
          )
          .join('')}
      </div>`;
    let value = null;
    d.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (b) {
        value = actions[+b.dataset.i].value;
        d.close();
      } else if (e.target === d) {
        d.close();
      }
    });
    d.addEventListener('close', () => {
      d.remove();
      resolve(value);
    });
    document.body.appendChild(d);
    d.showModal();
  });
}

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
