import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { sha256Hex } from '../src/crypto.ts';
import { cleanup, createSession } from '../src/store.ts';
import { cookieAttributes, GOOD_PASSWORD, Harness, OTHER_PASSWORD, PROD_ORIGIN, TEST_PHONE, type Client } from './helpers.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

let h: Harness;
beforeEach(() => {
  h = new Harness();
});
afterEach(() => {
  h.close();
});

function sessionCookieHeader(setCookies: string[]): string {
  const c = setCookies.find((s) => s.startsWith('pmc_session='));
  assert.ok(c, 'expected a pmc_session cookie');
  return c;
}

async function sessionCount(): Promise<number> {
  return (await h.db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>())?.n ?? -1;
}

/** A session put straight into the database (the API never gives one to an unconfirmed address). */
async function plantedSession(userId: string): Promise<Client> {
  const client = h.client();
  client.cookie = await createSession(h.db, userId, 'planted', h.now);
  return client;
}

describe('GET /config', () => {
  it('gives the minimum password length and no Turnstile key by default', async () => {
    const r = await h.client().get('/config');
    assert.equal(r.status, 200);
    assert.equal(r.json.minPasswordLength, 10);
    assert.equal(r.json.turnstileSiteKey, null);
  });

  it('gives the Turnstile site key only when the secret is set too', async () => {
    const only = new Harness({ env: { TURNSTILE_SITE_KEY: 'site-key' } });
    assert.equal((await only.client().get('/config')).json.turnstileSiteKey, null);
    only.close();
    const both = new Harness({ env: { TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET: 'secret' } });
    assert.equal((await both.client().get('/config')).json.turnstileSiteKey, 'site-key');
    both.close();
  });

  it('answers with security headers', async () => {
    const r = await h.client().get('/config');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.match(r.headers.get('strict-transport-security') ?? '', /max-age=/);
  });

  it('answers unknown endpoints with a JSON 404', async () => {
    const r = await h.client().get('/nope');
    assert.equal(r.status, 404);
    assert.equal(r.json.error, 'not_found');
  });
});

describe('POST /signup', () => {
  it('creates an account with its owner and sends the confirmation email - without signing in', async () => {
    const c = h.client();
    const r = await c.post('/signup', { phone: TEST_PHONE, email: '  Luc@Example.COM ', password: GOOD_PASSWORD, name: ' Luc  Martin ' });
    assert.equal(r.status, 201);
    assert.deepEqual(Object.keys(r.json).sort(), ['confirmationSent', 'user']);
    assert.equal(r.json.confirmationSent, true);
    const user = r.json.user;
    assert.deepEqual(Object.keys(user).sort(), ['accountId', 'email', 'emailVerified', 'id', 'name', 'role']);
    assert.equal(user.email, 'luc@example.com');
    assert.equal(user.name, 'Luc Martin');
    assert.equal(user.emailVerified, false);
    assert.equal(user.role, 'owner');
    const account = await h.db.prepare('SELECT * FROM accounts WHERE id = ?1').bind(user.accountId).first<any>();
    assert.equal(account.plan, 'free');

    // No session: no cookie, nothing in the sessions table, /me says not signed in.
    assert.equal(r.setCookies.length, 0);
    assert.equal(c.cookie, null);
    assert.equal(await sessionCount(), 0);
    assert.equal((await c.get('/me')).status, 401);

    await h.settle();
    const mail = h.outbox.latest('luc@example.com', 'verify-email');
    assert.ok(mail);
    assert.match(mail.link, /^https:\/\/poolmastercounter\.com\/verify-email\?token=[A-Za-z0-9_-]{43}$/);
    assert.match(mail.text, /verify-email\?token=/);
    assert.match(mail.html, />Hi,<\/p>/); // never the name typed at sign-up (security review 2026-12-06)
    assert.ok(!mail.html.includes('Luc Martin') && !mail.text.includes('Luc Martin'));
    assert.match(mail.text, /If you didn't create this account, ignore this email\./);
  });

  it('leaves the session this browser already had as it is', async () => {
    const { client } = await h.signedIn('first@example.com');
    const r = await client.post('/signup', { phone: TEST_PHONE, email: 'second@example.com', password: OTHER_PASSWORD });
    assert.equal(r.status, 201);
    assert.equal(r.setCookies.length, 0);
    assert.equal((await client.get('/me')).json.user.email, 'first@example.com');
  });

  it('allows a missing name', async () => {
    const r = await h.client().post('/signup', { phone: TEST_PHONE, email: 'noname@example.com', password: GOOD_PASSWORD });
    assert.equal(r.status, 201);
    assert.equal(r.json.user.name, null);
  });

  it('refuses an email that is already taken, whatever its case', async () => {
    await h.signup('taken@example.com');
    const r = await h.client().post('/signup', { phone: TEST_PHONE, email: 'TAKEN@example.com', password: OTHER_PASSWORD });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'email_taken');
    assert.equal(r.json.field, 'email');
    assert.equal(typeof r.json.message, 'string');
  });

  for (const [label, body, field] of [
    ['a missing email', { password: GOOD_PASSWORD }, 'email'],
    ['a malformed email', { email: 'not-an-email', password: GOOD_PASSWORD }, 'email'],
    ['an email with a zero-width space', { email: 'luc\u200b@example.com', password: GOOD_PASSWORD }, 'email'],
    ['an email with a soft hyphen', { email: 'l\u00aduc@example.com', password: GOOD_PASSWORD }, 'email'],
    ['an email with spaces inside', { email: 'a b@example.com', password: GOOD_PASSWORD }, 'email'],
    ['a non-string email', { email: 42, password: GOOD_PASSWORD }, 'email'],
    ['a missing password', { email: 'x@example.com' }, 'password'],
    ['a non-string password', { email: 'x@example.com', password: 1234567890123 }, 'password'],
    ['a name that is too long', { email: 'x@example.com', password: GOOD_PASSWORD, name: 'n'.repeat(101) }, 'name'],
    ['a name with control characters', { email: 'x@example.com', password: GOOD_PASSWORD, name: 'Bob\u0000' }, 'name'],
    ['a non-string name', { email: 'x@example.com', password: GOOD_PASSWORD, name: {} }, 'name'],
  ] as const) {
    it(`answers 400 invalid_input for ${label}`, async () => {
      const r = await h.client().post('/signup', { phone: TEST_PHONE, ...body });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'invalid_input');
      assert.equal(r.json.field, field);
    });
  }

  it('answers 400 invalid_input for a body that is not a JSON object', async () => {
    for (const rawBody of ['{not json', '[1,2]', '"text"', 'null']) {
      const r = await h.client().post('/signup', undefined, { rawBody, headers: { 'content-type': 'application/json' } });
      assert.equal(r.status, 400, rawBody);
      assert.equal(r.json.error, 'invalid_input');
    }
  });

  it('answers 413 for a body over 16 KB', async () => {
    const r = await h.client().post('/signup', { phone: TEST_PHONE, email: 'big@example.com', password: GOOD_PASSWORD, pad: 'x'.repeat(20_000) });
    assert.equal(r.status, 413);
    assert.equal(r.json.error, 'payload_too_large');
  });

  for (const [label, password] of [
    ['too short (9 characters)', 'abcdefgh1'],
    ['too long (257 characters)', 'a1b2c3d4e5'.repeat(25) + 'xyzxyzx'],
    ['a very common password', 'password123'],
    ['a common password in capitals', 'QWERTYUIOP'],
    ['one repeated character', 'zzzzzzzzzzzz'],
    ['a plain sequence', '1234567890'],
    ['the email itself', 'weak.pw@example.com'],
  ] as const) {
    it(`answers 400 weak_password for ${label}`, async () => {
      const r = await h.client().post('/signup', { phone: TEST_PHONE, email: 'weak.pw@example.com', password });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'weak_password');
      assert.equal(r.json.field, 'password');
      assert.ok(r.json.message.length > 0);
    });
  }

  it('accepts exactly 10 and exactly 256 characters', async () => {
    assert.equal((await h.client().post('/signup', { phone: TEST_PHONE, email: 'ten@example.com', password: 'tbq7-mzk2x' })).status, 201);
    const long = 'tbq7-mzk2x'.repeat(25) + 'abcdef';
    assert.equal([...long].length, 256);
    assert.equal((await h.client().post('/signup', { phone: TEST_PHONE, email: 'long@example.com', password: long })).status, 201);
  });
});

