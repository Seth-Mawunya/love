import * as store from '../store.js';
import * as link from '../link.js';
import { esc, toast } from '../ui.js';
import * as push from '../push.js';
import * as chat from '../chat.js';
import * as voice from '../voice.js';
import { time } from '../ui.js';
import * as sfx from '../sound.js';
import * as points from '../points.js';
import { ask } from '../ui.js';
import { ICONS } from '../icons.js';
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
// A move you've made but not sent yet (like iMessage games): you can change it until you tap Send.
const drafts = {};

// Round wins live in s.score (Memory counts pairs there, so its round wins are in s.wins).
const roundsOf = (g, s) => s?.[g.scoreKey || 'score'] || {};
const won = (g, before, after, r) => (roundsOf(g, after)[r] || 0) > (roundsOf(g, before)[r] || 0);

// Win / lose / draw sounds when a round ends.
function resultSound(g, before, after) {
  if (won(g, before, after, store.me())) return sfx.play('win');
  if (won(g, before, after, store.them())) return sfx.play('lose');
  if (after?.winner === 'draw' && before?.winner !== 'draw') sfx.play('draw');
}

// Who won the round this move finished, if it finished one.
function roundWinner(g, before, after) {
  const a = won(g, before, after, 'a');
  const b = won(g, before, after, 'b');
  if (a && b) return 'both';
  if (a) return 'a';
  if (b) return 'b';
  if (after?.winner === 'draw' && before?.winner !== 'draw') return 'draw';
  return null;
}

// Save and send a move for real.
function commit(g, next, { card = false, gaveUp = null } = {}) {
  const before = store.get().games[g.id] || null;
  delete drafts[g.id];
  next.ts = Date.now();
  store.update((s) => { s.games[g.id] = next; });
  link.send({ t: 'game', g: g.id, s: next, live: true });
  const winner = roundWinner(g, before, next);
  if (winner) points.roundOver(g.id, next.ts, winner, { gaveUp, mode: g.rounds || 'duel' });
  if (card) {
    sfx.play('send');
    chat.sendGameCard(g.id, g.title);
  }
  setTimeout(() => resultSound(g, before, next), card ? 350 : 0);
  if (openId === g.id) reopen?.();
  push.notifyPartner({ title: `${g.emoji} ${store.nameOf(store.me())}`, body: `played ${g.title} — your turn!`, path: '#/games/' + g.id, game: g.id });
}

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
    // The state to show: your unsent move if there is one, otherwise the saved game.
    get: () => drafts[g.id]?.next || store.get().games[g.id] || null,
    sound: sfx.play,
    // Save the new game state here and send it to the other phone straight away.
    // card: also post a game card in the chat (for a real move, like iMessage).
    set: (next, opts) => commit(g, next, opts),
    // Restarting a round half-way costs: the other person gets the round (+10 💗, and you get a forfeit)
    // and you lose 5 💗. Nothing played yet: free.
    async giveUp(next) {
      const them = store.nameOf(store.them());
      const ok = await ask({
        title: 'Give up this round?',
        text: `${them} gets the win and +${points.WIN} 💗. You lose ${points.GIVE_UP} 💗 and get a forfeit.`,
        actions: [
          { label: `Give up (−${points.GIVE_UP} 💗)`, value: true, style: 'danger' },
          { label: 'Keep playing', value: false },
        ],
      });
      if (!ok) return;
      const key = g.scoreKey || 'score';
      const out = { ...next, [key]: { ...next[key], [store.them()]: (next[key]?.[store.them()] || 0) + 1 } };
      commit(g, out, { card: true, gaveUp: store.me() });
    },
    // A move that waits for Send (games with stage: true). Other games send it straight away, with a card.
    play(next, soundName) {
      sfx.play(soundName || g.sound || 'tap');
      if (!g.stage) return commit(g, next, { card: true });
      drafts[g.id] = { next };
      if (openId === g.id) reopen?.();
    },
  };
}

