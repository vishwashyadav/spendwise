import { json } from '../_session.js';
import { requireAdmin } from './_admin.js';
import { iterationsFor, hashPassword, randomCode } from '../_auth.js';

export async function onRequestGet({ request, env }) {
  const { response } = await requireAdmin(request, env); if (response) return response;
  const { results } = await env.DB.prepare(`SELECT u.id, u.email, u.name, u.is_admin, u.ai_enabled, u.created_at, u.last_login_at,
      (SELECT COUNT(*) FROM transactions t WHERE t.user_id = u.id) AS transaction_count
    FROM users u ORDER BY u.created_at`).all();
  return json({ users: results.map(u => ({ ...u, is_admin: !!u.is_admin, ai_enabled: !!u.ai_enabled })) });
}

// Actions: { userId, action: 'reset-password' } returns a one-time temporary password.
//          { userId, action: 'set-ai', enabled: boolean }
export async function onRequestPost({ request, env }) {
  const { user: admin, response } = await requireAdmin(request, env); if (response) return response;
  let body; try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const target = await env.DB.prepare('SELECT id, email FROM users WHERE id = ?').bind(String(body.userId || '')).first();
  if (!target) return json({ error: 'User not found.' }, 404);

  if (body.action === 'reset-password') {
    if (target.id === admin.id) return json({ error: 'Use “Change password” for your own account.' }, 400);
    const temporary = randomCode(4) + '-' + randomCode(4) + '-' + randomCode(4);
    const { hash, salt, iterations } = await hashPassword(temporary, null, iterationsFor(env));
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, session_version = session_version + 1, must_change_password = 1 WHERE id = ?')
      .bind(hash, salt, iterations, target.id).run();
    return json({ ok: true, email: target.email, temporaryPassword: temporary });
  }
  if (body.action === 'set-ai') {
    await env.DB.prepare('UPDATE users SET ai_enabled = ? WHERE id = ?').bind(body.enabled ? 1 : 0, target.id).run();
    return json({ ok: true });
  }
  return json({ error: 'Unknown action.' }, 400);
}
