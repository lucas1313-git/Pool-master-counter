-- Pool Master Counter accounts: the super admin's brakes and the Club's door (2026-12-09, the signed-in night test:
-- owning an unapproved Club gave Club-creation rights forever, accounts couldn't be disabled, and a posted invite code
-- let anyone in). Only adds nullable or defaulted columns: the code live before this keeps working on it.
--
-- users.disabled_at (0001) is the "🚫 Disable account" switch: sign-in, passkeys and password resets already refuse a
-- disabled account and its sessions stop working - a super manager now sets it from /admin › Accounts.

-- 🚫 "No new Clubs": when a super manager set it (null: the account may create Clubs as the rules say). Creating one
-- then answers 403 cannot_create_club.
ALTER TABLE users ADD COLUMN no_new_clubs_at INTEGER;

-- 🚪 "New members by code need approval" (the owner or a manager, on /manage): 1 - POST /spaces/join with the code makes
-- a join request a manager approves or denies; 0 (the default, as before) - in at once.
ALTER TABLE spaces ADD COLUMN join_approval INTEGER NOT NULL DEFAULT 0 CHECK (join_approval IN (0, 1));

-- 🔔 When this owner or manager last marked "who joined with the code, or asked" as seen on /manage: the notice shows
-- what came after it (the last 7 days at most), from the Club's trail (space_events member_joined "code" and
-- request_created "join").
ALTER TABLE space_members ADD COLUMN joins_seen_at INTEGER;
