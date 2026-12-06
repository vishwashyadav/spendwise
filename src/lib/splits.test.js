import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeShares, balances, ledger, effectiveTransactions, suggestSettlement, detachTransaction, ME } from './splits.js';

const people = [{ id: 'b', name: 'Brother' }, { id: 'p', name: 'Priya Sharma' }];
const insurance = { id: 's1', transactionId: 't1', title: 'Parents insurance', date: '2026-12-02', total: 36000, category: 'Health', paidBy: ME, method: 'equal', shares: [{ personId: ME, amount: 18000 }, { personId: 'b', amount: 18000 }] };
const diwali = { id: 's2', transactionId: null, title: 'Diwali gifts', date: '2026-10-28', total: 4000, category: 'Gifts & Donations', paidBy: 'b', method: 'equal', shares: [{ personId: ME, amount: 2000 }, { personId: 'b', amount: 2000 }] };
const cash = { id: 'st1', personId: 'b', amount: 2000, date: '2026-11-01', direction: 'out', transactionId: null };

test('equal split adds up exactly, leftovers go to the first person', () => {
  const { shares, error } = computeShares(100, 'equal', [ME, 'b', 'p']);
  assert.equal(error, '');
  assert.deepEqual(shares.map(s => s.amount), [33.34, 33.33, 33.33]);
});

test('exact, percent and shares methods', () => {
  assert.deepEqual(computeShares(1000, 'exact', [ME, 'b'], { me: 600, b: 400 }).shares.map(s => s.amount), [600, 400]);
  const bad = computeShares(1000, 'exact', [ME, 'b'], { me: 600, b: 300 });
  assert.match(bad.error, /add up to ₹900, not ₹1,000 \(₹100 left\)/);
  assert.equal(bad.remaining, 100);
  assert.deepEqual(computeShares(999, 'percent', [ME, 'b'], { me: 50, b: 50 }).shares.map(s => s.amount), [499.5, 499.5]);
  assert.match(computeShares(999, 'percent', [ME, 'b'], { me: 50, b: 40 }).error, /90%/);
  assert.deepEqual(computeShares(900, 'shares', [ME, 'b'], { me: 2, b: 1 }).shares.map(s => s.amount), [600, 300]);
});

test('balances net across splits and settlements', () => {
  const b = balances(people, [insurance, diwali], [cash]);
  assert.equal(b.byPerson.get('b'), 18000, '+18000 insurance − 2000 diwali + 2000 cash paid to him');
  assert.equal(b.byPerson.get('p'), 0);
  assert.equal(b.owedToMe, 18000);
  assert.equal(b.iOwe, 0);
  const after = balances(people, [insurance, diwali], [cash, { id: 'st2', personId: 'b', amount: 18000, direction: 'in', date: '2026-12-05' }]);
  assert.equal(after.byPerson.get('b'), 0);
});

test('ledger shows each item with a running balance, newest first', () => {
  const items = ledger('b', [insurance, diwali], [cash]);
  assert.deepEqual(items.map(i => [i.title, i.effect, i.balance]), [
    ['Parents insurance', 18000, 18000],
    ['You paid them', 2000, 0],
    ['Diwali gifts', -2000, -2000]
  ]);
});

test('totals count only your share, add shares of payments others made, and skip settlements', () => {
  const transactions = [
    { id: 't1', date: '2026-12-02', amount: 36000, type: 'expense', category: 'Health' },
    { id: 't2', date: '2026-12-05', amount: 18000, type: 'income', payee: 'Brother' },
    { id: 't3', date: '2026-12-03', amount: 500, type: 'expense', category: 'Food & Dining' }
  ];
  const eff = effectiveTransactions(transactions, [insurance, diwali], [{ id: 'st2', personId: 'b', amount: 18000, direction: 'in', transactionId: 't2', date: '2026-12-05' }]);
  const byId = Object.fromEntries(eff.map(t => [t.id, t]));
  assert.equal(byId.t1.amount, 18000);
  assert.equal(byId.t1.fullAmount, 36000);
  assert.equal(byId.t2, undefined, 'settlement money is not income');
  assert.equal(byId['split:s2'].amount, 2000, 'your share of the gifts your brother paid for');
  assert.equal(byId['split:s2'].category, 'Gifts & Donations');
  assert.equal(byId.t3.amount, 500);
});

test('settlement suggestion needs the same amount and the person’s name', () => {
  const tx = [
    { id: 'a', date: '2026-12-05', amount: 18000, type: 'income', payee: 'BROTHER KUMAR' },
    { id: 'c', date: '2026-12-05', amount: 18000, type: 'income', payee: 'Employer' },
    { id: 'd', date: '2026-12-06', amount: 17000, type: 'income', payee: 'Brother' }
  ];
  assert.equal(suggestSettlement(people[0], 18000, tx, [insurance], [])?.id, 'a');
  assert.equal(suggestSettlement(people[0], 18000, tx, [insurance], [{ id: 'x', personId: 'b', transactionId: 'a', amount: 18000, direction: 'in' }]), null, 'already linked');
  assert.equal(suggestSettlement(people[1], 18000, tx, [insurance], []), null);
});

test('deleting a transaction removes its split and keeps linked settlements as cash', () => {
  const r = detachTransaction('t1', [insurance, diwali], [{ id: 'z', transactionId: 't1', personId: 'b', amount: 1, direction: 'in' }]);
  assert.deepEqual(r.splits.map(s => s.id), ['s2']);
  assert.equal(r.settlements[0].transactionId, null);
});
