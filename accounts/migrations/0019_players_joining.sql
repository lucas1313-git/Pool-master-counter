-- Pool Master Counter accounts: players and joining (2026-12-09, the signed-in night test: a player could only ask to
-- be a manager - "No 'Ask to be a 🎱 game starter'"; when a game starter asked to become a manager, he was told "You
-- already manage this Club").
--
-- 🎱 "Ask to be a game starter": space_requests.kind takes 'starter' - a player of the Club asks
-- (POST /spaces/:id/request-manager { kind: "starter" }), the owner or a manager approves (a manager's approval emails
-- the owner, as every game starter a manager names does - src/spaces.ts notifyStarterNamed). SQLite can't change a
-- CHECK in place, so the table is rebuilt, every row and index kept, as 0008 rebuilt space_members and space_invites.
-- Nothing points at space_requests (no foreign key to it), so no row elsewhere can go with the old table.

PRAGMA defer_foreign_keys = true;

CREATE TABLE space_requests_new (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('join', 'manager', 'starter')),
  status      TEXT NOT NULL DEFAULT 'pending'
              CHECK (status IN ('pending', 'approved', 'denied', 'cancelled', 'superseded')),
  created_at  INTEGER NOT NULL,
  decided_at  INTEGER,
  decided_by  TEXT REFERENCES users(id) ON DELETE SET NULL
);
INSERT INTO space_requests_new (id, space_id, user_id, kind, status, created_at, decided_at, decided_by)
  SELECT id, space_id, user_id, kind, status, created_at, decided_at, decided_by FROM space_requests;
DROP TABLE space_requests;
ALTER TABLE space_requests_new RENAME TO space_requests;
CREATE UNIQUE INDEX space_requests_one_pending ON space_requests(space_id, user_id, kind) WHERE status = 'pending';
CREATE INDEX space_requests_space ON space_requests(space_id, status, created_at);
CREATE INDEX space_requests_user ON space_requests(user_id, created_at);
CREATE INDEX space_requests_kind ON space_requests(kind, status, created_at);

PRAGMA defer_foreign_keys = false;
