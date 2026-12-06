// Split bills: who paid, everyone's share, and settlements between you and other people.
//
// Data (stored per user):
//   people:      { id, name, phone?, createdAt }
//   splits:      { id, transactionId|null, title, date, total, category, subcategory,
//                  paidBy: 'me' | personId, method: 'equal'|'exact'|'percent'|'shares',
//                  shares: [{ personId: 'me' | id, amount, value? }], note?, createdAt }
//   settlements: { id, personId, amount, date, direction: 'in' (they paid me) | 'out' (I paid them),
//                  transactionId|null, note?, createdAt }
//
// Balance with a person: positive = they owe you, negative = you owe them.

export const ME = 'me';
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const rupees = n => '₹' + round2(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

/**
 * Turns the person's inputs into exact rupee shares that add up to the total.
 * Rounding leftovers (paise) go to the first participant so the sum is always exact.
 */
export function computeShares(total, method, participants, values = {}) {
  total = round2(total);
  const ids = [...new Set(participants)];
  if (!ids.length || !(total > 0)) return { shares: [], error: 'Add at least one person and an amount.' };
  let raw;
  if (method === 'exact') {
    raw = ids.map(id => round2(values[id]));
    const sum = round2(raw.reduce((a, b) => a + b, 0));
    if (Math.abs(sum - total) > 0.009) return { shares: ids.map((id, i) => ({ personId: id, amount: raw[i], value: raw[i] })), error: `Amounts add up to ${rupees(sum)}, not ${rupees(total)} (${rupees(Math.abs(total - sum))} ${sum < total ? 'left' : 'too much'}).`, remaining: round2(total - sum) };
  } else if (method === 'percent') {
    const pct = ids.map(id => Number(values[id]) || 0);
    const sum = pct.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 100) > 0.001) return { shares: ids.map((id, i) => ({ personId: id, amount: round2(total * pct[i] / 100), value: pct[i] })), error: `Percentages add up to ${round2(sum)}%, not 100%.`, remaining: round2(100 - sum) };
    raw = pct.map(p => Math.floor(total * p) / 100);
  } else if (method === 'shares') {
    const w = ids.map(id => Math.max(0, Number(values[id]) || 0));
    const sum = w.reduce((a, b) => a + b, 0);
    if (!(sum > 0)) return { shares: [], error: 'Give at least one person a share.' };
    raw = w.map(x => Math.floor(total * 100 * x / sum) / 100);
  } else {
    raw = ids.map(() => Math.floor(total * 100 / ids.length) / 100);
  }
  if (method !== 'exact') {
    const leftover = round2(total - raw.reduce((a, b) => a + b, 0));
    raw[0] = round2(raw[0] + leftover);
  }
  return { shares: ids.map((id, i) => ({ personId: id, amount: raw[i], value: method === 'equal' ? undefined : (method === 'exact' ? raw[i] : Number(values[id]) || 0) })), error: '' };
}

export const shareOf = (split, personId) => round2((split.shares || []).find(s => s.personId === personId)?.amount || 0);

/** Net balance with each person, plus totals. */
export function balances(people, splits, settlements) {
  const map = new Map((people || []).map(p => [p.id, 0]));
  const add = (id, n) => map.set(id, round2((map.get(id) || 0) + n));
  for (const s of splits || []) {
    if (s.paidBy === ME) {
      for (const share of s.shares || []) if (share.personId !== ME) add(share.personId, share.amount);
    } else if (s.paidBy) {
      add(s.paidBy, -shareOf(s, ME));
    }
  }
  for (const st of settlements || []) add(st.personId, st.direction === 'in' ? -st.amount : st.amount);
  let owedToMe = 0, iOwe = 0;
  for (const v of map.values()) { if (v > 0) owedToMe += v; else iOwe -= v; }
  return { byPerson: map, owedToMe: round2(owedToMe), iOwe: round2(iOwe), net: round2(owedToMe - iOwe) };
}

