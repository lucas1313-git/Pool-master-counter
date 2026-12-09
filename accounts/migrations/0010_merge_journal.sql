-- Pool Master Counter accounts: safe player merges (2026-12-09, the signed-in night test: a manager, "Raf", merged the
-- owner's player into his own - their games and ratings with them - and the Club's Activity said only "Raf merged two
-- players into one": not who into whom, and nothing could put it back). The owner: "Keep a merge journal (the moved
-- game_players rows, roster rows and contact details) and add ↺ Un-merge ... for the owner or a super manager for 30
-- days. It puts every game back on the right player and recomputes ratings."
--
-- player_merges: one row per merge, kept 30 days (the nightly clean-up deletes older ones - an un-merge is possible
-- only while its row is there). What the merge moved, as it was the moment before (src/club-store.ts mergePlayers
-- writes it in the merge's own transaction; undoMerge reads it back):
--   from_player_id / into_player_id  the player merged away, and the one kept
--   from_name / into_name            their display names then (Activity says a Club's own roster name first)
--   from_games / into_games          their counted games then
--   clubs         JSON [space id]: every Club either was on the roster of (a deleted one waiting for its purge too)
--   game_ids      JSON [game id]: the games whose game_players row moved from the one to the other
--   mvp_game_ids  JSON [game id]: the games whose MVP mark moved
--   import_maps   JSON [[import id, name key]]: staged imports' choices that pointed at the merged player
--   from_rosters / into_rosters  JSON [{ space, name, nameKey, active, addedBy, addedAt, updatedAt }]: both players'
--                 roster rows
--   from_user_id, from_email, from_phone / into_user_id, into_email, into_phone: the account links and the contact
--                 details (the merge copies what the kept player lacks and clears the other's) - read back by an
--                 un-merge only: never answered, never in an email or an audit row
--   merged_by / merged_at, undone_by / undone_at
-- Its rows go with either player (ON DELETE CASCADE): a journal never holds up the 🪦 Graveyard's purge of a player
-- (src/club-store.ts purgeGraveyardOrphans).
CREATE TABLE player_merges (
  id              TEXT PRIMARY KEY,
  from_player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  into_player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  from_name       TEXT NOT NULL,
  into_name       TEXT NOT NULL,
  from_games      INTEGER NOT NULL,
  into_games      INTEGER NOT NULL,
  clubs           TEXT NOT NULL CHECK (json_valid(clubs)),
  game_ids        TEXT NOT NULL CHECK (json_valid(game_ids)),
  mvp_game_ids    TEXT NOT NULL CHECK (json_valid(mvp_game_ids)),
  import_maps     TEXT NOT NULL CHECK (json_valid(import_maps)),
  from_rosters    TEXT NOT NULL CHECK (json_valid(from_rosters)),
  into_rosters    TEXT NOT NULL CHECK (json_valid(into_rosters)),
  from_user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  from_email      TEXT,
  from_phone      TEXT,
  into_user_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  into_email      TEXT,
  into_phone      TEXT,
  merged_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  merged_at       INTEGER NOT NULL,
  undone_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  undone_at       INTEGER
);
-- (the kept player's "merged from ..." on a roster; the other player's journal; the nightly clean-up)
CREATE INDEX player_merges_into ON player_merges(into_player_id, merged_at);
CREATE INDEX player_merges_from ON player_merges(from_player_id);
CREATE INDEX player_merges_at ON player_merges(merged_at);

-- player_aliases: the name a merged player had on a Club's roster, kept as long as the Club (2026-12-09, the owner: "one
-- merge must hold everywhere ... every board of that Club renames the merged name to the kept one ... never re-create a
-- name the server knows as merged"): a scoreboard that comes back months later still learns that "BigEd" is "Big Ed"
-- now (GET /spaces/:id/players aliases; POST /spaces/:id/players answers 409 merged_name). Written by the merge, one
-- row per Club where the merged player was on the roster; gone again with an un-merge (merge_id: its journal row, which
-- itself goes after 30 days - no foreign key).
CREATE TABLE player_aliases (
  space_id   TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  name_key   TEXT NOT NULL,
  merge_id   TEXT NOT NULL,
  merged_at  INTEGER NOT NULL,
  PRIMARY KEY (space_id, player_id)
);
CREATE INDEX player_aliases_name ON player_aliases(space_id, name_key);
CREATE INDEX player_aliases_merge ON player_aliases(merge_id);
