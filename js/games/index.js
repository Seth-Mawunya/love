import * as store from '../store.js';
import * as link from '../link.js';
import { esc, toast } from '../ui.js';
import * as push from '../push.js';
import ttt from './ttt.js';
import connect4 from './connect4.js';
import draw from './draw.js';
import quiz from './quiz.js';
import wyr from './wyr.js';
import tod from './tod.js';
import rps from './rps.js';
import memory from './memory.js';

const GAMES = [memory, rps, ttt, connect4, draw, quiz, wyr, tod];

let api;
let openId = null;
let reopen = null;

function ctxFor(g) {
  return {
    me: store.me,
    them: store.them,
    name: store.nameOf,
    emoji: store.emojiOf,
    esc,
    toast,
    online: link.isOnline,
    send: link.send,
    on: link.on,
    isOpen: () => openId === g.id,
    get: () => store.get().games[g.id] || null,
    // Save the new game state here and send it to the other phone.
    set(next) {
      next.ts = Date.now();
      store.update((s) => { s.games[g.id] = next; });
      link.send({ t: 'game', g: g.id, s: next, live: true });
      if (openId === g.id) reopen?.();
      push.notifyPartner({ title: `${g.emoji} ${store.nameOf(store.me())}`, body: `played ${g.title} — your turn!`, path: '#/games/' + g.id, game: g.id });
    },
  };
}

export function init(appApi) {
  api = appApi;
  link.on('game', (d) => {
    const g = GAMES.find((x) => x.id === d.g);
    if (!g || !d.s || typeof d.s !== 'object') return;
    const local = store.get().games[g.id];
    if (local && (local.ts || 0) >= (d.s.ts || 0)) return; // ours is the same or newer
    store.update((s) => { s.games[g.id] = d.s; });
    if (openId === g.id) reopen?.();
    else if (d.live) {
      const them = store.them();
      toast(`${g.emoji} ${store.nameOf(them)} played ${g.title} — your turn?`, { onClick: () => api.go('#/games/' + g.id) });
    }
  });
  // When we reconnect, swap game states so moves made apart catch up.
  link.on('_open', () => {
    Object.entries(store.get().games).forEach(([id, s]) => link.send({ t: 'game', g: id, s }));
  });
  GAMES.forEach((g) => g.init?.(ctxFor(g)));
}

export function render(view, arg) {
  const g = GAMES.find((x) => x.id === arg);
  if (!g) return renderList(view);

  const ctx = ctxFor(g);
  view.innerHTML = `
    <div class="game-head">
      <a class="btn btn--ghost" href="#/games">← Games</a>
      <h2>${g.emoji} ${esc(g.title)}</h2>
    </div>
    <p class="game-sub" id="game-away"></p>
    <section class="card" id="game-box"></section>`;
  const box = view.querySelector('#game-box');
  const away = view.querySelector('#game-away');
  let cleanup = null;

  const paintAway = () => {
    away.textContent = link.isOnline()
      ? ''
      : g.live
        ? `${store.nameOf(store.them())} isn’t here right now — this one works when you’re both in the app.`
        : `${store.nameOf(store.them())} isn’t here right now — your moves will sync when you’re both in the app.`;
  };
  const paint = () => {
    cleanup?.();
    cleanup = g.render(box, ctx) || null;
  };

  openId = g.id;
  reopen = paint;
  paint();
  paintAway();
  const unStatus = link.onStatus(paintAway);

  return () => {
    unStatus();
    cleanup?.();
    openId = null;
    reopen = null;
  };
}

function renderList(view) {
  view.innerHTML = `
    <p class="card__hint">Pick a game. Both of you open the same one to play together.</p>
    <section class="game-grid" aria-label="Games">
      ${GAMES.map(
        (g) => `
        <a class="action" href="#/games/${g.id}">
          <span class="action__icon" aria-hidden="true">${g.emoji}</span>
          <span class="action__title">${esc(g.title)}</span>
          <span class="action__sub">${esc(g.blurb)}</span>
        </a>`
      ).join('')}
    </section>`;
}