describe('POST /login', () => {
  it('signs in a confirmed address, with the email in any case', async () => {
    const { user } = await h.signupConfirmed('login@example.com');
    const c = h.client();
    const r = await c.post('/login', { email: 'LOGIN@example.com', password: GOOD_PASSWORD });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.id, user.id);
    assert.equal(r.json.user.emailVerified, true);
    const attrs = cookieAttributes(sessionCookieHeader(r.setCookies));
    assert.ok(attrs.has('httponly') && attrs.has('secure'));
    assert.equal((await c.get('/me')).json.user.id, user.id);
  });

  it('sets the session cookie HttpOnly, Secure, SameSite=Lax, Path=/, 30 days', async () => {
    await h.signupConfirmed('flags@example.com');
    const r = await h.client().post('/login', { email: 'flags@example.com', password: GOOD_PASSWORD });
    const header = sessionCookieHeader(r.setCookies);
    assert.match(header, /^pmc_session=[A-Za-z0-9_-]{43};/);
    const attrs = cookieAttributes(header);
    assert.ok(attrs.has('httponly'));
    assert.ok(attrs.has('secure'));
    assert.equal(attrs.get('samesite'), 'Lax');
    assert.equal(attrs.get('path'), '/');
    assert.equal(attrs.get('max-age'), String(30 * 24 * 60 * 60));
  });

  it('stores only the SHA-256 of the session token', async () => {
    const { client: c } = await h.signedIn('hash@example.com');
    const rows = (await h.db.prepare('SELECT token_hash FROM sessions').all<{ token_hash: string }>()).results;
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0]?.token_hash, c.cookie);
    assert.equal(rows[0]?.token_hash, sha256Hex(c.cookie ?? ''));
  });

  it('answers 403 email_not_verified for an unconfirmed address with the right password, and starts no session', async () => {
    const { user } = await h.signup('pending@example.com');
    const c = h.client();
    const r = await c.post('/login', { email: 'Pending@example.com', password: GOOD_PASSWORD });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'email_not_verified');
    assert.deepEqual(Object.keys(r.json).sort(), ['error', 'message']);
    assert.equal(r.setCookies.length, 0);
    assert.equal(c.cookie, null);
    assert.equal(await sessionCount(), 0);
    const event = await h.db.prepare("SELECT * FROM auth_events WHERE type = 'login_failed'").first<any>();
    assert.equal(event?.detail, 'email_not_verified');
    assert.equal(event?.user_id, user.id);
    // Once the address is confirmed, the same password signs in.
    await h.confirm('pending@example.com');
    const ok = await c.post('/login', { email: 'pending@example.com', password: GOOD_PASSWORD });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.user.emailVerified, true);
    assert.ok(c.cookie);
    assert.equal((await c.get('/me')).status, 200);
  });

  it('checks the password first: a wrong one for an unconfirmed address is the usual 401', async () => {
    await h.signup('unconfirmed@example.com');
    const wrong = await h.client().post('/login', { email: 'unconfirmed@example.com', password: OTHER_PASSWORD });
    const unknown = await h.client().post('/login', { email: 'nobody@example.com', password: OTHER_PASSWORD });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.error, 'invalid_credentials');
    assert.deepEqual(wrong.json, unknown.json);
  });

  it('leaves the session a browser already had when it refuses an unconfirmed address', async () => {
    const { client } = await h.signedIn('kept@example.com');
    await h.signup('other-pending@example.com');
    const r = await client.post('/login', { email: 'other-pending@example.com', password: GOOD_PASSWORD });
    assert.equal(r.status, 403);
    assert.equal(r.setCookies.length, 0);
    assert.equal((await client.get('/me')).json.user.email, 'kept@example.com');
  });

  it('answers 401 invalid_credentials for a wrong password', async () => {
    await h.signup('wrongpw@example.com');
    const r = await h.client().post('/login', { email: 'wrongpw@example.com', password: OTHER_PASSWORD });
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'invalid_credentials');
    assert.equal(r.setCookies.length, 0);
  });

  it('answers an unknown email exactly like a wrong password, after the same hashing work', async () => {
    await h.signupConfirmed('known@example.com');
    let verifies = 0;
    let dummies = 0;
    const realVerify = h.hasher.verify;
    const realDummy = h.hasher.verifyDummy;
    h.hasher.verify = async (p, s) => {
      verifies++;
      return realVerify(p, s);
    };
    h.hasher.verifyDummy = async (p) => {
      dummies++;
      return realDummy(p);
    };
    const known = await h.client().post('/login', { email: 'known@example.com', password: OTHER_PASSWORD });
    const unknown = await h.client().post('/login', { email: 'nobody@example.com', password: OTHER_PASSWORD });
    assert.equal(known.status, unknown.status);
    assert.deepEqual(known.json, unknown.json);
    assert.equal(verifies, 1);
    assert.equal(dummies, 1);
    const headerNames = (r: { headers: Headers }) => [...r.headers.keys()].filter((k) => k !== 'date').sort();
    assert.deepEqual(headerNames(known), headerNames(unknown));
  });

  it('refuses a disabled user with the same answer, even with the right password, confirmed or not', async () => {
    const { user } = await h.signupConfirmed('disabled@example.com');
    const { user: pending } = await h.signup('disabled-pending@example.com');
    for (const u of [user, pending]) {
      await h.db.prepare('UPDATE users SET disabled_at = ?1 WHERE id = ?2').bind(h.now, u.id).run();
      const r = await h.client().post('/login', { email: u.email, password: GOOD_PASSWORD });
      assert.equal(r.status, 401, u.email);
      assert.equal(r.json.error, 'invalid_credentials');
    }
  });

  it('answers 400 invalid_input for missing fields', async () => {
    const r = await h.client().post('/login', { email: 'x@example.com' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'invalid_input');
    assert.equal(r.json.field, 'password');
  });

  it('records sign-ins and failures in auth_events, without secrets', async () => {
    await h.signup('audit@example.com');
    await h.client().post('/login', { email: 'audit@example.com', password: GOOD_PASSWORD }); // not confirmed yet
    await h.confirm('audit@example.com');
    await h.client().post('/login', { email: 'audit@example.com', password: OTHER_PASSWORD });
    await h.client().post('/login', { email: 'ghost@example.com', password: OTHER_PASSWORD });
    await h.client().post('/login', { email: 'audit@example.com', password: GOOD_PASSWORD });
    const events = (await h.db.prepare('SELECT * FROM auth_events ORDER BY id').all<any>()).results;
    assert.deepEqual(
      events.map((e) => [e.type, e.detail]),
      [
        ['signup', null],
        ['email_verification_sent', null],
        ['login_failed', 'email_not_verified'],
        ['email_verified', null],
        ['login_failed', 'wrong_password'],
        ['login_failed', 'unknown_email'],
        ['login', null],
      ],
    );
    const dump = JSON.stringify(events);
    assert.ok(!dump.includes(GOOD_PASSWORD) && !dump.includes(OTHER_PASSWORD));
    assert.ok(!dump.includes('ghost@example.com'));
  });
});

