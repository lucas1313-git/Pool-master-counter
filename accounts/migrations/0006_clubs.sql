-- Pool Master Counter accounts: Clubs, part 2 - serial numbers, one player across Clubs, a Club's roster and
-- sessions, structured games, one rating everywhere, imports of local backups, super managers, and hand-overs
-- that wait for the new owner.
--
-- The owner's decisions (2026-12-07): docs/clubs-design.md. The contract: docs/clubs-api.md. A Club is a
-- `spaces` row, as before ("Clubs = spaces in code").
--
-- Conventions (as in 0001/0002): every *_at column is Unix milliseconds set by the application; ids are random
-- UUIDs (players, sessions, games, imports) or the users table's; every query on a Club's rows filters on its id,
-- and the code runs them only after checking the signed-in user's role in this database. Nothing a person typed
-- (a name, an email, a phone number) ever goes into an audit row.

-- Counters that only ever go up:
--   space_serial   the last serial number given to a Club (C-000001, C-000002, ...): never reused, even after a
--                  purge (the row is gone, the counter isn't);
--   game_ord       the last game order number: games are rated in (played_at, ord) order, ord breaking ties in
--                  the order the server stored them;
--   ratings_epoch  moved on by every change that leaves ratings to recompute (a game recorded or voided, a merge,
--                  a Club deleted or restored); the rating replay writes only if it hasn't moved since it read -
--                  two replays at once can't interleave (src/club-ratings.ts).
CREATE TABLE counters (
  name   TEXT PRIMARY KEY,
  value  INTEGER NOT NULL
);

-- A Club's serial number: unique, sequential, never reused - the human-facing number (names change, the serial
-- never does). The existing Clubs get theirs in the order they were made. Left nullable only because SQLite can't
-- add a NOT NULL column without a default; the code always sets it.
ALTER TABLE spaces ADD COLUMN serial INTEGER;
UPDATE spaces SET serial = (
  SELECT COUNT(*) FROM spaces o WHERE o.created_at < spaces.created_at OR (o.created_at = spaces.created_at AND o.id <= spaces.id)
);
CREATE UNIQUE INDEX spaces_serial ON spaces(serial);
INSERT INTO counters (name, value) SELECT 'space_serial', COALESCE(MAX(serial), 0) FROM spaces;
INSERT INTO counters (name, value) VALUES ('game_ord', 0);
INSERT INTO counters (name, value) VALUES ('ratings_epoch', 0);

-- A Club's games, counted (MAX_GAMES_PER_CLUB) and estimated on disk (with the documents, against
-- SPACES_TOTAL_BYTES: games are rows in the same D1 database). Kept exact by the writes, recounted by the daily
-- clean-up.
ALTER TABLE spaces ADD COLUMN game_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE spaces ADD COLUMN games_bytes INTEGER NOT NULL DEFAULT 0;

-- The player an audit event is about (adding to a roster, a merge...): an id, never a name or a contact detail.
ALTER TABLE space_events ADD COLUMN target_player_id TEXT;

-- A hand-over waits for the new owner's "Accept" (security review 2026-12-07, finding 6: a Club could be handed to
-- a stranger, who then couldn't leave it and whose allowance it used). One offer per Club at a time; it works only
-- while the person who made it still owns the Club and the person offered is still a member. 14 days.
CREATE TABLE space_handovers (
  space_id      TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  from_user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  offered_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL
);
CREATE INDEX space_handovers_to ON space_handovers(to_user_id, expires_at);

-- Super managers: they manage every Club and can name and remove other super managers (never the last).
--   source 'env'    the ADMIN_EMAILS address (bootstrapped here when it qualifies: confirmed, enabled, its password
--                   set once with "Forgot password" - the pre-hijacking rule of security review 2026-12-06); valid
--                   only while the address is in ADMIN_EMAILS, and not removable through the API;
--   source 'named'  named by a super manager (an existing confirmed account). Needs the same password-reset proof
--                   before the rights switch on.
CREATE TABLE super_managers (
  user_id   TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  source    TEXT NOT NULL CHECK (source IN ('env', 'named')),
  named_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  named_at  INTEGER NOT NULL
);

