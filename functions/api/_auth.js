// Password hashing and login throttling for Spendwise accounts.
// PBKDF2-SHA256 via Web Crypto. Cloudflare caps PBKDF2 at 100,000 iterations, and the
// Workers Free plan allows ~10 ms CPU per request, so the default is 30,000 (~5 ms).
// On Workers Paid, set PASSWORD_ITERATIONS=100000: hashes upgrade on each user's next sign-in.

export const DEFAULT_ITERATIONS = 30000;
export const iterationsFor = env => Math.min(100000, Math.max(10000, Number(env?.PASSWORD_ITERATIONS) || DEFAULT_ITERATIONS));

const b64 = bytes => btoa(String.fromCharCode(...bytes));
const unb64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

export async function hashPassword(password, saltB64 = null, iterations = DEFAULT_ITERATIONS) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
  return { hash: b64(bits), salt: b64(salt), iterations };
}

export function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

export async function verifyPassword(password, user) {
  const { hash } = await hashPassword(password, user.password_salt, user.password_iterations);
  return safeEqual(hash, user.password_hash);
}

export function validateCredentials({ email, password, name }, { requireName = false } = {}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 200) return { error: 'Enter a valid email address.' };
  if (typeof password !== 'string' || password.length < 8) return { error: 'Use a password with at least 8 characters.' };
  if (password.length > 200) return { error: 'That password is too long.' };
  const cleanName = String(name || '').trim().slice(0, 80);
  if (requireName && !cleanName) return { error: 'Enter your name.' };
  return { email: cleanEmail, password, name: cleanName };
}

/** Random, human-friendly code without look-alike characters. */
export function randomCode(length = 10) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
}

const WINDOW_MS = 15 * 60 * 1000;
// Per-email limit is strict; per-IP is looser so one person's typos don't lock
// out everyone sharing a home or office connection.
const maxFailures = key => key.startsWith('email:') ? 8 : 30;

/** Returns true when this key (email or IP) has too many recent failures. */
export async function isThrottled(db, key) {
  const row = await db.prepare('SELECT count, first_at FROM login_attempts WHERE key = ?').bind(key).first();
  return !!row && Date.now() - row.first_at < WINDOW_MS && row.count >= maxFailures(key);
}

export async function recordFailure(db, key) {
  const now = Date.now();
  await db.prepare(`INSERT INTO login_attempts (key, count, first_at) VALUES (?1, 1, ?2)
    ON CONFLICT(key) DO UPDATE SET
      count = CASE WHEN ?2 - first_at > ${WINDOW_MS} THEN 1 ELSE count + 1 END,
      first_at = CASE WHEN ?2 - first_at > ${WINDOW_MS} THEN ?2 ELSE first_at END`).bind(key, now).run();
}

export async function clearFailures(db, keys) {
  await db.batch(keys.map(key => db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key)));
}

export const clientIp = request => request.headers.get('CF-Connecting-IP') || 'local';