describe('POST /logout', () => {
  it('deletes the session and clears the cookie', async () => {
    const { client } = await h.signedIn('logout@example.com');
    const token = client.cookie;
    const r = await client.post('/logout');
    assert.equal(r.status, 204);
    const header = sessionCookieHeader(r.setCookies);
    assert.match(header, /^pmc_session=;/);
    assert.equal(cookieAttributes(header).get('max-age'), '0');
    assert.equal(client.cookie, null);
    assert.equal((await h.db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>())?.n, 0);
    // The old token is dead even if someone kept it.
    client.cookie = token;
    assert.equal((await client.get('/me')).status, 401);
  });

  it('answers 204 when not signed in', async () => {
    const r = await h.client().post('/logout');
    assert.equal(r.status, 204);
  });
});

describe('GET /me', () => {
  it('answers 401 not_signed_in without a cookie, with a junk cookie, or with an unknown token', async () => {
    const c = h.client();
    let r = await c.get('/me');
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'not_signed_in');
    c.cookie = 'junk';
    assert.equal((await c.get('/me')).status, 401);
    c.cookie = 'A'.repeat(43);
    r = await c.get('/me');
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'not_signed_in');
  });

  it('expires a session after 30 days without use', async () => {
    const { client } = await h.signedIn('expire@example.com');
    h.advance(30 * DAY + 1000);
    assert.equal((await client.get('/me')).status, 401);
  });

  it('ends a session 90 days after sign-in, however often it is used', async () => {
    const { client } = await h.signedIn('daily@example.com');
    for (let day = 1; day < 90; day++) {
      h.advance(DAY);
      assert.equal((await client.get('/me')).status, 200, `day ${day}`);
    }
    h.advance(DAY);
    assert.equal((await client.get('/me')).status, 401);
    // ...and the daily clean-up deletes it.
    await cleanup(h.db, h.now);
    const rows = await h.db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    assert.equal(rows?.n, 0);
  });

  it('slides the 30 days forward when the session is used', async () => {
    const { client } = await h.signedIn('slide@example.com');
    h.advance(20 * DAY);
    const r = await client.get('/me');
    assert.equal(r.status, 200);
    const header = sessionCookieHeader(r.setCookies); // cookie re-sent with a fresh Max-Age
    assert.equal(cookieAttributes(header).get('max-age'), String(30 * 24 * 60 * 60));
    h.advance(20 * DAY); // 40 days after sign-up, 20 after last use
    assert.equal((await client.get('/me')).status, 200);
  });

  it('does not re-send the cookie on every request (at most once an hour)', async () => {
    const { client } = await h.signedIn('quiet@example.com');
    h.advance(10 * 60 * 1000);
    const r = await client.get('/me');
    assert.equal(r.status, 200);
    assert.equal(r.setCookies.length, 0);
  });

  it('signs out a user who gets disabled', async () => {
    const { client, user } = await h.signedIn('gone@example.com');
    await h.db.prepare('UPDATE users SET disabled_at = ?1 WHERE id = ?2').bind(h.now, user.id).run();
    assert.equal((await client.get('/me')).status, 401);
  });
});