-- One person, the same in every Club they play in.
--   display_name  the name they were first added under (each Club has its own: club_players.name);
--   name_key      the name folded as the app folds names (NFC, spaces collapsed, lower case - js/lib/rating.js
--                 nameKey), computed in code - not NOCASE, which folds ASCII only (security review 2026-12-07);
--   user_id       the account it is linked to, if any: linked from the account's side only, when its CONFIRMED
--                 address is the player's (see src/club-store.ts linkMyPlayer) - never by a manager;
--   email_norm, phone_norm  the contact details a manager entered (lower-cased address; the phone as
--                 src/validate.ts readPhone stores it): for matching, and shown only to super managers and the
--                 managers of the player's Clubs - never to players, never in an email or an audit row. A linked
--                 account's own address and phone also count for matching, but are never shown from here;
--   merged_into   found to be the same as another player: their history moved there (a merged row keeps its id so
--                 old references resolve; its contact details are cleared).
CREATE TABLE players (
  id            TEXT PRIMARY KEY,
  display_name  TEXT NOT NULL,
  name_key      TEXT NOT NULL,
  user_id       TEXT REFERENCES users(id) ON DELETE SET NULL,
  email_norm    TEXT,
  phone_norm    TEXT,
  created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  merged_into   TEXT REFERENCES players(id),
  merged_at     INTEGER
);
CREATE UNIQUE INDEX players_user ON players(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX players_email ON players(email_norm) WHERE email_norm IS NOT NULL AND merged_into IS NULL;
CREATE INDEX players_phone ON players(phone_norm) WHERE phone_norm IS NOT NULL AND merged_into IS NULL;

-- A Club's roster: only that Club's players, each under the name used there (one active name per Club, folded in
-- code). Removing someone from the roster keeps their games (active = 0).
CREATE TABLE club_players (
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id),
  name        TEXT NOT NULL,
  name_key    TEXT NOT NULL,
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  added_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  added_at    INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (space_id, player_id)
);
CREATE UNIQUE INDEX club_players_name ON club_players(space_id, name_key) WHERE active = 1;
CREATE INDEX club_players_player ON club_players(player_id, space_id);

