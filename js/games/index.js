import * as store from '../store.js';
import * as link from '../link.js';
import { esc, toast, time, ask, face, hearts, vibrate } from '../ui.js';
import * as push from '../push.js';
import * as chat from '../chat.js';
import * as sfx from '../sound.js';
import * as points from '../points.js';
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
import dots from './dots.js';
import brain from './brain.js';
import likely from './likely.js';
import riddle from './riddle.js';
import dice from './dice.js';

const GAMES = [guess, ttl, wordle, tod, visit, memory, rps, ttt, connect4, draw, quiz, wyr, dots, brain, likely, riddle, dice];

// The list, grouped the way you'd look for them.
const GROUPS = [
  ['Know each other', ['brain', 'likely', 'quiz', 'ttl']],
  ['Quick games', ['dots', 'c4', 'ttt', 'rps', 'memory', 'wordle']],
  ['Just us two', ['dice', 'tod', 'wyr', 'visit']],
  ['Create together', ['riddle', 'guess', 'draw']],
];

let api;
let openId = null;
let reopen = null;
const painted = {}; // the state each open game last showed, so only what's new moves
const paintedDraft = {}; // …and whether that was a move not sent yet
const unsaved = {}; // what you'd typed when you left a game: { ts, fields }
const CHAT_FRESH_MS = 10 * 60 * 1000;
let holdUntil = 0; // a reveal is playing (Rock Paper Scissors): the result waits for it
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

// Is it this person's move?
function turnFor(g, s, role) {
  if (!s) return false;
  const st = g.status?.(s, role, '');
  return st ? /your (move|turn)/i.test(st) : !s.winner && s.turn === role;
}

// Both hands are in: keep the result back until the reveal has played.
function holdResult(g, before, after) {
  if (g.revealMs && g.settled?.(after) && !g.settled(before) && openId === g.id) holdUntil = Date.now() + g.revealMs;
}

// A round just ended: the reveal first (if the game has one), then the sound and the confetti.
function celebrate(g, before, after, wait = 300) {
  const winner = roundWinner(g, before, after);
  if (holdUntil > Date.now()) wait = holdUntil - Date.now();
  setTimeout(() => {
    resultSound(g, before, after);
    if (openId === g.id && (winner === 'both' || winner === store.me())) hearts('🎉', 12);
  }, wait);
}

// Save and send a move for real.
function commit(g, next, { card = false, gaveUp = null } = {}) {
  const before = store.get().games[g.id] || null;
  delete drafts[g.id];
  next.ts = Date.now();
  holdResult(g, before, next);
  store.update((s) => { s.games[g.id] = next; });
  link.send({ t: 'game', g: g.id, s: next, live: true });
  const winner = roundWinner(g, before, next);
  if (winner) points.roundOver(g.id, next.ts, winner, { gaveUp, mode: g.rounds || 'duel' });
  if (card) {
    sfx.play('send');
    chat.sendGameCard(g.id, g.title);
  }
  celebrate(g, before, next, card ? 350 : 0);
  if (openId === g.id) reopen?.();
  // Only a real move rings their phone, not opening a game, flipping one card or saving a line.
  const theirs = turnFor(g, next, store.them());
  if (card || (before && theirs && !turnFor(g, before, store.them()))) {
    push.notifyPartner({ title: `${g.emoji} ${store.nameOf(store.me())}`, body: `played ${g.title}${theirs ? ': your turn!' : ''}`, path: '#/games/' + g.id, game: g.id });
  }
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
    scoreKey: g.id === 'memory' ? 'score' : g.scoreKey || 'score',
    prev: () => painted[g.id], // what the screen showed before this (undefined when it just opened)
    prevDraft: () => !!paintedDraft[g.id],
    drafting: () => !!drafts[g.id], // your move is waiting for Send: don't show what it would reveal
    repaint: () => { if (openId === g.id) reopen?.(); },
    // The state to show: your unsent move if there is one, otherwise the saved game.
    get: () => drafts[g.id]?.next || store.get().games[g.id] || null,
    sound: sfx.play,
    face,
    celebrate: (emoji) => hearts(emoji, 12),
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
      vibrate(12);
      if (!g.stage) return commit(g, next, { card: true });
      drafts[g.id] = { next };
      if (openId === g.id) reopen?.();
    },
  };
}

