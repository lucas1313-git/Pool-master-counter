# Accounts backend

The sign-up / sign-in system for paying customers (later) lives in [`accounts/`](../accounts/): a
separate TypeScript service (Hono) with its own database, running on Cloudflare Workers + D1 in
production and on Node.js + SQLite locally. It is not part of the public site build and is not
deployed yet.

- API: `/api/account/*` (signup, login, logout, me, password forgot/reset/change, email verify/resend).
  A confirmed email address is required to sign in (see below).
- Run locally with the pages on the same origin: `cd accounts && npm ci && npm run dev` → http://localhost:4900
- Everything else (security design, schema, environment variables, deploy steps): [`accounts/README.md`](../accounts/README.md)
- Tests: `cd accounts && npm test && npx tsc --noEmit` (164 tests), `npm run test:workers` (the real
  Workers runtime, local D1, no login), and from the repo root `node tests/probe_account_pages.js`
  (the pages against a fake backend, 97 checks) and `node tests/probe_accounts_e2e.js` (the pages
  against the real backend in headless Chrome, emailed links read from the dev outbox, 51 checks).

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
