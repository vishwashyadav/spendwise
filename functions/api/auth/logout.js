import { json, clearSessionCookie } from '../_session.js';
export async function onRequestPost() {
  return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie });
}
