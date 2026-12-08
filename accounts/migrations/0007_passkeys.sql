-- Pool Master Counter accounts: passkeys - sign in with Face ID, Touch ID, the device's PIN or a security key, no
-- password. A synced passkey (iCloud Keychain, Google Password Manager) works on every device of that keychain.
--
-- The owner, 2026-12-08: "yes to passkey". The contract: docs/passkeys.md (with its security review). The code:
-- src/passkeys.ts (routes, WebAuthn through @simplewebauthn/server), src/passkey-store.ts (SQL).
--
-- Conventions (as in 0001): *_at columns are Unix milliseconds set by the application; ids are random UUIDs; no
-- secret is stored as it is (a challenge by its SHA-256). A passkey's public key isn't a secret: it can only check a
-- signature, never make one.

-- A user's passkeys: at most PASSKEYS_PER_USER (10) each, checked by the INSERT itself (src/passkey-store.ts).
--   id             random UUID: what the account page and the API name a passkey by (never the credential id, which
--                  can be up to 1,023 bytes and goes into no path);
--   credential_id  the credential id as the browser gives it (base64url, no padding), unique: a sign-in finds its
--                  passkey - and so its user - by it alone (discoverable credentials: no email is typed);
--   public_key     the COSE public key (base64url) from the registration's authenticator data: ES256 or RS256;
--   sign_count     the authenticator's signature counter: a later sign-in must give a higher one, unless both are 0
--                  (synced passkeys always say 0) - a lower or equal one means a cloned authenticator: refused;
--   transports     JSON array the browser reported ("internal", "hybrid", "usb", "nfc", "ble"...), or NULL;
--   name           what the person called it on the account page, or NULL (the page then shows the provider's name,
--                  else "Passkey") - text they typed, rendered as text;
--   aaguid         the authenticator model's id (all zeros when the browser hides it): the provider's name comes from it;
--   backed_up      1 for a synced passkey (the BS flag), 0 for one that lives on one device or key.
CREATE TABLE passkeys (
  id             TEXT PRIMARY KEY,
  credential_id  TEXT NOT NULL UNIQUE,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key     TEXT NOT NULL,
  sign_count     INTEGER NOT NULL DEFAULT 0,
  transports     TEXT,
  name           TEXT,
  aaguid         TEXT,
  backed_up      INTEGER NOT NULL DEFAULT 0 CHECK (backed_up IN (0, 1)),
  created_at     INTEGER NOT NULL,
  last_used_at   INTEGER
);
CREATE INDEX passkeys_user_id ON passkeys(user_id, created_at);

-- Challenges handed out by .../register/options and .../login/options: single use (taken with DELETE ... RETURNING,
-- so two requests can't both use one), 5 minutes, one kind each - a sign-in challenge can't finish a registration.
--   challenge_hash  SHA-256 (hex) of the challenge (base64url of 32 random bytes);
--   user_id         registration: the signed-in user it was given to (only they can finish it; a newer one retires
--                   the older); sign-in: NULL (nobody is known yet).
-- Expired rows go each time a challenge is made, and in the daily clean-up.
CREATE TABLE passkey_challenges (
  challenge_hash  TEXT PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (kind IN ('register', 'login')),
  user_id         TEXT REFERENCES users(id) ON DELETE CASCADE,
  created_at      INTEGER NOT NULL,
  expires_at      INTEGER NOT NULL
);
CREATE INDEX passkey_challenges_expires_at ON passkey_challenges(expires_at);
CREATE INDEX passkey_challenges_user_id ON passkey_challenges(user_id);
