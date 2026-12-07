# Security review: Clubs part 2 backend (players across Clubs, games, one rating, imports, super managers) - red team, 2026-12-07

The fourth red-team pass, on the merged Clubs part 2 backend (`89938f7`: `77c5675` + `39df8db`): serial numbers, one
player across Clubs and the automatic email-and-phone match, rosters, sessions, structured games, the one rating and
its replay, the Club Leaderboard, histories and head-to-head, merges, imports of local backups, super managers in the
database, hand-overs. Read against [docs/clubs-api.md](clubs-api.md) and [docs/clubs-design.md](clubs-design.md).
Every attack ran against **local instances only**: the app in-process over temporary SQLite (the Node backend's
adapter), and workerd with a local D1 through `npm run test:workers`'s setup on ports 5450-5457. Nothing was sent to
poolmastercounter.com or Cloudflare; ports 4173/4174 were never touched. Nothing was deployed or pushed.

The earlier passes - [backend 2026-12-06](security-review-2026-12-06-spaces.md),
[client 2026-12-06](security-review-2026-12-06-client.md), [joining Clubs 2026-12-07](security-review-2026-12-07-clubs-join.md)
- were re-checked on the new routes; none of their protections regressed (see "What held up").

## In short, for the owner

Nothing here is live yet. Before it is:

1. **A stranger could read anyone's whole history** (finding 1, high - the builder had flagged it). Anyone who made a
   free Club and knew a person's email **and** phone could add them (the automatic match) and, as "a manager of one
   of their Clubs", see every game they ever played in every Club: the other Clubs' names and serials, the opponents,
   even the nickname another Club gave them. **Decided for you while you slept, the safe way**: only the player
   themselves and super managers see every Club; a Club's owner and managers see the player's games only in their
   own Clubs. You can widen it again (options at the end).
2. **The storage counter undercounted big games by half** (finding 2, medium). Long names in Chinese or emoji, and
   big details, took up to 2.1 times what was counted - the same mistake the first review fixed for documents: the
   8 GiB cap would no longer keep the database under Cloudflare's 10 GB, and a full database stops sign-in too.
   Measured on SQLite and on a local D1; now counted honestly.
3. **One account could fill the whole database with games** (finding 3, medium). A Club could hold 100,000 games with
   no limit on their size, and one person can own 20 Clubs. Now a Club's games have the same room as its documents
   (`SPACE_QUOTA_BYTES`, 50 MiB - about 40,000 ordinary games), so the first review's "a few accounts per 8 GiB" holds.
4. **The rating replay was cheap to keep busy** (findings 4 and 5, medium). One game recorded 29 days late, between
   two made-up players, made the server re-read every game of every Club played since - and repeated, it could keep
   everyone's new ratings "pending". A replay that lost to a concurrent change also re-read its whole budget up to six
   times in one request. Now the replay follows only the players whose ratings can change, and one request never
   reads more than its budget.
5. **Smaller ones, fixed** (findings 6-9, low): a backup's player called `__proto__` or a game labelled `toString`
   stored nonsense ("{}") as a game type and a score; a Club's name for a player leaked to other Clubs through
   "display names"; a manager could change a shared player's contact details while the player's other Club waited for
   its purge (and then sign in as "the player"); a retried import merge trusted a kept mapping without checking it.
6. **Your decisions** (end): keep or widen point 1; the automatic match still says whether an email+phone pair is a
   player, and lets a stranger's Club move that person's one rating with made-up games.

