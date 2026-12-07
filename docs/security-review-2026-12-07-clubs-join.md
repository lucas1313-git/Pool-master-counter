# Security review: joining Clubs, invitation requests, invitations that join by themselves, the phone number - red team, 2026-12-07

The third red-team pass, on what the merge `f625d1b` ("Clubs: join right away…", branch commit `e9e8573`)
added to the accounts backend and its pages: joining with the invite code at once, "request an invitation"
from a manager by email, email invitations that become memberships by themselves (and ➕ players from a
Club's contacts), the phone number at sign-up, and the word "Club". Every attack ran against **local
instances only**: the Node backend (ports 5101, 5120-5129) and workerd with a local D1 (ports 5110-5113).
Nothing was sent to poolmastercounter.com or Cloudflare; ports 4173/4174 were never touched.

The earlier passes: [the backend, 2026-12-06](security-review-2026-12-06-spaces.md) and
[the client side, 2026-12-06](security-review-2026-12-06-client.md). None of their fixes regressed.

## In short, for the owner

Nothing here is live yet (Clubs aren't deployed). Before they are:

1. **Removing someone didn't keep them out** (finding 1, medium). A removed player or manager still knows
   the invite code, and since joining with it is immediate, they were back in one click - while the Remove
   dialog says "They lose access at once". Now the code they knew answers "No Club has this invite code"
   to them until the code is made new; a manager can still let them back in (a new code, an invitation, or
   adding their emailed request).
2. **On Cloudflare's database, leaving or being removed failed for anyone with a scoreboard name**
   (finding 5, medium). Players added from the contacts or by an emailed request always have one. They were
   out, but the page said "Something changed in the meantime", and the record that they left was never
   written - so the next invitation pulled them straight back in without a click, breaking the promise
   that leaving stops it. Only Cloudflare's database counts this way; the tests on a computer couldn't see
   it. Fixed, and the computer's database now counts the same way so the tests catch it.
3. **Two quieter ways back in after a removal** (findings 2 and 3, low): an invitation already waiting for
   the removed person, and the invitations a removed (or demoted, or departed) manager had sent - say to a
   second address of their own, under a real player's name, which would still work after you made a new
   code. Both are now closed when the person stops being a member or a manager.
4. **The "asks to join" email carried the requester's address** (finding 4, low). An address is text its
   owner chooses (`refund-of-499.call-1-800-555-0199@billing-desk.example`), sent from
   no-reply@poolmastercounter.com to any Club manager - the same problem the first review fixed for names.
   The email now says only "Someone asks…"; the page the link opens shows who.
5. **Your decisions** (end of this report): Club members can now be added without their click, which also
   lets someone hand a Club over to a stranger (who then can't leave it, and whose own Club allowance it
   uses up); and a leaked invite code is a key to the Club's games until you make a new one.

| # | Severity | What | Status |
|---|---|---|---|
| 1 | Medium | A removed member walks back in with the invite code they already know | Fixed |
| 5 | Medium | On D1, removing or leaving as a member with a roster name answers 409 after it happened, and skips the audit row the "left" rule reads: the next invitation pulls them back in by itself | Fixed (pre-existing count, new consequence) |
| 2 | Low | An invitation already waiting for a removed member brings them back (by itself, or by Accept) | Fixed |
| 3 | Low | A removed, demoted or departed manager's invitations keep working - by themselves, under the roster name they chose | Fixed |
| 4 | Low | The invitation request's email carries the requester's address: attacker-chosen text from our domain | Fixed |
| 6 | Low (design) | Memberships without a click: hand a Club over to a stranger, fill their Club allowance and memberships | **Your decision** |
| - | Info | Two smaller observations | See "Residual risks" |

## Scope and method

- **Read**: `git show f625d1b --stat`, the branch's diff (`e9e8573`), `accounts/src/app.ts`, `spaces.ts`,
  `space-store.ts`, `store.ts`, `validate.ts`, `rate-limit.ts`, `email.ts`, `node/*`, migrations `0004` and
  `0005`, against `docs/sessions-api.md`, `docs/accounts.md` and both earlier reviews; on the client,
  `manage.html` (the token handling and every new list), `js/spaces-client.js`, the ☁️ panel in `js/app.js`,
  `js/cloud-sync.js`, `signup.html`, `account.html`, `admin.html`, `js/account-client.js`, `js/analytics.js`,
  the `_headers` writer.
- **Logic attacks** in the test harness (in-memory SQLite, fake clock): every new route with other users'
  tokens, request ids and space ids; removal, leaving, demotion and hand-over against the code, invitations,
  invitation requests and roster names; e-mail variants; the phone validator.
- **Over HTTP**, a cookie-keeping client against the real Node server (`--static` the repo, dev outbox, a
  temp SQLite file, `--admin-emails`, `--trust-proxy x-forwarded-for` so one script could be many IPs) and
  against workerd + local D1 (`wrangler dev`, the smoke test's set-up): races, timing, the D1 behaviour.
- **Timing**, measured: 900 invitation requests on Node, interleaved for a manager's address, an account
  that manages nothing, and nobody's - the answer's own time and that of a request sent right after.
- **Races**, fired in parallel on Node and on workerd/D1: accept into two Clubs + accept again + decline +
  the requester's cancel, all at once on one token (20 rounds Node, 10 workerd); a manager's accept against
  their demotion (20 + 12 rounds).
- **Fixes**: each finding has a minimal fix and a regression test, checked to **fail with only that fix
  undone** (a copy of `accounts/` per finding, its fix reverted: every one failed). Then everything green
  (numbers under "Tests").

## Findings

### 1. Medium - a removed member walks back in with the invite code they already know

**Where**: `POST /spaces/join` → `joinWithCode()` in `src/space-store.ts`.

**What**: the owner or a manager removes someone (wrecking scores, harassing players). That person knows
the invite code - everyone who joined with it does. Before 2026-12-07 the code only let them *ask* again,
and a manager had to approve; the first review closed their old pending requests for exactly this reason
(its finding 6). Now the code lets them in at once: the removal is undone in one click, as a player with
read access to the Club's games, and with `as: "manager"` they also re-file a manager request. The dialog
says "Remove X from this Club? They lose access at once."; the only real way to keep them out was to make a
new code and hand it to every other player again - which nothing told the manager.

**Repro**: `world()`; owner removes the player (204); the player posts `/spaces/join { inviteCode }` →
`200`, role `player` again (`A1` in the attack script); the removed manager the same, `202` with a fresh
manager request (`A2`).

**Fix**: the insert in `joinWithCode` also requires that the person wasn't removed from that Club since its
code was last made - read from the audit trail by event order: a `member_removed` row for them newer than
the last `invite_code_regenerated`, with no `invite_accepted` / `invite_request_accepted` / `request_approved`
for them after it. The answer is the same `404` as a wrong code (nothing new is revealed, no new words on the
pages). A new code (whoever the manager gives it to), an invitation, or the manager adding their emailed
request lets them in again; once back that way, the old removal no longer counts (they may leave and come
back with the code like anyone). Someone who *left* is not affected.

**Tests**: `test/spaces-join.test.ts` - "a member removed from a Club can't walk back in with the code they
know…" (player and manager, by a manager and by the site manager; a leaver and a newcomer still get in; a
new code works) and "a manager letting them back in afterwards counts…"; the first review's test in
`test/spaces.test.ts` now expects `404` with the old code, `200` with a new one; the Workers smoke test checks
it on D1.

### 5. Medium - on D1, removing or leaving as a member with a roster name answers 409 - after it happened

**Where**: `removeMember()`, `leaveSpace()` and the purge in `cleanupSpaces()` (`src/space-store.ts`);
`src/node/sqlite.ts`.

**What**: deleting a member also deletes their roster link (`space_player_links` has a foreign key with
`ON DELETE CASCADE`). D1 counts that row in the statement's `meta.changes`; node:sqlite doesn't. The code
wanted exactly 1, so on Workers a linked member's removal or departure **went through** (the batch
committed) **but answered `409 conflict`** - "Something changed in the meantime" - and the route stopped
before writing its audit row. That row is what the new "someone who left isn't pulled back in" rule reads
(`invitesToJoin`), and what finding 1's fix reads. Players added from the contacts or by an emailed
request are always linked, so on production this was the normal case: leave, see an error, and the next
invitation joins you again without a click. (The purge's `space_purged` event was skipped the same way.)
The count itself predates this merge; the merge made linked members the norm and made the audit row matter.

**Repro** on workerd + local D1 (`d1leave.mjs`): invited with a name → in by itself, linked → leave →
`409`, not a member any more, events `player_linked, invite_accepted, invite_created, space_created` (no
`member_left`) → a new invitation → **member again by itself**. The same on Node: `204`, `member_left`
recorded, the new invitation waits. Removal: unlinked `204`, linked `409` on D1 only.

**Fix**: "at least 1" instead of "exactly 1" for these deletes (one member row at most matches the key;
cascades only add). And the Node adapter now counts changes the way D1 does (SQLite's `total_changes()`
before and after each statement), so the unit tests run what Workers runs - with it, two existing tests
("removing a member removes their link and their access", "is purged 30 days after deletion") failed on the
old code.

**Tests**: `test/spaces-join.test.ts` - "a member linked to a roster name leaves or is removed like anyone
(204), on record…" (and that a delete taking a link with it counts 2, as on D1); the two existing tests
above; the Workers smoke test removes a linked member (it answered `409` before the fix).

### 2. Low - an invitation already waiting for a removed member brings them back

**Where**: `removeMember()`; `invitesToJoin()` / `acceptInvite()`.

**What**: invitations now become memberships by themselves at sign-in or at the next list of Clubs. One
that was waiting for the person when they were removed - sent a moment before by another manager, or
waiting since they had once left and come back with the code - brought them straight back (by itself, or
with Accept on `/manage`). The same back door the first review closed for pending *requests*.

**Repro**: a manager invites the player's address; the owner removes the player; the player's next
`GET /spaces` → a member again (`E1`). Left once, back with the code, invited, removed → Accept → `200` (`E2`).

**Fix**: removing someone revokes the invitations waiting for their address in that Club, in the removal's
own transaction and only if they're really no longer a member (a refused removal revokes nothing). An
invitation made *after* the removal is the manager's new choice and works.

**Test**: `test/spaces-join.test.ts` - "removing a member closes the invitations waiting for their address
there…" (by itself and by hand; a refused removal at the store closes nothing; other addresses untouched).

### 3. Low - a former manager's invitations keep working, by themselves and by name

**Where**: `removeMember()`, `setMemberRole()`, `leaveSpace()`.

**What**: a manager about to be removed invites a second address of their own, under a real player's roster
name that nobody has linked yet ("Luc"). The owner removes them and, doing everything right, makes a new
code. The pending invitation still works: the second account signs in and is in by itself, shown as "Luc".
Invitations used to need a click and carried no name; a rogue manager's leftovers now join automatically
under an identity they picked.

**Repro**: `B4` - the manager invites `sock@` with `playerName: "Luc"`, is removed; `sock@` signs up →
player, linked to "Luc".

**Fix**: an invitation only works while whoever sent it still owns or manages the Club: when someone is
removed, made a player or leaves, the invitations they sent there and that still wait are revoked (same
transaction). A hand-over leaves the old owner a manager, so theirs go on; the owner's own invitations and a
site manager's are untouched.

**Test**: `test/spaces-join.test.ts` - "a manager removed, made a player or leaving: the invitations they
sent there stop; the owner's stay" (and the hand-over case); the smoke test demotes a manager on D1.

### 4. Low - the invitation request's email carried the requester's address

**Where**: `inviteRequestEmail()` in `src/email.ts`.

**What**: "x asks you to add them as a player to one of your Pool Master Counter Clubs", where x is the
requester's confirmed address. An address is text its owner picks - up to 254 characters, look-alike
domains included - and confirming it takes only a mailbox there (a catch-all domain gives any). Anyone with
an account could have `refund-of-499.call-1-800-555-0199@billing-desk.example asks you to…` sent, signed by
our domain, to any Club manager (10 a day per address). With finding 6 anyone can be made a manager, so to
anyone with an account. The first review removed typed names from our emails for this reason; this was
the one exception left.

**Fix**: the email says "Someone asks you to add them…"; who it is, and the name they asked for, are on the
page the link opens, after signing in (as the manager-request notice already does).

**Test**: `test/spaces-join.test.ts` - "the email: a one-time link to /manage - never who asks, the player
name or a Club name" (an address like the one above isn't in the subject, text or HTML; the page has it);
`tests/probe_manage_pages.js` checks the same in the real flow.

### 6. Low (design) - memberships without a click, and what they open

**Not changed - your decision.** Invitations becoming memberships by themselves is what you asked for
("add directly players from the contact list"). It also means any Club owner or manager can put any account
whose address they know into a Club without that person doing anything. Measured (`E4`, `B1`):

- One account made 10 Clubs and invited a victim to each; at the victim's next sign-in they were in all 10,
  and the attacker **handed every one over** to them and left. The victim now owns 10 Clubs they never
  chose, can't leave them ("hand it over first"), gets their manager-request emails, and each counts against
  their own allowance of 20 Clubs. With 20, they can't start a Club of their own - and deleting them doesn't
  help for 30 days (deleted Clubs count until purged).
- A manager invitation makes them a manager by itself (an existing player too), which also makes their
  address one that invitation requests reach.
- 200 such Clubs (a few accounts) fill their 200 memberships; they'd have to leave each one.
- A Club named to look like their own sits in their ☁️ list, a "Use on this device" away from replacing their
  local data with someone else's (the client review's "Vic switches to Mal's session").

Each is griefing, visible to the victim, and undoable (leave; hand back while the old owner is still in), but
none needed the victim's consent before. **Suggestions**, cheapest first: a hand-over waits for the new
owner's "Accept"; deleted Clubs count against whoever created them, not whoever was handed them; manager
invitations wait for a click (players still join by themselves).

## What held up

- **The request token**: 32 random bytes, only its SHA-256 stored, never in an answer, a log line or the audit
  trail; accepted only in a POST body. Another manager, a player, an outsider, the site manager and the
  requester all get the same `404` body as an unknown token for view, accept and decline; a token forwarded to
  another manager is useless. Single use: after accept, decline or cancel every route answers `404`. Expiry
  is checked in the same SQL as the decision. The request's id only lets its requester cancel it.
- **The accept transaction**: the addressed manager, their role in the chosen Club (owner or manager, not
  as site manager), liveness, pending and unexpired are all in the one `UPDATE`; a demoted manager can still
  *view* (they were the addressee) but accept answers `403`. Someone already in the Club keeps their role.
- **Races**: on one token, accept into Club A + accept into Club B + accept A again + decline + the
  requester's cancel, in parallel - exactly one wins every round (20 on Node, 10 on workerd/D1), the
  database always matches the answers, the requester is in at most one Club. A manager's accept racing their
  demotion: answers and database agreed in all 32 rounds (20 on Node, 12 on workerd; accepted 23 times,
  refused 9 - all of the refusals on workerd, where the two really overlap).
- **Timing** (Node, 300 per kind, interleaved): the answer's median 0.639 ms (a manager's address) / 0.651
  (an account that manages nothing) / 0.644 (nobody's), p10-p90 overlapping completely; a request sent right
  after: 0.142 / 0.160 / 0.138 ms - differences of tens of microseconds, in no consistent direction, and
  below network noise. The lookup and email really run after the answer (`setTimeout` turn on Node,
  `waitUntil` on Workers). The answer, the stored row and every limit are the same for all three.
- **Enumeration by limits**: every limit is counted before the answer, the same for every address; a refusal
  says nothing about the address. The per-address day (10) can be used up by four sock puppets - a nuisance,
  known and accepted.
- **Address variants**: case and spaces fold into one address (the pair limit held: the 4th of
  `x@`, `X@`, ` x@ `, `x@EXAMPLE.COM` → `429`). Plus tags, dots, full-width or look-alike letters make
  different addresses - they pass the limits but never reach the manager (the email goes only to an exact
  account address). A trailing dot in the domain is refused.
- **Join codes**: 100 random bits against 30 an hour per user, 100 per IP, 400 per IPv6 /48 - not guessable.
  `as: "manager"` grants a player membership plus a request the owner answers - nothing more.
- **Auto-join**: confirmed addresses only (sign-in needs it; a session of an unconfirmed address is ended;
  a reset confirms the address it proved). No route changes an account's address, so no email-change path
  exists. Leaving or declining stops it for that Club (now also on D1, finding 5).
- **Roster names**: an invitation's or a request's name never takes one another member has (case-folded as
  the database's unique index does); NFC variants and padding fold to the same name; invisible characters
  are refused.
- **The phone number**: ASCII digits only (Arabic-Indic, full-width digits, RTL marks, `;DROP`, 16 digits,
  over 40 characters refused), stored normalised; in no space answer, member list, invitation, request,
  activity, `/admin` list or audit row (searched for the digits); only `GET /me` (yourself) and the site
  manager's account lookup. Not in any email or log line. `/phone/change` needs a session, an allowed
  Origin (no Origin → `403`), refuses other fields and `__proto__` (`400`), 10 per 15 minutes.
- **The pages**: every new string (requester address, player names, Club names in the picker, contact names
  and addresses, email hints, the phone on `/admin` and `/account`) is drawn with `textContent` / `<bdi>`;
  the client review's hostile-name probes pass on the new screens. The emailed link's token is taken out of
  the address bar by the first script on `/manage`, before any stylesheet or script loads, kept only in that
  tab's `sessionStorage`, never put in `?next=`; `/manage` sends `Referrer-Policy: strict-origin`, refuses
  framing, and loads no analytics. `?next=` still refuses other sites, `//`, `/\`, control characters, the API
  and the account forms.
- **Ground rules on the new routes**: Origin checked on every POST; `415` for non-JSON on the spaces routes;
  16 KB body limit; unexpected fields and `__proto__` refused with `400`; `404` for anything not yours.

## Residual risks and recommendations

### For the owner to decide

1. **Memberships without a click** (finding 6): see its suggestions - the hand-over one matters most.
2. **A leaked invite code** is a key: anyone with it reads the Club's games (never its `private:` documents)
   until a new code is made. Removing someone no longer needs a new code (finding 1), but a code posted in a
   group chat does. Options: show on `/manage` when the code was made; let codes expire; or a per-Club choice
   "joining with the code needs my approval".
3. **The confirmation link is still a hand-over** (the first review's recommendation 3, more pressing now):
   the invitation email tells people to "create an account with this address and confirm it". Someone who
   pre-registered that address, with a password they know, gets it confirmed by a victim primed by that email,
   and is then joined to the Club as the victim, under their roster name. The confirmation page asking for the
   account's password (or signing in only the browser that signed up) ends it.

### Smaller observations (not changed)

- **The removal block reads the audit trail**: it lapses when those rows are deleted (after a year), and a
  join landing in the instant between a removal and its audit row could slip through. A new code is still
  the full stop.
- **Roster-name uniqueness folds ASCII letters only** (SQLite's `NOCASE`): "LÚC" can be linked while "Lúc"
  is taken. The app doesn't use these links yet; when Clubs' "one player across Clubs" arrives, keep a
  case-folded key computed in code.
- `GET /spaces` and `GET /spaces/invites` now change state (they join invitations). Not a CSRF risk - they
  only ever join invitations already addressed to the signed-in person's confirmed address - but worth knowing
  for caching or prefetching.
- The emailed link's first visit is in the browser's history before `/manage` cleans it; the token is single
  use and only works for the addressed manager, signed in. While unanswered it sits in that tab's
  `sessionStorage`, readable by any page of the site opened in that tab (the scoreboard loads Google Tag
  Manager).
- `space_invite_request_pairs` is never cleaned up ("3 ever"); growth is bounded by account creation.
- `/phone/change`, like the other account routes, takes a body without `Content-Type: application/json`;
  the Origin check is what stops cross-site forms (verified: `403`).

## Tests

- `accounts`: `npm test` **363** (358 + 5 new), `npx tsc --noEmit` clean, `npm run test:workers` passes
  (with a new step on D1: a manager made a player, a linked member removed, the old code refused).
- Probes, all passing (checks): `tests/probe_online_data.js` (76), `probe_manage_pages.js` (128 - its email
  check now expects no requester address), `probe_cloud_security.js` (47), `probe_account_pages.js` (106),
  `probe_accounts_e2e.js` (56).
- `tests/test_strings.js` and the root `npm test` (181 unit tests, 18 checks).

## Changed files

`accounts/src/space-store.ts` (findings 1, 2, 3, 5), `accounts/src/node/sqlite.ts` (changes counted as D1
does), `accounts/src/email.ts` and `accounts/src/spaces.ts` (finding 4); tests in
`accounts/test/spaces-join.test.ts`, `spaces.test.ts`, `workers-smoke.ts`, `tests/probe_manage_pages.js`;
`docs/sessions-api.md`, `docs/accounts.md`, `accounts/README.md`, and this report. No page, script, style or
language file changed.

**To deploy**: nothing new - **no new migration**. The order stays the one the merge needs: apply
`0004` and `0005` (`npx wrangler d1 migrations apply DB --remote`) before deploying the accounts Worker.
