-- Pool Master Counter accounts: 💰 Gambling in a Club (2026-12-30, the owner: "each player shall be able to see this
-- section, concerning their name. club admins can see all names for their club. super admins should be able to see
-- all names or filter by clubs" - and "managers and the two players can record payments").
--
-- The money rules are the app's (js/lib/gambling.js): the loser of a game between two players marked 💰 owes the
-- winner its win, plus the balls left hanging. The server keeps what a Club decided - its prices, who plays for money,
-- its own corrections to a game for the money count (the balls left, or left out: the game itself is not changed) and
-- the payments - and hands each caller what they may see (src/gambling-routes.ts). Money is in cents.
--
-- Players: no foreign key to players(id) - a merge leaves these on the old player (players.merged_into), read through
-- it, so a merge and its undo need nothing here.

CREATE TABLE gambling_settings (
  space_id     TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE,
  count_balls  INTEGER NOT NULL DEFAULT 1 CHECK (count_balls IN (0, 1)),
  ball_cents   INTEGER NOT NULL DEFAULT 100 CHECK (ball_cents BETWEEN 0 AND 100000000),
  win_prices   TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(win_prices)),  -- { "<game type>": cents }
  currency     TEXT NOT NULL DEFAULT '$',
  from_day     TEXT CHECK (from_day IS NULL OR from_day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),  -- NULL: every game
  updated_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE gambling_players (
  space_id   TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL,
  added_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  added_at   INTEGER NOT NULL,
  PRIMARY KEY (space_id, player_id)
);

CREATE TABLE gambling_games (
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  game_id     TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  balls_left  INTEGER CHECK (balls_left IS NULL OR balls_left BETWEEN 0 AND 15),  -- NULL: the game's own
  excluded    INTEGER NOT NULL DEFAULT 0 CHECK (excluded IN (0, 1)),
  updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (space_id, game_id)
);

CREATE TABLE gambling_payments (
  id            TEXT PRIMARY KEY,
  space_id      TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  from_player   TEXT NOT NULL,
  to_player     TEXT NOT NULL,
  amount_cents  INTEGER NOT NULL CHECK (amount_cents BETWEEN 1 AND 100000000),
  all_of_it     INTEGER NOT NULL DEFAULT 0 CHECK (all_of_it IN (0, 1)),
  paid_at       INTEGER NOT NULL,
  recorded_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  removed_at    INTEGER,
  removed_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  CHECK (from_player <> to_player)
);
CREATE INDEX gambling_payments_space ON gambling_payments(space_id, paid_at);