| # | Severity | What | Status |
|---|---|---|---|
| 1 | High | The automatic match gives a stranger a player's whole history in every Club | **Fixed** (decision 4 narrowed - the main session's call) |
| 2 | Medium | Games and staged imports counted at up to half their size on disk: the 8 GiB cap no longer protects D1's 10 GB (regression of 2026-12-06 finding 4) | Fixed |
| 3 | Medium | No byte limit on a Club's games: one account could fill the database at the recording rate | Fixed |
| 4 | Medium | One late game (or an old backup) makes the rating replay read every game of every Club since; repeated, ratings stay pending | Fixed |
| 5 | Medium | A replay losing to concurrent changes re-reads its whole budget up to 6 times per request | Fixed |
| 6 | Low | Backup names `__proto__` / `constructor`, labels `toString`: game type and score read off `Object.prototype` | Fixed |
| 7 | Low | Another Club's name for a player shown to other Clubs (summary, head-to-head, candidates, import suggestions, import name match) | Fixed |
| 8 | Low | "Manages every Club of the player" skipped deleted Clubs awaiting purge: contact change, account link, merge | Fixed |
| 9 | Low | A retried import merge reused a kept mapping without checking the uploader may still choose that player | Fixed |
| - | Info | The automatic match as an oracle; one rating everywhere; ratings moved by strangers' Clubs; capacity | **Your decisions** / residual |

## Scope and method

- **Read**: `accounts/src/clubs.ts`, `club-store.ts`, `club-ratings.ts`, `club-import.ts`, `club-validate.ts`,
  `super-managers.ts`, the Clubs part 2 diff of `spaces.ts`, `space-store.ts`, `app.ts`, `rate-limit.ts`,
  `validate.ts`, `worker.ts`, `node/server.ts`, `migrations/0006_clubs.sql`, `js/lib/rating.js`; the contract, the
  design and the three earlier reviews.
