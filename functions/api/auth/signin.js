import { json, configError, sessionCookie, publicUser } from '../_session.js';
import { ensureSchema } from '../_schema.js';
import { verifyPassword, hashPassword, iterationsFor, isThrottled, recordFailure, clearFailures, clientIp } from '../_auth.js';

export async function onRequestPost({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  await ensureSchema(env.DB);
  let body; try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!email || !password) return json({ error: 'Enter your email and password.' }, 400);

  const keys = ['email:' + email, 'ip:' + clientIp(request)];
  for (const key of keys) if (await isThrottled(env.DB, key)) return json({ error: 'Too many failed attempts. Try again in 15 minutes.' }, 429);

  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  if (!user || !(await verifyPassword(password, user))) {
    await Promise.all(keys.map(key => recordFailure(env.DB, key)));
    return json({ error: 'Email or password is incorrect.' }, 401);
  }
  await clearFailures(env.DB, keys);
  const target = iterationsFor(env);
  if (user.password_iterations !== target) {
    // Re-hash at the configured strength now that we know the password.
    const { hash, salt, iterations } = await hashPassword(password, null, target);
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, last_login_at = ? WHERE id = ?').bind(hash, salt, iterations, new Date().toISOString(), user.id).run();
  } else {
    await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(new Date().toISOString(), user.id).run();
  }
  return json({ user: publicUser(user) }, 200, { 'Set-Cookie': await sessionCookie(user, env) });
}
