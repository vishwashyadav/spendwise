import { json, configError, requireUser, publicUser } from './_session.js';
import { loadUserData, saveUserData, applyChanges, validateDocument } from './_store.js';

export async function onRequestGet({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  const user = await requireUser(request, env);
  if (!user) {
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
    return json({ error: 'Unauthorized', setupRequired: n === 0 }, 401);
  }
  return json({ user: publicUser(user), data: await loadUserData(env.DB, user.id) });
}

export async function onRequestPut({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  const user = await requireUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  let data; try { data = await request.json(); } catch { return json({ error: 'Invalid JSON body.' }, 400); }
  const invalid = validateDocument(data); if (invalid) return json({ error: invalid }, 400);
  try {
    const changes = await saveUserData(env.DB, user.id, data);
    return json({ ok: true, changes });
  } catch (error) {
    return json({ error: error.message || 'Could not save your data.' }, error.status || 500);
  }
}

// Preferred save path: the app sends only what changed.
export async function onRequestPatch({ request, env }) {
  const problem = configError(env); if (problem) return problem;
  const user = await requireUser(request, env);
  if (!user) return json({ error: 'Unauthorized' }, 401);
  let changes; try { changes = await request.json(); } catch { return json({ error: 'Invalid JSON body.' }, 400); }
  try {
    return json({ ok: true, changes: await applyChanges(env.DB, user.id, changes) });
  } catch (error) {
    return json({ error: error.message || 'Could not save your changes.' }, error.status || 500);
  }
}
