-- Pool Master Counter accounts: when the account's password was last set through an emailed reset link.
--
-- Why (security review 2026-12-06, docs/security-review-2026-12-06-spaces.md): anyone can sign up with
-- someone else's address and choose the password. If the address's owner then presses "Confirm my
-- email" in the message they receive, the account is confirmed - and whoever made it knows its
-- password. For an address in ADMIN_EMAILS that person would be a site manager of every shared session.
-- A password reset is the one step that proves both things at once: the link went to the mailbox, and
-- the password it sets is chosen by whoever reads that mailbox (every other session is signed out).
-- So a site manager needs password_reset_at: "Forgot password" once with the ADMIN_EMAILS address.
ALTER TABLE users ADD COLUMN password_reset_at INTEGER;