- **Scripted attacks** (in the harness, fake clock, rate limits lifted where volume was the point): an IDOR/BOLA
  sweep of every new route with another Club's and another user's ids, a merged player's old id, a voided game, an
  unknown id (45 cases, each answer compared byte for byte with the unknown id's); the automatic match and the
  candidates with existing, half-matching and absent pairs, case/space/format/Unicode variants (Turkish İ,
  fullwidth digits), with 300 players elsewhere, answers and timings; super managers named for existing, unconfirmed
  and absent addresses (answers and timings), three concurrent removals, a named account without the reset proof,
  the last one removing itself; hand-over acceptance racing removal; hostile backups (prototype keys, impossible
  times, 4 MiB batches, 80-character emoji names, 16 against 16); the replay's cost with 12,000 games in a month and
  a game 29.5 days late, and under a constant stream of concurrent epoch bumps; games' real size by page growth in
  SQLite and in a **local D1** (wrangler dev, the persisted D1 file); the replay fuzzed against a full replay from
  nothing.
- **Fix verification**: every new regression test was run against the original sources (all 10 failed) and with the
  fixes (all pass). `npm test`: 449 (440 before), `npx tsc --noEmit` clean, `npm run test:workers` (smoke + rating
  test on workerd with a local D1) passes. The replay rewrite was fuzzed on top: 38 random worlds of 400-700
  operations each (late games, free-for-alls, teams, Rotating Teams, voids, Clubs deleted and restored, merges, tiny
  budgets, work left to pile up; 14 to 120 players, so both ways of walking and the switch between them), checked
  equal to replaying every counted game with `js/lib/rating.js` at every checkpoint.

## Findings

### 1. High - the automatic match gives a stranger a player's whole history in every Club

**Where**: `historyScope()` in `accounts/src/club-store.ts` (decision 4 as built: "the managers of a Club where the
player is on the active roster see the player's games in every Club"), combined with `POST /spaces/:id/players`'s
automatic match (`fullContactMatch`: the same email AND phone as a player anywhere).

**Repro** (harness): Bill's Club has "Victor "Big V" Smith" (victor@example.com, +15550001111) with games against
Olga. Eve signs up, makes a free Club and posts `{ name: 'V', email: 'VICTOR@example.com ', phone: '+1 (555) 000-1111' }`:

```
auto add -> 200 auto (the same player id as Bill's Victor)
GET /players/:id -> scope "all", name "Victor \"Big V\" Smith", clubs [Bill's Club C-000001, Eve Club C-000002]
GET /players/:id/history -> both of Bill's games, with "Bill's Club", its serial and the opponent "Olga"
GET /players/:id/head-to-head/:olga -> {"games":2,"wins":1,"losses":1}
```

**Fix** (the decision the main session made while the owner slept): `historyScope` now gives `'all'` only to the
player themselves (the linked account) and super managers. Everyone else - owners and managers included - gets the
live Clubs they are a member of (any role) where the player is or was on the roster. History, head-to-head, the
summary's `clubs` and the merge's answer all go through it. After the fix the same run answers `scope "clubs"`, name
"V", clubs [Eve Club], no games of Bill's, head-to-head 0. The contract and decision 4 in the design are updated,
with a dated note for the pages being built.

**Tests**: `test/clubs.test.ts` - "an automatic match is no door to other Clubs …" (no other Club's name, serial, id,
games, opponents or naming anywhere in summary, history, head-to-head or candidates) and the rewritten "the player
(their account linked from its side) and super managers see every Club; a Club's managers only their own Clubs";
`test/club-permissions.test.ts` - "a manager of one Club sees the games of its roster's players in the Clubs they
manage or belong to …".

### 2. Medium - games and staged imports counted at up to half their size (regression of 2026-12-06 finding 4)

**Where**: `gameSize()` in `club-store.ts`; the staged bytes in `stageBatch()` (`club-import.ts`).

**What**: a game counted `640 + 320 × players + details.length + label.length × 2`: the players' **names** (stored in
every `game_players` row, up to 80 characters - 320 bytes in emoji) weren't counted at all, and the rest was counted
in UTF-16 units, not bytes. Staged imports counted their JSON in UTF-16 units too. The global cap (8 GiB counted) is
what keeps D1 under its 10 GB, and a full D1 stops every write, sign-in included.

**Repro** (page growth per game; `PRAGMA page_count × page_size`):

| Game | On disk (SQLite) | Counted before | Counted now | On local D1 | Counted now |
|---|---|---|---|---|---|
| 1 v 1, short names | 1,065 | 1,292 | 1,308 | 1,081 | 1,308 |
| 1 v 1, 80-char CJK names and label | 1,768 | 1,440 (0.81×) | 2,466 | - | - |
| 16 v 16, 80-char CJK names | 16,794 | 11,040 (0.66×) | 22,506 | - | - |
| 16 v 16, 80-char emoji names, label, details | 25,914 | 12,216 (**0.47×**) | 30,266 | 24,030 | 28,962 |
| 1 v 1 with ~1.4-2 KB of details | 4,915 | 3,271 (0.67×) | 5,260 | 2,847 | 3,956 |

(The last row is worst in SQLite because a 3 KB row leaves most of its 4 KB page empty.) A batch of emoji names
counted half its bytes as staged.

**Fix**: `gameSize` counts UTF-8 bytes: each player's name × 1.5, the games row's text (label, details, client id,
race id, game type) × 2, the client id once more for its index. Staged bytes count `data` and names in UTF-8 (a name
three times: the row, and its key in the row and the index). Counted ÷ on disk is now 1.07-1.39 in every case above,
1.21-1.39 on local D1.

**Tests**: `test/clubs.test.ts` - "16 against 16 with 80-character emoji names, an emoji label and big details:
counted at least what the pages grow by"; `test/club-imports.test.ts` - "staged bytes are UTF-8 bytes".

### 3. Medium - no byte limit on a Club's games

**Where**: `insertGames()` (only `MAX_GAMES_PER_CLUB` = 100,000, a count) - games weren't part of any per-Club quota.

**What**: the first review's capacity model was "a Club holds `SPACE_QUOTA_BYTES` (50 MiB), a person owns 20, so it
takes several accounts to fill 8 GiB". Games broke it: 100,000 games × up to ~26 KB each = 2.6 GB per Club, 20 Clubs
per account; at the recording limit (300 games / 10 min) one account adds ~1.1 GB a day of real disk - the whole
database in about a week, or a day with a handful of accounts. Then every Club's writes answer "the database is full".

**Fix**: a Club's games may take `SPACE_QUOTA_BYTES` (as counted by `gameSize`), besides its documents - checked in the
insert statement itself. Past it: `413 quota_exceeded` with `{ quotaBytes, gamesBytes, adding }`, nothing stored
(an import's merge stops part way and can be retried). The space view shows `gamesBytes`. Per account that's at most
20 × (50 + 50) MiB.

**Test**: `test/clubs.test.ts` - "a Club's games have SPACE_QUOTA_BYTES of room besides its documents: then 413
quota_exceeded, nothing stored".

### 4. Medium - one late game makes the replay read every game of every Club since

**Where**: `walk()` in `club-ratings.ts` - it read **every** counted game from the earliest change, whoever played it.

**What**: a game's moves can only change if one of its players' state changed. But the walk read the whole database
from that point, and a player whose stored rows were empty stayed "affected" to the very end - so even a game
between two fresh made-up players, 29 days late, walked a month of everyone's games. Repro: 12,000 games in a month;
Eve records one game 29.5 days late in her own Club → `ratingsPending: true`, 44 statements, and two more 5,000-game
walks before it settles. Each game recorded by anyone afterwards pays a 5,000-game walk; an attacker repeating it
faster than the walks finish keeps every new game's rating "pending" (and an old backup imported into a new Club does
the same from its first date - year 2000 if it says so).

**Fix**: the walk follows the **frontier** - the players whose stored moves may be wrong (the affected, the dirty ones
not reached yet), kept until the pass ends - and fetches only their games and games not worked out yet (indexes
`game_players_player`, `game_players_unrated`). Everyone else's state at a game is read from their own row there
(`rating_before`, `games_before`), or from their last worked-out game when the row is new. A player joining the
frontier mid-page makes it fetch again from that game. Over 64 players (a real cascade, a Club deleted) - or after 32
fetches again - it reads every game in order as before. Same repro after the fix: `ratingsPending: false`,
29 statements, nothing left. Correctness: the existing tests plus the fuzzing described above.

**Test**: `test/club-ratings.test.ts` - "a game recorded 29 days late among players nobody else played costs their own
games, not a month of the whole database" (1,500 games in a month; the late game reads at most 10).

### 5. Medium - a replay losing to concurrent changes re-reads its whole budget up to six times

**Where**: `settleRatings()` - a pass whose write is refused (the ratings epoch moved: someone recorded a game
meanwhile) didn't count toward the budget, so the next of `MAX_ROUNDS` (6) passes read a whole budget again.

**What**: under a steady stream of recorded games, one request could read 6 × 20,000 games (~1,000 D1 queries - a
Worker's allowance per request) and write nothing. Repro: a void, then a settle with every write losing: 6 rounds,
176 statements at a 5,000 budget; 2,884 games read for a budget of 600.

**Fix**: every game read counts toward the call's budget, lost passes included (≤ budget + one page).

**Test**: `test/club-ratings.test.ts` - "a replay that keeps losing to concurrent changes reads at most its budget per
call".

### 6. Low - prototype names and labels in a backup

**Where**: `parseImportBatch()` / `preparedFromStaged()` (`club-import.ts`), the game weight lookups (`clubs.ts`):
plain-object lookups keyed by a backup's text (`GAME_TYPE_BY_LABEL[label]`, `scores[nameKey]`,
`GAME_TYPE_UNITS[type]`).

**Repro**: a backup game labelled `__proto__` won by a player called `__proto__` was stored with `game_type` = the text
`"{}"` and that player's `score` = `"{}"` (`typeof` text in SQLite; the API answered `gameType: "{}"`, `score: "{}"`);
`constructor` / `toString` read functions (dropped). A real score of a player called `__proto__` vanished into the
object's prototype.

**Fix**: `own()` (an own-property lookup) for those tables; scores built with `Object.fromEntries`. Not prototype
pollution (nothing global changed), but wrong types in answers the pages read.

**Test**: `test/club-imports.test.ts` - "players called "__proto__" or "constructor" and labels like "toString" are
plain names …".

### 7. Low - another Club's name for a player shown to other Clubs

**Where**: `players.display_name` (the name a player was first added under - possibly by another Club) answered in the
player summary's `name`, head-to-head's `player.name`, the candidates' `name`, the import candidates' `name`, and used
for an import's name match (`nameKey(display_name)`: guessing names in a backup told you another Club's naming).

