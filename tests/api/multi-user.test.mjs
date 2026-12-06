// End-to-end API tests against a local Cloudflare Pages dev server with a local D1.
// Run: npm run build && npm run test:api
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8790;
const BASE = `http://127.0.0.1:${PORT}`;
const SETUP = 'test-setup-code-123';
let server, stateDir;

before(async () => {
  stateDir = mkdtempSync(join(tmpdir(), 'spendwise-d1-'));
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
const doc = (transactions, extra = {}) => ({ schemaVersion: 1, rules: {}, categories: ['Food & Dining', 'Groceries', 'Other'], transactions, categoryMappings: [], expenseGroups: [], assetAdvances: [], ...extra });
const tx = (id, amount, type = 'expense') => ({ id, date: '2026-11-0' + (1 + (amount % 8)), transactionDate: '2026-11-01', description: 'Paid to Shop ' + id, payee: 'Shop ' + id, category: 'Groceries', subcategory: '', amount, type, source: 'Manual' });

const admin = new Client(), bob = new Client(), stranger = new Client();
let inviteCode;

test('reports that setup is required before any account exists', async () => {
  const r = await stranger.call('GET', '/api/data');
  assert.equal(r.status, 401);
  assert.equal(r.data.setupRequired, true);
});

test('first account needs the admin setup code and becomes admin with AI', async () => {
  const bad = await admin.call('POST', '/api/auth/signup', { invite: 'wrong', name: 'Owner', email: 'owner@example.com', password: 'owner-pass-1' });
  assert.equal(bad.status, 403);
  const ok = await admin.call('POST', '/api/auth/signup', { invite: SETUP, name: 'Owner', email: 'Owner@Example.com', password: 'owner-pass-1' });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.user.isAdmin, true);
  assert.equal(ok.data.user.aiEnabled, true);
  assert.equal(ok.data.user.email, 'owner@example.com');
});

test('setup code cannot create a second account', async () => {
  const r = await stranger.call('POST', '/api/auth/signup', { invite: SETUP, name: 'Mallory', email: 'm@example.com', password: 'password-123' });
  assert.equal(r.status, 403);
});

test('admin saves data and only changed rows are written', async () => {
  const data = doc([tx('a1', 100), tx('a2', 250), tx('a3', 40, 'income')], { expenseGroups: [{ id: 'g1', name: 'Trip', category: 'Travel', transactionIds: ['a1', 'a2'], createdAt: '2026-11-01T00:00:00Z' }] });
  const first = await admin.call('PUT', '/api/data', data);
  assert.equal(first.status, 200);
  assert.equal(first.data.changes.transactions.upserted, 3);
  const again = await admin.call('PUT', '/api/data', data);
  assert.equal(again.data.changes.transactions.upserted, 0, 'unchanged save should write nothing');
  data.transactions[1].amount = 300;
  const edit = await admin.call('PUT', '/api/data', data);
  assert.equal(edit.data.changes.transactions.upserted, 1);
  const loaded = await admin.call('GET', '/api/data');
  assert.equal(loaded.data.data.transactions.length, 3);
  const a2 = loaded.data.data.transactions.find(t => t.id === 'a2');
  assert.equal(a2.amount, 300);
  assert.equal(a2.transactionDate, '2026-11-01', 'unknown fields survive a round trip');
  assert.deepEqual(loaded.data.data.expenseGroups[0].transactionIds, ['a1', 'a2']);
  assert.deepEqual(loaded.data.data.categories, ['Food & Dining', 'Groceries', 'Other']);
});

test('admin creates an invite; it works once', async () => {
  const r = await admin.call('POST', '/api/admin/invites', { note: 'Bob' });
  assert.equal(r.status, 201);
  inviteCode = r.data.invite.code;
  const signup = await bob.call('POST', '/api/auth/signup', { invite: inviteCode.toLowerCase(), name: 'Bob', email: 'bob@example.com', password: 'bob-pass-12' });
  assert.equal(signup.status, 201);
  assert.equal(signup.data.user.isAdmin, false);
  assert.equal(signup.data.user.aiEnabled, false);
  const reuse = await stranger.call('POST', '/api/auth/signup', { invite: inviteCode, name: 'Eve', email: 'eve@example.com', password: 'eve-pass-12' });
  assert.equal(reuse.status, 403);
});

test('a second user sees only their own data and cannot touch the admin’s', async () => {
  const empty = await bob.call('GET', '/api/data');
  assert.equal(empty.status, 200);
  assert.equal(empty.data.data.transactions.length, 0);
  // Bob saves rows that reuse the admin's IDs: they must land in Bob's space only.
  await bob.call('PUT', '/api/data', doc([tx('a1', 9999), tx('b1', 10)]));
  const bobData = await bob.call('GET', '/api/data');
  assert.equal(bobData.data.data.transactions.length, 2);
  const adminData = await admin.call('GET', '/api/data');
  assert.equal(adminData.data.data.transactions.find(t => t.id === 'a1').amount, 100);
  assert.equal(adminData.data.data.transactions.length, 3);
  // Bob deleting everything of his own must not affect the admin.
  await bob.call('PUT', '/api/data', doc([tx('b1', 10)]));
  assert.equal((await admin.call('GET', '/api/data')).data.data.transactions.length, 3);
});

test('non-admins cannot use admin endpoints or AI', async () => {
  assert.equal((await bob.call('GET', '/api/admin/users')).status, 403);
  assert.equal((await bob.call('POST', '/api/admin/invites', {})).status, 403);
  assert.equal((await bob.call('GET', '/api/admin/github-file')).status, 403);
  assert.equal((await bob.call('POST', '/api/agent', { question: 'hi' })).status, 403);
  assert.equal((await bob.call('POST', '/api/insights', { report: {} })).status, 403);
  assert.equal((await stranger.call('GET', '/api/data')).status, 401);
  assert.equal((await stranger.call('PUT', '/api/data', doc([]))).status, 401);
});

test('PATCH saves only the changes and stays inside the user’s own data', async () => {
  const before = (await admin.call('GET', '/api/data')).data.data;
  const r = await admin.call('PATCH', '/api/data', { upsert: { transactions: [tx('a4', 77)] }, delete: { transactions: ['a3'] }, meta: { ...before, transactions: undefined, categories: ['Food & Dining', 'Groceries', 'Other', 'Pets'] } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.changes.transactions, { upserted: 1, deleted: 1 });
  const after = (await admin.call('GET', '/api/data')).data.data;
  assert.deepEqual(after.transactions.map(t => t.id).sort(), ['a1', 'a2', 'a4']);
  assert.ok(after.categories.includes('Pets'));
  // Bob deleting the admin's IDs from his side changes nothing for the admin.
  await bob.call('PATCH', '/api/data', { delete: { transactions: ['a1', 'a2', 'a4'] }, upsert: {} });
  assert.equal((await admin.call('GET', '/api/data')).data.data.transactions.length, 3);
  assert.equal((await bob.call('PATCH', '/api/data', { upsert: { secrets: [{ id: 'x' }] } })).status, 400, 'unknown tables are rejected');
  // Rules keep their amount range and subcategory through the database.
  await admin.call('PATCH', '/api/data', { upsert: { categoryMappings: [{ id: 'r1', matchText: 'swiggy', category: 'Food & Dining', subcategory: 'Delivery', minAmount: 500, maxAmount: '', effectiveFrom: '', effectiveTo: '', createdAt: '2026-12-06T00:00:00Z' }] } });
  const rule = (await admin.call('GET', '/api/data')).data.data.categoryMappings.find(m => m.id === 'r1');
  assert.equal(rule.minAmount, 500);
  assert.equal(rule.maxAmount, '');
  assert.equal(rule.subcategory, 'Delivery');
  assert.equal((await stranger.call('PATCH', '/api/data', { upsert: {} })).status, 401);
});

test('split bills: people, splits and settlements are stored per user', async () => {
  const people = [{ id: 'p-bro', name: 'Brother', createdAt: '2026-12-06T00:00:00Z' }];
  const splits = [{ id: 's-ins', transactionId: 'a1', title: 'Parents insurance', date: '2026-12-02', total: 100, category: 'Health', subcategory: 'Insurance', paidBy: 'me', method: 'equal', shares: [{ personId: 'me', amount: 50 }, { personId: 'p-bro', amount: 50 }], createdAt: '2026-12-06T00:00:00Z' }];
  const settlements = [{ id: 'st-1', personId: 'p-bro', amount: 50, date: '2026-12-05', direction: 'in', transactionId: null, createdAt: '2026-12-06T00:00:00Z' }];
  const r = await admin.call('PATCH', '/api/data', { upsert: { people, splits, settlements } });
  assert.equal(r.status, 200);
  const d = (await admin.call('GET', '/api/data')).data.data;
  assert.equal(d.people[0].name, 'Brother');
  assert.deepEqual(d.splits[0].shares, splits[0].shares);
  assert.equal(d.splits[0].transactionId, 'a1');
  assert.equal(d.settlements[0].direction, 'in');
  assert.equal(d.settlements[0].transactionId, undefined, 'null stays empty');
  assert.equal((await bob.call('GET', '/api/data')).data.data.splits.length, 0, 'other users do not see them');
});

test('a save that would wipe many transactions at once is refused', async () => {
  const many = Array.from({ length: 30 }, (_, i) => tx('w' + i, 5 + i));
  await bob.call('PUT', '/api/data', doc(many));
  const wipe = await bob.call('PUT', '/api/data', doc([]));
  assert.equal(wipe.status, 409);
  const bulk = await bob.call('PATCH', '/api/data', { delete: { transactions: Array.from({ length: 501 }, (_, i) => 'w' + i) } });
  assert.equal(bulk.status, 409);
  assert.equal((await bob.call('GET', '/api/data')).data.data.transactions.length, 30);
});

test('sign in, wrong password and throttling', async () => {
  const c = new Client();
  assert.equal((await c.call('POST', '/api/auth/signin', { email: 'bob@example.com', password: 'nope-nope' })).status, 401);
  const ok = await c.call('POST', '/api/auth/signin', { email: 'BOB@example.com', password: 'bob-pass-12' });
  assert.equal(ok.status, 200);
  assert.equal((await c.call('GET', '/api/me')).data.user.email, 'bob@example.com');
  const t = new Client();
  let last;
  for (let i = 0; i < 9; i++) last = await t.call('POST', '/api/auth/signin', { email: 'owner@example.com', password: 'wrong-' + i });
  assert.equal(last.status, 429);
  // The same connection can still sign in to a different account.
  assert.equal((await new Client().call('POST', '/api/auth/signin', { email: 'bob@example.com', password: 'bob-pass-12' })).status, 200);
});

test('admin resets a password: old sessions end, temporary password works', async () => {
  const users = await admin.call('GET', '/api/admin/users');
  const target = users.data.users.find(u => u.email === 'bob@example.com');
  assert.equal(target.transaction_count, 30);
  const reset = await admin.call('POST', '/api/admin/users', { userId: target.id, action: 'reset-password' });
  assert.equal(reset.status, 200);
  assert.equal((await bob.call('GET', '/api/data')).status, 401, 'old session is signed out');
  const c = new Client();
  const signin = await c.call('POST', '/api/auth/signin', { email: 'bob@example.com', password: reset.data.temporaryPassword });
  assert.equal(signin.data.user.mustChangePassword, true);
  const change = await c.call('POST', '/api/account/password', { currentPassword: reset.data.temporaryPassword, newPassword: 'bob-new-pass-1' });
  assert.equal(change.status, 200);
  assert.equal(change.data.user.mustChangePassword, false);
  assert.equal((await c.call('GET', '/api/data')).status, 200, 'session refreshed after password change');
});

test('logout clears the session', async () => {
  await admin.call('POST', '/api/auth/logout');
  assert.equal((await admin.call('GET', '/api/data')).status, 401);
});

test('unknown API paths return 404, not the app page', async () => {
  const r = await stranger.call('GET', '/api/does-not-exist');
  assert.equal(r.status, 404);
  assert.equal((await stranger.call('GET', '/api/admin/github-file')).status, 401);
});
