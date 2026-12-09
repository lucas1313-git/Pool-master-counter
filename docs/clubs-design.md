# Clubs - design (2026-12-07)

The owner's request, in short: the online database's shared spaces become **Clubs**. A player is one
person across every Club they play in, and their whole history (wins, losses, ratings, opponents, game
types - everything the Leaderboard and the ratings use) lives in the database, with the Club and the
session of every game. A Club shows only its own players. A Club has a name and a discreet serial
number. Super managers manage every Club and can name more super managers. A local backup imported into
the database becomes a temporary Club that a manager merges into a Club, or keeps as a new one, with the
app telling them where its players already play. **All of this is the online database only** - the app
on its own (local, the default) stays exactly as it is.

The owner's example: Luc, Bob and Bill play at Bill's Club. Bob starts a Club at a bar and Luc joins.
Bob and Luc now belong to two Clubs, and their history shows, on that day, Bob beating Luc at Bill's Club
and Luc beating Bob at the Bar Club.

## Words

| Word | Means | In the code |
|---|---|---|
| **Club** | a shared online space: its members, its roster, its sessions and games | `spaces` (the API and tables keep that name) |
| **serial number** | a Club's permanent, discreet number, e.g. `C-000123` - names change, the serial never does | `spaces.serial` |
| **session** | play within a Club on a date or at an event (a night's games, a race, a tournament) - as the app's "📋 Current Session" already means | `club_sessions` |
| **player** | one person, the same in every Club | `players` |
| **member** | an account with access to a Club (owner, manager, player role) | `space_members` (as now) |
| **super manager** | manages every Club; can name and remove other super managers | `super_managers` (replaces the ADMIN_EMAILS-only rule) |

Careful: the app already has "club teams" (persistent teams credited from the win popup -
`buildClubTeamBadge`). They are a different thing and keep their name; the UI never shortens a Club to
"club team".

## Decisions (the owner, 2026-12-07)

1. **The same player across Clubs.** When the email and the phone match, it's the same player,
   automatically. Otherwise the manager decides: pick an existing player (from the candidates the
   server suggests) or create a new one. Concretely:
   - an exact match on a normalised email or phone, with nothing contradicting it (no other email or
     phone on record that differs), links automatically;
   - a match on one with the other different, a name-only match, or no contact details: the manager
     sees the candidates and decides (same person / a new player);
   - a player linked to an account inherits the account's confirmed email and phone.
2. **One rating everywhere** (my recommendation, not contradicted): games in every Club count toward
   one rating, computed by the server with the app's own rating rules.
3. **A Club's Leaderboard counts that Club's games**; a player's own page shows everything, with the
   Club and session of each game.
4. **Who sees other Clubs' results:** the player, and the managers of the Clubs that player belongs
   to. Members with the player role see their own Club's games.

   **Narrowed for privacy by the security review (2026-12-07, while the owner slept - the owner can widen it
   later):** only **the player themselves** (the account linked to them) and **super managers** see their games in
   every Club. **A Club's owner and managers see the player's games only in the Clubs they own, manage or belong to**
   - head-to-head and the player's page included - never another Club's games, name or serial; members with the
   player role see their own Clubs' games, as before. Why: with the automatic match (decision 1), anyone who made a
   free Club and knew a person's email and phone could add them and so read their whole history everywhere. Ways to
   widen it again: other-Club history for managers of a Club where the player has actually played, or with the
   player's consent (`historyScope` in `accounts/src/club-store.ts`;
   [docs/security-review-2026-12-07-clubs-part-2.md](security-review-2026-12-07-clubs-part-2.md)).

## Data (the database)

- `spaces` + `serial` (unique, sequential, never reused, assigned on creation and to the existing
  spaces by the migration). The id stays the internal key; the serial is the human-facing one.
- `players`: id, display name, `user_id` (an account, when linked), `email_norm` / `phone_norm` (for
  matching; visible only to super managers and the managers of the player's Clubs), created_by,
  created_at, `merged_into` (a player found to be the same as another: history follows).
- `player_merges` (2026-12-09): each merge's journal, 30 days - what it moved, for ↺ Un-merge (the owner of every Club
  involved, or a super manager, merges and un-merges); `player_aliases`: a merged player's old roster names, as long
  as the Club, for the scoreboards (migration 0010; docs/clubs-api.md).
- `club_players`: space_id, player_id, the name used in that Club, added_at, active - a Club's roster.
- `club_sessions`: id, space_id, label, kind (`day` | `race` | `tournament` | `league` | `practice` | `import`),
  started_at, ended_at.
- `games`: id, space_id, session_id, played_at, game_type, unit, target, is_team, race info (race id,
  target, won race), mvp, duration, balls left, skunk, source (`live` | `import`), `import_id`,
  `dedup_key` (a hash of played_at + players + scores: the same game imported twice is stored once).
- `game_players`: game_id, player_id, side (team), score, won, rating_before, rating_after, weight.
- `player_ratings`: player_id, rating, games, manual adjustments - kept by the server.
- `super_managers`: user_id, named_by, named_at.
- `imports`: id, uploaded_by, created_at, status, the parsed backup (staged, not yet in any Club),
  the suggestions, the chosen target.

Everything a Club scores goes through these tables: the live board's state keeps syncing as documents,
as today, but every **finished game** is also recorded as a structured game, so history, the
Leaderboard and ratings can span Clubs.