// For the chat's game cards: what to show for a game right now.
// The title shown in the top bar inside a game.
export function titleOf(id) {
  const g = GAMES.find((x) => x.id === id);
  return g ? g.short || g.title : '';
}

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
    holdResult(g, before, next);
    store.update((s) => { s.games[g.id] = next; });
    // You both moved at the same moment, and the round ended when the two phones compared notes. Both phones
    // work out the same result with the same ids, so the points count once.
    if (g.settled && local && g.settled(next) && !g.settled(local) && !g.settled(d.s)) {
      const winner = roundWinner(g, before, next);
      if (winner) points.roundOver(g.id, next.ts, winner, { mode: g.rounds || 'duel', shared: true });
    }
    delete drafts[g.id]; // the game moved on: an unsent move no longer fits
    if (d.live) {
      if (openId === g.id) sfx.play('receive');
      else sfx.play('turn');
      celebrate(g, before, next);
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
  const shell = document.querySelector('.shell');
  shell?.setAttribute('data-game', g.id); // the tabs step aside while you play
  view.innerHTML = `
    <p class="game-sub" id="game-away" hidden></p>
    <section class="card game-box" id="game-box"></section>
    <div id="game-result"></div>
    <div class="dock">
      <a class="dock__next" id="game-next" hidden></a>
      <div class="sendbar" id="sendbar" hidden>
        <button class="btn btn--ghost" type="button" id="undo-move">Undo</button>
        <p class="sendbar__text">Happy with it?<small>Tap somewhere else to change it</small></p>
        <button class="sendbar__send" type="button" id="send-move" aria-label="Send your move">${ICONS.up}<span>Send</span></button>
      </div>
      <section class="gchat" aria-label="Chat while you play">
        <ol class="gchat__list" id="gchat-list"></ol>
        <form class="gchat__form" id="gchat-form">
          <label class="sr-only" for="gchat-msg">Message to ${esc(store.nameOf(store.them()))}</label>
          <input class="input" id="gchat-msg" autocomplete="off" maxlength="500" placeholder="Message ${esc(store.nameOf(store.them()))}" enterkeyhint="send">
          <button class="gchat__send" type="submit" aria-label="Send">${ICONS.up}</button>
        </form>
      </section>
    </div>`;
  const box = view.querySelector('#game-box');
  const away = view.querySelector('#game-away');
  let cleanup = null;

  // The last thing you each said, so you can talk without leaving the game. Only fresh messages, so the board keeps the room.
  const list = view.querySelector('#gchat-list');
  let lastChat = '';
  const drawChat = () => {
    const me = store.me();
    const msgs = store.get().messages.filter((m) => ['text', 'photo', 'voice'].includes(m.kind) && !m.del && Date.now() - m.ts < CHAT_FRESH_MS).slice(-2);
    const html = msgs.map((m) => `<li class="gchat__msg ${m.from === me ? 'gchat__msg--me' : ''}">${esc(m.kind === 'photo' ? '📷 Photo' : m.kind === 'voice' ? '🎤 Voice note' : m.text)}</li>`).join('');
    if (html === lastChat) return;
    lastChat = html;
    list.innerHTML = html;
  };
  // How the last round went: trophy or cross, points, and the loser's forfeit.
  const resultEl = view.querySelector('#game-result');
  let lastResult = '';
  let resultTimer = null;
  const drawResult = () => {
    const wait = holdUntil - Date.now();
    clearTimeout(resultTimer);
    if (wait > 0) { resultTimer = setTimeout(drawResult, wait + 20); return; }
    const html = resultHtml(g.id);
    if (html === lastResult) return;
    const fresh = html && !lastResult && painted[g.id];
    lastResult = html;
    resultEl.innerHTML = html;
    if (fresh) resultEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  resultEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-done]');
    if (!b) return;
    points.markDone(b.dataset.done);
    sfx.play('right');
  });
  // Nothing to do here right now, but another game is waiting for you: one tap to get there.
  const nextEl = view.querySelector('#game-next');
  const drawNext = () => {
    const s = store.get().games[g.id];
    const other = drafts[g.id] || !s || turnFor(g, s, store.me()) || resultHtml(g.id) ? null : waitingForMe().find((x) => x.id !== g.id);
    nextEl.hidden = !other;
    if (!other) return;
    nextEl.href = '#/games/' + other.id;
    nextEl.textContent = `${other.emoji} It’s your move in ${other.title} ›`;
  };
  const onStore = () => { drawChat(); drawResult(); drawNext(); };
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
    away.hidden = !away.textContent;
  };

  // What you've typed so far (and where the cursor is) survives when the other phone's move redraws the game.
  let submitted = false;
  const fieldKey = (f) => `${f.name || f.id}${f.type === 'radio' ? '=' + f.value : ''}`;
  const readFields = () => [...box.querySelectorAll('form input, form textarea')].map((f) => ({
    key: fieldKey(f), value: f.value, checked: f.checked, focused: f === document.activeElement, at: f.selectionStart,
  }));
  const writeFields = (saved) => {
    const now = new Map([...box.querySelectorAll('form input, form textarea')].map((f) => [fieldKey(f), f]));
    saved.forEach((o) => {
      const f = now.get(o.key);
      if (!f) return;
      if (f.type === 'radio' || f.type === 'checkbox') f.checked = o.checked;
      else f.value = o.value;
      if (o.focused) {
        f.focus({ preventScroll: true });
        try { f.setSelectionRange(o.at, o.at); } catch { /* not a text box */ }
      }
    });
  };
  box.addEventListener('submit', () => { submitted = true; setTimeout(() => { submitted = false; }); }, true);

  const sendbar = view.querySelector('#sendbar');
  const sig = (b) => [...b.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `${a.name}=${a.value}`).join('&');
  const paint = () => {
    const drafting = !!drafts[g.id];
    const first = !painted[g.id];
    if (!first && !drafting && g.patch?.(box, ctx, painted[g.id])) {
      painted[g.id] = ctx.get();
      return;
    }
    const typed = submitted ? [] : readFields();
    cleanup?.();
    cleanup = g.render(box, ctx) || null;
    const left = unsaved[g.id];
    if (first && left && left.ts === (store.get().games[g.id]?.ts || 0)) writeFields(left.fields);
    else writeFields(typed);
    delete unsaved[g.id];
    painted[g.id] = ctx.get() || {};
    paintedDraft[g.id] = drafting;
    sendbar.hidden = !drafting;
    box.classList.toggle('game-box--draft', drafting);
    if (drafting) {
      // Let them tap another spot to change their mind.
      box.querySelectorAll('button[disabled]').forEach((b) => { if (sig(b)) b.disabled = false; });
      const st = box.querySelector('.game-status');
      if (st) st.textContent = 'Your move is ready: tap Send ↑';
    }
    drawResult();
    drawNext();
  };
  // While a move waits, tapping the board changes it instead of playing a second move.
  box.addEventListener('click', (e) => {
    if (!drafts[g.id]) return;
    const b = e.target.closest('button');
    if (!b || !box.contains(b)) return;
    const key = sig(b);
    if (!key) return;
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
  delete painted[g.id];
  paint();
  drawChat();
  paintAway();
  const unChat = store.subscribe(onStore);
  const unStatus = link.onPresence(paintAway);

  return () => {
    const fields = readFields().filter((f) => f.value || f.checked).map((f) => ({ ...f, focused: false }));
    if (fields.length) unsaved[g.id] = { ts: store.get().games[g.id]?.ts || 0, fields };
    unStatus();
    unChat();
    clearTimeout(resultTimer);
    cleanup?.();
    delete painted[g.id];
    openId = null;
    reopen = null;
    shell?.removeAttribute('data-game');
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

// Games you've started where it's your move, newest first.
function waitingForMe() {
  const s = store.get().games;
  const me = store.me();
  return GAMES.filter((g) => s[g.id] && !points.resultAt(g.id, s[g.id].ts) && turnFor(g, s[g.id], me))
    .sort((x, y) => (s[y.id].ts || 0) - (s[x.id].ts || 0));
}

function pointsBar() {
  const t = points.totals();
  const me = store.me();
  const them = store.them();
  const owed = points.owed();
  const gap = t[me] - t[them];
  const lead = !gap ? 'Neck and neck 💞' : gap > 0 ? `You’re ahead by ${gap} 💗` : `${esc(store.nameOf(them))} is ahead by ${-gap} 💗`;
  const side = (r) => `
    <div class="board__side ${t[r] > t[r === 'a' ? 'b' : 'a'] ? 'board__side--top' : ''}">
      <span class="board__face" aria-hidden="true">${face(r)}</span>
      <span class="board__who"><small>${esc(store.nameOf(r))}</small><strong>${t[r]}</strong></span>
    </div>`;
  return `
    <section class="card points">
      <div class="board">${side('a')}<span class="board__vs" aria-hidden="true">💗</span>${side('b')}</div>
      <p class="board__lead">${lead}</p>
      ${owed.length ? `<ul class="owed">${owed.slice(0, 2).map((f) => `
        <li class="owed__item">
          <span>${f.who === me ? '😈 You owe' : `😈 ${esc(store.nameOf(f.who))} owes`}: ${esc(f.text)}</span>
          ${f.who === me ? `<button class="btn btn--small" type="button" data-done="${esc(f.id)}">Done ✓</button>` : ''}
        </li>`).join('')}${owed.length > 2 ? `<li class="board__more"><details class="more"><summary>${owed.length - 2} more</summary>${owed.slice(2).map((f) => `<p class="owed__item"><span>${f.who === me ? '😈 You owe' : `😈 ${esc(store.nameOf(f.who))} owes`}: ${esc(f.text)}</span>${f.who === me ? `<button class="btn btn--small" type="button" data-done="${esc(f.id)}">Done ✓</button>` : ''}</p>`).join('')}</details></li>` : ''}</ul>` : ''}
      <details class="more board__how">
        <summary>How points work</summary>
        <p class="card__hint">Win a round: +${points.WIN} 💗 · Tie: +${points.DRAW} 💗 · Give up: −${points.GIVE_UP} 💗. Whoever loses gets a forfeit. <a href="#/tasks">Tasks</a> earn points too: +5 to +20 💗.</p>
      </details>
    </section>`;
}

function renderList(view) {
  const html = () => {
    const games = store.get().games;
    const me = store.me();
    const them = store.nameOf(store.them());
    const mine = waitingForMe();
    const tile = (id) => {
      const g = GAMES.find((x) => x.id === id);
      const s = games[id];
      const yours = mine.includes(g);
      const theirs = s && !yours && !points.resultAt(id, s.ts) && turnFor(g, s, store.them());
      return `
        <a class="action gtile" href="#/games/${id}">
          <span class="action__icon" aria-hidden="true">${g.emoji}</span>
          <span class="action__title">${esc(g.title)}</span>
          <span class="action__sub">${esc(g.blurb)}</span>
          ${yours ? '<span class="gtile__tag gtile__tag--you">Your move</span>' : theirs ? `<span class="gtile__tag">${esc(them)}’s move</span>` : !s && g.isNew ? '<span class="gtile__tag gtile__tag--new">New</span>' : ''}
        </a>`;
    };
    return `
      ${pointsBar()}
      ${mine.length ? `<section><h2 class="group__title">Your move</h2><div class="group__box">${mine.slice(0, 3).map((g) => `
        <a class="row" href="#/games/${g.id}">
          <span class="gmove__icon" aria-hidden="true">${g.emoji}</span>
          <span class="gmove__text"><strong>${esc(g.title)}</strong><small>${esc((g.status?.(games[g.id], me, them) || `${them} played`).replace(/^your move: /i, '').replace(/ ✨$/, ''))}</small></span>
          <span class="gmove__go">Play</span>
        </a>`).join('')}</div></section>` : ''}
      ${GROUPS.map(([title, ids]) => `<section><h2 class="group__title">${title}</h2><div class="game-grid">${ids.map(tile).join('')}</div></section>`).join('')}`;
  };
  let shown = '';
  const draw = () => {
    const next = html();
    if (next === shown) return;
    const open = view.querySelector('.board__how')?.open;
    shown = next;
    view.innerHTML = next;
    if (open) view.querySelector('.board__how').open = true;
  };
  draw();
  const onClick = (e) => {
    const b = e.target.closest('.points [data-done]');
    if (!b) return;
    points.markDone(b.dataset.done);
    sfx.play('right');
  };
  view.addEventListener('click', onClick);
  const un = store.subscribe(draw); // moves that arrive while you're looking show up right away
  return () => { un(); view.removeEventListener('click', onClick); };
}