describe('a session for an unconfirmed address (the API never gives one; refused anyway)', () => {
  const signedInEndpoints: Array<[string, string, unknown]> = [
    ['GET', '/me', undefined],
    ['POST', '/password/change', { currentPassword: GOOD_PASSWORD, newPassword: OTHER_PASSWORD }],
  ];
  for (const [method, path, payload] of signedInEndpoints) {
    it(`${method} ${path}: 403 email_not_verified, and the session is ended`, async () => {
      const { user } = await h.signup('planted@example.com');
      const client = await plantedSession(user.id);
      const r = await client.call(method, path, payload);
      assert.equal(r.status, 403);
      assert.equal(r.json.error, 'email_not_verified');
      assert.equal(cookieAttributes(sessionCookieHeader(r.setCookies)).get('max-age'), '0');
      assert.equal(client.cookie, null);
      assert.equal(await sessionCount(), 0);
      // Nothing was changed: once confirmed, the old password still signs in.
      await h.confirm('planted@example.com');
      assert.equal((await h.client().post('/login', { email: 'planted@example.com', password: GOOD_PASSWORD })).status, 200);
    });
  }

  it('the same kind of session for a confirmed user works (the refusal is about the address)', async () => {
    const { user } = await h.signupConfirmed('fine@example.com');
    const client = await plantedSession(user.id);
    assert.equal((await client.get('/me')).status, 200);
  });
});

describe('Origin check (CSRF)', () => {
  const endpoints = [
    '/signup',
    '/login',
    '/logout',
    '/password/forgot',
    '/password/reset',
    '/password/change',
    '/email/verify',
    '/email/resend',
  ];

  for (const path of endpoints) {
    it(`refuses POST ${path} without an allowed Origin`, async () => {
      for (const origin of [null, 'https://evil.example', 'null', 'http://poolmastercounter.com', 'http://localhost:4900']) {
        const r = await h.client({ origin }).post(path, { email: 'x@example.com', password: GOOD_PASSWORD });
        assert.equal(r.status, 403, `${path} with origin ${origin}`);
        assert.equal(r.json.error, 'origin_not_allowed');
      }
    });
  }

  it('does not run the action when the Origin is refused', async () => {
    const r = await h.client({ origin: 'https://evil.example' }).post('/signup', { phone: TEST_PHONE, email: 'csrf@example.com', password: GOOD_PASSWORD });
    assert.equal(r.status, 403);
    assert.equal(await h.db.prepare('SELECT id FROM users').first(), null);
  });

  it('lets GET requests through without an Origin', async () => {
    assert.equal((await h.client({ origin: null }).get('/config')).status, 200);
  });

  it('uses ALLOWED_ORIGINS when set', async () => {
    const custom = new Harness({ env: { ALLOWED_ORIGINS: 'https://a.example, https://b.example/' } });
    assert.equal((await custom.client({ origin: 'https://b.example' }).post('/logout')).status, 204);
    assert.equal((await custom.client({ origin: PROD_ORIGIN }).post('/logout')).status, 403);
    custom.close();
  });

  it('allows localhost origins in development only', async () => {
    const dev = new Harness({ dev: true, baseUrl: 'http://localhost:4900' });
    for (const origin of ['http://localhost:4900', 'http://127.0.0.1:4911', 'http://localhost']) {
      assert.equal((await dev.client({ origin }).post('/logout')).status, 204, origin);
    }
    assert.equal((await dev.client({ origin: 'http://localhost.evil.example' }).post('/logout')).status, 403);
    dev.close();
  });
});