## Ratings

- The rating rules move out of js/app.js into a shared library, `js/lib/rating.js` (UMD, like
  js/lib/shot-scan.js): pairwise and team results, weights (league matches, rotating teams), K by pair.
  The app uses it for the local mode exactly as now; the server uses the same file.
- The server applies a recorded game at once. A game inserted in the past (an import) recomputes the
  ratings from that point (or all of them, in the daily cron, if that's simpler and fast enough) -
  the result is always what replaying every game in time order gives.

## The app in the online database

- **"Create new Club" while already in a Club**: a new Club with a fresh current session, no games and
  an empty roster - the players are added from the manager's other Clubs, the contact sheet or new.
  Each player's history stays in the database and follows them.
- **A Club's roster**: only that Club's players.
- **Adding a player**: the server suggests matches (decision 1); auto-linked when email and phone match.
- **A finished game**: recorded on the server with its Club and current session (a manager's device;
  queued offline; never twice - dedup_key).
- **Leaderboard** (in a Club): that Club's games, the players' one rating.
- **A player's page**: their whole history from the server - each game with its date, Club and session,
  opponents, game type, the rating change. Who may see it: decision 4.
- **Sessions**: a Club's sessions (by date or event) listed, each with its games.

## Importing a local backup into the database

1. A manager imports a backup (💾 Restore, while online - or on /manage). It does **not** merge into
   the device or a Club right away: the server stages it as a **temporary Club** (an import).
2. The app goes to the Club management page (/manage, the import), where:
   - each imported player is shown with its candidates (decision 1) - auto-matched when email and
     phone match, otherwise the manager picks or keeps them new;
   - the Clubs where the imported players already play together are suggested ("5 of these 6 players
     are in Bill's Club");
   - the manager chooses **merge into a Club** (theirs) or **keep it as a new Club** (named, with a
     serial).
3. The games go in with their original dates, sessions grouped by day; duplicates are skipped
   (dedup_key); the ratings are recomputed.

## Super managers

- The first: the ADMIN_EMAILS address (lucas1313@gmail.com), with its one password reset (the security
  review's pre-hijacking rule).
- A super manager can name another super manager (an existing confirmed account, chosen by email -
  without revealing whether an address has an account) and remove one. The last one can't be removed.
- Everything is audited. /admin gets a Super managers tab.

## Order of work

1. **Backend**: the tables and migration, serials, players and matching, sessions, structured games,
   the shared rating library and the server ratings, the Leaderboard and history queries with the
   visibility rules, imports (staging, suggestions, merge or new Club), super managers. A contract:
   `docs/clubs-api.md`. Tests. **Done 2026-12-07** (`accounts/migrations/0006_clubs.sql`; the contract
   [docs/clubs-api.md](clubs-api.md), with the decisions taken while the owner slept - e.g. automatic only when
   the email AND the phone match - and where the red team should look).
2. **App and pages**: the words (Club), Create new Club, adding players with matches, finished games to
   the server, the Club Leaderboard and the player history from the server, imports → /manage, the
   serial shown discreetly, /admin's super managers. **The app's side done 2026-12-07** (js/app.js "🏛 Clubs
   part 2", js/cloud-sync.js `PMCCloud.club` / `freshClub`, `tests/probe_clubs_app.js`): a game goes a few
   seconds after its win (its balls left typed in), queued on the device (`poolMasterCounter.clubOutbox.v1`)
   until the server has it, `clientId` = the device's id + the game's time; a game taken back (↩ Undo, ✏️ −, 🗑,
   a session not saved) is never sent or is voided; the Club session is the pool day's `day` session; the board's
   players go onto the roster (typed in by hand: the candidates offered; another way: only the automatic match or
   a new player, else a toast offers to say who); "Create new Club" while in one clears this device's copy of the
   old Club (nothing online) and carries the contact sheet over; the Leaderboard's Players view in a Club ranks
   the server's numbers with the app's methods (Teams and leagues stay the device's own); the player page lists
   the server's history and head-to-head, showing only what the server returns (since the security review a
   manager's answer has `scope: "clubs"` too: the page then says only their own Clubs' games show, and a name the
   server holds back falls back to this Club's roster name); `413 quota_exceeded` on a game: said in a toast and
   kept in the ☁️ panel, that game never retried. A ✏️ winner change voids the Club's copy and sends the game again
   under a clientId of its own - a millisecond later when its new result is one the Club holds voided (the dedup
   key's unique index counts voided games).
   **/manage's ➕ Add players** (2026-12-07, merged with the other session's name-only form - the owner: "i need to
   be able to add players to a club without having their email or phone numbers"): one form under Players - a name
   is enough, email and phone optional - and the Club's contacts (any contact, with or without an email or a phone);
   each goes on the Club's roster (matched as above) and on its scoreboard's list (docs/sessions-api.md).
3. **Security pass** on both (red team, as before). **Backend done 2026-12-07**:
   [docs/security-review-2026-12-07-clubs-part-2.md](security-review-2026-12-07-clubs-part-2.md) (decision 4
   narrowed, the rating replay's cost, storage counting; the pages and the app still to review).
4. **Deploy**: the owner runs the migration and the deploy; then the site.

Local mode: untouched. Nothing of this runs without the online database.
