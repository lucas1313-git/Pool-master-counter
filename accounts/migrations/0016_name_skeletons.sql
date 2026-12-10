-- Pool Master Counter accounts: 🔤 look-alike names (2026-12-09, the signed-in night test: "Zое" - with a Cyrillic о and
-- е - sat next to "Zoe" at #3 on the Leaderboard, and 👥 Every player's search for "Zo" didn't find it; the owner's A8).
--
-- name_skel: a name's skeleton - what it looks like (js/lib/name-lookalikes.js skeleton: NFKC, the letters of other
-- scripts that pass for Latin ones as those, lower case, invisible marks gone): "Zое" and "Zoe" are both "zoe". SQL
-- can't work one out, so the server writes it with each name it writes (src/club-store.ts, src/club-import.ts) and the
-- search compares it (src/club-store.ts adminListPlayers); the look-alike refusal reads it too (src/name-lookalikes.ts
-- rosterLookalike). A comparison only: name_key stays what it was, and so do its unique index and what it means.
-- NULL until filled: the rows written before this, and those a write changed the name of without it (the triggers
-- below - a merge, an un-merge) - src/name-lookalikes.ts fillNameSkeletons fills them in batches, nightly and at the
-- first search that finds some missing.
ALTER TABLE players ADD COLUMN name_skel TEXT;
ALTER TABLE club_players ADD COLUMN name_skel TEXT;
-- (the rows still to fill, found without a scan)
CREATE INDEX players_name_skel_missing ON players(id) WHERE name_skel IS NULL;
CREATE INDEX club_players_name_skel_missing ON club_players(space_id, player_id) WHERE name_skel IS NULL;

-- A name changed by a statement that didn't write its skeleton: the old skeleton forgotten (to be filled again) - never
-- a stale one that finds the old name.
CREATE TRIGGER players_name_skel_stale AFTER UPDATE OF name_key ON players
WHEN NEW.name_key IS NOT OLD.name_key AND NEW.name_skel IS OLD.name_skel
BEGIN
  UPDATE players SET name_skel = NULL WHERE id = NEW.id;
END;
CREATE TRIGGER club_players_name_skel_stale AFTER UPDATE OF name_key ON club_players
WHEN NEW.name_key IS NOT OLD.name_key AND NEW.name_skel IS OLD.name_skel
BEGIN
  UPDATE club_players SET name_skel = NULL WHERE space_id = NEW.space_id AND player_id = NEW.player_id;
END;
