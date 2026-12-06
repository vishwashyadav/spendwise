// Event entries. Admins only; the event must be open.
// POST  { entry } or { entries: [...] }  (bulk, e.g. CSV upload, max 500)
// PUT   ?entry=ID  { entry }
// DELETE ?entry=ID
import { json, loadEventAccess, readBody, requireOpen, now, newId, auditStatement, describeEntry } from '../_events.js';
import { normaliseEntry } from '../../../../src/lib/events.js';

const MAX_BULK = 500, MAX_ENTRIES = 5000;
const insert = (db, eventId, id, e, user, at) => db.prepare(`INSERT INTO event_entries (event_id, id, type, amount, date, category, party, holder, note, created_by, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(eventId, id, e.type, e.amount, e.date, e.category || null, e.party || null, e.holder || null, e.note || null, user.id, at);

export async function onRequestPost({ request, env, params }) {
  const { event, user, response } = await loadEventAccess(request, env, params.id, 'admin'); if (response) return response;
  const closed = requireOpen(event); if (closed) return closed;
  const { body, response: bad } = await readBody(request); if (bad) return bad;
  const bulk = Array.isArray(body.entries);
  const raw = bulk ? body.entries : [body.entry];
  if (!raw.length) return json({ error: 'Nothing to add.' }, 400);
  if (raw.length > MAX_BULK) return json({ error: `Upload at most ${MAX_BULK} rows at a time.` }, 413);
  const clean = [];
  for (let i = 0; i < raw.length; i++) {
    const { entry, error } = normaliseEntry(raw[i]);
    if (error) return json({ error: bulk ? `Row ${i + 1}: ${error}` : error, row: bulk ? i + 1 : undefined }, 400);
    clean.push(entry);
  }
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM event_entries WHERE event_id = ?').bind(event.id).first();
  if (n + clean.length > MAX_ENTRIES) return json({ error: `An event can hold up to ${MAX_ENTRIES} entries.` }, 409);
  const at = now(), ids = clean.map(() => newId());
  const statements = clean.map((e, i) => insert(env.DB, event.id, ids[i], e, user, at));
  statements.push(bulk ? auditStatement(env.DB, event.id, user, 'Uploaded entries', `${clean.length} rows`) : auditStatement(env.DB, event.id, user, 'Added entry', describeEntry(clean[0])));
  statements.push(env.DB.prepare('UPDATE events SET updated_at = ? WHERE id = ?').bind(at, event.id));
  for (let i = 0; i < statements.length; i += 50) await env.DB.batch(statements.slice(i, i + 50));
  return json({ ok: true, added: clean.length, ids }, 201);
}

export async function onRequestPut({ request, env, params }) {
  const { event, user, response } = await loadEventAccess(request, env, params.id, 'admin'); if (response) return response;
  const closed = requireOpen(event); if (closed) return closed;
  const id = new URL(request.url).searchParams.get('entry');
  const existing = id && await env.DB.prepare('SELECT * FROM event_entries WHERE event_id = ? AND id = ?').bind(event.id, id).first();
  if (!existing) return json({ error: 'Entry not found.' }, 404);
  const { body, response: bad } = await readBody(request); if (bad) return bad;
  const { entry: e, error } = normaliseEntry(body.entry); if (error) return json({ error }, 400);
  const at = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE event_entries SET type = ?, amount = ?, date = ?, category = ?, party = ?, holder = ?, note = ?, updated_by = ?, updated_at = ? WHERE event_id = ? AND id = ?')
      .bind(e.type, e.amount, e.date, e.category || null, e.party || null, e.holder || null, e.note || null, user.id, at, event.id, id),
    auditStatement(env.DB, event.id, user, 'Edited entry', describeEntry(existing) + '  →  ' + describeEntry(e)),
    env.DB.prepare('UPDATE events SET updated_at = ? WHERE id = ?').bind(at, event.id)
  ]);
  return json({ ok: true });
}

export async function onRequestDelete({ request, env, params }) {
  const { event, user, response } = await loadEventAccess(request, env, params.id, 'admin'); if (response) return response;
  const closed = requireOpen(event); if (closed) return closed;
  const id = new URL(request.url).searchParams.get('entry');
  const existing = id && await env.DB.prepare('SELECT * FROM event_entries WHERE event_id = ? AND id = ?').bind(event.id, id).first();
  if (!existing) return json({ error: 'Entry not found.' }, 404);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM event_entries WHERE event_id = ? AND id = ?').bind(event.id, id),
    auditStatement(env.DB, event.id, user, 'Deleted entry', describeEntry(existing)),
    env.DB.prepare('UPDATE events SET updated_at = ? WHERE id = ?').bind(now(), event.id)
  ]);
  return json({ ok: true });
}
