# Security review: shared sessions ("spaces") and sign-in - red team, 2026-12-06

The owner asked: *"send an agent to test db security for hacker, including modern hacking techniques,
fix vulnerabilities"*. This is that pass over `accounts/` - the sign-in system that has been live
since today, and the shared-sessions backend (`/api/account/spaces/*`, `/admin/*`) that is built but
not deployed yet. Every attack ran against local instances only (nothing was sent to
poolmastercounter.com or to Cloudflare).

## In short, for the owner

**What affects the live site today** (sign-up / sign-in, without shared sessions) - fixed in this
branch, live once it's deployed:

1. **Strangers can put their own words in our emails** (finding 2, medium). The name typed at sign-up
   was the greeting of the confirmation email - and anyone can sign up with *someone else's* address.
   "Hi URGENT: your card is billed $499 today - cancel at pmc-refunds.example," arrived from
   no-reply@poolmastercounter.com, properly signed. Now the emails say "Hi,".
2. **The per-address limits on sign-in could be stepped around with IPv6** (finding 3, medium). One
   free IPv6 "/48" block (tunnel brokers give them away) counts as 65,536 different addresses. With it,
   one person could try passwords across every account, keep every account's sign-in allowance used
   up, and fill the database with failed attempts (each one is written down) while running up the
   Workers CPU bill (each costs a password hash). Now each /48 has its own limit too. Until this is
   deployed, a Cloudflare rate-limiting rule on `/api/account/login` would do the same job (the
   free plan includes one rule).
3. **Turnstile's answer wasn't checked for the site it was solved on** (finding 8, low).
4. **Check the admin account now.** Before deploying shared sessions, make sure the
   lucas1313@gmail.com account on the live site is really yours. After deploying, use "Forgot
   password" with it once: site-manager rights now switch on only after that (finding 1).

**Before deploying shared sessions**: finding 1 (high) - an account someone else pre-registered with
your address, and that you confirmed by mistake, would have been a site manager of every session - and
finding 4 (medium) - the sessions' size limit undercounted small rows by about three times, so the
8 GiB cap didn't stop the database reaching Cloudflare's 10 GB limit (which would stop sign-in for
everyone). Both fixed. Decisions that need you are at the end ("For the owner to decide").

| # | Severity | What | Live now? | Status |
|---|---|---|---|---|
| 1 | High | A pre-hijacked ADMIN_EMAILS account becomes a site manager | (spaces not deployed; the planting happens on the live sign-up) | Fixed |
| 2 | Medium | The sign-up name is attacker-chosen text in our emails | **Yes** | Fixed |
| 3 | Medium | Per-IP limits bypassed by rotating IPv6 /64s inside one /48 | **Yes** | Fixed |
| 4 | Medium | The quota counts small rows at a third of their size: the 8 GiB cap doesn't protect D1's 10 GB | No | Fixed |
| 5 | Low | Write bodies parsed before any shape check: ~170 MB from an 8 MiB body; deep values answer "503 busy" | No | Fixed |
| 6 | Low | A removed member comes back - as a manager - through an old pending request | No | Fixed |
| 7 | Low | DNS rebinding reads the dev server's outbox (reset links) and the repo's files | Dev only | Fixed (Node); wrangler dev can't be |
| 8 | Low | Turnstile's siteverify hostname not checked | **Yes** | Fixed |
| 9 | Low | Document keys `__proto__` / `constructor` / `prototype` accepted | No | Fixed (hardening) |
| - | Info | 14 smaller observations and recommendations | | See "Residual risks" |

## Scope and method

- **Code**: everything in `accounts/` - `src/app.ts`, `spaces.ts`, `space-store.ts`, `store.ts`,
  `rate-limit.ts`, `ip.ts`, `password.ts`, `email.ts`, `turnstile.ts`, `validate.ts`, `config.ts`,
  `worker.ts`, `node/*`, the migrations - read in full, against `docs/sessions-api.md` (including its
  "Security notes") and the earlier review in `docs/accounts.md`.
