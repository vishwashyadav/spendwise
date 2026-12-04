const cents = value => Math.round((Number(value) || 0) * 100);
const dollars = value => Math.round(value) / 100;
const isIncome = transaction => transaction?.type === 'income';
const transactionDate = transaction => transaction?.date || transaction?.transactionDate || '';

/**
 * Return each participant's share in INR. Equal splits round down to cents and
 * assign the remaining cents to the person who paid (participant id "me").
 */
export function splitShares(group, billTotal) {
  const people = Array.isArray(group?.participants) ? group.participants : [];
  if (!people.length) return {};
  if (group?.splitMethod !== 'custom') {
    const totalCents = Math.max(0, cents(billTotal));
    const base = Math.floor(totalCents / people.length);
    const shares = Object.fromEntries(people.map(person => [person.id, dollars(base)]));
    const remainder = totalCents - base * people.length;
    if (remainder) {
      const me = people.find(person => person.id === 'me');
      if (me) shares.me = dollars(cents(shares.me) + remainder);
      else shares[people[0].id] = dollars(cents(shares[people[0].id]) + remainder);
    }
    return shares;
  }
  return Object.fromEntries(people.map(person => [person.id, dollars(cents(person.share))]));
}

/** Calculate the bill, each person's paid amount, and remaining balance. */
export function groupLedger(group, transactions = []) {
  const ids = new Set(group?.transactionIds || []);
  const members = transactions.filter(transaction => ids.has(transaction.id));
  const billCents = members.filter(transaction => !isIncome(transaction))
    .reduce((sum, transaction) => sum + cents(transaction.amount), 0);
  const billTotal = dollars(billCents);
  const shares = splitShares(group, billTotal);
  const participants = Array.isArray(group?.participants) ? group.participants : [];
  const settlementRows = Array.isArray(group?.settlements) ? group.settlements : [];
  const paidByPerson = new Map();
  settlementRows.forEach(settlement => {
    const id = settlement.participantId;
    paidByPerson.set(id, (paidByPerson.get(id) || 0) + cents(settlement.amount));
  });
  // Older split groups may have linked income transactions but no settlement
  // metadata. Count those credits against non-owner participants as a fallback.
  if (!settlementRows.length && group?.kind === 'split') {
    members.filter(isIncome).forEach(transaction => {
      const person = participants.find(candidate => candidate.id !== 'me' &&
        String(transaction.payee || transaction.description || '').toLowerCase().includes(String(candidate.name || '').toLowerCase()));
      if (person) paidByPerson.set(person.id, (paidByPerson.get(person.id) || 0) + cents(transaction.amount));
    });
  }
  const perPerson = participants.map(person => {
    const shareCents = cents(shares[person.id]);
    const paidCents = paidByPerson.get(person.id) || 0;
    const remainingCents = shareCents - paidCents;
    const status = remainingCents < 0 ? 'overpaid' : remainingCents === 0 ? 'settled' : paidCents > 0 ? 'partial' : 'pending';
    return {
      id: person.id,
      name: person.name || (person.id === 'me' ? 'You' : 'Participant'),
      share: dollars(shareCents),
      paid: dollars(paidCents),
      remaining: dollars(remainingCents),
      status
    };
  });
  const myShare = dollars(cents(shares.me));
  const othersShare = dollars(perPerson.filter(person => person.id !== 'me').reduce((sum, person) => sum + cents(person.share), 0));
  const collected = dollars(perPerson.filter(person => person.id !== 'me').reduce((sum, person) => sum + cents(person.paid), 0));
  const outstanding = dollars(perPerson.filter(person => person.id !== 'me').reduce((sum, person) => sum + Math.max(0, cents(person.remaining)), 0));
  return { billTotal, myShare, othersShare, collected, outstanding, perPerson };
}

/** Build a transaction-to-group index for repeated personal amount lookups. */
export function buildGroupIndex(groups = []) {
  const index = new Map();
  (Array.isArray(groups) ? groups : []).forEach(group => {
    (group?.transactionIds || []).forEach(id => index.set(id, group));
  });
  return index;
}

const cachedIndexes = new WeakMap();
function getGroupIndex(groups, transactions) {
  if (!Array.isArray(groups) || !Array.isArray(transactions)) return buildGroupIndex(groups);
  let transactionIndexes = cachedIndexes.get(groups);
  if (!transactionIndexes) {
    transactionIndexes = new WeakMap();
    cachedIndexes.set(groups, transactionIndexes);
  }
  let index = transactionIndexes.get(transactions);
  if (!index) {
    index = buildGroupIndex(groups);
    transactionIndexes.set(transactions, index);
  }
  return index;
}

/**
 * Return the signed amount that contributes to personal cash-flow totals.
 * Reimbursement credits are negative expenses; split repayments are neither
 * income nor expense. Pass a prebuilt index to avoid rebuilding it in loops.
 */
export function personalAmount(transaction, groups = [], transactions = [], groupIndex) {
  const index = groupIndex || getGroupIndex(groups, transactions);
  const group = index.get(transaction?.id);
  const amountCents = cents(transaction?.amount);
  if (!group) return dollars(amountCents);
  if (group.kind === 'split') {
    if (isIncome(transaction)) return 0;
    const ledger = groupLedger(group, transactions);
    if (!ledger.billTotal) return 0;
    return dollars(Math.round(amountCents * (cents(ledger.myShare) / cents(ledger.billTotal))));
  }
  return isIncome(transaction) ? dollars(-amountCents) : dollars(amountCents);
}

/** Return a reusable accounting context for dashboards and server tools. */
export function createGroupAccounting(groups = [], transactions = []) {
  const index = buildGroupIndex(groups);
  return {
    index,
    amount: transaction => personalAmount(transaction, groups, transactions, index),
    ledger: group => groupLedger(group, transactions)
  };
}

export const groupBillDate = (group, transactions = []) => {
  const ids = new Set(group?.transactionIds || []);
  return transactions.filter(transaction => ids.has(transaction.id) && !isIncome(transaction))
    .map(transactionDate).filter(Boolean).sort()[0] || '';
};
