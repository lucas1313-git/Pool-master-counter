// 🔑 Passkeys (2026-12-08, the owner: "yes to passkey"): src/passkeys.ts, docs/passkeys.md - against the software
// authenticator of test/passkey-helpers.ts (a node:crypto key, the browser's answers built by hand).
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { createSession, cleanup } from '../src/store.ts';
import { PASSKEY_CHALLENGE_TTL_MS, PASSKEYS_PER_USER, saveChallenge } from '../src/passkey-store.ts';
import { providerName, readPasskeyName, relyingParty, userHandleOf } from '../src/passkeys.ts';
import { cookieAttributes, GOOD_PASSWORD, Harness, OTHER_PASSWORD, PROD_ORIGIN, type Client } from './helpers.ts';
import { addPasskey, FLAG_UP, FLAG_UV, passkeySignIn, SoftAuthenticator } from './passkey-helpers.ts';

const ICLOUD = 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd';

let h: Harness;
beforeEach(() => {
  h = new Harness();
});
afterEach(() => {
  h.close();
});

async function passkeyRows(userId?: string): Promise<any[]> {
  const q = userId ? h.db.prepare('SELECT * FROM passkeys WHERE user_id = ?1 ORDER BY created_at').bind(userId) : h.db.prepare('SELECT * FROM passkeys');
  return (await q.all<any>()).results;
}

async function events(type: string): Promise<any[]> {
  return (await h.db.prepare('SELECT * FROM auth_events WHERE type = ?1 ORDER BY id').bind(type).all<any>()).results;
}

async function challengeCount(): Promise<number> {
  return (await h.db.prepare('SELECT COUNT(*) AS n FROM passkey_challenges').first<{ n: number }>())?.n ?? -1;
}

/** A confirmed, signed-in user with one passkey on `device`. */
async function withPasskey(email: string, device = new SoftAuthenticator()): Promise<{ client: Client; user: any; device: SoftAuthenticator; passkey: any }> {
  const { client, user } = await h.signedIn(email);
  const { verify } = await addPasskey(client, device, GOOD_PASSWORD);
  assert.equal(verify.status, 201, JSON.stringify(verify.json));
  return { client, user, device, passkey: verify.json.passkey };
}

describe('the relying party', () => {
  it('is APP_ORIGIN\'s host, for an allowed https origin on it (or under it)', () => {
    const prod = loadConfig({ ALLOWED_ORIGINS: 'https://poolmastercounter.com,https://www.poolmastercounter.com,https://other.example' });
    assert.deepEqual(relyingParty(prod, 'https://poolmastercounter.com'), { rpId: 'poolmastercounter.com', origin: 'https://poolmastercounter.com' });
    assert.deepEqual(relyingParty(prod, 'https://www.poolmastercounter.com'), { rpId: 'poolmastercounter.com', origin: 'https://www.poolmastercounter.com' });
    assert.equal(relyingParty(prod, 'https://other.example'), null, 'allowed, but not on the rpId');
    assert.equal(relyingParty(prod, 'https://evil.example'), null, 'not allowed');
    assert.equal(relyingParty(prod, 'http://poolmastercounter.com'), null, 'not https');
    assert.equal(relyingParty(prod, 'https://poolmastercounter.com.evil.example'), null);
    assert.equal(relyingParty(prod, null), null);
    assert.equal(relyingParty(prod, 'null'), null);
  });

  it('is localhost in development, over http only there (127.0.0.1 can\'t be an rpId)', () => {
    const dev = loadConfig({ ENVIRONMENT: 'development', APP_ORIGIN: 'http://localhost:4900' });
    assert.deepEqual(relyingParty(dev, 'http://localhost:4900'), { rpId: 'localhost', origin: 'http://localhost:4900' });
    assert.deepEqual(relyingParty(dev, 'http://localhost:5601'), { rpId: 'localhost', origin: 'http://localhost:5601' });
    assert.equal(relyingParty(dev, 'http://127.0.0.1:4900'), null);
    const prodLocal = loadConfig({ APP_ORIGIN: 'http://localhost:4900', ALLOWED_ORIGINS: 'http://localhost:4900' });
    assert.equal(relyingParty(prodLocal, 'http://localhost:4900'), null, 'http in production mode: no');
  });

  it('a passkey\'s name: trimmed, at most 60 characters, no control or invisible ones, "" is none', () => {
    assert.equal(readPasskeyName({ name: '  My   iPhone ' }), 'My iPhone');
    assert.equal(readPasskeyName({ name: '' }), null);
    assert.equal(readPasskeyName({}), null);
    assert.throws(() => readPasskeyName({ name: 'x'.repeat(61) }), /at most 60/);
    assert.throws(() => readPasskeyName({ name: 'a\u0007b' }), /not allowed/);
    assert.throws(() => readPasskeyName({ name: 'a​b' }), /not allowed/);
    assert.throws(() => readPasskeyName({ name: 5 }), /text/);
    assert.equal(providerName(ICLOUD), 'Apple Passwords');
    assert.equal(providerName('00000000-0000-0000-0000-000000000000'), null);
  });
});

