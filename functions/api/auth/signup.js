import { json, configError, sessionCookie, publicUser } from '../_session.js';
import { ensureSchema } from '../_schema.js';
import { iterationsFor, hashPassword, validateCredentials, safeEqual, isThrottled, recordFailure, clientIp } from '../_auth.js';

// Invite-only sign up. The very first account is created with ADMIN_SETUP_CODE
// (a Pages secret) instead of an invite and becomes the admin.
export async function onRequestPost({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  await ensureSchema(env.DB);
  let body; try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const creds = validateCredentials(body, { requireName: true });
  if (creds.error) return json({ error: creds.error }, 400);
  const code = String(body.invite || '').trim();
  if (!code) return json({ error: 'Enter your invite code.' }, 400);

  const ipKey = 'signup:' + clientIp(request);
  if (await isThrottled(env.DB, ipKey)) return json({ error: 'Too many attempts. Try again in 15 minutes.' }, 429);

  const userCount = (await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first()).n;
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const { hash, salt, iterations } = await hashPassword(creds.password, null, iterationsFor(env));
  const isFirst = userCount === 0;

  if (isFirst) {
    if (!env.ADMIN_SETUP_CODE) return json({ error: 'ADMIN_SETUP_CODE is not configured. Add it as a secret in Cloudflare Pages and redeploy.' }, 503);
    if (!safeEqual(code, env.ADMIN_SETUP_CODE)) { await recordFailure(env.DB, ipKey); return json({ error: 'That code is not valid.' }, 403); }
  } else {
    // Claim the invite first so two people cannot use the same code.
    const claimed = await env.DB.prepare('UPDATE invites SET used_by = ?, used_at = ? WHERE code = ? COLLATE NOCASE AND used_by IS NULL AND expires_at > ?').bind(id, now, code, now).run();
    if (!claimed.meta.changes) { await recordFailure(env.DB, ipKey); return json({ error: 'That invite code is not valid or has already been used.' }, 403); }
  }

  try {
    await env.DB.prepare(`INSERT INTO users (id, email, name, password_hash, password_salt, password_iterations, is_admin, ai_enabled, created_at, last_login_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, creds.email, creds.name, hash, salt, iterations, isFirst ? 1 : 0, isFirst ? 1 : 0, now, now).run();
  } catch (error) {
    if (!isFirst) await env.DB.prepare('UPDATE invites SET used_by = NULL, used_at = NULL WHERE used_by = ?').bind(id).run();
    if (/UNIQUE/i.test(String(error?.message))) return json({ error: 'An account with this email already exists. Sign in instead.' }, 409);
    throw error;
  }
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  return json({ user: publicUser(user) }, 201, { 'Set-Cookie': await sessionCookie(user, env) });
}