describe('cookie Secure flag in development', () => {
  it('leaves Secure off on http://localhost in development, on in production', async () => {
    const dev = new Harness({ dev: true, baseUrl: 'http://localhost:4900' });
    await dev.signupConfirmed('dev@example.com');
    const r = await dev.client({ origin: 'http://localhost:4900' }).post('/login', { email: 'dev@example.com', password: GOOD_PASSWORD });
    const attrs = cookieAttributes(sessionCookieHeader(r.setCookies));
    assert.ok(!attrs.has('secure'));
    assert.ok(attrs.has('httponly'));
    assert.equal(attrs.get('samesite'), 'Lax');
    assert.equal(r.headers.get('strict-transport-security'), null);
    dev.close();

    const devHttps = new Harness({ dev: true, baseUrl: 'https://localhost:4900' });
    await devHttps.signupConfirmed('dev2@example.com');
    const r2 = await devHttps.client({ origin: PROD_ORIGIN }).post('/login', { email: 'dev2@example.com', password: GOOD_PASSWORD });
    assert.ok(cookieAttributes(sessionCookieHeader(r2.setCookies)).has('secure'));
    devHttps.close();

    const prodHttp = new Harness({ dev: false, baseUrl: 'http://localhost:4900' });
    await prodHttp.signupConfirmed('prod@example.com');
    const r3 = await prodHttp.client({ origin: PROD_ORIGIN }).post('/login', { email: 'prod@example.com', password: GOOD_PASSWORD });
    assert.ok(cookieAttributes(sessionCookieHeader(r3.setCookies)).has('secure'));
    prodHttp.close();
  });
});

describe('POST /password/forgot', () => {
  it('answers 202 and sends a reset link to a known address', async () => {
    await h.signup('forgot@example.com', GOOD_PASSWORD, 'Fran');
    const r = await h.client().post('/password/forgot', { email: 'Forgot@Example.com' });
    assert.equal(r.status, 202);
    assert.deepEqual(r.json, { ok: true });
    await h.settle();
    const mail = h.outbox.latest('forgot@example.com', 'reset-password');
    assert.ok(mail);
    assert.match(mail.link, /^https:\/\/poolmastercounter\.com\/reset-password\?token=[A-Za-z0-9_-]{43}$/);
    assert.match(mail.text, /1 hour/);
  });

  it('answers an unknown address exactly the same, and sends nothing', async () => {
    await h.signup('real@example.com');
    const known = await h.client().post('/password/forgot', { email: 'real@example.com' });
    const unknown = await h.client().post('/password/forgot', { email: 'fake@example.com' });
    assert.equal(known.status, unknown.status);
    assert.deepEqual(known.json, unknown.json);
    await h.settle();
    assert.equal(h.outbox.latest('fake@example.com'), undefined);
    assert.ok(h.outbox.latest('real@example.com', 'reset-password'));
  });

  it('answers 400 invalid_input for a malformed address', async () => {
    const r = await h.client().post('/password/forgot', { email: 'nope' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'invalid_input');
  });

  it('stores only a hash of the reset token', async () => {
    await h.signup('resethash@example.com');
    await h.client().post('/password/forgot', { email: 'resethash@example.com' });
    await h.settle();
    const token = h.tokenFromEmail('resethash@example.com', 'reset-password');
    const row = await h.db.prepare('SELECT token_hash FROM password_resets').first<{ token_hash: string }>();
    assert.equal(row?.token_hash, sha256Hex(token));
  });
});

describe('POST /password/reset', () => {
  async function requestReset(email: string): Promise<string> {
    await h.client().post('/password/forgot', { email });
    await h.settle();
    return h.tokenFromEmail(email, 'reset-password');
  }

  it('sets the new password, signs out every session and signs in fresh', async () => {
    const { client: laptop, user } = await h.signedIn('reset@example.com');
    const phone = h.client();
    await phone.post('/login', { email: 'reset@example.com', password: GOOD_PASSWORD });
    assert.equal((await phone.get('/me')).status, 200);

    const token = await requestReset('reset@example.com');
    const browser = h.client();
    const r = await browser.post('/password/reset', { token, password: OTHER_PASSWORD });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.id, user.id);
    assert.equal(r.json.user.emailVerified, true, 'the emailed link proves the address');
    assert.ok(cookieAttributes(sessionCookieHeader(r.setCookies)).has('httponly'));

    assert.equal((await laptop.get('/me')).status, 401);
    assert.equal((await phone.get('/me')).status, 401);
    assert.equal((await browser.get('/me')).status, 200);
    assert.equal((await h.client().post('/login', { email: 'reset@example.com', password: GOOD_PASSWORD })).status, 401);
    assert.equal((await h.client().post('/login', { email: 'reset@example.com', password: OTHER_PASSWORD })).status, 200);
  });

  it('confirms an unconfirmed address and signs in: the emailed link proves it', async () => {
    const { user } = await h.signup('never-confirmed@example.com');
    const token = await requestReset('never-confirmed@example.com');
    const browser = h.client();
    const r = await browser.post('/password/reset', { token, password: OTHER_PASSWORD });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.id, user.id);
    assert.equal(r.json.user.emailVerified, true);
    assert.ok(cookieAttributes(sessionCookieHeader(r.setCookies)).has('httponly'));
    assert.equal((await browser.get('/me')).json.user.emailVerified, true);
    assert.equal((await h.client().post('/login', { email: 'never-confirmed@example.com', password: OTHER_PASSWORD })).status, 200);
  });

  it('works only once', async () => {
    await h.signup('once@example.com');
    const token = await requestReset('once@example.com');
    assert.equal((await h.client().post('/password/reset', { token, password: OTHER_PASSWORD })).status, 200);
    const again = await h.client().post('/password/reset', { token, password: 'a third good password' });
    assert.equal(again.status, 400);
    assert.equal(again.json.error, 'invalid_token');
  });

  it('expires after 1 hour', async () => {
    await h.signup('late@example.com');
    const token = await requestReset('late@example.com');
    h.advance(HOUR + 1000);
    const r = await h.client().post('/password/reset', { token, password: OTHER_PASSWORD });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'invalid_token');
  });

  it('still works just before the hour is up', async () => {
    await h.signup('ontime@example.com');
    const token = await requestReset('ontime@example.com');
    h.advance(HOUR - 1000);
    assert.equal((await h.client().post('/password/reset', { token, password: OTHER_PASSWORD })).status, 200);
  });

  it('retires older links when a new one is sent', async () => {
    await h.signup('twice@example.com');
    const first = await requestReset('twice@example.com');
    const second = await requestReset('twice@example.com');
    assert.notEqual(first, second);
    assert.equal((await h.client().post('/password/reset', { token: first, password: OTHER_PASSWORD })).json.error, 'invalid_token');
    assert.equal((await h.client().post('/password/reset', { token: second, password: OTHER_PASSWORD })).status, 200);
  });

  it('refuses a weak password without using the link up', async () => {
    await h.signup('weakreset@example.com');
    const token = await requestReset('weakreset@example.com');
    const weak = await h.client().post('/password/reset', { token, password: 'short' });
    assert.equal(weak.status, 400);
    assert.equal(weak.json.error, 'weak_password');
    assert.equal(weak.json.field, 'password');
    assert.equal((await h.client().post('/password/reset', { token, password: OTHER_PASSWORD })).status, 200);
  });

  it('answers 400 invalid_token for junk, unknown or missing tokens', async () => {
    for (const token of ['junk', 'A'.repeat(43), undefined, 12345]) {
      const r = await h.client().post('/password/reset', { token, password: OTHER_PASSWORD });
      assert.equal(r.status, 400, String(token));
      assert.equal(r.json.error, 'invalid_token');
    }
  });

  it('does not accept a verification token as a reset token', async () => {
    await h.signup('mixup@example.com');
    const verifyToken = h.tokenFromEmail('mixup@example.com', 'verify-email');
    const r = await h.client().post('/password/reset', { token: verifyToken, password: OTHER_PASSWORD });
    assert.equal(r.json.error, 'invalid_token');
  });
});