describe('🔑 Add a passkey (signed in)', () => {
  it('asks for the password, then gives options for a discoverable, user-verified ES256/RS256 credential', async () => {
    const { client, user } = await h.signedIn('luc@example.com', GOOD_PASSWORD, 'Luc');
    const r = await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const o = r.json.options;
    assert.equal(o.rp.id, 'poolmastercounter.com');
    assert.equal(o.rp.name, 'Pool Master Counter');
    assert.equal(o.user.id, userHandleOf(user.id));
    assert.equal(Buffer.from(o.user.id, 'base64url').toString('utf8'), user.id);
    assert.equal(o.user.name, 'luc@example.com');
    assert.equal(o.user.displayName, 'Luc');
    assert.match(o.challenge, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(o.pubKeyCredParams.map((p: any) => p.alg), [-7, -257]);
    assert.equal(o.attestation, 'none');
    assert.equal(o.authenticatorSelection.residentKey, 'required');
    assert.equal(o.authenticatorSelection.userVerification, 'required');
    assert.equal(o.timeout, PASSKEY_CHALLENGE_TTL_MS);
    assert.deepEqual(o.excludeCredentials, []);
    assert.equal(await challengeCount(), 1);
    const stored = await h.db.prepare('SELECT * FROM passkey_challenges').first<any>();
    assert.equal(stored.kind, 'register');
    assert.equal(stored.user_id, user.id);
    assert.notEqual(stored.challenge_hash, o.challenge, 'only its hash is kept');
  });

  it('refuses a wrong password (audited), without a challenge', async () => {
    const { client, user } = await h.signedIn('luc@example.com');
    const r = await client.post('/passkeys/register/options', { currentPassword: OTHER_PASSWORD });
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'invalid_credentials');
    assert.equal(r.json.field, 'currentPassword');
    assert.equal(await challengeCount(), 0);
    const [e] = await events('passkey_add_failed');
    assert.equal(e.user_id, user.id);
    assert.equal(e.detail, 'wrong_password');
    assert.equal((await client.post('/passkeys/register/options', {})).json.field, 'currentPassword');
  });

  it('stores the passkey, lists it, emails the address - then it signs in', async () => {
    const device = new SoftAuthenticator({ synced: true, aaguid: ICLOUD });
    const { client, user } = await h.signedIn('luc@example.com');
    const { verify } = await addPasskey(client, device, GOOD_PASSWORD);
    assert.equal(verify.status, 201, JSON.stringify(verify.json));
    const p = verify.json.passkey;
    assert.deepEqual(Object.keys(p).sort(), ['createdAt', 'credentialId', 'id', 'lastUsedAt', 'name', 'provider', 'synced']);
    assert.equal(p.name, null);
    assert.equal(p.provider, 'Apple Passwords');
    assert.equal(p.synced, true);
    assert.equal(p.credentialId, device.id);
    assert.equal(p.createdAt, h.now);
    assert.equal(p.lastUsedAt, null);

    const [row] = await passkeyRows(user.id);
    assert.equal(row.credential_id, device.id);
    assert.equal(row.sign_count, 0);
    assert.equal(row.backed_up, 1);
    assert.equal(row.aaguid, ICLOUD);
    assert.deepEqual(JSON.parse(row.transports), ['internal', 'hybrid']);
    assert.ok(row.public_key.length > 80);
    assert.equal(await challengeCount(), 0, 'the challenge is used up');
    assert.equal((await events('passkey_added'))[0].detail, 'synced');

    const list = await client.get('/passkeys');
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.passkeys, [p]);
    assert.equal(list.json.max, PASSKEYS_PER_USER);
    assert.equal(list.json.rpId, 'poolmastercounter.com');
    assert.equal(list.json.userHandle, userHandleOf(user.id));

    await h.settle();
    const mail = h.outbox.latest('luc@example.com', 'passkey-added');
    assert.ok(mail);
    assert.equal(mail.link, 'https://poolmastercounter.com/account#passkeys');
    assert.ok(!mail.text.includes(device.id) && !/token=/.test(mail.link), 'no credential id, no token');
    assert.match(mail.text, /If you didn't add it/);

    // the same device, from another browser, signed out: in
    const other = h.client();
    const r = await passkeySignIn(other, device);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.user.email, 'luc@example.com');
    assert.equal((await other.get('/me')).json.user.id, user.id);
  });

  it('a name given at once, and RS256 (older Windows Hello) works too', async () => {
    const device = new SoftAuthenticator({ alg: 'RS256' });
    const { client } = await h.signedIn('win@example.com');
    const { verify } = await addPasskey(client, device, GOOD_PASSWORD, {}, { name: ' Work  laptop ' });
    assert.equal(verify.status, 201, JSON.stringify(verify.json));
    assert.equal(verify.json.passkey.name, 'Work laptop');
    assert.equal(verify.json.passkey.synced, false);
    assert.equal((await passkeySignIn(h.client(), device)).status, 200);
    assert.equal((await passkeySignIn(h.client(), device)).status, 200, 'its counter moves on');
  });

  it('needs a session with a confirmed address', async () => {
    const out = await h.client().post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD });
    assert.equal(out.status, 401);
    assert.equal((await h.client().get('/passkeys')).status, 401);
    const { user } = await h.signup('new@example.com');
    const planted = h.client();
    planted.cookie = await createSession(h.db, user.id, 'planted', h.now);
    const r = await planted.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'email_not_verified');
  });

  it('excludes the passkeys already there, and refuses the same credential twice', async () => {
    const { client, device } = await withPasskey('luc@example.com');
    const r = await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD });
    assert.deepEqual(r.json.options.excludeCredentials, [{ id: device.id, type: 'public-key', transports: ['internal', 'hybrid'] }]);
    // (a client that ignores excludeCredentials)
    const again = await client.post('/passkeys/register/verify', { credential: device.register(r.json.options, PROD_ORIGIN) });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'conflict');
  });

  it('refuses a wrong origin, a wrong rpId, another type, a frame, no user verification, no presence', async () => {
    const { client, user } = await h.signedIn('luc@example.com');
    const cases: Array<[string, any]> = [
      ['origin', { origin: 'https://evil.example' }],
      ['rpId', { rpId: 'evil.example' }],
      ['type', { type: 'webauthn.get' }],
      ['crossOrigin', { crossOrigin: true }],
      ['no UV', { flags: FLAG_UP }],
      ['no UP', { flags: FLAG_UV }],
      ['another id than the signed one', { credentialId: Buffer.alloc(16, 7).toString('base64url') }],
    ];
    for (const [label, bend] of cases) {
      const { verify } = await addPasskey(client, new SoftAuthenticator(), GOOD_PASSWORD, bend);
      assert.equal(verify.status, 400, `${label}: ${JSON.stringify(verify.json)}`);
      assert.equal(verify.json.error, 'passkey_failed', label);
    }
    assert.equal((await passkeyRows(user.id)).length, 0);
    assert.equal((await events('passkey_add_failed')).length, cases.length);
  });

  it('a challenge: once, five minutes, only the newest, only its own user, only for registering', async () => {
    const { client } = await h.signedIn('luc@example.com');
    const device = new SoftAuthenticator();
    // used once
    const o1 = (await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD })).json.options;
    const credential = device.register(o1, PROD_ORIGIN);
    assert.equal((await client.post('/passkeys/register/verify', { credential })).status, 201);
    const replay = await client.post('/passkeys/register/verify', { credential });
    assert.equal(replay.status, 400);
    assert.equal(replay.json.error, 'passkey_failed');
    // expired
    const o2 = (await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD })).json.options;
    h.advance(PASSKEY_CHALLENGE_TTL_MS);
    const late = await client.post('/passkeys/register/verify', { credential: new SoftAuthenticator().register(o2, PROD_ORIGIN) });
    assert.equal(late.status, 400);
    assert.equal(late.json.error, 'passkey_expired');
    // a newer one retires the older
    const old = (await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD })).json.options;
    await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD });
    assert.equal((await client.post('/passkeys/register/verify', { credential: new SoftAuthenticator().register(old, PROD_ORIGIN) })).json.error, 'passkey_failed');
    // another user's challenge
    const bob = await h.signedIn('bob@example.com');
    const bobs = (await bob.client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD })).json.options;
    assert.equal((await client.post('/passkeys/register/verify', { credential: new SoftAuthenticator().register(bobs, PROD_ORIGIN) })).json.error, 'passkey_failed');
    // a sign-in challenge can't register
    const login = (await client.post('/passkeys/login/options', {})).json.options;
    const asReg = new SoftAuthenticator().register({ challenge: login.challenge, rp: { id: login.rpId }, user: { id: 'eA' } }, PROD_ORIGIN);
    assert.equal((await client.post('/passkeys/register/verify', { credential: asReg })).json.error, 'passkey_failed');
    assert.equal((await passkeyRows()).length, 1);
  });

  it('at most 10 per user: the options say so, and so does a verify racing past them', async () => {
    const { client, user } = await h.signedIn('luc@example.com');
    const pending = (await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD })).json.options;
    for (let i = 0; i < PASSKEYS_PER_USER; i++) {
      await h.db
        .prepare("INSERT INTO passkeys (id, credential_id, user_id, public_key, created_at) VALUES (?1, ?2, ?3, 'x', ?4)")
        .bind(`00000000-0000-4000-8000-00000000000${i}`, `cred${i}`, user.id, h.now)
        .run();
    }
    const raced = await client.post('/passkeys/register/verify', { credential: new SoftAuthenticator().register(pending, PROD_ORIGIN) });
    assert.equal(raced.status, 409);
    assert.equal(raced.json.error, 'limit_reached');
    const r = await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'limit_reached');
    assert.equal((await passkeyRows(user.id)).length, PASSKEYS_PER_USER);
  });

  it('JSON only, the listed fields only, a credential that is one', async () => {
    const { client } = await h.signedIn('luc@example.com');
    const form = await client.post('/passkeys/register/options', undefined, {
      rawBody: 'currentPassword=x',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(form.status, 415);
    const extra = await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD, userId: 'someone' });
    assert.equal(extra.status, 400);
    assert.equal(extra.json.field, 'userId');
    for (const credential of [null, 'x', {}, { id: 'a', rawId: 'b', type: 'public-key', response: {} }, { id: 'a+b', rawId: 'a+b', type: 'public-key', response: {} }]) {
      const r = await client.post('/passkeys/register/verify', { credential });
      assert.equal(r.status, 400);
      assert.equal(r.json.field, 'credential');
    }
    const noOrigin = await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD }, { origin: null });
    assert.equal(noOrigin.status, 403);
    assert.equal(noOrigin.json.error, 'origin_not_allowed');
  });
});