- **Targets** (all local, ports 4990-4999):
  - the Node server (`node src/node/cli.ts`, dev mode, real scrypt), some with small limits
    (`SPACE_QUOTA_BYTES=200000`, `SPACES_PER_USER=2`) to make races and quotas cheap to hit, and
    `--trust-proxy x-forwarded-for` so a script could be many clients;
  - workerd + a local D1 through `wrangler dev` (the same set-up as `test/workers-smoke.ts`).
- **Attack scripts** (Node, a cookie-keeping client, sign-up through the dev outbox) for:
  authorisation on every route with other users' and spaces' ids; vertical escalation; mass
  assignment; self-approval; owner rules; deleted spaces; races fired in parallel (on Node and on
  workerd/D1); TOCTOU windows between a route's role check and its SQL; sessions; enumeration by
  answers and timing; CSRF / Origin / Content-Type / method override; CORS and cache headers; JSON
  edge cases; path tricks; body framing; rate limits under IPv6 rotation; quotas; the site-manager
  rule; DNS rebinding; supply chain and the git history. Then measurements: what a row really takes on
  disk, what a parsed body takes in memory, what a failed sign-in leaves in the database.
- **Fixes**: each confirmed finding has a minimal fix in `accounts/`, a regression test, and was
  checked to **fail with only that fix undone** (a copy of `accounts/` per finding, the fix reverted,
  only its tests run: all ten failed). Then everything: `npm test` (291 → **307** tests),
  `npx tsc --noEmit` clean, `npm run test:workers` (now also checks the JSON depth limit on D1),
  and `tests/probe_accounts_e2e.js` (the pages against the real backend in headless Chrome, 53 checks).

## Findings

### 1. High - a pre-hijacked ADMIN_EMAILS account becomes a site manager

**Where**: `isSiteManager()` in `src/spaces.ts` (before: confirmed + enabled + address in
`ADMIN_EMAILS`); `/signup` and `/email/verify` in `src/app.ts`.

**What**: anyone can sign up with someone else's address and choose the password; confirming never
signs in, but if the address's owner presses "Confirm my email" in the message they get, the account
is confirmed - and the person who made it knows its password. For `lucas1313@gmail.com` that account
was a site manager: every session's data (contacts included), every member's email, every role.
`docs/accounts.md` already warned about it as an owner to-do; nothing enforced it. An owner who is
busy testing his own sign-up is exactly the person who clicks such an email.

**Repro** (local, `--admin-emails site-admin@example.com`): the attacker signs up as
`site-admin@example.com` with a password of their choosing; the confirmation link from the outbox is
posted to `/email/verify` (the real owner pressing the button); the attacker signs in → `GET /me`
says `siteManager: true`, `GET /admin/spaces` lists every session, and
`GET /spaces/<someone else's id>/docs/changes` returned that session's contacts document.

**Fix**: a site manager also needs **`users.password_reset_at`** - set only by `/password/reset`
(new migration `0003_password_reset_proof.sql`, `markPasswordReset()` in `src/store.ts`). A reset is
the one step that proves both things: the link went to the mailbox, and the password it sets was
chosen by whoever reads that mailbox (every other session is signed out). The account at an
`ADMIN_EMAILS` address that hasn't done it gets `403 forbidden` from `/admin` with a message saying
to use "Forgot password" once (only that account sees that message). Owner impact: one "Forgot
password" after deploying - what `docs/accounts.md` already recommended.

**Test**: `test/spaces.test.ts` - "a pre-hijacked admin address is not a site manager; the owner's
password reset takes it back" (the attacker gets nothing; after the owner's reset the attacker's
session and password are dead and the owner is a site manager). The test fixtures' site manager now
signs up through "Forgot password" (`Harness.signedInWithReset`, `siteManagerPerson`).

### 2. Medium (live) - the sign-up name is attacker-chosen text in our emails

**Where**: `verificationEmail()` / `passwordResetEmail()` in `src/email.ts` (`Hi ${name},`).