// For the chat's game cards: what to show for a game right now.
export function describe(id) {
  const g = GAMES.find((x) => x.id === id);
  if (!g) return null;
  const s = store.get().games[id] || null;
  const me = store.me();
  const them = store.nameOf(store.them());
  const r = points.resultAt(id, s?.ts);
  let result = null;
  let status = null;
  if (r) {
    result = r.winner === 'draw' ? 'draw' : r.winner === 'both' ? 'won' : r.winner === me ? 'won' : 'lost';
    status = result === 'draw' ? `It’s a tie: +${r.pts} 💗 each`
      : r.winner === 'both' ? `You both scored: +${r.pts} 💗 each`
      : result === 'won' ? (r.gaveUp ? `${them} gave up: you win +${r.pts} 💗` : `You won! +${r.pts} 💗`)
      : r.gaveUp ? `You gave up: −${points.GIVE_UP} 💗` : `${them} won this round`;
  }
  status ||= g.status?.(s, me, them);
  if (!status) {
    if (!s) status = 'Tap to play';
    else if (s.winner === 'draw') status = 'It’s a tie 🤝';
    else if (s.winner) status = s.winner === me ? 'You won! 🎉' : `${them} won 🏆`;
    else if (s.turn) status = s.turn === me ? 'Your move ✨' : `Waiting for ${them}…`;
    else status = 'Tap to play';
  }
  let preview = '';
  try { preview = (s && g.preview?.(s, me, store.emojiOf)) || ''; } catch { /* show the emoji instead */ }
  const forfeit = r?.forfeit ? { mine: r.forfeit.who === me, text: r.forfeit.text, done: !!r.forfeit.done } : null;
  return { emoji: g.emoji, title: g.title, status, yours: !result && /your (move|turn)/i.test(status), preview, result, forfeit };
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
    const before = local || null;
    store.update((s) => { s.games[g.id] = next; });
    delete drafts[g.id]; // the game moved on: an unsent move no longer fits
    if (d.live) {
      if (openId === g.id) sfx.play('receive');
      else sfx.play('turn');
      setTimeout(() => resultSound(g, before, next), 300);
    }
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
  points.init();
  chat.setGameInfo(describe);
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
    <div id="game-result"></div>
    <div class="sendbar" id="sendbar" hidden>
      <button class="btn btn--ghost" type="button" id="undo-move">Undo</button>
      <p class="sendbar__text">Happy with it?<small>Tap somewhere else to change your move</small></p>
      <button class="sendbar__send" type="button" id="send-move" aria-label="Send your move">${ICONS.up}<span>Send</span></button>
    </div>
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
    const msgs = store.get().messages.filter((m) => m.kind !== 'game').slice(-4);
    list.innerHTML = msgs.length
      ? msgs.map((m) => {
          const what = m.kind === 'photo' ? '📷 Photo' : m.kind === 'voice' ? '🎤 Voice note' : m.kind === 'buzz' ? '💗 Buzz' : m.kind === 'game' ? `🎮 ${m.text}` : m.text;
          return `<li class="msg ${m.from === me ? 'msg--me' : ''}"><p class="msg__bubble">${esc(what)}</p><span class="msg__meta">${time(m.ts)}</span></li>`;
        }).join('')
      : `<li class="gchat__empty">Talk while you play: send a message here or tap 📞 Talk.</li>`;
  };
  drawChat();
  // How the last round went: trophy or cross, points, and the loser's forfeit.
  const resultEl = view.querySelector('#game-result');
  let lastResult = '';
  const drawResult = () => {
    const html = resultHtml(g.id);
    if (html === lastResult) return;
    lastResult = html;
    resultEl.innerHTML = html;
  };
  resultEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-done]');
    if (!b) return;
    points.markDone(b.dataset.done);
    sfx.play('right');
  });
  drawResult();
  const unChat = store.subscribe(() => { drawChat(); drawResult(); });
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
  const sendbar = view.querySelector('#sendbar');
  const sig = (b) => [...b.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `${a.name}=${a.value}`).join('&');
  const paint = () => {
    cleanup?.();
    cleanup = g.render(box, ctx) || null;
    const drafting = !!drafts[g.id];
    sendbar.hidden = !drafting;
    box.classList.toggle('game-box--draft', drafting);
    if (drafting) {
      // Let them tap another spot to change their mind.
      box.querySelectorAll('button[disabled]').forEach((b) => { if (sig(b)) b.disabled = false; });
      const st = box.querySelector('.game-status');
      if (st) st.textContent = 'Your move is ready: tap Send ↑';
    }
  };
  // While a move waits, tapping the board changes it instead of playing a second move.
  box.addEventListener('click', (e) => {
    if (!drafts[g.id]) return;
    const b = e.target.closest('button');
    if (!b || !box.contains(b)) return;
    const key = sig(b);
    if (!key) return; // Restart and similar buttons work as usual
    e.stopPropagation();
    e.preventDefault();
    delete drafts[g.id];
    paint();
    const again = [...box.querySelectorAll('button')].find((x) => sig(x) === key && !x.disabled);
    if (again) again.click();
    else sfx.play('undo');
  }, true);
  view.querySelector('#undo-move').addEventListener('click', () => {
    delete drafts[g.id];
    sfx.play('undo');
    paint();
  });
  view.querySelector('#send-move').addEventListener('click', () => {
    const d = drafts[g.id];
    if (d) commit(g, d.next, { card: true });
  });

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

