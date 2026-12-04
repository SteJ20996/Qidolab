// The account tables, created on first use so a new D1 database needs no manual step.
// Keep these statements identical to worker/migrations/0001_accounts.sql.
export const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL, last_login_at INTEGER, password_changed_at INTEGER, age_checked_at INTEGER NOT NULL, disabled INTEGER NOT NULL DEFAULT 0, facts_rev INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS sessions (id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id)',
  'CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions (expires_at)',
  'CREATE TABLE IF NOT EXISTS facts (user_id INTEGER NOT NULL, fact TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, fact)) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS reset_tokens (id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, locked_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL) WITHOUT ROWID',
  "CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, admin TEXT NOT NULL, action TEXT NOT NULL, user_id INTEGER, detail TEXT NOT NULL DEFAULT '')",
];

const ready = new WeakMap();
export function ensureSchema(db) {
  if (!ready.has(db)) ready.set(db, db.batch(SCHEMA.map(sql => db.prepare(sql))).catch(error => { ready.delete(db); throw error; }));
  return ready.get(db);
}
