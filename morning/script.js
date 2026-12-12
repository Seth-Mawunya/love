/* Good-morning surprise.
   The story: gate → news → loading → wrapped → quiz → game → titles → letter → countdown → reveal.
   All the words, photos and the song come from config.js.
   Every sound is made on the fly with Web Audio, so there are no extra files. */
(() => {
  'use strict';

  const C = window.MORNING || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const stage = $('#stage');
  const fx = $('#fx');
  const showAudio = $('#song');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (_) { /* not supported */ } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const timeNow = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const fill = (s) => String(s ?? '')
    .replaceAll('{name}', C.herName || 'my love')
    .replaceAll('{me}', C.yourName || 'me')
    .replaceAll('{time}', timeNow());
  const t = (s) => esc(fill(s));
  const center = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  /* =====================================================================
     SOUND KIT — synthesised, through one master volume with a little reverb
     ===================================================================== */
  const sfx = (() => {
    let ctx = null;
    let master = null;
    let wet = null;
    let muted = false;
    let musicBus = null;
    const on = () => ctx && !muted && C.soundEffects !== false;

    function impulse(sec = 2.2, decay = 2.6) {
      const len = Math.floor(ctx.sampleRate * sec);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
      return buf;
    }
    function init() {
      if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      // let sound play even when an iPhone's silent switch is on (Safari 16.4+)
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) { /* older Safari */ }
      ctx = new AC();
      musicBus = ctx.createGain();
      musicBus.connect(ctx.destination);
      const comp = ctx.createDynamicsCompressor();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(comp).connect(ctx.destination);
      const verb = ctx.createConvolver();
      verb.buffer = impulse();
      wet = ctx.createGain();
      wet.gain.value = 0.35;
      wet.connect(verb).connect(master);
      if (ctx.state === 'suspended') ctx.resume();
    }
    const out = (node, reverb) => { node.connect(master); if (reverb) node.connect(wet); };

    function tone(freq, dur, { type = 'sine', vol = 0.15, at = 0, slide = 0, attack = 0.01, reverb = false, vibrato = 0 } = {}) {
      if (!on()) return;
      const t0 = ctx.currentTime + at;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + dur);
      if (vibrato) {
        const l = ctx.createOscillator();
        const lg = ctx.createGain();
        l.frequency.value = 6;
        lg.gain.value = vibrato;
        l.connect(lg).connect(o.frequency);
        l.start(t0);
        l.stop(t0 + dur + 0.1);
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      out(g, reverb);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    }
    function noise(dur, { vol = 0.1, at = 0, type = 'lowpass', freq = 8000, to = 0, q = 1, attack = 0.005, reverb = false } = {}) {
      if (!on()) return;
      const t0 = ctx.currentTime + at;
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.Q.value = q;
      f.frequency.setValueAtTime(freq, t0);
      if (to) f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f).connect(g);
      out(g, reverb);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    }
    const notes = (list, step, opts) => list.forEach((f, i) => tone(f, opts.dur || 0.5, { ...opts, at: (opts.at || 0) + i * step }));

    // songs go through Web Audio so their volume can be faded on every phone (iPhones ignore audio.volume)
    function connect(el) {
      if (!ctx) return null;
      try {
        const g = ctx.createGain();
        g.gain.value = 0;
        ctx.createMediaElementSource(el).connect(g).connect(musicBus);
        return g;
      } catch (_) { return null; }
    }
    const now = () => (ctx ? ctx.currentTime : 0);
    function setMuted(m) {
      muted = m;
      if (master) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.05);
      if (musicBus) musicBus.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.05);
    }

    return {
      init, setMuted, connect, now,
      get muted() { return muted; },
      tap: () => tone(rand(720, 900), 0.07, { vol: 0.05, slide: 320 }),
      tick: () => tone(1700 + Math.random() * 500, 0.02, { type: 'square', vol: 0.018 }),
      scribble: () => noise(0.05, { vol: 0.035, type: 'bandpass', freq: rand(2500, 4500), q: 2 }),
      blip: (k = 0) => tone(560 + k * 45, 0.08, { type: 'triangle', vol: 0.06 }),
      pop: () => tone(520, 0.12, { type: 'triangle', vol: 0.12, slide: 420 }),
      boing: () => tone(240, 0.32, { type: 'triangle', vol: 0.1, slide: 720, vibrato: 30 }),
      whoosh: () => noise(0.6, { vol: 0.08, type: 'bandpass', freq: 280, to: 3600, q: 0.8, attack: 0.25 }),
      vroom: () => {
        tone(70, 1.2, { type: 'sawtooth', vol: 0.07, slide: 170, vibrato: 14, attack: 0.08 });
        noise(1.1, { vol: 0.05, type: 'lowpass', freq: 400, to: 1600, attack: 0.1 });
      },
      printer: () => { for (let i = 0; i < 16; i++) noise(0.03, { vol: 0.045, type: 'bandpass', freq: 3200, q: 3, at: i * 0.055 }); },
      sting: () => {
        tone(392, 0.16, { type: 'sawtooth', vol: 0.06, reverb: true });
        tone(392, 0.16, { type: 'sawtooth', vol: 0.06, at: 0.19, reverb: true });
        tone(523, 0.6, { type: 'sawtooth', vol: 0.07, at: 0.38, reverb: true });
        noise(0.7, { vol: 0.05, type: 'highpass', freq: 6000, at: 0.38 });
      },
      siren: () => { for (let i = 0; i < 4; i++) tone(i % 2 ? 620 : 880, 0.32, { type: 'square', vol: 0.035, at: i * 0.33 }); },
      glitch: () => {
        noise(0.4, { vol: 0.09 });
        tone(90, 0.35, { type: 'square', vol: 0.07 });
        tone(1200, 0.2, { type: 'square', vol: 0.03, slide: -900, at: 0.1 });
      },
      alarm: () => [0, 0.22, 0.44].forEach((at) => tone(980, 0.14, { type: 'square', vol: 0.05, at })),
      beep: () => tone(880, 0.2, { vol: 0.18 }),
      go: () => notes([784, 1568], 0.1, { type: 'square', vol: 0.05, dur: 0.35 }),
      heartbeat: () => { tone(62, 0.2, { vol: 0.45, slide: -20 }); tone(56, 0.22, { vol: 0.32, slide: -20, at: 0.22 }); },
      riser: (sec = 1.4) => {
        noise(sec, { vol: 0.12, type: 'bandpass', freq: 200, to: 6000, q: 1, attack: sec * 0.9 });
        tone(200, sec, { type: 'sawtooth', vol: 0.04, slide: 1000, attack: sec * 0.9 });
      },
      boom: () => {
        tone(120, 1.7, { vol: 0.4, slide: -85, reverb: true });
        noise(1, { vol: 0.1, type: 'lowpass', freq: 1200, to: 100, reverb: true });
      },
      chime: () => notes([523, 659, 784, 1047], 0.09, { type: 'triangle', vol: 0.07, dur: 0.7, reverb: true }),
      sparkle: () => { for (let i = 0; i < 6; i++) tone(rand(1800, 3200), 0.25, { vol: 0.03, at: i * 0.06, reverb: true }); },
      correct: () => notes([659, 784, 1047, 1319], 0.08, { type: 'triangle', vol: 0.09, dur: 0.5, reverb: true }),
      wrong: () => [392, 370, 349, 330].forEach((f, i) => tone(f, i === 3 ? 0.75 : 0.28, { type: 'sawtooth', vol: 0.05, at: i * 0.3, vibrato: i === 3 ? 8 : 0 })),
      fanfare: () => {
        [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.4]].forEach(([f, at]) => {
          const dur = at === 0.4 ? 1.1 : 0.2;
          tone(f, dur, { type: 'sawtooth', vol: 0.05, at, reverb: true });
          tone(f * 1.005, dur, { type: 'square', vol: 0.02, at, reverb: true });
        });
      },
      ding: (k = 0) => {
        const f = 880 * Math.pow(2, k / 12);
        tone(f, 0.9, { vol: 0.08, reverb: true });
        tone(f * 2, 0.4, { vol: 0.02 });
      },
      stamp: () => { tone(90, 0.28, { vol: 0.45, slide: -40 }); noise(0.2, { vol: 0.15, type: 'lowpass', freq: 900 }); },
      shutter: () => {
        noise(0.04, { vol: 0.12, type: 'highpass', freq: 2500 });
        noise(0.05, { vol: 0.1, type: 'highpass', freq: 1800, at: 0.07 });
      },
      coin: () => { tone(988, 0.07, { type: 'square', vol: 0.04 }); tone(1319, 0.18, { type: 'square', vol: 0.04, at: 0.07 }); },
      sizzle: () => noise(0.45, { vol: 0.08, type: 'highpass', freq: 4000, attack: 0.02 }),
      drumroll: (sec = 1.2) => {
        const n = Math.floor(sec / 0.045);
        for (let i = 0; i < n; i++) noise(0.04, { vol: 0.03 + 0.06 * (i / n), type: 'bandpass', freq: 180, q: 1.5, at: i * 0.045 });
      },
      paper: () => {
        noise(0.25, { vol: 0.05, type: 'bandpass', freq: 1800, q: 0.7 });
        noise(0.2, { vol: 0.04, type: 'bandpass', freq: 2600, q: 0.7, at: 0.18 });
      },
    };
  })();

  /* =====================================================================
     MOTION HELPERS
     ===================================================================== */
  function wipe() {
    if (reduce) return;
    const w = document.createElement('div');
    w.className = 'wipe';
    w.setAttribute('aria-hidden', 'true');
    w.addEventListener('animationend', () => w.remove());
    document.body.append(w);
  }

  function splitWords(el) {
    if (reduce) return;
    const words = el.textContent.split(/\s+/).filter(Boolean);
    el.setAttribute('aria-label', el.textContent);
    el.innerHTML = words.map((w, i) => `<span class="w" aria-hidden="true" style="--i:${i}">${esc(w)}</span>`).join(' ');
  }

  function screenFlash(color = '#fff', strength = 1) {
    if (reduce) return;
    const f = document.createElement('div');
    f.className = 'screenflash';
    f.style.setProperty('--col', color);
    f.style.setProperty('--max', strength);
    f.addEventListener('animationend', () => f.remove());
    document.body.append(f);
  }

  function shake(el = stage) {
    if (reduce) return;
    el.classList.remove('shaking');
    void el.offsetWidth;
    el.classList.add('shaking');
  }

  function floatText(x, y, text, cls = '') {
    const f = document.createElement('span');
    f.className = `floattext ${cls}`;
    f.textContent = text;
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    f.addEventListener('animationend', () => f.remove());
    fx.append(f);
  }

  function burst(x, y, glyphs, count = 18) {
    if (reduce) return;
    for (let i = 0; i < count; i++) {
      const b = document.createElement('span');
      const ang = rand(0, Math.PI * 2);
      const dist = rand(70, 180);
      b.className = 'burst';
      b.textContent = pick(glyphs);
      b.style.cssText = `left:${x}px;top:${y}px;--tx:${Math.cos(ang) * dist}px;--ty:${Math.sin(ang) * dist - 50}px;--rot:${rand(-90, 90)}deg;--s:${rand(16, 32)}px`;
      b.addEventListener('animationend', () => b.remove());
      fx.append(b);
    }
  }

  function confetti(n = 150) {
    if (reduce) return;
    const cols = ['#ff6f9f', '#ffb54d', '#b68cff', '#ffffff', '#ffd9e6'];
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.className = 'confetti';
      c.style.cssText = `left:${rand(0, 100)}vw;--col:${pick(cols)};--d:${rand(2.8, 5.5)}s;--delay:${rand(0, 0.9)}s;--dx:${rand(-140, 140)}px;--w:${rand(6, 10)}px`;
      c.addEventListener('animationend', () => c.remove());
      fx.append(c);
    }
  }

  function hearts() {
    if (reduce) return;
    const glyphs = ['💖', '💕', '💗', '❤️', '🌸', '✨', '☀️'];
    setInterval(() => {
      if (document.hidden || fx.querySelectorAll('.float').length > 28) return;
      const h = document.createElement('span');
      h.className = 'float';
      h.textContent = pick(glyphs);
      h.style.cssText = `left:${rand(0, 96)}vw;--s:${rand(16, 38)}px;--d:${rand(7, 12)}s;--dx:${rand(-70, 70)}px;--rot:${rand(-40, 40)}deg`;
      h.addEventListener('animationend', () => h.remove());
      fx.append(h);
    }, 450);
  }

  // every tap anywhere: a ripple, plus a soft click when it isn't a button (buttons have their own sounds)
  document.addEventListener('pointerdown', (e) => {
    const onControl = e.target.closest('button, .food');
    if (!onControl) sfx.tap();
    if (reduce) return;
    const r = document.createElement('span');
    r.className = 'ripple';
    r.style.left = `${e.clientX}px`;
    r.style.top = `${e.clientY}px`;
    r.addEventListener('animationend', () => r.remove());
    fx.append(r);
  }, { capture: true, passive: true });

  /* ---------- helpers ---------- */
  async function type(el, text, speed = 34, sound = 'tick') {
    const tok = {};
    el._typing = tok; // a newer type() on the same element stops this one
    el.classList.add('typing');
    if (reduce) {
      el.textContent = text;
    } else {
      el.textContent = '';
      const chars = Array.from(text);
      for (let i = 0; i < chars.length; i++) {
        if (el._typing !== tok) return;
        el.textContent += chars[i];
        if (i % 2 === 0 && chars[i] !== ' ') sfx[sound]();
        await sleep(/[.,!?…:]/.test(chars[i]) ? speed * 6 : speed);
      }
    }
    el.classList.remove('typing');
  }

  const tap = (btn) => new Promise((resolve) => {
    btn.addEventListener('click', () => {
      sfx.pop();
      buzz(20);
      const [x, y] = center(btn);
      burst(x, y, ['✨', '💖'], 8);
      resolve();
    }, { once: true });
  });

  async function show(html, cls) {
    const old = stage.firstElementChild;
    if (old) {
      sfx.whoosh();
      wipe();
      old.classList.add('is-leaving');
      await sleep(reduce ? 50 : 420);
    }
    stage.innerHTML = `<section class="scene ${cls}">${html}</section>`;
    stage.scrollTop = 0;
    const s = stage.firstElementChild;
    s.querySelectorAll('.title').forEach(splitWords);
    return s;
  }

  /* ---------- sky: drifting glow orbs ---------- */
  const orbs = $('.orbs');
  if (orbs && !reduce) {
    for (let i = 0; i < 9; i++) {
      const o = document.createElement('i');
      o.style.cssText = `left:${rand(-10, 90)}%;top:${rand(0, 90)}%;--sz:${rand(60, 180)}px;--d:${rand(14, 26)}s;--dx:${rand(-60, 60)}px;--dy:${rand(-80, 40)}px;--c:${pick(['#ff6f9f', '#b68cff', '#ffb54d'])}`;
      orbs.append(o);
    }
  }

  /* ---------- mute button (appears after her first tap) ---------- */
  function addMute() {
    if ($('.mute')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mute';
    const sync = () => {
      b.textContent = sfx.muted ? '🔇' : '🔊';
      b.setAttribute('aria-label', sfx.muted ? 'Turn sound on' : 'Turn sound off');
    };
    b.addEventListener('click', () => {
      sfx.setMuted(!sfx.muted);
      music.setMuted(sfx.muted);
      sync();
    });
    sync();
    document.body.append(b);
  }

  /* ---------- photos ---------- */
  const loadImg = (src) => new Promise((r) => {
    const img = new Image();
    img.onload = () => r(true);
    img.onerror = () => r(false);
    img.src = src;
  });
  const loadPhotos = async (list) => {
    const ok = await Promise.all(list.map((p) => loadImg(p.src)));
    return list.filter((_, i) => ok[i]);
  };

  function openPhoto(p) {
    sfx.shutter();
    sfx.whoosh();
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', fill(p.caption || 'Photo'));
    box.innerHTML = `
      <img src="${esc(p.src)}" alt="${t(p.caption || '')}">
      ${p.caption ? `<p>${t(p.caption)}</p>` : ''}
      <button class="btn btn--ghost" type="button" aria-label="Close">✕</button>`;
    const close = () => { sfx.pop(); box.remove(); removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    box.addEventListener('click', close);
    addEventListener('keydown', onKey);
    document.body.append(box);
    $('button', box).focus();
  }

  /* ---------- music: his song through the show, a YouTube love song at the reveal ---------- */
  const music = (() => {
    const show = { el: showAudio, cfg: C.song || {}, ok: Boolean(C.song?.src), gain: null };
    const fin = C.finalSong || {};
    const SHOW_LEVEL = C.songVolume ?? 0.4;
    let ids = [].concat(fin.youtube || []).filter(Boolean);
    let yt = null; // the YouTube player
    let ytReady = false;
    let ytFailed = ids.length === 0;
    let onFinal = false;

    show.el.loop = true;
    show.el.addEventListener('error', () => { if (show.el.getAttribute('src')) show.ok = false; });

    // fade his song to a volume over `sec` seconds
    function level(v, sec = 1) {
      if (show.gain) {
        const g = show.gain.gain;
        const t0 = sfx.now();
        g.cancelScheduledValues(t0);
        g.setValueAtTime(g.value, t0);
        g.linearRampToValueAtTime(v, t0 + Math.max(0.02, sec));
        return;
      }
      const from = show.el.volume;
      const t0 = performance.now();
      const step = (n) => {
        const k = Math.max(0, Math.min(1, (n - t0) / (sec * 1000)));
        try { show.el.volume = Math.max(0, Math.min(1, from + (v - from) * k)); } catch (_) { /* volume locked */ }
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }

    function wire() {
      if (!show.el.getAttribute('src')) {
        show.el.src = show.cfg.src;
        try { show.el.currentTime = show.cfg.start || 0; } catch (_) { /* set once loaded */ }
      }
      if (!show.gain) show.gain = sfx.connect(show.el);
      if (!show.gain) show.el.volume = 0;
    }
    const playShow = async () => { try { await show.el.play(); return true; } catch (_) { return false; } };

    /* --- YouTube: loaded quietly at the start, shown and played at the reveal --- */
    function loadYouTube() {
      if (ytFailed || $('.yt')) return;
      const box = document.createElement('div');
      box.className = 'yt';
      box.innerHTML = `
        <div class="yt__frame"><div id="yt-player"></div></div>
        <p class="yt__cap"><span class="eq" aria-hidden="true"><i></i><i></i><i></i></span><span><strong>${t(fin.title || 'Our song')}</strong>${fin.artist ? ` · ${t(fin.artist)}` : ''}</span></p>
        <p class="yt__hint">Tap ▶ to play our song 🎶</p>`;
      document.body.append(box);
      const make = () => {
        yt = new YT.Player('yt-player', {
          videoId: ids[0],
          playerVars: { playsinline: 1, rel: 0, modestbranding: 1, start: fin.start || 0 },
          events: {
            onReady: () => { ytReady = true; },
            onStateChange: (e) => {
              const playing = e.data === YT.PlayerState.PLAYING;
              box.classList.toggle('is-playing', playing);
              if (playing) box.classList.remove('needs-tap');
              if (playing && onFinal && show.el.getAttribute('src') && !show.el.paused) { level(0, 1.2); setTimeout(() => show.el.pause(), 1400); }
            },
            onError: () => {
              ids = ids.slice(1); // this video can't play on other websites: try the next one
              if (ids.length) { yt.loadVideoById({ videoId: ids[0], startSeconds: fin.start || 0 }); if (!onFinal) setTimeout(() => yt.pauseVideo(), 50); }
              else { ytFailed = true; box.remove(); if (onFinal) fallBack(); }
            },
          },
        });
      };
      if (window.YT && window.YT.Player) make();
      else {
        const prev = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => { if (prev) prev(); make(); };
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.onerror = () => { ytFailed = true; box.remove(); if (onFinal) fallBack(); };
        document.head.append(tag);
      }
    }

    // On her first tap: his song starts softly, and the YouTube player gets ready.
    async function start() {
      loadYouTube();
      if (!show.ok) return;
      wire();
      if (await playShow()) {
        if (onFinal) { show.el.pause(); return; } // the reveal already started while it loaded
        level(SHOW_LEVEL, 2.5);
        nowPlaying();
      }
    }

    const cut = () => !onFinal && level(0, 0.08);
    const resume = () => !onFinal && level(SHOW_LEVEL, 0.6);
    const duck = (v = 0.12, sec = 1) => !onFinal && level(v, sec);

    async function toFinal() {
      onFinal = true;
      const chip = $('.nowplaying');
      if (chip) { chip.classList.add('is-leaving'); setTimeout(() => chip.remove(), 500); }
      if (!ytFailed && !$('.yt')) loadYouTube();
      if (ytFailed) return fallBack();
      const box = $('.yt');
      // wait up to 8s for YouTube to be ready
      for (let i = 0; i < 80 && !ytReady && !ytFailed; i++) await sleep(100);
      if (ytFailed) return; // onError already fell back
      if (!ytReady) return fallBack();
      level(0, 1.2);
      box.classList.add('is-shown');
      try {
        if (sfx.muted) yt.mute(); else { yt.unMute(); yt.setVolume(100); }
        yt.seekTo(fin.start || 0, true);
        yt.playVideo();
      } catch (_) { /* player not ready */ }
      // phones that block it: his song keeps going softly, and YouTube's own ▶ button glows
      await sleep(2500);
      if (yt.getPlayerState?.() !== YT.PlayerState.PLAYING) {
        box.classList.add('needs-tap');
        level(SHOW_LEVEL, 1);
      }
    }

    // no YouTube (offline, blocked, or the video won't embed): his song carries the reveal
    async function fallBack() {
      if (!show.ok) return;
      wire();
      showPlayer();
      if (show.el.paused && !(await playShow())) { level(1, 0); $('.player')?.classList.add('needs-tap'); return; }
      level(1, 2.5);
    }

    function setMuted(m) {
      if (!show.gain) show.el.muted = m;
      try { if (yt && ytReady) { if (m) yt.mute(); else yt.unMute(); } } catch (_) { /* not ready */ }
    }

    function nowPlaying() {
      if ($('.nowplaying')) return;
      const el = document.createElement('div');
      el.className = 'nowplaying';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `<span class="eq"><i></i><i></i><i></i></span><span>${t(show.cfg.title || 'Our song')}</span>`;
      document.body.append(el);
    }

    function showPlayer() {
      $('.player')?.remove();
      const el = document.createElement('div');
      el.className = 'player';
      el.innerHTML = `
        <span class="eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
        <span class="player__text"><strong>${t(show.cfg.title || 'Our song')}</strong>${show.cfg.artist ? `<small>${t(show.cfg.artist)}</small>` : ''}</span>
        <button class="player__btn" type="button"></button>`;
      const btn = $('button', el);
      const sync = () => {
        const playing = !show.el.paused;
        el.classList.toggle('is-playing', playing);
        if (playing) el.classList.remove('needs-tap');
        btn.textContent = playing ? '❚❚' : '▶';
        btn.setAttribute('aria-label', playing ? 'Pause the song' : 'Play the song');
      };
      btn.addEventListener('click', () => {
        sfx.pop();
        if (show.el.paused) { level(1, 0.3); playShow(); } else show.el.pause();
      });
      show.el.addEventListener('play', sync);
      show.el.addEventListener('pause', sync);
      sync();
      document.body.append(el);
    }

    return { start, cut, resume, duck, toFinal, setMuted };
  })();

  /* =====================================================================
     SCENES
     ===================================================================== */

  /* ---------- 1. gate ---------- */
  async function gate() {
    const order = (C.order || []).map((line, i) => `<li style="--i:${i}">${t(line)}</li>`).join('');
    const s = await show(`
      <div class="seal" aria-hidden="true"><span class="seal__bike">🛵</span><span class="seal__lines"></span></div>
      <p class="eyebrow">${t(C.gateEyebrow || 'Top secret')} · for ${t('{name}')} only</p>
      <h1 class="title">${t(C.gateTitle || 'Someone left you something.')}</h1>
      ${order ? `<div class="receipt"><p class="receipt__head">Order #001 · ${t('{time}')}</p><ul>${order}</ul><p class="receipt__total">Total: paid with love ❤️</p></div>` : ''}
      <p class="hint">🔊 Sound on, please</p>
      <button class="btn btn--big" type="button">${t(C.gateButton || 'Open it 💌')}</button>`, 'gate');
    await new Promise((r) => $('.btn', s).addEventListener('click', r, { once: true }));
    sfx.init();
    music.start();
    addMute();
    buzz(30);
    sfx.printer();
    sfx.vroom();
    $('.seal', s).classList.add('is-off');
    const [x, y] = center($('.btn', s));
    burst(x, y, ['💨', '✨', '💖'], 14);
    await sleep(reduce ? 100 : 900);
  }

  /* ---------- 2. breaking news ---------- */
  function sirenLights(ms = 2200) {
    if (reduce) return;
    const l = document.createElement('div');
    l.className = 'siren';
    l.setAttribute('aria-hidden', 'true');
    document.body.append(l);
    setTimeout(() => l.remove(), ms);
  }

  async function news() {
    const s = await show(`
      <div class="news__bar"><span class="news__live">● Live</span><span>Breaking news</span></div>
      <div class="news__lines" aria-live="polite"></div>
      <button class="btn" type="button" hidden>${t(C.newsButton || 'Wait… what? 😳')}</button>`, 'news');

    const ticker = document.createElement('div');
    ticker.className = 'ticker';
    ticker.setAttribute('aria-hidden', 'true');
    const text = (C.ticker || []).map(fill).join('  ★  ');
    ticker.innerHTML = `<span>${esc(`${text}  ★  ${text}  ★  `.repeat(2))}</span>`;
    document.body.append(ticker);

    sfx.sting();
    sirenLights(1600);
    screenFlash('#c62828', 0.35);
    buzz([40, 60, 40]);
    await sleep(900);

    const lines = [...(C.news || [])];
    const h = new Date().getHours();
    if ((h >= 12 || h < 4) && C.lateLine) lines.splice(2, 0, C.lateLine);
    const box = $('.news__lines', s);
    for (let i = 0; i < lines.length; i++) {
      const p = document.createElement('p');
      p.className = 'news__line';
      box.append(p);
      sfx.blip(i);
      const line = fill(lines[i]);
      if (/🚔|arrest/i.test(line)) { sfx.siren(); sirenLights(); }
      if (/😂|🤣/.test(line)) setTimeout(() => { const [x, y] = center(p); burst(x, y, ['😂', '🤣'], 6); }, line.length * 30);
      await type(p, line);
      await sleep(550);
    }
    const btn = $('.btn', s);
    btn.hidden = false;
    btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await tap(btn);
    ticker.classList.add('is-leaving');
    setTimeout(() => ticker.remove(), 500);
  }

  /* ---------- 3. loading (breaks on purpose) ---------- */
  async function loading() {
    const s = await show(`
      <p class="eyebrow">Preparing your morning</p>
      <div class="loading__pct" aria-hidden="true">0%</div>
      <div class="bar" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="bar__fill"></div></div>
      <p class="loading__status" aria-live="polite"></p>`, 'loading');
    const pct = $('.loading__pct', s);
    const bar = $('.bar', s);
    const barFill = $('.bar__fill', s);
    const status = $('.loading__status', s);
    let n = 0;
    const set = (v) => {
      pct.textContent = `${v}%`;
      barFill.style.width = `${v}%`;
      bar.setAttribute('aria-valuenow', v);
      if (v % 4 === 0) sfx.blip(v / 4);
    };

    const steps = C.loading || [];
    for (let i = 0; i < steps.length; i++) {
      status.textContent = fill(steps[i]);
      status.classList.remove('pop');
      void status.offsetWidth;
      status.classList.add('pop');
      const target = Math.round(((i + 1) / steps.length) * 73);
      while (n < target) { set(++n); await sleep(30); }
      await sleep(650);
    }

    bar.classList.add('is-error');
    stage.classList.add('glitch');
    s.classList.add('is-broken');
    music.cut();
    sfx.glitch();
    sfx.alarm();
    screenFlash('#c62828', 0.5);
    buzz([80, 40, 80, 40, 140]);
    status.innerHTML = `<strong>⚠️ ${t(C.errorLine || 'ERROR: too much beauty detected')}</strong>`;
    await sleep(2200);
    stage.classList.remove('glitch');
    s.classList.remove('is-broken');
    bar.classList.remove('is-error');

    status.textContent = fill(C.retryLine || 'Retrying with extra love… 💗');
    music.resume();
    sfx.riser(1.6);
    while (n < 100) { set(++n); await sleep(16); }
    sfx.chime();
    pct.classList.add('is-done');
    const [x, y] = center(pct);
    burst(x, y, ['✨', '🍛', '💖'], 14);
    status.textContent = fill(C.doneLine || 'Ready. ✨');
    await sleep(1300);
  }

  /* ---------- 4. "our chat, wrapped" ---------- */
  async function wrapped() {
    const cards = C.wrapped || [];
    if (!cards.length) return;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const target = c.since
        ? Math.max(0, Math.floor((Date.now() - new Date(c.since).getTime()) / 86400000))
        : c.n;
      const s = await show(`
        <p class="eyebrow">${t(C.wrappedTitle || 'Our chat, wrapped')} · ${i + 1}/${cards.length}</p>
        <div class="stat">
          <div class="stat__num" aria-hidden="true">0</div>
          <p class="stat__label">${t(c.label)}</p>
        </div>
        <p class="stat__joke" aria-live="polite"></p>
        <span class="visually-hidden">${esc(target.toLocaleString())} ${t(c.label)}</span>`, `wrapped wrapped--${i % 3}`);
      const num = $('.stat__num', s);
      await sleep(500);
      sfx.drumroll(1.3);
      const steps = 40;
      for (let k = 1; k <= steps; k++) {
        num.textContent = Math.round((target * k) / steps).toLocaleString();
        await sleep(32);
      }
      num.classList.add('land');
      sfx.ding(i * 2);
      sfx.sparkle();
      buzz(30);
      const [x, y] = center(num);
      burst(x, y, ['✨', '💖', '🎉'], 12);
      await sleep(500);
      await type($('.stat__joke', s), fill(c.joke || ''), 30);
      await sleep(1800);
    }
    const s = await show(`
      <p class="eyebrow">${t(C.wrappedTitle || 'Our chat, wrapped')}</p>
      <h2 class="title">That's us. 😂❤️</h2>
      <button class="btn btn--big" type="button">${t(C.wrappedButton || 'Next')}</button>`, 'wrapped');
    sfx.chime();
    await tap($('.btn', s));
  }

  /* ---------- 5. quiz ---------- */
  function makeRunaway(btn, choices, answer) {
    const dodges = (answer.dodges || [
      'Are you sure? 🤨', 'Think again', 'Wrong button', 'Nope 🙅‍♀️',
      'Try the other one', 'Not allowed', "Can't catch me 😜", 'Just press YES',
    ]).map(fill);
    const pleads = (answer.pleads || ['Ehn?? 🤨', 'Chef is crying 😭', 'Try the big button 👉🏾']).map(fill);
    const giveUpAt = answer.giveUpAfter || 8;
    const reaction = choices.parentElement.querySelector('.reaction');
    const yes = choices.querySelector('.choice');
    let k = 0;
    let last = 0;
    let surrendered = false;

    const say = (text) => {
      if (!reaction) return;
      reaction.textContent = text;
      reaction.classList.remove('pop');
      void reaction.offsetWidth;
      reaction.classList.add('pop');
    };
    const pressure = () => {
      if (!yes) return;
      yes.style.setProperty('--grow', Math.min(1 + k * 0.08, 1.55));
      yes.classList.remove('wiggle');
      void yes.offsetWidth;
      yes.classList.add('wiggle');
    };

    const run = (e) => {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      if (surrendered) {
        // the No button is a YES now; ignore the rest of the tap that made it give up
        if (performance.now() - last > 600 && e && e.type === 'click') yes?.click();
        return;
      }
      if (performance.now() - last < 350) return; // one tap = one jump
      last = performance.now();
      if (btn.parentElement !== document.body) {
        const r = btn.getBoundingClientRect();
        btn.style.left = `${r.left}px`;
        btn.style.top = `${r.top}px`;
        btn.classList.add('runaway');
        document.body.append(btn);
        void btn.offsetWidth; // so the first jump slides
      }
      k++;
      const [ox, oy] = center(btn);
      buzz(15);

      if (k >= giveUpAt) {
        // No gives up and becomes another YES
        surrendered = true;
        btn.textContent = fill(answer.surrender || 'Okay fine… YES ❤️');
        btn.classList.add('is-surrender');
        btn.style.removeProperty('--shrink');
        const rb = btn.getBoundingClientRect();
        btn.style.left = `${Math.max(12, (innerWidth - rb.width) / 2)}px`;
        btn.style.top = `${Math.min(innerHeight - rb.height - 90, oy + 40)}px`;
        say(fill(answer.surrenderLine || 'See? Even the No button loves me 😌'));
        sfx.chime();
        sfx.sparkle();
        burst(ox, oy, ['❤️', '💖', '😌', '✨']);
        pressure();
        return;
      }

      floatText(ox, oy, pick(['💨', '😜', '🏃🏾‍♀️', 'nope!', '😭', '🙅🏾‍♀️']));
      btn.textContent = dodges[(k - 1) % dodges.length];
      btn.style.setProperty('--shrink', Math.max(0.6, 1 - k * 0.05).toFixed(2));
      // jump somewhere new, never on top of the YES button
      const pad = 12;
      const yr = yes ? yes.getBoundingClientRect() : null;
      let x = 0;
      let y = 0;
      for (let tries = 0; tries < 12; tries++) {
        x = rand(pad, Math.max(pad, innerWidth - btn.offsetWidth - pad));
        y = rand(80, Math.max(80, innerHeight - btn.offsetHeight - 90));
        const clear = !yr || x + btn.offsetWidth < yr.left - 8 || x > yr.right + 8 || y + btn.offsetHeight < yr.top - 8 || y > yr.bottom + 8;
        if (clear && Math.hypot(x - ox, y - oy) > 90) break;
      }
      btn.style.left = `${x}px`;
      btn.style.top = `${y}px`;
      say(pleads[(k - 1) % pleads.length]);
      pressure();
      sfx.boing();
      if (k % 3 === 0) sfx.wrong(); // sad trombone
    };
    btn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') run(e); });
    btn.addEventListener('pointerdown', run);
    btn.addEventListener('click', run);
  }

  async function quiz() {
    const qs = C.quiz || [];
    const scored = qs.filter((q) => (q.answers || []).some((a) => a.correct)).length;
    let score = 0;
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i];
      const graded = (q.answers || []).some((a) => a.correct);
      const s = await show(`
        <p class="eyebrow">${t(C.quizTitle || 'Quiz')} · ${i + 1} of ${qs.length}</p>
        <h2 class="title">${t(q.q)}</h2>
        <div class="choices ${graded ? 'choices--grid' : ''}"></div>
        <p class="reaction" aria-live="polite"></p>
        ${scored ? `<p class="scoreline" aria-hidden="true">Score: ${score}/${scored}</p>` : ''}`, 'quiz');
      const choices = $('.choices', s);
      const buttons = [];
      const picked = await new Promise((resolve) => {
        (q.answers || []).forEach((a, k) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn choice';
          b.style.setProperty('--i', k);
          b.textContent = fill(a.label);
          choices.append(b);
          buttons.push({ a, b });
          setTimeout(() => sfx.blip(k * 2), 450 + k * 110);
          if (a.runaway) makeRunaway(b, choices, a);
          else b.addEventListener('click', () => resolve({ a, b }), { once: true });
        });
      });
      buttons.forEach(({ b }) => { b.disabled = true; });
      document.querySelectorAll('.runaway').forEach((b) => b.remove());
      buzz(25);
      const [x, y] = center(picked.b);
      const reaction = $('.reaction', s);
      reaction.classList.add('pop');
      if (!graded) {
        sfx.pop();
        sfx.chime();
        reaction.textContent = fill(picked.a.reply || '');
        burst(x, y, picked.a.burst || ['💖']);
        screenFlash('#ff6f9f', 0.35);
      } else if (picked.a.correct) {
        score++;
        sfx.correct();
        picked.b.classList.add('is-right');
        reaction.textContent = fill(q.right || 'Correct! 🎉');
        burst(x, y, ['✅', '🎉', '💖', '🍛']);
        floatText(x, y - 30, '+1 ✅', 'is-good');
        screenFlash('#4fd18f', 0.25);
      } else {
        sfx.wrong();
        picked.b.classList.add('is-wrong');
        buttons.find((b) => b.a.correct)?.b.classList.add('is-right');
        reaction.textContent = fill(q.wrong || 'Eeeiii 😂 wrong!');
        floatText(x, y - 30, 'Eeeiii 😂', 'is-bad');
        screenFlash('#ff4d4d', 0.3);
        shake();
      }
      const line = $('.scoreline', s);
      if (line) {
        line.textContent = `Score: ${score}/${scored}`;
        line.classList.add('pop');
      }
      await sleep(graded ? 3200 : 2300);
    }
    if (scored) {
      const msg = (score === scored ? C.scorePerfect : C.scoreOkay) || '{score}/{total}';
      const s = await show(`
        <div class="trophy" aria-hidden="true">${score === scored ? '🏆' : '🥈'}</div>
        <h2 class="title">${t(msg.replaceAll('{score}', score).replaceAll('{total}', scored))}</h2>`, 'quiz');
      sfx.fanfare();
      buzz([40, 40, 40]);
      const [x, y] = center($('.trophy', s));
      burst(x, y, ['🏆', '✨', '🎉', '💖']);
      confetti(60);
      await sleep(3000);
    }
  }

  /* ---------- 6. mini game: tap the jollof ---------- */
  async function game() {
    const s = await show(`
      <div class="game__icon" aria-hidden="true">👨🏾‍🍳</div>
      <p class="eyebrow">Mini game</p>
      <h2 class="title">${t(C.gameTitle || "Chef's Kitchen Rush")}</h2>
      <p class="game__intro">${t(C.gameIntro || '')}</p>
      <button class="btn btn--big" type="button">${t(C.gameButton || 'Start')}</button>`, 'game');
    await tap($('.btn', s));
    s.style.visibility = 'hidden'; // only the falling food while playing

    const seconds = C.gameSeconds || 15;
    const board = document.createElement('div');
    board.className = 'board';
    board.innerHTML = `
      <div class="board__hud"><span>🍛 <b class="board__score">0</b></span><span>⏱️ <b class="board__time">${seconds}</b>s</span></div>
      <p class="board__shout" aria-live="polite"></p>`;
    document.body.append(board);
    const scoreEl = $('.board__score', board);
    const timeEl = $('.board__time', board);
    const shout = $('.board__shout', board);
    let score = 0;
    let running = false;

    const say = (txt) => {
      shout.textContent = txt;
      shout.classList.remove('pop');
      void shout.offsetWidth;
      shout.classList.add('pop');
    };
    // ready… set… go!
    for (const w of ['Ready…', 'Set…']) { say(w); sfx.beep(); await sleep(700); }
    say('GO! 🔥');
    sfx.go();
    buzz(40);
    running = true;

    const spawn = () => {
      if (!running) return;
      const r = Math.random();
      const kind = r < 0.22 ? 'pepper' : r < 0.62 ? 'jollof' : 'heart';
      const glyph = { pepper: '🌶️', jollof: pick(['🍛', '🍛', '🍗']), heart: pick(['❤️', '💖', '💕']) }[kind];
      const it = document.createElement('button');
      it.type = 'button';
      it.className = `food food--${kind}`;
      it.textContent = glyph;
      it.setAttribute('aria-label', kind === 'pepper' ? 'pepper, avoid it' : 'tap me');
      it.style.left = `${rand(4, 84)}vw`;
      it.style.setProperty('--d', `${rand(2.4, 3.8)}s`);
      it.style.setProperty('--spin', `${rand(-260, 260)}deg`);
      it.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!running || it.classList.contains('is-hit')) return;
        it.classList.add('is-hit');
        const [x, y] = center(it);
        if (kind === 'pepper') {
          score = Math.max(0, score - 2);
          sfx.sizzle();
          sfx.glitch();
          buzz([60, 30, 60]);
          shake(board);
          screenFlash('#ff4d4d', 0.35);
          floatText(x, y, '-2 🥵', 'is-bad');
          say(pick(['TOO HOT 🥵', 'Eeeiii the pepper! 🌶️', 'Chef lost his steeze again 😂']));
        } else {
          score++;
          sfx.coin();
          buzz(12);
          floatText(x, y, '+1', 'is-good');
          burst(x, y, [glyph, '✨'], 6);
          if (score % 5 === 0) { sfx.sparkle(); say(pick(['Kor 🤣🔥', 'Chef is proud 👨🏾‍🍳', 'Customer of the year!', 'Eeeiii you be pro 😂'])); }
        }
        scoreEl.textContent = score;
        scoreEl.classList.remove('pop');
        void scoreEl.offsetWidth;
        scoreEl.classList.add('pop');
        setTimeout(() => it.remove(), 250);
      });
      it.addEventListener('animationend', () => it.remove());
      board.append(it);
    };
    const spawner = setInterval(spawn, 420);
    for (let left = seconds; left > 0; left--) {
      timeEl.textContent = left;
      if (left <= 3) { sfx.beep(); timeEl.parentElement.classList.add('is-hurry'); }
      await sleep(1000);
    }
    running = false;
    clearInterval(spawner);
    say("Time's up! ⏰");
    sfx.alarm();
    await sleep(900);
    board.remove();

    const end = await show(`
      <div class="trophy" aria-hidden="true">👨🏾‍🍳</div>
      <h2 class="title">${t(((score ? C.gameEnd : C.gameZero) || C.gameEnd || '{score}').replaceAll('{score}', score))}</h2>
      <button class="btn" type="button">${t(C.gameNext || 'Next')}</button>`, 'game');
    sfx.fanfare();
    const [x, y] = center($('.trophy', end));
    burst(x, y, ['🍛', '❤️', '✨']);
    await tap($('.btn', end));
  }

  /* ---------- 7. royal decree of titles ---------- */
  async function titles() {
    const list = C.titles || [];
    if (!list.length) return;
    const s = await show(`
      <div class="decree">
        <div class="decree__seal" aria-hidden="true">👑</div>
        <p class="eyebrow decree__by">${t(C.titlesEyebrow || '')}</p>
        <h2 class="decree__head">${t(C.titlesHeading || '')}</h2>
        <ol class="decree__list"></ol>
        <div class="decree__stamp" hidden>${t(C.titlesStamp || 'APPROVED')}</div>
      </div>
      <button class="btn" type="button" hidden>${t(C.titlesButton || 'Next')}</button>`, 'titles');
    sfx.paper();
    sfx.fanfare();
    await sleep(1300);
    const ol = $('.decree__list', s);
    for (let i = 0; i < list.length; i++) {
      const li = document.createElement('li');
      li.textContent = fill(list[i]);
      ol.append(li);
      li.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      sfx.ding(i);
      buzz(15);
      const [x, y] = center(li);
      burst(x + 60, y, ['✨', '⭐'], 4);
      await sleep(700);
    }
    await sleep(400);
    const stamp = $('.decree__stamp', s);
    stamp.hidden = false;
    stamp.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await sleep(380); // the stamp lands
    sfx.stamp();
    shake();
    buzz([100, 50, 100]);
    const [x, y] = center(stamp);
    burst(x, y, ['💥', '✅', '✨'], 10);
    await sleep(1100);
    const btn = $('.btn', s);
    btn.hidden = false;
    btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await tap(btn);
  }

  /* ---------- 📼 our tapes: a camcorder montage ---------- */
  async function tapes() {
    const list = C.tapes || [];
    if (!list.length) return;
    const s = await show(`
      <p class="eyebrow">${t(C.tapesEyebrow || 'Our tapes 📼')}</p>
      <h2 class="title">${t(C.tapesTitle || 'Now showing: US')}</h2>
      <div class="cam">
        <div class="cam__screen">
          <video class="cam__v is-on" muted playsinline preload="auto"></video>
          <video class="cam__v" muted playsinline preload="auto"></video>
          <div class="cam__grain" aria-hidden="true"></div>
          <span class="cam__rec" aria-hidden="true">● REC</span>
          <span class="cam__count" aria-hidden="true"></span>
          <p class="cam__cap" aria-live="polite"></p>
        </div>
        <div class="cam__dots" aria-hidden="true">${list.map(() => '<i></i>').join('')}</div>
      </div>
      <div class="cam__ctrl">
        <button class="btn btn--ghost cam__skip" type="button">⏭ Next clip</button>
        <button class="btn cam__go" type="button" hidden>${t(C.tapesButton || 'Next')}</button>
      </div>`, 'tapes');
    const vids = [...s.querySelectorAll('.cam__v')];
    const cap = $('.cam__cap', s);
    const count = $('.cam__count', s);
    const dots = [...s.querySelectorAll('.cam__dots i')];
    const go = $('.cam__go', s);
    const skip = $('.cam__skip', s);
    let done = false;
    let next = null; // resolves the current clip early
    let front = 0;

    const prime = (i) => { const v = vids[(front + 1) % 2]; if (list[i]) { v.src = list[i].src; v.load(); } };
    vids[0].src = list[0].src;
    skip.addEventListener('click', () => { sfx.pop(); next && next(); });
    const leave = new Promise((r) => go.addEventListener('click', () => { done = true; next && next(); r(); }, { once: true }));
    go.addEventListener('click', () => { sfx.pop(); buzz(20); }, { once: true });

    (async () => {
      for (let i = 0; i < list.length && !done; i++) {
        const v = vids[front];
        if (i > 0) {
          vids.forEach((x) => x.classList.toggle('is-on', x === v));
          sfx.shutter();
          if (!reduce) { s.querySelector('.cam__screen').classList.remove('flick'); void v.offsetWidth; s.querySelector('.cam__screen').classList.add('flick'); }
        }
        vids[(front + 1) % 2].pause();
        try { v.currentTime = 0; } catch (_) { /* not loaded */ }
        v.play().catch(() => {});
        dots.forEach((d, k) => d.classList.toggle('is-on', k <= i));
        count.textContent = `${i + 1}/${list.length}`;
        cap.textContent = '';
        type(cap, fill(list[i].caption || ''), 26, 'blip');
        prime(i + 1);
        if (i === 2) { go.hidden = false; go.classList.add('pop'); }
        await new Promise((r) => {
          next = r;
          const max = setTimeout(r, 10500);
          v.onended = () => { clearTimeout(max); r(); };
          v.onerror = () => { clearTimeout(max); setTimeout(r, 300); };
        });
        front = (front + 1) % 2;
      }
      if (done) return;
      vids.forEach((v) => v.pause());
      skip.hidden = true;
      cap._typing = null; // stop the last caption mid-typing
      cap.textContent = fill(C.tapesEnd || "That's a wrap 🎬");
      s.querySelector('.cam__screen').classList.add('is-wrap');
      sfx.fanfare();
      confetti(50);
      go.hidden = false;
      go.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    })();
    await leave;
    vids.forEach((v) => { v.pause(); v.removeAttribute('src'); v.load(); });
  }

  /* ---------- 🎙️ voice notes she can play ---------- */
  async function voice() {
    const list = C.voiceNotes || [];
    if (!list.length) return;
    const s = await show(`
      <p class="eyebrow">${t(C.voiceEyebrow || 'Voice notes')}</p>
      <h2 class="title">${t(C.voiceTitle || 'Voice notes I kept')}</h2>
      <p class="hint">${t(C.voiceHint || 'Tap ▶ to play')}</p>
      <ul class="vns"></ul>
      <button class="btn" type="button">${t(C.voiceButton || 'Next')}</button>`, 'voice');
    const ul = $('.vns', s);
    let playing = null;
    const stopAll = () => {
      if (!playing) return;
      playing.audio.pause();
      playing.li.classList.remove('is-playing');
      playing.btn.textContent = '▶';
      playing = null;
    };
    list.forEach((n, i) => {
      const li = document.createElement('li');
      li.className = `vn vn--${n.who === 'me' ? 'me' : 'her'}`;
      li.style.setProperty('--i', i);
      const bars = Array.from({ length: 28 }, () => `<i style="--h:${Math.round(rand(20, 100))}%"></i>`).join('');
      li.innerHTML = `
        <div class="vn__bubble">
          <button class="vn__play" type="button" aria-label="Play voice note: ${t(n.caption || '')}">▶</button>
          <span class="vn__wave" aria-hidden="true">${bars}<b class="vn__prog"></b></span>
          <span class="vn__time" aria-hidden="true">0:00</span>
        </div>
        <p class="vn__cap">${t(n.caption || '')}<small>${t(n.who === 'me' ? '{me}' : '{name}')} · ${t(n.date || '')}</small></p>`;
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.src = n.src;
      const btn = $('.vn__play', li);
      const time = $('.vn__time', li);
      const prog = $('.vn__prog', li);
      const fmt = (x) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
      audio.addEventListener('loadedmetadata', () => { if (isFinite(audio.duration)) time.textContent = fmt(audio.duration); });
      audio.addEventListener('timeupdate', () => {
        if (audio.duration) prog.style.width = `${(audio.currentTime / audio.duration) * 100}%`;
        time.textContent = fmt(audio.currentTime);
      });
      audio.addEventListener('ended', () => {
        stopAll();
        li.classList.add('is-heard');
        music.resume();
        sfx.sparkle();
        const [x, y] = center(btn);
        burst(x, y, n.who === 'me' ? ['👨🏾‍🍳', '❤️'] : ['💖', '🥹', '✨'], 10);
        prog.style.width = '100%';
      });
      btn.addEventListener('click', () => {
        if (playing && playing.audio === audio) { stopAll(); music.resume(); return; }
        stopAll();
        sfx.pop();
        buzz(15);
        music.duck(0.04, 0.4);
        audio.muted = sfx.muted;
        audio.play().catch(() => {});
        li.classList.add('is-playing');
        btn.textContent = '❚❚';
        playing = { audio, li, btn };
      });
      ul.append(li);
      setTimeout(() => sfx.blip(i * 2), 500 + i * 120);
    });
    await tap($('.btn', s));
    stopAll();
    music.resume();
  }

  /* ---------- 8. letter ---------- */
  async function letter() {
    const s = await show(`
      <div class="paper">
        <p class="paper__to">${t(C.letterTo || 'Dear {name},')}</p>
        <div class="paper__body" aria-live="polite"></div>
        <p class="paper__from" hidden>${t(C.letterFrom || '— {me}')}</p>
      </div>
      <button class="btn" type="button" hidden>${t(C.letterButton || "There's one more thing… 👀")}</button>`, 'letter');
    sfx.paper();
    const body = $('.paper__body', s);
    await sleep(900);
    for (const para of C.letter || []) {
      const p = document.createElement('p');
      body.append(p);
      p.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      await type(p, fill(para), 42, 'scribble');
      await sleep(800);
    }
    const from = $('.paper__from', s);
    from.hidden = false;
    from.classList.add('signed');
    sfx.chime();
    const [x, y] = center(from);
    burst(x, y, ['💋', '❤️', '✨'], 10);
    await sleep(900);
    const btn = $('.btn', s);
    btn.hidden = false;
    btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await tap(btn);
  }

  /* ---------- 9. countdown ---------- */
  async function countdown() {
    const s = await show(`
      <p class="eyebrow">${t(C.countdownLine || 'Okay. Ready?')}</p>
      <div class="count-wrap"><div class="count" aria-live="assertive"></div></div>`, 'countdown');
    const box = $('.count', s);
    const wrap = $('.count-wrap', s);
    music.duck(0.12, 1.2);
    await sleep(1100);
    for (const n of [3, 2, 1]) {
      box.textContent = n;
      box.classList.remove('pop');
      void box.offsetWidth;
      box.classList.add('pop');
      const ring = document.createElement('span');
      ring.className = 'ring';
      ring.addEventListener('animationend', () => ring.remove());
      wrap.append(ring);
      sfx.beep();
      sfx.heartbeat();
      buzz(70);
      if (n === 1) sfx.riser(1.1);
      await sleep(1000);
    }
  }

  /* ---------- 10. the reveal ---------- */
  async function reveal() {
    const flash = $('.flash');
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
    sfx.boom();
    sfx.sparkle();
    buzz([120, 60, 240]);
    document.body.classList.add('is-dawn');
    music.toFinal();

    const s = await show(`
      <p class="eyebrow">${t(C.revealEyebrow || "Today's forecast: 100% chance of you")}</p>
      <h1 class="reveal__title">Good morning,<span>${t('{name}')}</span></h1>
      ${C.revealLine ? `<p class="reveal__sub">${t(C.revealLine)}</p>` : ''}
      <div class="gallery"></div>
      <p class="reveal__end" hidden>${t(C.closing || '')}</p>
      <button class="btn btn--ghost" type="button" hidden>↻ Watch it again</button>`, 'reveal');
    confetti();
    hearts();

    await sleep(2200);
    const gallery = $('.gallery', s);
    const photos = await photosReady;
    if (!photos.length) {
      gallery.outerHTML = '<div class="big-heart" aria-hidden="true">💖</div>';
    }
    for (const p of photos) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'polaroid';
      card.setAttribute('aria-label', fill(p.caption || 'Open photo'));
      card.style.setProperty('--r', `${rand(-6, 6).toFixed(1)}deg`);
      card.innerHTML = `<img src="${esc(p.src)}" alt=""><span class="polaroid__cap">${t(p.caption || '')}</span>`;
      card.addEventListener('click', () => openPhoto(p));
      gallery.append(card);
      sfx.whoosh();
      setTimeout(() => sfx.shutter(), reduce ? 0 : 650);
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      await sleep(reduce ? 50 : 800);
    }

    await sleep(600);
    const end = $('.reveal__end', s);
    if (C.closing) {
      end.hidden = false;
      sfx.sparkle();
    }
    const again = $('.btn', s);
    again.hidden = false;
    again.addEventListener('click', () => location.replace(location.pathname));
    (C.closing ? end : again).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* =====================================================================
     START
     ===================================================================== */
  const stars = $('.stars');
  for (let i = 0; i < 90; i++) {
    const star = document.createElement('i');
    star.style.cssText = `left:${rand(0, 100)}%;top:${rand(0, 88)}%;--d:${rand(1.5, 4)}s;--o:${rand(0.3, 1)};transform:scale(${rand(0.5, 1.7)})`;
    stars.append(star);
  }
  document.title = fill(C.pageTitle || '💌 For {name}');

  const photosReady = loadPhotos(C.photos || []); // start downloading photos straight away

  const scenes = { gate, news, loading, wrapped, quiz, game, titles, tapes, voice, letter, countdown, reveal };
  const order = Object.keys(scenes);
  const from = new URLSearchParams(location.search).get('scene');
  const start = Math.max(0, order.indexOf(from));

  (async () => {
    // when testing a later scene directly, the first tap anywhere turns sound on
    if (start > 0) addEventListener('pointerdown', () => { sfx.init(); addMute(); if (from !== 'reveal') music.start(); }, { once: true });
    for (const name of order.slice(start)) await scenes[name]();
  })();
})();
