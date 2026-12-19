-- Pool Master Counter accounts: the end of the evening (2026-12-09, the signed-in night test: End night closed nothing,
-- the server never emailed results, the report came from the device's own data, the opt-in hid inside a rating popup,
-- and players were never told when their record changed - the owner's B3, D1, D2, D3 and D4).
--   * 🌙 a night closed (a Club's day session ended - by hand, or by the 5 a.m. sweep in its own time zone): each
--     player linked to an account is emailed "Your night at Club № ..." once (night_results); the Club-wide results
--     email is kept (night_mail: how often, when, by whom); what changed after the night was closed is listed
--     (night_changes: put back, taken back, a winner changed, a game sent late, the night reopened - with why);
--   * ✏️ "Change winner…": the game replaced by a corrected copy (games.corrected_from), or asked for like a take-back
--     (game_void_requests.correction: the sides asked for);
--   * 🔔 the Club's results email per roster place (club_players.report_email: NULL = on for the nights they play, 0 off,
--     1 on - set by the player herself or a manager) and per account (account_email_prefs);
--   * "Changes to my record" gets every kind the owner listed (record_changes, rebuilt: its CHECK named only take-backs
--     and put-backs, and every line had a game), a "seen" mark for the dot on 👤 My account, the daily digest's place,
--     and "🚩 This is wrong" (record_disputes - the super admin's 'player_disputes' flag).

-- record_changes, rebuilt: game_id may be NULL (a rename, a roster change, a merge, a backup's games), more kinds, and
--   ref_id   what the line points at: the corrected copy ('edited'), the rename ('renamed'), the merge ('merged',
--            'unmerged'), the backup ('backdated' from an import);
--   amount   a number of its own: the rating move ('rating_jump'), the backup's games ('backdated').
-- Names stay in their own tables (club_player_renames, player_merges, game_players): nothing typed is copied here.
CREATE TABLE record_changes_new (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id       TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  space_id        TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  game_id         TEXT REFERENCES games(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('voided', 'restored', 'edited', 'backdated', 'rating_jump', 'roster_added',
                                                'roster_removed', 'merged', 'unmerged', 'renamed')),
  actor_user_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  role            TEXT,
  reason          TEXT,
  ref_id          TEXT,
  amount          INTEGER,
  created_at      INTEGER NOT NULL
);
INSERT INTO record_changes_new (id, player_id, space_id, game_id, kind, actor_user_id, role, reason, created_at)
  SELECT id, player_id, space_id, game_id, kind, actor_user_id, role, reason, created_at FROM record_changes;
DROP TABLE record_changes;
ALTER TABLE record_changes_new RENAME TO record_changes;
CREATE INDEX record_changes_player ON record_changes(player_id, created_at);
CREATE INDEX record_changes_game ON record_changes(game_id, kind, created_at);
-- (the daily digest reads the newest lines by id)
CREATE INDEX record_changes_time ON record_changes(created_at);

-- "🚩 This is wrong": one per line and account. Raises the 'player_disputes' flag on the line's Club for the super
-- managers (src/club-flags.ts), with who disputed it.
CREATE TABLE record_disputes (
  id          TEXT PRIMARY KEY,
  change_id   INTEGER NOT NULL REFERENCES record_changes(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX record_disputes_once ON record_disputes(change_id, user_id);
CREATE INDEX record_disputes_space ON record_disputes(space_id, created_at);

-- An account's emails about its own player (/account): "Your night at ..." after each night, the daily digest of
-- changes to its record - both on unless turned off; when it last looked at "Changes to my record" (the dot), and what
-- the last digest covered.
CREATE TABLE account_email_prefs (
  user_id           TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  night_email       INTEGER NOT NULL DEFAULT 1 CHECK (night_email IN (0, 1)),
  changes_email     INTEGER NOT NULL DEFAULT 1 CHECK (changes_email IN (0, 1)),
  changes_seen_at   INTEGER,
  digest_sent_at    INTEGER,
  digest_change_id  INTEGER,
  updated_at        INTEGER NOT NULL
);

-- 🔔 The Club's night results by email, per roster place (only for a player linked to an account - the others keep the
-- scoreboard's own contact flag): NULL = on for the nights they play, 0 = off, 1 = on even when they don't play; who
-- set it last ('player' herself - a manager may not turn back on what she turned off - or 'manager').
ALTER TABLE club_players ADD COLUMN report_email INTEGER CHECK (report_email IS NULL OR report_email IN (0, 1));
ALTER TABLE club_players ADD COLUMN report_email_by TEXT CHECK (report_email_by IS NULL OR report_email_by IN ('player', 'manager'));

-- "Your night at Club № ...": one row per night (a day session) and player linked to an account, made when the night
-- closes - so never twice, whatever reopens and closes it again; sent_at once the email went (or was skipped: skipped
-- says why - 'off', 'unconfirmed', 'no_games').
CREATE TABLE night_results (
  session_id  TEXT NOT NULL REFERENCES club_sessions(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  queued_at   INTEGER NOT NULL,
  sent_at     INTEGER,
  skipped     TEXT,
  PRIMARY KEY (session_id, player_id)
);
CREATE INDEX night_results_unsent ON night_results(queued_at) WHERE sent_at IS NULL;

-- "📧 Email the night's results" (the Club-wide email): how many times, the last one when and by whom - at most once in
-- 10 minutes a night.
CREATE TABLE night_mail (
  session_id    TEXT PRIMARY KEY REFERENCES club_sessions(id) ON DELETE CASCADE,
  space_id      TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  sent_count    INTEGER NOT NULL,
  last_sent_at  INTEGER NOT NULL,
  last_sent_by  TEXT REFERENCES users(id) ON DELETE SET NULL
);

-- What changed after a night was closed ("Later changes need a reason and are listed"): the night reopened, a game sent
-- into it late, taken back, put back, its winner changed - who, why (typed by them: read only by the Club's members).
CREATE TABLE night_changes (
  id             TEXT PRIMARY KEY,
  space_id       TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  session_id     TEXT NOT NULL REFERENCES club_sessions(id) ON DELETE CASCADE,
  game_id        TEXT REFERENCES games(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('reopened', 'added', 'voided', 'restored', 'edited')),
  actor_user_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason         TEXT,
  created_at     INTEGER NOT NULL
);
CREATE INDEX night_changes_session ON night_changes(session_id, created_at);

-- ✏️ "Change winner…": the corrected copy names the game it replaced; a change of winner asked for (like a take-back a
-- manager or a game starter may not do alone) keeps the sides asked for, { winners: [ids], losers: [ids] }.
ALTER TABLE games ADD COLUMN corrected_from TEXT;
ALTER TABLE game_void_requests ADD COLUMN correction TEXT CHECK (correction IS NULL OR json_valid(correction));
