// Shared helpers for event mode. Every route goes through loadEventAccess, which
// checks membership and role on the server; the UI hiding buttons is never relied on.
import { json, configError, requireUser } from '../_session.js';
import { randomCode } from '../_auth.js';
import { eventSummary, ENTRY_LABELS } from '../../../src/lib/events.js';

export { json };

export const now = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();
const inr = n => '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export async function readBody(request) {
  try { return { body: await request.json() }; } catch { return { response: json({ error: 'Invalid JSON body.' }, 400) }; }
}

/** Signed-in user, or a Response to return. */
export async function signedIn(request, env) {
  const problem = configError(env); if (problem) return { response: problem };
  const user = await requireUser(request, env);
  if (!user) return { response: json({ error: 'Unauthorized' }, 401) };
  return { user };
}

/**
 * Loads an event and the caller's role. need: 'viewer' | 'admin' | 'owner'.
 * Non-members get 404 so event ids can't be probed.
 */
export async function loadEventAccess(request, env, eventId, need = 'viewer') {
  const { user, response } = await signedIn(request, env); if (response) return { response };
  const row = await env.DB.prepare(`SELECT e.*, m.role AS my_role FROM events e JOIN event_members m ON m.event_id = e.id AND m.user_id = ? WHERE e.id = ?`)
    .bind(user.id, String(eventId || '')).first();
  if (!row) return { response: json({ error: 'Event not found.' }, 404) };
  const isOwner = row.created_by === user.id;
  const role = isOwner ? 'admin' : row.my_role;
  if (need === 'admin' && role !== 'admin') return { response: json({ error: 'Only event admins can change this event.' }, 403) };
  if (need === 'owner' && !isOwner) return { response: json({ error: 'Only the person who created this event can do this.' }, 403) };
  return { user, event: row, role, isOwner };
}

export function requireOpen(event) {
  return event.status === 'closed' ? json({ error: 'This event is closed. Reopen it to make changes.' }, 409) : null;
}

export function auditStatement(db, eventId, user, action, detail) {
  return db.prepare('INSERT INTO event_audit (event_id, id, at, user_id, user_name, action, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(eventId, newId(), now(), user.id, user.name || user.email, action, detail ? String(detail).slice(0, 300) : null);
}

export const describeEntry = e => [ENTRY_LABELS[e.type] || e.type, inr(e.amount), e.type === 'expense' ? e.category : '', e.party, e.holder ? 'holder: ' + e.holder : ''].filter(Boolean).join(' · ');

export const publicEvent = e => ({
  id: e.id, name: e.name, kind: e.kind || '', description: e.description || '',
  startDate: e.start_date || '', endDate: e.end_date || '', budget: e.budget ?? null,
  status: e.status, createdAt: e.created_at, updatedAt: e.updated_at
});
export const publicEntry = r => ({
  id: r.id, type: r.type, amount: r.amount, date: r.date, category: r.category || '', party: r.party || '',
  holder: r.holder || '', note: r.note || '', createdAt: r.created_at, updatedAt: r.updated_at || null
});

/** Full read model of an event. `audience` controls how much member detail is included. */
export async function eventDetail(db, event, audience = 'member') {
  const [entries, lines, members, audit] = await db.batch([
    db.prepare('SELECT * FROM event_entries WHERE event_id = ? ORDER BY date DESC, created_at DESC').bind(event.id),
    db.prepare('SELECT id, category, amount FROM event_budget_lines WHERE event_id = ? ORDER BY rowid').bind(event.id),
    db.prepare(`SELECT m.user_id, m.role, m.added_at, u.name, u.email FROM event_members m JOIN users u ON u.id = m.user_id WHERE m.event_id = ? ORDER BY m.added_at`).bind(event.id),
    db.prepare('SELECT at, user_name, action, detail FROM event_audit WHERE event_id = ? ORDER BY at DESC LIMIT 100').bind(event.id)
  ]);
  const list = entries.results.map(publicEntry);
  const budgetLines = lines.results.map(l => ({ id: l.id, category: l.category, amount: l.amount }));
  const out = {
    event: publicEvent(event),
    entries: list,
    budgetLines,
    summary: eventSummary(list, budgetLines, event.budget),
    // The public link shows money changes only, not who was added to the event.
    activity: audit.results.filter(a => audience !== 'public' || !/member|role|Left event|public link/i.test(a.action)).map(a => ({ at: a.at, by: a.user_name, action: a.action, detail: a.detail }))
  };
  if (audience === 'public') {
    out.organiser = members.results.find(m => m.user_id === event.created_by)?.name || '';
  } else {
    out.members = members.results.map(m => ({
      userId: m.user_id, name: m.name, role: m.user_id === event.created_by ? 'admin' : m.role,
      isOwner: m.user_id === event.created_by,
      // Emails are visible to admins only.
      email: audience === 'admin' ? m.email : undefined
    }));
  }
  return out;
}

export const newShareToken = () => randomCode(10) + randomCode(10);
