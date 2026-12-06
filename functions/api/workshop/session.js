// GET /api/workshop/session?code=XXXXXX&tool=value-curve
// Checks a participant's access code for one tool. Returns { label, ai }.
import { json, fail, getCode } from '../../../lib/workshop.js';

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const row = await getCode(env, url.searchParams.get('code')).catch(() => undefined);
  if (row === undefined) return fail(500, 'Database unavailable');
  if (!row) return fail(404, 'Unknown or expired code');
  const tool = url.searchParams.get('tool');
  if (tool && !row.tools.includes(tool)) return fail(403, 'This code does not open this tool');
  return json({ label: row.label, ai: row.ai_calls < row.max_ai_calls });
}