describe('POST /password/change', () => {
  it('changes the password and signs out the other sessions, keeping this one', async () => {
    const { client: here } = await h.signedIn('change@example.com');
    const there = h.client();
    await there.post('/login', { email: 'change@example.com', password: GOOD_PASSWORD });

    const r = await here.post('/password/change', { currentPassword: GOOD_PASSWORD, newPassword: OTHER_PASSWORD });
    assert.equal(r.status, 204);
    assert.equal((await here.get('/me')).status, 200);
    assert.equal((await there.get('/me')).status, 401);
    assert.equal((await h.client().post('/login', { email: 'change@example.com', password: GOOD_PASSWORD })).status, 401);
    assert.equal((await h.client().post('/login', { email: 'change@example.com', password: OTHER_PASSWORD })).status, 200);
  });

  it('gives this browser a new session token: a copy of the old one stops working', async () => {
    const { client } = await h.signedIn('rotate@example.com');
    const before = client.cookie;
    const copy = h.client();
    copy.cookie = before;
    const r = await client.post('/password/change', { currentPassword: GOOD_PASSWORD, newPassword: OTHER_PASSWORD });
    assert.equal(r.status, 204);
    assert.equal(r.setCookies.filter((c) => c.startsWith('pmc_session=')).length, 1);
    assert.ok(client.cookie && client.cookie !== before, 'a new token');
    assert.equal((await client.get('/me')).status, 200);
    assert.equal((await copy.get('/me')).status, 401, 'the old token is dead');
    const rows = await h.db.prepare('SELECT COUNT(*) AS n FROM sessions').first<{ n: number }>();
    assert.equal(rows?.n, 1);
  });

  it('sends one session cookie even when the old session was due for its sliding refresh', async () => {
    const { client } = await h.signedIn('refresh-change@example.com');
    h.advance(2 * HOUR);
    const r = await client.post('/password/change', { currentPassword: GOOD_PASSWORD, newPassword: OTHER_PASSWORD });
    assert.equal(r.status, 204);
    assert.equal(r.setCookies.length, 1);
    assert.equal((await client.get('/me')).status, 200);
  });

  it('answers 401 not_signed_in without a session', async () => {
    const r = await h.client().post('/password/change', { currentPassword: GOOD_PASSWORD, newPassword: OTHER_PASSWORD });
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'not_signed_in');
  });

  it('answers 401 invalid_credentials for a wrong current password, and keeps the old one', async () => {
    const { client } = await h.signedIn('wrongcur@example.com');
    const r = await client.post('/password/change', { currentPassword: 'not my password at all', newPassword: OTHER_PASSWORD });
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'invalid_credentials');
    assert.equal((await client.get('/me')).status, 200, 'still signed in');
    assert.equal((await h.client().post('/login', { email: 'wrongcur@example.com', password: GOOD_PASSWORD })).status, 200);
  });

  it('answers 400 weak_password for a weak new password', async () => {
    const { client } = await h.signedIn('weaknew@example.com');
    const r = await client.post('/password/change', { currentPassword: GOOD_PASSWORD, newPassword: 'password1234' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'weak_password');
    assert.equal(r.json.field, 'newPassword');
  });

  it('retires outstanding reset links', async () => {
    const { client } = await h.signedIn('retire@example.com');
    await h.client().post('/password/forgot', { email: 'retire@example.com' });
    await h.settle();
    const token = h.tokenFromEmail('retire@example.com', 'reset-password');
    await client.post('/password/change', { currentPassword: GOOD_PASSWORD, newPassword: OTHER_PASSWORD });
    assert.equal((await h.client().post('/password/reset', { token, password: 'a third good password' })).json.error, 'invalid_token');
  });
});

