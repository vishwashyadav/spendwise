import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroupAccounting, groupLedger, personalAmount, splitShares } from './groups.js';

const transactions = [
  { id: 'bill', amount: 900, type: 'expense', date: '2026-01-10', category: 'Food & Dining' },
  { id: 'repay-a', amount: 300, type: 'income', date: '2026-01-12', payee: 'A' },
  { id: 'repay-b', amount: 100, type: 'income', date: '2026-01-13', payee: 'B' }
];
const split = {
  id: 'dinner', kind: 'split', splitMethod: 'equal', transactionIds: ['bill', 'repay-a', 'repay-b'],
  participants: [{ id: 'me', name: 'You' }, { id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
  settlements: [
    { id: 'sa', participantId: 'a', amount: 300, transactionId: 'repay-a' },
    { id: 'sb', participantId: 'b', amount: 100, transactionId: 'repay-b' }
  ]
};

test('equal shares split in cents and assign remainder to me', () => {
  assert.deepEqual(splitShares(split, 10), { me: 3.34, a: 3.33, b: 3.33 });
});

test('ledger calculates per-person settlements and remaining balances', () => {
  const ledger = groupLedger(split, transactions);
  assert.equal(ledger.billTotal, 900);
  assert.equal(ledger.myShare, 300);
  assert.equal(ledger.othersShare, 600);
  assert.equal(ledger.collected, 400);
  assert.equal(ledger.outstanding, 200);
  assert.deepEqual(ledger.perPerson.map(person => [person.name, person.remaining, person.status]), [
    ['You', 300, 'pending'], ['A', 0, 'settled'], ['B', 200, 'partial']
  ]);
});

test('custom shares are rounded to cents and overpayment remains visible', () => {
  const group = { ...split, splitMethod: 'custom', participants: [
    { id: 'me', name: 'You', share: 200 }, { id: 'a', name: 'A', share: 700 }
  ], settlements: [{ id: 'sa', participantId: 'a', amount: 710 }] };
  const ledger = groupLedger(group, transactions);
  assert.equal(ledger.perPerson[1].remaining, -10);
  assert.equal(ledger.perPerson[1].status, 'overpaid');
});

test('personal amounts prorate split bills and exclude linked repayments', () => {
  const accounting = createGroupAccounting([split], transactions);
  assert.equal(accounting.amount(transactions[0]), 300);
  assert.equal(accounting.amount(transactions[1]), 0);
  assert.equal(accounting.amount(transactions[2]), 0);
});

test('legacy reimbursement credits offset expense while not counting as income', () => {
  const group = { id: 'trip', transactionIds: ['bill', 'repay-a'] };
  const index = new Map([['bill', group], ['repay-a', group]]);
  assert.equal(personalAmount(transactions[0], [group], transactions, index), 900);
  assert.equal(personalAmount(transactions[1], [group], transactions, index), -300);
});

test('ungrouped amounts remain unchanged', () => {
  assert.equal(personalAmount({ id: 'salary', amount: 1000, type: 'income' }, [], transactions), 1000);
});
