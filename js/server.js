// Where Sweet Nest's private mailbox server lives (a free Cloudflare Worker, see server/).
// On this computer (localhost) the app talks to a copy running locally for testing.
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
export const SERVER = LOCAL ? 'http://127.0.0.1:8787' : 'https://sweetnest-box.eth--ata--ub--ridge.workers.dev';

// Public half of the key that signs notifications. Must match VAPID_PUBLIC in server/wrangler.toml.
export const VAPID_PUBLIC = 'BEIOFqZzI5TV-iQBKqbDmLZx6dKaMxcd1KBRpNiQRxTeb8t61NqrfcN_tqkK_yT_iXWUSUzsFxiGdTdGVsdUfQA';

const enc = new TextEncoder();
const cache = {};

// Each nest gets its own address on the server, made from the secret code. The code itself never leaves the phone.
export async function nestPath(code) {
  if (!cache[code]) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('sweetnest-nest:' + code)));
    cache[code] = `${SERVER}/n/${Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  return cache[code];
}
