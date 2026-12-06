// Admin only (Authorization: Bearer <ADMIN_TOKEN>).
//   GET   /api/workshop/codes                    -> list of codes
//   POST  /api/workshop/codes  { label, space, tools, days, max_ai_calls }  -> new code row
//   PATCH /api/workshop/codes  { code, active?, max_ai_calls?, days? }      -> updated row
import { json, fail, sb, isAdmin, newCode, cleanCode, TOOLS } from '../../../lib/workshop.js';

const SPACE_RE = /^[a-z0-9-]{2,60}$/;

export async function onRequest({ request, env }) {
  if (!isAdmin(request, env)) return fail(401, 'Admin token required');
  const m = request.method;

  if (m === 'GET') {
    const r = await sb(env, 'workshop_codes?select=*&order=created_at.desc&limit=200');
    return r.ok ? json(await r.json()) : fail(500, 'Read failed');
  }

  const body = await request.json().catch(() => null);
  if (!body) return fail(400, 'Bad JSON');

  if (m === 'POST') {
    const space = (body.space || '').toString().trim().toLowerCase();
    if (!SPACE_RE.test(space)) return fail(400, 'Space: 2–60 lowercase letters, digits or dashes');
    const tools = (Array.isArray(body.tools) ? body.tools : TOOLS).filter(t => TOOLS.includes(t));
    if (!tools.length) return fail(400, 'Pick at least one tool');
    const days = Math.min(Math.max(parseInt(body.days, 10) || 30, 1), 365);
    const maxAi = Math.min(Math.max(parseInt(body.max_ai_calls, 10) || 0, 0), 1000);
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = {
        code: newCode(),
        label: (body.label || '').toString().slice(0, 80),
        space, tools, max_ai_calls: maxAi,
        expires_at: new Date(Date.now() + days * 864e5).toISOString(),
      };
      const r = await sb(env, 'workshop_codes', {
        method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify(row),
      });
      if (r.ok) return json((await r.json())[0], 201);
      if (r.status !== 409) return fail(500, 'Create failed');
    }
    return fail(500, 'Could not find a free code');
  }

  if (m === 'PATCH') {
    const code = cleanCode(body.code);
    const patch = {};
    if (typeof body.active === 'boolean') patch.active = body.active;
    if (body.max_ai_calls != null) patch.max_ai_calls = Math.min(Math.max(parseInt(body.max_ai_calls, 10) || 0, 0), 1000);
    if (body.days != null) patch.expires_at = new Date(Date.now() + Math.min(Math.max(parseInt(body.days, 10) || 1, 1), 365) * 864e5).toISOString();
    if (!Object.keys(patch).length) return fail(400, 'Nothing to change');
    const r = await sb(env, `workshop_codes?code=eq.${code}`, {
      method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify(patch),
    });
    const rows = r.ok ? await r.json() : [];
    return rows[0] ? json(rows[0]) : fail(404, 'No such code');
  }

  return fail(405, 'Method not allowed');
}
