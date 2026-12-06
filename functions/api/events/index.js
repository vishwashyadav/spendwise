// GET /api/events: events the signed-in user belongs to. POST: create one (creator becomes its admin).
import { json, signedIn, readBody, now, newId, auditStatement } from './_events.js';
import { eventSummary } from '../../../src/lib/events.js';

const MAX_EVENTS_PER_USER = 50;

export async function onRequestGet({ request, env }) {
  const { user, response } = await signedIn(request, env); if (response) return response;
  const { results: events } = await env.DB.prepare(`SELECT e.*, m.role AS my_role FROM events e JOIN event_members m ON m.event_id = e.id
    WHERE m.user_id = ? ORDER BY (e.status = 'closed'), COALESCE(e.start_date, e.created_at) DESC`).bind(user.id).all();
  if (!events.length) return json({ events: [] });
  const ids = events.map(e => e.id), marks = ids.map(() => '?').join(', ');
  const [entries, lines, counts] = await env.DB.batch([
    env.DB.prepare(`SELECT event_id, type, amount, category, holder FROM event_entries WHERE event_id IN (${marks})`).bind(...ids),
    env.DB.prepare(`SELECT event_id, category, amount FROM event_budget_lines WHERE event_id IN (${marks})`).bind(...ids),
    env.DB.prepare(`SELECT event_id, COUNT(*) AS n FROM event_members WHERE event_id IN (${marks}) GROUP BY event_id`).bind(...ids)
  ]);
  const by = (rows, id) => rows.filter(r => r.event_id === id);
  return json({ events: events.map(e => {
    const s = eventSummary(by(entries.results, e.id), by(lines.results, e.id), e.budget);
    return {
      id: e.id, name: e.name, kind: e.kind || '', startDate: e.start_date || '', endDate: e.end_date || '', status: e.status,
      role: e.created_by === user.id ? 'admin' : e.my_role, isOwner: e.created_by === user.id,
      members: counts.results.find(c => c.event_id === e.id)?.n || 1,
      budget: s.budget, collected: s.collected, spent: s.spent, cashInHand: s.cashInHand
    };
  }) });
}

export async function onRequestPost({ request, env }) {
  const { user, response } = await signedIn(request, env); if (response) return response;
  const { body, response: bad } = await readBody(request); if (bad) return bad;
  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) return json({ error: 'Give the event a name.' }, 400);
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM events WHERE created_by = ?').bind(user.id).first();
  if (n >= MAX_EVENTS_PER_USER) return json({ error: 'You have reached the limit of ' + MAX_EVENTS_PER_USER + ' events. Delete an old one first.' }, 409);
  const id = newId(), at = now();
  const date = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null;
  const budget = Number(body.budget) > 0 ? Math.round(Number(body.budget) * 100) / 100 : null;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO events (id, name, kind, description, start_date, end_date, budget, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, name, String(body.kind || '').slice(0, 40) || null, String(body.description || '').trim().slice(0, 500) || null, date(body.startDate), date(body.endDate), budget, 'active', user.id, at, at),
    env.DB.prepare('INSERT INTO event_members (event_id, user_id, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(id, user.id, 'admin', user.id, at),
    auditStatement(env.DB, id, user, 'Created event', name)
  ]);
  return json({ id }, 201);
}
