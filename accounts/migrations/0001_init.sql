-- Pool Master Counter accounts: first schema.
-- Plain SQLite, D1-compatible. Applied by `wrangler d1 migrations apply` on Cloudflare and by
-- src/node/migrate.ts on Node (both record it in the d1_migrations table).
--
-- Conventions:
--   * ids are random UUIDs (TEXT), never sequential numbers, so they can't be guessed or counted;
--   * every *_at column is a Unix time in MILLISECONDS (INTEGER), set by the application;
--   * no secret is ever stored as it is: passwords as a scrypt hash string, session / reset /
--     verification tokens as the SHA-256 of the token (hex), rate-limit keys as SHA-256 too;
--   * rows that belong to a customer hang off accounts(id). Customer data (account_data) has the
--     account id as the first part of its primary key, and the code only ever reads it with the
--     account id taken from the signed-in session.

-- The customer. One account per sign-up for now; billing columns come later.
CREATE TABLE accounts (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  plan        TEXT NOT NULL DEFAULT 'free',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- People who sign in. Sign-up creates an account plus its 'owner' user; more 'member' users per
-- account are possible later. The email is stored lower-cased and is unique case-insensitively.
CREATE TABLE users (
  id                 TEXT PRIMARY KEY,
  account_id         TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  email              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name               TEXT,
  password_hash      TEXT NOT NULL,
  role               TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  email_verified_at  INTEGER,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL,
  disabled_at        INTEGER
);
CREATE INDEX users_account_id ON users(account_id);

-- Signed-in browsers. The cookie holds a random 32-byte token; only its SHA-256 is kept here.
CREATE TABLE sessions (
  token_hash    TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  user_agent    TEXT
);
CREATE INDEX sessions_user_id ON sessions(user_id);
CREATE INDEX sessions_expires_at ON sessions(expires_at);

-- "Forgot password" links: single use, 1 hour.
CREATE TABLE password_resets (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);
CREATE INDEX password_resets_user_id ON password_resets(user_id);
CREATE INDEX password_resets_expires_at ON password_resets(expires_at);

-- "Confirm your email" links: single use, 7 days. Keeps the address it was sent to, so a link only
-- confirms that address (if users can change their email later, old links won't confirm the new one).
CREATE TABLE email_verifications (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email       TEXT NOT NULL COLLATE NOCASE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);
CREATE INDEX email_verifications_user_id ON email_verifications(user_id);
CREATE INDEX email_verifications_expires_at ON email_verifications(expires_at);

-- Fixed-window rate-limit counters. key = SHA-256 of "<bucket>:<email or IP or user id>".
CREATE TABLE rate_limits (
  key           TEXT PRIMARY KEY,
  window_start  INTEGER NOT NULL,
  count         INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL
);
CREATE INDEX rate_limits_expires_at ON rate_limits(expires_at);

-- Audit trail: sign-ups, sign-ins, failures, resets... Never passwords, tokens or the email typed
-- into a failed sign-in (people type passwords there by mistake).
CREATE TABLE auth_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  INTEGER NOT NULL,
  type        TEXT NOT NULL,
  user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  account_id  TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  ip          TEXT,
  user_agent  TEXT,
  detail      TEXT
);
CREATE INDEX auth_events_user_id ON auth_events(user_id, created_at);
CREATE INDEX auth_events_account_id ON auth_events(account_id, created_at);
CREATE INDEX auth_events_created_at ON auth_events(created_at);

-- Placeholder for syncing the app's local data (players, games, scores...) later. Not used yet.
-- One JSON document per (account, collection, doc_id); the account id leads the primary key.
CREATE TABLE account_data (
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  collection  TEXT NOT NULL,
  doc_id      TEXT NOT NULL,
  data        TEXT NOT NULL CHECK (json_valid(data)),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (account_id, collection, doc_id)
);
CREATE INDEX account_data_updated ON account_data(account_id, collection, updated_at);
