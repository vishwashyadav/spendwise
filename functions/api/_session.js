import { ensureSchema } from './_schema.js';

export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });

const COOKIE = 'spendwise_session';
const MAX_AGE = 30 * 24 * 60 * 60; // 30 days

const toB64Url = bytes => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64Url = text => {
  const base = text.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base + '='.repeat((4 - base.length % 4) % 4)), c => c.charCodeAt(0));
};
const aesKey = async (secret, usage) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)), 'AES-GCM', false, [usage]);

export async function seal(value, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret, 'encrypt'), new TextEncoder().encode(JSON.stringify(value))));
  const out = new Uint8Array(iv.length + encrypted.length); out.set(iv); out.set(encrypted, iv.length);
  return toB64Url(out);
}

export async function unseal(raw, secret) {
  try {
    const bytes = fromB64Url(raw);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await aesKey(secret, 'decrypt'), bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { return null; }
}

export function readCookie(request, name) {
  return (request.headers.get('Cookie') || '').split(';').map(x => x.trim()).find(x => x.startsWith(name + '='))?.slice(name.length + 1) || null;
}

export async function sessionCookie(user, env) {
  const token = await seal({ uid: user.id, sv: user.session_version, exp: Date.now() + MAX_AGE * 1000 }, env.SESSION_SECRET);
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE}`;
}
export const clearSessionCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

/** Returns a JSON error Response when the server is missing required configuration. */
export function configError(env) {
  if (!env.DB) return json({ error: 'The database is not connected yet. Add a D1 binding named DB to this Pages project and redeploy.' }, 503);
  if (!env.SESSION_SECRET) return json({ error: 'SESSION_SECRET is not configured.' }, 503);
  return null;
}

/** Loads the signed-in user from D1, or null. Every data query must be scoped to user.id. */
export async function requireUser(request, env) {
  if (!env.DB || !env.SESSION_SECRET) return null;
  await ensureSchema(env.DB);
  const raw = readCookie(request, COOKIE);
  if (!raw) return null;
  const session = await unseal(raw, env.SESSION_SECRET);
  if (!session?.uid || !session.exp || session.exp < Date.now()) return null;
  const user = await env.DB.prepare('SELECT id, email, name, is_admin, ai_enabled, session_version, must_change_password FROM users WHERE id = ?').bind(session.uid).first();
  if (!user || user.session_version !== session.sv) return null;
  return user;
}

export const publicUser = user => ({
  id: user.id,
  email: user.email,
  name: user.name,
  login: user.name || user.email,
  isAdmin: !!user.is_admin,
  aiEnabled: !!user.ai_enabled,
  mustChangePassword: !!user.must_change_password
});
