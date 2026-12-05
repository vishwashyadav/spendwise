import { json, configError, requireUser, publicUser } from './_session.js';
export async function onRequestGet({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  const user = await requireUser(request, env);
  if (!user) {
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
    return json({ error: 'Unauthorized', setupRequired: n === 0 }, 401);
  }
  return json({ user: publicUser(user) });
}
