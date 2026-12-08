# Accounts backend

The sign-up / sign-in system for paying customers (later) lives in [`accounts/`](../accounts/): a
separate TypeScript service (Hono) with its own database, running on Cloudflare Workers + D1 in
production and on Node.js + SQLite locally. It is not part of the public site build; the Worker
answers `poolmastercounter.com/api/account/*` since 2026-12-06.

- API: `/api/account/*` (signup - with the phone number since 2026-12-07 -, login, logout, me, phone change, password forgot/reset/change, email verify/resend).
  A confirmed email address is required to sign in (see below).
- 🔑 Passkeys (2026-12-08, the owner: "yes to passkey"): sign in with Face ID, Touch ID, the device's PIN or a security
  key, no password - `/api/account/passkeys/*`, signin.html's button and email-box offer, account.html's 🔑 Passkeys
  card. Contract, security review and deploy order: [`docs/passkeys.md`](passkeys.md).
- Run locally with the pages on the same origin: `cd accounts && npm ci && npm run dev` → http://localhost:4900
- Everything else (security design, schema, environment variables, deploy steps): [`accounts/README.md`](../accounts/README.md)
- Shared sessions (the full version's online database mode): `/api/account/spaces/*` and
  `/api/account/admin/*` - the contract is [`docs/sessions-api.md`](sessions-api.md); see "Shared
  sessions" below.
- Tests: `cd accounts && npm test && npx tsc --noEmit` (358 tests), `npm run test:workers` (the real
  Workers runtime, local D1, no login), and from the repo root `node tests/probe_account_pages.js`
  (the pages against a fake backend, 106 checks) and `node tests/probe_accounts_e2e.js` (the pages
  against the real backend in headless Chrome, emailed links read from the dev outbox, 56 checks).

## Confirmed email required (2026-12-06)

The owner: "require a confirmed email address". An account can't be used until its address is
confirmed:

| | Before | Now |
|---|---|---|
| `POST /signup` | `201 { user }`, signed in | `201 { user, confirmationSent: true }`, **no session**; the page shows "📧 Check your email" (the address, Send it again, Sign in) |
| `POST /login`, unconfirmed address | `200`, signed in | right password: `403 { error: "email_not_verified", message }`, no session; wrong password: `401 invalid_credentials` as before (the password is checked first, with the same work for unknown emails). The page: "Confirm your email address first - we sent you a link when you signed up" + Send the link again |
| `POST /email/resend` | signed in only; `alreadyVerified` | `{ email, turnstileToken? }`, no session needed; always `202 { ok: true }` (unknown, confirmed or disabled alike - no enumeration); a link only to an existing unconfirmed account; 5 per email / 20 per IP an hour; Turnstile when on |
| verify-email.html | confirmed as the page opened | confirms only when "Confirm my email" is pressed (a mail scanner opening the link confirms nothing); then "Sign in" (or "Go to my account" if a session exists). Confirming never signs in |
| `POST /email/verify` | `200 { user }` | the same; also deletes any session the account had (none can exist) |
| `POST /password/reset` | confirms + signs in | unchanged: the link proves the address |
| `/me`, `/password/change` | | refuse a session whose user isn't confirmed (`403 email_not_verified`) and end it - defence in depth |
| account.html | "Not confirmed yet" + Resend | gone: a signed-in user is always confirmed |
| the email | | "…then you can sign in. … If you didn't create this account, ignore this email." |

## Shared sessions - the online database (2026-12-06)

The owner: *"in the full version, I would like the option to be using the DB or the local (default).
If we are using the db, we need security access permissions, and the capability to create named
sessions … the session creator should be the session manager or can name sub managers … permission to
be manager should be requested to either session owner or to me lucas1313@gmail.com site manager … a
special page to manage all managers and sessions … if someone decides to use the DB, all local data
should be in the db, including imported data."*

The backend part is done (`accounts/src/spaces.ts`, `src/space-store.ts`, `migrations/0002_spaces.sql`;
the contract for the app's storage switch, the `/manage` and `/admin` pages and the security pass is
[`docs/sessions-api.md`](sessions-api.md)). A "session" is a **space** in the code (the sign-in table is
already called `sessions`):

- **Roles**: one `owner` (the creator; renames, deletes, transfers, names and removes managers),
  `manager`s (manage players and their requests and invitations, link members to roster names, read and
  write the data), `player`s (read the data, leave). **Site managers** = confirmed accounts whose address
  is in `ADMIN_EMAILS` (`lucas1313@gmail.com`): everything on every space, plus `/admin` (all spaces,
  deleted ones and restoring, pending manager requests, all managers, account lookup, the audit trail).
- **Getting in** (since 2026-12-07 - and the pages call a space a **Club**): the invite code (20
  characters, shown to owners and managers, regenerated at will) makes whoever types it a *player at
  once*; asking to be a manager goes to the owner or a site manager, who get a short email (no token, no
  names). Without a code: **request an invitation** - a manager's email address and your player name; the
  answer is the same whatever the address, and a manager gets a one-time link that adds you in one click (3
  requests ever per address and requester, 10 a day per address, 10 a day per requester). Owners and
  managers can also invite by email - or ➕ from the Club's contacts - and the invitation becomes a
  membership as soon as its address signs in (the answer never tells whether an account exists).

## The phone number (2026-12-07)

The owner: *"in the signin for an account, I need the email and the phone number of the person registering
and a notification to say that we will send game ressults and invitations using these."*

- **Sign-up** asks for it (required; `type="tel"`, `autocomplete="tel"`), with the notice above the button:
  "We'll use your email and phone number to send you game results and invitations." `POST /signup` needs
  `phone`: a `+` first if typed, then 7-15 digits with spaces, dashes, dots or brackets between them;
  stored normalised (`+15550100000`) with `users.contact_notice_at`. Never unique: "already used" would tell
  who has an account.
- **account.html** shows it and changes it (`POST /phone/change`, Origin-checked, 10 per 15 minutes); an
  account made before (the owner's, for one) sees "Add your phone number" with the same notice.
- **Who sees it**: the person (`GET /me`) and the site manager (`/admin` › Accounts › Their Clubs). Never a
  Club's owner, managers or players; never an email, a log line or the audit trail (`phone_changed` has no
  detail). Migration `0005_user_phone.sql`.
- **The data**: each localStorage key / IndexedDB value is a document; writes are all-or-nothing with
  versions (a conflict sends back the current value), devices poll for changes with a cursor; values up
  to 1.5 MB, bigger ones in parts; 50 MB per space, 20 spaces per owner, 8 GiB all together.
- **Soft delete**: a deleted space disappears at once, a site manager can restore it for 30 days, then
  the daily cron purges it.
- Every change of who may do what is in an audit trail (`space_events`).
- 127 new tests (the permission matrix of every endpoint × 7 kinds of caller, IDOR, role fields in
  bodies, approving your own request, races, invitations, limits, quotas, sync), and the Workers smoke
  test does a space round trip on workerd + D1.

For the owner to decide or know:

1. **Before turning it on**, make sure lucas1313@gmail.com's account was created and confirmed by you.
   Someone could have signed up with your address first and waited for you to click "Confirm my email"
   in their confirmation email; with `ADMIN_EMAILS` that account would be a site manager. If in doubt,
   use "Forgot password" on it once: the reset gives you the password and signs out everyone else.
2. **Capacity**: a Cloudflare D1 database stops at 10 GB, and sign-in lives in the same one. With 50 MB
   per session and 20 sessions per owner, 8 owners filling theirs reach the 8 GiB cap
   (`SPACES_TOTAL_BYTES`), after which writes to sessions answer "the online database is full" (sign-in
   keeps working). Lower `SPACE_QUOTA_BYTES` / `SPACES_PER_USER` in `wrangler.jsonc`, or allow sessions
   only for approved accounts, before many people use it.
3. **What's shared**: every player of a session can read all of its data. API keys and tokens are
   refused by the server; contacts (`poolMasterCounter.contacts.v1`) would be readable by every player.
   Owners and managers see members' and requesters' email addresses.

## Red-team pass on Clubs joining, invitation requests and the phone number (2026-12-07)

The third pass, on the changes that let anyone with the code in at once, invitations join by themselves,
"request an invitation" and the phone number - local Node + SQLite and workerd + local D1 only:
[security-review-2026-12-07-clubs-join.md](security-review-2026-12-07-clubs-join.md). Fixed in `accounts/`, each
with a test that fails without its fix: a removed member walked straight back in with the code they knew; an
invitation waiting for them, or one a removed manager had sent, brought people back by itself; on D1, removing
or leaving as a member linked to a roster name answered 409 and skipped the audit row the "left" rule reads (so
the next invitation pulled them back in); the invitation request's email carried the requester's address (text
its owner picks). The rest held: token, races, timing, limits, phone. **For the owner**: decisions at the end
of the report (hand-overs without consent, leaked codes). No new migration.

## Red-team pass on shared sessions and sign-in (2026-12-06, evening)

A second review, attacking the spaces backend and the live sign-in system on local instances only
(Node + SQLite, and workerd + local D1): [security-review-2026-12-06-spaces.md](security-review-2026-12-06-spaces.md).
Fixed in `accounts/` (each with a regression test that fails without its fix): a site manager now
needs a password set once with "Forgot password" (an account pre-registered with the admin's address
and confirmed by mistake was a site manager); no typed name in the emails (it was attacker-chosen text
from our domain - live); per-IPv6-/48 limits on sign-in, sign-up, forgot, resend and links (one /48
held 65,536 "IPs" - live); the session quota counts rows as they really take on disk (small rows were
counted at a third, so the 8 GiB cap didn't keep D1 under 10 GB); write bodies' shape checked before
parsing (memory, and "503 busy" for deep values); Turnstile's hostname checked (live); dev servers
answer only `localhost` (DNS rebinding); removing a member closes their pending requests; reserved
key names refused. **For the owner**: after deploying, use "Forgot password" once with
lucas1313@gmail.com (site-manager rights switch on only then); the report's last section lists what
needs a decision.

## Security review (2026-12-06)

A review of the backend and the six account pages before anything goes live, with an end-to-end test
of the pages against the real backend (`tests/probe_accounts_e2e.js`, 44 checks).

What was sound already: scrypt (N=2^15, r=8, p=3, per-hash salt, optional pepper, rehash on sign-in);
32-byte random session / reset / verification tokens stored only as SHA-256, single use, expiring; a
new session on every sign-in (no fixation); every SQL statement parameterized; `account_data` reached
only through the session's account id; an Origin check on every POST plus SameSite=Lax; the same
answer and the same hashing work for a wrong password and an unknown email; forgot always 202;
generic 500s; no `innerHTML` in the pages; reset / verify codes out of the address bar, Referer and
analytics; `npm audit`: 0 vulnerabilities.

Fixed:

| Severity | What | Fix |
|---|---|---|
| Medium | `login?next=/.//evil.example` sent the user to evil.example after signing in: the browser tidies the path into `//evil.example`, which `location.replace()` takes for another site | `next()` in js/account-client.js refuses a path starting with two slashes |
| Medium | Every per-IP rate limit could be stepped around over IPv6 by changing the last 64 bits of the address | per-IP limits count an IPv6 address by its /64 (accounts/src/ip.ts) |
| Medium | 10 wrong passwords per 15 minutes from anywhere locked the real owner out of their account | sign-in limited per email *from one IP* (10 / 15 min) plus per email in total (60 / hour); a refused attempt isn't counted by later limits, so one IP can't reach the total |
| Medium | The forgot page said "we've sent a link" after a failed Turnstile check (and any 400 / 403 / 500), though nothing was sent | every non-202 shown as the error it is (none of them depends on the account existing) |
| Medium | Node development mode (the default) on a network address would hand every password-reset link to anyone through `/dev/outbox` | development mode refuses a non-localhost `--host` |
| Low | Enter pressed before the page's script loaded (slow line) put `?email=…&password=…` in the address | every account form is `method="post"` |
| Low | A password change kept the current session token (a copied cookie of that session survived) | a change signs out every session and gives this browser a new token |
| Low | A sliding session could live forever | 90-day cap after sign-in |
| Low | `--trust-proxy` believed a client's own `CF-Connecting-IP` behind a non-Cloudflare proxy | `--trust-proxy cloudflare` or `x-forwarded-for`, never both |
| Low | Resend's `alreadyVerified` was shown as "Sent" | shown as "confirmed", the page brought up to date |
| Low | No timeout on Turnstile siteverify; invisible characters accepted in email addresses; account pages could be framed by other sites | 10 s timeout (fails closed); zero-width / soft hyphen / BOM refused; account-client.js hides a page framed by another site |

Contract questions from the pages, settled: forgot with a failed Turnstile → the page was wrong (fixed
above); password/change answers 401 for both "not signed in" and "wrong current password" - by
design, told apart by `error` (`not_signed_in` / `invalid_credentials`), the page now checks the
code only; email/verify works with or without a session (both tested end to end); resend's
`alreadyVerified` → the pages were wrong (fixed above; since the confirmed-email change,
resend takes an address and answers the same for any, so there's no `alreadyVerified` any more).

## Before going live: for the owner to decide

1. **Workers Paid plan** ($5 a month) - required, checked against Cloudflare's limits page: the Free
   plan allows 10 ms of CPU per request, a password hash takes ~0.2 s (measured in workerd); Paid
   allows 30 s by default. 30 million CPU-ms a month are included, ~150,000 hashes.
2. **Security headers on the account pages** - the site Worker serves them as static files with no
   headers. A `_headers` file in the built site (frame-ancestors / X-Frame-Options against
   clickjacking, HSTS, nosniff) needs a change to `tests/publicbuild/build-public.js` - see
   accounts/README.md, deploy step 11.
3. **Analytics on the account pages** - js/analytics.js (Google Analytics, or a Tag Manager container
   pasted on a device) runs on the pages where passwords and reset codes are typed. Nothing typed is
   sent, but any script on the page could read the fields; a Tag Manager container can inject
   scripts. Safest: no analytics script on these six pages.
4. **Turnstile** - turn it on (sign-up, forgot), and consider it on sign-in too: today sign-in relies
   on the per-IP limits against password spraying, and an attacker with two or more networks can
   still use up an account's hourly total (60) and keep its owner out for the hour (they can still
   get in with "forgot password", which clears it). Showing Turnstile after a few failures instead of
   refusing would end that.
5. **Unconfirmed accounts** - done (2026-12-06, above): no account can be used before its address is
   confirmed, and the verify page has a "Confirm my email" button. Still true: anyone can *create* an
   account with someone else's address (it can't be used; the owner gets it with "forgot password",
   or by signing up - `email_taken` - then "forgot password"). If the owner of the address presses
   "Confirm my email" for an account they didn't make, whoever made it knows its password and can
   sign in: the email says to ignore it, and the page could ask for the account's password before
   confirming if that's not enough.
6. **Before paying customers**: account deletion and data export (GDPR), "sign out everywhere",
   and - if email changes are added - re-confirmation of the new address, a notice to the old one,
   retiring outstanding reset / verify links, and the current password asked for (reset links today
   aren't tied to an address, and a reset marks the current address confirmed). The audit log keeps
   IP and browser for a year: say so in the privacy policy.
7. **Smaller hardening, optional**: `__Host-` cookie prefix (no subdomain could plant a session
   cookie), HSTS `includeSubDomains`, add `www` to `ALLOWED_ORIGINS` or redirect it, and keep D1 read
   replication off (or use its Sessions API from the primary) so sign-in never reads stale rows.
