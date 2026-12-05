import { json, configError, requireUser } from '../_session.js';
export async function requireAdmin(request, env) {
  const problem = configError(env); if (problem) return { response: problem };
  const user = await requireUser(request, env);
  if (!user) return { response: json({ error: 'Unauthorized' }, 401) };
  if (!user.is_admin) return { response: json({ error: 'Only the admin can do this.' }, 403) };
  return { user };
}
