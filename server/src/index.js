// Sweet Nest's mailbox server. One Durable Object per nest keeps, for up to 30 days:
//   - mail: small messages (texts, buzzes, game moves…) waiting for the other phone
//   - blob: photos and voice notes, in pieces
//   - sub:  each phone's notification address
// and "Send later" messages (later), locked the same way, until the moment they're for;
// and, kept until replaced (not just 30 days), each phone's backup:
//   - bstate:    the whole nest (chat, letters, games…) in pieces, one backup per person
//   - bmedia:    photos and voice notes from the chat, shared by both backups
//   - bmanifest: which backup is complete, and which photos and voice notes it uses
// Everything in mail and blob is locked on the phone with the nest code before it gets here,
// so this server only ever stores scrambled text it can't read.
import { DurableObject } from 'cloudflare:workers';
import { sendPush } from './webpush.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const NEST_RE = /^[a-f0-9]{32}$/;
const ROLE_RE = /^[ab]$/;
const ID_RE = /^[A-Za-z0-9_-]{4,40}$/;
const MAX_MAIL = 1_000_000; // characters in one delivery
const MAX_PART = 1_000_000; // characters in one piece of a photo or voice note (rows hold up to 2 MB)
const MAX_PARTS = 12;
const MAX_BACKUP_PARTS = 60; // pieces in one backup of the nest (up to ~60 MB)
const VER_RE = /^[a-z0-9]{6,24}$/;
const MAX_WAITING = 3000; // waiting deliveries kept per person
const KEEP_MS = 30 * 86400000;
const DAY_MS = 86400000;
const LATER_AHEAD_MS = 370 * DAY_MS; // "Send later": at most about a year ahead
const MAX_LATER = 100; // messages waiting for their moment, per person

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (error, status = 400) => json({ error }, status);
const text = (body) => new Response(body, { headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' } });

// Song search for "Listen together": YouTube's own search page, boiled down to id, title, channel and length.
// No account or key needed. Results are cached for a day so the same search is instant the second time.
async function songSearch(req) {
  const q = (new URL(req.url).searchParams.get('q') || '').trim().slice(0, 100);
  if (!q) return json({ items: [] });
  const cacheKey = new Request('https://cache.sweetnest/yt?q=' + encodeURIComponent(q.toLowerCase()));
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  let items = [];
  try {
    const r = await fetch('https://www.youtube.com/results?sp=EgIQAQ%253D%253D&search_query=' + encodeURIComponent(q), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+1',
      },
    });
    const html = await r.text();
    const i = html.indexOf('var ytInitialData = ');
    const j = html.indexOf(';</script>', i);
    if (i < 0 || j < 0) return fail('search unavailable', 502);
    const walk = (o) => {
      if (!o || typeof o !== 'object' || items.length >= 15) return;
      const v = o.videoRenderer;
      if (v?.videoId && v.lengthText) {
        items.push({ id: v.videoId, title: v.title?.runs?.[0]?.text || '', by: v.ownerText?.runs?.[0]?.text || '', len: v.lengthText.simpleText || '' });
        return;
      }
      for (const k in o) walk(o[k]);
    };
    walk(JSON.parse(html.slice(i + 20, j)));
  } catch {
    return fail('search unavailable', 502);
  }
  const res = new Response(JSON.stringify({ items }), {
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' },
  });
  if (items.length) await cache.put(cacheKey, res.clone());
  return res;
}