function resultHtml(id) {
  const s = store.get().games[id];
  const r = points.resultAt(id, s?.ts);
  if (!r) return '';
  const me = store.me();
  const them = store.nameOf(store.them());
  const mine = r.winner === 'both' || r.winner === me;
  const big = r.winner === 'draw' ? '🤝' : mine ? '🏆' : '❌';
  const head = r.winner === 'draw' ? `A tie! +${r.pts} 💗 each`
    : r.winner === 'both' ? `You both scored! +${r.pts} 💗 each`
    : mine ? (r.gaveUp ? `${esc(them)} gave up. You win! +${r.pts} 💗` : `You won! +${r.pts} 💗`)
    : r.gaveUp ? `You gave up: −${points.GIVE_UP} 💗` : `${esc(them)} won this round`;
  const f = r.forfeit;
  const forfeit = !f ? '' : f.who === me
    ? `<div class="forfeit"><span class="forfeit__tag">😈 Your forfeit</span><p>${esc(f.text)}</p>${f.done ? '<span class="forfeit__done">Done ✓</span>' : `<button class="btn btn--primary btn--small" type="button" data-done="${esc(f.id)}">I did it ✓</button>`}</div>`
    : `<div class="forfeit"><span class="forfeit__tag">😈 ${esc(them)}’s forfeit</span><p>${esc(f.text)}</p>${f.done ? `<span class="forfeit__done">${esc(them)} did it ✓</span>` : '<small>Make sure they do it 😏</small>'}</div>`;
  return `<section class="result result--${r.winner === 'draw' ? 'draw' : mine ? 'won' : 'lost'}">
    <span class="result__big" aria-hidden="true">${big}</span>
    <strong class="result__head">${head}</strong>
    ${forfeit}
  </section>`;
}

function pointsBar() {
  const t = points.totals();
  const me = store.me();
  const them = store.them();
  const owed = points.owed();
  const lead = t[me] === t[them] ? 'Neck and neck 💞' : t[me] > t[them] ? 'You’re in the lead 👑' : `${esc(store.nameOf(them))} is in the lead 👑`;
  return `
    <section class="card points">
      <h2>💗 Love points</h2>
      <div class="points__row">
        ${['a', 'b'].map((r) => `<div class="points__who ${t[r] >= t[r === 'a' ? 'b' : 'a'] && t[r] > 0 ? 'points__who--top' : ''}">
          <span class="points__emoji">${esc(store.emojiOf(r))}</span>
          <strong>${t[r]}</strong>
          <small>${esc(store.nameOf(r))}</small>
        </div>`).join('<span class="points__vs">vs</span>')}
      </div>
      <p class="card__hint">${lead} · Win a round: +${points.WIN} 💗 · Tie: +${points.DRAW} 💗 · Give up: −${points.GIVE_UP} 💗. Whoever loses gets a forfeit.</p>
      ${owed.length ? `<ul class="owed">${owed.slice(0, 6).map((f) => `
        <li class="owed__item">
          <span>${f.who === me ? '😈 You owe' : `😈 ${esc(store.nameOf(f.who))} owes`}: ${esc(f.text)}</span>
          ${f.who === me ? `<button class="btn btn--small" type="button" data-done="${esc(f.id)}">Done ✓</button>` : ''}
        </li>`).join('')}</ul>` : ''}
    </section>`;
}

function renderList(view) {
  view.innerHTML = `
    ${pointsBar()}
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
  view.querySelector('.points').addEventListener('click', (e) => {
    const b = e.target.closest('[data-done]');
    if (!b) return;
    points.markDone(b.dataset.done);
    sfx.play('right');
    renderList(view);
  });
}