**Fix**: for anyone who sees only their own Clubs, the name is the player's name **in the caller's own Club**; an
import's name match compares only names on the uploader's rosters. Super managers and the player still see
`display_name`. Covered by finding 1's test (the nickname "Two Racks" never appears).

### 8. Low - a deleted Club awaiting purge didn't count in "manages every Club of the player"

**Where**: `managesAllClubsOf()` (contact changes and merges) joined only live Clubs.

**What**: Victor plays at Joe's and at Eve's (she added him with his email and phone). While Joe's is deleted (30 days
before its purge, restorable), Eve "manages every Club" Victor is in: she could set his address to her own, sign in
(`GET /players/me` links a player whose address is the account's confirmed one) and become "the player" - who sees
every Club, Joe's included once restored - or merge him with a player of hers.

**Fix**: every Club the player is on counts, deleted ones included; at least one must be live.

**Test**: `test/clubs.test.ts` - "a manager of their only live Club can't change their contact details, nor merge
them, while the deleted one can still come back".

### 9. Low - a retried import merge trusted its kept mapping

**Where**: `POST /imports/:id/merge` - a player mapped `new` reused `import_players.mapped_player_id` from an earlier
attempt without checking it. A merge of players in between moves those mappings along (`mergePlayers`), so the kept
id could become a player of Clubs the uploader doesn't manage - who would then join the uploader's roster without
email or phone.

**Fix**: reused only while the uploader may still choose that player (one they see, or the automatic match); else a
new one is made.

**Test**: `test/club-imports.test.ts` - "a retried merge reuses an earlier attempt's new player only while the
uploader may still choose them …".

## What held up

- **IDOR / BOLA**: all 45 cases - another Club's roster, sessions, games (voided too), Leaderboard, hand-overs, another
  user's import, a merged player's old id, another Club's players through my own Club (update, add by id, record a
  game, a session id) - answer exactly what an unknown id answers (404 / the same 400 field and message). Players can't
  be recorded in a Club whose roster they aren't on; a voided game is 404 for a player.
