// POST /api/workshop/ai  { code, prompt }  ->  { result }   (result is parsed JSON)
// The Anthropic key stays here. Each call spends one unit of the code's AI allowance.
import { json, fail, sb, getCode } from '../../../lib/workshop.js';

const MAX_PROMPT = 15000;
const SYSTEM =
  'You support a facilitated leadership workshop on strategy (value curves, ERRC, benchmarking, SWOT/TOWS, objectives). ' +
  'Answer only with valid JSON matching the format the user asks for. No prose before or after, no code fences.';

function parseJson(text) {
  const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(t) } catch (e) {}
  const start = t.search(/[\[{]/);
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error('not json');
}

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.prompt !== 'string') return fail(400, 'Bad request');
  if (body.prompt.length > MAX_PROMPT) return fail(413, 'Prompt too long');

  const row = await getCode(env, body.code).catch(() => undefined);
  if (row === undefined) return fail(500, 'Database unavailable');
  if (!row) return fail(403, 'Unknown or expired code');

  const take = await sb(env, 'rpc/workshop_take_ai_call', { method: 'POST', body: JSON.stringify({ p_code: row.code }) });
  if (!take.ok) return fail(500, 'Database unavailable');
  if ((await take.json()) !== true) return fail(429, 'AI allowance for this code is used up');

  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      max_tokens: 2500,
      system: SYSTEM,
      messages: [{ role: 'user', content: body.prompt }],
    }),
  });
  if (r.status === 429) return fail(429, 'AI is busy, try again in a minute');
  if (!r.ok) return fail(502, 'AI request failed');
  const msg = await r.json();
  const text = (msg.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  try {
    return json({ result: parseJson(text) });
  } catch (e) {
    return fail(502, 'AI answer was not readable, try again');
  }
}
