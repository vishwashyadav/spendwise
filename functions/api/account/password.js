import { json, configError, requireUser, sessionCookie, publicUser } from '../_session.js';
import { iterationsFor, hashPassword, verifyPassword, validateCredentials } from '../_auth.js';

export async function onRequestPost({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  const session = await requireUser(request, env);
  if (!session) return json({ error: 'Unauthorized' }, 401);
  let body; try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(session.id).first();
  if (!(await verifyPassword(String(body.currentPassword || ''), user))) return json({ error: 'Your current password is incorrect.' }, 403);
  const check = validateCredentials({ email: user.email, password: body.newPassword });
  if (check.error) return json({ error: check.error }, 400);
  const { hash, salt, iterations } = await hashPassword(check.password, null, iterationsFor(env));
  // Bumping session_version signs out every other device.
  await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, session_version = session_version + 1, must_change_password = 0 WHERE id = ?').bind(hash, salt, iterations, user.id).run();
  const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  return json({ ok: true, user: publicUser(updated) }, 200, { 'Set-Cookie': await sessionCookie(updated, env) });
}
