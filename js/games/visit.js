// Plan Our Visit: this-or-that questions about the day you meet. You each answer on your own,
// then see where you matched, flip a coin for the rest, and get your Day 1 plan.
const QS = [
  ['When we first see each other', 'Run into a big hug 🤗', 'Shy smile, then a long kiss 😘'],
  ['First stop', 'Food first, I’m hungry 🍽️', 'Somewhere quiet to just talk 🛋️'],
  ['First meal together', 'Jollof 🍛', 'Waakye 🍲'],
  ['Something sweet', 'Ice cream (debt paid!) 🍦', 'Chocolate cake 🍫'],
  ['Day out', 'Beach day 🏖️', 'Mall and a movie 🎬'],
  ['Photos', 'Lots of photos and selfies 📸', 'Phones away, just us 📵'],
  ['Getting around', 'Long walk, holding hands 🚶🏾‍♀️🚶🏾', 'Ride around the city 🚕'],
  ['Evening', 'Candlelit dinner 🕯️', 'Street food night walk 🌙'],
  ['Music', 'Dance together 💃🏾', 'Make a playlist together 🎧'],
  ['Cooking', 'Cook a meal together 🧑🏾‍🍳', 'Order in and relax 🛵'],
  ['Night in', 'Movie night under a blanket 🍿', 'Talk until sunrise 🌅'],
  ['Games', 'Play Sweet Nest side by side 🎮', 'Board games or cards 🃏'],
  ['Morning after', 'Sleep in and cuddle 😴', 'Up early for breakfast out ☕'],
  ['Outfits', 'Matching outfits 👫🏾', 'Dress up to surprise each other ✨'],
  ['Gifts', 'Open gifts on day one 🎁', 'Save gifts for the last day 💝'],
  ['Planning', 'Plan every hour together 📋', 'Surprise me 🎉'],
];

const empty = () => ({ ans: {}, ts: 0 });
const fresh = () => ({ picks: { a: empty(), b: empty() }, settled: {}, round: 1 });
const answered = (p) => Object.keys(p?.ans || {}).length;

