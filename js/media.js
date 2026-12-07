// Photos and voice notes: kept on this phone in IndexedDB, sent phone-to-phone in small pieces.
const DB_NAME = 'sweetnest-media';
const STORE = 'media';
const CHUNK = 16000;
const MAX_CHUNKS = 400; // about 6 MB of text

const mem = new Map();
const incoming = new Map();
let dbPromise = null;

function db() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(mode, fn) {
  return db().then(
    (d) =>
      new Promise((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(req.result);
        t.onerror = () => reject(t.error);
      })
  );
}

export const has = (id) => mem.has(id);

export async function put(id, data) {
  mem.set(id, data);
  try { await tx('readwrite', (s) => s.put(data, id)); } catch { /* storage blocked: keep in memory */ }
}

export async function get(id) {
  if (mem.has(id)) return mem.get(id);
  try {
    const v = await tx('readonly', (s) => s.get(id));
    if (v) mem.set(id, v);
    return v || null;
  } catch {
    return null;
  }
}

export async function remove(id) {
  mem.delete(id);
  try { await tx('readwrite', (s) => s.delete(id)); } catch { /* ignore */ }
}

export function sendPieces(send, id, data) {
  const n = Math.ceil(data.length / CHUNK);
  for (let i = 0; i < n; i++) send({ t: 'mchunk', id, i, n, d: data.slice(i * CHUNK, (i + 1) * CHUNK) });
}

// Collects pieces; calls done(id) once a whole photo or voice note has arrived.
export function onPiece(p, done) {
  if (typeof p.id !== 'string' || typeof p.d !== 'string') return;
  const n = +p.n;
  const i = +p.i;
  if (!(n > 0 && n <= MAX_CHUNKS && i >= 0 && i < n)) return;
  if (mem.has(p.id)) return;
  const e = incoming.get(p.id) || { n, parts: new Array(n), got: 0 };
  if (!e.parts[i]) {
    e.parts[i] = p.d;
    e.got++;
  }
  incoming.set(p.id, e);
  if (e.got === e.n) {
    incoming.delete(p.id);
    const data = e.parts.join('');
    if (!/^data:(image|audio)\//.test(data)) return;
    put(p.id, data);
    done(p.id);
  }
}

export function dropPartial() {
  incoming.clear();
}

/* ---------- making media ---------- */

export async function compressPhoto(file, max = 1280, quality = 0.72) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That file isn’t a photo I can read'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

// Records from the microphone. mp4 first, because it plays on both iPhone and Android.
export async function startRecording(maxMs = 60000) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('Voice notes aren’t supported in this browser');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
  const parts = [];
  const started = Date.now();
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.start();
  const limit = setTimeout(() => rec.state === 'recording' && rec.stop(), maxMs);

  const finish = (keep) =>
    new Promise((resolve) => {
      clearTimeout(limit);
      const done = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (!keep || !parts.length) return resolve(null);
        const blob = new Blob(parts, { type: rec.mimeType || type || 'audio/webm' });
        resolve({ data: await blobToDataUrl(blob), dur: Math.round((Date.now() - started) / 1000) });
      };
      if (rec.state === 'inactive') done();
      else {
        rec.onstop = done;
        rec.stop();
      }
    });

  return { started, stop: () => finish(true), cancel: () => finish(false) };
}
