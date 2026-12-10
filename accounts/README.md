# Pool Master Counter accounts

The sign-up / sign-in backend for Pool Master Counter: accounts, users, sessions, email
verification and password recovery - and the **shared sessions** of the full version's online
database mode ("spaces" in the code - **Clubs** on the pages: named, shared datasets with owners, managers and
players, synced document by document; contract: [`docs/sessions-api.md`](../docs/sessions-api.md)), and **Clubs
part 2**: serial numbers, one player across Clubs, rosters, sessions, structured games, one rating everywhere, the
Club Leaderboard, histories across Clubs, imports of local backups and super managers (contract:
[`docs/clubs-api.md`](../docs/clubs-api.md); design: [`docs/clubs-design.md`](../docs/clubs-design.md)). No payments
yet. A confirmed email address is required to sign in. **Passkeys** (2026-12-08): sign in with Face ID, Touch ID, the
device's PIN or a security key, no password (contract and security review: [`docs/passkeys.md`](../docs/passkeys.md)).

It is a separate system from the scoreboard: its own folder, package, Worker and database. The
public site build (`tests/publicbuild/build-public.js`) does not copy this folder. The Worker answers
`poolmastercounter.com/api/account/*` since 2026-12-06.

- **TypeScript** (strict) on **[Hono](https://hono.dev)**, one codebase for two runtimes:
  - **Cloudflare Workers + D1** in production (`src/worker.ts`, `wrangler.jsonc`);
  - **plain Node.js + SQLite** (`node:sqlite`) for local runs and tests (`src/node/`).
- **SQL migrations** in `migrations/`, applied by `wrangler d1 migrations` and by the Node runner.
- Dependencies: `hono`, `@hono/node-server`, `@simplewebauthn/server` (passkeys' WebAuthn checks - why a library:
  docs/passkeys.md); for development `typescript`, `@types/node`, `wrangler`.
  Tests use Node's built-in `node:test`.

## Run it on Node, with the pages on the same origin

Needs Node 22.18 or newer (it runs the `.ts` files directly; tested on Node 26.8.1).

```sh
cd accounts
npm ci
npm run dev          # = node src/node/cli.ts --static ..
```

That serves the repo (the scoreboard and the account pages) **and** the API from one origin,
`http://localhost:4900`, so the session cookie is first-party and the Origin check passes, as it
will on poolmastercounter.com. Pages are resolved like Cloudflare does (`/reset-password` serves
`reset-password.html`). Dotfiles, `node_modules` and this `accounts/` folder are never served.

Development mode (the default on Node):

- emails are not sent; they go to an in-memory **dev outbox**, are printed in the terminal with their
  links, and can be read at `GET http://localhost:4900/api/account/dev/outbox` (`?to=address` to filter);
- email links point at the local server (`http://localhost:4900/verify-email?token=...`);
- any `http://localhost:*` / `http://127.0.0.1:*` origin is allowed, and the cookie has no `Secure`
  flag on plain `http://` (Safari would drop it);
- it only listens on localhost: `--host 0.0.0.0` (or any network address) is refused unless
  `--production`, because the dev outbox hands every password-reset link to whoever asks;
- it only answers requests whose `Host` is `localhost` / `127.0.0.1` / `[::1]` (403 otherwise): a web
  page can point a name of its own at 127.0.0.1 ("DNS rebinding") and would otherwise read the dev
  outbox and the repo's files as if it were this site. (`wrangler dev` can't be protected the same way:
  its proxy rewrites `Host` and `Origin` before the Worker sees them - don't leave it running while
  browsing other sites.)

Options: `--port 4900`, `--host 127.0.0.1`, `--db .data/accounts.sqlite` (created and migrated on
start; `:memory:` for a throwaway one), `--static <folder>`, `--production`,
`--admin-emails a@example.com,b@example.com` (sets `ADMIN_EMAILS`: the site managers of shared sessions),
`--trust-proxy cloudflare|x-forwarded-for` (behind a proxy: take the client IP from the one header
that proxy sets - `CF-Connecting-IP` only when every request comes through Cloudflare, else the last
`X-Forwarded-For` entry; a client can send either header itself, so never both). Without it the
socket's address is used. `npm run migrate` only applies migrations. Load variables from a file with
`node --env-file=.env src/node/cli.ts ...`.

Quick check from a terminal:

```sh
curl -s localhost:4900/api/account/config
curl -si -X POST localhost:4900/api/account/signup -H 'Origin: http://localhost:4900' \
     -H 'content-type: application/json' -d '{"email":"me@example.com","password":"a long pass phrase"}'
curl -s 'localhost:4900/api/account/dev/outbox?to=me@example.com'   # the confirmation link
```

Sign-up answers `201` without a session cookie; `/login` answers `403 email_not_verified` until the
link is used (open it, press "Confirm my email").

## Run it on the Workers runtime locally (wrangler dev + local D1)

No Cloudflare account or login needed: wrangler runs workerd and a local D1 (SQLite) on this machine.

```sh
cd accounts
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply DB --local
npm run dev:worker   # = wrangler dev --port 4902  -> http://localhost:4902/api/account/config
```

This serves only the API (no pages). `npm run test:workers` does all of the above in a temporary
folder and walks through every flow over HTTP.

## Tests

```sh
npm test               # node:test over the Node + SQLite adapter (about 440 tests, ~25 s)
npm run test:workers   # smoke test under `wrangler dev` with a local D1 (port 4932), then the rating rules on workerd (4934)
npm run typecheck      # tsc --noEmit (strict)
```