- **Candidates**: only players on the caller's own managed rosters; an address or phone known elsewhere answers
  `{ candidates: [] }` like one known nowhere (medians 0.083 ms vs 0.079 ms over 200 tries: no usable timing).
- **The dedup answer**: a game already stored in another Club answers `{ game: null, duplicate: true }` - no id, name,
  serial or timing difference; finding it needs the exact millisecond and the exact players.
- **Matching rules**: email-only, phone-only and half matches never link automatically; case and spaces fold; `+1 …`
  and `1 …` are different numbers (as documented); Turkish İ and fullwidth digits don't collide (refused or different).
- **Super managers**: naming answers the same `202` for a confirmed account, an absent address and an existing super
  manager (0.1-0.5 ms either way); three concurrent removals of each other leave one; the last can't remove itself;
  a named account without its reset proof gets `403` on `/admin` and `superManager: false`; ADMIN_EMAILS rows can't be
  removed through the API.
- **Hand-overs**: acceptance racing the target's removal fails cleanly with exactly one owner left; the offer is dead
  after removal, expiry, cancellation or decline.
- **Merges racing inserts**: the insert's roster guard and the `game_players` primary key end the batch either way.
- **Ground rules of the earlier reviews** on `/players` and `/imports`: foreign Origin `403`, non-JSON `415`, unknown
  fields `400` naming the field (roles, ids, `source`, `uploadedBy`, `force` refused), body limits (an import batch
  over 1 MiB → `413`), reads rate-limited with the other reads, writes with the management limits, `/admin/*` with its
  own; JSON shapes checked before parsing (depth 16, 200,000 containers).
- **Audit rows**: player ids only, never a name, address or phone; cross-Club events (`players_merged`, super
  managers) have no Club and are visible to super managers only.

## Residual risks and recommendations

### For the owner to decide

