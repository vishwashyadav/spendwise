// GET /api/public/event?token=…  Read-only view of an event through its share link. No sign-in.
// Member emails are never included.
import { json, configError } from '../_session.js';
import { ensureSchema } from '../_schema.js';
import { eventDetail } from '../events/_events.js';

export async function onRequestGet({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  await ensureSchema(env.DB);
  const token = new URL(request.url).searchParams.get('token') || '';
  if (!/^[A-Z0-9]{16,40}$/.test(token)) return json({ error: 'This link is not valid.' }, 404);
  const event = await env.DB.prepare('SELECT * FROM events WHERE share_token = ?').bind(token).first();
  if (!event) return json({ error: 'This link is not valid or has been turned off.' }, 404);
  const detail = await eventDetail(env.DB, event, 'public');
  return json({ ...detail, readOnly: true });
}
