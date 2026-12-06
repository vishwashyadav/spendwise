// Database schema for Spendwise on Cloudflare D1 (SQLite).
// Tables are created on first use, so a fresh D1 database needs no manual SQL.
// Bump SCHEMA_VERSION and add statements to MIGRATIONS for future changes.

export const SCHEMA_VERSION = 3;

const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    password_iterations INTEGER NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    ai_enabled INTEGER NOT NULL DEFAULT 0,
    session_version INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_login_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS invites (
    code TEXT PRIMARY KEY,
    note TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_by TEXT,
    used_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    first_at INTEGER NOT NULL
  )`,
  // Small per-user settings: categories, subcategories, legacy payee rules.
  `CREATE TABLE IF NOT EXISTS user_meta (
    user_id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    date TEXT, description TEXT, payee TEXT, category TEXT, subcategory TEXT,
    amount REAL, type TEXT, source TEXT, reference TEXT, currency TEXT,
    extra TEXT,
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS transactions_user_date ON transactions (user_id, date)`,
  `CREATE TABLE IF NOT EXISTS category_rules (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    match_text TEXT, category TEXT, subcategory TEXT,
    effective_from TEXT, effective_to TEXT, active INTEGER, created_at TEXT,
    extra TEXT,
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS expense_groups (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT, category TEXT, description TEXT, created_at TEXT, transaction_ids TEXT,
    extra TEXT,
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS asset_advances (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT, asset_type TEXT, location TEXT, seller TEXT, expected_value REAL,
    expected_date TEXT, notes TEXT, status TEXT, created_at TEXT, transaction_ids TEXT,
    extra TEXT,
    PRIMARY KEY (user_id, id)
  )`,
  // v2: split bills
  `CREATE TABLE IF NOT EXISTS people (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    name TEXT, phone TEXT, created_at TEXT,
    extra TEXT,
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS splits (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    transaction_id TEXT, title TEXT, date TEXT, total REAL, category TEXT, subcategory TEXT,
    paid_by TEXT, method TEXT, shares TEXT, note TEXT, created_at TEXT,
    extra TEXT,
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS splits_user_tx ON splits (user_id, transaction_id)`,
  `CREATE TABLE IF NOT EXISTS settlements (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    person_id TEXT, amount REAL, date TEXT, direction TEXT, transaction_id TEXT, note TEXT, created_at TEXT,
    extra TEXT,
    PRIMARY KEY (user_id, id)
  )`,
  // v3: event mode (tournaments, functions, trips). Separate from personal data:
  // nothing in loadUserData/saveUserData reads or writes these tables.
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT, description TEXT, start_date TEXT, end_date TEXT,
    budget REAL, status TEXT NOT NULL DEFAULT 'active',
    share_token TEXT UNIQUE,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS event_members (
    event_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    added_by TEXT, added_at TEXT NOT NULL,
    PRIMARY KEY (event_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS event_members_user ON event_members (user_id)`,
  `CREATE TABLE IF NOT EXISTS event_entries (
    event_id TEXT NOT NULL,
    id TEXT NOT NULL,
    type TEXT NOT NULL, amount REAL NOT NULL, date TEXT, category TEXT, party TEXT, holder TEXT, note TEXT,
    created_by TEXT, created_at TEXT NOT NULL, updated_by TEXT, updated_at TEXT,
    PRIMARY KEY (event_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS event_entries_date ON event_entries (event_id, date)`,
  `CREATE TABLE IF NOT EXISTS event_budget_lines (
    event_id TEXT NOT NULL,
    id TEXT NOT NULL,
    category TEXT NOT NULL, amount REAL NOT NULL,
    PRIMARY KEY (event_id, id)
  )`,
  `CREATE TABLE IF NOT EXISTS event_audit (
    event_id TEXT NOT NULL,
    id TEXT NOT NULL,
    at TEXT NOT NULL, user_id TEXT, user_name TEXT, action TEXT NOT NULL, detail TEXT,
    PRIMARY KEY (event_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS event_audit_at ON event_audit (event_id, at)`,
  `CREATE TABLE IF NOT EXISTS schema_info (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)`
];

let ready = null;

export function ensureSchema(db) {
  if (!ready) {
    ready = (async () => {
      const row = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_info'").first().catch(() => null);
      if (row) {
        const info = await db.prepare('SELECT version FROM schema_info WHERE id = 1').first().catch(() => null);
        if (info && info.version >= SCHEMA_VERSION) return;
      }
      await db.batch(TABLES.map(sql => db.prepare(sql)));
      await db.prepare('INSERT INTO schema_info (id, version) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version').bind(SCHEMA_VERSION).run();
    })().catch(error => { ready = null; throw error; });
  }
  return ready;
}
