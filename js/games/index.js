import * as store from '../store.js';
import * as link from '../link.js';
import { esc, toast } from '../ui.js';
import * as push from '../push.js';
import * as chat from '../chat.js';
import * as voice from '../voice.js';
import { time } from '../ui.js';
import ttt from './ttt.js';
import connect4 from './connect4.js';
import draw from './draw.js';
import quiz from './quiz.js';
import wyr from './wyr.js';
import tod from './tod.js';
import rps from './rps.js';
import memory from './memory.js';
import ttl from './ttl.js';
import wordle from './wordle.js';
import guess from './guess.js';
import visit from './visit.js';

const GAMES = [guess, ttl, wordle, tod, visit, memory, rps, ttt, connect4, draw, quiz, wyr];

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

const lastToast = {}; // one "your turn?" toast per game per minute, so drawing doesn't spam

export function init(appApi) {
  api = appApi;
  link.on('game', (d) => {
    const g = GAMES.find((x) => x.id === d.g);
    if (!g || !d.s || typeof d.s !== 'object') return;
    const local = store.get().games[g.id];
    let next = d.s;
    if (local && g.merge) {
      // Games where you both play at the same time combine both phones' moves instead of picking one.
      next = g.merge(local, d.s);
      if (JSON.stringify(next) === JSON.stringify(local)) return;
    } else if (local && (local.ts || 0) >= (d.s.ts || 0)) return; // ours is the same or newer
    store.update((s) => { s.games[g.id] = next; });
    if (openId === g.id) reopen?.();
    else if (d.live && Date.now() - (lastToast[g.id] || 0) > 60000) {
      lastToast[g.id] = Date.now();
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
      <button class="btn btn--small" type="button" id="talk">📞 Talk</button>
    </div>
    <p class="game-sub" id="game-away"></p>
    <section class="card" id="game-box"></section>
    <section class="card gchat" aria-label="Chat while you play">
      <ol class="gchat__list" id="gchat-list"></ol>
      <form class="gchat__form" id="gchat-form">
        <label class="sr-only" for="gchat-msg">Message to ${esc(store.nameOf(store.them()))}</label>
        <input class="input" id="gchat-msg" autocomplete="off" maxlength="500" placeholder="Say something while you play…" enterkeyhint="send">
        <button class="btn btn--primary" type="submit">Send</button>
      </form>
    </section>`;
  const box = view.querySelector('#game-box');
  const away = view.querySelector('#game-away');
  let cleanup = null;

  // 📞 Talk: a voice call that keeps going while you play (and while you switch games).
  const talk = view.querySelector('#talk');
  const paintTalk = (st = voice.getState()) => { talk.hidden = st !== 'idle'; };
  talk.addEventListener('click', () => voice.start());
  paintTalk();
  const unVoice = voice.onChange(paintTalk);

  // A little chat under the game: the last few messages and a box to reply.
  const list = view.querySelector('#gchat-list');
  const drawChat = () => {
    const me = store.me();
    const msgs = store.get().messages.slice(-4);
    list.innerHTML = msgs.length
      ? msgs.map((m) => {
          const what = m.kind === 'photo' ? '📷 Photo' : m.kind === 'voice' ? '🎤 Voice note' : m.kind === 'buzz' ? '💗 Buzz' : m.text;
          return `<li class="msg ${m.from === me ? 'msg--me' : ''}"><p class="msg__bubble">${esc(what)}</p><span class="msg__meta">${time(m.ts)}</span></li>`;
        }).join('')
      : `<li class="gchat__empty">Talk while you play: send a message here or tap 📞 Talk.</li>`;
  };
  drawChat();
  const unChat = store.subscribe(drawChat);
  view.querySelector('#gchat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = view.querySelector('#gchat-msg');
    const text = input.value.trim();
    if (!text) return;
    chat.sendText(text);
    input.value = '';
  });

  const paintAway = () => {
    // Turn games just work (moves arrive later), so only live games mention it, and only once it's clear.
    away.textContent = g.live && link.getPresence() === 'away' ? `Best when ${store.nameOf(store.them())} is here too 💞` : '';
  };
  const paint = () => {
    cleanup?.();
    cleanup = g.render(box, ctx) || null;
  };

  openId = g.id;
  reopen = paint;
  paint();
  paintAway();
  const unStatus = link.onPresence(paintAway);

  return () => {
    unStatus();
    unVoice();
    unChat();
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
