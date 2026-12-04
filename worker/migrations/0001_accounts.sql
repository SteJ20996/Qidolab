-- Qidolab optional accounts, schema version 1.
-- The Worker also applies these statements on first use (CREATE ... IF NOT EXISTS),
-- so running this migration by hand is optional. Keep it identical to worker/schema.mjs.

-- One row per account. Only a PBKDF2 hash of the password is kept. The birth month and
-- year are checked at sign-up and not stored; age_checked_at records that the check passed.
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL, last_login_at INTEGER, password_changed_at INTEGER, age_checked_at INTEGER NOT NULL, disabled INTEGER NOT NULL DEFAULT 0, facts_rev INTEGER NOT NULL DEFAULT 0);

-- Sign-in sessions. Only a SHA-256 hash of the cookie token is stored.
CREATE TABLE IF NOT EXISTS sessions (id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_by_expiry ON sessions (expires_at);

-- Completion records (see account-shared.mjs). Write-once, so devices merge by union.
CREATE TABLE IF NOT EXISTS facts (user_id INTEGER NOT NULL, fact TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, fact)) WITHOUT ROWID;

-- One-time password reset links made in the admin page. Only a hash of each link is stored.
CREATE TABLE IF NOT EXISTS reset_tokens (id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL) WITHOUT ROWID;

-- Counters for sign-in, sign-up and reset limits.
CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, locked_until INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL) WITHOUT ROWID;

-- Everything done in the admin page: who, when, which account.
CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, admin TEXT NOT NULL, action TEXT NOT NULL, user_id INTEGER, detail TEXT NOT NULL DEFAULT '');