**What**: the name is whatever was typed at sign-up (100 characters, HTML-escaped, no line breaks),
and the address can be anyone's. So anyone could send a properly signed email from
no-reply@poolmastercounter.com to any address, opening with their own sentence - a phone number, a
domain (mail apps turn `something.example` into a link), "your card will be charged". Resend and
forgot re-send the same name. The shared-sessions emails had already been written without any typed
text for exactly this reason; the sign-in emails hadn't.

**Repro**: `POST /signup { email: "victim@…", password, name: "URGENT: your card is billed $499 today -
cancel at pmc-refunds.example" }` → the dev outbox's message text starts
`Hi URGENT: your card is billed $499 today - cancel at pmc-refunds.example,`.

**Fix**: the greeting is always "Hi,"; the email functions no longer take a name.

**Test**: `test/email.test.ts` - "never puts the name typed at sign-up into the confirmation or reset
email" (sign-up, resend and forgot; subject, text and HTML). Two greeting assertions in
`test/api.test.ts` updated.

### 3. Medium (live) - per-IP limits bypassed by rotating IPv6 /64s inside one /48

**Where**: `src/ip.ts` (`rateLimitIpSubject`: an IPv6 address counts by its /64) and the limits in
`src/app.ts`.

**What**: the earlier review grouped IPv6 by /64 so changing the last 64 bits doesn't help. But a /48
holds 65,536 /64s, and anyone gets one for free from an IPv6 tunnel broker (many servers come with a
/48 or /56). Every unauthenticated per-IP limit (sign-in 50/15 min, sign-up, forgot, resend, link
submissions) was multiplied by up to 65,536 for one person. Concretely:
- password spraying across *every* account at each account's own cap (60/hour), instead of 200/hour
  in total;
- keeping every account's hourly sign-in total used up (a lock-out for everyone, not just one person);
- each failed sign-in writes an audit row (kept a year) and up to three rate-limit rows, and costs a
  scrypt hash (~0.1-0.2 s of CPU, billed): a quick way to fill D1 (10 GB) and the CPU bill.

**Repro** (local, trusting `X-Forwarded-For`): 52 sign-ins from addresses inside one /64 → the 51st
is refused (the /64 limit holds); then 300 sign-ins from 300 different /64s of the same /48 → **0 of
300 refused**; the database grew by 300 audit rows plus their rate-limit rows.

**Fix**: a second, wider subject for IPv6 - its /48 (`rateLimitNetworkSubject()` in `src/ip.ts`;
none for IPv4) - checked first on sign-in (200 per 15 min), sign-up, forgot and resend (60 per hour
each) and link submissions (120 per 15 min), about four times the per-IP limits (a /48 is normally one
site). As before, an attempt a broader limit refuses isn't counted by the narrower ones. After the fix
the same run: 152 of 300 refused (200 allowed per /48, 52 used by the first part).

**Tests**: `test/rate-limit.test.ts` - "stops an attacker who rotates /64s inside one /48 …" and
"limits sign-up, forgot, resend and link submissions per /48 too"; `test/ip.test.ts` - the /48 subject.

### 4. Medium - the quota counts small rows at a third of their size

**Where**: `DOC_ROW_OVERHEAD` (64) and `docSize()` in `src/space-store.ts`; `SPACES_TOTAL_BYTES`.

**What**: a document counted its value + key + 64 bytes. Measured in SQLite (the same format D1
uses): a deletion (tombstone) or a tiny document with a short key takes **~180-194 bytes** on disk -
the space id is stored three times (row, key index, seq index), the writer's id, the numbers, cell and
page overhead - but was counted as **68**. Tombstones aren't limited in number (only by the quota).
So the global cap (8 GiB *counted*, meant to keep D1 under its 10 GB) is really reached at about
3.4 GiB counted: roughly 70 sessions' worth of 50 MiB of small rows - four accounts with 20 sessions
each, written at their write limits over a day or two. A full D1 stops **every** write - sign-in's
sessions and rate-limit counters included.

