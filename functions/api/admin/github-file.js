import { json } from '../_session.js';
import { requireAdmin } from './_admin.js';

// One-time migration helper: streams data/spendwise.json from the private GitHub
// data repo to the admin's browser, which then saves it in small batches.
// The body is passed through without parsing to stay within the CPU limit.
export async function onRequestGet({ request, env }) {
  const { response } = await requireAdmin(request, env); if (response) return response;
  if (!env.GITHUB_DATA_TOKEN) return json({ error: 'GITHUB_DATA_TOKEN is not configured, so the old data cannot be read.' }, 503);
  const repo = env.GITHUB_DATA_REPO || 'vishwashyadav/spendwise-data';
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/data/spendwise.json`, {
    headers: { Authorization: 'Bearer ' + env.GITHUB_DATA_TOKEN, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Spendwise' }
  });
  if (!res.ok) return json({ error: 'Could not read the GitHub data repository (status ' + res.status + ').' }, 502);
  return new Response(res.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
