/* Good-morning surprise.
   The story: gate → news → loading → quiz → letter → countdown → reveal.
   All the words, photos and the song come from config.js. */
(() => {
  'use strict';

  const C = window.MORNING || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const stage = $('#stage');
  const fx = $('#fx');
  const audio = $('#song');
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

  /* ---------- sound effects, made on the fly (no files) ---------- */
  const sfx = (() => {
    let ctx = null;
    const on = () => ctx && C.soundEffects !== false;
    function init() {
      if (ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();
    }
    function tone(freq, dur, { type = 'sine', vol = 0.15, at = 0, slide = 0 } = {}) {
      if (!on()) return;
      const t0 = ctx.currentTime + at;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    }
    function noise(dur, vol = 0.1) {
      if (!on()) return;
      const len = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      g.gain.value = vol;
      src.buffer = buf;
      src.connect(g).connect(ctx.destination);
      src.start();
    }
    return {
      init,
      tick: () => tone(1700 + Math.random() * 500, 0.02, { type: 'square', vol: 0.02 }),
      pop: () => tone(520, 0.12, { type: 'triangle', vol: 0.12, slide: 420 }),
      boing: () => tone(300, 0.25, { type: 'triangle', vol: 0.1, slide: 600 }),
      sting: () => {
        tone(392, 0.16, { type: 'sawtooth', vol: 0.06 });
        tone(392, 0.16, { type: 'sawtooth', vol: 0.06, at: 0.19 });
        tone(523, 0.55, { type: 'sawtooth', vol: 0.07, at: 0.38 });
      },
      glitch: () => { noise(0.4, 0.09); tone(90, 0.35, { type: 'square', vol: 0.07 }); },
      beep: () => tone(880, 0.2, { vol: 0.18 }),
      boom: () => { tone(120, 1.4, { vol: 0.35, slide: -80 }); noise(0.7, 0.07); },
      chime: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.6, { type: 'triangle', vol: 0.07, at: i * 0.09 })),
    };
  })();

  /* ---------- helpers ---------- */
  async function type(el, text, speed = 34) {
    el.classList.add('typing');
    if (reduce) {
      el.textContent = text;
    } else {
      el.textContent = '';
      const chars = Array.from(text);
      for (let i = 0; i < chars.length; i++) {
        el.textContent += chars[i];
        if (i % 2 === 0 && chars[i] !== ' ') sfx.tick();
        await sleep(/[.,!?…:]/.test(chars[i]) ? speed * 6 : speed);
      }
    }
    el.classList.remove('typing');
  }

  const tap = (btn) => new Promise((resolve) => {
    btn.addEventListener('click', () => { sfx.pop(); buzz(20); resolve(); }, { once: true });
  });

  async function show(html, cls) {
    const old = stage.firstElementChild;
    if (old) {
      old.classList.add('is-leaving');
      await sleep(reduce ? 50 : 420);
    }
    stage.innerHTML = `<section class="scene ${cls}">${html}</section>`;
    stage.scrollTop = 0;
    return stage.firstElementChild;
  }

  function burst(x, y, glyphs) {
    if (reduce) return;
    for (let i = 0; i < 18; i++) {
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

  function confetti() {
    if (reduce) return;
    const cols = ['#ff6f9f', '#ffb54d', '#b68cff', '#ffffff', '#ffd9e6'];
    for (let i = 0; i < 150; i++) {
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
    const box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', fill(p.caption || 'Photo'));
    box.innerHTML = `
      <img src="${esc(p.src)}" alt="${t(p.caption || '')}">
      ${p.caption ? `<p>${t(p.caption)}</p>` : ''}
      <button class="btn btn--ghost" type="button" aria-label="Close">✕</button>`;
    const close = () => { box.remove(); removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    box.addEventListener('click', close);
    addEventListener('keydown', onKey);
    document.body.append(box);
    $('button', box).focus();
  }

  /* ---------- the song ---------- */
  const song = C.song || {};
  let songOk = Boolean(song.src);

  // Phones only let music play after a tap, so the first tap quietly "warms up" the song.
  function unlockSong() {
    if (!songOk) return;
    audio.src = song.src;
    audio.muted = true;
    const p = audio.play();
    if (p && p.then) {
      p.then(() => {
        audio.pause();
        audio.muted = false;
        try { audio.currentTime = song.start || 0; } catch (_) { /* not loaded yet */ }
      }).catch(() => { audio.muted = false; });
    }
  }
  audio.addEventListener('error', () => {
    if (!audio.getAttribute('src')) return;
    songOk = false;
    document.querySelector('.player')?.remove();
  });

  function fadeIn(ms = 4000) {
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      audio.volume = k;
      if (k < 1 && !audio.paused) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  async function playSong() {
    if (!songOk) return;
    if (!audio.getAttribute('src')) audio.src = song.src;
    audio.loop = true;
    audio.muted = false;
    try {
      if (audio.currentTime < (song.start || 0)) audio.currentTime = song.start || 0;
    } catch (_) { /* set once it loads */ }
    showPlayer();
    try {
      audio.volume = 0;
      await audio.play();
      fadeIn();
    } catch (_) {
      audio.volume = 1;
      document.querySelector('.player')?.classList.add('needs-tap');
    }
  }

  function showPlayer() {
    if (document.querySelector('.player')) return;
    const el = document.createElement('div');
    el.className = 'player';
    el.innerHTML = `
      <span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="player__text"><strong>${t(song.title || 'Our song')}</strong>${song.artist ? `<small>${t(song.artist)}</small>` : ''}</span>
      <button class="player__btn" type="button"></button>`;
    const btn = $('button', el);
    const sync = () => {
      const playing = !audio.paused;
      el.classList.toggle('is-playing', playing);
      if (playing) el.classList.remove('needs-tap');
      btn.textContent = playing ? '❚❚' : '▶';
      btn.setAttribute('aria-label', playing ? 'Pause the song' : 'Play the song');
    };
    btn.addEventListener('click', () => {
      if (audio.paused) { audio.volume = 1; audio.play().catch(() => {}); } else audio.pause();
    });
    audio.addEventListener('play', sync);
    audio.addEventListener('pause', sync);
    sync();
    document.body.append(el);
  }

  /* ---------- 1. gate ---------- */
  async function gate() {
    const order = (C.order || []).map((line) => `<li>${t(line)}</li>`).join('');
    const s = await show(`
      <div class="seal" aria-hidden="true">🛵</div>
      <p class="eyebrow">${t(C.gateEyebrow || 'Top secret')} · for ${t('{name}')} only</p>
      <h1 class="title">${t(C.gateTitle || 'Someone left you something.')}</h1>
      ${order ? `<div class="receipt"><p class="receipt__head">Order #001 · ${t('{time}')}</p><ul>${order}</ul><p class="receipt__total">Total: paid with love ❤️</p></div>` : ''}
      <p class="hint">🔊 Sound on, please</p>
      <button class="btn btn--big" type="button">${t(C.gateButton || 'Open it 💌')}</button>`, 'gate');
    await new Promise((r) => $('.btn', s).addEventListener('click', r, { once: true }));
    sfx.init();
    unlockSong();
    buzz(30);
    sfx.chime();
  }

  /* ---------- 2. breaking news ---------- */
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
    buzz([40, 60, 40]);
    await sleep(900);

    const lines = [...(C.news || [])];
    const h = new Date().getHours();
    if ((h >= 12 || h < 4) && C.lateLine) lines.splice(2, 0, C.lateLine);
    const box = $('.news__lines', s);
    for (const line of lines) {
      const p = document.createElement('p');
      box.append(p);
      await type(p, fill(line));
      await sleep(550);
    }
    const btn = $('.btn', s);
    btn.hidden = false;
    btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await tap(btn);
    ticker.remove();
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
    const set = (v) => { pct.textContent = `${v}%`; barFill.style.width = `${v}%`; bar.setAttribute('aria-valuenow', v); };

    const steps = C.loading || [];
    for (let i = 0; i < steps.length; i++) {
      status.textContent = fill(steps[i]);
      const target = Math.round(((i + 1) / steps.length) * 73);
      while (n < target) { set(++n); await sleep(30); }
      await sleep(650);
    }

    bar.classList.add('is-error');
    stage.classList.add('glitch');
    sfx.glitch();
    buzz([80, 40, 80, 40, 140]);
    status.innerHTML = `<strong>⚠️ ${t(C.errorLine || 'ERROR: too much beauty detected')}</strong>`;
    await sleep(2200);
    stage.classList.remove('glitch');
    bar.classList.remove('is-error');

    status.textContent = fill(C.retryLine || 'Retrying with extra love… 💗');
    while (n < 100) { set(++n); await sleep(16); }
    sfx.chime();
    status.textContent = fill(C.doneLine || 'Ready. ✨');
    await sleep(1200);
  }

  /* ---------- 4. quiz ---------- */
  function makeRunaway(btn, choices, answer) {
    const dodges = (answer.dodges || [
      'No', 'Are you sure? 🤨', 'Think again', 'Wrong button', 'Nope 🙅‍♀️',
      'Try the other one', 'Not allowed', "Can't catch me 😜", 'Just press YES',
    ]).map(fill);
    let k = 0;
    let last = 0;
    const run = (e) => {
      if (e) { e.preventDefault(); e.stopPropagation(); }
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
      btn.textContent = dodges[k % dodges.length];
      const pad = 12;
      const x = rand(pad, Math.max(pad, innerWidth - btn.offsetWidth - pad));
      const y = rand(70, Math.max(70, innerHeight - btn.offsetHeight - 70));
      btn.style.left = `${x}px`;
      btn.style.top = `${y}px`;
      const yes = choices.querySelector('.choice');
      if (yes) yes.style.setProperty('--grow', Math.min(1 + k * 0.1, 1.6));
      sfx.boing();
      buzz(15);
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
        (q.answers || []).forEach((a) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn choice';
          b.textContent = fill(a.label);
          choices.append(b);
          buttons.push({ a, b });
          if (a.runaway) makeRunaway(b, choices, a);
          else b.addEventListener('click', () => resolve({ a, b }), { once: true });
        });
      });
      buttons.forEach(({ b }) => { b.disabled = true; });
      document.querySelectorAll('.runaway').forEach((b) => b.remove());
      buzz(25);
      const r = picked.b.getBoundingClientRect();
      const reaction = $('.reaction', s);
      if (!graded) {
        sfx.pop();
        reaction.textContent = fill(picked.a.reply || '');
        burst(r.left + r.width / 2, r.top + r.height / 2, picked.a.burst || ['💖']);
      } else if (picked.a.correct) {
        score++;
        sfx.chime();
        picked.b.classList.add('is-right');
        reaction.textContent = fill(q.right || 'Correct! 🎉');
        burst(r.left + r.width / 2, r.top + r.height / 2, ['✅', '🎉', '💖', '🍛']);
      } else {
        sfx.glitch();
        picked.b.classList.add('is-wrong');
        buttons.find((x) => x.a.correct)?.b.classList.add('is-right');
        reaction.textContent = fill(q.wrong || 'Eeeiii 😂 wrong!');
      }
      const line = $('.scoreline', s);
      if (line) line.textContent = `Score: ${score}/${scored}`;
      await sleep(graded ? 3200 : 2300);
    }
    if (scored) {
      const msg = (score === scored ? C.scorePerfect : C.scoreOkay) || '{score}/{total}';
      const s = await show(`
        <div class="trophy" aria-hidden="true">${score === scored ? '🏆' : '🥈'}</div>
        <h2 class="title">${t(msg.replaceAll('{score}', score).replaceAll('{total}', scored))}</h2>`, 'quiz');
      sfx.chime();
      buzz([40, 40, 40]);
      const r = $('.trophy', s).getBoundingClientRect();
      burst(r.left + r.width / 2, r.top + r.height / 2, ['🏆', '✨', '🎉', '💖']);
      await sleep(2800);
    }
  }

  /* ---------- "Our chat, wrapped" ---------- */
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
      const steps = 40;
      for (let k = 1; k <= steps; k++) {
        num.textContent = Math.round((target * k) / steps).toLocaleString();
        if (k % 4 === 0) sfx.tick();
        await sleep(30);
      }
      sfx.pop();
      buzz(30);
      await sleep(400);
      await type($('.stat__joke', s), fill(c.joke || ''), 30);
      await sleep(1800);
    }
    const s = await show(`
      <p class="eyebrow">${t(C.wrappedTitle || 'Our chat, wrapped')}</p>
      <h2 class="title">That's us. 😂❤️</h2>
      <button class="btn btn--big" type="button">${t(C.wrappedButton || 'Next')}</button>`, 'wrapped');
    await tap($('.btn', s));
  }

  /* ---------- mini game: tap the jollof ---------- */
  async function game() {
    const s = await show(`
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
    let running = true;

    const say = (txt) => {
      shout.textContent = txt;
      shout.classList.remove('pop');
      void shout.offsetWidth;
      shout.classList.add('pop');
    };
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
      it.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (!running || it.classList.contains('is-hit')) return;
        it.classList.add('is-hit');
        if (kind === 'pepper') {
          score = Math.max(0, score - 2);
          sfx.glitch();
          buzz([60, 30, 60]);
          board.classList.remove('shake');
          void board.offsetWidth;
          board.classList.add('shake');
          say(pick(['TOO HOT 🥵', 'Eeeiii the pepper! 🌶️', 'Chef lost his steeze again 😂']));
        } else {
          score++;
          sfx.pop();
          buzz(12);
          if (score % 5 === 0) say(pick(['Kor 🤣🔥', 'Chef is proud 👨🏾‍🍳', 'Customer of the year!', 'Eeeiii you be pro 😂']));
        }
        scoreEl.textContent = score;
        setTimeout(() => it.remove(), 250);
      });
      it.addEventListener('animationend', () => it.remove());
      board.append(it);
    };
    const spawner = setInterval(spawn, 420);
    for (let left = seconds; left > 0; left--) {
      timeEl.textContent = left;
      if (left <= 3) sfx.beep();
      await sleep(1000);
    }
    running = false;
    clearInterval(spawner);
    board.remove();

    const end = await show(`
      <div class="trophy" aria-hidden="true">👨🏾‍🍳</div>
      <h2 class="title">${t(((score ? C.gameEnd : C.gameZero) || C.gameEnd || '{score}').replaceAll('{score}', score))}</h2>
      <button class="btn" type="button">${t(C.gameNext || 'Next')}</button>`, 'game');
    sfx.chime();
    const r = $('.trophy', end).getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, ['🍛', '❤️', '✨']);
    await tap($('.btn', end));
  }

  /* ---------- royal decree of titles ---------- */
  async function titles() {
    const list = C.titles || [];
    if (!list.length) return;
    const s = await show(`
      <div class="decree">
        <p class="eyebrow decree__by">${t(C.titlesEyebrow || '')}</p>
        <h2 class="decree__head">${t(C.titlesHeading || '')}</h2>
        <ol class="decree__list"></ol>
        <div class="decree__stamp" hidden>${t(C.titlesStamp || 'APPROVED')}</div>
      </div>
      <button class="btn" type="button" hidden>${t(C.titlesButton || 'Next')}</button>`, 'titles');
    sfx.sting();
    await sleep(1200);
    const ol = $('.decree__list', s);
    for (const title of list) {
      const li = document.createElement('li');
      li.textContent = fill(title);
      ol.append(li);
      li.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      sfx.pop();
      buzz(15);
      await sleep(700);
    }
    await sleep(400);
    const stamp = $('.decree__stamp', s);
    stamp.hidden = false;
    sfx.boom();
    buzz([100, 50, 100]);
    stamp.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await sleep(1300);
    const btn = $('.btn', s);
    btn.hidden = false;
    btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await tap(btn);
  }

  /* ---------- 5. letter ---------- */
  async function letter() {
    const s = await show(`
      <div class="paper">
        <p class="paper__to">${t(C.letterTo || 'Dear {name},')}</p>
        <div class="paper__body" aria-live="polite"></div>
        <p class="paper__from" hidden>${t(C.letterFrom || '— {me}')}</p>
      </div>
      <button class="btn" type="button" hidden>${t(C.letterButton || "There's one more thing… 👀")}</button>`, 'letter');
    const body = $('.paper__body', s);
    await sleep(700);
    for (const para of C.letter || []) {
      const p = document.createElement('p');
      body.append(p);
      p.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      await type(p, fill(para), 42);
      await sleep(800);
    }
    $('.paper__from', s).hidden = false;
    await sleep(700);
    const btn = $('.btn', s);
    btn.hidden = false;
    btn.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await tap(btn);
  }

  /* ---------- 6. countdown ---------- */
  async function countdown() {
    const s = await show(`
      <p class="eyebrow">${t(C.countdownLine || 'Okay. Ready?')}</p>
      <div class="count" aria-live="assertive"></div>`, 'countdown');
    const box = $('.count', s);
    await sleep(1100);
    for (const n of [3, 2, 1]) {
      box.textContent = n;
      box.classList.remove('pop');
      void box.offsetWidth;
      box.classList.add('pop');
      sfx.beep();
      buzz(70);
      await sleep(1000);
    }
  }

  /* ---------- 7. the reveal ---------- */
  async function reveal() {
    const flash = $('.flash');
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
    sfx.boom();
    buzz([120, 60, 240]);
    document.body.classList.add('is-dawn');
    playSong();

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
      sfx.pop();
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      await sleep(reduce ? 50 : 750);
    }

    await sleep(600);
    const end = $('.reveal__end', s);
    if (C.closing) end.hidden = false;
    const again = $('.btn', s);
    again.hidden = false;
    again.addEventListener('click', () => location.replace(location.pathname));
    (C.closing ? end : again).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ---------- start ---------- */
  const stars = $('.stars');
  for (let i = 0; i < 90; i++) {
    const star = document.createElement('i');
    star.style.cssText = `left:${rand(0, 100)}%;top:${rand(0, 88)}%;--d:${rand(1.5, 4)}s;--o:${rand(0.3, 1)};transform:scale(${rand(0.5, 1.7)})`;
    stars.append(star);
  }
  document.title = fill(C.pageTitle || '💌 For {name}');

  const photosReady = loadPhotos(C.photos || []); // start downloading photos straight away

  const scenes = { gate, news, loading, wrapped, quiz, game, titles, letter, countdown, reveal };
  const order = Object.keys(scenes);
  const from = new URLSearchParams(location.search).get('scene');
  const start = Math.max(0, order.indexOf(from));

  (async () => {
    for (const name of order.slice(start)) await scenes[name]();
  })();
})();
