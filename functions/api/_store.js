// Per-user storage of the Spendwise data document in D1.
//
// The frontend still works with one data document ({transactions, categoryMappings,
// expenseGroups, assetAdvances, categories, ...}). On save, the server compares it
// with what is stored for this user and writes only rows that changed. Every query
// is scoped by user_id.

const SPECS = {
  transactions: {
    table: 'transactions', order: 'date DESC, id',
    cols: [['date', 'date'], ['description', 'description'], ['payee', 'payee'], ['category', 'category'], ['subcategory', 'subcategory'], ['amount', 'amount', 'num'], ['type', 'type'], ['source', 'source'], ['reference', 'reference'], ['currency', 'currency']]
  },
  categoryMappings: {
    table: 'category_rules', order: 'created_at, id',
    cols: [['match_text', 'matchText'], ['category', 'category'], ['subcategory', 'subcategory'], ['effective_from', 'effectiveFrom'], ['effective_to', 'effectiveTo'], ['active', 'active', 'bool'], ['created_at', 'createdAt']]
  },
  expenseGroups: {
    table: 'expense_groups', order: 'created_at, id',
    cols: [['name', 'name'], ['category', 'category'], ['description', 'description'], ['created_at', 'createdAt'], ['transaction_ids', 'transactionIds', 'json']]
  },
  assetAdvances: {
    table: 'asset_advances', order: 'created_at, id',
    cols: [['name', 'name'], ['asset_type', 'assetType'], ['location', 'location'], ['seller', 'seller'], ['expected_value', 'expectedValue', 'num'], ['expected_date', 'expectedDate'], ['notes', 'notes'], ['status', 'status'], ['created_at', 'createdAt'], ['transaction_ids', 'transactionIds', 'json']]
  },
  people: {
    table: 'people', order: 'name COLLATE NOCASE, id',
    cols: [['name', 'name'], ['phone', 'phone'], ['created_at', 'createdAt']]
  },
  splits: {
    table: 'splits', order: 'date DESC, id',
    cols: [['transaction_id', 'transactionId'], ['title', 'title'], ['date', 'date'], ['total', 'total', 'num'], ['category', 'category'], ['subcategory', 'subcategory'], ['paid_by', 'paidBy'], ['method', 'method'], ['shares', 'shares', 'json'], ['note', 'note'], ['created_at', 'createdAt']]
  },
  settlements: {
    table: 'settlements', order: 'date DESC, id',
    cols: [['person_id', 'personId'], ['amount', 'amount', 'num'], ['date', 'date'], ['direction', 'direction'], ['transaction_id', 'transactionId'], ['note', 'note'], ['created_at', 'createdAt']]
  }
};
export const COLLECTIONS = Object.keys(SPECS);
const MAX_PARAMS = 100;     // D1 limit on bound parameters per statement
const BATCH_SIZE = 40;      // statements per db.batch call

const sortKeys = value => Array.isArray(value) ? value.map(sortKeys) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, sortKeys(value[k])])) : value;

function toValues(spec, userId, record) {
  const known = new Set(['id', ...spec.cols.map(c => c[1])]);
  const values = [userId, String(record.id)];
  for (const [, field, kind] of spec.cols) {
    const v = record[field];
    if (v === undefined || v === null) { values.push(null); continue; }
    if (kind === 'num') values.push(Number.isFinite(Number(v)) ? Number(v) : null);
    else if (kind === 'bool') values.push(v ? 1 : 0);
    else if (kind === 'json') values.push(JSON.stringify(v));
    else values.push(String(v));
  }
  // transactionDate mirrors date for almost every row; don't store it twice.
  const extra = Object.fromEntries(Object.entries(record).filter(([k, v]) => !known.has(k) && v !== undefined && !(k === 'transactionDate' && v === record.date)));
  values.push(Object.keys(extra).length ? JSON.stringify(sortKeys(extra)) : null);
  return values;
}

function fromRow(spec, row) {
  const record = row.extra ? JSON.parse(row.extra) : {};
  record.id = row.id;
  for (const [column, field, kind] of spec.cols) {
    const v = row[column];
    if (v === null || v === undefined) continue;
    record[field] = kind === 'num' ? Number(v) : kind === 'bool' ? !!v : kind === 'json' ? JSON.parse(v) : v;
  }
  return record;
}

const columnsOf = spec => ['user_id', 'id', ...spec.cols.map(c => c[0]), 'extra'];
const rowValues = (spec, row) => columnsOf(spec).map(c => row[c] ?? null);

export async function loadUserData(db, userId) {
  const reads = [db.prepare('SELECT data FROM user_meta WHERE user_id = ?').bind(userId)];
  for (const key of COLLECTIONS) reads.push(db.prepare(`SELECT * FROM ${SPECS[key].table} WHERE user_id = ? ORDER BY ${SPECS[key].order}`).bind(userId));
  const [meta, ...results] = await db.batch(reads);
  const base = meta.results[0] ? JSON.parse(meta.results[0].data) : {};
  const data = { schemaVersion: 1, rules: {}, ...base };
  COLLECTIONS.forEach((key, i) => { data[key] = results[i].results.map(row => fromRow(SPECS[key], row)); });
  return data;
}

