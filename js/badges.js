// 🏅 Badges: little milestones the two of you reach together. Both phones work them out from what you
// share, and once earned a badge stays, even if a count goes down later.
import * as store from './store.js';
import * as sfx from './sound.js';
import * as points from './points.js';
import * as love from './love.js';
import { nights, talked } from './extras.js';
import { toast, hearts } from './ui.js';

const sum = (c) => (c?.a || 0) + (c?.b || 0);
const live = (list) => (list || []).filter((x) => !x.del);
const daysSince = (k) => (k ? Math.floor((Date.now() - new Date(k + 'T00:00')) / 86400000) : 0);

// [id, emoji, name, what it takes, how much is needed, how far you are, unit shown in the progress]
const LIST = [
  ['msg100', '💬', 'Chatterboxes', 'Send 100 messages', 100, (s) => sum(s.counts.msg)],
  ['msg1000', '🗣️', 'Never run out', 'Send 1,000 messages', 1000, (s) => sum(s.counts.msg)],
  ['msg10000', '📚', 'A whole book', 'Send 10,000 messages', 10000, (s) => sum(s.counts.msg)],
  ['photo1', '📷', 'First photo', 'Send a photo', 1, (s) => sum(s.counts.photo)],
  ['photo50', '🖼️', 'Photo album', 'Send 50 photos', 50, (s) => sum(s.counts.photo)],
  ['voice1', '🎤', 'Hearing you', 'Send a voice note', 1, (s) => sum(s.counts.voice)],
  ['voice50', '📻', 'Radio us', 'Send 50 voice notes', 50, (s) => sum(s.counts.voice)],
  ['call1', '📞', 'First call', 'Talk on a call', 1, (s) => s.callLog.filter((x) => !x.missed).length],
  ['call10h', '☎️', 'Ten hours of us', 'Talk for 10 hours in total', 36000, () => talked(), (n) => `${Math.floor(n / 3600)} h`],
  ['streak7', '🔥', 'A week together', 'Be in the app together 7 days in a row', 7, () => love.streak()],
  ['streak30', '🌋', 'On fire', 'Be in the app together 30 days in a row', 30, () => love.streak()],
  ['ritual7', '☀️', 'Morning and night', 'Both say good morning or good night 7 days in a row', 7, () => love.ritualStreak()],
  ['night50', '🌜', 'Sweet dreams', 'Say good night 50 times', 50, (s) => sum(s.counts.night)],
  ['sleep1', '🌙', 'Side by side', 'Fall asleep together', 1, () => nights().length],
  ['sleep10', '🌌', 'Ten nights', 'Fall asleep together 10 times', 10, () => nights().length],
  ['star1', '⭐', 'Worth keeping', 'Keep a message in Best of us', 1, (s) => live(s.stars).length],
  ['star25', '🌟', 'Highlights', 'Keep 25 messages in Best of us', 25, (s) => live(s.stars).length],
  ['task10', '✅', 'Getting things done', 'Finish 10 tasks', 10, (s) => s.ledger.filter((x) => x.kind === 'task' && x.pts > 0).length],
  ['pts500', '💗', 'Love bank', 'Earn 500 love points together', 500, () => sum(points.totals())],
  ['game10', '🎮', 'Player two', 'Finish 10 games together', 10, (s) => new Set(s.ledger.filter((x) => x.kind === 'win' || x.kind === 'draw').map((x) => x.g + x.ts)).size],
  ['bucket1', '🪣', 'We did it', 'Tick something off the bucket list', 1, (s) => live(s.bucket).filter((x) => x.done).length],
  ['wish1', '🎁', 'Wish come true', 'Get something from a wishlist', 1, (s) => live(s.wishes).filter((x) => x.got).length],
  ['letter1', '💌', 'Sealed with love', 'Open a letter', 1, (s) => s.letters.filter((x) => x.openedAt).length],
  ['days100', '💞', '100 days of us', 'Be together for 100 days', 100, (s) => daysSince(s.special.since)],
  ['days365', '💍', 'A year of us', 'Be together for a year', 365, (s) => daysSince(s.special.since)],
];

export function all() {
  const s = store.get();
  const have = new Set(s.badges);
  return LIST.map(([id, emoji, name, how, goal, value, fmt = (n) => n.toLocaleString()]) => {
    const n = Math.min(goal, Math.max(0, value(s)));
    return { id, emoji, name, how, earned: have.has(id), share: n / goal, progress: `${fmt(n)} of ${fmt(goal)}` };
  });
}

function check() {
  const s = store.get();
  if (!s.pair) return;
  const have = new Set(s.badges);
  const fresh = LIST.filter(([id, , , , goal, value]) => !have.has(id) && value(s) >= goal);
  if (!fresh.length) return;
  store.update((x) => { x.badges = [...x.badges, ...fresh.map(([id]) => id)]; });
  const onClick = () => { location.hash = '#/badges'; };
  if (fresh.length > 1) return toast(`🏅 You two already earned ${fresh.length} badges. Tap to see them`, { onClick, ms: 6000 });
  hearts(fresh[0][1], 12);
  sfx.play('right');
  toast(`🏅 New badge: ${fresh[0][1]} ${fresh[0][2]}`, { onClick, ms: 6000 });
}

// After things settle down, so a burst of messages means one check.
let timer = 0;
store.subscribe(() => {
  clearTimeout(timer);
  timer = setTimeout(check, 2500);
});
timer = setTimeout(check, 2500);
