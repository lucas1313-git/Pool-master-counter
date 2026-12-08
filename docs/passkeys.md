# Passkeys - the contract and its security review

Sign in with **Face ID, Touch ID, the device's PIN or a security key**, with no password and no email typed. A
**synced passkey** (iCloud Keychain, Google Password Manager) works on every device that shares the keychain, for
example the owner's iPhone, iPad and Mac. The owner, 2026-12-08: *"yes to passkey"*.

- Code: [`accounts/src/passkeys.ts`](../accounts/src/passkeys.ts) (routes and WebAuthn) and
  [`accounts/src/passkey-store.ts`](../accounts/src/passkey-store.ts) (SQL). Schema:
  [`accounts/migrations/0007_passkeys.sql`](../accounts/migrations/0007_passkeys.sql).
- Pages:
  - `signin.html`: 🔑 Sign in with a passkey, and the passkey offered in the email box;
  - `account.html`: the 🔑 Passkeys card;
  - `js/account-client.js`: `PMCAccount.passkeys`.
- Tests:
  - `accounts/test/passkeys.test.ts`, which uses a software authenticator from `accounts/test/passkey-helpers.ts`
    (node:crypto keys, the browser's answers built by hand);
  - the passkey steps of `accounts/test/workers-smoke.ts` (on workerd + D1);
  - `tests/probe_passkeys.js` (the real pages and backend in Chrome, with CDP's virtual authenticator).

Passkeys are **an extra way in, not a second factor**. The password keeps working, and every account still has one.

## The library: @simplewebauthn/server 14.1.0

WebAuthn's checks come from [`@simplewebauthn/server`](https://github.com/MasterKale/SimpleWebAuthn) (MIT, maintained,
widely used), pinned at `14.1.0`. It runs on WebCrypto with no `node:` modules. I verified it under Node's test runner
and on workerd: `npm run test:workers` registers an ES256 and an RS256 passkey, signs in, and refuses a replay and a
stale counter, through the real Worker bundle.

**Why not a hand-written verifier:**

- The library checks the origin, the rpId hash, the flags (user present and verified), the signature and the counter.
  It also handles every attestation format a browser or security key may send, and the edge cases (extension data,
  backup flags, RSA key shapes) that a minimal CBOR/DER reader is likely to get subtly wrong.
- A login system is where a small parsing bug becomes an account takeover.

**What it costs:**

- 25 packages in the dependency tree (`@peculiar/*` ASN.1/X.509, `tsyringe`, `reflect-metadata`), all from the same
  well-known authors. `npm audit` reports 0 vulnerabilities.
- The Worker grows from 409 KiB (94 KiB gzipped) to 1,139 KiB (228 KiB gzipped). That is far under Workers' limits
  (3 MB Free, 10 MB Paid, gzipped).

**What this code adds around the library** (in `passkeys.ts`):

- Challenges are single-use and of one kind. A registration challenge is only for the user it was given to.
- The rpId and the expected origin are derived as described below.
- `crossOrigin: true` is refused.
- The user handle must belong to the passkey's owner.
- The counter is written with a compare-and-set.
- The password is checked before a passkey is added.
- A passkey sign-in ends exactly like a password sign-in.

## The relying party

- **rpId** = the host of `APP_ORIGIN`: `poolmastercounter.com` in production, `localhost` for local runs. It comes
  from the configuration and **never from the request's Host header**.
- **The origin a ceremony may come from** = this request's own `Origin` header. That header must pass all of these:
  - it is in `ALLOWED_ORIGINS` (the CSRF check every POST already has);
  - its host is the rpId or under it;
  - it uses `https`. Plain `http` is accepted only for `localhost` in development: browsers allow WebAuthn there,
    and `127.0.0.1` can't be an rpId.

  Anything else answers `400 passkey_unavailable`.
- If `www.poolmastercounter.com` is ever added to `ALLOWED_ORIGINS`, passkeys made on the bare domain work there too,
  because the rpId is the parent domain.

## Endpoints

All are under `/api/account`. The ground rules are those of [sessions-api.md](sessions-api.md#ground-rules-for-every-client):

- every POST carries an allowed `Origin` (otherwise `403 origin_not_allowed`);
- every POST sends `Content-Type: application/json` (otherwise `415`);
- the body is a JSON object with only the listed fields (otherwise `400 invalid_input`, with `field` naming the
  extra one);
- bodies are at most 16 KB.

Errors look like `{ error, message, field?, retryAfter? }`.

**Signed in** (otherwise `401 not_signed_in`; an unconfirmed address gets `403 email_not_verified` and its session is
ended):

| Method and path | Body | Success | Errors |
|---|---|---|---|
| `GET /passkeys` | | `200 { passkeys: [Passkey], max: 10, rpId, userHandle }`, oldest first | |
| `POST /passkeys/register/options` | `{ currentPassword }` | `200 { options }`, the `PublicKeyCredentialCreationOptionsJSON` (see below) | `401 invalid_credentials` (`field: "currentPassword"`, audited), `409 limit_reached` (10 already), `400 passkey_unavailable`, `429` |
| `POST /passkeys/register/verify` | `{ credential, name? }`, where `credential` is the `RegistrationResponseJSON` | `201 { passkey }`; the address is emailed "A passkey was added" | `400 passkey_failed` (any check), `400 passkey_expired` (over 5 min), `409 limit_reached`, `409 conflict` (credential already saved), `400 invalid_input` (`field: "credential"` or `"name"`), `429` |
| `POST /passkeys/:id/rename` | `{ name }` (`""` or `null` clears it) | `200 { passkey }` | `404 not_found` (also for another user's passkey), `400 invalid_input`, `429` |
| `POST /passkeys/:id/delete` | `{}` | `204` | `404 not_found` (also for another user's passkey), `429` |

The registration options always contain:

- `rp: { id: rpId, name: "Pool Master Counter" }`;
- `user: { id, name, displayName }`: `id` is the user handle, `name` the email, `displayName` the name (or the email
  when there is no name);
- `pubKeyCredParams`: ES256 (-7) and RS256 (-257);
- `authenticatorSelection: { residentKey: "required", userVerification: "required" }`;
- `attestation: "none"`;
- `excludeCredentials`: the user's passkeys;
- `timeout: 300000`.

**Anyone:**

| Method and path | Body | Success | Errors |
|---|---|---|---|
| `POST /passkeys/login/options` | `{}` | `200 { options }`: `{ challenge, rpId, allowCredentials: [], userVerification: "required", timeout: 300000 }` | `400 passkey_unavailable`, `429` |
| `POST /passkeys/login/verify` | `{ credential }`, where `credential` is the `AuthenticationResponseJSON` | `200 { user }` and the `pmc_session` cookie, **exactly as `POST /login`**: the browser's old session is dropped, the audit entry is `login` with detail `passkey`, email invitations are joined, and the per-email password counter for this IP is cleared | `401 passkey_failed` (bad signature, used or unknown challenge, counter not moving forward, wrong user handle, disabled account: one answer), `400 passkey_expired`, `401 passkey_unknown` (no such passkey any more), `403 email_not_verified` (said only after the passkey checks out, as `/login` does after the password; no session), `400 invalid_input`, `429` |

**The Passkey object:**

```
{ id, name, provider, synced, createdAt, lastUsedAt, credentialId }
```

- `id`: a random UUID. Paths use it, never the credential id.
- `name`: what the person typed, or `null`.
- `provider`: a brand name (for example "iCloud Keychain" or "Google Password Manager"), taken from the AAGUID through
  a small table in `passkeys.ts`, or `null`. The page shows `name || provider || "Passkey"`.
- `synced`: the BS flag.
- `lastUsedAt`: `null` until the passkey is first used.
- `credentialId`: given so the page can tell the browser which passkeys still exist
  (`PublicKeyCredential.signalAllAcceptedCredentials`).

**User handle** = the user's random UUID as UTF-8 bytes, base64url. It is the same for all of a user's passkeys, so
an authenticator keeps one entry per account. It contains no email or name.

**Rate limits** (`src/rate-limit.ts`):

| Limit | Value |
|---|---|
| Challenges (both kinds of options) | 120 per IP and 480 per IPv6 /48, per 15 min |
| Sign-in attempts | 50 per IP and 200 per /48, per 15 min |
| Add a passkey (options and verify) | 20 per user per hour |
| Rename and delete | 60 per user per 15 min |

## Storage (migration 0007)

- `passkeys`:
  - `id` (UUID), `credential_id` (unique), `user_id → users` (cascade);
  - `public_key` (COSE, base64url), `sign_count`, `transports` (JSON);
  - `name`, `aaguid`, `backed_up`, `created_at`, `last_used_at`.
- At most **10 per user**. The cap is enforced inside the INSERT itself, so two registrations at once can't pass it.
- `passkey_challenges`:
  - `challenge_hash` (SHA-256; the challenge itself is never stored);
  - `kind` (`register` / `login`), `user_id` (registration only), `created_at`, `expires_at` (+5 min).

  Each challenge is taken with `DELETE ... RETURNING`, so it can be used exactly once even by two requests at the same
  moment. Expired rows are deleted whenever a challenge is made, and by the daily cron (`store.ts cleanup`). Making a
  registration challenge retires that user's older ones.

## The pages

- **signin.html:**
  - The email field has `autocomplete="username webauthn"`. Where `isConditionalMediationAvailable()` is true, a
    conditional `navigator.credentials.get` waits, so Safari and Chrome offer the passkey right in the email box. It is
    renewed every 4 minutes, before its 5-minute challenge runs out.
  - The 🔑 button aborts that waiting request, runs a modal one, and re-arms the offer afterwards.
  - An offer that couldn't start (no backend, rate limited, the browser said no) is **not** retried by itself, so the
    page never loops requests.
  - On success the page goes where a password sign-in goes (`?next=` with the same rules, otherwise the scoreboard).
  - `passkey_unknown` also calls `PublicKeyCredential.signalUnknownCredential`, so a browser that supports it drops
    the stale passkey.
- **account.html, the 🔑 Passkeys card:**
  - the list shows each passkey's name, a "Synced" badge, when it was added and when it was last used;
  - ✏️ Rename and 🗑 Remove, with Remove asked first, in place;
  - 🔑 Add a passkey asks for the password first;
  - after every load it calls `signalAllAcceptedCredentials`.
- **Feature detection:** both pages check `isSecureContext`, `PublicKeyCredential` and `navigator.credentials`, and
  that `GET /config` says `passkeys: true` (a backend with these routes).
  - Without them, sign-in shows no passkey button.
  - The card is hidden unless the account already has passkeys. In that case it shows them, without "Add", so they can
    still be renamed or removed.
- Every word is in all five languages (`acct.*passkey*` keys).

## Security self-review (2026-12-08)

**Account takeover paths:**

1. **A stolen session plants a passkey.** This covers a copied cookie, or a script injected into one of our pages that
   calls the API with the victim's cookie. A passkey made this way would **survive a password change and a reset**: a
   persistent back door.
   - *Mitigation:* `register/options` requires the account's **current password** (scrypt-checked, audited when
     wrong, 20 tries per hour per user). The challenge it returns is bound to that user, valid for 5 minutes and
     single-use. A script holding only a session can't get one.
   - The address is also **emailed** each time a passkey is added. The email has no name and no token, only a link to
     the account page, and it says: if you didn't add it, remove it and change your password.
   - *Residual:* an attacker who has both the session and the password can add one; they already own the account.
     The email is the detection.
2. **Passkeys and password recovery.** "Forgot password" signs out every session, but **keeps passkeys** (as Google
   and GitHub do). Someone recovering from a takeover must also remove unknown passkeys on the account page, which
   the email tells them. *Owner decision, open:* should a reset delete all passkeys? That is safer after a takeover,
   but a user who only forgot their password on a non-Apple device would lose their iCloud passkeys too.
3. **A forged registration.** With `attestation: "none"`, the server can't prove a passkey lives in real hardware: any
   client holding a session and the password can register a software key. This is inherent to consumer passkeys and
   is acceptable, because registration needs the password (point 1). The credential id is UNIQUE, so nobody can
   register a second copy of an id that already exists. Credential ids are random authenticator output and can't be
   predicted to pre-empt someone else's.
4. **Signing in as someone else.** The passkey is looked up by credential id alone, and its row names exactly one
   user. The signature must verify with **that row's** public key. If the authenticator returns a user handle, it must
   be that user's. No field in the request can choose the user.
5. **Cloned authenticators.** A counter that doesn't move forward (when either side is non-zero) is refused, and the
   counter is written with a compare-and-set, so two sign-ins with the same counter at once can't both pass. They are
   audited as `passkey_counter`. Synced passkeys always report 0 and are allowed.
6. **Disabled accounts and unconfirmed addresses** get what `/login` gives them. A disabled account gets the generic
   failure. An unconfirmed address gets `403 email_not_verified` only after the passkey has checked out, with no
   session. The API can't give such an account a passkey anyway: registering needs a confirmed session.
7. **Phishing.** WebAuthn binds every answer to the origin (clientDataJSON) and the rpId (authenticator data hash), and
   both are checked. A look-alike domain gets nothing usable. Answers made inside another site's frame
   (`crossOrigin: true`) are refused, and the account pages are never frameable (`X-Frame-Options: DENY`,
   `frame-ancestors 'none'` in the public build's `_headers`).

**Enumeration:**

- Sign-in options take no email and list no credentials (`allowCredentials: []`, discoverable credentials only).
  Nothing about any account is said before a passkey is used.
- `passkey_unknown` reveals only that a presented credential id isn't stored. The id came from the caller's own
  authenticator, and is random and not linked to an email.
- Rename and delete answer the same `404` for a passkey that doesn't exist and for another user's (tested).
- `GET /passkeys` lists only the caller's own passkeys.

**CSRF:**

- Every POST passes the Origin check (`ALLOWED_ORIGINS`) and must say `Content-Type: application/json`, which an HTML
  form or a "simple" cross-site request can't produce. The cookie is `SameSite=Lax; HttpOnly; Secure`.
- A forged cross-site sign-in can't happen: an attacker can't make the victim's browser post an assertion to our
  origin, and the assertion's own origin check would fail anyway.

**Challenge reuse:**

- Each challenge is 32 random bytes, stored only as a hash, and taken atomically **before** verification, so a failed
  attempt uses it up too.
- It expires after 5 minutes (`passkey_expired`).
- It has one kind: a registration challenge can't sign in, a sign-in challenge can't register, and clientData's
  `type` is checked as well.
- A registration challenge belongs to one user, and a newer one retires the older.
- Replays of a whole answer, a fresh signature over a used challenge, and a made-up challenge are all refused
  (tested).

**Other checks:**

- User verification is **required** on both ceremonies (the UV flag), and so is user presence. A bare tap on a
  security key without a PIN is refused.
- The credential is read into a fresh object of known fields, with base64url and length checks. Only the body's top
  level is strict, because browsers add new fields inside `credential`.
- The id the browser gives must equal the credential id inside the authenticator data.
- Passkey names are untrusted text: at most 60 characters, no control or invisible characters, rendered with
  `textContent`, and never put in an email.
- The library's error messages, which quote request values, are never logged. The audit trail keeps only short
  reason codes.

**Not verified:**

- Real devices: iPhone/iPad Face ID, Mac Touch ID, iCloud Keychain sync, Android/Google Password Manager, a hardware
  security key, Windows Hello RS256.
- Safari's conditional UI in particular.

Everything was tested with node:crypto keys and Chrome's virtual authenticator, which produces the same CBOR and DER
a real authenticator does. That covers the protocol, not the devices.

## Deploying (for the owner)

The order matters: migration, then Worker, then site.

1. `cd accounts && npx wrangler d1 migrations apply DB --remote` (adds `0007_passkeys.sql`: two new tables,
   additive, safe for the running Worker).
2. `npx wrangler deploy`. The Worker now has the `/passkeys/*` routes and the challenge clean-up in the daily cron.
3. Push the site: `signin.html`, `account.html`, `js/account-client.js`, `css/account.css` and `languages/*.json`,
   cache-busted as `?v=20261208pk1`.

The pages show their passkey UI only when `GET /api/account/config` says `passkeys: true`, which only the new Worker
says. So pages pushed before the Worker show no passkey button and no card, and nothing breaks. A Worker deployed
before the migration would answer `/passkeys/*` with 500s (missing tables) and fail the daily clean-up's new
statement. That is why the migration goes first.
