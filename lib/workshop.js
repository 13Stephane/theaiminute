// Shared helpers for /api/workshop/* (Cloudflare Pages Functions).
// Talks to Supabase over its REST API with the service-role key, which never leaves the server.

export const COLLECTIONS = ['scores', 'advice', 'errc', 'config', 'peers', 'notes', 'route', 'objectives', 'debrief'];
export const TOOLS = ['value-curve', 'benchmark'];
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const CODE_RE = /^[A-Z0-9]{4,12}$/;
const MAX_DOC_BYTES = 20000;

// Claude Sonnet 5.5, USD per million tokens. Cost is rounded to the micro-dollar.
const PRICE_PER_MTOK = { input: 2, output: 10 };
export const costUsd = (inTok, outTok) =>
  Math.round(inTok * PRICE_PER_MTOK.input + outTok * PRICE_PER_MTOK.output) / 1e6;

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export const fail = (status, error) => json({ error }, status);

export function sb(env, path, init = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
  });
}

export const cleanCode = c => (c || '').toString().trim().toUpperCase();
export const validId = id => typeof id === 'string' && ID_RE.test(id);
export const validCollection = c => COLLECTIONS.includes(c);
export const docTooBig = data => JSON.stringify(data).length > MAX_DOC_BYTES;

// Returns the code row if it exists, is active and has not expired; otherwise null.
export async function getCode(env, raw) {
  const code = cleanCode(raw);
  if (!CODE_RE.test(code)) return null;
  const r = await sb(env, `workshop_codes?code=eq.${code}&select=*`);
  if (!r.ok) throw new Error('db');
  const [row] = await r.json();
  if (!row || !row.active || new Date(row.expires_at) <= new Date()) return null;
  return row;
}

// Admin endpoints: Authorization: Bearer <ADMIN_TOKEN>
export function isAdmin(request, env) {
  const h = request.headers.get('authorization') || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const expected = env.ADMIN_TOKEN || '';
  if (!expected || token.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < token.length; i++) diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// Six characters, no look-alikes (no 0/O, 1/I/L).
export function newCode(len = 6) {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, b => abc[b % abc.length]).join('');
}
