// Little sounds for games and the chat, made on the phone (no sound files to download).
// They follow the "Sounds" switch in Settings. Phones only allow sound after a tap, so the first
// tap anywhere in the app wakes the sound up.
import * as store from './store.js';

let ac = null;
let master = null;

function ctx() {
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.55;
    master.connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return ac;
}

// Wake the sound on the first tap (iPhone needs this).
['pointerdown', 'keydown'].forEach((ev) =>
  window.addEventListener(ev, () => { try { ctx(); } catch { /* ignore */ } }, { once: true, passive: true })
);

function tone(freq, { at = 0, dur = 0.15, type = 'sine', vol = 0.3, to = null, attack = 0.005 } = {}) {
  const a = ac;
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

let noiseBuf = null;
function noise({ at = 0, dur = 0.2, from = 800, to = 3000, vol = 0.25, q = 1.2 } = {}) {
  const a = ac;
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t = a.currentTime + at;
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
  src.stop(t + dur + 0.05);
}

const SOUNDS = {
  // a heartbeat, "lub-dub": a low thump you hear (and almost feel), then a softer one
  heartbeat: () => {
    tone(90, { dur: 0.16, to: 50, vol: 0.7, attack: 0.008 });
    tone(180, { dur: 0.09, to: 100, type: 'triangle', vol: 0.3, attack: 0.004 });
    tone(80, { at: 0.2, dur: 0.15, to: 48, vol: 0.5, attack: 0.008 });
    tone(160, { at: 0.2, dur: 0.08, to: 90, type: 'triangle', vol: 0.2, attack: 0.004 });
  },
  // your hearts just met: a warm little sparkle
  hearts: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.07, dur: 0.5, vol: 0.12 }));
    noise({ at: 0.1, dur: 0.5, from: 4000, to: 8000, vol: 0.05, q: 3 });
  },
  // a soft tap, for picking something
  tap: () => tone(1500, { dur: 0.05, type: 'triangle', vol: 0.18 }),
  key: () => tone(1900, { dur: 0.035, type: 'square', vol: 0.05 }),
  select: () => tone(420, { dur: 0.12, to: 900, vol: 0.22 }),
  // a disc dropping into Connect Four: a falling "plop" and a little bump
  drop: () => { tone(900, { dur: 0.16, to: 180, vol: 0.3 }); tone(120, { at: 0.13, dur: 0.12, type: 'triangle', vol: 0.35 }); },
  // a mark on the board
  mark: () => { tone(660, { dur: 0.09, type: 'triangle', vol: 0.25 }); tone(990, { at: 0.05, dur: 0.1, type: 'triangle', vol: 0.15 }); },
  flip: () => noise({ dur: 0.09, from: 2500, to: 5000, vol: 0.18, q: 2 }),
  whoosh: () => noise({ dur: 0.25, from: 300, to: 2500, vol: 0.22 }),
  // the iMessage-style "sent" swoosh
  send: () => { noise({ dur: 0.28, from: 500, to: 4500, vol: 0.2, q: 0.9 }); tone(520, { at: 0.02, dur: 0.22, to: 1400, vol: 0.08 }); },
  // a little glass "ding" when something arrives
  receive: () => { tone(1318, { dur: 0.25, type: 'triangle', vol: 0.22 }); tone(1760, { at: 0.09, dur: 0.3, type: 'triangle', vol: 0.18 }); },
  // it's your turn: a soft marimba chord going up
  turn: () => [523, 659, 784].forEach((f, i) => tone(f, { at: i * 0.08, dur: 0.35, type: 'sine', vol: 0.2 })),
  undo: () => tone(700, { dur: 0.12, to: 350, type: 'triangle', vol: 0.18 }),
  // you won: a bright little fanfare with sparkle
  win: () => {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, { at: i * 0.11, dur: 0.3, type: 'triangle', vol: 0.25 }));
    tone(1047, { at: 0.44, dur: 0.6, type: 'triangle', vol: 0.25 });
    [2093, 2637, 3136].forEach((f, i) => tone(f, { at: 0.5 + i * 0.07, dur: 0.15, vol: 0.06 }));
  },
  // they won: a friendly "wah wah"
  lose: () => { tone(392, { dur: 0.3, type: 'triangle', vol: 0.22, to: 370 }); tone(330, { at: 0.3, dur: 0.5, type: 'triangle', vol: 0.22, to: 294 }); },
  draw: () => { tone(587, { dur: 0.2, type: 'triangle', vol: 0.2 }); tone(587, { at: 0.22, dur: 0.3, type: 'triangle', vol: 0.2 }); },
  // a correct answer / a match
  right: () => { tone(880, { dur: 0.12, type: 'triangle', vol: 0.22 }); tone(1320, { at: 0.1, dur: 0.25, type: 'triangle', vol: 0.22 }); },
  wrong: () => tone(220, { dur: 0.25, type: 'sawtooth', vol: 0.08, to: 180 }),
};

export function play(name) {
  if (!store.get().sound) return;
  try {
    if (!ctx() || !SOUNDS[name]) return;
    SOUNDS[name]();
  } catch { /* sound blocked: fine */ }
}
