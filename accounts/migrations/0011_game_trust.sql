-- Pool Master Counter accounts: games a Club can trust (2026-12-09, the signed-in night test: a cheating manager,
-- "Raf", inflated ratings with back-dated games and a fake backup import, and took back a rival's real losses, while
-- a game starter's own take-backs never reached the Club). The owner's fixes A2, A3, A4 and A10 part 4:
--   * a game dated before its Club existed is refused (src/clubs.ts); one sent more than 12 hours after it was played
--     ("late"), the 61st a member sends in an hour ("burst"), and a backup merged into a counted Club by anyone but
--     its owner - or the owner's second that day - ("import") go in HELD: kept, shown to the owner, counted for
--     nothing until the owner (or a super manager) counts them or takes them back;
--   * a take-back says why, and who (in what role) did it; the owner can put it back;
--   * a take-back a manager or a game starter may not do himself waits as a request;
--   * each player of a game taken back or put back gets a line in "Changes to my record".

-- games.held: 'late' | 'burst' | 'import' while the game waits for the owner (counted = 0, off the Club's
-- Leaderboard and sessions - src/club-store.ts gameCountsSql / gameShownSql), NULL once it counts (or never waited).
ALTER TABLE games ADD COLUMN held TEXT CHECK (held IS NULL OR held IN ('late', 'burst', 'import'));
-- Why it was taken back (1-200 characters of plain text, or one of the board's codes - "board:undo", "board:fix",
-- "board:winner", "board:reset" - or the owner's "held:late" / "held:import") and the role of whoever did it.
ALTER TABLE games ADD COLUMN void_reason TEXT;
ALTER TABLE games ADD COLUMN void_role TEXT CHECK (void_role IS NULL OR void_role IN ('owner', 'manager', 'starter', 'super'));
-- The device's IANA time zone when it was recorded (its "today's pool day", for a take-back - optional).
ALTER TABLE games ADD COLUMN time_zone TEXT;
CREATE INDEX games_held ON games(space_id, held, played_at) WHERE held IS NOT NULL;
-- (a member's games in the last hour - the burst limit - and who recorded what, for the 🚩 flags)
CREATE INDEX games_recorder ON games(space_id, recorded_by, recorded_at);

-- A take-back waiting for someone allowed to decide it: a game starter's for a manager (or the owner), a manager's for
-- the owner (or a super manager). One open request per game. Kept once decided (status), for the Activity's words.
CREATE TABLE game_void_requests (
  id              TEXT PRIMARY KEY,
  space_id        TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  game_id         TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  requested_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  requester_role  TEXT NOT NULL CHECK (requester_role IN ('manager', 'starter')),
  needs           TEXT NOT NULL CHECK (needs IN ('manager', 'owner')),
  reason          TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'closed')),
  created_at      INTEGER NOT NULL,
  decided_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at      INTEGER
);
CREATE UNIQUE INDEX game_void_requests_open ON game_void_requests(game_id) WHERE status = 'pending';
CREATE INDEX game_void_requests_space ON game_void_requests(space_id, status, created_at);

-- "Changes to my record" (finding D4): one row per player of a game taken back ('voided') or put back ('restored') -
-- who did it, in what role, why. A player reads their own (GET /players/me/changes).
CREATE TABLE record_changes (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id       TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  space_id        TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  game_id         TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('voided', 'restored')),
  actor_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  role            TEXT,
  reason          TEXT,
  created_at      INTEGER NOT NULL
);
CREATE INDEX record_changes_player ON record_changes(player_id, created_at);
CREATE INDEX record_changes_game ON record_changes(game_id, kind, created_at);
