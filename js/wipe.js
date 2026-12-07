// One-time fresh start, asked for on 7 Dec 2026: every phone deletes all its nests (chats, photos,
// voice notes, games, moods, special days, locations) the first time it opens this version.
// It must run before anything reads the saved nests, so app.js imports this file first.
// To wipe again some day, change WIPE_ID.
const WIPE_ID = '2026-12-07';
const DONE_KEY = 'sweetnest.wipe';

try {
  if (localStorage.getItem(DONE_KEY) !== WIPE_ID) {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('sweetnest.v1'))
      .forEach((k) => localStorage.removeItem(k));
    try { indexedDB.deleteDatabase('sweetnest-media'); } catch { /* ignore */ }
    localStorage.setItem(DONE_KEY, WIPE_ID);
  }
} catch { /* storage blocked: nothing saved to wipe */ }
