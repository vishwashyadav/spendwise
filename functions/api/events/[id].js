// GET /api/events/:id (any member), PATCH (admins), DELETE (creator only).
import { json, loadEventAccess, readBody, now, newId, auditStatement, eventDetail, newShareToken } from './_events.js';

export async function onRequestGet({ request, env, params }) {
  const { event, role, isOwner, user, response } = await loadEventAccess(request, env, params.id, 'viewer'); if (response) return response;
  const detail = await eventDetail(env.DB, event, role === 'admin' ? 'admin' : 'member');
  return json({ ...detail, myRole: role, isOwner, me: user.id, shareToken: role === 'admin' ? event.share_token || null : undefined });
}

const date = v => v === '' || v === null ? null : /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : undefined;

export async function onRequestPatch({ request, env, params }) {
  const { event, user, response } = await loadEventAccess(request, env, params.id, 'admin'); if (response) return response;
  const { body, response: bad } = await readBody(request); if (bad) return bad;
  const db = env.DB, sets = [], values = [], statements = [], notes = [];

  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 80);
    if (!name) return json({ error: 'Give the event a name.' }, 400);
    sets.push('name = ?'); values.push(name); notes.push('name');
  }
  if (body.kind !== undefined) { sets.push('kind = ?'); values.push(String(body.kind).slice(0, 40) || null); }
  if (body.description !== undefined) { sets.push('description = ?'); values.push(String(body.description).trim().slice(0, 500) || null); notes.push('description'); }
  for (const [key, col] of [['startDate', 'start_date'], ['endDate', 'end_date']]) {
    if (body[key] === undefined) continue;
    const v = date(body[key]); if (v === undefined) return json({ error: 'Enter a valid date.' }, 400);
    sets.push(col + ' = ?'); values.push(v); notes.push('dates');
  }
  if (body.budget !== undefined) {
    const b = body.budget === '' || body.budget === null ? null : Number(body.budget);
    if (b !== null && !(b >= 0)) return json({ error: 'Enter a valid budget.' }, 400);
    sets.push('budget = ?'); values.push(b === null ? null : Math.round(b * 100) / 100); notes.push('budget');
  }
  if (body.status !== undefined) {
    if (!['active', 'closed'].includes(body.status)) return json({ error: 'Invalid status.' }, 400);
    sets.push('status = ?'); values.push(body.status);
    statements.push(auditStatement(db, event.id, user, body.status === 'closed' ? 'Closed event' : 'Reopened event'));
  }
  let shareToken = event.share_token;
  if (body.share !== undefined) {
    shareToken = body.share === true || body.share === 'rotate' ? (body.share === 'rotate' || !event.share_token ? newShareToken() : event.share_token) : null;
    sets.push('share_token = ?'); values.push(shareToken);
    statements.push(auditStatement(db, event.id, user, shareToken ? (body.share === 'rotate' ? 'Changed public link' : 'Turned on public link') : 'Turned off public link'));
  }
  if (Array.isArray(body.budgetLines)) {
    if (body.budgetLines.length > 60) return json({ error: 'Too many budget lines.' }, 400);
    const lines = [];
    for (const l of body.budgetLines) {
      const category = String(l?.category || '').trim().slice(0, 60), amount = Number(l?.amount);
      if (!category && !amount) continue;
      if (!category) return json({ error: 'Each budget line needs a category.' }, 400);
      if (!(amount >= 0) || amount > 1e9) return json({ error: 'Enter a valid amount for ' + category + '.' }, 400);
      lines.push([category, Math.round(amount * 100) / 100]);
    }
    statements.push(db.prepare('DELETE FROM event_budget_lines WHERE event_id = ?').bind(event.id));
    for (const [category, amount] of lines) statements.push(db.prepare('INSERT INTO event_budget_lines (event_id, id, category, amount) VALUES (?, ?, ?, ?)').bind(event.id, newId(), category, amount));
    notes.push('budget plan');
  }
  sets.push('updated_at = ?'); values.push(now());
  if (notes.length) statements.push(auditStatement(db, event.id, user, 'Updated event', 'Changed ' + [...new Set(notes)].join(', ')));
  await db.batch([db.prepare(`UPDATE events SET ${sets.join(', ')} WHERE id = ?`).bind(...values, event.id), ...statements]);
  return json({ ok: true, shareToken });
}

export async function onRequestDelete({ request, env, params }) {
  const { event, response } = await loadEventAccess(request, env, params.id, 'owner'); if (response) return response;
  await env.DB.batch(['event_entries', 'event_budget_lines', 'event_members', 'event_audit', 'events'].map(t =>
    env.DB.prepare(`DELETE FROM ${t} WHERE ${t === 'events' ? 'id' : 'event_id'} = ?`).bind(event.id)));
  return json({ ok: true });
}
