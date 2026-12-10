-- Pool Master Counter accounts: 🎱 virtual tables (2026-12-09, the owner: "if 2 players start a game in the same club,
-- they should not be able to use the same players, they will get a virtual new pool table, so clubs could have multiple
-- tables but not share active players"; and the signed-in night test's C1: two tables and two managers collided on one
-- live board). Each board (device) playing for a Club gets its own table - "Table 1", "Table 2"... - when it starts its
-- first game that night; a player Playing at one table can't be made Playing at another; the table's scorer owns its
-- board (src/club-tables.ts, docs/clubs-api.md "Tables").

-- A table: its Club, its number (the lowest free one among the Club's live tables - reused once a table ends), the pool
-- day it was started on (the scoring device's 5 a.m. to 5 a.m., worked out by the server in time_zone), the device
-- scoring it (device_key: the app's own random id for that device, js/app.js clubDeviceId - a board, not a secret) and
-- the account scoring it (scorer_id, since scorer_since: "🎱 Gus is scoring this table"), what kind of device it is
-- ("Kim's tablet"), when it was started, last heard from and ended - and why: 'night' (🌙 End night on its board),
-- 'closed' (a manager's "Close this table" on /manage), 'day' (its pool day is over: 5 a.m. where it was played),
-- 'moved' (its device went to score or watch another table).
CREATE TABLE club_tables (
  id            TEXT PRIMARY KEY,
  space_id      TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  number        INTEGER NOT NULL CHECK (number >= 1),
  day           TEXT NOT NULL,
  time_zone     TEXT,
  device_key    TEXT NOT NULL,
  device_kind   TEXT CHECK (device_kind IS NULL OR device_kind IN ('phone', 'tablet', 'computer')),
  scorer_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  scorer_since  INTEGER NOT NULL,
  started_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  started_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  ended_at      INTEGER,
  ended_by      TEXT REFERENCES users(id) ON DELETE SET NULL,
  end_reason    TEXT CHECK (end_reason IS NULL OR end_reason IN ('night', 'closed', 'day', 'moved'))
);
-- (one live table per number in a Club: two devices asking at the same moment can't both get Table 2)
CREATE UNIQUE INDEX club_tables_live_number ON club_tables(space_id, number) WHERE ended_at IS NULL;
CREATE INDEX club_tables_device ON club_tables(space_id, device_key) WHERE ended_at IS NULL;

-- Who is Playing at a table (Standby players are free): a row from when the board made them Playing until they were
-- freed - benched or taken off at that table ('bench'), freed by a manager ('manager'), seated at another table once
-- this one had gone 30 minutes without a rack ('moved'), or the table ended ('ended'). A seat whose table has had no rack
-- for 30 minutes no longer holds its player (worked out when asked: src/club-tables.ts liveSeatSql). Kept, so a game
-- sent late from a device's outbox is checked against who was where when it was played.
CREATE TABLE club_table_seats (
  id         INTEGER PRIMARY KEY,
  table_id   TEXT NOT NULL REFERENCES club_tables(id) ON DELETE CASCADE,
  space_id   TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  seated_at  INTEGER NOT NULL,
  seated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  freed_at   INTEGER,
  freed_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  freed_why  TEXT CHECK (freed_why IS NULL OR freed_why IN ('bench', 'manager', 'moved', 'ended'))
);
CREATE INDEX club_table_seats_player ON club_table_seats(space_id, player_id, seated_at);
CREATE INDEX club_table_seats_table ON club_table_seats(table_id, freed_at);

-- A game's table (games carry table_id: the 🚩 burst flag can count games per real table - src/club-flags.ts), and its
-- rack number in its race (1, 2, 3... - the same race and rack sent by two devices is one rack: answered 'duplicate').
ALTER TABLE games ADD COLUMN table_id TEXT REFERENCES club_tables(id) ON DELETE SET NULL;
ALTER TABLE games ADD COLUMN rack_no INTEGER;
-- (a table's last rack: the 30 minutes after which its players are free)
CREATE INDEX games_table ON games(table_id, played_at) WHERE table_id IS NOT NULL;