describe('POST /email/verify', () => {
  it('confirms the address once, without signing in', async () => {
    const { user } = await h.signup('verify@example.com');
    const token = h.tokenFromEmail('verify@example.com', 'verify-email');
    const c = h.client();
    const r = await c.post('/email/verify', { token });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.id, user.id);
    assert.equal(r.json.user.emailVerified, true);
    // Confirming signs nobody in (whoever signed up may not own the address): the owner signs in.
    assert.equal(r.setCookies.length, 0);
    assert.equal(c.cookie, null);
    assert.equal(await sessionCount(), 0);
    assert.equal((await c.get('/me')).status, 401);
    assert.equal((await c.post('/login', { email: 'verify@example.com', password: GOOD_PASSWORD })).status, 200);
    const again = await h.client().post('/email/verify', { token });
    assert.equal(again.status, 400);
    assert.equal(again.json.error, 'invalid_token');
  });

  it('ends any session the address had before it was confirmed (there should be none)', async () => {
    const { user } = await h.signup('lingering@example.com');
    const planted = h.client();
    planted.cookie = await createSession(h.db, user.id, 'planted', h.now);
    await h.confirm('lingering@example.com');
    assert.equal(await sessionCount(), 0);
    assert.equal((await planted.get('/me')).status, 401);
  });

  it('a second link once the address is confirmed: 200 again, its sessions left alone, one email_verified event', async () => {
    await h.signup('two-links@example.com');
    const first = h.tokenFromEmail('two-links@example.com', 'verify-email');
    await h.client().post('/email/resend', { email: 'two-links@example.com' });
    await h.settle();
    const second = h.tokenFromEmail('two-links@example.com', 'verify-email');
    assert.notEqual(first, second);
    assert.equal((await h.client().post('/email/verify', { token: second })).status, 200);
    const member = h.client();
    assert.equal((await member.post('/login', { email: 'two-links@example.com', password: GOOD_PASSWORD })).status, 200);
    const r = await h.client().post('/email/verify', { token: first });
    assert.equal(r.status, 200);
    assert.equal(r.json.user.emailVerified, true);
    assert.equal((await member.get('/me')).status, 200);
    const events = await h.db.prepare("SELECT COUNT(*) AS n FROM auth_events WHERE type = 'email_verified'").first<{ n: number }>();
    assert.equal(events?.n, 1);
  });

  it('expires after 7 days', async () => {
    await h.signup('slowverify@example.com');
    const token = h.tokenFromEmail('slowverify@example.com', 'verify-email');
    h.advance(7 * DAY + 1000);
    assert.equal((await h.client().post('/email/verify', { token })).json.error, 'invalid_token');
  });

  it('still works on day 6', async () => {
    await h.signup('day6@example.com');
    const token = h.tokenFromEmail('day6@example.com', 'verify-email');
    h.advance(6 * DAY);
    assert.equal((await h.client().post('/email/verify', { token })).status, 200);
  });

  it('answers 400 invalid_token for junk or unknown tokens', async () => {
    for (const token of ['', 'x'.repeat(43), null]) {
      const r = await h.client().post('/email/verify', { token });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'invalid_token');
    }
  });

  it('does not confirm an address the link was not sent to', async () => {
    const { user } = await h.signup('first@example.com');
    const token = h.tokenFromEmail('first@example.com', 'verify-email');
    await h.db.prepare('UPDATE users SET email = ?1 WHERE id = ?2').bind('second@example.com', user.id).run();
    assert.equal((await h.client().post('/email/verify', { token })).json.error, 'invalid_token');
  });
});

