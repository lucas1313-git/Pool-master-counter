-- Pool Master Counter accounts: guarding the ratings against made-up Clubs (2026-12-09, the owner: "i need as a super
-- admin to be able to delete a club. this club should go in the graveyard till completely deleted. when i do so, i want
-- to be able to keep or delete the players of these clubs. if I delete them, they are to go to the graveyard, i need to
-- be able to delete all the ratings related to these players, this is in case some admin creates a fake club and use
-- fake players to hack the system" - and, of the protections offered: 🚩 suspicious-Club flags, ⏳ new Clubs count
-- after approval, 🚫 a "don't count for ratings" switch).
--
-- A game counts for ratings (src/club-store.ts gameCountsSql) only when it isn't taken back, its Club is live and its
-- ratings count, and nobody in it is in the players' Graveyard.

-- spaces.ratings_mode: 'counted' (its games move ratings), 'pending' (⏳ a new Club waiting for a super manager's
-- approval: its Leaderboard works, nobody's rating moves), 'excluded' (🚫 kept, but left out of every rating).
-- Every Club made before this counts, as it always has.
ALTER TABLE spaces ADD COLUMN ratings_mode TEXT NOT NULL DEFAULT 'counted' CHECK (ratings_mode IN ('counted', 'pending', 'excluded'));
-- Why a super manager deleted it (🗑 Delete this Club…), for the 🪦 Graveyard and the activity.
ALTER TABLE spaces ADD COLUMN deleted_reason TEXT;

-- 🪦 The players' Graveyard: players a super manager deleted with a Club. Hidden everywhere (rosters, Leaderboards,
-- matching, every-player lists), their games no longer counted anywhere. Back with the Club when it's restored;
-- removed for good with it when nothing else holds them.
--   space_id  the Club whose deletion sent them here (no foreign key: that Club may be purged first)
--   rosters   JSON: the live Clubs whose rosters they were taken off (active again on a restore)
CREATE TABLE player_graveyard (
  player_id   TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  space_id    TEXT,
  reason      TEXT,
  rosters     TEXT NOT NULL DEFAULT '[]',
  deleted_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  deleted_at  INTEGER NOT NULL
);
CREATE INDEX player_graveyard_space ON player_graveyard(space_id);
