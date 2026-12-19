-- Pool Master Counter accounts: joining a shared session ("space") with its invite code is immediate, asking a
-- session manager by email to be added, and email invitations that carry a roster name.
--
-- The owner, 2026-12-07: "with an invite code, someone should be able to join right away ... we need a button to
-- request an invitation from the manager, with an input for his email, and the name of the new player. the email
-- should have a direct link for the manager to click, that would add this player to the session. the same email
-- should not be sendable more than 3 times so we avoid DOS and spam attack ... in the session management, the
-- manager should be able to add directly players from the contact list to the session."
--
-- Nothing here changes the rows already there. Join requests made before this (kind 'join', pending) stay as they
-- are and can still be approved or denied on /manage; someone who joins with the code meanwhile has theirs closed
-- ('superseded'). The contract: docs/sessions-api.md.

-- "Add me to one of your sessions": a signed-in user asks whoever reads an email address - if it belongs to a
-- session owner or manager - to add them as a player under the roster name they typed. A row is kept for EVERY
-- request, whatever the address turns out to be (the requester's own list, and the limits, must look the same
-- for an address that is a manager, an account that isn't, and no account at all):
--   manager_email_hash  SHA-256 of "invite-request:" + the lower-cased address (no address of someone who may
--                       not have an account is stored);
--   email_hint          "l***@example.com", for the requester's own list only;
--   manager_user_id     set after the answer (the lookup is timed after it) when the address is a confirmed
--                       account that owns or manages a live session - only that person can open the link;
--   token_hash          SHA-256 of the random token in the emailed link (32 bytes; the token itself is never
--                       stored); a link works once, until expires_at (14 days);
--   player_name         the name the requester typed: shown on /manage as text, never put in an email.
CREATE TABLE space_invite_requests (
  id                  TEXT PRIMARY KEY,
  requester_user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  manager_email_hash  TEXT NOT NULL,
  email_hint          TEXT NOT NULL,
  manager_user_id     TEXT REFERENCES users(id) ON DELETE CASCADE,
  player_name         TEXT NOT NULL,
  token_hash          TEXT NOT NULL UNIQUE,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at          INTEGER NOT NULL,
  expires_at          INTEGER NOT NULL,
  decided_at          INTEGER,
  decided_by          TEXT REFERENCES users(id) ON DELETE SET NULL,
  -- the session the requester was added to (accepted)
  space_id            TEXT REFERENCES spaces(id) ON DELETE SET NULL
);
CREATE INDEX space_invite_requests_requester ON space_invite_requests(requester_user_id, created_at);
CREATE INDEX space_invite_requests_manager ON space_invite_requests(manager_user_id, status);
CREATE INDEX space_invite_requests_expires ON space_invite_requests(expires_at);

-- How many requests one person has ever sent to one address - at most 3 (counted for every address, so the
-- limit itself says nothing about it). Not cleaned up: "ever" (it goes with the account).
CREATE TABLE space_invite_request_pairs (
  requester_user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  manager_email_hash  TEXT NOT NULL,
  attempts            INTEGER NOT NULL,
  first_at            INTEGER NOT NULL,
  last_at             INTEGER NOT NULL,
  PRIMARY KEY (requester_user_id, manager_email_hash)
);

-- An email invitation can name the roster player the invitee is ("➕ Add players from your contacts"): once the
-- invitee signs in with that (confirmed) address they are a member, linked to this name if it's still free.
ALTER TABLE space_invites ADD COLUMN player_name TEXT;
