import { json } from '../_session.js';
import { requireAdmin } from './_admin.js';
import { randomCode } from '../_auth.js';

const DAYS = 14;

export async function onRequestGet({ request, env }) {
  const { user, response } = await requireAdmin(request, env); if (response) return response;
  const { results } = await env.DB.prepare(`SELECT i.code, i.note, i.created_at, i.expires_at, i.used_at, u.email AS used_by_email
    FROM invites i LEFT JOIN users u ON u.id = i.used_by WHERE i.created_by = ? ORDER BY i.created_at DESC LIMIT 100`).bind(user.id).all();
  return json({ invites: results });
}

export async function onRequestPost({ request, env }) {
  const { user, response } = await requireAdmin(request, env); if (response) return response;
  let body = {}; try { body = await request.json(); } catch {}
  const code = randomCode(10);
  const now = new Date();
  const expires = new Date(now.getTime() + DAYS * 86400000);
  await env.DB.prepare('INSERT INTO invites (code, note, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
    .bind(code, String(body.note || '').trim().slice(0, 80) || null, user.id, now.toISOString(), expires.toISOString()).run();
  return json({ invite: { code, note: body.note || null, created_at: now.toISOString(), expires_at: expires.toISOString() } }, 201);
}

export async function onRequestDelete({ request, env }) {
  const { user, response } = await requireAdmin(request, env); if (response) return response;
  const code = new URL(request.url).searchParams.get('code');
  if (!code) return json({ error: 'Missing invite code.' }, 400);
  await env.DB.prepare('DELETE FROM invites WHERE code = ? AND created_by = ? AND used_by IS NULL').bind(code, user.id).run();
  return json({ ok: true });
}