**Repro**: 100,000 tombstones / tiny documents written with 4-character keys into a fresh database:
counted 6,800,000 bytes, on disk 19,427,328 (2.86×); tiny live documents 2.58×.

**Fix**: `docSize = value bytes + 2 × key + 256` (the key sits in the row and in the primary-key
index). Measured margins with the fix (counted ÷ on disk): 1.39 for 3-character keys, 1.27 for 40,
1.11 for 120, 1.06 for the 200-character maximum. For normal data nothing changes noticeably (20,000
documents now cost 5 MB of overhead out of 50 MB instead of 1.3 MB). The capacity defaults (50 MiB,
20 sessions, 8 GiB) are untouched - see "For the owner to decide".

**Test**: `test/space-docs.test.ts` - "counts at least what tiny documents and deletions really take
on disk" (3,000 tiny documents in scattered order, 2,000 deleted; the space's counted size must be ≥
the database's growth in pages).

### 5. Low - write bodies parsed before any shape check

**Where**: `POST /spaces/:id/docs/write` in `src/spaces.ts` (8 MiB body limit).

**What**, two symptoms of the same gap:
- **Memory**: the whole 8 MiB body is `JSON.parse`d before anything is checked. Its shape matters far
  more than its size: 8 MiB of `{},` parses into **~170 MB** of objects (measured in V8; `[[]]` ~150 MB,
  a plain 8 MiB string only 16 MB) - more than a Worker isolate's 128 MB, where Cloudflare ends the
  isolate (with whatever other requests it was serving). Any confirmed account can do it (anyone can
  create a session and write to it). Local workerd doesn't enforce the 128 MB, so this could only be
  measured, not seen failing; it took 138 ms of CPU there before being refused as too big.
- **Depth**: a value nested more than 1000 levels deep is valid JSON to JavaScript but not to SQLite's
  `json_valid` (its limit is 1000 - D1 the same, checked on local D1). The CHECK constraint failed, the
  write loop took it for a lost race and tried three times, then answered **`503 busy` with
  `Retry-After: 1`** - telling clients to retry something that can never succeed.

**Fix**: `jsonShapeProblem()` in `src/validate.ts` - one pass over the text that skips strings, run
before `JSON.parse`: a value nested deeper than 1000 levels, or more than 500,000 objects and arrays in
one body, → `400 invalid_input` (`field: "ops"`). A localStorage value sent as a string counts as no
object at all. Cost: ~9 ms for a 7.6 MiB body (about the same as `JSON.parse`). The 8 MiB `{}` body is
now refused in ~10 ms without being built.

**Tests**: `test/space-docs.test.ts` - "refuses values nested deeper than 1000 levels, and bodies with
too many objects, before parsing them" (1000 lands, 1001 → 400, 500,001 arrays → 400, 600,000
brackets *inside a string* land and come back byte for byte) and the scanner's unit test;
`test/workers-smoke.ts` - 1000 deep lands in D1, 1001 → 400.

### 6. Low - a removed member comes back, as a manager, through an old request

**Where**: `removeMember()` / `leaveSpace()` in `src/space-store.ts`.

**What**: a player asks to be a manager; a manager removes that player (say, for wrecking the
scores). The request stays in the owner's list ("X asks to be a manager", nothing saying X was
removed) and in the site managers' `/admin` list. Approving it made X a member again - a manager, able
to write and delete every document.

**Repro**: as described; the approval answered `200` and X's role was `manager`. Someone who left
kept their pending requests too.

**Fix**: removing a member, or leaving, closes that person's pending requests in the space
(`superseded`), in the same transaction and only if they are really no longer a member (so a removal
the SQL refuses closes nothing). They can still ask again with an invite code.

**Test**: `test/spaces.test.ts` - "removing a member, or leaving, closes their pending requests …"
(also checks, at the store, that a refused removal leaves the request alone).

### 7. Low (development) - DNS rebinding reads the dev outbox and the repo

