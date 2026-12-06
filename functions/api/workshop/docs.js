// Shared workshop data, scoped to the code's "space".
//   GET    /api/workshop/docs?code=&collection=        -> [{ id, ...data }]
//   POST   /api/workshop/docs  { code, collection, id, data }
//   DELETE /api/workshop/docs?code=&collection=&id=
import { json, fail, sb, getCode, validId, validCollection, docTooBig } from '../../../lib/workshop.js';

async function guard(env, code, collection) {
  if (!validCollection(collection)) return { res: fail(400, 'Unknown collection') };
  const row = await getCode(env, code).catch(() => undefined);
  if (row === undefined) return { res: fail(500, 'Database unavailable') };
  if (!row) return { res: fail(403, 'Unknown or expired code') };
  return { row };
}

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const collection = q.get('collection');
  const { row, res } = await guard(env, q.get('code'), collection);
  if (res) return res;
  const r = await sb(env,
    `workshop_docs?space=eq.${encodeURIComponent(row.space)}&collection=eq.${collection}&select=doc_id,data&order=updated_at.asc&limit=500`);
  if (!r.ok) return fail(500, 'Read failed');
  const rows = await r.json();
  return json(rows.map(d => ({ ...d.data, id: d.doc_id })));
}

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => null);
  if (!body) return fail(400, 'Bad JSON');
  const { code, collection, id, data } = body;
  const { row, res } = await guard(env, code, collection);
  if (res) return res;
  if (!validId(id)) return fail(400, 'Bad id');
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(400, 'Bad data');
  if (docTooBig(data)) return fail(413, 'Too large');
  const r = await sb(env, 'workshop_docs?on_conflict=space,collection,doc_id', {
    method: 'POST',
    headers: { prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ space: row.space, collection, doc_id: id, data, updated_at: new Date().toISOString() }),
  });
  if (!r.ok) return fail(500, 'Write failed');
  return json({ ok: true });
}

export async function onRequestDelete({ request, env }) {
  const q = new URL(request.url).searchParams;
  const collection = q.get('collection');
  const id = q.get('id');
  const { row, res } = await guard(env, q.get('code'), collection);
  if (res) return res;
  if (!validId(id)) return fail(400, 'Bad id');
  const r = await sb(env,
    `workshop_docs?space=eq.${encodeURIComponent(row.space)}&collection=eq.${collection}&doc_id=eq.${encodeURIComponent(id)}`,
    { method: 'DELETE' });
  if (!r.ok) return fail(500, 'Delete failed');
  return json({ ok: true });
}
