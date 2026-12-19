-- Pool Master Counter accounts: renames kept (2026-12-09, the signed-in night test: a manager renamed Denis - a 2-14
-- record - to "Sam", the name a merge had just freed, and nothing kept the old name anywhere; Activity said only
-- "renamed a player").
--
-- One row per rename of a player in a Club: what Activity says ("renamed Denis → Sam"), what the Leaderboard shows next
-- to the new name for 7 days ("(was Denis)"). Names as the roster had them - text a manager typed, so never copied into
-- space_events or an email; read only by those who may see that Club's roster.
CREATE TABLE club_player_renames (
  id          TEXT PRIMARY KEY,
  space_id    TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  old_name    TEXT NOT NULL,
  new_name    TEXT NOT NULL,
  renamed_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  renamed_at  INTEGER NOT NULL
);
CREATE INDEX club_player_renames_player ON club_player_renames(space_id, player_id, renamed_at);
CREATE INDEX club_player_renames_time ON club_player_renames(renamed_at);
