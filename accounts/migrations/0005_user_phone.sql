-- Pool Master Counter accounts: the phone number given at sign-up, and when the person saw the notice that
-- their email and phone number are used for game results and invitations.
--
-- The owner, 2026-12-07: "in the signin for an account, I need the email and the phone number of the person
-- registering and a notification to say that we will send game ressults and invitations using these."
--
--   phone              normalised: an optional leading "+" and 7-15 digits, nothing else (src/validate.ts
--                      readPhone). Not unique (an "already used" answer would tell who has an account). Shown
--                      to the person themselves (GET /me) and to site managers (/admin account lookup) only -
--                      never to a session's owner, managers or players, never in an email, a log or the audit
--                      trail. NULL for accounts made before this (account.html asks for it).
--   contact_notice_at  when the account was made, or the phone number last saved, with that notice on the page.
ALTER TABLE users ADD COLUMN phone TEXT;
ALTER TABLE users ADD COLUMN contact_notice_at INTEGER;
