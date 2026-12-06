-- Pool Master Counter accounts: shared "spaces" - the "online database" mode of the full version.
--
-- A space is what the app and the owner call a SESSION: a named, shared dataset - one group's players,
-- games and history, e.g. "Tuesday 8-Ball at Joe's". The table `sessions` is already taken by signed-in
-- browsers (0001_init.sql), so the schema, the code and the API paths say "space"; the pages say
-- "session". The API contract is docs/sessions-api.md.
--
-- Conventions (as in 0001): every *_at column is Unix milliseconds set by the application; user ids
-- are the users table's random UUIDs; request and invite ids are random UUIDs; space ids are 18 random
-- bytes in base64url (24 characters, 144 bits). Every query on a space's rows filters on its id, and
-- the code only runs them after checking the signed-in user's membership in this database.

-- The spaces. `seq` is the space's change counter: every document write stamps the next number on the
-- document, so a device asks "what changed since N?" (the polling cursor). It is NOT NULL on purpose:
-- a write sets it to NULL (and so fails, rolling the whole batch back) when another write got in first.
CREATE TABLE spaces (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  -- 20 random Crockford base-32 characters (100 bits), shown to owners and managers, regenerated at will.
  -- Kept as it is (not hashed): it has to be shown again, and on its own it only lets someone ASK to join.
  invite_code  TEXT NOT NULL UNIQUE,
  seq          INTEGER NOT NULL DEFAULT 0,
  -- Deletions (tombstones) up to this change number have been forgotten by the daily clean-up: a device
  -- that last asked for changes before it must read everything again (the API says resync).
  purged_seq   INTEGER NOT NULL DEFAULT 0,
  -- What the documents count against the space's quota (see space_docs.size), and how many are live.
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  doc_count    INTEGER NOT NULL DEFAULT 0,
  created_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  -- Soft delete: invisible to everyone but site managers (who can restore it), purged after 30 days.
  deleted_at   INTEGER,
  deleted_by   TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX spaces_created ON spaces(created_at, id);
CREATE INDEX spaces_deleted ON spaces(deleted_at) WHERE deleted_at IS NOT NULL;

-- Who may use a space, and as what:
--   owner    exactly one, the creator (or whoever it was transferred to);
--   manager  named by the owner, or a request approved by the owner or a site manager;
--   player   given access: reads the space's data, can't change it.
-- Site managers (ADMIN_EMAILS) are not rows here: they come from the environment plus a confirmed email.
CREATE TABLE space_members (
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'player')),
  added_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (space_id, user_id)
);
-- Never two owners, whatever runs at the same time.
CREATE UNIQUE INDEX space_members_one_owner ON space_members(space_id) WHERE role = 'owner';
CREATE INDEX space_members_user ON space_members(user_id, role);
CREATE INDEX space_members_role ON space_members(role, space_id);

-- "Let me in" (kind 'join', with the invite code) and "make me a manager" (kind 'manager': a member, or
-- someone with the invite code). One pending request per person, space and kind.
CREATE TABLE space_requests (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('join', 'manager')),
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'approved', 'denied', 'cancelled', 'superseded')),
  created_at  INTEGER NOT NULL,
  decided_at  INTEGER,
  decided_by  TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX space_requests_one_pending ON space_requests(space_id, user_id, kind) WHERE status = 'pending';
CREATE INDEX space_requests_space ON space_requests(space_id, status, created_at);
CREATE INDEX space_requests_user ON space_requests(user_id, created_at);
CREATE INDEX space_requests_kind ON space_requests(kind, status, created_at);

-- Invitations by email. Kept against a hash of the address (SHA-256 of "space-invite:" + the lower-cased
-- address), so the table holds no address of someone who may not have an account; it becomes a
-- membership when a signed-in user whose CONFIRMED address hashes the same accepts it.
-- email_hint ("l***@example.com") is only for the list the space's owner and managers see.
CREATE TABLE space_invites (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  email_hash  TEXT NOT NULL,
  email_hint  TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('manager', 'player')),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  invited_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  decided_at  INTEGER,
  decided_by  TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX space_invites_one_pending ON space_invites(space_id, email_hash) WHERE status = 'pending';
CREATE INDEX space_invites_email ON space_invites(email_hash, status);
CREATE INDEX space_invites_space ON space_invites(space_id, status);
CREATE INDEX space_invites_expires ON space_invites(expires_at);

-- A member account linked to a roster player name in the space's data (so players can later see their
-- own stats). One name per member, one member per name. Goes with the membership.
CREATE TABLE space_player_links (
  space_id     TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  player_name  TEXT NOT NULL,
  linked_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (space_id, user_id),
  FOREIGN KEY (space_id, user_id) REFERENCES space_members(space_id, user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX space_player_links_name ON space_player_links(space_id, player_name COLLATE NOCASE);

-- The space's data: the app uploads each localStorage key / IndexedDB value as one document.
--   value    the document as JSON text, opaque to the server (never rendered);
--   deleted  1 = deleted: a tombstone (value NULL), kept so other devices hear about the deletion,
--            forgotten after 30 days;
--   version  1 on creation, +1 on every write or deletion (optimistic concurrency);
--   seq      the space's change number of the last write (unique per space: the polling cursor);
--   size     what it counts against the quota: value bytes (UTF-8) + key length + 64 for the row.
-- `value` is the last column (and `deleted` says what its NULL would) so listing versions never reads
-- the values, which can be up to 1.5 MB each.
CREATE TABLE space_docs (
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  doc_key     TEXT NOT NULL,
  version     INTEGER NOT NULL CHECK (version >= 1),
  seq         INTEGER NOT NULL,
  size        INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  updated_at  INTEGER NOT NULL,
  updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  value       TEXT CHECK (value IS NULL OR json_valid(value)),
  PRIMARY KEY (space_id, doc_key),
  CHECK ((deleted = 1) = (value IS NULL))
);
CREATE UNIQUE INDEX space_docs_seq ON space_docs(space_id, seq);
CREATE INDEX space_docs_tombstones ON space_docs(updated_at) WHERE deleted = 1;

-- Audit trail of everything that changes who may do what: creations, renames, deletions, restores,
-- transfers, role changes, removals, requests and their decisions, invitations, invite codes, player
-- links. Who (and whether as a site manager), what, the target, when. Never a secret, never a name
-- typed by a user. No foreign key on space_id: the trail outlives a purged space.
CREATE TABLE space_events (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at        INTEGER NOT NULL,
  space_id          TEXT,
  type              TEXT NOT NULL,
  actor_user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  via_site_manager  INTEGER NOT NULL DEFAULT 0,
  target_user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  detail            TEXT,
  ip                TEXT
);
CREATE INDEX space_events_space ON space_events(space_id, id);
CREATE INDEX space_events_created ON space_events(created_at);