**Where**: `src/node/server.ts`, `GET /dev/outbox` in `src/app.ts`.

**What**: the dev server only listens on 127.0.0.1, but a web page can point a name of its own at
127.0.0.1 (DNS rebinding); the browser then treats the dev server as that page's own origin. While
`npm run dev` runs, any site the developer visits could read `GET /api/account/dev/outbox` - every
password-reset and confirmation link of the local accounts - and every file the static handler serves
(the whole repo except dotfiles, `node_modules` and `accounts/`). POSTs were already safe (the Origin
check), and no cookies are sent to the other name.

**Repro**: `curl -H 'Host: evil.example:4990' http://127.0.0.1:4990/api/account/dev/outbox` → 200
with the messages (the same against `wrangler dev`).

**Fix**: in development the Node server answers only `Host: localhost / 127.0.0.1 / [::1]` (403
otherwise, pages and API alike), and the dev outbox itself checks the same.
**Not fixable in our code for `wrangler dev`**: its proxy rewrites `Host`, the URL and even a foreign
`Origin` to the local upstream before the Worker sees them (checked with a throw-away echo Worker) -
don't leave `wrangler dev` running while browsing other sites.

**Tests**: `test/node-server.test.ts` - "in development, answers only requests addressed to
localhost"; `test/api.test.ts` - the dev outbox with foreign `Host` headers.

### 8. Low (live) - Turnstile's siteverify hostname not checked

**Where**: `src/turnstile.ts`.

**What**: siteverify says which site the check was solved on; only `success` was read. A token solved
on another page carrying our (public) site key - a copy of our sign-up page, or a widget whose
hostname list gets widened in the dashboard - counted. Cloudflare advises checking it. (Tokens can't be
replayed: siteverify refuses a second use.)

**Fix**: in production the answer's `hostname` must be one of the `ALLOWED_ORIGINS` hosts
(`turnstileHostnames()` in `src/config.ts`); development accepts any (Cloudflare's test keys answer
`example.com`). The pages set no `action`, so that isn't checked.

**Test**: `test/email.test.ts` - "accepts only a check solved on our own site …".

### 9. Low (hardening) - reserved JavaScript names as document keys

**Where**: `docKeyProblem()` in `src/validate.ts`.

**What**: `__proto__` (and `constructor`, `prototype`) fit the key alphabet. A client that copies
documents into a plain object by key (`cache[doc.key] = doc.value`) would have that object's prototype
replaced by whatever a manager wrote - a classic way into the app's logic. No app key has these names.

**Fix**: refused like the credential-looking keys (`400`, `field: "ops[i].key"`). The contract also
tells clients to keep documents in a `Map`.

**Test**: `test/space-docs.test.ts` - four new rows in the "document limits" table.

## What held up

- **Authorisation** (scripted, every route): an outsider gets `404` on all 15 space routes, with a body
  identical to an unknown space's; another space's request, member and invitation ids through your own
  space → 404; cancelling someone else's request, accepting an invitation for another address → 404;
  a player gets 403 on every manager route and sees no members/code/requests; a manager gets 403 on
  rename, transfer, delete, roles, removing the owner, manager invitations, approving a manager
  request, revoking (or downgrading by re-inviting) the owner's manager invitation, and `/admin`.
- **Mass assignment**: `role`, `ownerId`, `id`, `userId`, `__proto__`, `constructor` in bodies →
  `400` naming the field; `role: "owner"` isn't a choice.
- **Self rules**: nobody changes their own role (site managers included); the owner can't be removed
  (not even by a site manager), can't leave, can't transfer to themselves or to a non-member; a site
  manager can't approve their own request.
- **Deleted spaces**: invisible to their owner and members, their code finds nothing, a site manager
  sees them only through `/admin` and can't write to them; the requester's list hides them.
