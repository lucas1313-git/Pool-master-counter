# Clubs part 2 API - the contract

The backend for **Clubs part 2** (the design the owner approved: [docs/clubs-design.md](clubs-design.md)): serial
numbers, one player across Clubs, a Club's roster and sessions, structured games, one rating everywhere, the Club
Leaderboard, a player's history across Clubs, imports of local backups, super managers - plus hand-overs and
manager invitations that wait for a click. The app and the pages build from this document; the security pass
attacks it.

It extends [docs/sessions-api.md](sessions-api.md): **every ground rule there holds here** (same origin, cookie
auth, confirmed email, `Origin` and `Content-Type: application/json` on every `POST`, a JSON object body, only the
fields listed - anything else is `400 invalid_input` naming the field -, 404 means "not for you", errors as
`{ error, message, field?, retryAfter? }`, names are untrusted text). A Club is still a **space** in the paths and
the code.

> **Changed by the security review, 2026-12-07** ([docs/security-review-2026-12-07-clubs-part-2.md](security-review-2026-12-07-clubs-part-2.md)) -
> for the pages and the app being built from this contract:
>
> 1. **Who sees other Clubs' results (decision 4) is narrowed.** Only the player themselves (the account linked to
>    them) and super managers see a player's games in every Club. **A Club's owner and managers now see the player's
>    games only in the Clubs they belong to** - exactly like members with the player role. So `GET /players/:id`,
>    `/players/:id/history` and `/players/:id/head-to-head/:other` answer **`scope: "clubs"`** to owners and managers
>    too (before: `"all"`), with `clubs`, `games` and the head-to-head totals limited to the caller's own Clubs. The UI
>    must not assume a manager sees everything: show "their games in your Clubs" unless `scope` is `"all"`.
> 2. **Names**: a player summary's `name` (and head-to-head's `player.name`) is, for `scope: "clubs"`, the player's
>    name **in the caller's own Club** (the first of them) - not the name another Club gave them; it can be `null`. The
>    candidates' `name` (`POST /spaces/:id/players/candidates`) and an import's candidates' `name` are likewise their
>    name in one of the caller's own Clubs (super managers: the player's first name), and a **name match** in an
>    import's suggestions only compares names on the uploader's own rosters.
> 3. **The merge's answer** (`POST /players/merge`) gives the player as the caller may see them (`scope` rules above),
>    no longer always every Club.
> 4. **A Club's games have their own room**: as much as `SPACE_QUOTA_BYTES` (50 MiB by default, about 40,000 typical
>    games), besides its documents. Past it, `POST /spaces/:id/games` and an import's merge answer **`413
>    quota_exceeded`** with `quotaBytes`, `gamesBytes`, `adding` (nothing stored; an import stops part way and can be
>    merged again into another Club or after the owner raises the setting). The space view has a new **`gamesBytes`**.
>    A game's counted size is now honest about long names and big details (the Limits table).
>
> The owner can widen point 1 again later (e.g. other-Club history for managers of a Club where the player has
> actually played, or with the player's consent): it is one function, `historyScope` in `accounts/src/club-store.ts`.

> **Changed 2026-12-09 - safe merges** (the signed-in night test: a manager, "Raf", merged the owner's player into his
> own and kept their wins; the Activity said only "Raf merged two players into one"):
>
> 1. **Only the owner of every Club involved, or a super manager, merges** (`403 owner_only` for anyone else - the
>    page says "Ask the owner"), and **never a linked player** short of a super manager (`403 player_linked`).
> 2. **Every merge is journaled for 30 days and can be undone**: `POST /players/merge/:mergeId/undo` (↺ Un-merge).
>    The merge's answer has `mergeId`.
> 3. `players_merged` is now written **in every live Club either player was on** (`detail: "merge:<id>"`), and the
>    trail answers both names and both game counts as the event's `info`; a new `players_unmerged`.
> 4. The roster (`GET /spaces/:id/players`) has `mergedFrom` on each entry for the Club's admins, and - for every
>    member - `aliases` (names merged away here, and who they are now) and `removed` (players taken off), so a
>    scoreboard renames the one and never makes either again; `POST /spaces/:id/players` with a name merged away here
>    answers `409 merged_name` with the player it is now.
>
> Schema: `accounts/migrations/0010_merge_journal.sql` (`player_merges`, `player_aliases`) - **migrate before deploying**.

> **Changed 2026-12-09 - games a Club can trust** (the signed-in night test: a cheating manager inflated ratings with
> back-dated games and a fake backup, and took back a rival's real losses - no trace of whose, why, or how to undo it;
> a 🎱 game starter's take-backs never reached the Club - the owner's A2, A3, A4, A10 part 4, A12.3, A14.2):
>
> 1. **`POST /spaces/:id/games` refuses a game dated before the Club existed** (`400`, `field: "ts"` - for everyone;
>    an import's old games are what imports are for) and one **more than 10 minutes ahead** (it was a day).
> 2. **⏳ Games held for the Club's owner** - in a Club whose games count for ratings: one sent more than **12 hours**
>    after it was played (`held: "late"` - the owner's and super managers' own count), a member's **61st game in an
>    hour** (`"burst"` - the owner's too; super managers' never), and a **backup merged by anyone but the owner** (or a
>    super manager), or **the owner's second that day** (`"import"`). A held game is stored and listed (`held`) but
>    counts for nothing - ratings, the Leaderboard, session counts - until the owner or a super manager **counts it**
>    or **takes it back** (`/spaces/:id/held-games`).
> 3. **A take-back says why** (`reason`, required) and keeps the role of whoever did it; **taken-back games stay
>    listed** with who, when and why, and **the owner can put one back** (`POST .../games/:id/restore`). The owner and
>    super managers take back any game at once; **a manager or a 🎱 game starter takes back his own game of today's
>    pool day** (or under 12 hours old) at once; anything else is a **request** (`202 { requested: true, needs }`) for
>    the owner (a manager's) or a manager (a game starter's) - `/spaces/:id/void-requests`.
> 4. **🗑 Bulk take-backs** (`POST .../games/void-many`), **"Changes to my record"** (`GET /players/me/changes`), who
>    recorded each game (`recordedBy`) and every game recorded in the Activity (`game_recorded`), the **🚩 `backdated`**
>    and **⏳ `held_games`** flags, and what a real game can hold (balls left within the rack, scores within the target,
>    targets and league matches of a real size).
>
> Schema: `accounts/migrations/0011_game_trust.sql` (`games.held`, `void_reason`, `void_role`, `time_zone`;
> `game_void_requests`; `record_changes`) - **migrate before deploying**. The app sends a take-back's reason (an older
> server refusing the field is asked again without it) and its time zone with each game.

> **Changed by the signed-in night test, 2026-12-09 (A5, A6, B5 - [A player's identity](#a-players-identity-2026-12-09))**:
> a cheating manager took over a player by changing her email to his sock puppet's address, and pulled players of
> other Clubs into his own without asking them. Now:
>
> 1. A **played or linked** player's email and phone: only the **owner of every Club** they play in, or a super
>    manager (`403 owner_only`). A new email counts once **the link sent to it** is confirmed (the old address
>    is told); a phone (or an email removed) at once.
> 2. **Nothing links an account to a player by itself** any more: `GET /players/me` offers `suggestion` ("🔗 Is this
>    you?"), the account asks (`POST /players/:id/claim`), a manager of one of the player's Clubs confirms.
> 3. Adding a player who plays in a Club the caller doesn't manage (by id, the automatic match, "ask to add them?")
>    makes a place that **⏳ waits** (`pending: true`): the player (if linked) or that Club's owner accepts or declines.
>    Until then her games there don't count and the Club isn't one she plays in. A ⏳ Club waiting for approval takes
>    no player of another Club (`403 club_pending_approval`).
> 4. Candidates say of a player the caller can't see only **that one exists** (`{ playerId: null, exists: true, ...,
>    askToAdd: true }`); an import's automatic match too (`automatic.askToAdd`). `POST /imports`: owners and managers
>    of a Club, and super managers, only.

> **Changed 2026-12-09 - the end of the evening** (the signed-in night test: End night closed nothing, the server never
> emailed results, the report came from the device's own data, the opt-in hid inside a rating popup, and players were
> never told when their record changed - the owner's B3, D1, D2, D3, D4):
>
> 1. **🌙 Close the night**: `POST /spaces/:id/sessions/:sid/update { endedAt }` on an open session now also queues, for
>    a day session, each linked player's **"Your night at Club № …"** email (once per night and player, whatever reopens
>    and closes it; `night_results`) and writes `session_closed`. Reopening (`endedAt: null` on a closed one) needs a
>    **`reason`** (`400`, `field: "reason"`) and writes `session_reopened`. **The 5 a.m. boundary**: the cron (hourly
>    now - `accounts/wrangler.jsonc` has a second trigger, `47 * * * *`) and the Node server's hourly sweep close every
>    open day session whose pool day is over **in its own time zone** (the zone its latest game was sent with, else UTC)
>    at that 5 a.m. (`session_closed`, no actor, `detail: "session:<id>;auto"`); a night that ended more than two days
>    ago closes without emails.
> 2. **`GET /spaces/:id/sessions/:sid/night`** - the night as the server counted it (each player's games, wins, losses,
>    races won, rating before → after, best streak), **what changed after it was closed, with why** (`night_changes`: a
>    game sent into it, taken back, put back - **a put-back of a closed night's game needs a `reason`** -, a winner
>    changed, the night reopened), and the results emails sent. **`POST /spaces/:id/sessions/:sid/email`** -
>    📧 the night's results, **sent by this server** to the Club's players who get them (below), a copy to me, once in
>    10 minutes a night.
> 3. **✏️ `POST /spaces/:id/games/:gid/change-winner`** `{ reason, winners, losers }` - the game taken back with the
>    reason and a **corrected copy** recorded in its place (`correctedFrom` on games; no `tableId` / `rackNo` of its
>    own), with the take-back's rights; what one may not do alone waits as a request (`game_void_requests.correction`;
>    the requests list says `correction`).
> 4. **🔔 who gets the results**: players **linked to an account** - `reportEmail` on the roster (owner, managers, super
>    managers), set on `/manage` › Edit… (`POST .../players/:pid/update { reportEmail }`) or by the player herself
>    (`POST /players/me/clubs/:spaceId/report { on }`; `GET /players/me`'s `clubs[].reportEmail`). On unless turned off:
>    for the nights they played; turned on by hand: every night. A manager never turns back on what the player turned off
>    (`409 player_choice`); a player with no account: `409 not_linked` (the scoreboard keeps its own contact flag for them).
> 5. **"Changes to my record"** (`GET /players/me/changes`) has every kind: `voided`, `restored`, `edited`, `backdated`
>    (a game sent with a date before the pool day it was sent on; a backup's games - one line per player), `rating_jump`
>    (a game moved them more than 50 points), `roster_added`, `roster_removed`, `merged`, `unmerged`, `renamed` - each
>    with its `detail`, `new` and `disputed`, and the answer's `unseen` / `seenAt`. **`POST /players/me/changes/seen`**
>    (the dot on 👤 My account), **`POST /players/me/changes/:changeId/dispute`** ("🚩 This is wrong" - the
>    `player_disputes` flag for super managers, `record_disputed` in the Club's Activity). A **daily digest** email of
>    new lines - counts and Club numbers only.
> 6. **Mine**: `GET /players/me/nights` (🌙 "Your last night"), `GET /players/me/notices` (the 👤 menu: the dot and the
>    last night), `GET|POST /players/me/emails` (`nightEmail`, `changesEmail` - both on unless turned off).
> 7. New emails (`kind`): `night-results`, `night-player`, `record-digest` - counts, the Club's №, links; never a name.
>
> Schema: `accounts/migrations/0018_night_results.sql` (record_changes rebuilt with more kinds, `ref_id`, `amount` and
> a nullable game; `record_disputes`, `account_email_prefs`, `night_results`, `night_mail`, `night_changes`;
> `club_players.report_email` / `report_email_by`, `games.corrected_from`, `game_void_requests.correction`) - **migrate
> before deploying**, then deploy the Worker (its new cron trigger comes with it). Code: `accounts/src/nights.ts`,
> `night-routes.ts`, `night-events.ts`, `record-changes.ts`; tests: `accounts/test/night.test.ts` and the 🌙 step of
> `test/workers-smoke.ts`.

> **Changed 2026-12-09 - 🔤 look-alike names** (the signed-in night test: "Zое" - with a Cyrillic о and е - sat next to
> "Zoe" at #3 on the Leaderboard, and searching "Zo" didn't find it; "BigEd" was accepted next to "Big Ed" without a
> question - the owner's A8). One set of rules, `js/lib/name-lookalikes.js`, for the server, the pages and the app:
>
> 1. **A word mixing Latin letters with Cyrillic or Greek ones is refused** wherever a player's name is read
>    (`400 invalid_input`, the name's field, **`reason: "mixed_scripts"`**).
> 2. **A name that looks like another active player's on the Club's roster is refused** - the same *skeleton* (NFKC,
>    the letters of other scripts that pass for Latin ones folded into those, lower case, invisible marks gone), not
>    the same name: **`409 name_lookalike`**, `like: "<the roster's name>"`, message "Zое looks like Zoe" - on adding
>    (`POST /spaces/:id/players`), renaming or putting back (`.../update`), a backup's merge (`field:
>    "players[i].name"`) and a member's "Player name…" (`field: "playerName"`). A name that both mixes alphabets and
>    looks like a roster name is said as the look-alike. The same name in another case is still `409 conflict`.
> 3. Each refusal is in the Club's Activity: **`name_lookalike_refused`**, `detail: "mixed" | "lookalike"` (never the
>    name typed; a look-alike's `target_player_id`: the player it looks like), in the `roster` filter - and behind the
>    new **🚩 `lookalike_names`** flag.
> 4. **👥 Every player** (`GET /admin/players?q=`) finds a name by its skeleton too: "Zo" finds "Zое".
> 5. **Candidates** (`POST /spaces/:id/players/candidates`) include the players **near** the name - the same once case,
>    spaces, hyphens, apostrophes, accents and look-alike letters are left out ("BigEd" → "Big Ed", "Marc Andre" →
>    "Marc-André") - on the rosters of the caller's own Clubs and this one: `match: ["name"]`, **`near: true`**, `name`
>    the roster name they were found under. The pages and the app ask "Did you mean Big Ed?" before adding.
>
> Schema: `accounts/migrations/0016_name_skeletons.sql` (`players.name_skel`, `club_players.name_skel` and two triggers)
> - **migrate before deploying**.

> **Changed 2026-12-09 - 🎱 virtual tables** (the owner: "if 2 players start a game in the same club, they should not be
> able to use the same players, they will get a virtual new pool table, so clubs could have multiple tables but not
> share active players"; the signed-in night test's C1 and C4 - two tables and two managers collided on one live
> board, and a rack waited 6 s to 5 minutes on a tablet before it went) - [Tables](#tables-2026-12-09):
>
> 1. **Each board playing for a Club is a table** - "Table 1", "Table 2"... (the lowest number free among the Club's
>    live tables) - from its first game that night: `/spaces/:id/tables`. Its **scorer** (the device and the account on
>    it) owns its board; another device opening it watches, takes it over ("Take over from Gus?") or starts another table.
>    Each table's board is its own document (Table 1's the scoreboard's own, Table 2's on `poolMasterCounter.state.v2.t2`...
>    - a 🎱 game starter writes those too).
> 2. **A player Playing at one table can't be made Playing at another** (Standby players are free): the board's seats
>    answer `409 player_at_other_table`. Freed when benched there, when that table's night ends (🌙 End night, 5 a.m.
>    where it's played, a manager's Close), by a manager's "Free this player", or after 30 minutes with no rack there.
> 3. **Games carry `tableId`** (and `rackNo`, the rack's number in its race): a game with a player who was Playing at
>    another table **when it was played** is refused (`409 player_at_other_table`).
> 4. **The same rack from another device is refused** - the same players, and the same race and rack number or the same
>    session within 5 seconds: `409 duplicate` with the stored game's `gameId` (C1.2).
> 5. **A game's balls left and skunk can follow it**: `POST /spaces/:id/games/:gameId/update` (C4 - the app sends a game
>    the moment it's won).
>
> Schema: `accounts/migrations/0017_club_tables.sql` (`club_tables`, `club_table_seats`, `games.table_id`, `games.rack_no`)
> - **migrate before deploying**: the new code writes `games.table_id` / `rack_no` with every game recorded.

Code: `accounts/src/clubs.ts` (routes), `club-store.ts` (players, rosters, sessions, games, queries, merges and
un-merges), `player-merges.ts` (a merge's journal and aliases read back), `merge-events.ts` (its Activity lines),
`game-events.ts` (a game's Activity lines), `club-ratings.ts` (the rating replay), `club-import.ts` (backups),
`club-validate.ts` (input checks), `super-managers.ts`; hand-overs and serials in `space-store.ts` / `spaces.ts`; a
player's identity (contact changes, link requests, roster requests - 2026-12-09) in `player-identity.ts` and
`identity-routes.ts`; look-alike names in `name-lookalikes.ts` (the rules: `js/lib/name-lookalikes.js`). Schema:
`accounts/migrations/0006_clubs.sql` (`0010_merge_journal.sql`: the merges' journal and
aliases; `0011_game_trust.sql`: held games, take-backs' reasons, requests, record changes; `0012_player_identity.sql`:
a player's identity; `0016_name_skeletons.sql`: the names' skeletons). Tests: `accounts/test/clubs.test.ts`,
`club-ratings.test.ts`, `club-imports.test.ts`, `name-lookalikes.test.ts`,
`club-permissions.test.ts`, `merge-safety.test.ts`, `contact-safety.test.ts`, `cross-club-adds.test.ts`,
`game-trust.test.ts`, and the Clubs part 2 steps of `test/workers-smoke.ts` (D1).

## To deploy (the owner)

1. `cd accounts && npx wrangler d1 migrations apply DB --remote` - applies `0006_clubs.sql` (and anything before it
   not there yet). **Migrate before deploying**: the new code reads `spaces.serial`, `super_managers` and the new
   tables on every request (a Worker without the migration answers 500 on every Club route and on `/me`).
   The migration only adds: existing Clubs get their serial numbers in creation order; nothing else changes.
2. `npx wrangler deploy` (the accounts Worker).
3. The site (pages and app) once they are built from this contract. **Until then**, two things the current pages do
   change behaviour: `POST /spaces/:id/transfer` now answers `202` (an offer the new owner accepts - the page still
   shows the Club unchanged, which is now right) and an emailed manager invitation waits in "Invitations for you"
   (`GET /spaces/invites`, Accept) instead of joining by itself.
4. The ADMIN_EMAILS account keeps working as it is (its one "Forgot password" proof still applies); `/me` says
   `superManager` and still `siteManager`.

## Words

| Word | Means | In the code |
|---|---|---|
| **Club** | a shared online space | `spaces` |
| **serial** | a Club's permanent number, `C-000123` - names change, the serial never does | `spaces.serial` |
| **player** | one person, the same in every Club | `players` |
| **roster** | a Club's players, each under the name used there | `club_players` |
| **session** | play within a Club on a date or at an event; a **day** session is one pool day (5 a.m. to 5 a.m.) | `club_sessions` |
| **game** | one finished game, with its Club, session and players | `games`, `game_players` |
| **the one rating** | each player's rating from every counted game in every Club | `player_ratings` + each game's moves |
| **import** | a local backup staged as a temporary Club only its uploader sees | `imports` |
| **super manager** | manages every Club; names and removes other super managers | `super_managers` (the code's older word: site manager) |

A **counted** game is one not voided, in a Club that isn't deleted: it counts toward ratings, Leaderboards and
histories. (Since 2026-12-09, also not ⏳ **held** for the Club's owner - `games.held`: late, a burst, a backup.)

## Who may do what

✅ allowed · ❌ `403 forbidden` · 🚫 `404 not_found` (not a member, a Club that doesn't exist or is deleted, someone
else's import, a player you can't see). "Owner/Manager/Player" are roles in **that** Club; a super manager who isn't a
member has the rights shown in the last column. Signed out: `401` everywhere; unconfirmed address: `403
email_not_verified` everywhere.

| Action | Owner | Manager | Player | Non-member | Super manager |
|---|---|---|---|---|---|
| Roster: list (`GET /spaces/:id/players`) | ✅ with contact details | ✅ with contact details | ✅ no contact details | 🚫 | ✅ with contact details |
| Candidates for a new player | ✅ | ✅ | ❌ | 🚫 | ✅ (every player) |
| Add a player (new, existing, automatic match) | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Rename in the Club, take off / put back on its roster | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Change a player's contact details | ✅ if they manage **every** Club the player is in - **own** every one once the player has a game or an account (2026-12-09) | ✅ if they manage every Club - never a played or linked player (`403 owner_only`) | ❌ | 🚫 | ✅ |
| Answer a roster request (⏳ a player asked onto another Club's roster) | ✅ for an unlinked player of their Club (not one they asked for) | ❌ | ❌ | 🚫 | ✅ (unlinked players) |
| Confirm / decline an account's link request (🔗) | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Sessions: list, one with its games | ✅ | ✅ | ✅ | 🚫 | ✅ |
| Sessions: create, rename / end | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Games: list, one game | ✅ (voided and held too) | ✅ (voided and held too) | ✅ (not voided, not held) | 🚫 | ✅ |
| Games: record | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Games: take back (void) - 2026-12-09 | ✅ any | ✅ his own of today's pool day; else a request for the owner (`202`) | ❌ | 🚫 | ✅ any |
| Games: put back (restore), ⏳ held games (list, count, take back) | ✅ | ❌ | ❌ | 🚫 | ✅ |
| 🎱 Tables: list (2026-12-09) | ✅ with scorers | ✅ with scorers | ✅ no scorers | 🚫 | ✅ |
| 🎱 Tables: open one, its seats, take over, its 🌙 end on its board; a game's balls left after it (`games/:id/update`, his own) | ✅ | ✅ | ❌ | 🚫 | ✅ |
| 🎱 Tables: close one, free a player | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Take-back requests: list, approve, decline | ✅ all | ✅ the game starters' | ❌ | 🚫 | ✅ all |
| 🗑 Bulk take-back (`void-many`), the Club's backups (`game-imports`) | ✅ | ✅ (his own of the day at once, the rest asked of the owner) | ❌ | 🚫 | ✅ |
| Club Leaderboard | ✅ | ✅ | ✅ | 🚫 | ✅ |
| A player's summary / history / head-to-head | their own Clubs' games ¹ | their own Clubs' games ¹ | their own Clubs' games ¹ | 🚫 ³ | every Club ² |
| Merge two players | ✅ if they own every Club of both (a deleted one waiting for its purge too), neither of them linked ⁴ | ❌ `owner_only` | 🚫 | 🚫 | ✅ |
| ↺ Un-merge (30 days) | ✅ if they own every Club the kept player is on now | ❌ `owner_only` | 🚫 | 🚫 | ✅ |
| Unlink an account from a player | ❌ | ❌ | ❌ | ❌ | ✅ |
| `GET /players/me`, `GET /players/requests`, claim / not-me, "Remove me from this roster" | ✅ | ✅ | ✅ | ✅ | ✅ |
| Imports: create (2026-12-09: owners and managers of any Club) | ✅ | ✅ | ❌ (403) | ❌ (403, unless they own or manage another Club) | ✅ |
| Imports: list mine | ✅ | ✅ | ✅ | ✅ | ✅ |
| One import: see, upload to, merge, discard | only the person who uploaded it (🚫 for everyone else, super managers included) |||||
| Merge an import **into** a Club | ✅ | ✅ | ❌ | 🚫 | ✅ |
| Hand-over: offer / cancel | ✅ | ❌ | ❌ | 🚫 | ✅ |
| Hand-over: accept / decline | only the member it was offered to (🚫 for everyone else) |||||
| `/admin/super-managers`, `/admin/ratings/*`, the guard (`/admin/spaces/:id/ratings`, `…/delete`, `…/flags/:code/review` - [below](#the-guard-made-up-clubs-and-the--flags)) | ❌ | ❌ | ❌ | ❌ | ✅ |

1. Decision 4, **narrowed by the security review of 2026-12-07**: any member - owner, manager or player role - sees
   only the games of the live Clubs they are a member of where the player is or was on the roster (`scope: "clubs"`
   in the answer): never another Club's games, name, serial or naming of the player. (It was "every Club" for the
   managers of any Club where the player was active: anyone who made a free Club and knew a person's email and phone
   could add them by the automatic match and read their whole history everywhere.)
2. The player themselves (the account linked to them) and every super manager see every Club (`scope: "all"`).
3. Someone with no Club in common with the player (and not them, not a super manager): `404`, the same body as an
   unknown player id.

🎱 **A game starter** (role `starter`, 2026-12-08) records games and sees the held ones; since 2026-12-09 (A4) he takes
back **his own game of today's pool day** (or under 12 hours old) at once - anything else he asks to take back waits for
a manager (`202 { requested: true, needs: "manager" }`). The take-back lists, put-backs, held games and bulk take-backs
aren't his (`403`). 🎱 He runs tables too (2026-12-09): opens one, says its seats, takes one over, ends his own with 🌙
End night, sees who scores each, and adds the balls left of his own games after them - closing another's table and
freeing a player are a manager's.
4. 2026-12-09 (the signed-in night test): it was "manages every Club of both". **Linked**: the player is linked to an
   account (`players.user_id`), or their name on one of their Clubs' rosters is a member's scoreboard name there
   (`space_player_links`, any case) - `403 player_linked`; only a super manager merges such a player.

Always: roles, owners, Club ids, player ids of other Clubs never come from a body to grant anything; every write that
depends on a role checks it again in its own SQL statement.

## One player across Clubs: the matching rules (decision 1)

- **Normalised contact details**: an address is trimmed and lower-cased (the accounts' own rule, `readEmail`); a
  phone is `+` (if typed first) then its digits (`readPhone`: `+1 (555) 010-1234` → `+15550101234`; `555-010-1234` →
  `5550101234` - a different number, compared exactly).
- **Automatic - the same player**: adding a player with an email **and** a phone (`POST /spaces/:id/players`), or an
  imported player with both, is the same player as one - **anywhere in the database** - whose known addresses all
  equal the email and whose known phones all equal the phone, with at least one of each ("nothing contradicting").
  Known = what a manager entered for the player, plus the confirmed address and phone of the account linked to them.
  When several players qualify (duplicates nobody merged yet), the oldest. The answer says `matched: "auto"`.
- **Otherwise, the manager decides** from the **candidates** (`POST /spaces/:id/players/candidates`): an email-only
  or phone-only match, a conflict (an email matching one player and the phone another), or a name match (folded as
  the app folds names: NFC, spaces collapsed, any case). **Candidates come only from the players the manager may see**:
  those on the rosters of the live Clubs they own or manage (a super manager: every player). **Changed 2026-12-09
  (A6.3, the owner's choice)**: an email or a phone matching a player the caller can't see answers one entry that says
  only that such a player exists - `{ playerId: null, exists: true, match, automatic, askToAdd: true }` - never who,
  their Clubs, name, rating or contact details; adding with `ask: true` makes their place ⏳ wait for their Accept. A
  name never says anything about players elsewhere.
- **⏳ A player of a Club the caller doesn't manage** (2026-12-09, A6.1): adding them - by id, the automatic match, or
  `ask` - puts them on the roster **waiting** (`pending: true`): not one of their Clubs until accepted (not in `clubs`,
  no contact details or rating shown, nobody sees more of them through it, `managesAllClubsOf` / `ownsAllClubsOf`
  leave it out), and a game recorded with them there **doesn't count** until then. Who answers: the player herself if
  she has an account (her account page), else the owner of a Club she plays in that the asker doesn't manage
  (`/manage`), or a super manager. Accepted: her games there count (recounted). Declined: off that roster for good
  (kept hidden, so the games recorded while it waited never count; asked again, it waits again). A Club still ⏳
  waiting for a super manager's approval may not take a player of another Club at all (`403 club_pending_approval`).
  Not for super managers, nor for a player already on that roster (made active again).
- **Adding a player you can see** by id (`playerId`): a candidate. An id you can't see answers `404` like an unknown one.
- **Contact details** (a player's `contact: { email, phone }` - what managers entered) go only to super managers and
  the managers of the player's Clubs (the roster list, candidates, a player's summary). **Never** to players (not even
  the player themselves), never into an email, a log line or an audit row. A linked account's own phone is used for
  matching and **never shown** from here (the 2026-12-07 rule: no Club answer carries an account's phone).
- **Changing contact details** of a player shared by Clubs: only someone who owns or manages **every** Club the player
  is on the roster of (active or not), or a super manager - otherwise a manager of one Club could point a shared
  player at an address of their own. **Since 2026-12-09 (A5.1)**: once the player has a game (any `game_players` row,
  counted or not) or an account, only the **owner** of every one of those Clubs, or a super manager (`403
  owner_only`; /manage says "Ask the owner"). **A5.2**: a new email waits for the link sent to it
  (`verify-email?for=player&token=…`, 3 days, once; an earlier one still waiting is replaced) and the old address gets a
  notice - neither email carries typed text, only the Club's №; a phone, or an email removed, applies at once.
- **An account and its player** (changed 2026-12-09, A5.3): **never linked because a manager typed its address**.
  `GET /players/me` offers `suggestion` - the oldest unmerged, unlinked player whose manager-entered address is the
  account's **confirmed** address (a phone, if both have one, equal), with their name in one of their Clubs and that
  Club's name and № - and the account asks (`POST /players/:id/claim`, or `/not-me`). A manager (owner or manager) of a
  Club the player is on confirms or declines it on /manage › Players; confirmed, `player_account_linked` goes into
  each of the player's Clubs' Activity. One player per account. A super manager can take a wrong link back
  (`POST /players/:id/unlink`). **The owner's B5** - links that take nothing over: a **new** player made with the
  confirmed address of an account already a **member of this Club** (a phone, if given, not contradicting theirs) is
  linked at once; a member given a roster name that isn't on the roster (`POST /spaces/:id/members/:userId/player`)
  gets a new roster player under it, linked to them if they have no player yet; an account joining a Club (code,
  invitation, request) whose roster has its own player gets its membership linked to that name. An emailed invitation
  with a `playerName` links the scoreboard name only (`space_player_links`), never `players.user_id`.
- **Merging** two players (`POST /players/merge`): a super manager, or the owner of every Club either of them is on
  the roster of (active or not, a deleted Club waiting for its purge included) - since 2026-12-09, no longer a manager
  (`403 owner_only`) - and never a player linked to an account or to a member's scoreboard name short of a super
  manager (`403 player_linked`). Refused (`409 conflict`) when they played in the same game, or are linked to two
  different accounts. History follows (every game, the MVP marks, the roster places - one per Club, the one who stays
  keeps their name where both were, active if either was), the account link and missing contact details move over,
  ratings are worked out again from the first of either's games. The old id keeps pointing at the one who stays
  (`GET /players/:old` answers the merged player); its names on rosters stay as **aliases** (below). Both checks run
  again inside the merge's own transaction.
- **Un-merging** (`POST /players/merge/:mergeId/undo`, 2026-12-09): every merge keeps a journal for 30 days (the moved
  games, MVP marks and staged imports' choices, both players' roster rows, their account links and contact details as
  they were). Within those 30 days a super manager, or the owner of every Club the kept player is on now, puts it back:
  the games the merge moved go back to the old player (games recorded on the kept player since stay theirs); the old
  player's roster rows come back (**inactive** where an active player has their name now); the kept player's rows go
  back to what they were wherever they are still what the merge made them (a row the merge made, never changed since
  and with no game of theirs there now, goes again); the contact details and account link the merge copied go back
  while the kept player still has them - a detail changed since stays with the kept player; ratings are worked out
  again (after a merge and its un-merge they are exactly what they were). Refused: `409 conflict` with `reason:
  "undone"` (already), `"merged_again"` (the kept player was merged into someone else since: un-merge that one first)
  or `"expired"` (more than 30 days). One transaction, guarded against a second un-merge at the same moment.

## Objects

**Roster entry** (`GET /spaces/:id/players`, adding, updating):
```json
{ "playerId": "…uuid…", "name": "Luc", "active": true, "addedAt": 1796558400000,
  "rating": 412, "ratingGames": 7, "provisional": true,
  "member": false,                                   // an account linked to this player is a member of this Club
  "pending": false,                                  // ⏳ waiting for their (or their Club owner's) Accept - 2026-12-09
  "contact": { "email": "luc@example.com", "phone": "+15550101234" },    // owner, managers, super managers only
  "mergedFrom": [ { "mergeId": "…uuid…", "name": "Sam", "by": "Raf", "at": 1796558400000, "canUndo": true } ] }
```
`mergedFrom` (2026-12-09; the roster list only, for the owner, managers and super managers - `[]` when none): the merges
into this player these 30 days, not undone - the old player's name on this roster if they were on it (else their first
name), who merged them (their name, else their email), when, and whether the caller may ↺ un-merge it (a super manager,
or the owner of every Club the kept player is on).

**The roster list's names for scoreboards** (2026-12-09, "one merge must hold everywhere"; every member who reads the
roster): `aliases: [{ name, playerId, intoPlayerId, intoName, at }]` - every name merged away on **this** Club's roster
and not un-merged, **with no time limit** (a board can come back months later): the old player's name here and id, and
who they are now - the end of the `merged_into` chain - with that player's name here (`at`: when merged); an un-merge
takes its alias away. `removed: [{ name, playerId, at }]` - the players taken off this roster (`active: false`; `at`: when).
A board renames an alias to `intoName` in its own data and never re-creates either kind of name.

Since 2026-12-09 (a player's identity): a **⏳ waiting** entry (`pending: true`) - and one the player took herself off
(`left: true`) - has `rating`, `ratingGames`, `provisional` **null** and no `contact` (a super manager excepted). For
the owner, managers and super managers: `memberRole` / `memberUserId` (the linked account's role here, when it's a
member - /manage's one Players list), `emailPending: { to: "r***@example.test", expiresAt }` (a new email waiting for
its link) and `linkRequests: [{ userId, name, email, requestedAt }]` (🔗 accounts asking to be linked to this player).
Declined entries aren't listed.

**Player summary** (`GET /players/me` - its `clubs[]` also have `member`: am I in that Club, and `left`: I left it (my
own `member_left`) and am not back - , `/players/:id`, inside a history; `member` / `left` whenever it's the caller's own
player - 2026-12-09, the player page's "(left)" / "(not on the roster)" from `active`):
`{ playerId, name, rating, ratingGames, provisional, clubs: [{ id, name, serial, playerName, active }], me, contact? }` -
`clubs` are the live Clubs whose roster the player is on (only the caller's own Clubs when their scope is `clubs`);
`name`: with scope `all` the name they were first added under, with scope `clubs` **their name in the caller's own
Club** (the first; `null` if none - changed 2026-12-07); `me`: this is the caller's own player; `contact` only for
super managers and managers of the player's Clubs.

**Game record** - what a manager's device sends (`POST /spaces/:id/games`), shaped on the app's `state.gameHistory`
entries (js/app.js `gameHistory.unshift`):

| Field | Type | Notes |
|---|---|---|
| `clientId` | string, 1-64 of `A-Z a-z 0-9 . _ : -` | the device's own id for this game (e.g. `<device id>:<ts>`). The same `clientId` again in this Club answers the stored game - **send it, and retry freely** |
| `ts` | ISO 8601 UTC (`toISOString()`) | when the game ended; after 2000, **at most 10 minutes ahead** of the server's clock (it was a day - 2026-12-09), **at most 30 days old** (older games come with an import), **not before the Club existed** (`400` for everyone - 2026-12-09). Sent more than 12 hours after it: ⏳ held for the owner (`held: "late"`) unless the owner or a super manager sends it |
| `gameType` | code, ≤ 40 | the app's id (`8ball`, `9ball38`, `straight`, ...); custom types are fine |
| `gameLabel` | text, ≤ 80 | optional |
| `unit` | `rack` \| `points` \| `balls` | optional (the type's usual unit is used for the weight when absent) |
| `target` | int, **at most 50 racks or 500 points / balls** (by `unit`, else the type's usual one - 2026-12-09, A14.2) | optional |
| `winners`, `losers` | arrays of 1-16 **player ids on this Club's roster** (active or not) | the winning side, and everyone it beat (a free-for-all: several losers). A player once |
| `isTeam`, `rotatingTeams` | booleans | rotating only with isTeam |
| `raceId` (code ≤ 64), `raceTarget` (int), `wonRace` (bool), `raceCount` (int) | | as the app has them |
| `mvpId` | player id in the game | |
| `durationMs` (0-7 days), `ballsLeftOnTable` (0 to the rack: 9-ball 9, 10-ball 10, the rest 15 - A14.2), `pointsGapAtWin` (number), `skunk` (bool) | | |
| `league` | `{ format: "apa9ball" \| "apa8ball" \| "races" \| "other", scoreA, scoreB }` | a league match (one on one): rated by its racks (`leagueMatchWeight`); `scoreA + scoreB` ≤ 200 (A14.2) |
| `timeZone` | IANA name, optional (2026-12-09) | the device's time zone: its pool day, for a take-back on the same day. One this server doesn't know is left out; a value that isn't a zone's shape is `400` |
| `tableId` | a table id **of this Club**, optional (🎱 2026-12-09) | the virtual table it was played at (ended since is fine: a game sent late). Given, none of its players may have been Playing at **another** table of the Club when it was played (`409 player_at_other_table`); without it the game isn't checked (an older app, a device offline when its table would have opened). Another Club's or no such table: `400`, `field: "tableId"` |
| `rackNo` | int 1-10000, optional (🎱 2026-12-09) | its rack number in its race (1, 2, 3... as the board counts them): the same `raceId` and `rackNo` with the same players, from another device, is the same rack (`409 duplicate`) |
| `sessionId` | a session id **of this Club** | optional; else the game goes into its `day` session |
| `day` | `YYYY-MM-DD` | the pool day as the device sees it (`localDateStrFromTs`); default: the session's day, else the UTC date of `ts` - 5 h. **Send it** |
| `details` | object, ≤ 4 KB | only: `scores` and `raceTally` (player id → number, players of this game), `turns` `{ innings, best, safeties, fouls }`, `tags` (≤ 10 × ≤ 40 chars), `teamCredit` (text ≤ 80), `timedSession`, `fixedAfter`, `raceInterrupted` (booleans), `timedMinutes` (1-1440), `breakerId` (a player of the game), `tournamentId` (code ≤ 64). Kept and given back as they are; the server never reads them. **`scores`: from 0 to the target** (a rack's balls at least when the target is racks - a one-rack game's score is its balls -, a rack's balls more in points or balls: the last shot can pass it; 1000 with no target - A14.2; the app sends a fouled-below-0 score as 0) |

Names are **not** sent: each player's name in the game is their name on this Club's roster when it is recorded. The
**weight** is worked out by the server (`gameWeight(gameType, target, unit, typeUnit)` / `leagueMatchWeight`), never
taken from the device.

**Game** (answers):
```json
{ "id": "…", "clientId": "dev1:2026-11-20T20:00:00.000Z", "spaceId": "…", "sessionId": "…",
  "ts": "2026-11-20T20:00:00.000Z", "playedAt": 1795204800000,
  "gameType": "9ball", "gameLabel": "9-Ball", "unit": "rack", "target": 3, "isTeam": false, "rotatingTeams": false,
  "raceId": null, "raceTarget": 5, "wonRace": false, "raceCount": null, "mvpId": null, "durationMs": 1200000,
  "ballsLeftOnTable": 4, "pointsGapAtWin": null, "skunk": false, "league": null, "weight": 1.7320508075688772,
  "source": "live", "counted": true, "voided": false, "recordedAt": 1795204801000,
  "recordedBy": { "userId": "…", "name": "Raf" }, "held": null, "importId": null,
  "voidedAt": null, "voidedBy": null, "voidReason": null, "voidRole": null,
  "details": { "scores": { "…": 3, "…": 1 } },
  "winners": [ { "playerId": "…", "name": "Luc", "score": 3, "ratingBefore": 400, "ratingAfter": 421, "delta": 21 } ],
  "losers":  [ { "playerId": "…", "name": "Bob", "score": 1, "ratingBefore": 400, "ratingAfter": 379, "delta": -21 } ] }
```
Since 2026-12-09 (🎱) a game also answers **`tableId`** (its virtual table, or `null` - older games, imports) and
**`rackNo`** (its rack number in its race, or `null`).
`ratingBefore/After/delta` are `null` while not counted (voided, held, its Club deleted) or not worked out yet
(`ratingsPending` - see Ratings). Since 2026-12-09: **`recordedBy`** `{ userId, name }` - who sent it (their account's
name, else their address before the @) - to the Club's owner, managers and super managers, and to that person; `null`
to anyone else. **`recordedAt`**: when it reached the server. **`held`**: `"late"` \| `"burst"` \| `"import"` while it
waits for the owner, else `null`. **`importId`**: the backup it came with. A taken-back game: **`voidedAt`**,
**`voidedBy`** (as `recordedBy`), **`voidReason`** (1-200 characters typed, or one of the scoreboard's codes -
`board:undo`, `board:fix`, `board:winner`, `board:reset` - or the owner's `held:late` / `held:burst` / `held:import`),
**`voidRole`** (`owner` \| `manager` \| `starter` \| `super`).

**Session**: `{ id, kind: "day" | "race" | "tournament" | "league" | "practice" | "import", label, day, startedAt,
endedAt, fromImport, gameCount }` (`label`: text a manager typed, or null).

**History game** (`/players/:id/history`, head-to-head): `{ gameId, ts, playedAt, club: { id, name, serial },
session: { id, kind, label, day } | null, gameType, gameLabel, unit, target, isTeam, rotatingTeams, result: "won" |
"lost", teammates: [{ playerId, name }], opponents: [{ playerId, name }], rating: { before, after, delta } | null,
wonRace, raceId, raceTarget, skunk, ballsLeftOnTable, durationMs }` - opponents the app's way: a winner's are everyone
they beat; a loser's, the winning side.

**Leaderboard player**: `{ playerId, name, active, games, wins, losses, winRate, rating, ratingGames, provisional,
onboarded, club, racesWon, skunkWins, avgDominanceRatio, lastPlayedAt, methodGames? }` - `games`... are **this Club's**
counted games in the period; `rating` / `ratingGames` the one rating (every Club); `onboarded`: `ratingGames ≥ 20`
(js/app.js `leaderboardOnboarded`); **`club`: `{ rating, ratingGames, provisional, onboarded }` - the Club's own rating**
(added 2026-12-07, the owner: "the leaderboard by Club ... should use the score, events and performances of the players
when they were performing in the Club"): the same rules replayed over this Club's counted games alone, all of them before
`to`, everyone starting at 400 - nothing from other Clubs; worked out when asked, nothing stored
(src/club-ratings.ts `clubOnlyRatings`). The list is ordered by it. `avgDominanceRatio`: the average balls left ÷ the
game type's rack over wins that recorded it (js/app.js `averageDominanceRatio`); `methodGames` (with `games=1`): the
player's games as js/lib/leaderboard-methods.js reads them, oldest first: `{ ts, won, opp: the opponents' average Club
rating now, names }`.
The MVP score's own terms (win rate with the period's bar, tournament wins = `racesWon`, rating, dominance, skunks,
activity) are computed by the app from these, as today.

**Import**: `{ id, label, timeZone, status: "uploading" | "merged" | "discarded", batches, stagedBytes, skipped,
createdAt, expiresAt, mergedAt, spaceId (merged), result (merged: { spaceId, gamesAdded, duplicatesSkipped,
gamesSkipped, playersNew, playersMatched, newClub }), players?, games?, firstGameAt?, lastGameAt? }`.

**Import player** (suggestions): `{ key, name, games, contact: { email, phone }, mappedPlayerId, automatic: {
playerId, visible, askToAdd } | null, candidates: [ { playerId, name, match: ["email" | "phone" | "name"], clubs: [{ id, name,
serial, playerName, active }] } ] }` - `askToAdd` (2026-12-09): the match plays in a Club the uploader doesn't manage
("a player with this email exists - ask to add them?"): merged, their place ⏳ waits for their Accept (a ⏳ target Club:
`403 club_pending_approval` - map them as new); - `key` is the backup's name folded (the mapping uses it); the contact details are
the uploader's own backup's. A candidate's `name` and `clubs` come from the uploader's own Clubs (owner or manager)
only, and a `"name"` match compares the backup's name with names on those rosters - never with a name another Club
gave the player (changed 2026-12-07).

## Endpoints

All under `/api/account`. Body limit 16 KB unless said. `400 invalid_input` (with `field`), `401`, `403
email_not_verified`, `403 origin_not_allowed`, `413`, `415`, `429` and `500` can come from any of them.

### A Club's roster

| Method and path | Who | Body | Answers |
|---|---|---|---|
| `GET /spaces/:id/players?inactive=1` | members | | **`200 { players: [roster entry], aliases, removed }`** - active ones, by name (`inactive=1`: those taken off too); `aliases` and `removed`: see above (2026-12-09) |
| `POST /spaces/:id/players/candidates` | owner, managers | `{ name?, email?, phone? }` (one at least) | **`200 { candidates: [ { playerId, name, match, automatic, onThisRoster, clubs (the caller's Clubs only), contact, rating, ratingGames, provisional } ] }`** - at most 20, only players the caller may see. `name`: their name in one of the caller's own Clubs (super managers: their first name - changed 2026-12-07). `automatic`: email and phone both match (adding with them would be this player). **2026-12-09**: plus, when the email or phone matches a player the caller can't see, `{ playerId: null, exists: true, match, automatic, askToAdd: true }` (nothing else). **🔤 2026-12-09**: plus the players **near** the name on the rosters of the caller's own Clubs and this one (places they hold) - `match: ["name"]`, **`near: true`**, `name`: the roster name they were found under (at most 10). `400 invalid_input` `reason: "mixed_scripts"` (a word of the name mixes alphabets - recorded), **`409 name_lookalike`** (one that also looks like a roster name) |
| `POST /spaces/:id/players` | owner, managers | `{ name, email?, phone? }`, `{ name, playerId }` or `{ name, email?, phone?, ask: true }` | **`201 { player, matched: "new" }`** · **`200 { player, matched: "auto" }`** (the same email and phone as a player anywhere) · **`200 { player, matched: "existing" }`** (by id - one the caller may see; one already here keeps their name here) · **`200 { player, matched: "asked" }`** (`ask: true`: the player "a player with this email exists" meant - 2026-12-09). Any of the last three gets **`pending: true`** (and `player.pending`) when the player plays in a Club the caller doesn't manage: the place waits for an Accept. A new player made with the confirmed address of an account already a member here is linked to it (B5.1). `404` (a `playerId` the caller can't see; `ask` with nobody to ask for), `403 club_pending_approval` (a ⏳ Club adding a player of another Club), `409 conflict` (`field: "name"`: another active player here has the name), **`409 merged_name`** (`field: "name"`, `player: { playerId, name }` - a name merged away here, without a `playerId`: the player it is now, with their name here - 2026-12-09), `409 limit_reached` (2,000 on a roster), **`409 name_lookalike`** (`field: "name"`, `like`: the active roster player's name it looks like - "Zое looks like Zoe", 2026-12-09), **`400 invalid_input` `reason: "mixed_scripts"`** (a word mixing Latin with Cyrillic or Greek letters). Both refusals recorded (`name_lookalike_refused`) |
| `POST /spaces/:id/players/:playerId/update` | owner, managers | `{ name?, active?, email?, phone?, reportEmail? }` (`null` clears a contact) | **`200 { player, emailPending? }`** - `reportEmail` (2026-12-09): 🔔 the Club's night results by email for a player linked to an account (`409 not_linked` otherwise; `409 player_choice` turning on what the player turned off herself); the roster entry has `reportEmail` (`true` \| `false` \| `null` - no account) and `reportEmailBy` (`"player"` \| `"manager"` \| `null`) for the owner, managers and super managers. A rename, taking off and putting back are lines of the player's "Changes to my record". `emailPending: { to: "r***@example.test", expiresAt }`: a new email waits for its link (2026-12-09). `404` (not on this Club's roster), `403 forbidden` (contact details of a player in a Club the caller doesn't manage), `403 owner_only` (their email or phone, for a player with games or an account: the owner of every Club they play in only; a rename of a player with games here: the Club's owner only), `409 name_reserved` (a name kept from reuse), `409 conflict` (name taken), **`409 name_lookalike`** (renamed onto - or put back on the roster under - a name that looks like another active player's; `like`), **`400 invalid_input` `reason: "mixed_scripts"`** (2026-12-09). Putting back a player who took herself off the roster: she's asked again (`pending`) |

### Players across Clubs

| Method and path | Who | Answers |
|---|---|---|
| `GET /players/me` | anyone signed in | **`200 { player: summary \| null, suggestion }`** - my player (its `clubs[].member`: am I in that Club). No player: `suggestion: { playerId, name, club: { id, name, serial }, requested } \| null` - 🔗 "Is this you?" (2026-12-09: nothing links by itself) |
| `GET /players/me/changes` | anyone signed in | **`200 { player: { playerId } \| null, changes: [ { id, kind, at, club: { id, name, serial }, actor: { userId, name } \| null, role, reason, game: { id, ts, playedAt, winners: [{ playerId, name }], losers: [...] } \| null, new, disputed, detail } ], unseen, seenAt }`** - **"Changes to my record"**: my linked player's lines (and those of players merged into them) of the last 60 days, newest first (≤ 200), in live Clubs. `kind` (2026-12-09, the end of the evening): `voided`, `restored`, `edited` (`detail.corrected: { id, winners, losers, playedAt }` - the copy that replaced it), `backdated` (`detail.games`, 1 - or a backup's count with `detail.importId` and no `game`), `rating_jump` (`detail.delta`; `actor` null), `roster_added`, `roster_removed`, `merged` / `unmerged` (`detail: { fromName, intoName }` while the merge's journal lasts), `renamed` (`detail: { oldName, newName }`). `new`: after `seenAt` and not my own change; `unseen`: how many are; `disputed`: I said 🚩 This is wrong. `{ player: null, changes: [], unseen: 0, seenAt: null }` with no linked player. A game the owner's ⏳ Take them back voided never counted: no take-back line |
| `POST /players/me/changes/seen` `{}` | anyone signed in | **`200 { ok: true, seenAt }`** - looked at: nothing is `new` (the 👤 menu's dot) until a newer change |
| `POST /players/me/changes/:changeId/dispute` `{}` | anyone signed in | **`200 { ok: true, disputed: true }`** - 🚩 This is wrong, once per line (again: the same answer): the `player_disputes` flag on the line's Club for super managers (who said it), `record_disputed` (`detail: "change:<id>"`) in its Activity. `404`: not a line of my player's |
| `GET /players/me/nights?limit=` | anyone signed in | **`200 { player: { playerId } \| null, nights: [ { sessionId, club: { id, name, serial }, day, startedAt, endedAt, games, wins, losses, racesWon, ratingBefore, ratingAfter, bestStreak, list: [ { gameId, playedAt, gameLabel, gameType, won, teammates: [name], opponents: [name], delta } ] } ] }`** - 🌙 "Your last night" (2026-12-09): my latest nights (day sessions with a game of mine the Club shows - not taken back, not ⏳ held), newest first, `limit` 1-10 (1); names on that Club's roster now; the rating before my first counted game of the night → after my last (`null` while nothing counted) |
| `GET /players/me/notices` | anyone signed in | **`200 { unseenChanges, lastNight: night (no list) \| null }`** - the board's 👤 menu: its dot, its "Your last night" line |
| `GET /players/me/emails` · `POST /players/me/emails` `{ nightEmail?, changesEmail? }` | anyone signed in | **`200 { nightEmail, changesEmail }`** - my own emails: "Your night at …" after each night, the daily digest of changes to my record - both on until turned off |
| `POST /players/me/clubs/:spaceId/report` `{ on }` | a linked player, for a Club she holds a place in | **`200 { reportEmail }`** - 🔔 the Club's night results by email for me ("Send me the day's report"); a manager can't turn back on what I turned off. `404` |
| `GET /players/:playerId` | see the matrix | **`200 { player: summary, scope: "all" \| "clubs" }`**. `404` |
| `GET /players/:playerId/history?cursor=&limit=` | see the matrix | **`200 { player, scope, games: [history game], cursor }`** - newest first, `limit` 1-100 (50); pass `cursor` back (null at the end). `404` |
| `GET /players/:playerId/head-to-head/:otherId?cursor=&limit=` | see the matrix (on the first player) | **`200 { player: { playerId, name }, other: { playerId, name }, totals: { games, wins, losses, together, togetherWins }, games, cursor }`** - `games/wins/losses`: against each other (from the first player's side); `together`: on one side. Only within the caller's scope of the first player's history - for anyone but the player and super managers, the caller's own Clubs (2026-12-07); `player.name` as in the summary |
| `POST /players/merge` `{ fromPlayerId, intoPlayerId }` | the owner of every Club of both, super managers | **`200 { player: summary of into (as the caller may see them: their own Clubs unless the player or a super manager), mergeId, ratingsPending }`**. `404` (a player the caller can't see), `403 owner_only` (not the owner of every Club either is on - a manager: "Ask the owner"), `403 player_linked` (one of them linked to an account or a member's scoreboard name; a super manager may), `409 conflict` (played together; two accounts; changed meanwhile) |
| `POST /players/merge/:mergeId/undo` `{}` | the owner of every Club the kept player is on, super managers - 30 days | **`200 { from: summary of the old player, into: summary of the kept one (each as the caller may see them), ratingsPending }`**. `404` (no such merge, its journal gone after 30 days, or a kept player the caller can't see), `403 owner_only`, `409 conflict` with `reason`: `"undone"`, `"merged_again"` (un-merge the later merge first), `"expired"`; without one: changed meanwhile, try again |
| `POST /players/:playerId/unlink` `{}` | super managers | **`200 { ok: true }`**. `404` (not linked) |

### A player's identity (2026-12-09)

The signed-in night test's A5, A6 and B5 (code: `accounts/src/player-identity.ts`, `identity-routes.ts`; migration
`0012_player_identity.sql`). Every body is `{}` unless said; nothing about who may comes from it.

| Method and path | Who | Answers |
|---|---|---|
| `POST /players/email/confirm` `{ token }` | anyone (no session: the link proves the mailbox) | **`200 { ok: true }`** - the new email is the player's. `400 invalid_token` (used, replaced by a newer change, or past its 3 days). The link: `${APP_ORIGIN}/verify-email?for=player&token=…`, opened, then its button pressed |
| `POST /players/:playerId/claim` | the account this player is offered to (`GET /players/me` `suggestion`) | **`202 { linkRequest: { playerId, requestedAt } }`** - "Yes, that's me"; `player_link_requested` in each of the player's Clubs. `404`: not offered to you |
| `POST /players/:playerId/not-me` | the same | **`200 { ok: true }`** - never offered again |
| `POST /spaces/:id/players/:playerId/link-requests/:userId/confirm` \| `decline` | owner, managers (of a Club the player is on), super managers - never for their own request | **`200 { ok: true }`** - confirmed: the account is linked, `player_account_linked` in each of the player's Clubs; declined: `player_link_declined` here. `404` (no such request waiting), `403` (a player of the Club; `cannot_decide_own_request`) |
| `GET /players/requests` | anyone signed in | **`200 { rosterRequests: [ { spaceId, clubName, serial, playerId, playerName, requestedBy: { name }, requestedAt, as: "player" \| "owner" } ] }`** - ⏳ the roster requests waiting for my answer: as the player herself (`playerName` null), or as the owner of a Club where an unlinked player plays (her name there). `spaceId` / `clubName`: the Club asking |
| `POST /players/:playerId/roster-requests/:spaceId/accept` \| `decline` | the player (if linked), else the owner of a Club she plays in that the asker doesn't manage, or a super manager | **`200 { ok: true, ratingsPending }`** - accepted: on that roster, her games there counted; declined: off it for good. Both Clubs' Activity. `404`: nothing of yours to answer |
| `POST /players/me/clubs/:spaceId/leave` | a linked player, for a Club whose member she isn't | **`200 { ok: true }`** - "Remove me from this roster": off it (active false, games kept); put back on, she's asked again; `club_player_left` there. `404` (no place of hers there, or she's a member: leave the Club itself) |

Also: `POST /imports` answers **`403 forbidden`** unless the caller owns or manages a live Club (or is a super
manager); `POST /spaces/:id/members/:userId/player` puts a name that isn't on the roster on it as a new player, linked
to the member if they have no player yet (B5.2); joining a Club links the membership to the account's own player's
name there (B5.4: `player_linked`, detail `own`).

### Sessions

| Method and path | Who | Body | Answers |
|---|---|---|---|
| `GET /spaces/:id/sessions?cursor=&limit=` | members | | **`200 { sessions: [session], cursor }`** - newest first |
| `POST /spaces/:id/sessions` | owner, managers | `{ kind: "day" \| "race" \| "tournament" \| "league" \| "practice", label?, day?, startedAt? }` (`day` required for a day session; `import` is the server's) | **`201 { session }`** - a day session is that day's, found or made (one per Club and day) |
| `GET /spaces/:id/sessions/:sessionId?cursor=&limit=` | members | | **`200 { session, games: [game], cursor }`** (counted games, newest first, `limit` ≤ 200). `404` (another Club's session too) |
| `POST /spaces/:id/sessions/:sessionId/update` | owner, managers (a day's, a race's, practice: game starters too) | `{ label?: text \| null, endedAt?: ms \| null, reason? }` | **`200 { session }`**. 🌙 2026-12-09: `endedAt` on an open session closes the night - a day session's linked players get "Your night at Club № …" once (sent after the answer), `session_closed`; `endedAt: null` on a closed one reopens it - `reason` (1-200 characters) needed (`400`, `field: "reason"`), kept with the night's later changes, `session_reopened` |
| `GET /spaces/:id/sessions/:sessionId/night` | members | | **`200 { session, games, players: [ { playerId, name, games, wins, losses, racesWon, ratingBefore, ratingAfter, bestStreak } ], changes: [ { kind: "reopened" \| "added" \| "voided" \| "restored" \| "edited", at, by: { userId, name } \| null, reason, gameId } ], emailed: { count, lastAt } \| null, recipients }`** - 🌙 the night as the server counted it (2026-12-09): the games the Club shows (not taken back, not ⏳ held), each player by wins then fewest losses, names on the roster now; `changes`: what changed after it was closed, newest first (`by` for the owner, managers and super managers only); `recipients`: how many would get the results email now (`null` for players) |
| `POST /spaces/:id/sessions/:sessionId/email` | owner, managers, game starters | `{ copyToMe? }` | **`200 { sent, copy }`** - 📧 the night's results emailed by this server (2026-12-09, D1.2) to the accounts linked to the Club's players - active, held places - with 🔔 report on (`true` by hand: every night; left as it is: the nights they played); kind `night-results`: the night's counts, theirs if they played, the Club's № and a link (a member: `/manage?club=<id>&show=tonight&session=<sid>`, else `/account#last-night`) - never a name. `copyToMe`: to my own address too. `429 rate_limited` (`retryAfter`) within 10 minutes of the last one, `409 conflict` with no game; `night_emailed` |

### Games

| Method and path | Who | Body | Answers |
|---|---|---|---|
| `POST /spaces/:id/games/:gameId/update` | the account that recorded it (owner, managers, game starters), or the owner, a manager or a super manager | `{ ballsLeftOnTable?, skunk? }` (one at least; `null` clears the balls left; balls left 0 to the rack) | **`200 { game }`** - 🎱 C4 (2026-12-09): what's typed in after a game went - only those two fields, on its own pool day (as a take-back's: under 12 hours old, or the pool day of now in the zone it was sent with). The ratings don't move: a game's weight comes from its type, target and unit alone. `400`, `403` (a player; someone else's game; another day), `404`, `409 conflict` (taken back) |
| `POST /spaces/:id/games` | owner, managers, game starters | a game record | **`201 { game, ratingsPending }`** · **`409 duplicate` `{ gameId }`** (🎱 2026-12-09, C1.2: the same rack already scored on another device - the same players (whoever won) and either the same `raceId` and `rackNo` or the same session within 5 seconds, not taken back, from a device whose `clientId` differs before its first `:` (a game sent without a `clientId` isn't checked) - the stored game's id; the losing device takes its own rack back) · **`409 player_at_other_table` `{ players: [{ playerId, name, table: { id, number, scorer: { name } \| null, device } }] }`** (a game with `tableId`: a player Playing at another table when it was played) (`game.held`: ⏳ `"late"` - sent more than 12 hours after it was played, the owner's and super managers' aside - or `"burst"` - the sender's 61st in an hour in this Club, by `recordedAt`, super managers aside - in a Club whose games count for ratings: counted for nothing until the owner counts it - 2026-12-09) · **`200 { game, duplicate: true }`** (the same `clientId` in this Club, or the same game - time and players - already here) · **`200 { game: null, duplicate: true }`** (the same game is stored in another Club: never twice, and never which). `400` (`field`: a player not on the roster, a bad time - `ts` before the Club existed, more than 10 minutes ahead -, a value past what a real game holds, ...), `409 limit_reached` (100,000 games in the Club), `413 quota_exceeded` (the Club's games are as big as they may be: `{ quotaBytes, gamesBytes, adding }` - 2026-12-07), `507 storage_full`. Each game recorded leaves a `game_recorded` in the Club's Activity |
| `GET /spaces/:id/games?sessionId=&from=&to=&clientId=&voided=1&cursor=&limit=` | members | | **`200 { games, cursor }`** - newest first, `limit` ≤ 200; `from`/`to` Unix ms (`to` exclusive); `clientId`: that one game (or none); `voided=1`: voided ones too (owner, managers, super managers); ⏳ held ones for those who record games (owner, managers, game starters, super managers) - never for players |
| `GET /spaces/:id/games/:gameId` | members | | **`200 { game }`**. `404` (another Club's; a voided or held one for a player) |
| `POST /spaces/:id/games/:gameId/void` | owner, managers, game starters | `{ reason }` (1-200 characters of plain text - the app sends `board:undo`, `board:fix`, `board:winner` or `board:reset`) | **`200 { game, ratingsPending }`** - it stops counting at once (the app's "take back a win"); kept, marked `voided`, with `voidReason`, `voidRole`, `voidedBy`; each player gets a "Changes to my record" line. At once for the owner and super managers (any game), and for a manager or a game starter taking back **a game he recorded himself on today's pool day** - the pool day of now in the time zone the game was sent with, against its session's day - **or under 12 hours old**. Anything else: **`202 { requested: true, needs: "owner" \| "manager" }`** - a request (a manager's waits for the owner or a super manager, a game starter's for any manager); asking again answers the request already waiting. `400 invalid_input` (`field: "reason"`), `403` (a player), `409 conflict` (already taken back) |
| `POST /spaces/:id/games/:gameId/change-winner` | owner, managers, game starters | `{ reason, winners, losers }` (every player of the game once, both sides non-empty, not the result it has) | **`200 { game, replaced, ratingsPending }`** - ✏️ Change winner… (2026-12-09, D1.4): `game` is the **corrected copy** (`correctedFrom`: the game it replaced; the same session and time - a millisecond or three later when that result at that time is stored already -, details as they were, `recordedBy` the original's, held as it was); the game is taken back with the reason; each of its players gets an `edited` line in "Changes to my record"; `game_winner_changed` (`detail: "game:<copy id>"`). The take-back's rights: what one may not do alone is **`202 { requested: true, needs }`** - the approval makes the change (and answers `{ game: copy, replaced, ratingsPending }`). `400` (`field`: `reason`, `winners`, `losers`), `409 conflict` (taken back already) |
| `POST /spaces/:id/games/:gameId/restore` | owner, super managers | `{ reason? }` (needed - `400` - when the game's night is closed, 2026-12-09) | **`200 { game, ratingsPending }`** - ↺ put back: not voided any more (its reason and role cleared), counted again as the rules say (a ⏳ Club's, or a held game, still doesn't count), ratings worked out again - exactly as before it was taken back; each player gets a "Changes to my record" line; `game_restored`. `403` (a manager, a game starter, a player), `409 conflict` (not taken back) |
| `POST /spaces/:id/games/void-many` | owner, managers, super managers | `{ reason, dryRun?, gameIds?, sessionId?, recordedBy?, importId?, beforeClubExisted?, sentAfter?, sentBefore? }` - at least one criterion; every one given must match | **`200 { voided, requested, skipped, ratingsPending }`** · with `dryRun: true` (no `reason` needed): **`200 { dryRun: true, games, voided, requested, skipped }`** - 🗑 a bulk take-back (A12.3): the Club's games not taken back that match (`gameIds` ≤ 5,000; `recordedBy` an account id; `importId` a backup's; `beforeClubExisted`: played before the Club's creation; `sentAfter` / `sentBefore`: `recordedAt` in `[sentAfter, sentBefore)`), at most 5,000 (`400`, `field: "gameIds"`, past that). The owner and super managers take them all back; a manager those he could take back alone, the others become requests for the owner. One transaction, one ratings recompute, one `game_voided` (or `game_void_requested`) per game. `403` (game starters, players) |
| `GET /spaces/:id/game-imports` | owner, managers, super managers | | **`200 { imports: [ { importId, uploadedBy: { userId, name } \| null, games, held, firstPlayedAt, lastPlayedAt, sentAt } ] }`** - the backups merged into the Club (their games not taken back; 🧹 Clean up's "from a backup") |

**Take-backs waiting for an answer** (2026-12-09, A3/A4):

| Method and path | Who | Answers |
|---|---|---|
| `GET /spaces/:id/void-requests` | owner, managers, super managers | **`200 { requests: [ { id, gameId, needs, reason, requesterRole: "manager" \| "starter", requestedBy: { userId, name } \| null, requestedAt, game, correction } ] }`** - `correction` (2026-12-09): `{ winners: [{ playerId, name }], losers }` for a ✏️ change of winner asked for, else `null` - oldest first: the owner and super managers see every one, a manager the game starters'. `403` (game starters, players) |
| `POST /spaces/:id/void-requests/:requestId/approve` `{}` | whoever may decide it | **`200 { game, ratingsPending }`** - "Take back": the game is taken back with the requester's reason (`voidedBy` and `voidRole` the decider's); `game_void_approved`. `403` (a manager deciding a manager's), `404` (answered already, or the game was taken back meanwhile) |
| `POST /spaces/:id/void-requests/:requestId/decline` `{}` | whoever may decide it | **`200 { ok: true }`** - "Keep it"; `game_void_declined`. `403`, `404` |

**⏳ Games held for the owner** (2026-12-09, A2, A10 part 4) - the owner and super managers (`403` for anyone else):

| Method and path | Body | Answers |
|---|---|---|
| `GET /spaces/:id/held-games` | | **`200 { late: [game], imports: [ { importId, uploadedBy, games, held, firstPlayedAt, lastPlayedAt, sentAt } ] }`** - the late and burst games (oldest sent first, ≤ 200), and the backups waiting, one per import |
| `POST /spaces/:id/held-games/count` | `{ gameIds }` (the late ones listed, ≤ 200) \| `{ importId }` | **`200 { counted, ratingsPending }`** - "Count them": they count from now on as the rules say; ratings worked out again; `held_games_counted` (`detail: "games:<n>"` or `"import:<id>"`) |
| `POST /spaces/:id/held-games/take-back` | the same | **`200 { takenBack, ratingsPending }`** - "Take them back": voided with the reason `held:late` / `held:burst` / `held:import` (no "Changes to my record" lines - they never counted); `held_games_taken_back` |

### Tables (2026-12-09)

🎱 Virtual tables (code: `accounts/src/club-tables.ts`; schema `0017_club_tables.sql`; tests `test/tables.test.ts`, the
tables step of `test/workers-smoke.ts`; the app: js/app.js `clubTable*`, js/cloud-sync.js `board`; probe
`tests/probe_tables.js`). Each board (device) playing for a Club gets a table when it starts its first game of the night -
the **lowest number free** among the Club's live tables (Table 2 ended, the next board is Table 2 again). A table holds:
its Club, number, pool day (5 a.m. to 5 a.m. in the time zone its device sent - worked out by the server), the device
scoring it (`device`: the app's own random id for that device, 8-24 letters and digits - a board, not a secret), the
account scoring it and since when, its kind of device (`phone` / `tablet` / `computer` - "Kim's tablet"), when it was
started, last heard from, ended and why (`night` - 🌙 End night on its board, `closed` - a manager, `day` - its pool day
over, `moved` - its device went to score another table).

**Who is Playing at a table** is its board's to say (`seats`): a player Playing at one live table can't be seated at
another; Standby players are free. A seat holds its player until they're benched or taken off there, the table ends, a
manager frees them, or **30 minutes pass with no rack at that table** (worked out when asked - its next rack holds them
again, unless another table seated them meanwhile). A game is checked against who was where **when it was played**: one
sent late from a device's outbox isn't refused because a player has moved tables since.

**A table** (answers):
```json
{ "id": "…", "number": 1, "day": "2026-12-09", "startedAt": 1796858400000, "lastSeenAt": 1796862000000,
  "lastRackAt": 1796861800000, "endedAt": null, "endReason": null,
  "scorer": { "userId": "…", "name": "Gus" }, "scorerSince": 1796858400000, "device": "tablet", "mine": false,
  "players": [ { "playerId": "…", "name": "Ann", "seatedAt": 1796858460000 } ] }
```
`scorer`: for those who run tables (owner, managers, game starters, super managers) - `null` for players (an account's
name isn't theirs to read); its `name` is the member's scoreboard name in this Club, else their account's name when they
set one, else `null` ("another device"). `mine`: the table the `device` of the request scores. `players`: those it holds
now (live tables only), by their name in this Club.

| Method and path | Who | Body | Answers |
|---|---|---|---|
| `GET /spaces/:id/tables?device=` | members | | **`200 { tables: [table], idleMs }`** - the live tables, Table 1 first (tables whose pool day is over end first: `day`). `idleMs`: the 30 minutes |
| `POST /spaces/:id/tables` | owner, managers, game starters | `{ device, timeZone?, kind? }` | **`200 { table, created: false }`** - the live table this device scores (the account signed in on it scores it now) · **`201 { table, created: true }`** - a new one, the lowest number free. `409 limit_reached` (50 live tables) |
| `POST /spaces/:id/tables/:tableId/seats` | its scorer's device (owner, managers, game starters) | `{ device, playerIds }` (≤ 32 player ids of this Club's roster - those Playing now) | **`200 { table }`** - those no longer listed freed, the new ones seated; also the board's heartbeat. **`409 player_at_other_table` `{ players: [{ playerId, name, table: { id, number, scorer, device } }] }`** - nothing changed (the board puts them back on Standby: "Ann is playing at Table 1 (Kim's tablet)"). **`409 not_scorer` `{ table, ended }`** - another device took it over (this one watches from now on), or it ended. `400` (`field: "playerIds[i]"`), `404` |
| `POST /spaces/:id/tables/:tableId/take-over` | owner, managers, game starters | `{ device, kind? }` | **`200 { table }`** - "Take over from Gus?": this device and account score it from now on (its players stay seated); a live table this device scored before ends (`moved`); `table_taken_over` in the Activity. `404` (no such live table) |
| `POST /spaces/:id/tables/:tableId/end` | its scorer's device, or the owner, a manager or a super manager | `{ device? }` | **`200 { table }`** - its night is over, its players free: 🌙 End night on its board (`night`), or a manager's "Close this table" (`closed`, `table_closed` in the Activity). One already ended: as it is. `403` (neither its board nor a manager) |
| `POST /spaces/:id/tables/:tableId/players/:playerId/free` | owner, managers, super managers | `{}` | **`200 { table }`** - "Free this player": another table may seat them (their board, if it still has them Playing, seats them again at its next sync unless another table has them by then); `table_player_freed` (target: the player). `404` (not held there) |

Activity (`kind=tables`): `table_taken_over`, `table_closed`, `table_player_freed` - each `detail: "table:<id>"`, its
`info.tableNumber` and `info.tableDay` read from `club_tables` when the trail is shown (`accounts/src/table-events.ts`).

The 🚩 `burst` flag still counts a table as an account that recorded games that hour; games carry `table_id` now, so it
can count real tables once the boards in use send theirs (`accounts/src/club-flags.ts` burstDetail).

### The Club Leaderboard

| Method and path | Who | Answers |
|---|---|---|
| `GET /spaces/:id/leaderboard?from=&to=&games=1` | members | **`200 { from, to, players: [leaderboard player], methodGamesTruncated? }`** - every player with a counted game here in `[from, to)` plus the active roster (zeros), by the Club's own rating (`club`). `games=1`: each one's games for the other ranking methods (the Club's latest 2,000 games in the period at most; `methodGamesTruncated: true` past that - ask for a shorter period). The app ranks them with its chosen method |
| `GET /leaderboard?from=&to=&games=1` | anyone signed in | **`200 { from, to, players: [leaderboard player], methodGamesTruncated? }`** - 🏛 **Every Club** (2026-12-07, the owner: "i also need a everyclub option"): the games of every live Club the caller is a member of (any role) together, plus their active rosters (zeros) - never a Club they aren't in. No `club`: ranked by the one rating, the methods' opponents at it. Each player's `name`: on the first of those rosters they joined. No Club: no players |

The period's bounds are the app's (js/lib/pool-day.js `periodStartDate`: today, the last 7 / 30 days... from 5 a.m.
local time) - the device sends them as `from` / `to`.

### Imports (a local backup → a temporary Club)

| Method and path | Who | Body | Answers |
|---|---|---|---|
| `POST /imports` | anyone signed in | `{ label?, timeZone? }` (IANA, e.g. `America/Toronto`; default UTC) | **`201 { import }`**. `409 limit_reached` (3 staged at once) |
| `GET /imports` | anyone signed in | | **`200 { imports: [import] }`** - mine, newest first (50) |
| `POST /imports/:id/batches` | its uploader | `{ contacts?, gameHistory?, playerStats?, leagues?, roster? }` - **1 MiB** at most; nesting ≤ 16, ≤ 200,000 objects and arrays (checked before parsing) | **`200 { import, added: { games, players }, skipped }`**. `409 conflict` (merged, discarded or expired), `409 limit_reached` (2,000 players, 50,000 games, 400 batches), `413 payload_too_large` (25 MiB staged), `507 storage_full` (the import is discarded) |
| `GET /imports/:id` | its uploader | | **`200 { import, players: [import player], clubs: [ { id, name, serial, matched, of } ] }`** - `clubs`: the uploader's own Clubs (owner or manager) where imported players already play, most first ("5 of these 6 are in Bill's Club": `matched: 5, of: 6`) |
| `POST /imports/:id/merge` | its uploader | `{ spaceId \| newClubName, players: [ { key, playerId } \| { key, new: true }, ...with optional name ] }` - **256 KB** | **`200 { spaceId, serial, gamesAdded, duplicatesSkipped, gamesSkipped, gamesAfterUpload, playersNew, playersMatched, newClub, heldForOwner, ratingsPending }`** (2026-12-09: `gamesAfterUpload` - games dated after the upload began, dropped; `heldForOwner` - ⏳ merged into an existing Club whose games count, by anyone but its owner or a super manager, or their second merge there in 24 hours: the games wait in the owner's "Imports to approve"; each player the merge makes is a `club_player_added` with `detail: "import"`). `400` (a player not mapped, a `playerId` the uploader can't choose), `403`/`404` (a Club that isn't theirs to manage), `409 conflict` (`field: players[i].name`: a name another player has in that Club; or the import is finished), `409 limit_reached`, `413 quota_exceeded` (that Club's games are full: it stopped part way), `507`. A new Club (`newClubName`) follows `POST /spaces`' rules (2026-12-09): `403 cannot_create_club` (not an admin of a counted Club someone else made, or 🚫 No new Clubs), `409 club_waiting` (one of theirs still ⏳ waits for approval); made waiting, every super manager is emailed |
| `POST /imports/:id/discard` | its uploader | `{}` | **`200 { ok: true }`** - the staged rows go |

### Super managers

| Method and path | Answers |
|---|---|
| `GET /admin/super-managers` | **`200 { superManagers: [ { userId, email, name, source: "env" \| "named", namedBy: { userId, email } \| null, namedAt, active, setupNeeded } ] }`** - `active`: the rights are on; `setupNeeded`: named, but the account hasn't set its password with "Forgot password" yet |
| `POST /admin/super-managers` `{ email }` | **`202 { ok: true, message }`** - **the same answer whether or not the address has an account**: only an existing, enabled account with a confirmed address is named |
| `POST /admin/super-managers/:userId/remove` `{}` | **`200 { ok: true }`**. `404`, `409 conflict` (an ADMIN_EMAILS one - take it out of the setting; or the last super manager whose rights are on) |
| `GET /admin/players?q=&club=&noContact=1&noGames=1&recent=1&cursor=&limit=` | **`200 { players: [ { playerId, name, contact: { email, phone }, hasAccount, rating, games, clubs: [ { id, name, serial, rosterName, active } ], addedAt, addedBy } ], cursor }`** - 🌐 every Club's players together, by name. The filters (2026-12-09, 👥 Every player as a table): `club` - on that Club's roster; `noContact` - no email and no phone; `noGames` - no counted game; `recent` - added in the last 24 h. `addedBy`: the name (or address) of the account that added them first |
| `POST /admin/ratings/settle` `{}` | **`200 { done, walked, recomputed }`** - works out rating moves still pending now |
| `GET /admin/ratings/check` | **`200 { ok, games, players, differences }`** - replays every counted game with js/lib/rating.js and compares with what is stored (reads every game: an occasional check) |
| `GET /admin/players?q=&cursor=&limit=` | **`200 { players: [ { playerId, name, contact: { email, phone }, hasAccount, rating, games, clubs: [ { id, name, serial, rosterName, active } ] } ], cursor }`** - 👥 Every player: each player on a live Club's roster once, by name (2026-12-08). `q` finds a name (theirs or a roster's), an email, a phone number's digits (3 or more) or a Club's name - and, **🔤 since 2026-12-09, a name by what it looks like** (its skeleton: "Zo" finds "Zое"; the skeletons an older row lacks are filled first) |

### Hand-overs (changed) and the rest

| Method and path | Who | Answers |
|---|---|---|
| `POST /spaces/:id/transfer` `{ userId }` | owner, super managers | **`202 { handover: { toUserId, offeredBy, createdAt, expiresAt }, space }`** - an **offer** (it was `200` and immediate); a new one replaces the last. `404` (not a member), `409 conflict` (the owner), `409 limit_reached` (their allowance is full) |
| `POST /spaces/:id/transfer/accept` `{}` | the member offered it | **`200 { space }`** - they're the owner, the old owner a manager. `404` (no valid offer for them: expired after 14 days, the owner changed, they left or were removed), `409 limit_reached` (their allowance) |
| `POST /spaces/:id/transfer/decline` `{}` | the member offered it | **`200 { ok: true }`**. `404` |
| `POST /spaces/:id/transfer/cancel` `{}` | owner, super managers | **`200 { ok: true }`**. `404` (no offer) |
| `GET /spaces/handovers` | anyone signed in | **`200 { handovers: [ { spaceId, spaceName, serial, fromUserId, createdAt, expiresAt } ] }`** - valid offers waiting for me |

The space view (`GET /spaces/:id`) also has `serial`, `superManager` (= `siteManager`), `gameCount`, `gamesBytes` (what its
games take, against `quotaBytes` - 2026-12-07),
`me.handoverOffered`, and - for the owner, managers and super managers - `handover` (the waiting offer or `null`).
Summaries (`GET /spaces`) have `serial`; `GET /spaces` also says `superManager`. `/admin/spaces` lists `serial` and
`gameCount`, and its `q` also finds a serial (`C-000123`, `c123`, `123`). `/admin/accounts` rows have `superManager`
(= `siteManager`, now from the database). `GET /me` has `superManager` and `siteManager` (the same), and
`superManagerSetup` / `siteManagerSetup` for that account alone before its reset.

## Ratings - one rating everywhere

- **The rules are js/lib/rating.js** (the app's own file, through `accounts/src/rating.ts`, by player id). A game's
  weight is worked out from its stored type, target and unit (or its league scores).
- **What is stored always equals replaying every counted game in (played_at, ord) order** with `replayRatings`:
  each game's moves (`ratingBefore`, `ratingAfter`, `delta`, and the games played before it) and each player's rating
  now. `ord` is the server's own order number: two games at the very same millisecond are rated in the order they were
  stored, and the check replays them in that order (js/lib/rating.js sorts by `ts` with a stable sort).
- **How** (`club-ratings.ts` `settleRatings`): a change leaves work in the rows - a new game's moves not worked out yet,
  or `rating_dirty` marks (a void, a Club deleted or restored); a merge clears the merged players' moves. The replay
  starts at the earliest such point and works out again only the games that need it (unworked, reached by a dirty
  player, or with a player whose state differs from what the stored rows say) - a game's moves depend only on its
  players' ratings and games played before it, so the result is the full replay's. While at most 64 players' moves
  may be wrong it **follows their games only** (and any game not worked out yet), reading everyone else's state from
  their own rows; past that - a real cascade, a Club deleted - it reads every counted game in order (security review
  2026-12-07: before, one game 30 days late, or an old backup of players nobody else played, read every game of every
  Club since then). Everything it writes goes in one transaction guarded by a "ratings epoch" every such change moves
  on: a replay that read before a change writes nothing and reads again. A call reads at most its budget of games
  (20,000; 5,000 for a game being recorded), **the passes that lost to a concurrent change included**, and a long
  replay carries on at the next call (the next game recorded, the merge's own follow-up, `POST /admin/ratings/settle`,
  the daily cron). Answers say `ratingsPending: true` while anything is left.
- A game **recorded** now: worked out before the answer (`ratingsPending: false` normally). A game recorded **late**
  (≤ 30 days old) or **imported** with its old date: every later game of its players - and of theirs - is worked out
  again, in every Club.
- **Voided**: it stops counting at once; its players' ratings are worked out again from it on. **Put back** (2026-12-09):
  it counts again from its own place - the ratings exactly as before it was taken back.
- **⏳ Held** (2026-12-09): stored with `counted = 0`, it moves nobody until the owner counts it - then like a game
  recorded late, every later game of its players is worked out again.
- A Club **deleted**: its games stop counting at once (they don't weigh on anyone's rating while it waits for its
  purge; a manager's made-up games stop counting the moment the Club is deleted). **Restored**: they count again.
  **Purged** (30 days later): its games are deleted with it.
- **Not on the server**: ratings set by hand and resets (the app's manual ratings), and a backup's own rating
  histories. The server's ratings come from its games only; `ratingGames` counts the counted games.

## Importing a backup: the flow

1. `POST /imports { label?, timeZone }` - the device's IANA time zone (pool days of games whose log didn't keep one).
2. Upload the backup's parts with `POST /imports/:id/batches`, each ≤ 1 MiB, in any order and as many as needed (≤ 400):
   - `contacts` (the backup's `contacts`: name → `{ email, phone, ... }`; only `email` and `phone` are read, and kept
     only if they pass the account checks),
   - `playerStats` (name → `{ sessions: [ { date, opponents?, games } ] }`: a slice of players at a time is fine - each
     game is kept in its winner's and loser's logs; **the winner's copy counts** (`result: "won"`), its losers from the
     game's `opponentNames` or, for old logs, the session's `opponents`; the session's `date` is its pool day),
   - `gameHistory` (`state.gameHistory`: the live, not yet saved games; old summary strings are skipped),
   - `leagues` (each `{ format, matches: [ { ts, playerA, playerB, winner, scoreA, scoreB } ] }`),
   - `roster` (names, or `{ name }`).
   A game is identified by its `ts` within the import (the same game in two logs, or the history and a log, is once -
   the app's own "recompute all ratings" counts games the same way). Entries that don't pass (no real time, an empty
   side, a player against themselves, a bad name) are skipped and counted (`skipped`), never refused whole.
   Nothing else leaves the device: camera samples, device settings, API keys, reports, ratings.
3. `GET /imports/:id`: each imported player's candidates (among the players the uploader sees) and automatic match,
   and the uploader's Clubs where they already play. Automatic matches are looked up **once per contact pair**, within a
   daily allowance (2,000 pairs per account, 6,000 per IP: one big backup's worth); past it they wait for the next day
   (the candidates still come). An automatic match the uploader can't otherwise see shows as `visible: false`.
4. `POST /imports/:id/merge` - into one of the uploader's Clubs (`spaceId`) or a new Club (`newClubName`: made then,
   with the next serial, the uploader its owner; their allowance applies, and the rules of `POST /spaces` - who may
   create a Club, one waiting for approval at a time). Every imported player **with games** is
   mapped: `playerId` (a player the uploader may see, or that player's automatic match) or `new: true` (a new player
   with the imported contact details); `name` sets the name on the target roster for a player not already on it (a
   player already there keeps theirs). The games go in **with their original dates**, oldest first, in **day sessions**
   of the target Club (one per pool day; a day already there is joined); **a game already stored anywhere is skipped**
   (`duplicatesSkipped`: the same time and players); a game whose mapping puts one player on both sides is skipped
   (`gamesSkipped`). Ratings are worked out again from the oldest game added. A failed merge can simply be retried:
   the players made are reused, the games never go in twice, a new Club made by the first attempt is reused.
5. The staged rows are deleted once merged (the summary stays 30 days in `GET /imports`); a staged import expires 14
   days after it was started. **A staged import is never a Club**: no serial, no members, nobody else sees it -
   super managers included.

## Manager invitations, hand-overs and allowances (security review 2026-12-07, finding 6)

- **An emailed invitation with the manager role waits for a click**: it is listed in `GET /spaces/invites` until the
  person accepts (`POST /spaces/invites/:id/accept`) or declines it - it no longer makes anyone a manager by itself
  (nor upgrades a player). **Player invitations still join by themselves** at sign-in (the owner wanted players added
  "directly").
- **A hand-over waits for the new owner's acceptance** (above): nobody can be handed a Club they didn't want - which they
  couldn't leave, and whose place in their allowance it took.
- **A deleted Club counts against whoever created it**, until purged - not against whoever it was handed to. The
  allowance (`SPACES_PER_USER`) = the live Clubs I own + the deleted ones I created.

## Super managers

- A table, `super_managers`. The **ADMIN_EMAILS** account is written into it the first time it qualifies (enabled,
  confirmed, its password set once with "Forgot password" - the pre-hijacking rule of the 2026-12-06 review) and stays
  a super manager only while its address is in ADMIN_EMAILS; it can't be removed through the API.
- A super manager **names** another by email: an existing, enabled account with a confirmed address; the answer is the
  same whatever the address. The named account's rights switch on **once its password has been set through "Forgot
  password"** (the same proof as the ADMIN_EMAILS one: a super manager could otherwise name an account someone else
  pre-registered with the intended person's address). Until then `/admin` answers `403` with a message saying so (to
  that account only) and `/me` says `superManagerSetup: true`.
- **Removing** one: never an ADMIN_EMAILS one, never the last whose rights are on (checked in the same statement as
  the delete). Anyone with super-manager rights may remove any named one, themselves included.
- Super managers hear about manager requests like the ADMIN_EMAILS address did (the same daily caps).

## The guard: made-up Clubs and the 🚩 flags

Super managers only (`403 forbidden` for anyone else, `404` for a Club that doesn't exist or is deleted unless said).
Code: `accounts/src/spaces.ts` (routes), `club-store.ts` (`clubSignals`, `clubFlags`, the Graveyard), `club-flags.ts`
(the flags' details, "✓ Looked at it", the nightly sweep and the daily email). Schema: `0009_club_guard.sql`,
`0015_flag_reviews.sql`. Tests: `test/club-guard.test.ts`, `test/flags.test.ts`.

| Method and path | Body | Answers |
|---|---|---|
| `POST /admin/spaces/:id/ratings` | `{ mode: "counted" \| "pending" \| "excluded" }` | **`200 { ratingsMode, ratingsPending, ratingsChangedBy, ratingsChangedAt, ratingsChangedTo }`** - ✅ its games count for ratings / ⏳ waiting for approval / 🚫 left out; every rating worked out again. The `ratingsChanged*` trail (below) added 2026-12-09 |
| `GET /admin/spaces/:id/players` | | **`200 { players: [ { playerId, name, active, hasAccount, hasContact, gamesHere, gamesElsewhere, otherClubs: [{ id, name }], inGraveyard } ] }`** - what deleting it would touch (deleted Clubs too) |
| `POST /admin/spaces/:id/delete` | `{ reason, deletePlayers: [playerId] }` | **`200 { deleted: true, playersGraveyarded, ratingsPending }`** - to the 🪦 Graveyard (30 days), the players chosen with it. `400` (`reason` missing) |
| `GET /admin/spaces/:id/graveyard` | | **`200 { players: [ { playerId, name, deletedAt } ] }`** (deleted Clubs too) |
| `POST /admin/spaces/:id/purge` | `{}` | **`200 { purged: "gone" \| "partly" }`**. `409 conflict` (not deleted) (deleted Clubs too) |
| `POST /admin/spaces/:id/flags/:code/review` | `{}` | **`200 { flags, reviewedFlags, flagDetails }`** (that Club's, after) - **✓ Looked at it** (2026-12-09): the flag is hidden until new evidence arrives. The evidence kept is the server's, worked out now - never from the body. `404` (a `code` that isn't lower case letters and `_`), `409 conflict` (that flag isn't up on the Club now) |
| `POST /admin/spaces/:id/flags/:code/reopen` | `{}` | **`200 { flags, reviewedFlags, flagDetails }`** - the look taken back: shown again. `404`, `409 conflict` (nobody marked it looked at) |

**`GET /admin/spaces`** rows (also in [sessions-api.md](sessions-api.md)) carry the guard's fields:

- `ratingsMode`; **`ratingsChangedBy: { userId, name } | null`, `ratingsChangedAt: ms | null`, `ratingsChangedTo: mode | null`**
  (2026-12-09, the signed-in night test: "Approved by Sam, Dec 9 3:25 AM") - the latest `space_ratings_changed` of the Club:
  who (their account's name, else their address before the @), when, and the mode it went to. `null` while nobody changed it.
- `deletedReason`, `graveyardCount`.
- **`flags`**: the codes up and not looked at - what a super manager has to look at (the array it always was).
  **`reviewedFlags`** (2026-12-09): the codes up but looked at, with nothing new behind them since (the pages' "Show the 🚩
  flags already looked at"). **`flagDetails`** (2026-12-09): `{ <code>: { count, people: [ { userId, name, count, group? } ],
  group, firstSeenAt, reviewedAt?, reviewedBy?: { userId, name } | null, ...its own } }` for every code in either list -
  `count` the evidence's size, `people` who is behind it (most first; their share in `count`), `group` the Activity
  filter that shows it, `firstSeenAt` when the nightly sweep first saw it (`null` before it has).

The flags (2026-12-09, the signed-in night test: the flags "cried wolf on honest nights and missed real cheating"). A
flag's **evidence** is a number that only grows when something new is behind it; "✓ Looked at it" hides the flag while
the evidence is no more than it was then.

| Code | Up when | `flagDetails` (besides count, people, group) | Activity `group` | Evidence |
|---|---|---|---|---|
| `no_contacts` | ≥ 4 on the roster, 80 % with no account and no contact details | `count` (those), `roster` | `roster` | `count` |
| `burst` | **more than 40 games in one hour per table** - each hour's games ÷ the tables playing then, a table being an account that recorded games that hour, at least 1 (25 racks an hour is a normal Winner Stays table) | the hour with the most games per table: `count` (its games), `tables`, `perTable`, `hourAt` (ms), `hours` (how many hours were over); `people`: who recorded them | `recorded` | the newest hour over |
| `one_winner` | ≥ 15 games, 85 % won by one player | `count` (their wins), `games` | `recorded` | `count` |
| `isolated` | ≥ 4 on the roster, none plays in another live Club - **only while there are 3 live Clubs or more** | `count` (the roster) | `roster` | `count` |
| `new_busy` | less than 7 days old with ≥ 30 games | `count` (games), `createdAt` | `recorded` | every 30 games |
| `backup_merged` | a backup's games merged into the Club in the last 30 days ("Backup merged: N games") | `count` (games), `imports`; `people`: who uploaded it | `imports` | the newest merge |
| `voids_of_others` | one person took back ≥ 3 games in 30 days that someone else recorded ("Raf took back N games he didn't record") - not a super manager | `count` (games); `people`: who took them back | `voids` | the newest take-back |
| `identity_changes` | players merged, or contact details changed, in the Club in 30 days ("Player merged / contact changed by Raf") - not as a super manager | `count`, `merges`, `contacts`; `people` with their own `group` (`merges` or `contacts`: what they did most) | `merges` | the newest event |
| `starter_new_names` | a member whose role is 🎱 game starter put more than 5 players on the roster in one night - within 12 hours (the server doesn't know a Club's time zone, so a pool day's 5 a.m. can't be placed), in 30 days | `count` (the most names in one night), `at` (ms: that night's last); `people`: the starters | `roster` | the newest name that made a night go over |
| `backdated` | games not taken back dated before the Club existed - a backup its creator or owner merged aside ("Games dated before the Club existed: N, recorded by Raf" - 2026-12-09, A2) | `count` (games); `people`: who recorded them | `recorded` | the newest of them sent |
| `held_games` | ⏳ games waiting for the owner (2026-12-09, A2, A10) | `count`, `late`, `burst`, `import`; `people`: who sent them | `recorded` | the newest of them sent |
| `player_disputes` | a player said "🚩 This is wrong" of a line of "Changes to my record" in this Club, in 30 days (2026-12-09, the end of the evening - D4) | `count` (lines); `people`: who said it | `voids` | the newest of them |
| `lookalike_names` | 🔤 player names refused in 30 days - a look-alike of another player's on the roster, or a word mixing alphabets (2026-12-09, A8: "Zое" next to "Zoe") - not a super manager's | `count` (tries), `lookalike`, `mixed`; `people`: who tried | `roster` | the newest try |

A code added elsewhere in the server shows up the same way: its details' `evidence`, else their `count`, is its
evidence; the pages show a code whose words they don't know by its code.

**A flag's link** (the pages build it): `/manage?club=<id>&show=activity&kind=<group>` - plus `&actor=<userId>` for one
person (`group` one of `recorded`, `voids`, `merges`, `renames`, `contacts`, `roster`, `imports`).

**The daily email** (2026-12-09, A10: "email every super manager once a day when a 🚩 flag is new"): the nightly cron
(src/worker.ts; hourly on Node) writes every live Club's flags down (`club_flag_state`: a new one first seen now; one
looked at whose evidence grew is new again; one gone dropped unless it was looked at), then - when a flag up and not
looked at hasn't been emailed yet, and the last email is 20 hours old or more - sends every super manager whose rights
are on one email (`kind: "club-flags"`): each Club by its number and its new flags in our own words, the link to
`/admin`. Never a Club's name, a person's name or other text someone typed (anyone can make a Club called anything).

**To deploy**: `npx wrangler d1 migrations apply DB --remote` first (`0015_flag_reviews.sql` only adds two tables): the
new code reads `club_flag_state` on every `GET /admin/spaces` and writes it from the cron.

## 💰 Gambling - the Club's money games (2026-12-30)

The owner: "each player shall be able to see this section, concerning their name. club admins can see all names for
their club. super admins should be able to see all names or filter by clubs" - and "managers and the two players can
record payments". Migration 0020; `src/gambling-routes.ts`; the money rules stay the app's (`js/lib/gambling.js`: the
loser of a game between two players marked 💰 owes the winner its win, plus the balls left hanging). Money goes in and
out in the Club's units (`1.5`), kept in cents. Players are read through merges (`players.merged_into`).

| Route | Who | What |
|---|---|---|
| `GET /spaces/:id/gambling` | members (`read`) | `{ club, settings, players, games, payments, names, me, sees, may }` - a player (`sees: "mine"`): only the games and payments with their own player in them, and the marked players in those; the owner, managers and super managers (`sees: "all"`): all of it. `games[]`: `{ gameId, playedAt, gameType, gameLabel, winners, losers, ballsLeft, gameBallsLeft, fixed, excluded }` - counted games (not voided, not ⏳ held) with a marked player on each side, the latest 5,000. `may`: `{ settings, players, games, pay: "all" \| "mine" \| "none" }` |
| `POST /spaces/:id/gambling/settings` | owner, managers (`write`) | `{ countBalls?, ballPrice?, winPrices?: { "<game type>": price }, currency? (1-3 characters), from?: "YYYY-MM-DD" \| "" (every game) }` - what's not sent is kept |
| `POST /spaces/:id/gambling/players` | owner, managers | `{ playerId, on }` - a player on the Club's roster plays for money, or not |
| `POST /spaces/:id/gambling/games/:gameId` | owner, managers | `{ ballsLeft?: 0-15 \| null, excluded?: bool }` - the Club's correction for the money count; the game itself is not changed (its own balls left are added on its pool day only, by whoever recorded it or a manager) |
| `POST /spaces/:id/gambling/payments` | owner, managers, or one of the two players | `{ from, to, amount, all? }` - 201 `{ payment }`; both on the roster, not the same player |
| `POST /spaces/:id/gambling/payments/:paymentId/remove` | the same | the payment taken back (kept, marked removed) |
| `GET /gambling/clubs` | super managers | `{ clubs: [{ id, name }] }` - the live Clubs with someone marked or a payment: the app's 🏛 Club ▾ filter |

The app (`js/app.js` gamblingModel): in a Club on the website, the 💰 panel is the Club's - its controls on only
for who may (`may`); a server answering 404 (no 💰 yet) leaves the device's own money games, said so.

## Limits

| What | Limit |
|---|---|
| A Club's roster | 2,000 players |
| A Club's games | 100,000 (voided ones excluded), and `SPACE_QUOTA_BYTES` of them (50 MiB, ~40,000 typical games) besides its documents (2026-12-07) |
| A game: players per side; `details` | 16; 4 KB |
| A game recorded one by one | at most 30 days old, at most 10 minutes ahead (2026-12-09), not before its Club existed; ⏳ held past 12 hours late or past 60 an hour from one member |
| A game's values (2026-12-09, A14.2) | balls left ≤ the rack (9-ball 9, 10-ball 10, else 15); target ≤ 50 racks or 500 points; scores 0 to the target (a rack more in points); a league match ≤ 200 racks. A backup's odd value is left out (target, balls left, a score), a league match past 200 racks skipped - never the whole backup |
| A bulk take-back | 5,000 games |
| Storage | every Club's games count with its documents against `SPACES_TOTAL_BYTES`, at an estimate of what their rows take on disk: 800 bytes (640 before 2026-12-09: the who-recorded-it index, a held game's index entry and the game_recorded Activity row added) + 320 per player, plus the UTF-8 bytes of each player's name × 1.5, of the label, details, client id, race id and game type × 2, and the client id once more (measured in SQLite and on local D1: ~1,070 real for a one-on-one game, counted ~1,300; 16 against 16 with long emoji names and details ~24,000 real, counted ~29,000 - security review 2026-12-07: the names weren't counted and the rest by UTF-16 units, so the worst games counted half their size); staged imports count too while staged, in UTF-8 bytes |
| Pages | history, sessions, head-to-head: 100; games: 200; Leaderboard method games: 2,000 |
| Imports | 3 staged per person; a batch 1 MiB, nesting 16, 200,000 objects; 400 batches, 2,000 players, 50,000 games, 25 MiB staged per import; 14 days; the merge's body 256 KB |
| Hand-over offer | 14 days, one per Club |

Rate limits (per user unless said; `429` + `Retry-After`):

| What | Limit |
|---|---|
| Adding a player to a roster (every try counts, matched or not) | 200 a day (600 per IP) |
| Candidates | 600 an hour |
| Recording games | 300 per 10 minutes (1,000 per IP) |
| Imports: started / batches / merges | 10 a day / 400 an hour / 20 a day |
| Imports: automatic matches looked up | 2,000 contact pairs a day (6,000 per IP) |
| Naming super managers | 20 a day |
| Roster changes, sessions, voids, merges and un-merges, hand-overs, discards | 120 per 10 minutes (with the other management actions) |
| Reads (rosters, games, sessions, Leaderboard, histories, imports) | 900 per 5 minutes (3,000 per IP), with the other reads |
| `/admin/*` | 600 per 10 minutes |

## Audit trail

New event types (in `space_events`; a player only ever by id, `target_player_id`; never a name, an address, a phone
number or a token): `handover_offered` / `handover_declined` / `handover_cancelled` (the acceptance is
`owner_transferred`, its actor now the new owner, `detail: "previous:<userId>"`), `club_player_added` (`detail`:
`new` / `existing` / `auto`), `club_player_updated` (`name` / `active` / `inactive` / `contact`), `players_merged`
(since 2026-12-09 one in **each live Club either player was on**, `target_player_id` who stays, `detail: "merge:<id>"`;
before, one with no Club and `detail: "from:<id>"`), `players_unmerged` (2026-12-09: the same Clubs, `target_player_id`
the player back, `detail: "merge:<id>"`), `player_account_linked`, `player_account_unlinked`,
`game_voided` (`detail: "game:<id>"`), `import_created`, `import_merged` (the Club), `import_discarded`,
`super_manager_named`, `super_manager_removed` (no Club; the account as target), and `space_created` with
`detail: "import:<id>"` for a Club an import made. Events answers have `targetPlayerId`. **`info`** (2026-12-09,
`accounts/src/event-extras.ts`): what a feature adds when the trail is read - for `players_merged` / `players_unmerged`,
while the merge's journal is there (30 days), `{ mergeId, fromName, intoName, fromGames, intoGames, undoneAt }`: each
name the player's on that event's Club roster when merged (else their first name), the counted games each had then,
when it was undone (or `null`) - "Raf merged Sam (2 games) into Raf (14 games)". Names stay out of `space_events`.

**Games** (2026-12-09, `accounts/src/game-events.ts` - each `detail: "game:<id>"`; names, scores, reasons and roles read
from the game's own rows when the trail is shown): `game_recorded` (each game recorded live - before, recorded games
weren't audit events), `game_voided`, `game_restored`, `game_void_requested`, `game_void_approved`,
`game_void_declined`; and `held_games_counted` / `held_games_taken_back` (`detail: "games:<n>"` or `"import:<id>"`).
Their `info`: every one `{ gameId, players: [ { name, won, score } ], playedAt }`, plus - `game_recorded`: `recordedAt`,
`recorder: { userId, name }`, `recorderUserId`, `held` (while it still waits); `game_voided`: `role`, `reason`;
`game_restored`: `role`; the requests: `reason`, `needs`, `requesterRole`, `requester: { userId, name }`, `requestedAt`.
`club_player_added` also has `detail: "import"` (a player an import's merge made).

2026-12-09 (a player's identity): `club_player_updated` for contact details is one event per email or phone changed,
`detail: "contact:<change id>"`, and the trail answers it with `info: { playerName, field: "email" | "phone", from,
to, state: "waiting" | "confirmed" | "replaced" | "applied", expiresAt? }` - both values masked (`"k***@example.com"`,
`"•••• 1234"`), read from `player_contact_changes`, never stored in `space_events`. New types:
`roster_request_created` (asking Club: `detail` `auto` / `existing` / `asked`; each of the player's own Clubs:
`from:<asking Club id>`, `info.club: { name, serial }`), `roster_request_accepted` / `roster_request_declined`
(asking Club: who answered, `player` / `owner`; the player's Clubs: `from:<id>`), `club_player_left` (she took herself
off), `player_link_requested` (in each of the player's Clubs), `player_link_declined`; `player_account_linked` is now
written into each of the player's Clubs (actor: the manager who confirmed); `player_linked` with `detail: "own"`
(`info.own`) for B5.4. Each of these events' `info.playerName` is the player's name in that event's Club.

2026-12-09 (the end of the evening - `accounts/src/night-events.ts`): `session_closed` (`detail: "session:<id>"`, or
`"session:<id>;auto"` with no actor when the 5 a.m. boundary closed it), `session_reopened`, `night_emailed` - their
`info: { sessionId, kind, day }` plus `auto` (closed) or `reason` (reopened); `game_winner_changed` (`detail:
"game:<the corrected copy>"`, `info: { gameId, players, playedAt, replaced, before: [the replaced game's players],
reason, role }`); `record_disputed` (`detail: "change:<record_changes id>"`, the player as `target_player_id`, `info: {
changeId, changeKind, gameId }`). The Activity's filters: `session_*` and `night_emailed` under `recorded`;
`game_winner_changed` and `record_disputed` under `voids`. A 🔔 report set on the roster is a `club_player_updated` with
`detail: "report:on"` / `"report:off"`.

🔤 2026-12-09 (look-alike names): `name_lookalike_refused` - a player's name refused, `detail: "lookalike"` (it looked
like another active player's on the roster - `target_player_id` that player, so `info.playerName` names them) or
`"mixed"` (a word mixing Latin with Cyrillic or Greek letters - `target_player_id` the player being renamed, if any).
The name typed is never kept. In the `roster` filter; the 🚩 `lookalike_names` flag counts them.

## For the app (the next step)

- Keep a name → player id map per Club from `GET /spaces/:id/players`; add new names with `POST /spaces/:id/players`
  (offer the candidates first when there's an email or phone), then send games by id.
- A finished game: `clientId` = something unique per game on the device (e.g. a device id + the game's `ts`), `day` =
  `localDateStrFromTs(ts)`, the rest from the `gameHistory` entry; queue it while offline and retry until `201`/`200`.
  "Take back a win": `POST .../games/:id/void` (find it by `clientId` if the id wasn't kept) with `{ reason }` - the
  board action's code; a `202` means a manager (or the owner) was asked: nothing more to send (2026-12-09).
- The Leaderboard in a Club: `GET /spaces/:id/leaderboard?from=&to=&games=1` (🏛 another of my Clubs: its id; 🏛 Every Club: `GET /leaderboard`), then the app's own ranking.
- A player's page: `GET /players/:id/history` (paged), `GET /players/:id/head-to-head/:other`.
- 💾 Restore while online → the import flow, then `/manage` for the mapping and the merge.
- **The board trusts the Club** (2026-12-09, the signed-in night test's B1, B2, B4, B6, C2 - js/app.js): at each roster
  read the board follows `aliases` (a merged name becomes the kept player's in its state, contacts, ratings and
  history) and `removed` (to its 🪦 Graveyard - not while seated: that player's games wait and the board asks to play
  them as a guest tonight); a player graveyarded on an admin's board is taken off the roster (`active: false`), ♻️
  Reactivate puts them back; the 📇 Contact sheet's 🔀 merges two roster players with `POST /players/merge` first
  (`403 owner_only`: nothing merged on the board either); every rating shown is the Club's own (the Leaderboard's
  `club`, all time), "All Clubs" labelled where both show, re-synced into the ratings document after each take-back,
  merge and game settled; games a manager took back (`voidedAt`, a reason not `board:…`) leave the shared history; the
  Contact sheet reads and writes a roster player's email and phone through `POST .../players/:id/update`; in a Club
  any name not on the roster is a 🕐 guest of the night; a 🎱 game starter's board adds names alone, never asks for
  candidates; `POST /spaces/join`'s `202 { waiting: true }` is said as "Your request to join is waiting for a manager".

## Decisions taken for the owner (2026-12-07, while he slept)

1. **Automatic = email AND phone** (the brief), not "email or phone with nothing contradicting" (the design's first
   wording): a match on one of them only offers a candidate.
2. **Contact details shown are the ones managers entered**; a linked account's own phone counts for matching but is
   never shown (keeps the 2026-12-07 phone rule).
3. **An account is linked to its player from the account's side only** (its confirmed address = the player's; a phone,
   if both have one, equal) - never by a manager. (Changed 2026-12-09: it no longer links by itself either - the
   account asks, "🔗 Is this you?", and a manager of the player's Club confirms.)
4. **One game, once, everywhere**: the dedup key is global (the same time and players), so the same backup imported
   into two Clubs counts its games once.
5. **A deleted Club's games stop counting at once** (and count again if it's restored); purged, they go.
6. **Games recorded one by one are at most 30 days old**; older ones come with an import.
7. **Named super managers need the "Forgot password" proof too**, like the ADMIN_EMAILS account.
8. **Ratings come from games only** (no manual ratings or resets on the server yet; the backup's own rating histories
   aren't imported).
9. **League matches** can be recorded (`league`) and are imported from the backup's leagues.
10. Hand-overs wait, manager invitations wait, deleted Clubs count against their creator - the review's three
    suggestions, all small enough to do now.

## Security notes - where the red team should look hardest

1. **The automatic match reveals and grants** (by design, decision 1): anyone who creates a Club (free) and knows
   someone's email **and** phone can add them by those, becoming a manager of one of their Clubs. Rate-limited (200
   adds a day, every try counted; imports: 2,000 pairs a day) and audited (`club_player_added` `auto`). **Narrowed by
   the security review of 2026-12-07**: such a manager no longer sees the player's other Clubs (decision 4 now gives
   every Club only to the player and super managers) - what's left is that the match says the pair belongs to
   someone, their id, and their one rating (`rating`, `ratingGames`: games everywhere). **Narrowed again 2026-12-09**:
   a player of a Club the adder doesn't manage only ⏳ waits for her (or her Club owner's) Accept - no rating, no
   contact details, her games there uncounted, nothing more of her visible - so the match grants nothing by itself.
2. **Candidates and every lookup by contact** must stay limited to the players the caller may see - check the SQL
   (`candidates`, `managedRosters`, the import suggestions, `canSeePlayer`) and the answers' shapes for differences
   between "nobody" and "someone you can't see" (bodies, timing, errors, `automatic.visible`).
3. **The rating replay**: concurrency (the epoch guard), budget cut-offs and resumption, voids/merges/deletes racing
   game inserts, two games at one millisecond, the D1 batch sizes (`UPDATE ... FROM json_each` chunks), and cost:
   an import of old games (or games 30 days old) makes later games in **every** Club be worked out again - how cheaply
   can someone keep the replay busy?
4. **Cross-Club leakage**: history scopes (an inactive roster place, a manager demoted, a Club deleted), head-to-head
   (must stay within the first player's scope), Leaderboard `methodGames.names`, game answers listing players' names,
   `GET /players/:id` `clubs`, merged ids (`GET /players/:old`), the global dedup answer (`game: null` must say nothing
   about the other Club).
5. **Merges and contact edits**: "manages every Club of the player" (`managesAllClubsOf`) - roster rows in deleted
   Clubs, inactive rows, a player with no roster (refused: they must be visible), races between a merge and a game
   insert (the insert's roster guard), merges of linked players. Since 2026-12-09: "owns every Club of both"
   (`ownsAllClubsOf`, re-checked in the journal's own INSERT with the linked-player rule), the un-merge's guards (a second
   un-merge at once, the kept player's details changed since they were read, a later merge), what an un-merge gives back
   when rosters, names or contact details changed in between, and the aliases' chain.
6. **Imports**: the parser against hostile backups (prototype keys, huge names, deep JSON - the shape check runs first,
   the parser copies named fields only), the staged-bytes accounting and the global storage cap, someone else's import
   ids, retries after partial merges, the mapping (`playerId` must be visible or the automatic match).
7. **Super managers**: the naming answer and timing for an address with/without an account, the reset-proof rule for
   named ones, "never the last" under concurrent removals, an ADMIN_EMAILS address removed from the setting (its row
   stops counting), the bootstrap insert on GETs.
8. **Hand-overs**: accept racing removal / leave / a second offer / the owner's deletion (the owner guard), the
   allowance check inside the acceptance.
9. **Storage**: the game size estimate vs real D1 pages (measured on SQLite only), the 100,000-games cap with many Clubs
   per account (`SPACES_PER_USER` × 100,000 × ~1.3 KB), staged imports.
