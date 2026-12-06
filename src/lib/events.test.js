import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseEntry, eventSummary, csvRowToEntry } from './events.js';

const e = (type, amount, extra = {}) => normaliseEntry({ type, amount, date: '2027-01-05', ...extra }).entry;

test('normaliseEntry validates type, amount, date and advance holder', () => {
  assert.match(normaliseEntry({ type: 'nope', amount: 1, date: '2027-01-01' }).error, /type/);
  assert.match(normaliseEntry({ type: 'expense', amount: 0, date: '2027-01-01' }).error, /amount/);
  assert.match(normaliseEntry({ type: 'expense', amount: 5, date: '05/01/2027' }).error, /date/);
  assert.match(normaliseEntry({ type: 'advance', amount: 5, date: '2027-01-01' }).error, /advance/);
  assert.equal(e('expense', 10).category, 'Other');
  assert.equal(e('collection', 10, { holder: 'Ravi' }).holder, '', 'collections never carry a holder');
});

test('eventSummary: cash in hand, advances and budget', () => {
  const entries = [
    e('collection', 10000, { party: 'Team A' }),
    e('collection', 5000, { party: 'Sponsor' }),
    e('expense', 4000, { category: 'Ground' }),
    e('advance', 3000, { holder: 'Ravi' }),
    e('expense', 1200, { category: 'Food', holder: 'Ravi' }),
    e('advance_return', 500, { holder: 'Ravi' })
  ];
  const s = eventSummary(entries, [{ category: 'Ground', amount: 3000 }, { category: 'Food', amount: 2000 }]);
  assert.equal(s.collected, 15000);
  assert.equal(s.spent, 5200);
  assert.equal(s.budget, 5000);
  assert.equal(s.budgetLeft, -200);
  assert.equal(s.cashInHand, 15000 - 4000 - 3000 + 500);
  assert.equal(s.outstandingAdvances, 1300);
  assert.equal(s.cashInHand + s.outstandingAdvances, s.collected - s.spent, 'all money is accounted for');
  assert.deepEqual(s.advanceHolders[0], { name: 'Ravi', given: 3000, spent: 1200, returned: 500, balance: 1300 });
  assert.equal(s.categories.find(c => c.category === 'Ground').over, true);
});

test('eventSummary falls back to the single event budget when there is no plan', () => {
  assert.equal(eventSummary([e('expense', 100)], [], 2500).budgetLeft, 2400);
});

test('csvRowToEntry understands common headers and dd/mm/yyyy', () => {
  const r = csvRowToEntry({ Date: '05/01/2027', Type: 'Expense', 'Amount': '₹1,250', Category: 'Trophies', 'Paid to': 'Sharma Sports' });
  assert.deepEqual(r.entry, { type: 'expense', amount: 1250, date: '2027-01-05', category: 'Trophies', party: 'Sharma Sports', holder: '', note: '' });
  assert.equal(csvRowToEntry({ Date: '2027-01-05', Type: 'Advance returned', Amount: '200', Holder: 'Ravi' }).entry.type, 'advance_return');
  assert.ok(csvRowToEntry({ Date: '2027-01-05', Type: 'Refund', Amount: '200' }).error);
});
