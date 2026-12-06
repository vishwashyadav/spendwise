// Event members. Admins add people who already have a Spendwise account, by email.
// POST { email, role }   PATCH { userId, role }   DELETE ?user=ID (admins, or anyone removing themselves)
import { json, loadEventAccess, readBody, now, auditStatement } from '../_events.js';
import { EVENT_ROLES } from '../../../../src/lib/events.js';

const MAX_MEMBERS = 200;

export async function onRequestPost({ request, env, params }) {
  const { event, user, response } = await loadEventAccess(request, env, params.id, 'admin'); if (response) return response;
  const { body, response: bad } = await readBody(request); if (bad) return bad;
  const role = EVENT_ROLES.includes(body.role) ? body.role : 'viewer';
  const email = String(body.email || '').trim().toLowerCase();
  if (!email) return json({ error: 'Enter their email.' }, 400);
  const target = await env.DB.prepare('SELECT id, name, email FROM users WHERE email = ?').bind(email).first();
  if (!target) return json({ error: 'No Spendwise account uses that email. Ask them to sign up first, or share the public read-only link instead.' }, 404);
  const already = await env.DB.prepare('SELECT role FROM event_members WHERE event_id = ? AND user_id = ?').bind(event.id, target.id).first();
  if (already) return json({ error: (target.name || target.email) + ' is already in this event.' }, 409);
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM event_members WHERE event_id = ?').bind(event.id).first();
  if (n >= MAX_MEMBERS) return json({ error: `An event can have up to ${MAX_MEMBERS} members.` }, 409);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO event_members (event_id, user_id, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(event.id, target.id, role, user.id, now()),
    auditStatement(env.DB, event.id, user, 'Added member', `${target.name || target.email} as ${role}`)
  ]);
  return json({ ok: true, member: { userId: target.id, name: target.name, email: target.email, role } }, 201);
}

export async function onRequestPatch({ request, env, params }) {
  const { event, user, response } = await loadEventAccess(request, env, params.id, 'admin'); if (response) return response;
  const { body, response: bad } = await readBody(request); if (bad) return bad;
  if (!EVENT_ROLES.includes(body.role)) return json({ error: 'Invalid role.' }, 400);
  const userId = String(body.userId || '');
  if (userId === event.created_by) return json({ error: 'The event creator is always an admin.' }, 400);
  const target = await env.DB.prepare('SELECT u.name, u.email FROM event_members m JOIN users u ON u.id = m.user_id WHERE m.event_id = ? AND m.user_id = ?').bind(event.id, userId).first();
  if (!target) return json({ error: 'Member not found.' }, 404);
  await env.DB.batch([
    env.DB.prepare('UPDATE event_members SET role = ? WHERE event_id = ? AND user_id = ?').bind(body.role, event.id, userId),
    auditStatement(env.DB, event.id, user, 'Changed role', `${target.name || target.email} → ${body.role}`)
  ]);
  return json({ ok: true });
}

export async function onRequestDelete({ request, env, params }) {
  const { event, user, role, response } = await loadEventAccess(request, env, params.id, 'viewer'); if (response) return response;
  const userId = new URL(request.url).searchParams.get('user') || '';
  if (userId !== user.id && role !== 'admin') return json({ error: 'Only event admins can remove people.' }, 403);
  if (userId === event.created_by) return json({ error: 'The event creator can’t be removed. Delete the event instead.' }, 400);
  const target = await env.DB.prepare('SELECT u.name, u.email FROM event_members m JOIN users u ON u.id = m.user_id WHERE m.event_id = ? AND m.user_id = ?').bind(event.id, userId).first();
  if (!target) return json({ error: 'Member not found.' }, 404);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM event_members WHERE event_id = ? AND user_id = ?').bind(event.id, userId),
    auditStatement(env.DB, event.id, user, userId === user.id ? 'Left event' : 'Removed member', target.name || target.email)
  ]);
  return json({ ok: true });
}
