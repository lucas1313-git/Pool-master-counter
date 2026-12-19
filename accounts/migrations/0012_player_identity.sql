-- Pool Master Counter accounts: a player's identity, guarded (2026-12-09, the signed-in night test: a cheating manager
-- took over a player by changing her email to his sock puppet's address, and pulled players from other Clubs into his
-- own Club without asking them; typing an email also showed another Club and a rating). The owner's A5 and A6:
--   * a played or linked player's email and phone: the owner of every Club they play in, or a super manager;
--   * a new email counts once a link sent to it is opened (the old address is told);
--   * an account is never linked to a player because a manager typed its address: the account asks ("🔗 Is this
--     you?"), a manager of the player's Club confirms;
--   * a player who plays in a Club the adder doesn't manage joins their roster only once the player (or that Club's
--     owner) accepts - until then their games there don't count;
--   * a linked player can take herself off a roster of a Club she never joined.

-- ⏳ A roster place waiting for approval (A6.1): pending_since / pending_by - asked by whom, since when. Not "one of the
-- player's Clubs" until accepted (accounts/src/club-store.ts: canSeePlayer, managesAllClubsOf, clubsOfPlayer, ...), and
-- a game recorded with them there doesn't count while it waits (gameCountsSql, and the trigger below). Accepted:
-- both cleared. Declined: declined_at, active 0 - off the roster for good, but kept, so the games recorded while it
-- waited never count (asked again: waiting again, from the first request). left_at: the player took herself off this
-- roster ("Remove me from this roster", A6.4) - put back on, she's asked again.
ALTER TABLE club_players ADD COLUMN pending_since INTEGER;
ALTER TABLE club_players ADD COLUMN pending_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE club_players ADD COLUMN declined_at INTEGER;
ALTER TABLE club_players ADD COLUMN left_at INTEGER;
CREATE INDEX club_players_waiting ON club_players(player_id) WHERE pending_since IS NOT NULL AND declined_at IS NULL;

-- A game recorded (live or imported) with a player whose place in that Club waits for approval: not counted from the
-- start - whatever stored it (src/club-store.ts insertGames takes the Club's ratings mode only). Accepting recounts.
CREATE TRIGGER game_players_waiting_roster AFTER INSERT ON game_players
WHEN NEW.counted = 1 AND EXISTS (
  SELECT 1 FROM games g JOIN club_players cp ON cp.space_id = g.space_id
  WHERE g.id = NEW.game_id AND cp.pending_since IS NOT NULL
    AND cp.player_id IN (SELECT gp.player_id FROM game_players gp WHERE gp.game_id = NEW.game_id))
BEGIN
  UPDATE games SET counted = 0 WHERE id = NEW.game_id;
  UPDATE game_players SET counted = 0 WHERE game_id = NEW.game_id;
END;

-- A player's email or phone changed (A5.2, A5.4): one row per change, through the Club it was made in. An email waits
-- for the link sent to it (token_hash, expires_at; new_value only while it waits - cleared once used, replaced or
-- expired-and-replaced); a phone applies at once (no SMS: new_value never kept). old_masked / new_masked
-- ("k***@example.com", "•••• 1234") are what the Activity line says - the trail never holds a contact detail.
--   space_id  the Club it was made in (no foreign key: the Activity line outlives a purge)
CREATE TABLE player_contact_changes (
  id            TEXT PRIMARY KEY,
  player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  space_id      TEXT,
  kind          TEXT NOT NULL CHECK (kind IN ('email', 'phone')),
  new_value     TEXT,
  old_masked    TEXT,
  new_masked    TEXT,
  token_hash    TEXT,
  requested_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  requested_at  INTEGER NOT NULL,
  expires_at    INTEGER,
  applied_at    INTEGER,
  cancelled_at  INTEGER
);
CREATE UNIQUE INDEX player_contact_changes_token ON player_contact_changes(token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX player_contact_changes_player ON player_contact_changes(player_id, requested_at);

-- 🔗 "Is this you?" (A5.3): an account asks to be linked to the player whose email is its confirmed address; a manager
-- of one of the player's Clubs confirms ('linked') or declines; 'not_me': the account said it isn't them.
CREATE TABLE player_link_requests (
  player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        TEXT NOT NULL CHECK (status IN ('pending', 'linked', 'declined', 'not_me')),
  requested_at  INTEGER NOT NULL,
  decided_at    INTEGER,
  decided_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (player_id, user_id)
);
CREATE INDEX player_link_requests_user ON player_link_requests(user_id);
CREATE INDEX player_link_requests_waiting ON player_link_requests(player_id) WHERE status = 'pending';