describe('🔑 Sign in with a passkey', () => {
  it('GET /config says this backend has passkeys (the pages show their buttons only then)', async () => {
    assert.equal((await h.client().get('/config')).json.passkeys, true);
  });

  it('gives options for any passkey of the site (nobody known yet), user verification required', async () => {
    const r = await h.client().post('/passkeys/login/options', {});
    assert.equal(r.status, 200);
    assert.equal(r.json.options.rpId, 'poolmastercounter.com');
    assert.deepEqual(r.json.options.allowCredentials ?? [], []);
    assert.equal(r.json.options.userVerification, 'required');
    assert.match(r.json.options.challenge, /^[A-Za-z0-9_-]{43}$/);
    assert.equal((await h.db.prepare('SELECT kind, user_id FROM passkey_challenges').first<any>())?.kind, 'login');
  });

  it('starts a session exactly like a password sign-in: the cookie, the audit entry, the old session dropped', async () => {
    const { user, device } = await withPasskey('luc@example.com');
    const browser = h.client();
    browser.cookie = await createSession(h.db, user.id, 'an older one', h.now);
    const older = browser.cookie;
    h.advance(1000);
    const r = await passkeySignIn(browser, device);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(Object.keys(r.json), ['user']);
    assert.deepEqual(Object.keys(r.json.user).sort(), ['accountId', 'email', 'emailVerified', 'id', 'name', 'role']);
    const set = r.setCookies.find((s) => s.startsWith('pmc_session='));
    assert.ok(set);
    const attrs = cookieAttributes(set);
    assert.ok(attrs.has('httponly') && attrs.has('secure'));
    assert.equal(attrs.get('samesite'), 'Lax');
    assert.notEqual(browser.cookie, older);
    assert.equal(await h.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_agent = ?1').bind('an older one').first<any>().then((x) => x.n), 0);
    const login = (await events('login')).at(-1);
    assert.equal(login.user_id, user.id);
    assert.equal(login.detail, 'passkey');
    const [row] = await passkeyRows(user.id);
    assert.equal(row.last_used_at, h.now);
    assert.equal(row.sign_count, 1);
    assert.equal((await browser.get('/passkeys')).json.passkeys[0].lastUsedAt, h.now);
  });

  it('a synced passkey (counter always 0) signs in again and again', async () => {
    const { device } = await withPasskey('luc@example.com', new SoftAuthenticator({ synced: true }));
    for (let i = 0; i < 3; i++) assert.equal((await passkeySignIn(h.client(), device)).status, 200);
  });

  it('refuses a counter that goes back or stays (a cloned authenticator) - audited as such', async () => {
    const { device } = await withPasskey('luc@example.com', new SoftAuthenticator({ counter: 5 }));
    assert.equal((await passkeySignIn(h.client(), device)).status, 200); // 5
    for (const counter of [3, 5, 0]) {
      const r = await passkeySignIn(h.client(), device, { counter });
      assert.equal(r.status, 401, `counter ${counter}`);
      assert.equal(r.json.error, 'passkey_failed');
    }
    assert.deepEqual((await events('login_failed')).map((e) => e.detail), ['passkey_counter', 'passkey_counter', 'passkey_counter']);
    assert.equal((await passkeySignIn(h.client(), device, { counter: 9 })).status, 200);
    assert.equal((await passkeyRows())[0].sign_count, 9);
  });

  it('refuses a wrong origin, a wrong rpId, a bad signature, another type, a frame, no user verification, another user handle', async () => {
    const { device } = await withPasskey('luc@example.com', new SoftAuthenticator({ synced: true }));
    const cases: Array<[string, any]> = [
      ['origin', { origin: 'https://evil.example' }],
      ['origin http', { origin: 'http://poolmastercounter.com' }],
      ['rpId', { rpId: 'evil.example' }],
      ['bad signature', { badSignature: true }],
      ['type', { type: 'webauthn.create' }],
      ['crossOrigin', { crossOrigin: true }],
      ['no UV', { flags: FLAG_UP }],
      ['user handle', { userHandle: userHandleOf('00000000-0000-4000-8000-000000000000') }],
    ];
    for (const [label, bend] of cases) {
      const browser = h.client();
      const r = await passkeySignIn(browser, device, bend);
      assert.equal(r.status, 401, `${label}: ${JSON.stringify(r.json)}`);
      assert.equal(r.json.error, 'passkey_failed', label);
      assert.equal(browser.cookie, null, label);
    }
    assert.equal((await events('login')).length, 1, 'only the sign-in of h.signedIn');
    assert.deepEqual(
      (await events('login_failed')).map((e) => e.detail),
      ['passkey_invalid', 'passkey_invalid', 'passkey_invalid', 'passkey_invalid', 'passkey_client_data', 'passkey_client_data', 'passkey_invalid', 'passkey_user_handle'],
    );
    assert.equal((await passkeySignIn(h.client(), device, { userHandle: null })).status, 200, 'no user handle given back is fine');
  });

  it('a challenge: once, five minutes, never a registration\'s', async () => {
    const { client, device } = await withPasskey('luc@example.com', new SoftAuthenticator({ synced: true }));
    const browser = h.client();
    const o = (await browser.post('/passkeys/login/options', {})).json.options;
    const credential = device.assert(o, PROD_ORIGIN);
    assert.equal((await browser.post('/passkeys/login/verify', { credential })).status, 200);
    const replay = await h.client().post('/passkeys/login/verify', { credential });
    assert.equal(replay.status, 401);
    assert.equal(replay.json.error, 'passkey_failed');
    // a fresh signature on the used challenge
    const resigned = await h.client().post('/passkeys/login/verify', { credential: device.assert(o, PROD_ORIGIN) });
    assert.equal(resigned.json.error, 'passkey_failed');
    // a made-up challenge
    assert.equal((await h.client().post('/passkeys/login/verify', { credential: device.assert({ ...o, challenge: 'A'.repeat(43) }, PROD_ORIGIN) })).json.error, 'passkey_failed');
    // too slow
    const o2 = (await browser.post('/passkeys/login/options', {})).json.options;
    h.advance(PASSKEY_CHALLENGE_TTL_MS + 1);
    const late = await browser.post('/passkeys/login/verify', { credential: device.assert(o2, PROD_ORIGIN) });
    assert.equal(late.status, 400);
    assert.equal(late.json.error, 'passkey_expired');
    // a registration challenge can't sign in
    const reg = (await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD })).json.options;
    const asLogin = await h.client().post('/passkeys/login/verify', { credential: device.assert({ challenge: reg.challenge, rpId: reg.rp.id }, PROD_ORIGIN) });
    assert.equal(asLogin.json.error, 'passkey_failed');
    // a failed try uses its challenge up too
    const o3 = (await browser.post('/passkeys/login/options', {})).json.options;
    await browser.post('/passkeys/login/verify', { credential: device.assert(o3, PROD_ORIGIN, { badSignature: true }) });
    assert.equal((await browser.post('/passkeys/login/verify', { credential: device.assert(o3, PROD_ORIGIN) })).json.error, 'passkey_failed');
  });

  it('an unknown passkey says so (the page then asks the browser to forget it)', async () => {
    const r = await passkeySignIn(h.client(), new SoftAuthenticator());
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'passkey_unknown');
    assert.equal((await events('login_failed'))[0].detail, 'passkey_unknown');
  });

  it('an address not confirmed: refused after the passkey is checked, no session, audited', async () => {
    const { user } = await h.signup('new@example.com');
    const device = new SoftAuthenticator({ synced: true });
    // (the API never gives such an account a passkey - registering needs a confirmed session; planted here)
    const { client: other } = await h.signedIn('helper@example.com');
    const opts = (await other.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD })).json.options;
    assert.equal((await other.post('/passkeys/register/verify', { credential: device.register(opts, PROD_ORIGIN) })).status, 201);
    await h.db.prepare('UPDATE passkeys SET user_id = ?1').bind(user.id).run();
    device.userHandle = userHandleOf(user.id);
    const browser = h.client();
    const r = await passkeySignIn(browser, device);
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'email_not_verified');
    assert.equal(browser.cookie, null);
    assert.equal(r.setCookies.length, 0);
    assert.equal((await events('login_failed')).at(-1).detail, 'passkey_email_not_verified');
  });

  it('a disabled account: refused like a bad passkey', async () => {
    const { user, device } = await withPasskey('luc@example.com', new SoftAuthenticator({ synced: true }));
    await h.db.prepare('UPDATE users SET disabled_at = ?1 WHERE id = ?2').bind(h.now, user.id).run();
    const r = await passkeySignIn(h.client(), device);
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'passkey_failed');
    assert.equal((await events('login_failed')).at(-1).detail, 'passkey_disabled');
  });

  it('JSON only, no other field, an Origin of ours', async () => {
    const browser = h.client();
    assert.equal((await browser.post('/passkeys/login/options', { email: 'luc@example.com' })).json.field, 'email');
    const form = await browser.post('/passkeys/login/options', undefined, { rawBody: '{}', headers: { 'content-type': 'text/plain' } });
    assert.equal(form.status, 415);
    const evil = await browser.post('/passkeys/login/options', {}, { origin: 'https://evil.example' });
    assert.equal(evil.status, 403);
    assert.equal(evil.json.error, 'origin_not_allowed');
    assert.equal((await browser.post('/passkeys/login/verify', { credential: { id: 'x' } })).json.field, 'credential');
  });

  it('rate limits: challenges per IP, sign-ins per IP', async () => {
    h.close();
    h = new Harness({ rateLimits: { passkeyChallengeIp: { limit: 3, windowMs: 60_000 }, passkeyLoginIp: { limit: 2, windowMs: 60_000 } } });
    const browser = h.client();
    for (let i = 0; i < 3; i++) assert.equal((await browser.post('/passkeys/login/options', {})).status, 200);
    const fourth = await browser.post('/passkeys/login/options', {});
    assert.equal(fourth.status, 429);
    assert.ok(Number(fourth.headers.get('retry-after')) > 0);
    const other = h.client();
    const device = new SoftAuthenticator();
    for (let i = 0; i < 2; i++) assert.equal((await passkeySignIn(other, device)).json.error, 'passkey_unknown');
    assert.equal((await passkeySignIn(other, device)).status, 429);
  });
});

