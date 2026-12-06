// Admin only. POST /api/workshop/seed  { space, docs: [{ collection, id, data }], overwrite? }
// Loads starter content (factors, peers, SWOT notes) into a space. Existing docs are kept unless overwrite is true.
import { json, fail, sb, isAdmin, validId, validCollection, docTooBig } from '../../../lib/workshop.js';

export async function onRequestPost({ request, env }) {
  if (!isAdmin(request, env)) return fail(401, 'Admin token required');
  const body = await request.json().catch(() => null);
  const space = (body?.space || '').toString().trim().toLowerCase();
  if (!/^[a-z0-9-]{2,60}$/.test(space)) return fail(400, 'Bad space');
  const docs = Array.isArray(body?.docs) ? body.docs.slice(0, 200) : [];
  const rows = docs
    .filter(d => validCollection(d.collection) && validId(d.id) && d.data && typeof d.data === 'object' && !docTooBig(d.data))
    .map(d => ({ space, collection: d.collection, doc_id: d.id, data: d.data, updated_at: new Date().toISOString() }));
  if (!rows.length) return fail(400, 'No valid docs');
  const r = await sb(env, 'workshop_docs?on_conflict=space,collection,doc_id', {
    method: 'POST',
    headers: { prefer: `resolution=${body.overwrite ? 'merge' : 'ignore'}-duplicates,return=minimal` },
    body: JSON.stringify(rows),
  });
  if (!r.ok) return fail(500, 'Seed failed');
  return json({ ok: true, sent: rows.length });
}