describe('POST /email/resend', () => {
  it('sends a new confirmation link to an unconfirmed address - no session needed', async () => {
    await h.signup('resend@example.com', GOOD_PASSWORD, 'Rae');
    const first = h.tokenFromEmail('resend@example.com', 'verify-email');
    const before = h.outbox.messages.length;
    const r = await h.client().post('/email/resend', { email: ' Resend@Example.com ' });
    assert.equal(r.status, 202);
    assert.deepEqual(r.json, { ok: true });
    assert.equal(r.setCookies.length, 0);
    await h.settle();
    assert.equal(h.outbox.messages.length, before + 1);
    const mail = h.outbox.latest('resend@example.com', 'verify-email');
    assert.match(mail?.html ?? '', />Hi,<\/p>/); // never the name typed at sign-up (security review 2026-12-06)
    assert.match(mail?.text ?? '', /If you didn't create this account, ignore this email\./);
    // A new link; each one works until it is used.
    const token = h.tokenFromEmail('resend@example.com', 'verify-email');
    assert.notEqual(token, first);
    assert.equal((await h.client().post('/email/verify', { token })).status, 200);
  });

  it('answers an unknown and a confirmed address exactly like an unconfirmed one, and sends them nothing', async () => {
    await h.signup('waiting@example.com');
    await h.signupConfirmed('done@example.com');
    await h.settle();
    const before = h.outbox.messages.length;
    const waiting = await h.client().post('/email/resend', { email: 'waiting@example.com' });
    const done = await h.client().post('/email/resend', { email: 'done@example.com' });
    const unknown = await h.client().post('/email/resend', { email: 'nobody@example.com' });
    const headerNames = (r: { headers: Headers }) => [...r.headers.keys()].filter((k) => k !== 'date').sort();
    for (const r of [done, unknown]) {
      assert.equal(r.status, waiting.status);
      assert.deepEqual(r.json, waiting.json);
      assert.deepEqual(headerNames(r), headerNames(waiting));
    }
    await h.settle();
    assert.equal(h.outbox.messages.length, before + 1);
    assert.equal(h.outbox.messages.at(-1)?.to, 'waiting@example.com');
  });

  it('sends nothing to a disabled account', async () => {
    const { user } = await h.signup('off@example.com');
    await h.db.prepare('UPDATE users SET disabled_at = ?1 WHERE id = ?2').bind(h.now, user.id).run();
    const before = h.outbox.messages.length;
    assert.equal((await h.client().post('/email/resend', { email: 'off@example.com' })).status, 202);
    await h.settle();
    assert.equal(h.outbox.messages.length, before);
  });

  it('needs the email address, signed in or not (a session is not used)', async () => {
    const { client } = await h.signedIn('member@example.com');
    for (const c of [client, h.client()]) {
      for (const payload of [{}, { email: 'nope' }, { email: 42 }]) {
        const r = await c.post('/email/resend', payload);
        assert.equal(r.status, 400, JSON.stringify(payload));
        assert.equal(r.json.error, 'invalid_input');
        assert.equal(r.json.field, 'email');
      }
    }
  });

  it('records the link sent, never the address typed', async () => {
    const { user } = await h.signup('logged@example.com');
    await h.client().post('/email/resend', { email: 'logged@example.com' });
    await h.client().post('/email/resend', { email: 'stranger@example.com' });
    await h.settle();
    const events = (await h.db.prepare("SELECT * FROM auth_events WHERE type = 'email_verification_sent'").all<any>()).results;
    assert.deepEqual(events.map((e) => e.user_id), [user.id, user.id]);
    assert.ok(!JSON.stringify(events).includes('stranger@example.com'));
  });
});

describe('Turnstile (when TURNSTILE_SECRET is set)', () => {
  it('checks the token on sign-up, forgot and resend, and nowhere else', async () => {
    const seen: Array<[string, string | null]> = [];
    const t = new Harness({ env: { TURNSTILE_SECRET: 'secret', TURNSTILE_SITE_KEY: 'site' } });
    t.turnstile = async (token, ip) => {
      seen.push([token, ip]);
      return token === 'good-token';
    };
    const c = t.client({ ip: '192.0.2.7' });
    let r = await c.post('/signup', { phone: TEST_PHONE, email: 'ts@example.com', password: GOOD_PASSWORD });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'turnstile_failed');
    r = await c.post('/signup', { phone: TEST_PHONE, email: 'ts@example.com', password: GOOD_PASSWORD, turnstileToken: 'bad-token' });
    assert.equal(r.json.error, 'turnstile_failed');
    r = await c.post('/signup', { phone: TEST_PHONE, email: 'ts@example.com', password: GOOD_PASSWORD, turnstileToken: 'good-token' });
    assert.equal(r.status, 201);
    assert.deepEqual(seen.at(-1), ['good-token', '192.0.2.7']);

    // (sign-in gets past where Turnstile would be, to the password: 403 for this unconfirmed address)
    assert.equal((await t.client().post('/login', { email: 'ts@example.com', password: GOOD_PASSWORD })).json.error, 'email_not_verified');

    r = await t.client().post('/password/forgot', { email: 'ts@example.com' });
    assert.equal(r.json.error, 'turnstile_failed');
    r = await t.client().post('/password/forgot', { email: 'ts@example.com', turnstileToken: 'good-token' });
    assert.equal(r.status, 202);

    r = await t.client().post('/email/resend', { email: 'ts@example.com' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error, 'turnstile_failed');
    r = await t.client().post('/email/resend', { email: 'ts@example.com', turnstileToken: 'bad-token' });
    assert.equal(r.json.error, 'turnstile_failed');
    r = await t.client().post('/email/resend', { email: 'ts@example.com', turnstileToken: 'good-token' });
    assert.equal(r.status, 202);
    await t.settle();
    assert.equal(t.outbox.messages.filter((m) => m.kind === 'verify-email').length, 2);

    await t.confirm('ts@example.com');
    assert.equal((await t.client().post('/login', { email: 'ts@example.com', password: GOOD_PASSWORD })).status, 200);
    t.close();
  });

  it('is not required when TURNSTILE_SECRET is not set', async () => {
    const r = await h.client().post('/signup', { phone: TEST_PHONE, email: 'nots@example.com', password: GOOD_PASSWORD, turnstileToken: 'whatever' });
    assert.equal(r.status, 201);
  });
});

describe('error shape', () => {
  it('always has error and message, and field when it is about one field', async () => {
    const r = await h.client().post('/signup', { phone: TEST_PHONE, email: 'bad', password: GOOD_PASSWORD });
    assert.deepEqual(Object.keys(r.json).sort(), ['error', 'field', 'message']);
    assert.equal(r.headers.get('content-type')?.startsWith('application/json'), true);
  });
});

describe('development outbox endpoint', () => {
  it('lists messages in development and is absent in production', async () => {
    const dev = new Harness({ dev: true, baseUrl: 'http://localhost:4900' });
    await dev.client({ origin: 'http://localhost:4900' }).post('/signup', { phone: TEST_PHONE, email: 'outbox@example.com', password: GOOD_PASSWORD });
    await dev.settle();
    const r = await dev.client().get('/dev/outbox?to=outbox@example.com');
    assert.equal(r.status, 200);
    assert.equal(r.json.messages[0].kind, 'verify-email');
    // Security review 2026-12-06 (DNS rebinding): a page on evil.example pointing its name at 127.0.0.1
    // reads this server as "same origin" - the Host header still says evil.example.
    for (const host of ['evil.example:4900', 'localhost.evil.example', '127.0.0.1.nip.io:4900']) {
      const rebound = await dev.client().call('GET', '/dev/outbox?to=outbox@example.com', undefined, { headers: { host } });
      assert.equal(rebound.status, 404, host);
    }
    for (const host of ['localhost:4900', '127.0.0.1:4900', '[::1]:4900']) {
      assert.equal((await dev.client().call('GET', '/dev/outbox', undefined, { headers: { host } })).status, 200, host);
    }
    dev.close();
    assert.equal((await h.client().get('/dev/outbox')).status, 404);
  });
});
