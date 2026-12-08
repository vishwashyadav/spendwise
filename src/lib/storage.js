// Storage boundary for Spendwise.
//
// UI/domain code works with a single Spendwise document. Adapters own transport
// and persistence details so Local SQLite and Cloud storage can be introduced
// without branching finance calculations or React screens.
export const COLLECTIONS = ['transactions','categoryMappings','expenseGroups','assetAdvances','people','splits','settlements'];

export function diffSpendwiseData(previous, next) {
  const upsert = {}, remove = {};
  let count = 0;
  for (const key of COLLECTIONS) {
    const before = new Map((previous?.[key] || []).map(row => [String(row.id), JSON.stringify(row)]));
    const seen = new Set(), updates = [];
    for (const row of next?.[key] || []) {
      const id = String(row.id);
      seen.add(id);
      if (before.get(id) !== JSON.stringify(row)) updates.push(row);
    }
    const deletes = [...before.keys()].filter(id => !seen.has(id));
    if (updates.length) upsert[key] = updates;
    if (deletes.length) remove[key] = deletes;
    count += updates.length + deletes.length;
  }
  const previousMeta = Object.fromEntries(Object.entries(previous || {}).filter(([key]) => !COLLECTIONS.includes(key)));
  const nextMeta = Object.fromEntries(Object.entries(next || {}).filter(([key]) => !COLLECTIONS.includes(key)));
  const meta = JSON.stringify(previousMeta) === JSON.stringify(nextMeta) ? undefined : nextMeta;
  return { upsert, delete: remove, meta, empty: !count && meta === undefined };
}

export function chunkSpendwiseChanges(diff, size = 1500) {
  const items = [];
  for (const [key, rows] of Object.entries(diff.upsert)) rows.forEach(row => items.push(['upsert', key, row]));
  for (const [key, ids] of Object.entries(diff.delete)) ids.forEach(id => items.push(['delete', key, id]));
  const chunks = [];
  for (let i = 0; i < Math.max(items.length, 1); i += size) {
    const body = { upsert: {}, delete: {} };
    if (i === 0 && diff.meta !== undefined) body.meta = diff.meta;
    for (const [kind, key, value] of items.slice(i, i + size)) (body[kind][key] ||= []).push(value);
    chunks.push(body);
  }
  return chunks;
}

// First production adapter: preserves the current authenticated Cloudflare API.
// Future adapters implement the same load/save contract for SQLite and native sync.
export function createCloudStorage({ fetchImpl = (...args) => fetch(...args) } = {}) {
  async function load() {
    return fetchImpl('/api/data', { cache: 'no-store' });
  }

  async function save(next, previous) {
    const send = async (url, options) => {
      const response = await fetchImpl(url, options);
      if (response.status === 401) {
        const error = new Error('Your session expired. Sign in again.');
        error.status = 401;
        throw error;
      }
      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        throw new Error(problem.error || 'Could not save your changes.');
      }
    };

    if (previous) {
      const diff = diffSpendwiseData(previous, next);
      if (diff.empty) return;
      for (const body of chunkSpendwiseChanges(diff)) {
        await send('/api/data', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
      }
    } else {
      await send('/api/data', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next)
      });
    }
  }

  return Object.freeze({ mode: 'cloud', load, save });
}
