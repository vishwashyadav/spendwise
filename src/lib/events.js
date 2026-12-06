// Event mode: pure helpers shared by the API (functions/api/events) and the UI.
// Nothing here touches personal transactions.

export const ENTRY_TYPES = ['collection', 'expense', 'advance', 'advance_return'];
export const ENTRY_LABELS = {
  collection: 'Collection',
  expense: 'Expense',
  advance: 'Advance given',
  advance_return: 'Advance returned'
};
export const EVENT_ROLES = ['admin', 'viewer'];
export const DEFAULT_EVENT_CATEGORIES = ['Ground / venue', 'Equipment', 'Trophies & prizes', 'Food & drinks', 'Umpires / officials', 'Travel', 'Printing & banners', 'Other'];

const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const clean = (v, max = 120) => String(v ?? '').trim().slice(0, max);

/**
 * Validates and normalises one entry coming from a client.
 * - collection: money received; `party` = who paid (team / person / sponsor).
 * - expense: money spent; `party` = vendor; `holder` set when it was paid out of someone's advance.
 * - advance: cash handed to a volunteer; `holder` = who received it.
 * - advance_return: unspent advance handed back; `holder` = who returned it.
 */
export function normaliseEntry(input) {
  if (!input || typeof input !== 'object') return { error: 'Invalid entry.' };
  const type = String(input.type || '');
  if (!ENTRY_TYPES.includes(type)) return { error: 'Pick a valid entry type.' };
  const amount = round2(input.amount);
  if (!(amount > 0) || amount > 1e9) return { error: 'Enter an amount greater than 0.' };
  const date = clean(input.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'Enter a valid date.' };
  const holder = clean(input.holder, 80);
  if ((type === 'advance' || type === 'advance_return') && !holder) return { error: 'Say who holds the advance.' };
  return {
    entry: {
      type, amount, date,
      category: type === 'expense' ? (clean(input.category, 60) || 'Other') : clean(input.category, 60),
      party: clean(input.party, 80),
      holder: type === 'collection' ? '' : holder,
      note: clean(input.note, 300)
    }
  };
}

/** Totals for an event. budgetLines: [{category, amount}], entries: normalised entries. */
export function eventSummary(entries = [], budgetLines = [], fallbackBudget = 0) {
  let collected = 0, spent = 0, spentFromAdvances = 0, advancesGiven = 0, advancesReturned = 0;
  const byCategory = new Map();
  const holders = new Map();
  const holder = name => { if (!holders.has(name)) holders.set(name, { name, given: 0, spent: 0, returned: 0 }); return holders.get(name); };

  for (const e of entries) {
    const amount = Number(e.amount) || 0;
    if (e.type === 'collection') collected += amount;
    else if (e.type === 'expense') {
      spent += amount;
      const cat = e.category || 'Other';
      byCategory.set(cat, (byCategory.get(cat) || 0) + amount);
      if (e.holder) { spentFromAdvances += amount; holder(e.holder).spent += amount; }
    } else if (e.type === 'advance') { advancesGiven += amount; holder(e.holder).given += amount; }
    else if (e.type === 'advance_return') { advancesReturned += amount; holder(e.holder).returned += amount; }
  }

  const planned = new Map();
  for (const line of budgetLines) planned.set(line.category || 'Other', (planned.get(line.category || 'Other') || 0) + (Number(line.amount) || 0));
  const plannedTotal = [...planned.values()].reduce((a, b) => a + b, 0);
  const budget = plannedTotal > 0 ? plannedTotal : (Number(fallbackBudget) || 0);

  const categories = [...new Set([...planned.keys(), ...byCategory.keys()])].map(category => {
    const p = round2(planned.get(category) || 0), a = round2(byCategory.get(category) || 0);
    return { category, planned: p, actual: a, remaining: round2(p - a), over: p > 0 && a > p };
  }).sort((x, y) => y.actual - x.actual || y.planned - x.planned);

  const advanceHolders = [...holders.values()].map(h => ({
    name: h.name, given: round2(h.given), spent: round2(h.spent), returned: round2(h.returned),
    // Positive: holder still has this much to spend or return. Negative: they spent out of pocket and are owed it.
    balance: round2(h.given - h.spent - h.returned)
  })).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));

  const outstandingAdvances = round2(advancesGiven - spentFromAdvances - advancesReturned);
  return {
    budget: round2(budget),
    collected: round2(collected),
    spent: round2(spent),
    budgetLeft: round2(budget - spent),
    // Cash with the organiser: what came in, minus what they paid directly, minus cash handed out, plus cash handed back.
    cashInHand: round2(collected - (spent - spentFromAdvances) - advancesGiven + advancesReturned),
    outstandingAdvances,
    net: round2(collected - spent),
    categories,
    advanceHolders,
    entryCount: entries.length
  };
}

/** Maps a CSV row (any reasonable headers) to an entry draft. */
export function csvRowToEntry(row) {
  const pick = (...keys) => { for (const k of Object.keys(row)) if (keys.includes(k.trim().toLowerCase())) return row[k]; return ''; };
  const rawType = String(pick('type', 'entry type', 'kind') || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const typeMap = { collection: 'collection', collected: 'collection', income: 'collection', received: 'collection', credit: 'collection', expense: 'expense', spent: 'expense', debit: 'expense', payment: 'expense', advance: 'advance', advance_given: 'advance', advance_return: 'advance_return', advance_returned: 'advance_return', returned: 'advance_return', return: 'advance_return' };
  const rawDate = String(pick('date', 'transaction date') || '').trim();
  let date = rawDate;
  const dmy = rawDate.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) date = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return normaliseEntry({
    type: typeMap[rawType] || rawType,
    amount: String(pick('amount', 'value', 'amount (inr)') || '').replace(/[₹,\s]/g, ''),
    date,
    category: pick('category', 'head'),
    party: pick('party', 'paid by', 'from', 'vendor', 'paid to', 'payee', 'name'),
    holder: pick('holder', 'advance holder', 'volunteer'),
    note: pick('note', 'notes', 'description', 'remarks')
  });
}