describe('🔑 The account page\'s list: rename, remove', () => {
  it('renames (and clears the name), removes - then the passkey signs in no more', async () => {
    const { client, device, passkey, user } = await withPasskey('luc@example.com', new SoftAuthenticator({ synced: true }));
    const renamed = await client.post(`/passkeys/${passkey.id}/rename`, { name: '  iPhone 15  ' });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.json.passkey.name, 'iPhone 15');
    assert.equal((await client.post(`/passkeys/${passkey.id}/rename`, { name: '' })).json.passkey.name, null);
    assert.equal((await client.post(`/passkeys/${passkey.id}/rename`, {})).json.field, 'name');
    assert.equal((await client.post(`/passkeys/${passkey.id}/rename`, { name: 'x'.repeat(61) })).json.field, 'name');
    assert.equal((await events('passkey_renamed')).length, 2);

    const del = await client.post(`/passkeys/${passkey.id}/delete`, {});
    assert.equal(del.status, 204);
    assert.deepEqual((await client.get('/passkeys')).json.passkeys, []);
    assert.equal((await events('passkey_removed'))[0].user_id, user.id);
    assert.equal((await passkeySignIn(h.client(), device)).json.error, 'passkey_unknown');
    assert.equal((await client.post(`/passkeys/${passkey.id}/delete`, {})).status, 404);
    assert.equal((await client.post('/passkeys/not-an-id/delete', {})).status, 404);
  });

  it("someone else's passkey can't be renamed or removed: the same 404 as one that doesn't exist", async () => {
    const luc = await withPasskey('luc@example.com');
    const { client: bob } = await h.signedIn('bob@example.com');
    const rename = await bob.post(`/passkeys/${luc.passkey.id}/rename`, { name: 'mine now' });
    const remove = await bob.post(`/passkeys/${luc.passkey.id}/delete`, {});
    const missing = await bob.post('/passkeys/00000000-0000-4000-8000-000000000000/delete', {});
    assert.equal(rename.status, 404);
    assert.equal(remove.status, 404);
    assert.deepEqual(remove.json, missing.json);
    assert.deepEqual((await bob.get('/passkeys')).json.passkeys, []);
    const [row] = await passkeyRows(luc.user.id);
    assert.equal(row.name, null);
    assert.equal((await passkeySignIn(h.client(), luc.device)).status, 200);
    assert.equal((await bob.post(`/passkeys/${luc.passkey.id}/delete`, {}, { origin: 'https://evil.example' })).status, 403);
  });

  it('passkeys stay after a password change (removed only by hand - docs/passkeys.md)', async () => {
    const { client, device } = await withPasskey('luc@example.com', new SoftAuthenticator({ synced: true }));
    assert.equal((await client.post('/password/change', { currentPassword: GOOD_PASSWORD, newPassword: OTHER_PASSWORD })).status, 204);
    assert.equal((await passkeySignIn(h.client(), device)).status, 200);
  });
});

describe('🔑 Housekeeping', () => {
  it('expired challenges go when a new one is made, and in the daily clean-up', async () => {
    const browser = h.client();
    for (let i = 0; i < 3; i++) await browser.post('/passkeys/login/options', {});
    assert.equal(await challengeCount(), 3);
    h.advance(PASSKEY_CHALLENGE_TTL_MS);
    await browser.post('/passkeys/login/options', {});
    assert.equal(await challengeCount(), 1);
    await saveChallenge(h.db, 'login', 'B'.repeat(43), null, h.now);
    h.advance(PASSKEY_CHALLENGE_TTL_MS);
    await cleanup(h.db, h.now);
    assert.equal(await challengeCount(), 0);
  });

  it("a user's passkeys and challenges go with the user", async () => {
    const { client, user } = await withPasskey('luc@example.com');
    await client.post('/passkeys/register/options', { currentPassword: GOOD_PASSWORD });
    await h.db.prepare('DELETE FROM users WHERE id = ?1').bind(user.id).run();
    assert.equal((await passkeyRows()).length, 0);
    assert.equal(await challengeCount(), 0);
  });
});