-- Play within a Club on a date or at an event (the app's "📋 Current Session"). A 'day' session is one pool day
-- (5 a.m. to 5 a.m., as the device sees it) - at most one per Club and day; finished games without a session of
-- their own, and imported games, go into their day's. `label` is text a manager typed (or null).
CREATE TABLE club_sessions (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('day', 'race', 'tournament', 'league', 'practice', 'import')),
  label       TEXT,
  day         TEXT,
  started_at  INTEGER NOT NULL,
  ended_at    INTEGER,
  import_id   TEXT,
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX club_sessions_day ON club_sessions(space_id, day) WHERE kind = 'day';
CREATE INDEX club_sessions_space ON club_sessions(space_id, started_at, id);

-- Finished games, one row each, with their Club and session.
--   client_id   the recording device's own id for the game: a retry of the same game answers the stored one
--               (unique per Club);
--   dedup_key   SHA-256 of the game's time (ms) and both sides' player ids: the same game - imported twice, or
--               recorded live and imported - is stored once, in whichever Club had it first (unique everywhere: a
--               game is played in one place, and counts once in the one rating);
--   ord         the global order number (counters.game_ord) - ratings replay in (played_at, ord) order;
--   counted     1 while the game counts (not voided, its Club not deleted): ratings, the Leaderboard, histories;
--   weight      how much it moves ratings (js/lib/rating.js gameWeight / leagueMatchWeight), worked out by the
--               server from the game's own fields;
--   details     the rest of what the app keeps with a game (scores, the race tally, turns, tags...): a checked,
--               small JSON object (src/club-validate.ts), opaque to the server;
--   size        what the row and its players are estimated to take on disk (spaces.games_bytes).
CREATE TABLE games (
  id             TEXT PRIMARY KEY,
  space_id       TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  session_id     TEXT REFERENCES club_sessions(id) ON DELETE SET NULL,
  client_id      TEXT,
  dedup_key      TEXT NOT NULL,
  played_at      INTEGER NOT NULL,
  ord            INTEGER NOT NULL,
  game_type      TEXT,
  game_label     TEXT,
  unit           TEXT,
  target         INTEGER,
  is_team        INTEGER NOT NULL DEFAULT 0,
  rotating       INTEGER NOT NULL DEFAULT 0,
  race_id        TEXT,
  race_target    INTEGER,
  won_race       INTEGER NOT NULL DEFAULT 0,
  race_count     INTEGER,
  mvp_player_id  TEXT,
  duration_ms    INTEGER,
  balls_left     INTEGER,
  points_gap     REAL,
  skunk          INTEGER NOT NULL DEFAULT 0,
  weight         REAL NOT NULL,
  source         TEXT NOT NULL CHECK (source IN ('live', 'import')),
  import_id      TEXT,
  details        TEXT CHECK (details IS NULL OR json_valid(details)),
  size           INTEGER NOT NULL,
  counted        INTEGER NOT NULL DEFAULT 1 CHECK (counted IN (0, 1)),
  recorded_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  recorded_at    INTEGER NOT NULL,
  voided_at      INTEGER,
  voided_by      TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX games_dedup ON games(dedup_key);
CREATE UNIQUE INDEX games_client ON games(space_id, client_id) WHERE client_id IS NOT NULL;
CREATE UNIQUE INDEX games_ord ON games(ord);
CREATE INDEX games_space_time ON games(space_id, played_at, ord);
CREATE INDEX games_session ON games(session_id, played_at, ord);
CREATE INDEX games_rating_order ON games(played_at, ord) WHERE counted = 1;

-- Who played a game: the winning side (won = 1) and everyone it beat (won = 0). `name` is the player's name in
-- that Club when the game was recorded. played_at / ord / counted are the game's, copied so a player's history and
-- the rating replay read one index. rating_before / rating_after / games_before / delta: the player's move in the
-- one rating (null while not counted, or not worked out yet - the replay fills them).
CREATE TABLE game_players (
  game_id        TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_id      TEXT NOT NULL REFERENCES players(id),
  won            INTEGER NOT NULL CHECK (won IN (0, 1)),
  name           TEXT NOT NULL,
  score          REAL,
  played_at      INTEGER NOT NULL,
  ord            INTEGER NOT NULL,
  counted        INTEGER NOT NULL DEFAULT 1 CHECK (counted IN (0, 1)),
  rating_before  INTEGER,
  rating_after   INTEGER,
  games_before   INTEGER,
  delta          INTEGER,
  PRIMARY KEY (game_id, player_id)
);
CREATE INDEX game_players_player ON game_players(player_id, played_at, ord);
CREATE INDEX game_players_unrated ON game_players(played_at, ord) WHERE counted = 1 AND rating_after IS NULL;

-- The one rating, kept by the server: always what replaying every counted game in (played_at, ord) order with
-- js/lib/rating.js gives (src/club-ratings.ts). A player without a row is at the starting rating, no games.
CREATE TABLE player_ratings (
  player_id   TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  rating      INTEGER NOT NULL,
  games       INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- Players whose ratings must be worked out again from a point on (a game of theirs voided, their Club deleted or
-- restored): the replay recomputes their first counted game at or after (played_at, ord), and what follows from it.
CREATE TABLE rating_dirty (
  player_id  TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  played_at  INTEGER NOT NULL,
  ord        INTEGER NOT NULL
);

-- A local backup on its way into the database: a temporary Club that is never visible as a Club. Only the person
-- who uploaded it sees it, until they merge it into one of their Clubs or keep it as a new Club (which gets its
-- serial then). Staged rows expire 14 days after the upload started.
--   time_zone        the device's IANA time zone (pool days for games without one);
--   target_space_id  the Club it went (or is going) into - a retried merge reuses it;
--   staged_bytes     what its staged rows take (counted against SPACES_TOTAL_BYTES while staged).
CREATE TABLE imports (
  id               TEXT PRIMARY KEY,
  uploaded_by      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label            TEXT,
  time_zone        TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'merged', 'discarded')),
  batches          INTEGER NOT NULL DEFAULT 0,
  staged_bytes     INTEGER NOT NULL DEFAULT 0,
  skipped          INTEGER NOT NULL DEFAULT 0,
  target_space_id  TEXT REFERENCES spaces(id) ON DELETE SET NULL,
  result           TEXT CHECK (result IS NULL OR json_valid(result)),
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL,
  merged_at        INTEGER
);
CREATE INDEX imports_owner ON imports(uploaded_by, created_at);
CREATE INDEX imports_expires ON imports(expires_at);

-- An imported player (by the backup's name, folded): the contact details its contacts had (normalised; dropped
-- when they don't pass the account checks), how many staged games they're in, its automatic match (the same email
-- AND phone as a player anywhere - looked up once, within the uploader's daily allowance of such lookups:
-- auto_checked), and - once the merge has decided - the player they became (a retried merge doesn't make them twice).
CREATE TABLE import_players (
  import_id         TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  name_key          TEXT NOT NULL,
  name              TEXT NOT NULL,
  email_norm        TEXT,
  phone_norm        TEXT,
  games             INTEGER NOT NULL DEFAULT 0,
  auto_checked      INTEGER NOT NULL DEFAULT 0 CHECK (auto_checked IN (0, 1)),
  auto_player_id    TEXT REFERENCES players(id),
  mapped_player_id  TEXT REFERENCES players(id),
  PRIMARY KEY (import_id, name_key)
);

-- An imported game, as parsed from the backup (by its time: the same game twice in a backup - a player's log and
-- the live history - is one, as the app's own "recompute all ratings" counts it). `data` is the parsed game
-- (src/club-import.ts), players by name key.
CREATE TABLE import_games (
  import_id  TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
  ts_ms      INTEGER NOT NULL,
  data       TEXT NOT NULL CHECK (json_valid(data)),
  PRIMARY KEY (import_id, ts_ms)
);