1. **Decision 4, narrowed** (finding 1). Now: the player and super managers see every Club; everyone else their own
   Clubs. Ways to widen it, from the safest: (a) as now; (b) a Club's managers also see the player's games in Clubs
   where **the player's own account is a member** (the player chose to be there - a stranger's Club where they were
   only auto-added wouldn't count); (c) with the player's consent (a switch on their account page); (d) back to "every
   Club" for managers - not recommended while the automatic match exists. It's one function (`historyScope`).
2. **The automatic match still answers a question** (by design, decision 1). Adding with an email and a phone answers
   `200 matched: "auto"` (with the player's id, `rating` and `ratingGames`) instead of `201 new` when that pair is a
   player; an import's suggestions say the same (`automatic.visible: false`) for up to **2,000 pairs a day per account
   (6,000 per IP)** - so a leaked list of emails with phones can be checked against the database at that rate, and
   each match learns how many games that person has played in all. Options: lower the import allowance to the add
   route's 200; or let invisible automatic matches act only at the merge, without telling the uploader beforehand.
3. **One rating everywhere can be moved by a stranger's Club** (decisions 1 + 2). Once someone has put a player on
   their roster (the automatic match), the made-up games they record move that player's one rating - up to ~72 points
   a game, 300 games every 10 minutes - and it shows in the player's real Clubs' Leaderboards. A void undoes it, but
   only the stranger can void their Club's games (or a super manager). Options: count toward the one rating only the
   games of Clubs the player's account belongs to (or has accepted); a super-manager tool to discount a Club; an alert
   on large swings.
4. **Capacity** (as in the first review, numbers updated): per account now up to 20 Clubs × (50 MiB of documents +
   50 MiB of games) = 2 GiB counted; 8 GiB is four such accounts. Lowering `SPACES_PER_USER`, a Cloudflare alert on
   the D1 size, and approved accounts for Club creation remain the suggestions. Note that `SPACE_QUOTA_BYTES` now sizes
   both rooms: raise it and Clubs hold more games and more documents.

### Smaller, not fixed

- **The one rating says a little about other Clubs**: `ratingGames` counts games everywhere, and a history's
  `rating.before/after` jumps between two visible games when the player played elsewhere. Inherent to decision 2.
- **Contact details are the player's, not a Club's**: a manager of any of the player's Clubs sees the current ones,
  including a change a super manager made later (other managers can't change them unless they manage every Club).
- **An auto-added roster place blocks the real Club's managers**: they no longer "manage every Club" of the player, so
  contact changes and merges need a super manager. A nuisance, audited (`club_player_added` `auto`).
- **The first Club to store a game owns it**: the same millisecond and players recorded in another Club later answer
  `game: null`. Pre-empting someone needs their exact millisecond; an import of someone else's backup could.
- **Very large crafted imports** may hit D1's 2 MB string limit in one merge page (1,000 games of 16 v 16 with long
  names): only that uploader's import fails (discard and upload smaller). Not reproduced on real D1.
- **A real cascade** (an old backup whose players played everyone) still reads in order within the budget and can
  leave `ratingsPending: true` for a few calls; the frontier walk only removes the attacker-made cases.
- **Games up to a day ahead** count at once (the device clock slack).

## Deploy and contract

- **Deploy steps don't change**: no new migration (still `0006_clubs.sql` first, then the Worker), no new setting.
- **Contract changes** (all in [docs/clubs-api.md](clubs-api.md), dated note at the top): owners and managers get
  `scope: "clubs"` and only their own Clubs' games in a player's summary, history and head-to-head; scoped `name`s
  (the caller's Club's name for the player, maybe `null`); candidates' and import candidates' `name` from the caller's
  own Clubs and import name matches on those rosters only; the merge answers the player as the caller may see them;
  `413 quota_exceeded` (`quotaBytes`, `gamesBytes`, `adding`) from `POST /spaces/:id/games` and an import's merge; the
  space view's new `gamesBytes`; the honest size formula; the replay's description.
- **Test-only**: `test/workers-smoke.ts` takes `WORKERS_SMOKE_PORT` (default 4932, as before) so a second run can use
  other ports, like `RATING_WORKER_PORT` already did.
