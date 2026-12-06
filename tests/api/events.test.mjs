// Event mode API tests against a local Cloudflare Pages dev server with a local D1.
// Run: npm run build && npm run test:api
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8791;
const BASE = `http://127.0.0.1:${PORT}`;
const SETUP = 'test-setup-code-123';
let server, stateDir;

before(async () => {
  stateDir = mkdtempSync(join(tmpdir(), 'spendwise-ev-'));
  server = spawn('npx', ['wrangler', 'pages', 'dev', 'dist', '--port', String(PORT), '--ip', '127.0.0.1', '--d1', 'DB', '--persist-to', stateDir,
    '--binding', 'SESSION_SECRET=test-session-secret', '--binding', `ADMIN_SETUP_CODE=${SETUP}`, '--compatibility-date', '2025-01-01'], { stdio: 'pipe', detached: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  let log = '';
  server.stdout.on('data', d => { log += d; });
  server.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(BASE + '/api/me'); if (r.status) return; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('Pages dev server did not start:\n' + log.slice(-2000));
});
after(() => { try { process.kill(-server.pid, 'SIGTERM'); } catch {} server?.stdout?.destroy(); server?.stderr?.destroy(); if (stateDir) rmSync(stateDir, { recursive: true, force: true }); });

class Client {
  cookie = '';
  async call(method, path, body) {
    const res = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    let data = null; try { data = await res.json(); } catch {}
    return { status: res.status, data };
  }
}

const owner = new Client(), viewer = new Client(), outsider = new Client(), anon = new Client();
const entry = (type, amount, extra = {}) => ({ type, amount, date: '2027-01-05', ...extra });
let eventId, viewerId, shareToken;

async function invitedUser(client, name, email) {
  const inv = await owner.call('POST', '/api/admin/invites', { note: name });
  const r = await client.call('POST', '/api/auth/signup', { invite: inv.data.invite.code, name, email, password: 'password-123' });
  assert.equal(r.status, 201);
  return r.data.user.id;
}

test('setup: owner, a viewer and an outsider with personal data', async () => {
  assert.equal((await owner.call('POST', '/api/auth/signup', { invite: SETUP, name: 'Owner', email: 'owner@example.com', password: 'owner-pass-1' })).status, 201);
  viewerId = await invitedUser(viewer, 'Vera', 'vera@example.com');
  await invitedUser(outsider, 'Otto', 'otto@example.com');
  const personal = { schemaVersion: 1, rules: {}, categories: ['Other'], transactions: [{ id: 'p1', date: '2026-11-01', description: 'Personal', amount: 99, type: 'expense', category: 'Other' }], categoryMappings: [], expenseGroups: [], assetAdvances: [] };
  assert.equal((await owner.call('PUT', '/api/data', personal)).status, 200);
});

test('requires sign-in', async () => {
  assert.equal((await anon.call('GET', '/api/events')).status, 401);
  assert.equal((await anon.call('POST', '/api/events', { name: 'X' })).status, 401);
});

test('owner creates an event and becomes its admin', async () => {
  const bad = await owner.call('POST', '/api/events', { name: '  ' });
  assert.equal(bad.status, 400);
  const r = await owner.call('POST', '/api/events', { name: 'Sunday League', kind: 'Tournament', startDate: '2027-01-05', budget: 20000 });
  assert.equal(r.status, 201);
  eventId = r.data.id;
  const list = await owner.call('GET', '/api/events');
  assert.equal(list.data.events.length, 1);
  assert.equal(list.data.events[0].role, 'admin');
  assert.equal(list.data.events[0].budget, 20000);
});

test('admin adds entries; totals add up', async () => {
  assert.equal((await owner.call('POST', `/api/events/${eventId}/entries`, { entry: entry('collection', 10000, { party: 'Team A' }) })).status, 201);
  assert.equal((await owner.call('POST', `/api/events/${eventId}/entries`, { entry: entry('expense', -5) })).status, 400);
  const bulk = await owner.call('POST', `/api/events/${eventId}/entries`, { entries: [entry('expense', 4000, { category: 'Ground' }), entry('advance', 3000, { holder: 'Ravi' }), entry('expense', 1200, { category: 'Food', holder: 'Ravi' })] });
  assert.equal(bulk.status, 201);
  assert.equal(bulk.data.added, 3);
  const badBulk = await owner.call('POST', `/api/events/${eventId}/entries`, { entries: [entry('expense', 10), entry('advance', 10)] });
  assert.equal(badBulk.status, 400, 'one bad row rejects the whole upload');
  assert.equal(badBulk.data.row, 2);
  const d = await owner.call('GET', `/api/events/${eventId}`);
  assert.equal(d.data.entries.length, 4);
  assert.equal(d.data.summary.collected, 10000);
  assert.equal(d.data.summary.spent, 5200);
  assert.equal(d.data.summary.cashInHand, 3000);
  assert.equal(d.data.summary.outstandingAdvances, 1800);
  assert.equal(d.data.myRole, 'admin');
  assert.ok(d.data.activity.length >= 3, 'changes are logged');
});

test('event entries never leak into personal data', async () => {
  const personal = await owner.call('GET', '/api/data');
  assert.equal(personal.data.data.transactions.length, 1);
  assert.equal(personal.data.data.transactions[0].id, 'p1');
  assert.equal(personal.data.data.events, undefined);
});

test('outsiders cannot see or change the event', async () => {
  assert.equal((await outsider.call('GET', `/api/events/${eventId}`)).status, 404);
  assert.equal((await outsider.call('POST', `/api/events/${eventId}/entries`, { entry: entry('expense', 10) })).status, 404);
  assert.equal((await outsider.call('GET', '/api/events')).data.events.length, 0);
});

test('adding members: by email of an existing account only', async () => {
  assert.equal((await owner.call('POST', `/api/events/${eventId}/members`, { email: 'nobody@example.com' })).status, 404);
  const r = await owner.call('POST', `/api/events/${eventId}/members`, { email: 'VERA@example.com', role: 'viewer' });
  assert.equal(r.status, 201);
  assert.equal((await owner.call('POST', `/api/events/${eventId}/members`, { email: 'vera@example.com' })).status, 409);
});

test('viewers can read everything but change nothing', async () => {
  const d = await viewer.call('GET', `/api/events/${eventId}`);
  assert.equal(d.status, 200);
  assert.equal(d.data.myRole, 'viewer');
  assert.equal(d.data.summary.collected, 10000);
  assert.equal(d.data.members.every(m => m.email === undefined), true, 'viewers do not see emails');
  assert.equal(d.data.shareToken, undefined);
  const id = d.data.entries[0].id;
  assert.equal((await viewer.call('POST', `/api/events/${eventId}/entries`, { entry: entry('expense', 10) })).status, 403);
  assert.equal((await viewer.call('PUT', `/api/events/${eventId}/entries?entry=${id}`, { entry: entry('expense', 1) })).status, 403);
  assert.equal((await viewer.call('DELETE', `/api/events/${eventId}/entries?entry=${id}`)).status, 403);
  assert.equal((await viewer.call('PATCH', `/api/events/${eventId}`, { name: 'Hacked' })).status, 403);
  assert.equal((await viewer.call('POST', `/api/events/${eventId}/members`, { email: 'otto@example.com' })).status, 403);
  assert.equal((await viewer.call('DELETE', `/api/events/${eventId}`)).status, 403);
  assert.equal((await owner.call('GET', `/api/events/${eventId}`)).data.entries.length, 4, 'nothing changed');
});

test('admin edits and deletes an entry; both are logged', async () => {
  const d = await owner.call('GET', `/api/events/${eventId}`);
  const food = d.data.entries.find(e => e.category === 'Food');
  assert.equal((await owner.call('PUT', `/api/events/${eventId}/entries?entry=${food.id}`, { entry: { ...food, amount: 1500 } })).status, 200);
  const ground = d.data.entries.find(e => e.category === 'Ground');
  assert.equal((await owner.call('DELETE', `/api/events/${eventId}/entries?entry=${ground.id}`)).status, 200);
  const after = await viewer.call('GET', `/api/events/${eventId}`);
  assert.equal(after.data.summary.spent, 1500);
  assert.ok(after.data.activity.some(a => a.action === 'Edited entry'));
  assert.ok(after.data.activity.some(a => a.action === 'Deleted entry'));
});

test('budget plan replaces the single total', async () => {
  assert.equal((await owner.call('PATCH', `/api/events/${eventId}`, { budgetLines: [{ category: 'Ground', amount: 5000 }, { category: 'Food', amount: 1000 }] })).status, 200);
  const s = (await viewer.call('GET', `/api/events/${eventId}`)).data.summary;
  assert.equal(s.budget, 6000);
  assert.equal(s.categories.find(c => c.category === 'Food').over, true);
});

test('promoted viewer can add entries; demoted again cannot', async () => {
  await owner.call('PATCH', `/api/events/${eventId}/members`, { userId: viewerId, role: 'admin' });
  assert.equal((await viewer.call('POST', `/api/events/${eventId}/entries`, { entry: entry('collection', 100) })).status, 201);
  assert.equal((await viewer.call('DELETE', `/api/events/${eventId}`)).status, 403, 'only the creator deletes');
  await owner.call('PATCH', `/api/events/${eventId}/members`, { userId: viewerId, role: 'viewer' });
  assert.equal((await viewer.call('POST', `/api/events/${eventId}/entries`, { entry: entry('collection', 100) })).status, 403);
});

test('closed events are locked until reopened', async () => {
  await owner.call('PATCH', `/api/events/${eventId}`, { status: 'closed' });
  assert.equal((await owner.call('POST', `/api/events/${eventId}/entries`, { entry: entry('collection', 1) })).status, 409);
  await owner.call('PATCH', `/api/events/${eventId}`, { status: 'active' });
  assert.equal((await owner.call('POST', `/api/events/${eventId}/entries`, { entry: entry('collection', 1) })).status, 201);
});

test('public link is read-only, hides emails, and can be turned off', async () => {
  const on = await owner.call('PATCH', `/api/events/${eventId}`, { share: true });
  shareToken = on.data.shareToken;
  assert.ok(shareToken);
  const pub = await anon.call('GET', '/api/public/event?token=' + shareToken);
  assert.equal(pub.status, 200);
  assert.equal(pub.data.event.name, 'Sunday League');
  assert.equal(pub.data.members, undefined);
  assert.equal(pub.data.organiser, 'Owner');
  assert.ok(!JSON.stringify(pub.data).includes('@example.com'));
  assert.ok(!pub.data.activity.some(a => /member/i.test(a.action)));
  assert.equal((await anon.call('GET', '/api/public/event?token=WRONGTOKENWRONGTOKEN')).status, 404);
  await owner.call('PATCH', `/api/events/${eventId}`, { share: false });
  assert.equal((await anon.call('GET', '/api/public/event?token=' + shareToken)).status, 404);
});

test('a viewer can leave; the creator cannot be removed', async () => {
  assert.equal((await owner.call('DELETE', `/api/events/${eventId}/members?user=${encodeURIComponent((await owner.call('GET', '/api/me')).data.user.id)}`)).status, 400);
  assert.equal((await viewer.call('DELETE', `/api/events/${eventId}/members?user=${viewerId}`)).status, 200);
  assert.equal((await viewer.call('GET', `/api/events/${eventId}`)).status, 404);
});

test('creator deletes the event and everything in it', async () => {
  assert.equal((await owner.call('DELETE', `/api/events/${eventId}`)).status, 200);
  assert.equal((await owner.call('GET', `/api/events/${eventId}`)).status, 404);
  assert.equal((await owner.call('GET', '/api/events')).data.events.length, 0);
  assert.equal((await owner.call('GET', '/api/data')).data.data.transactions.length, 1, 'personal data untouched');
});