- **Races**, fired in parallel on Node and on workerd + local D1, 3 rounds each: one approval wins out
  of four at once; a manager's approval racing their demotion; two transfers plus a site manager's at
  once; a transfer racing a removal and the target leaving - always exactly one owner; 8 creations of
  one key - one wins; 6 writes that each fit the quota but not together - the quota holds; 10 parallel
  space creations past the limit - the limit holds. **TOCTOU**: 24 rounds per runtime landing a
  demotion between a manager's route check and their SQL - every answer matched the database (the
  `authority()` re-checks work).
- **Sessions**: `HttpOnly; SameSite=Lax; Path=/` (+ `Secure` in production), 32 random bytes,
  SHA-256 at rest, 30 days sliding / 90 days max; a copied cookie dies at sign-out and at a reset; a
  planted cookie value is ignored and replaced at sign-in (no fixation); reset and confirmation links
  work once.
- **Passwords**: scrypt N=2^15, r=8, p=3; a wrong password and an unknown email take the same time
  (130.8 ms vs 130.7 ms median on Node).
- **Enumeration**: sign-in, forgot, resend and invitations give the same answer and the same time for
  known, unknown and unconfirmed addresses (sign-up's `email_taken` is by design); join codes have 100
  bits and are rate-limited.
- **CSRF / cross-origin**: missing, `null`, look-alike (`localhost.evil…`, `localhost:4990.evil…`,
  `127.0.0.1.nip.io`), upper-case, `https://` and trailing-slash Origins refused; text/plain, form and
  multipart bodies → 415 on spaces (and a cross-site form post to `/login` → 403); `X-HTTP-Method-Override`
  and friends do nothing; no GET changes state; no CORS headers on any answer or preflight;
  `Cache-Control: no-store`, nosniff, CSP `default-src 'none'`, CORP/COOP on 200, 401, 403, 404, 413,
  415.
- **Input**: every SQL statement is prepared (the only interpolations are code constants and
  `authority()`'s fixed role lists); every regex runs on length-bounded input or is linear (no ReDoS);
  CR/LF in names is folded to a space before storage and refused in addresses (no header injection);
  lone UTF-16 surrogates round-trip and answers stay valid JSON; duplicate keys and `1e400` behave like
  `JSON.parse` (last wins / `null`), `baseVersion: 1e400` refused; `since`/`limit` reject negatives,
  `1e3`, hex and over-long numbers; encoded slashes, `%2e`, double encoding, case and trailing slashes
  route consistently with the body limits; chunked bodies over the limit are cut off, `Content-Length`
  + `Transfer-Encoding` together refused by Node, `Content-Encoding: gzip` isn't decoded (400).
- **Supply chain / repo**: `npm audit` 0 vulnerabilities; `npm audit signatures` 84 packages verified;
  all 158 lockfile entries come from registry.npmjs.org with integrity hashes; no secret files ever
  committed and no assigned secret values or key-shaped strings in the whole git history (the Turnstile
  *site* key and the D1 database id in `wrangler.jsonc` are public by design).
- **Production mode**: the dev outbox answers 404, HSTS is sent, dev mode refuses a network `--host`.
- **Not applicable here**: SSRF (no URL from a request is ever fetched; siteverify and the email APIs
  are fixed addresses), request smuggling on Workers (Cloudflare's front end terminates HTTP; Node's
  parser refuses CL+TE), XXE / deserialisation / file uploads / OAuth (none exist).

## Residual risks and recommendations

### For the owner to decide

1. **Capacity** (already an open question - defaults not changed). With honest counting, 8 GiB holds
   about 160 full sessions: eight accounts with 20 sessions each. Accounts are cheap to make (an email
   address each - one catch-all domain gives unlimited addresses - plus a Turnstile check), and a full
   database answers "the online database is full" to everyone's sessions. Suggestions, cheapest first:
   lower `SPACES_PER_USER` to 3-5 until there's demand; a Cloudflare alert on the D1 size; later, let
   only approved accounts create sessions. A stronger guard would read D1's real size (`meta.size_after`
   on every query result) and stop session writes at ~9 GB whatever the counts say.
2. **Turnstile on sign-in** (from the earlier review, still open). Targeted lock-out of one account is
   still possible from two networks (60 wrong passwords an hour), and your address is public in the
   repo. Showing Turnstile after a few failures, instead of refusing, ends that. Until then a Cloudflare
   rate-limiting rule on `/api/account/login` helps against floods.
3. **The confirmation page could ask for the account's password** (pages change, not done here). Finding 1
   protects site managers, but an ordinary person who confirms an account someone else made for their
   address still hands that account over - including invitations sent to their address.
4. **`__Host-` cookie prefix** (`__Host-pmc_session`): stops any subdomain (a future `www`, a preview
   site) from planting a session cookie - which would sign a visitor into the attacker's account, whose
   app could then upload that visitor's local data into the attacker's session. It signs everyone out
   once, so it's your call.
5. **A leaked invite code** lets strangers fill a session's 200 pending requests; the owner then denies
   them one by one (120 actions per 10 minutes). A "deny all" button on `/manage`, or regenerating the
   code also closing pending join requests, would end it.
6. **Privacy policy**: owners and managers see members' and requesters' email addresses, and a new
   manager sees the audit trail's past requesters (a year); the audit logs keep IP addresses.

### Smaller observations (not changed)

- The global `SPACES_TOTAL_BYTES` check and the member / membership / document-count limits are read
  just before the write, not inside its transaction: parallel writes can overshoot them slightly (by
  about the number of parallel requests). The per-space quota *is* checked inside the transaction.
- Reads are generous: a member may fetch up to 900 answers of ~6 MB per 5 minutes; fine today, worth
  watching on D1's rows-read and egress once there are many sessions.
- The manager-request notices (30 a day to the site manager) and invitations (3 a day per address,
  50 a day per user) can be triggered by sock-puppet accounts up to those caps; the emails carry no
  typed text, so the risk is annoyance and sender reputation.
- The daily clean-up recounts every session's size in one D1 transaction; as data grows it will take
  longer and hold up other writes (sign-in) while it runs - split it into chunks before it matters.
- The credential-key filter is a safety net: a key sent `b64:`-encoded, or a token inside a value,
  passes it. The app must keep secrets out itself (the contract says so).
- `wrangler dev --local-upstream` also rewrites a foreign `Origin` to the local server, so the
  Origin check means nothing under `wrangler dev` (development only).
- **For the app-sync builders**: every new generation of a big value's parts leaves its old parts as
  tombstones counted against the quota for 30 days - re-splitting a 6 MB value every 2 seconds of a
  game night fills tens of MB (the contract now says so). Session names, player names, emails and
  document values are other people's text: render them as text, keep documents in a `Map`.
- **For the `/manage` and `/admin` pages** (next pass): show `/admin`'s 403 `message` (it tells the
  admin about "Forgot password"); escape every name; keep the join code out of analytics.

## Changed files

`accounts/src/app.ts`, `spaces.ts`, `space-store.ts`, `store.ts`, `ip.ts`, `rate-limit.ts`,
`email.ts`, `turnstile.ts`, `validate.ts`, `config.ts`, `worker.ts`, `node/server.ts`, `node/cli.ts`;
`accounts/migrations/0003_password_reset_proof.sql` (new); the tests (`api`, `email`, `ip`,
`node-server`, `rate-limit`, `space-docs`, `spaces`, `helpers`, `space-helpers`, `workers-smoke`);
`accounts/README.md`, `accounts/wrangler.jsonc` and `.dev.vars.example` (comments only),
`docs/sessions-api.md`, `docs/accounts.md`, and this report.

**To deploy** (owner), in this order: (1) `cd accounts && npx wrangler d1 migrations apply DB --remote`
- it applies every migration not yet there (0002 and 0003); **migrate before deploying**: the new code
reads `users.password_reset_at` on every sign-in, so code without the column would break sign-in;
(2) `npx wrangler deploy` - note this deploys the shared-sessions routes too (they are in the same
Worker); (3) "Forgot password" once with lucas1313@gmail.com.