/** Saves the full document for one user, writing only changed rows. Returns write counts. */
export async function saveUserData(db, userId, data, { allowWipe = false } = {}) {
  const statements = [];
  const counts = {};

  const meta = Object.fromEntries(Object.entries(data).filter(([k]) => !SPECS[k]));
  statements.push(db.prepare('INSERT INTO user_meta (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
    .bind(userId, JSON.stringify({ ...meta, schemaVersion: 1 }), new Date().toISOString()));

  const existingResults = await db.batch(COLLECTIONS.map(key => db.prepare(`SELECT * FROM ${SPECS[key].table} WHERE user_id = ?`).bind(userId)));

  COLLECTIONS.forEach((key, i) => {
    const spec = SPECS[key];
    const incoming = Array.isArray(data[key]) ? data[key] : [];
    const existing = new Map(existingResults[i].results.map(row => [row.id, JSON.stringify(rowValues(spec, row))]));
    if (key === 'transactions' && !incoming.length && existing.size > 25 && !allowWipe) {
      throw Object.assign(new Error('Refusing to delete all transactions in one save. Reload the app and try again.'), { status: 409 });
    }
    const seen = new Set();
    const upserts = [];
    for (const record of incoming) {
      if (!record || typeof record !== 'object') continue;
      if (record.id === undefined || record.id === null || record.id === '') record.id = crypto.randomUUID();
      const id = String(record.id);
      if (seen.has(id)) continue;
      seen.add(id);
      const values = toValues(spec, userId, record);
      if (existing.get(id) !== JSON.stringify(values)) upserts.push(values);
    }
    const deletes = [...existing.keys()].filter(id => !seen.has(id));
    counts[key] = { upserted: upserts.length, deleted: deletes.length, total: seen.size };

    const columns = columnsOf(spec);
    const perStatement = Math.max(1, Math.floor(MAX_PARAMS / columns.length));
    for (let start = 0; start < upserts.length; start += perStatement) {
      const chunk = upserts.slice(start, start + perStatement);
      const placeholders = chunk.map(() => '(' + columns.map(() => '?').join(', ') + ')').join(', ');
      statements.push(db.prepare(`INSERT OR REPLACE INTO ${spec.table} (${columns.join(', ')}) VALUES ${placeholders}`).bind(...chunk.flat()));
    }
    for (let start = 0; start < deletes.length; start += MAX_PARAMS - 1) {
      const chunk = deletes.slice(start, start + MAX_PARAMS - 1);
      statements.push(db.prepare(`DELETE FROM ${spec.table} WHERE user_id = ? AND id IN (${chunk.map(() => '?').join(', ')})`).bind(userId, ...chunk));
    }
  });

  for (let start = 0; start < statements.length; start += BATCH_SIZE) await db.batch(statements.slice(start, start + BATCH_SIZE));
  return counts;
}

/**
 * Applies a client-computed change set: { meta?, upsert: {collection: [records]}, delete: {collection: [ids]} }.
 * Work is proportional to the change, not to the size of the user's data.
 */
export const MAX_PATCH_ROWS = 2000;
export async function applyChanges(db, userId, changes) {
  const upsert = changes?.upsert || {}, remove = changes?.delete || {};
  for (const key of [...Object.keys(upsert), ...Object.keys(remove)]) {
    if (!SPECS[key]) throw Object.assign(new Error('Unknown collection: ' + key), { status: 400 });
  }
  const rows = Object.values(upsert).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0) + Object.values(remove).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0);
  if (rows > MAX_PATCH_ROWS) throw Object.assign(new Error('Too many changes in one request.'), { status: 413 });
  if ((remove.transactions || []).length > 500) throw Object.assign(new Error('Refusing to delete more than 500 transactions at once.'), { status: 409 });

  const statements = [];
  if (changes.meta && typeof changes.meta === 'object') {
    const meta = Object.fromEntries(Object.entries(changes.meta).filter(([k]) => !SPECS[k]));
    statements.push(db.prepare('INSERT INTO user_meta (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
      .bind(userId, JSON.stringify({ ...meta, schemaVersion: 1 }), new Date().toISOString()));
  }
  const counts = {};
  for (const key of COLLECTIONS) {
    const spec = SPECS[key];
    const list = (Array.isArray(upsert[key]) ? upsert[key] : []).filter(r => r && typeof r === 'object' && r.id !== undefined && r.id !== null && r.id !== '');
    const ids = (Array.isArray(remove[key]) ? remove[key] : []).map(String);
    counts[key] = { upserted: list.length, deleted: ids.length };
    const columns = columnsOf(spec);
    const perStatement = Math.max(1, Math.floor(MAX_PARAMS / columns.length));
    for (let start = 0; start < list.length; start += perStatement) {
      const chunk = list.slice(start, start + perStatement).map(r => toValues(spec, userId, r));
      statements.push(db.prepare(`INSERT OR REPLACE INTO ${spec.table} (${columns.join(', ')}) VALUES ${chunk.map(() => '(' + columns.map(() => '?').join(', ') + ')').join(', ')}`).bind(...chunk.flat()));
    }
    for (let start = 0; start < ids.length; start += MAX_PARAMS - 1) {
      const chunk = ids.slice(start, start + MAX_PARAMS - 1);
      statements.push(db.prepare(`DELETE FROM ${spec.table} WHERE user_id = ? AND id IN (${chunk.map(() => '?').join(', ')})`).bind(userId, ...chunk));
    }
  }
  for (let start = 0; start < statements.length; start += BATCH_SIZE) await db.batch(statements.slice(start, start + BATCH_SIZE));
  return counts;
}

export function validateDocument(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.transactions)) return 'Invalid Spendwise data format.';
  if (data.transactions.length > 20000) return 'Transaction limit exceeded.';
  for (const key of COLLECTIONS) if (data[key] !== undefined && !Array.isArray(data[key])) return `Invalid ${key} list.`;
  return null;
}

export async function deleteUserData(db, userId) {
  await db.batch([
    db.prepare('DELETE FROM user_meta WHERE user_id = ?').bind(userId),
    ...COLLECTIONS.map(key => db.prepare(`DELETE FROM ${SPECS[key].table} WHERE user_id = ?`).bind(userId))
  ]);
}