/** Everything involving one person, newest first, with the running balance after each item. */
export function ledger(personId, splits, settlements) {
  const items = [];
  for (const s of splits || []) {
    let effect = 0;
    if (s.paidBy === ME) effect = shareOf(s, personId);
    else if (s.paidBy === personId) effect = -shareOf(s, ME);
    else continue;
    if (!effect && !(s.shares || []).some(x => x.personId === personId)) continue;
    items.push({ kind: 'split', id: s.id, date: s.date || '', title: s.title, effect, split: s });
  }
  for (const st of settlements || []) {
    if (st.personId !== personId) continue;
    items.push({ kind: 'settlement', id: st.id, date: st.date || '', title: st.direction === 'in' ? 'They paid you' : 'You paid them', effect: st.direction === 'in' ? -st.amount : st.amount, settlement: st });
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'split' ? -1 : 1));
  let running = 0;
  for (const it of items) { running = round2(running + it.effect); it.balance = running; }
  return items.reverse();
}

/**
 * The view of transactions used for totals: split payments count only your share,
 * shares of payments someone else made are added as virtual expenses, and money
 * moved to settle up is left out of both spending and income.
 */
export function effectiveTransactions(transactions, splits, settlements) {
  const byTx = new Map((splits || []).filter(s => s.transactionId).map(s => [s.transactionId, s]));
  const settledTx = new Set((settlements || []).filter(s => s.transactionId).map(s => s.transactionId));
  const out = [];
  for (const t of transactions || []) {
    if (settledTx.has(t.id)) continue;
    const s = byTx.get(t.id);
    if (s && s.paidBy === ME && Number(s.total) > 0) {
      const scale = (Number(t.amount) || 0) / Number(s.total);
      out.push({ ...t, amount: round2(shareOf(s, ME) * scale), fullAmount: t.amount, splitId: s.id });
    } else out.push(t);
  }
  for (const s of splits || []) {
    if (s.paidBy === ME || s.transactionId) continue;
    const mine = shareOf(s, ME);
    if (mine > 0) out.push({ id: 'split:' + s.id, virtual: true, date: s.date, transactionDate: s.date, description: s.title, payee: '', category: s.category || 'Other', subcategory: s.subcategory || '', amount: mine, type: 'expense', splitId: s.id });
  }
  return out;
}

const firstName = name => String(name || '').trim().split(/\s+/)[0].toLowerCase();

/**
 * Suggests transactions that look like a person settling up: same amount as what is
 * owed (or any open split share), the person's name in the payee or description,
 * not already linked, and dated on or after their oldest open item.
 */
export function suggestSettlement(person, balance, transactions, splits, settlements) {
  if (!person || !balance) return null;
  const linked = new Set([...(settlements || []).map(s => s.transactionId), ...(splits || []).map(s => s.transactionId)].filter(Boolean));
  const name = firstName(person.name);
  if (name.length < 2) return null;
  const wantType = balance > 0 ? 'income' : 'expense';
  const amount = Math.abs(balance);
  const earliest = (splits || []).filter(s => s.paidBy === person.id || (s.paidBy === ME && (s.shares || []).some(x => x.personId === person.id))).map(s => s.date || '').sort()[0] || '';
  const candidates = (transactions || []).filter(t => !linked.has(t.id) && (t.type === 'income') === (wantType === 'income') && Math.abs((Number(t.amount) || 0) - amount) < 0.01 && (t.date || '') >= earliest && `${t.payee || ''} ${t.description || ''}`.toLowerCase().includes(name));
  return candidates.sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;
}

export function settlementCandidates(person, direction, transactions, splits, settlements) {
  const linked = new Set([...(settlements || []).map(s => s.transactionId), ...(splits || []).map(s => s.transactionId)].filter(Boolean));
  const name = firstName(person?.name);
  return (transactions || [])
    .filter(t => !linked.has(t.id) && (direction === 'in' ? t.type === 'income' : t.type !== 'income'))
    .map(t => ({ t, named: name && `${t.payee || ''} ${t.description || ''}`.toLowerCase().includes(name) }))
    .sort((a, b) => Number(b.named) - Number(a.named) || String(b.t.date).localeCompare(String(a.t.date)))
    .slice(0, 50).map(x => x.t);
}

/** Removes a transaction's split; settlements linked to it stay but become "cash". */
export function detachTransaction(transactionId, splits, settlements) {
  return {
    splits: (splits || []).filter(s => s.transactionId !== transactionId),
    settlements: (settlements || []).map(s => s.transactionId === transactionId ? { ...s, transactionId: null } : s)
  };
}