export default {
  id: 'visit',
  title: 'Plan Our Visit',
  emoji: '✈️',
  blurb: 'This or that, then our Day 1 plan',
  status(s, me, them) {
    const other = me === 'a' ? 'b' : 'a';
    const n = (r) => Object.keys(s?.picks?.[r]?.ans || {}).length;
    if (n(me) < QS.length) return `Your move: ${QS.length - n(me)} questions left ✨`;
    if (n(other) < QS.length) return `Waiting for ${them}: ${n(other)} of ${QS.length}`;
    return 'Our Day 1 plan is ready 💞';
  },
  merge(local, remote) {
    const lr = local.round || 1;
    const rr = remote.round || 1;
    if (lr !== rr) return lr > rr ? local : remote; // someone started over: the newer round wins
    const picks = {};
    for (const r of ['a', 'b']) {
      const L = local.picks?.[r] || empty();
      const R = remote.picks?.[r] || empty();
      picks[r] = (L.ts || 0) > (R.ts || 0) ? L : R;
    }
    return { ...remote, picks, settled: { ...local.settled, ...remote.settled }, ts: Math.max(local.ts || 0, remote.ts || 0) };
  },
  render(el, ctx) {
    const s = { ...fresh(), ...(ctx.get() || {}) };
    const me = ctx.me();
    const them = ctx.them();
    const esc = ctx.esc;
    const themName = esc(ctx.name(them));
    const mine = s.picks?.[me] || empty();
    const theirs = s.picks?.[them] || empty();
    const myCount = answered(mine);
    const theirCount = answered(theirs);
    const next = QS.findIndex((_, i) => mine.ans[i] === undefined);

    const savePick = (i, v) => {
      ctx.sound('select');
      const ans = { ...mine.ans, [i]: v };
      ctx.set({ ...s, picks: { ...s.picks, [me]: { ans, ts: Date.now() } } }, { card: Object.keys(ans).length === QS.length });
    };

    if (next >= 0) {
      const [q, a, b] = QS[next];
      el.innerHTML = `
        <p class="game-sub">${next + 1} of ${QS.length} · ${themName}: ${theirCount === QS.length ? 'all done ✓' : `${theirCount} answered`}</p>
        <div class="visit-bar" aria-hidden="true"><span style="width:${(myCount / QS.length) * 100}%"></span></div>
        <p class="game-status">${esc(q)}</p>
        <div class="duo ${ctx.prev() ? 'deal' : ''}">
          <button class="choice duo__card" type="button" data-v="0"><span>${esc(a)}</span></button>
          <span class="duo__or" aria-hidden="true">or</span>
          <button class="choice duo__card" type="button" data-v="1"><span>${esc(b)}</span></button>
        </div>
        ${myCount ? '<div class="game-foot"><button class="game-quit" type="button" id="back">← Change my last answer</button></div>' : ''}`;
      el.querySelectorAll('[data-v]').forEach((btn) => btn.addEventListener('click', () => savePick(next, +btn.dataset.v)));
      el.querySelector('#back')?.addEventListener('click', () => {
        const last = Math.max(...Object.keys(mine.ans).map(Number));
        const ans = { ...mine.ans };
        delete ans[last];
        ctx.set({ ...s, picks: { ...s.picks, [me]: { ans, ts: Date.now() } } });
      });
      return;
    }

    if (theirCount < QS.length) {
      el.innerHTML = `
        <p class="prompt-card">All done! ✨ Waiting for ${themName}: ${theirCount} of ${QS.length} answered.</p>
        <p class="game-sub">Your Day 1 plan appears as soon as ${themName} finishes.</p>
        <button class="btn btn--ghost btn--block" type="button" id="redo">Change my answers</button>`;
      el.querySelector('#redo').addEventListener('click', () => ctx.set({ ...s, picks: { ...s.picks, [me]: { ans: {}, ts: Date.now() } } }));
      return;
    }

    // Both done: the plan.
    let matches = 0;
    const rows = QS.map(([q, a, b], i) => {
      const x = mine.ans[i];
      const y = theirs.ans[i];
      const opts = [a, b];
      if (x === y) {
        matches++;
        return `<li class="visit-item visit-item--match"><span class="visit-q">${esc(q)}</span><strong>${esc(opts[x])}</strong><span class="visit-tag">💞 You both picked this</span></li>`;
      }
      if (s.settled[i] !== undefined) {
        return `<li class="visit-item"><span class="visit-q">${esc(q)}</span><strong>${esc(opts[s.settled[i]])}</strong><span class="visit-tag">🪙 The coin decided</span></li>`;
      }
      return `<li class="visit-item visit-item--open"><span class="visit-q">${esc(q)}</span>
        <span>You: <strong>${esc(opts[x])}</strong></span>
        <span>${themName}: <strong>${esc(opts[y])}</strong></span>
        <button class="btn btn--small" type="button" data-flip="${i}">🪙 Flip a coin</button></li>`;
    });

    el.innerHTML = `
      <p class="game-status">You matched on ${matches} of ${QS.length} 💞</p>
      <h3 class="wd-title">📋 Our Day 1 plan</h3>
      <ol class="visit-list">${rows.join('')}</ol>
      <p class="game-sub">Different answers? Talk it out on a call, or let the coin decide 😄</p>
      <button class="btn btn--ghost btn--block" type="button" id="restart">Start a new plan</button>`;

    el.querySelectorAll('[data-flip]').forEach((btn) =>
      btn.addEventListener('click', () => {
        const i = +btn.dataset.flip;
        ctx.set({ ...s, settled: { ...s.settled, [i]: Math.random() < 0.5 ? 0 : 1 } });
      })
    );
    el.querySelector('#restart').addEventListener('click', () => ctx.set({ ...fresh(), round: (s.round || 1) + 1 }));
  },
};
