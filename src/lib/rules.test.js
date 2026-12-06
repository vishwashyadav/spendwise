import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleFor, classify, ruleMatches, validateRule, describeAmountRange } from './rules.js';

const tx = (amount, extra = {}) => ({ payee: 'Swiggy', description: 'Paid to Swiggy', date: '2026-11-10', amount, ...extra });
const anySwiggy = { id: 'a', matchText: 'swiggy', category: 'Food & Dining', subcategory: 'Delivery' };
const bigSwiggy = { id: 'b', matchText: 'swiggy', category: 'Entertainment', subcategory: 'Parties', minAmount: 2000 };
const smallSwiggy = { id: 'c', matchText: 'swiggy', category: 'Food & Dining', subcategory: 'Snacks', maxAmount: 199 };

test('amount range limits a rule, inclusive at both ends', () => {
  assert.equal(ruleMatches(bigSwiggy, tx(1999)), false);
  assert.equal(ruleMatches(bigSwiggy, tx(2000)), true);
  assert.equal(ruleMatches(smallSwiggy, tx(199)), true);
  assert.equal(ruleMatches(smallSwiggy, tx(200)), false);
  assert.equal(ruleMatches({ ...anySwiggy, minAmount: 100, maxAmount: 500 }, tx(500)), true);
  assert.equal(ruleMatches({ ...anySwiggy, minAmount: '', maxAmount: '' }, tx(5)), true, 'empty strings mean no limit');
});

test('a rule with an amount range wins over a general rule for the same text', () => {
  const rules = [anySwiggy, bigSwiggy, smallSwiggy];
  assert.equal(ruleFor(tx(2500), rules).id, 'b');
  assert.equal(ruleFor(tx(150), rules).id, 'c');
  assert.equal(ruleFor(tx(800), rules).id, 'a');
});

test('classify returns the rule subcategory too', () => {
  assert.deepEqual(
    (({ category, subcategory }) => ({ category, subcategory }))(classify(tx(2500), [anySwiggy, bigSwiggy])),
    { category: 'Entertainment', subcategory: 'Parties' }
  );
  const none = classify({ payee: 'Unknown', amount: 10, category: 'Travel', subcategory: 'Cabs' }, [anySwiggy]);
  assert.equal(none.category, 'Travel');
  assert.equal(none.subcategory, 'Cabs', 'no rule leaves the transaction as it is');
  const legacy = classify({ payee: 'Uber India', amount: 10, category: 'Other' }, [], { uber: 'Transport' });
  assert.equal(legacy.category, 'Transport');
});

test('dates still apply; later start date wins when ranges tie', () => {
  const old = { id: 'o', matchText: 'swiggy', category: 'Food & Dining', effectiveTo: '2026-06-30' };
  const fresh = { id: 'n', matchText: 'swiggy', category: 'Groceries', effectiveFrom: '2026-07-01' };
  assert.equal(ruleFor(tx(100, { date: '2026-05-01' }), [old, fresh]).id, 'o');
  assert.equal(ruleFor(tx(100), [old, fresh]).id, 'n');
});

test('income amounts are compared by size', () => {
  assert.equal(ruleMatches({ ...anySwiggy, minAmount: 100 }, tx(-150)), true);
});

test('validation and labels', () => {
  assert.equal(validateRule({ matchText: 'x', minAmount: 500, maxAmount: 100 }), 'The minimum amount must be less than or equal to the maximum.');
  assert.equal(validateRule({ matchText: 'x', minAmount: -1 }), 'Amounts must be zero or more.');
  assert.equal(validateRule({ matchText: 'x', minAmount: '', maxAmount: 100 }), '');
  const f = n => '₹' + n;
  assert.equal(describeAmountRange({ minAmount: 100, maxAmount: 500 }, f), '₹100 – ₹500');
  assert.equal(describeAmountRange({ minAmount: 100 }, f), '₹100 or more');
  assert.equal(describeAmountRange({ maxAmount: 500 }, f), 'Up to ₹500');
  assert.equal(describeAmountRange({}, f), '');
});
