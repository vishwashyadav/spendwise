import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudStorage, diffSpendwiseData, chunkSpendwiseChanges } from './storage.js';

test('diff identifies inserted, updated and deleted rows plus metadata', () => {
  const before = { transactions: [{ id: 'a', amount: 10 }, { id: 'b', amount: 20 }], rules: {} };
  const after = { transactions: [{ id: 'a', amount: 12 }, { id: 'c', amount: 30 }], rules: { food: 'Food' } };
  const diff = diffSpendwiseData(before, after);
  assert.deepEqual(diff.upsert.transactions, [{ id: 'a', amount: 12 }, { id: 'c', amount: 30 }]);
  assert.deepEqual(diff.delete.transactions, ['b']);
  assert.deepEqual(diff.meta, { rules: { food: 'Food' } });
  assert.equal(diff.empty, false);
});

test('unchanged document produces no changes', () => {
  const document = { transactions: [{ id: 'a', amount: 10 }], rules: {} };
  assert.equal(diffSpendwiseData(document, structuredClone(document)).empty, true);
});

test('change sets are chunked without losing metadata', () => {
  const diff = { upsert: { transactions: Array.from({ length: 5 }, (_, i) => ({ id: String(i) })) }, delete: {}, meta: { rules: {} } };
  const chunks = chunkSpendwiseChanges(diff, 2);
  assert.equal(chunks.length, 3);
  assert.deepEqual(chunks[0].meta, { rules: {} });
  assert.equal(chunks.flatMap(chunk => chunk.upsert.transactions || []).length, 5);
  assert.equal(chunks[1].meta, undefined);
});

test('cloud adapter uses PATCH for diffs and PUT for first save', async () => {
  const calls = [];
  const adapter = createCloudStorage({ fetchImpl: async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => ({}) };
  } });
  await adapter.save({ transactions: [{ id: 'a', amount: 1 }] }, null);
  await adapter.save({ transactions: [{ id: 'a', amount: 2 }] }, { transactions: [{ id: 'a', amount: 1 }] });
  assert.equal(calls[0].options.method, 'PUT');
  assert.equal(calls[1].options.method, 'PATCH');
});

test('cloud adapter surfaces expired sessions', async () => {
  const adapter = createCloudStorage({ fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({}) }) });
  await assert.rejects(() => adapter.save({ transactions: [] }, null), error => error.status === 401);
});