The rating rules (`src/rating.ts`) are the app's own file, `../js/lib/rating.js` (plain-JS UMD - the
app loads it with a `<script>` tag; typed by `js/lib/rating.d.ts`): Node imports it as CommonJS (the
repo root's package.json), wrangler's esbuild bundles it with its CommonJS interop. Use the default
import (src/rating.ts does): Node can't see named exports through the UMD wrapper. `test/rating.test.ts`
(Node) and `test/workers-rating.ts` (a test-only Worker, `test/rating-worker.jsonc`, under `wrangler dev`)
replay `test/fixtures/rating-replay.json` - a club's games and the ratings js/app.js made from them,
written by `node tests/probe_rating_lib.js --write-fixture` - by player id, and must match it exactly.

(The smoke test starts `wrangler dev` with `--local-upstream localhost:4932 --upstream-protocol http`:
since `wrangler.jsonc` has a route, wrangler dev otherwise rewrites an `Origin` naming the local
server to the route's host, and the Origin check refuses every POST.)

`npm test` covers every endpoint (happy and failure paths), the confirmed-email rule (sign-up and
confirming never start a session, sign-in refused for an unconfirmed address only after the right
password, a session planted for one refused by every signed-in endpoint, resend without a session
and the same answer for any address, a reset confirming), cookie flags, Origin checks, every rate
limit (IPv6 by /64, a refused attempt not counted further, no lock-out from one IP), enumeration-safe
answers, token expiry and single use, sessions revoked after reset and change (a new token on
change), the 90-day session cap, account isolation, the stored password (not plaintext, verifies,
upgrades), the email senders, Turnstile (its timeout too), the client IP behind a proxy, the static
file server and the migration runner. `test/phone.test.ts`: the phone number - required, checked and
normalised, never unique, in `/me` and the site manager's lookup only, changed with `/phone/change`, never in a
space's answers, an email, a log line or the audit trail.

The shared sessions (127 of the tests): `test/space-permissions.test.ts` is the permission matrix -
every spaces / admin endpoint against the owner, a manager, a player, a signed-in outsider, a
signed-out browser, an unconfirmed address and a site manager, each in a fresh world;
`test/spaces-join.test.ts` (2026-12-07): joining with the code at once (the same answer again, wrong / old /
deleted codes alike, a full space, old join requests closed), "request an invitation" (the same answer and the
same stored row for a manager, a non-manager and no account, the email only to a manager and without the typed
name, the link once / expired / for its manager only, Add with the roster name, a name taken, decline, cancel,
the 3-ever pair limit for any address, the per-address and per-requester caps) and email invitations that join
by themselves at sign-in with their roster name (not for a space left or declined before);
`test/spaces.test.ts` covers creating, requests and approvals (twice at once, your own, after a
demotion), invitations by email (the same answer for any address, only a hash stored, accept /
decline / revoke / expiry), members, roster links, transfer racing a removal, soft delete / restore /
purge, the emails (no token, no names), the site managers' lists, the audit trail, ADMIN_EMAILS (an
unconfirmed admin address gets nothing), role fields in bodies and other spaces' ids (IDOR);
`test/space-docs.test.ts` covers the document sync - versions, all-or-nothing conflicts, tombstones,
the change cursor, paging and answer budgets, resync, every limit and quota, the first upload with
parts, and the write guard under concurrency (store level). The smoke test does a space round trip on
workerd + D1, with 8 parallel writes and 6 parallel creations of one key.

Clubs part 2 (2026-12-07): `test/club-ratings.test.ts` - the stored ratings equal replaying every counted game
with js/lib/rating.js (`replayRatings` by player id) after random nights in two Clubs recorded in order and out of
order, two games at one millisecond, voids, a Club deleted and restored, a merge, a replay cut short by its budget,
three replays at once; `test/clubs.test.ts` - serials (and the migration numbering existing Clubs), the automatic
same-person match (email AND phone), candidates only among the players a manager sees (no oracle), contact details
(managers of the player's Clubs and super managers only; never in the audit trail), names per Club, games stored once
(clientId, the global dedup key), the game record's checks, sessions, the Club Leaderboard, history scopes
(decision 4), head-to-head, merges, the account's own player, hand-overs and allowances, the storage estimate against
real SQLite pages; `test/club-imports.test.ts` - parsing a backup, staging, suggestions, merging into a Club or a new
one, duplicates, retries, limits, expiry, the automatic-match allowance, super managers; `test/club-permissions.test.ts`
- the permission matrix of every new endpoint, other Clubs' ids (IDOR), cross-Club scopes, the ground rules. The
smoke test's Clubs part 2 steps run the same on workerd + D1 (and check the ratings with `/admin/ratings/check`).
Safe merges (2026-12-09): `test/merge-safety.test.ts` - only the owner of every Club involved (a deleted one too) or a
super manager merges; never a linked player (an account, a member's scoreboard name) short of a super manager; the
Activity line in every live Club with both names and counts; the journal and ↺ Un-merge (games, MVP marks, rosters,
contact details and the account link back; the ratings exactly as before the merge; games since staying put; the
refusals; 30 days and the nightly clean-up; the Graveyard's purge not held up); "merged from"; the scoreboards'
aliases and removed names, 409 merged_name; the guards inside the transactions.
Games a Club can trust (2026-12-09): `test/game-trust.test.ts` - a game dated before its Club existed refused (for
everyone), 10 minutes of clock slack; ⏳ held for the owner - late (over 12 hours), a burst (past 60 an hour), a backup
merged by someone else or the owner's second of the day - counted for nothing until the owner counts them (ratings
move only then) or takes them back; a backup's games dated after the upload dropped, its new players in the Activity;
take-backs with a reason and a role, ↺ put back with the ratings exactly as before; a manager's or a game starter's own
game of the day taken back at once, anything else a request (approved, declined); bulk take-backs and their criteria;
what a real game holds (A14.2); "Changes to my record"; the 🚩 backdated and held_games flags; who may call each new
route. The test fixtures' Clubs began 66 days before "now" (`test/space-helpers.ts` createSpace), their games are
recent (`test/club-helpers.ts` nextTs), and the tests that need old or many games record them as an owner or a super
manager.

Passkeys (2026-12-08): `test/passkeys.test.ts` with the software authenticator of `test/passkey-helpers.ts` (node:crypto
keys, attestation "none" and assertions built by hand, ES256 and RS256) - registering (the password first, the options,
the address emailed, excludeCredentials, the cap of 10 also against a racing verify), signing in exactly like a password
sign-in (the cookie, the old session dropped, the audit entry), refusals for a wrong origin or rpId, another type, a
frame, no user verification or presence, a bad signature, another user handle, an unknown passkey, a counter going back
(synced passkeys' 0 allowed), a used, expired, retired or other-kind challenge, an unconfirmed address, a disabled
account, rename / remove and another user's passkey (the same 404), JSON-only and unexpected fields, the rate limits, the
clean-up. The smoke test's passkey steps run on workerd + D1.

🚩 Flags (2026-12-09, the signed-in night test): `test/flags.test.ts` - 'isolated' only with 3 live Clubs, 'burst' per
table-hour (two tables at 25 an hour aren't flagged), each flag that points at a person with its people (a backup
merged, games taken back by someone who didn't record them, players merged / contact details changed, a game starter's
new names in one night), "✓ Looked at it" hiding a flag until new evidence arrives, the daily email listing only new
flags (by Club number, nothing typed), "Approved by" after ✅; the smoke test reviews a flag on workerd + D1, and its
cron runs the sweep. The pages: `node tests/probe_flags_admin.js` (port 5880).

🚫 The super admin's brakes (2026-12-09, the signed-in night test): `test/starter-docs.test.ts` - a 🎱 game starter writes
only the board and the days players were added (playerStats, ratings, the graveyard, the report archive, histories: 403;
the shape and size checks; the role checked again in the write's SQL), and the owner emailed when a manager names one;
`test/admin-brakes.test.ts` - only counted Clubs someone else made give the right to create Clubs, one waiting per
account (an import's new Club too), every super manager emailed when one waits, Disable / Enable (sessions gone, sign-in
answered as a wrong password, Clubs ⏳), No new Clubs, "New members by code need approval" and the managers' notice of
who came in by the code. The pages: `node tests/probe_admin_brakes.js` (port 5860).

The pages against this backend, in a real browser: `node tests/probe_accounts_e2e.js` from the repo
root (it starts and stops `npm run dev`'s server itself, on port 4911; see tests/README.md); passkeys with Chrome's
virtual authenticator: `node tests/probe_passkeys.js` (port 5610).

## API

JSON in and out, all under `/api/account`. Every state-changing request (`POST`) must carry an
`Origin` header from `ALLOWED_ORIGINS`, or it gets `403 origin_not_allowed`.

Errors: `{ "error": "<code>", "message": "<plain English>", "field"?: "<name>", "retryAfter"?: <seconds> }`
(`429` also sends a `Retry-After` header).
User object: `{ id, email, name, emailVerified, accountId, role }` - `name` is `null` when not given,
`email` is lower-cased, `role` is `"owner"` or `"member"`.

| Method and path | Body | Success | Errors |
|---|---|---|---|
| `GET /config` | | `200 { minPasswordLength, maxPasswordLength, turnstileSiteKey, passkeys: true }` (`turnstileSiteKey` is `null` unless Turnstile is on; `passkeys`: this backend has the passkey routes - the pages show their passkey buttons only then) | |
| `POST /signup` | `{ email, phone, password, name?, turnstileToken? }` - `phone`: a `+` first if typed, then digits with spaces, dashes, dots or brackets between them, 7-15 digits; stored normalised (`+1 (555) 010-0000` → `+15550100000`); never unique | `201 { user, confirmationSent: true }`, emails the confirmation link. **No session, no cookie** (the browser's existing session, if any, is left alone) | `400 invalid_input` (`field: "phone"` for a missing or bad number) `/ weak_password / turnstile_failed`, `409 email_taken`, `429` |
| `POST /login` | `{ email, password }` | `200 { user }`, sets the cookie - only for a confirmed address | `400 invalid_input`, `401 invalid_credentials` (wrong password, unknown email, disabled user), `403 email_not_verified` (the right password, the address not confirmed yet; no session), `429` |
| `POST /logout` | | `204`, deletes the session, clears the cookie | |
| `GET /me` | | `200 { user }` (always `emailVerified: true`; with `phone` - the person's own, `null` for an account made before sign-up asked for it) | `401 not_signed_in`, `403 email_not_verified` (see "Confirmed email" below) |
| `POST /phone/change` (signed in) | `{ phone }` (the same rules as sign-up; no other field) | `200 { user }` as `/me` has it; also notes when the contact notice was shown | `401 not_signed_in`, `403 email_not_verified`, `400 invalid_input` (`field`), `429` (10 per 15 min) |
| `POST /password/forgot` | `{ email, turnstileToken? }` | `202 { ok: true }` whether or not the account exists (emails a link if it does) | `400 invalid_input / turnstile_failed`, `429` - none of them depends on the account, and no link is sent |
| `POST /password/reset` | `{ token, password }` | `200 { user }`, marks the address confirmed (the link proves it), signs out every session, sets a new cookie | `400 invalid_token / weak_password / invalid_input`, `429` |
| `POST /password/change` (signed in) | `{ currentPassword, newPassword }` | `204`, signs out every other session and sets a new cookie for this one | `401 not_signed_in` (no session) / `401 invalid_credentials` (wrong current password, `field: "currentPassword"`), `403 email_not_verified`, `400 weak_password / invalid_input`, `429` |
| `POST /email/verify` | `{ token }` | `200 { user }`: the address the link was sent to is confirmed. **Signs nobody in** (no cookie); no sign-in needed | `400 invalid_token`, `429` |
| `POST /email/resend` | `{ email, turnstileToken? }` (no session needed; a session is not used) | `202 { ok: true }` whatever the address - unknown, unconfirmed, confirmed or disabled; a new link goes out only to an existing, enabled, unconfirmed account (looked up after the answer) | `400 invalid_input / turnstile_failed`, `429` - none depends on the account |
| `GET /dev/outbox` (development only) | | `200 { messages: [{ kind, to, subject, link, text }] }`, newest first | `404` in production |

**Passkeys** (2026-12-08; `/passkeys`, `/passkeys/register/options|verify`, `/passkeys/:id/rename|delete` signed in;
`/passkeys/login/options|verify` for anyone - a session exactly as `/login` gives one): the contract, the relying party
(rpId = `APP_ORIGIN`'s host), the limits and the security review are in [`docs/passkeys.md`](../docs/passkeys.md).

Other errors any endpoint can give: `413 payload_too_large` (body over 16 KB), `404 not_found`,
`500 server_error`.

`GET /me`'s user also says `superManager: true | false` - the ADMIN_EMAILS account or one another super manager
named (table `super_managers`), with its password set once through "Forgot password" - and `siteManager`, the same
under the name the pages used first (Clubs part 2: [`docs/clubs-api.md`](../docs/clubs-api.md#super-managers)).

**The phone number** (2026-12-07, the owner: *"I need the email and the phone number of the person
registering and a notification to say that we will send game results and invitations using these"*):
required at sign-up, with that notice by the button (`users.contact_notice_at` notes when). Only the
person (`GET /me`, `POST /phone/change`) and site managers (`GET /admin/accounts/:userId`) see it - never a
Club's owner, managers or players, never an email, a log line or an audit row (`phone_changed` says only
that it changed).

**Shared sessions - "Clubs" on the pages since 2026-12-07** (`/spaces/...`, `/admin/...`): the full contract - endpoints, the permission
matrix, the sync protocol, limits, the first upload - is [`docs/sessions-api.md`](../docs/sessions-api.md).
In short: `POST /spaces` creates one (its creator is the owner); `POST /spaces/join` joins with the
invite code - a player at once (asking to be a manager waits for the owner); `POST /spaces/invite-requests`
asks a manager, by their email address, to add you (always the same answer; the manager gets a one-time
link); owners and managers invite by email (the invitation becomes a membership when its confirmed address
signs in, linked to a roster name if it names one), remove players and link members to
roster names; the owner names managers, renames, transfers, deletes; documents are read with
`GET /spaces/:id/docs/changes?since=` and `POST /spaces/:id/docs/get`, and written all-or-nothing
with versions by `POST /spaces/:id/docs/write` (documents whose key starts `private:` are
managers-only: a player never gets them - left out of changes, `missing` from get); site managers have
`/admin/...`. Those endpoints
also need `Content-Type: application/json` on every POST (`415` otherwise) and refuse fields they
don't list.

Notes for the pages:

- A confirmed email address is required (see "Confirmed email" below). After sign-up the page says
  "check your email" (nobody is signed in); `/login`'s `403 email_not_verified` means "confirm your
  email first", with a button that posts `{ email }` to `/email/resend`.
- Email links are `${APP_ORIGIN}/verify-email?token=...` and `${APP_ORIGIN}/reset-password?token=...`;
  the pages post the token to `/email/verify` or `/password/reset`. verify-email.html posts it only
  when its "Confirm my email" button is pressed - never as the page opens (a mail scanner opening
  the link must not confirm it for the person).
- A reset link stays usable after a `weak_password` answer (it is only used up on success).
- A Turnstile token is checked once: get a fresh one after any failed attempt.
- `forgot`: only `202` means "a link went out if the account exists"; any other answer (a failed
  security check, a mistyped address, too many tries) must be shown as the error it is.
- `password/change`: both failures are `401` - tell them apart by `error` (`not_signed_in` →
  sign-in page, `invalid_credentials` → under the current-password field).
- `email/resend` says `202` for any address: where the address was typed freely (verify-email.html's
  new-link form), say "if that address has an account waiting to be confirmed, we've sent a link".
- `email/verify` works with or without a session (the link is the proof) and never signs in; the user
  it returns is the link's, whoever is signed in in that browser.
- Password rules: 10 to 256 characters (counted as characters, not bytes), not a very common
  password or trivial pattern (`aaaaaaaaaa`, `1234567890`, `qwertyuiop`...), not the email address.

## Security design

**Passwords** are hashed, never stored or encrypted. **scrypt** (memory-hard), `N = 2^15, r = 8,
p = 3`, a random 16-byte salt per hash, 32-byte key, stored as a self-describing string:

    $scrypt$ln=15,r=8,p=3$<salt>$<key>          ($scrypt$ln=15,r=8,p=3,pep=1$... with the pepper)

Why scrypt with these settings:

- It has to run on both runtimes. Workers' WebCrypto only offers PBKDF2, capped at 100,000
  iterations - a sixth of OWASP's 600,000 for PBKDF2-SHA256. Argon2 is not available in Workers'
  `node:crypto` (it is on Cloudflare's list of exceptions) and would need a WebAssembly build.
  `node:crypto`'s **scrypt** is native in Node and in Workers (`nodejs_compat`), with identical output.
- `N = 2^15, r = 8, p = 3` is one of OWASP's recommended scrypt settings (equivalent to their
  `N = 2^17, r = 8, p = 1` baseline). It uses 32 MiB per hash, which fits a Worker's 128 MB memory;
  the `2^17` variant would need all 128 MiB.
- The string keeps the algorithm and cost, so they can be raised later: change
  `DEFAULT_SCRYPT_PARAMS` in `src/password.ts`, and each user's hash is upgraded at their next sign-in.
- Optional **pepper** (`PASSWORD_PEPPER` secret): the password goes through HMAC-SHA256 with it before
  scrypt, so a stolen database alone can't be attacked offline. If you set it, never lose or change it
  (existing hashes would stop verifying and everyone would have to reset). Hashes made before it was
  set keep working and are re-hashed with it at sign-in.
- Passwords are Unicode-normalised (NFKC) first, so the same password typed on different devices matches.

Cost: about 0.2 s of CPU per hash in workerd on this Mac (`npm run test:workers` prints it). That is
far above the **Workers Free plan's 10 ms CPU limit**, so the accounts Worker needs the **Workers
Paid plan** (which allows 30 s by default). No proper password hash fits in 10 ms. (Checked against
Cloudflare's limits page on 2026-12-06: Free 10 ms of CPU per request; Paid 30 s by default, up to
5 min with `limits.cpu_ms`; 128 MB per isolate. Paid is $5 a month with 30 million CPU-ms included,
then $0.02 per million - at ~0.2 s a hash that is ~150,000 sign-ups / sign-ins / resets a month
before any extra cost.)

**Confirmed email** (the owner, 2026-12-06: "require a confirmed email address"): an account can't be
used until its address is confirmed. Sign-up makes the account and emails a link, but starts no
session. `/login` checks the password first (same scrypt work for an unknown email as before) and
only then, for an unconfirmed address, answers `403 email_not_verified` - so only someone who knows
the password learns the address isn't confirmed - without a session. The link's page confirms only
when its button is pressed, and confirming signs nobody in: someone else may have signed up with
your address (pre-hijacking), and the email says "If you didn't create this account, ignore this
email". A password reset still proves the address: it confirms it and signs in. As defence in depth,
every signed-in endpoint (`/me`, `/password/change`) refuses a session whose user isn't confirmed
(`403 email_not_verified`) and ends it - no such session can be made, but it is checked anyway - and
confirming an address deletes any session its account had.

**Sessions**: a random 32-byte token in the `pmc_session` cookie (`HttpOnly; Secure; SameSite=Lax;
Path=/`, 30 days); the database keeps only its SHA-256. The 30 days slide forward when used (at
most one write per hour), but a session never lasts more than 90 days after sign-in
(`SESSION_MAX_AGE_MS` in `src/store.ts`), so a copied cookie can't live forever. Sign-in replaces the
browser's previous session; sign-out deletes it; a password reset signs out every session; a
password change signs out all the others and gives this browser a new token (in case the old one
was copied). Disabled users (`users.disabled_at`) are signed out at once.

**CSRF**: every `POST` needs an `Origin` in `ALLOWED_ORIGINS` (plus `http://localhost:*` in
development). `SameSite=Lax` adds a second layer. There are no CORS headers: the API is same-origin.

**No account enumeration**: a wrong password and an unknown email give the same `401
invalid_credentials` after the same scrypt work (`403 email_not_verified` only after the right
password); `forgot` and `email/resend` always answer `202` and do the lookup and sending after the
answer. Sign-up does say `email_taken` (it has to), behind the per-IP limit.

**Rate limits** (fixed windows in the database, so they hold across Worker instances; keys are
SHA-256 hashes, so no email or IP is stored in the table). "Per IP" counts an IPv6 address by its
/64 network (`src/ip.ts`): every home line and cloud server has 2^64 addresses to rotate through.
The unauthenticated endpoints also count an IPv6 caller's **/48** ("per network" below, about four
times the per-IP limit): a /48 holds 65,536 /64s and anyone can get one free from an IPv6 tunnel
broker (security review 2026-12-06). Limits are checked broadest first and an attempt one of them
refuses is not counted by the next, so the attempts an IP is refused don't use up an account's allowance.

| What | Limit |
|---|---|
| sign-in, per IP | 50 per 15 min (a whole pool hall may share one IP) |
| sign-in, per email from one IP | 10 per 15 min (the right password clears it, confirmed or not) |
| sign-in, per email in total | 60 per hour (stops many IPs guessing one password; one IP alone can't reach it, so it can't lock the owner out; a password reset clears it) |
| sign-up, per IP | 20 per hour |
| forgot password, per email / per IP | 5 / 20 per hour |
| resend the confirmation link, per email / per IP | 5 / 20 per hour (unknown addresses counted alike) |
| reset / verify link submissions, per IP | 30 per 15 min |
| password change, per user | 10 per 15 min |
| per IPv6 /48 network: sign-in / sign-up / forgot / resend / link submissions | 200 per 15 min / 60 / 60 / 60 per hour / 120 per 15 min |

**Links**: reset and verification tokens are 32 random bytes, stored as SHA-256, single use (used up
atomically). Reset links last 1 hour, and a new one retires the older ones; verification links last
7 days, only confirm the address they were sent to, and each one sent (sign-up, every resend) works
until used. A successful reset also confirms the email, and records `users.password_reset_at` (what a
site manager needs, see below).

**The emails carry no name**: "Hi," - never the name typed at sign-up. Anyone can sign up with
someone else's address, and the name would be text of their choosing in an email from our domain
("Hi URGENT: your card is billed $499 - call ...,"). Security review 2026-12-06.

**Turnstile** (optional): when `TURNSTILE_SECRET` is set, sign-up, forgot and resend need a `turnstileToken`,
checked server-side with siteverify (`400 turnstile_failed` otherwise; siteverify not answering in
10 s counts as failed). In production the check must also have been solved on one of the
`ALLOWED_ORIGINS` hosts (siteverify's `hostname`); a token solved on another site with our site key
is refused.

**Hygiene**: every input is validated (types, lengths, email shape, no control characters); bodies
over 16 KB are refused; API answers carry `Cache-Control: no-store`, `X-Content-Type-Options`,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a `default-src 'none'` CSP, CORP/COOP and,
in production, HSTS. Passwords and tokens are never logged; the audit log (`auth_events`) records
sign-ups, sign-ins, failures, resets and blocks with IP and user agent, never secrets nor the email
typed into a failed sign-in. (Exception, development only: the dev outbox prints email links.)

**Housekeeping**: a daily cron (Workers) / hourly timer (Node) deletes expired sessions, old links,
stale rate-limit rows and audit events older than a year; then purges shared sessions deleted 30
days before, forgets 30-day-old document deletions, counts every space's size again, and deletes old
answered requests and invitations.

**Shared sessions** (spaces): who may do what is read from the database on every request (never
from the request); a space you can't see answers 404 whatever its state; every write that depends on
a role checks the role again in its own SQL, so a demotion or removal at the same moment can't be
stepped around; a transfer fails as a whole if it would leave the space without exactly one owner;
document writes compare versions inside the transaction. Space ids have 144 random bits and invite
codes 100; invitations by email are stored as a hash of the address and answer the same for any
address; the emails sent carry no token and no user-typed text. Site managers come only from
`ADMIN_EMAILS` plus a confirmed address plus a password set once with "Forgot password" (otherwise
whoever signed up first with the admin's address, if the admin then pressed "Confirm my email", would
know the password of a site manager). Removing a member (or leaving) closes their pending requests; since
2026-12-07 a removal also stops the invite code they knew (until it's regenerated), the invitations waiting for
their address there and - a manager - the ones they sent (`docs/security-review-2026-12-07-clubs-join.md`).
The Node adapter counts a statement's changes as D1 does (foreign-key cascades included), so code that expects
"exactly 1" behaves the same on both.
Details: `docs/sessions-api.md`; the red-team passes: `docs/security-review-2026-12-06-spaces.md`,
`docs/security-review-2026-12-07-clubs-join.md`.

## Database

`migrations/0001_init.sql` (SQLite / D1). Ids are random UUIDs; times are Unix milliseconds.

| Table | What |
|---|---|
| `accounts` | the customer: `id, name, plan ('free'), created_at, updated_at`; billing columns later |
| `users` | `id, account_id → accounts, email (unique, case-insensitive), name, password_hash, role ('owner'/'member'), email_verified_at, created_at, updated_at, disabled_at`. Sign-up makes an account and its owner; more members per account are possible later |
| `sessions` | `token_hash (SHA-256, key), user_id, created_at, expires_at, last_seen_at, user_agent` |
| `password_resets` | `token_hash, user_id, created_at, expires_at, used_at` |
| `email_verifications` | `token_hash, user_id, email, created_at, expires_at, used_at` |
| `rate_limits` | `key (SHA-256), window_start, count, expires_at` |
| `auth_events` | audit: `created_at, type, user_id, account_id, ip, user_agent, detail` |
| `account_data` | placeholder for syncing the app's data later: `(account_id, collection, doc_id)` key, `data` (JSON, checked), `created_at, updated_at, updated_by`. Not used by any route (the shared sessions' `space_docs` took that job) |

`migrations/0002_spaces.sql` - shared sessions ("spaces"; the pages say "session"):

| Table | What |
|---|---|
| `spaces` | `id` (24 random base64url characters), `name`, `invite_code` (unique), `seq` (change counter), `purged_seq`, `size_bytes`, `doc_count`, `created_by/at`, `updated_at`, `deleted_at/by` (soft delete) |
| `space_members` | `(space_id, user_id)` key, `role` (`owner` / `manager` / `player`; a partial unique index allows one owner), `added_by`, times |
| `space_requests` | join / manager requests: `kind`, `status` (`pending` / `approved` / `denied` / `cancelled` / `superseded`; one pending per person, space and kind), `decided_at/by` |
| `space_invites` | invitations by email: `email_hash` (SHA-256 of `space-invite:` + the address), `email_hint`, `role`, `status`, `invited_by`, `expires_at`, `decided_at/by` |
| `space_player_links` | `(space_id, user_id)` -> `player_name` (unique per space, case-insensitive); goes with the membership |
| `space_docs` | the synced data: `(space_id, doc_key)` key, `version`, `seq` (unique per space), `size` (value bytes + twice the key + 256, what the row really takes), `deleted` (tombstone), `updated_at/by`, `value` (JSON text, last column) |
| `space_events` | audit: `created_at, space_id, type, actor_user_id, via_site_manager, target_user_id, detail, ip` - never names, emails, codes or values |

`migrations/0003_password_reset_proof.sql` - `users.password_reset_at`: when the password was last
set through an emailed reset link. A site manager needs it (security review 2026-12-06, finding 1).

`migrations/0004_join_now_and_invite_requests.sql` (2026-12-07):

| Table | What |
|---|---|
| `space_invite_requests` | "add me to one of your Clubs": `requester_user_id`, `manager_email_hash` (SHA-256 of `invite-request:` + the address), `email_hint`, `manager_user_id` (set after the answer, only when the address is a confirmed account that owns or manages a live space), `player_name`, `token_hash` (SHA-256 of the emailed link's 32-byte token, unique), `status` (`pending` / `accepted` / `declined` / `cancelled`), `created_at`, `expires_at` (14 days), `decided_at/by`, `space_id` (where it was accepted). A row for every request, whatever the address |
| `space_invite_request_pairs` | `(requester_user_id, manager_email_hash)` → `attempts` (at most 3, ever), `first_at`, `last_at` |
| `space_invites.player_name` | (new column) the roster name an email invitation links its invitee to |

`migrations/0005_user_phone.sql` (2026-12-07) - `users.phone` (normalised, not unique) and
`users.contact_notice_at` (when the account was made, or the phone last saved, with the notice shown).

`migrations/0006_clubs.sql` (2026-12-07, Clubs part 2 - each table's comment in the file says what and why):

| Table | What |
|---|---|
| `spaces.serial`, `game_count`, `games_bytes` | (new columns) the Club's serial number (unique, sequential, never reused; the existing Clubs numbered in creation order); its games and their estimated size on disk (with the documents, against `SPACES_TOTAL_BYTES`) |
| `counters` | `space_serial`, `game_ord` (the order games are rated in), `ratings_epoch` (the rating replay's write guard) |
| `players` | one person across Clubs: `display_name`, `name_key` (folded in code), `user_id` (the account, linked from its side), `email_norm` / `phone_norm` (as managers entered them; shown only to super managers and the managers of the player's Clubs), `merged_into` |
| `club_players` | a Club's roster: `(space_id, player_id)` → the name used there (one active name per Club), `active` |
| `club_sessions` | `kind` (`day` / `race` / `tournament` / `league` / `practice` / `import`), `label`, `day` (one `day` session per Club and day), `started_at`, `ended_at` |
| `games` | a finished game: Club, session, `client_id` (unique per Club), `dedup_key` (unique everywhere), `played_at`, `ord`, what the Leaderboard and ratings use, `weight`, `details` (checked JSON), `counted`, `voided_at` |
| `game_players` | who played: `won`, the name at the time, the score, each one's rating move (`rating_before`, `rating_after`, `games_before`, `delta`) |
| `player_ratings`, `rating_dirty` | the one rating now; players whose ratings must be worked out again from a point |
| `imports`, `import_players`, `import_games` | a backup staged for 14 days, only its uploader sees it: parsed players (with their automatic match) and games |
| `super_managers` | `user_id`, `source` (`env`: ADMIN_EMAILS, `named`), `named_by`, `named_at` |
| `space_handovers` | a hand-over waiting for the new owner (one per Club, 14 days) |
| `space_events.target_player_id` | (new column) the player an audit event is about |

`migrations/0007_passkeys.sql` (2026-12-08, passkeys - docs/passkeys.md):

| Table | What |
|---|---|
| `passkeys` | `id` (UUID), `credential_id` (base64url, unique), `user_id`, `public_key` (COSE, base64url), `sign_count`, `transports`, `name`, `aaguid`, `backed_up` (synced), `created_at`, `last_used_at`; at most 10 per user (counted by the INSERT) |
| `passkey_challenges` | `challenge_hash` (SHA-256), `kind` (`register` / `login`), `user_id` (registration only), `created_at`, `expires_at` (+5 min); taken with `DELETE ... RETURNING` (single use); expired ones go as new ones are made and in the daily clean-up |

`migrations/0010_merge_journal.sql` (2026-12-09, safe merges - docs/clubs-api.md):

| Table | What |
|---|---|
| `player_merges` | a merge's journal, 30 days (the daily clean-up deletes older rows): both players, their names and counted games then, the Clubs involved, the moved games, MVP marks and staged imports' choices, both players' roster rows, their account links and contact details as they were (read back by ↺ Un-merge only - never answered), `merged_by/at`, `undone_by/at`. Goes with either player (`ON DELETE CASCADE`) |
| `player_aliases` | `(space_id, player_id)` → a merged player's name on that roster, its merge, when - as long as the Club, for the scoreboards (`aliases`, `409 merged_name`); gone with an un-merge |

`migrations/0011_game_trust.sql` (2026-12-09, games a Club can trust - A2, A3, A4, A10.4 - docs/clubs-api.md):

| Table | What |
|---|---|
| `games.held`, `void_reason`, `void_role`, `time_zone` | (new columns) ⏳ `late` / `burst` / `import` while a game waits for the Club's owner (counted for nothing - `gameCountsSql`, `gameShownSql`); a take-back's reason (1-200 characters, or a code: `board:undo`...) and the role of whoever did it; the recording device's time zone (its pool day, for a take-back the same day) |
| `game_void_requests` | a take-back waiting for someone allowed to decide it (a game starter's: a manager; a manager's: the owner): the game, who asked, in what role, why, `needs`, `status` (`pending` / `approved` / `declined` / `closed`); one open per game |
| `record_changes` | "Changes to my record" (D4): one row per player of a game taken back or put back - the Club, the game, who, in what role, why, when (GET /players/me/changes: the last 60 days). Rebuilt by 0018 (below) |

`migrations/0018_night_results.sql` (2026-12-09, the end of the evening - docs/clubs-api.md, src/nights.ts):

| Table / column | Holds |
|---|---|
| `record_changes` (rebuilt) | every kind of "Changes to my record": `voided`, `restored`, `edited`, `backdated`, `rating_jump`, `roster_added`, `roster_removed`, `merged`, `unmerged`, `renamed`; `game_id` may be NULL; `ref_id` (the corrected copy, the rename, the merge, the backup) and `amount` (a rating move, a backup's games) |
| `record_disputes` | "🚩 This is wrong": one per line and account - the `player_disputes` flag |
| `account_email_prefs` | an account's "Your night at" and digest emails on/off, when it last looked at its changes (the dot), what the last digest covered |
| `club_players.report_email`, `report_email_by` | 🔔 the Club's night results by email for a linked player: NULL on for the nights they play, 0 off, 1 on - set by the player or a manager |
| `night_results` | "Your night at Club № …": one row per night and linked player, made when the night closes, `sent_at` / `skipped` |
| `night_mail` | the Club-wide results email of a night: how many times, the last when and by whom (once in 10 minutes) |
| `night_changes` | what changed after a night was closed (reopened, a game added, taken back, put back, its winner changed) - who, why |
| `games.corrected_from`, `game_void_requests.correction` | ✏️ Change winner: the game a corrected copy replaced; the sides a change asked for |

`migrations/0017_club_tables.sql` (2026-12-09, 🎱 virtual tables - docs/clubs-api.md "Tables"): `club_tables` (a Club's
table: its number - the lowest free among its live tables -, pool day and time zone, the device and account scoring it,
started / last seen / ended and why), `club_table_seats` (who was Playing at a table, from when to when - kept, so a game
sent late is checked as of its own time), `games.table_id` and `games.rack_no` (new nullable columns). Only adds: the
code live before it keeps working on it; the new code writes the new columns with every game - **migrate first**.

`migrations/0014_admin_brakes.sql` (2026-12-09, the super admin's brakes and the Club's door - docs/sessions-api.md):
`users.no_new_clubs_at` (🚫 "No new Clubs": `POST /spaces` answers `403 cannot_create_club`); `spaces.join_approval`
(0/1, 🚪 "New members by code need approval": the code makes a join request); `space_members.joins_seen_at` (🔔 when
an owner or manager last marked "who came in by the code" seen). "🚫 Disable account" is the existing
`users.disabled_at`. Only adds defaulted or nullable columns: the code live before it keeps working on it.

`migrations/0016_name_skeletons.sql` (2026-12-09, 🔤 look-alike names - A8): `players.name_skel` and
`club_players.name_skel`, each name's skeleton (js/lib/name-lookalikes.js: "Zое" and "Zoe" are both `zoe`) - written with
every name the server writes, NULL for older rows and for a name a merge or an un-merge changed (two triggers forget a
stale one) until `fillNameSkeletons` fills them in batches (the nightly job, and 👥 Every player's first search that
finds some missing). Only nullable columns, partial indexes and triggers: the code live before it keeps working on it.

Isolation: everything a customer owns hangs off `accounts(id)` with `ON DELETE CASCADE`.
`account_data` has the account id as the first part of its primary key, and `src/account-data.ts`
(the only code that touches it) takes the account id as a required first argument and filters every
query on it. That id must come from the signed-in session (`session.user.account_id`), never from
the request. Tests check that one account can't read, list or delete another's rows.

## Environment variables and secrets

| Name | Kind | Default | What |
|---|---|---|---|
| `ENVIRONMENT` | var | `production` (Worker) / `development` (Node, unless `--production`) | `development` enables the dev outbox, localhost origins, no `Secure` on `http://` |
| `APP_ORIGIN` | var | `https://poolmastercounter.com` (Node dev: the local server) | base of the links in emails |
| `ALLOWED_ORIGINS` | var | `https://poolmastercounter.com` | comma-separated origins allowed to `POST` |
| `PASSWORD_PEPPER` | **secret** | none | optional pepper (see above) |
| `TURNSTILE_SITE_KEY` | var | none | given to the pages by `/config` (only when the secret is set) |
| `TURNSTILE_SECRET` | **secret** | none | turns Turnstile on for sign-up, forgot and resend |
| `EMAIL_PROVIDER` | var | automatic | `cloudflare` (binding), `cloudflare-api`, `resend`, `log` (dev only), `none` |
| `EMAIL_FROM` / `EMAIL_FROM_NAME` | var | `no-reply@poolmastercounter.com` / `Pool Master Counter` | sender |
| `CF_ACCOUNT_ID`, `CF_EMAIL_API_TOKEN` | var / **secret** | none | Cloudflare Email Sending REST API (for Node in production) |
| `RESEND_API_KEY` | **secret** | none | Resend, as a fallback provider |
| `ADMIN_EMAILS` | var | none (`lucas1313@gmail.com` in `wrangler.jsonc`) | comma-separated; accounts with one of these **confirmed** addresses, whose password was set once with "Forgot password", are super managers (site managers) of every Club - and can name more, in the database (Node: also `--admin-emails`) |
| `SPACE_QUOTA_BYTES` | var | `52428800` (50 MiB) | most bytes one shared session's documents may take |
| `SPACES_PER_USER` | var | `20` | most shared sessions one user may own (deleted ones count until purged) |
| `SPACES_TOTAL_BYTES` | var | `8589934592` (8 GiB) | most bytes all shared sessions together may take (D1 stops at 10 GB; sign-in shares the database) |
| `PORT`, `ACCOUNTS_DB` | Node only | `4900`, `.data/accounts.sqlite` | same as `--port` / `--db` |

Automatic email choice: development → dev outbox; production → the `EMAIL` binding if present, else
the Cloudflare REST API if configured, else Resend if configured, else none (messages dropped with a
warning). Secrets for `wrangler dev` go in `.dev.vars` (git-ignored; see `.dev.vars.example`).

## Deploying to Cloudflare (later - for the owner to approve)

Nothing below has been done. Each step changes the Cloudflare account.

1. **Plan**: the Worker needs the **Workers Paid** plan (password hashing takes more than the Free
   plan's 10 ms of CPU; see "Cost" above). Optionally uncomment `"limits": { "cpu_ms": 5000 }` in
   `wrangler.jsonc` (a cap well under the 30 s default, so a runaway request costs little).
2. **Sign in**: `cd accounts && npx wrangler login`.
3. **Database**: `npx wrangler d1 create pool-master-counter-accounts`, and put the printed
   `database_id` into `wrangler.jsonc` (replacing the zeros).
4. **Schema**: `npx wrangler d1 migrations apply DB --remote`.
5. **Email Sending**: onboard the domain (dashboard: Compute & AI › Email Service › Email Sending ›
   Onboard Domain, or `npx wrangler email sending enable poolmastercounter.com`), which adds the
   SPF/DKIM DNS records; check them with `npx wrangler email sending dns get poolmastercounter.com`.
   The `EMAIL` binding is already in `wrangler.jsonc`; the sender is `EMAIL_FROM`. Make sure the
   plan allows sending to any address (not only verified ones), or use `RESEND_API_KEY` instead.
6. **Turnstile** (optional, recommended): dashboard › Turnstile › Add widget for
   `poolmastercounter.com`; then `npx wrangler secret put TURNSTILE_SECRET` and add
   `"TURNSTILE_SITE_KEY": "<site key>"` to `vars`.
7. **Pepper** (optional): `openssl rand -base64 32 | npx wrangler secret put PASSWORD_PEPPER` - and
   keep a copy somewhere safe; it can never change.
8. **Route**: uncomment `routes` in `wrangler.jsonc` (`poolmastercounter.com/api/account/*`). A route
   Worker runs in front of the site's Custom Domain Worker, which stays the origin for every other
   path, so the pages and the API share the origin and the cookie is first-party.
9. **Deploy**: `npx wrangler deploy`, then `curl https://poolmastercounter.com/api/account/config`.
10. **Pages**: the public build (`tests/publicbuild/build-public.js`) must list the new account pages
    (`ROOT_FILES`) for them to reach the site.
11. **Headers on the pages** (the API sends its own; the pages are the site Worker's static files,
    which send none): a `_headers` file in the built site (`dist/`) with, for `/signin`, `/signup`,
    `/forgot-password`, `/reset-password`, `/verify-email`, `/account` (and their `.html`):
    `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'`,
    `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`, and
    `Strict-Transport-Security: max-age=31536000`. (account-client.js hides a page framed by another
    site, but a header is the real protection against clickjacking.)
12. **www**: if `www.poolmastercounter.com` ever serves the pages, add it to `ALLOWED_ORIGINS`
    (otherwise every POST from there is refused) - or, better, redirect www to the apex.

Later migrations: add `migrations/000N_<name>.sql`, run `npx wrangler d1 migrations apply DB --remote`.

**Shared sessions (0002_spaces.sql + 0003_password_reset_proof.sql)** - to deploy, in this order:
(1) `npx wrangler d1 migrations apply DB --remote` (applies 0002 and 0003) - **before** deploying: the
code reads `users.password_reset_at` on every sign-in; (2) `npx wrangler deploy` (the new `vars` -
`ADMIN_EMAILS`, `SPACE_QUOTA_BYTES`, `SPACES_PER_USER`, `SPACES_TOTAL_BYTES` - go with it); (3) check:
`curl -s https://poolmastercounter.com/api/account/spaces` -> `401 not_signed_in`; (4) use "Forgot
password" once with lucas1313@gmail.com and choose the password from the emailed link - site-manager
rights switch on only after that (it also signs out anyone else who knew the old password).
To deploy on every push like the site, a Workers Builds project with root directory `accounts/` and
deploy command `npx wrangler deploy` would do it.

**Joining at once, invitation requests, the phone number (0004 + 0005, 2026-12-07)** - in this order:
(1) `npx wrangler d1 migrations apply DB --remote` (applies 0004 and 0005) - **before** deploying: the new
code reads `users.phone` on every sign-in and session check, and writes the new tables; code without the
columns would break sign-in. The migrations only add (tables, nullable columns): the code live now keeps
working on the migrated database, so migrating first is safe; (2) `npx wrangler deploy`; (3) publish the
site with the new pages (signup.html, account.html, manage.html, admin.html, the ☁️ panel) right after.
Between (2) and (3) the old sign-up page sends no `phone` and the new Worker refuses it (`400`, `field:
"phone"`), and the old pages' join expects a request back - keep that gap to minutes (a page still open from
before needs a reload). Join requests made before stay answerable on /manage.

**Clubs part 2 (0006, 2026-12-07)** - in this order: (1) `npx wrangler d1 migrations apply DB --remote` (applies
0006) - **before** deploying: the new code reads `spaces.serial` and `super_managers` on every Club request and on
`/me`; the migration only adds (tables, columns, the existing Clubs' serial numbers), so the code live now keeps working
on the migrated database; (2) `npx wrangler deploy`; (3) the site, once the pages and the app are built from
[`docs/clubs-api.md`](../docs/clubs-api.md). Between (2) and (3): `POST /spaces/:id/transfer` makes an offer the new
owner accepts (`202`; the current page shows the Club unchanged - true, until they accept), and an emailed manager
invitation waits for its Accept on /manage instead of joining by itself.

**A player's identity (0012, 2026-12-09)** - (1) `npx wrangler d1 migrations apply DB --remote` **before** deploying:
the new code reads `club_players.pending_since` / `left_at` on every roster, player and rating query (the migration only
adds nullable columns, two tables and a trigger that leaves today's games alone); (2) `npx wrangler deploy`; (3) the
site (manage.html, account.html, verify-email.html, js/spaces-client.js). Nothing links an account to a player by
itself from (2) on: a player who expected it sees "🔗 Is this you?" on the account page once (3) is out.

**The end of the evening (0018, 2026-12-09)** - (1) `npx wrangler d1 migrations apply DB --remote` **before** deploying:
the new code reads `record_changes`' new columns, `club_players.report_email` and the new tables on every Club roster,
game and "Changes to my record" query (the migration rebuilds `record_changes` with its rows, and only adds the rest);
(2) `npx wrangler deploy` - it brings the second cron trigger (`47 * * * *`, hourly: the nights closed at their 5 a.m.,
"Your night at" emails, record digests); (3) the site (the board's Day Report and 🌙 End night, manage.html,
account.html).

**Look-alike names (0016, 2026-12-09)** - (1) `npx wrangler d1 migrations apply DB --remote` **before** deploying: the new
code writes `name_skel` with every player and roster name (the migration only adds nullable columns and triggers);
(2) `npx wrangler deploy` - the existing rows' skeletons fill in that night (or at the first 👥 Every player search);
(3) the site (manage.html, admin.html, index.html with js/lib/name-lookalikes.js, js/spaces-client.js, js/app.js).

## Files

```
migrations/0001_init.sql   schema
src/app.ts                 routes and middleware (runtime-neutral)
src/store.ts               SQL for users, sessions, tokens, audit, cleanup
src/spaces.ts              shared sessions + site managers' routes (/spaces, /admin)
src/space-store.ts         their SQL: spaces, members, requests, invitations, documents, audit, purge
migrations/0002_spaces.sql their schema (0004: invitation requests, invitations' roster names)
migrations/0003, 0005       users.password_reset_at; users.phone and contact_notice_at
migrations/0006_clubs.sql  Clubs part 2: serials, players, rosters, sessions, games, ratings, imports, super managers
src/clubs.ts               Clubs part 2 routes (/spaces/:id/players|sessions|games|leaderboard, /players, /imports,
                           /admin/super-managers, /admin/ratings) - docs/clubs-api.md
src/club-store.ts          their SQL: players, matching, rosters, sessions, games, Leaderboard, histories, merges
                           and un-merges (the journal written in the merge's own transaction)
src/player-merges.ts       a merge read back: "merged from" on a roster, aliases, removed names, the journal's clean-up
src/merge-events.ts        players_merged / players_unmerged in words for the Activity (event-extras.ts ENRICHERS)
src/event-extras.ts, event-detail.ts  what an Activity line needs beyond its row (each feature's enricher)
migrations/0010_merge_journal.sql  the merges' journal (30 days) and aliases
src/game-events.ts         a game recorded, taken back, put back, a take-back asked for, in words (event-extras.ts ENRICHERS)
migrations/0011_game_trust.sql  games held for the owner, take-backs' reasons and roles, take-back requests, record changes
src/club-ratings.ts        the one rating: the incremental replay (= replaying every game with js/lib/rating.js)
src/club-import.ts         local backups: parsing, staging, suggestions, the merge's SQL
src/club-validate.ts       the game record and the other Clubs part 2 inputs
src/super-managers.ts      super managers (ADMIN_EMAILS bootstrap with the reset proof, named ones)
src/club-flags.ts          🚩 the flags on a Club: details and people, ✓ Looked at it, the nightly sweep, the daily email
migrations/0015_flag_reviews.sql  the flags' state (first seen, emailed, looked at) and the daily email's last time
src/club-tables.ts         🎱 virtual tables (2026-12-09): their SQL and routes (/spaces/:id/tables...) - who scores
                           each board, who's Playing where (as of a game's time too), the same rack twice (C1.2)
src/table-events.ts        a table taken over, closed, a player freed, in words (event-extras.ts ENRICHERS)
migrations/0017_club_tables.sql  the tables, their seats, games.table_id and rack_no
migrations/0012_player_identity.sql  🔐 a player's identity (2026-12-09): roster places ⏳ waiting for approval (and
                           their trigger), contact changes waiting for their link, "Is this you?" link requests
src/player-identity.ts     their SQL and Activity lines (masked contact changes, roster requests, links)
src/identity-routes.ts     their routes (/players/email/confirm, /players/requests, claim, roster requests, leave)
migrations/0018_night_results.sql  🌙 the end of the evening (2026-12-09): record changes of every kind, disputes,
                           email preferences, night results, the night's later changes, a winner's correction
src/nights.ts              a night's numbers, closing it (by hand, at 5 a.m.), "Your night at" and the Club's results
                           emails, the night's later changes, ✏️ Change winner, 🔔 report, "Your last night"
src/night-routes.ts        their routes (/spaces/:id/sessions/:sid/night|email, /players/me/nights|notices|emails|changes...)
src/night-events.ts        session_closed / reopened, night_emailed, game_winner_changed, record_disputed in words
src/record-changes.ts      "Changes to my record": the lines, the list, 🚩 This is wrong, the daily digest
migrations/0007_passkeys.sql  passkeys and their challenges
src/passkeys.ts            🔑 passkey routes (/passkeys...) around @simplewebauthn/server - docs/passkeys.md
src/passkey-store.ts       their SQL: credentials (the cap, the counter's compare-and-set), single-use challenges
src/account-data.ts        account-scoped access to account_data (not routed yet)
src/password.ts            scrypt hashing   src/password-policy.ts  password rules
src/rate-limit.ts          D1 counters      src/email.ts            senders and messages
src/turnstile.ts           siteverify       src/config.ts           env variables
src/ip.ts                  what a per-IP limit counts (IPv6 by /64)
src/rating.ts              the app's rating rules (../js/lib/rating.js), by player id
src/name-lookalikes.ts     🔤 look-alike names (../js/lib/name-lookalikes.js): refused on the roster, near ones as
                           candidates, the skeletons kept and filled (2026-12-09)
migrations/0016_name_skeletons.sql  players' and roster names' skeletons (name_skel), and the triggers that forget a
                           stale one
src/validate.ts, errors.ts, crypto.ts, db.ts
src/worker.ts              Cloudflare Workers entry (D1 binding DB, cron cleanup)
src/node/                  Node entry: cli.ts, server.ts, sqlite.ts (adapter + migrations), static.ts
test/                      node:test suites, helpers.ts, space-helpers.ts, passkey-helpers.ts (a software authenticator), workers-smoke.ts,
                           workers-rating.ts + rating-worker.ts (the rating rules on workerd), fixtures/
```
