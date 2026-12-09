-- Pool Master Counter accounts: 🚩 flags that point at someone, looked at once (2026-12-09, the signed-in night test:
-- the super admin found that the 🚩 flags cried wolf on honest nights and missed real cheating - the owner: "Add ✓
-- Looked at it, which hides a flag until new evidence arrives", and "email every super manager once a day when a 🚩
-- flag is new").
--
-- The flags themselves are worked out when asked (src/club-store.ts clubFlags, src/club-flags.ts); what's kept here is
-- what people did about them. Each flag has its "evidence" - a number that only grows when there's something new
-- behind it (the newest event or game behind it, or a count): a flag looked at stays hidden while its evidence is no
-- more than it was then.

-- One row per Club and flag code, written by the nightly sweep (src/club-flags.ts refreshFlagState) and by "✓ Looked
-- at it":
--   first_seen_at      when it came up (again: once it's back after being looked at, or gone and back);
--   evidence           its evidence when last seen;
--   emailed_at         when the super managers' daily email told them (null: not yet);
--   reviewed_at / reviewed_by / reviewed_evidence   "✓ Looked at it": when, by whom, and the evidence then.
-- A row whose flag went away is dropped by the sweep, unless it was looked at (the review then outlasts a flag that
-- comes and goes). Gone with its Club when that's purged.
CREATE TABLE club_flag_state (
  space_id           TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  code               TEXT NOT NULL,
  first_seen_at      INTEGER NOT NULL,
  evidence           INTEGER NOT NULL,
  emailed_at         INTEGER,
  reviewed_at        INTEGER,
  reviewed_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_evidence  INTEGER,
  PRIMARY KEY (space_id, code)
);

-- When the daily 🚩 email last went out (one row): the sweep runs nightly on Workers, hourly on Node - the email at
-- most once in 20 hours either way.
CREATE TABLE club_flag_mail (
  id       INTEGER PRIMARY KEY CHECK (id = 1),
  sent_at  INTEGER NOT NULL
);
