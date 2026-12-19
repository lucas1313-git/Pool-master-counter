-- Pool Master Counter accounts: 🎱 game starters - a Club's fourth role, between its managers and its players.
--
-- The owner, 2026-12-08: "i need a set of perrmission for super admins, admins, game starters, players ... game
-- starters can start games, ask to join clubs. players can play." Roles stay per Club (the owner: "Per Club"):
--   owner    exactly one, the creator (or whoever it was transferred to) - an admin;
--   manager  named by the owner, or a request approved - an admin;
--   starter  starts and scores the Club's games (and puts a player on its roster by name, to play); no contact
--            details, no members, invitations or approvals - src/spaces.ts PERMS;
--   player   given access: reads the Club's data, can't change it.
-- SQLite can't change a CHECK in place, so space_members and space_invites are rebuilt with 'starter' allowed.
-- space_player_links points at space_members (ON DELETE CASCADE): its rows are kept aside while space_members is
-- rebuilt and put back after, so dropping the old table can't take a single link with it.

PRAGMA defer_foreign_keys = true;

-- (the links to members, kept aside)
CREATE TABLE space_player_links_kept AS SELECT space_id, user_id, player_name, linked_by, created_at FROM space_player_links;

CREATE TABLE space_members_new (
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'starter', 'player')),
  added_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (space_id, user_id)
);
INSERT INTO space_members_new (space_id, user_id, role, added_by, created_at, updated_at)
  SELECT space_id, user_id, role, added_by, created_at, updated_at FROM space_members;
DROP TABLE space_members;
ALTER TABLE space_members_new RENAME TO space_members;
-- Never two owners, whatever runs at the same time.
CREATE UNIQUE INDEX space_members_one_owner ON space_members(space_id) WHERE role = 'owner';
CREATE INDEX space_members_user ON space_members(user_id, role);
CREATE INDEX space_members_role ON space_members(role, space_id);

-- (the links back, every one - none can have gone with a membership: every membership is back first)
INSERT OR IGNORE INTO space_player_links (space_id, user_id, player_name, linked_by, created_at)
  SELECT space_id, user_id, player_name, linked_by, created_at FROM space_player_links_kept;
DROP TABLE space_player_links_kept;

-- Invitations by email: as a game starter too.
CREATE TABLE space_invites_new (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  email_hash  TEXT NOT NULL,
  email_hint  TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('manager', 'starter', 'player')),
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  invited_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  decided_at  INTEGER,
  decided_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  player_name TEXT
);
INSERT INTO space_invites_new (id, space_id, email_hash, email_hint, role, status, invited_by, created_at, expires_at, decided_at, decided_by, player_name)
  SELECT id, space_id, email_hash, email_hint, role, status, invited_by, created_at, expires_at, decided_at, decided_by, player_name FROM space_invites;
DROP TABLE space_invites;
ALTER TABLE space_invites_new RENAME TO space_invites;
CREATE UNIQUE INDEX space_invites_one_pending ON space_invites(space_id, email_hash) WHERE status = 'pending';
CREATE INDEX space_invites_email ON space_invites(email_hash, status);
CREATE INDEX space_invites_space ON space_invites(space_id, status);
CREATE INDEX space_invites_expires ON space_invites(expires_at);

PRAGMA defer_foreign_keys = false;