// Drive time for the location card: OpenStreetMap's free route planner (OSRM), boiled down to minutes and
// kilometres. Points are rounded to about 100 m (so nobody's exact spot is kept), and the answer is cached
// for an hour.
async function driveTime(req) {
  const u = new URL(req.url);
  const pt = (k) => (u.searchParams.get(k) || '').split(',').map(Number);
  const [a1, a2] = pt('from');
  const [b1, b2] = pt('to');
  const ok = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if (!ok(a1, a2) || !ok(b1, b2)) return fail('bad points');
  const r3 = (x) => x.toFixed(3);
  const key = new Request(`https://cache.sweetnest/route/${r3(a1)},${r3(a2)};${r3(b1)},${r3(b2)}`);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { ...CORS, 'Content-Type': 'application/json' } });
  const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${r3(a2)},${r3(a1)};${r3(b2)},${r3(b1)}?overview=false`, {
    headers: { 'User-Agent': 'SweetNest/1.0 (https://seth-mawunya.github.io/love/)' },
  });
  if (!res.ok && res.status !== 400) return fail('route planner busy', 502);
  const d = await res.json().catch(() => null);
  const route = d?.code === 'Ok' ? d.routes?.[0] : null;
  const out = json(route ? { min: Math.round(route.duration / 60), km: Math.round(route.distance / 100) / 10 } : { none: true });
  const keep = out.clone();
  keep.headers.set('Cache-Control', 'public, max-age=3600');
  await cache.put(key, keep);
  return out;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const parts = new URL(req.url).pathname.split('/').filter(Boolean);
    if (!parts.length) return json({ ok: true, app: 'sweetnest-box', later: true });
    if (parts[0] === 'yt' && req.method === 'GET') return songSearch(req);
    if (parts[0] === 'route' && req.method === 'GET') return driveTime(req);
    if (parts[0] !== 'n' || !NEST_RE.test(parts[1] || '')) return fail('not found', 404);
    try {
      return await env.NEST.get(env.NEST.idFromName(parts[1])).fetch(req);
    } catch (e) {
      return fail('server busy, try again', 503);
    }
  },
};

export class Nest extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS mail (id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, body TEXT NOT NULL, ts INTEGER NOT NULL)'
    );
    this.sql.exec('CREATE INDEX IF NOT EXISTS mail_role ON mail (role, id)');
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS blob (id TEXT NOT NULL, part INTEGER NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (id, part))'
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS sub (endpoint TEXT PRIMARY KEY, role TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, ts INTEGER NOT NULL)'
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS bstate (role TEXT NOT NULL, v TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (role, v, part))'
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS bmedia (id TEXT NOT NULL, part INTEGER NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (id, part))'
    );
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS bmanifest (role TEXT PRIMARY KEY, v TEXT NOT NULL, n INTEGER NOT NULL, size INTEGER NOT NULL, ids TEXT NOT NULL, ts INTEGER NOT NULL)'
    );
    // "Send later": mail the server holds, still locked with the nest code, until its moment.
    // When the moment comes it lands in `mail` like any delivery (so pick-up cursors keep working)
    // and a notification goes out. That notification never says what's in the message.
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS later (id TEXT PRIMARY KEY, role TEXT NOT NULL, body TEXT NOT NULL, note TEXT NOT NULL, at INTEGER NOT NULL, ts INTEGER NOT NULL)'
    );
    // Keep-alive pings are answered without waking the object up.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(req) {
    const url = new URL(req.url);
    const [, , , kind, a = '', b = ''] = url.pathname.split('/'); // /n/<nest>/<kind>/<a>/<b>
    const m = req.method;
    try {
      if (kind === 'live' && ROLE_RE.test(a)) return this.live(req, a, +url.searchParams.get('after') || 0);
      if (kind === 'mail' && ROLE_RE.test(a)) {
        if (m === 'POST') return this.postMail(a, await req.text());
        if (m === 'GET') return json({ mail: this.waiting(a, +url.searchParams.get('after') || 0) });
      }
      if (kind === 'later' && ROLE_RE.test(a) && ID_RE.test(b)) {
        if (m === 'POST') return this.holdMail(a, b, await req.json().catch(() => null));
        if (m === 'DELETE') return this.releaseMail(a, b);
      }
      if (kind === 'done' && ROLE_RE.test(a) && m === 'POST') {
        this.sql.exec('DELETE FROM mail WHERE role = ? AND id <= ?', a, +url.searchParams.get('upto') || 0);
        return json({ ok: true });
      }
      if (kind === 'blob' && ID_RE.test(a)) {
        if (m === 'PUT') return this.putBlob(a, +b, +url.searchParams.get('n'), await req.text());
        if (m === 'GET') return this.getBlob(a);
      }
      if (kind === 'sub' && ROLE_RE.test(a)) {
        const s = await req.json().catch(() => null);
        if (m === 'POST') return this.saveSub(a, s);
        if (m === 'DELETE') {
          if (s?.endpoint) this.sql.exec('DELETE FROM sub WHERE endpoint = ?', String(s.endpoint));
          return json({ ok: true });
        }
      }
      if (kind === 'notify' && ROLE_RE.test(a) && m === 'POST') return this.notify(a, await req.json().catch(() => null));
      // Backups: /bstate/<role>/<part>?v=&n= (PUT a piece), /bstate/<role> (GET the whole thing),
      // /bdone/<role> (POST: this version is complete), /binfo (GET: both backups' dates and sizes),
      // /bmedia/<id>/<part>?n= (PUT) and /bmedia/<id> (GET), /bhave (POST ids: which photos are already kept).
      if (kind === 'bstate' && ROLE_RE.test(a)) {
        if (m === 'PUT') return this.putBackupPart(a, url.searchParams.get('v'), +b, await req.text());
        if (m === 'GET') return this.getBackup(a);
      }
      if (kind === 'bdone' && ROLE_RE.test(a) && m === 'POST') return this.backupDone(a, await req.json().catch(() => null));
      if (kind === 'binfo' && m === 'GET') {
        const rows = this.sql.exec('SELECT role, size, ts FROM bmanifest').toArray();
        return json(Object.fromEntries(rows.map((r) => [r.role, { size: r.size, ts: r.ts }])));
      }
      if (kind === 'bmedia' && ID_RE.test(a)) {
        if (m === 'PUT') return this.putBackupMedia(a, +b, +url.searchParams.get('n'), await req.text());
        if (m === 'GET') return this.getBackupMedia(a);
      }
      if (kind === 'bhave' && m === 'POST') {
        const ids = ((await req.json().catch(() => null))?.ids || []).filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(0, 5000);
        const have = new Set(this.sql.exec('SELECT DISTINCT id FROM bmedia').toArray().map((r) => r.id));
        return json({ have: ids.filter((x) => have.has(x)) });
      }
      return fail('not found', 404);
    } catch (e) {
      return fail(String(e?.message || e), 500);
    }
  }

  /* ---------- mail ---------- */

  waiting(role, after, limit = 200) {
    return this.sql
      .exec('SELECT id, body FROM mail WHERE role = ? AND id > ? ORDER BY id LIMIT ?', role, after, limit)
      .toArray();
  }

  postMail(to, body) {
    if (!body || body.length > MAX_MAIL) return fail('too big', 413);
    const id = this.putMail(to, body);
    this.tidyLater();
    return json({ id });
  }

  putMail(to, body) {
    const now = Date.now();
    this.sql.exec('INSERT INTO mail (role, body, ts) VALUES (?, ?, ?)', to, body, now);
    const id = this.sql.exec('SELECT last_insert_rowid() AS id').one().id;
    // Don't let a forgotten phone pile up mail forever.
    this.sql.exec(
      'DELETE FROM mail WHERE role = ? AND id <= (SELECT id FROM mail WHERE role = ? ORDER BY id DESC LIMIT 1 OFFSET ?)',
      to, to, MAX_WAITING
    );
    const out = JSON.stringify({ mail: [{ id, body }] });
    for (const ws of this.ctx.getWebSockets(to)) {
      try { ws.send(out); } catch { /* it reconnects and picks it up */ }
    }
    return id;
  }

  /* ---------- send later ---------- */

  // Holds a locked message until `at`. Sending the same id again replaces it (a changed message).
  async holdMail(to, id, d) {
    const at = Math.round(+d?.at);
    const body = d?.body;
    const now = Date.now();
    if (!(at > 0) || at > now + LATER_AHEAD_MS) return fail('bad time');
    if (typeof body !== 'string' || !body || body.length > MAX_MAIL) return fail('too big', 413);
    const others = this.sql.exec('SELECT COUNT(*) AS n FROM later WHERE role = ? AND id != ?', to, id).one().n;
    if (others >= MAX_LATER) return fail('too many waiting', 429);
    const note = d.note && typeof d.note.title === 'string' ? JSON.stringify(d.note).slice(0, 2000) : '';
    this.sql.exec('INSERT OR REPLACE INTO later (id, role, body, note, at, ts) VALUES (?, ?, ?, ?, ?, ?)', id, to, body, note, at, now);
    await this.wakeBy(at);
    return json({ ok: true });
  }

  // Taken back before its moment. gone: false means it had already been delivered (or was never here).
  releaseMail(to, id) {
    const had = this.sql.exec('SELECT COUNT(*) AS n FROM later WHERE id = ? AND role = ?', id, to).one().n;
    this.sql.exec('DELETE FROM later WHERE id = ? AND role = ?', id, to);
    return json({ gone: had > 0 });
  }

  // The app is on their screen if its line pinged us in the last moments: no notification needed then.
  onScreen(role) {
    const now = Date.now();
    return this.ctx.getWebSockets(role).some((ws) => now - (+this.ctx.getWebSocketAutoResponseTimestamp(ws) || 0) < 40000);
  }

  async deliverDue() {
    const due = this.sql.exec('SELECT id, role, body, note FROM later WHERE at <= ? ORDER BY at', Date.now()).toArray();
    const notes = [];
    for (const x of due) {
      this.putMail(x.role, x.body);
      this.sql.exec('DELETE FROM later WHERE id = ?', x.id);
      if (x.note && !this.onScreen(x.role)) notes.push([x.role, x.note]);
    }
    for (const [role, note] of notes) {
      try { await this.notify(role, JSON.parse(note)); } catch { /* the message itself is already there */ }
    }
  }

  // While the app is open it listens here: first everything waiting, then new mail the moment it lands.
  live(req, role, after) {
    if (req.headers.get('Upgrade') !== 'websocket') return fail('websocket expected', 426);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [role]);
    let rows = this.waiting(role, after);
    while (rows.length) {
      server.send(JSON.stringify({ mail: rows }));
      rows = rows.length === 200 ? this.waiting(role, rows[rows.length - 1].id) : [];
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage() { /* phones only listen */ }

  webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* already closed */ }
  }

  /* ---------- photos and voice notes ---------- */

  putBlob(id, part, n, data) {
    if (!(n >= 1 && n <= MAX_PARTS && part >= 0 && part < n)) return fail('bad piece');
    if (!data || data.length > MAX_PART) return fail('too big', 413);
    this.sql.exec('INSERT OR REPLACE INTO blob (id, part, n, data, ts) VALUES (?, ?, ?, ?, ?)', id, part, n, data, Date.now());
    this.tidyLater();
    return json({ ok: true });
  }

  getBlob(id) {
    const rows = this.sql.exec('SELECT part, n, data FROM blob WHERE id = ? ORDER BY part', id).toArray();
    if (!rows.length || rows.length !== rows[0].n) return fail('not here (yet)', 404);
    return text(rows.map((r) => r.data).join(''));
  }

  /* ---------- backups ---------- */

  putBackupPart(role, v, part, data) {
    if (!VER_RE.test(v || '') || !(part >= 0 && part < MAX_BACKUP_PARTS)) return fail('bad piece');
    if (!data || data.length > MAX_PART) return fail('too big', 413);
    this.sql.exec('INSERT OR REPLACE INTO bstate (role, v, part, data) VALUES (?, ?, ?, ?)', role, v, part, data);
    return json({ ok: true });
  }

  // All pieces are up: this becomes the backup, the old one goes, and so do photos neither backup uses.
  backupDone(role, d) {
    const v = String(d?.v || '');
    const n = +d?.n;
    if (!VER_RE.test(v) || !(n >= 1 && n <= MAX_BACKUP_PARTS)) return fail('bad backup');
    const got = this.sql.exec('SELECT COUNT(*) AS c, COALESCE(SUM(LENGTH(data)), 0) AS size FROM bstate WHERE role = ? AND v = ? AND part < ?', role, v, n).one();
    if (got.c !== n) return fail('pieces missing', 409);
    const ids = (Array.isArray(d.ids) ? d.ids : []).filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(0, 5000);
    this.sql.exec(
      'INSERT OR REPLACE INTO bmanifest (role, v, n, size, ids, ts) VALUES (?, ?, ?, ?, ?, ?)',
      role, v, n, got.size, JSON.stringify(ids), Date.now()
    );
    this.sql.exec('DELETE FROM bstate WHERE role = ? AND (v != ? OR part >= ?)', role, v, n);
    this.sql.exec('DELETE FROM bmedia WHERE id NOT IN (SELECT j.value FROM bmanifest, json_each(bmanifest.ids) AS j)');
    return json({ ok: true, size: got.size });
  }

  getBackup(role) {
    const man = this.sql.exec('SELECT v, n, ts FROM bmanifest WHERE role = ?', role).toArray()[0];
    if (!man) return fail('no backup', 404);
    const rows = this.sql.exec('SELECT data FROM bstate WHERE role = ? AND v = ? ORDER BY part', role, man.v).toArray();
    if (rows.length !== man.n) return fail('backup incomplete', 409);
    return text(rows.map((r) => r.data).join(''));
  }

  putBackupMedia(id, part, n, data) {
    if (!(n >= 1 && n <= MAX_PARTS && part >= 0 && part < n)) return fail('bad piece');
    if (!data || data.length > MAX_PART) return fail('too big', 413);
    this.sql.exec('INSERT OR REPLACE INTO bmedia (id, part, n, data, ts) VALUES (?, ?, ?, ?, ?)', id, part, n, data, Date.now());
    return json({ ok: true });
  }

  getBackupMedia(id) {
    const rows = this.sql.exec('SELECT part, n, data FROM bmedia WHERE id = ? ORDER BY part', id).toArray();
    if (!rows.length || rows.length !== rows[0].n) return fail('not here', 404);
    return text(rows.map((r) => r.data).join(''));
  }

  /* ---------- notifications ---------- */

  saveSub(role, s) {
    const endpoint = String(s?.endpoint || '');
    const p256dh = String(s?.keys?.p256dh || '');
    const auth = String(s?.keys?.auth || '');
    if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) return fail('bad subscription');
    this.sql.exec(
      'INSERT OR REPLACE INTO sub (endpoint, role, p256dh, auth, ts) VALUES (?, ?, ?, ?, ?)',
      endpoint, role, p256dh, auth, Date.now()
    );
    // A phone keeps at most 5 addresses per person (old ones expire).
    this.sql.exec(
      'DELETE FROM sub WHERE role = ? AND endpoint NOT IN (SELECT endpoint FROM sub WHERE role = ? ORDER BY ts DESC LIMIT 5)',
      role, role
    );
    return json({ ok: true });
  }

  async notify(to, d) {
    if (!d || typeof d.title !== 'string') return fail('bad notification');
    const note = {
      title: d.title.slice(0, 120),
      body: String(d.body || '').slice(0, 400),
      path: /^#\/[\w/-]*$/.test(d.path || '') ? d.path : '#/home',
      tag: String(d.tag || 'sweetnest').slice(0, 40),
    };
    const subs = this.sql.exec('SELECT endpoint, p256dh, auth FROM sub WHERE role = ?', to).toArray();
    let sent = 0;
    const errors = [];
    await Promise.all(
      subs.map(async (s) => {
        try {
          const status = await sendPush(s, note, this.env);
          if (status === 404 || status === 410) this.sql.exec('DELETE FROM sub WHERE endpoint = ?', s.endpoint);
          else if (status >= 200 && status < 300) sent++;
          else errors.push(status);
        } catch (e) {
          errors.push(String(e?.message || e));
        }
      })
    );
    return json({ sent, phones: subs.length, errors });
  }

  /* ---------- tidying ---------- */

  // One alarm does both jobs: the next "Send later" moment and the daily tidy. It rings at the earlier one.
  async wakeBy(at) {
    const set = await this.ctx.storage.getAlarm();
    if (set == null || set > at) await this.ctx.storage.setAlarm(Math.max(at, Date.now()));
  }

  tidyLater() {
    return this.wakeBy(Date.now() + DAY_MS);
  }

  async alarm() {
    await this.deliverDue();
    const old = Date.now() - KEEP_MS;
    this.sql.exec('DELETE FROM mail WHERE ts < ?', old);
    this.sql.exec('DELETE FROM blob WHERE ts < ?', old);
    const left = this.sql.exec('SELECT (SELECT COUNT(*) FROM mail) + (SELECT COUNT(*) FROM blob) AS n').one().n;
    if (left) await this.wakeBy(Date.now() + DAY_MS);
    const next = this.sql.exec('SELECT MIN(at) AS at FROM later').one().at;
    if (next != null) await this.wakeBy(next);
  }
}
