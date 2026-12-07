import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { sha256Hex } from '../src/crypto.ts';
import { RATE_LIMITS } from '../src/rate-limit.ts';
import { GOOD_PASSWORD, Harness, OTHER_PASSWORD, TEST_PHONE } from './helpers.ts';

const MIN = 60_000;

let h: Harness;
beforeEach(() => {
  h = new Harness();
});
afterEach(() => {
  h.close();
});

function assertLimited(r: { status: number; json: any; headers: Headers }): void {
  assert.equal(r.status, 429);
  assert.equal(r.json.error, 'rate_limited');
  assert.ok(Number.isInteger(r.json.retryAfter) && r.json.retryAfter > 0, `retryAfter ${r.json.retryAfter}`);
  assert.equal(r.headers.get('retry-after'), String(r.json.retryAfter));
}

describe('rate limits', () => {
  it('limits sign-in attempts per email from one IP (10 per 15 min), even with the right password', async () => {
    await h.signupConfirmed('target@example.com');
    const ip = '203.0.113.50';
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit; i++) {
      const r = await h.client({ ip }).post('/login', { email: 'target@example.com', password: OTHER_PASSWORD });
      assert.equal(r.status, 401);
    }
    const blocked = await h.client({ ip }).post('/login', { email: 'TARGET@example.com', password: GOOD_PASSWORD });
    assertLimited(blocked);
    assert.ok(blocked.json.retryAfter <= 15 * 60);

    h.advance(15 * MIN);
    const later = await h.client({ ip }).post('/login', { email: 'target@example.com', password: GOOD_PASSWORD });
    assert.equal(later.status, 200);
  });

  it("someone else's wrong passwords from one IP never lock the owner out", async () => {
    await h.signupConfirmed('victim@example.com');
    const attacker = '203.0.113.66';
    // Four 15-minute windows of guessing from one address inside the hour: 10 counted in each, the rest
    // refused - 40 against the address's total of 60.
    for (let window = 0; window < 4; window++) {
      if (window > 0) h.advance(15 * MIN);
      for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit + 5; i++) {
        await h.client({ ip: attacker }).post('/login', { email: 'victim@example.com', password: OTHER_PASSWORD });
      }
    }
    assertLimited(await h.client({ ip: attacker }).post('/login', { email: 'victim@example.com', password: OTHER_PASSWORD }));
    // The owner, from their own address, gets in.
    const owner = await h.client({ ip: '198.51.100.200' }).post('/login', { email: 'victim@example.com', password: GOOD_PASSWORD });
    assert.equal(owner.status, 200);
  });

  it('limits sign-in attempts per email in total, from many IPs (60 per hour)', async () => {
    await h.signupConfirmed('spread@example.com');
    for (let i = 0; i < RATE_LIMITS.loginEmail.limit; i++) {
      const r = await h.client({ ip: `10.0.${Math.floor(i / 200)}.${(i % 200) + 1}` }).post('/login', {
        email: 'spread@example.com',
        password: OTHER_PASSWORD,
      });
      assert.equal(r.status, 401);
    }
    const blocked = await h.client({ ip: '10.9.9.9' }).post('/login', { email: 'spread@example.com', password: GOOD_PASSWORD });
    assertLimited(blocked);
    assert.ok(blocked.json.retryAfter <= 60 * 60);
    h.advance(60 * MIN);
    assert.equal((await h.client({ ip: '10.9.9.9' }).post('/login', { email: 'spread@example.com', password: GOOD_PASSWORD })).status, 200);
  });

  it('a successful sign-in clears the per-email counter of its IP', async () => {
    await h.signupConfirmed('clears@example.com');
    const ip = '203.0.113.70';
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit - 1; i++) {
      await h.client({ ip }).post('/login', { email: 'clears@example.com', password: OTHER_PASSWORD });
    }
    assert.equal((await h.client({ ip }).post('/login', { email: 'clears@example.com', password: GOOD_PASSWORD })).status, 200);
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit - 1; i++) {
      assert.equal((await h.client({ ip }).post('/login', { email: 'clears@example.com', password: OTHER_PASSWORD })).status, 401);
    }
  });

  it('the right password for an unconfirmed address clears that counter too (it proves the password)', async () => {
    await h.signup('not-yet@example.com');
    const ip = '203.0.113.71';
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit - 1; i++) {
      await h.client({ ip }).post('/login', { email: 'not-yet@example.com', password: OTHER_PASSWORD });
    }
    const right = await h.client({ ip }).post('/login', { email: 'not-yet@example.com', password: GOOD_PASSWORD });
    assert.equal(right.json.error, 'email_not_verified');
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit - 1; i++) {
      assert.equal((await h.client({ ip }).post('/login', { email: 'not-yet@example.com', password: OTHER_PASSWORD })).status, 401);
    }
  });

  it('a password reset clears the sign-in counters of the address', async () => {
    await h.signup('reset-me@example.com');
    for (let i = 0; i < RATE_LIMITS.loginEmail.limit; i++) {
      await h.client({ ip: `10.1.${Math.floor(i / 200)}.${(i % 200) + 1}` }).post('/login', { email: 'reset-me@example.com', password: OTHER_PASSWORD });
    }
    assertLimited(await h.client({ ip: '10.2.0.1' }).post('/login', { email: 'reset-me@example.com', password: GOOD_PASSWORD }));
    await h.client({ ip: '10.2.0.1' }).post('/password/forgot', { email: 'reset-me@example.com' });
    await h.settle();
    const token = h.tokenFromEmail('reset-me@example.com', 'reset-password');
    assert.equal((await h.client({ ip: '10.2.0.1' }).post('/password/reset', { token, password: 'a brand new pass phrase' })).status, 200);
    assert.equal((await h.client({ ip: '10.2.0.2' }).post('/login', { email: 'reset-me@example.com', password: 'a brand new pass phrase' })).status, 200);
  });

  it('limits unknown emails the same way (no enumeration through the limiter)', async () => {
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit; i++) {
      await h.client({ ip: '203.0.113.80' }).post('/login', { email: 'ghost@example.com', password: OTHER_PASSWORD });
    }
    assertLimited(await h.client({ ip: '203.0.113.80' }).post('/login', { email: 'ghost@example.com', password: OTHER_PASSWORD }));
  });

  it('counts an IPv6 address by its /64 network, so changing the last 64 bits does not help', async () => {
    for (let i = 0; i < RATE_LIMITS.loginIp.limit; i++) {
      const r = await h.client({ ip: `2001:db8:aa:bb:${(i + 1).toString(16)}::${i + 7}` }).post('/login', {
        email: `v6-${i}@example.com`,
        password: OTHER_PASSWORD,
      });
      assert.equal(r.status, 401);
    }
    assertLimited(await h.client({ ip: '2001:db8:aa:bb:ffff:ffff:ffff:fffe' }).post('/login', { email: 'v6-x@example.com', password: OTHER_PASSWORD }));
    // The next /64 is someone else.
    assert.equal((await h.client({ ip: '2001:db8:aa:bc::1' }).post('/login', { email: 'v6-x@example.com', password: OTHER_PASSWORD })).status, 401);
  });

  // Security review 2026-12-06: one /48 (free from IPv6 tunnel brokers) holds 65,536 /64s.
  it('stops an attacker who rotates /64s inside one /48 (200 sign-in attempts per 15 min), not the next /48', async () => {
    assert.equal(RATE_LIMITS.loginNet.limit, 200);
    for (let i = 0; i < RATE_LIMITS.loginNet.limit; i++) {
      const r = await h.client({ ip: `2001:db8:77:${(i + 1).toString(16)}::1` }).post('/login', { email: `spray-${i}@example.com`, password: OTHER_PASSWORD });
      assert.equal(r.status, 401, `attempt ${i}`);
    }
    const blocked = await h.client({ ip: '2001:db8:77:ffff::1' }).post('/login', { email: 'spray-x@example.com', password: OTHER_PASSWORD });
    assertLimited(blocked);
    assert.ok(blocked.json.retryAfter <= 15 * 60);
    // A refused attempt isn't counted further: the target's own per-email allowance is untouched.
    const row = await h.db.prepare('SELECT count FROM rate_limits WHERE key = ?1').bind(sha256Hex('loginEmail:spray-x@example.com')).first();
    assert.equal(row, null);
    // The next /48, and IPv4, are someone else.
    assert.equal((await h.client({ ip: '2001:db8:78::1' }).post('/login', { email: 'spray-x@example.com', password: OTHER_PASSWORD })).status, 401);
    assert.equal((await h.client({ ip: '203.0.113.77' }).post('/login', { email: 'spray-x@example.com', password: OTHER_PASSWORD })).status, 401);
  });

  it('limits sign-up, forgot, resend and link submissions per /48 too', async () => {
    h.close();
    h = new Harness({ rateLimits: { signupNet: { limit: 3, windowMs: 60 * MIN }, forgotNet: { limit: 3, windowMs: 60 * MIN }, resendNet: { limit: 3, windowMs: 60 * MIN }, tokenNet: { limit: 3, windowMs: 15 * MIN } } });
    const fresh = (i: number) => h.client({ ip: `2001:db8:99:${(i + 1).toString(16)}::1` });
    const calls: Array<[string, (i: number) => unknown]> = [
      ['/signup', (i) => ({ phone: TEST_PHONE, email: `n${i}@example.com`, password: GOOD_PASSWORD })],
      ['/password/forgot', (i) => ({ email: `n${i}@example.com` })],
      ['/email/resend', (i) => ({ email: `n${i}@example.com` })],
      ['/email/verify', () => ({ token: 'A'.repeat(43) })],
    ];
    let n = 0;
    for (const [path, body] of calls) {
      for (let i = 0; i < 3; i++) assert.notEqual((await fresh(n++).post(path, body(i))).status, 429, `${path} ${i}`);
      assertLimited(await fresh(n++).post(path, body(9)));
    }
  });

  it('does not count an attempt the per-IP limit refused against the per-email limits', async () => {
    await h.signup('bystander@example.com');
    const ip = '203.0.113.90';
    for (let i = 0; i < RATE_LIMITS.loginIp.limit; i++) {
      await h.client({ ip }).post('/login', { email: `other-${i}@example.com`, password: OTHER_PASSWORD });
    }
    for (let i = 0; i < 20; i++) {
      assertLimited(await h.client({ ip }).post('/login', { email: 'bystander@example.com', password: OTHER_PASSWORD }));
    }
    const row = await h.db
      .prepare('SELECT count FROM rate_limits WHERE key = ?1')
      .bind(sha256Hex('loginEmail:bystander@example.com'))
      .first<{ count: number }>();
    assert.equal(row, null);
  });

  it('limits sign-in attempts per IP (50 per 15 min)', async () => {
    for (let i = 0; i < RATE_LIMITS.loginIp.limit; i++) {
      const r = await h.client({ ip: '203.0.113.9' }).post('/login', { email: `u${i}@example.com`, password: OTHER_PASSWORD });
      assert.equal(r.status, 401);
    }
    assertLimited(await h.client({ ip: '203.0.113.9' }).post('/login', { email: 'next@example.com', password: OTHER_PASSWORD }));
    // Another address is unaffected.
    assert.equal((await h.client({ ip: '203.0.113.10' }).post('/login', { email: 'next@example.com', password: OTHER_PASSWORD })).status, 401);
  });

  it('limits sign-ups per IP (20 per hour)', async () => {
    for (let i = 0; i < RATE_LIMITS.signupIp.limit; i++) {
      const r = await h.client({ ip: '203.0.113.20' }).post('/signup', { phone: TEST_PHONE, email: `s${i}@example.com`, password: GOOD_PASSWORD });
      assert.equal(r.status, 201);
    }
    assertLimited(await h.client({ ip: '203.0.113.20' }).post('/signup', { phone: TEST_PHONE, email: 'more@example.com', password: GOOD_PASSWORD }));
    assert.equal((await h.client({ ip: '203.0.113.21' }).post('/signup', { phone: TEST_PHONE, email: 'more@example.com', password: GOOD_PASSWORD })).status, 201);
    h.advance(60 * MIN);
    assert.equal((await h.client({ ip: '203.0.113.20' }).post('/signup', { phone: TEST_PHONE, email: 'again@example.com', password: GOOD_PASSWORD })).status, 201);
  });

  it('limits forgot-password per email (5 per hour), for known and unknown addresses alike', async () => {
    await h.signup('often@example.com');
    for (const email of ['often@example.com', 'never@example.com']) {
      for (let i = 0; i < RATE_LIMITS.forgotEmail.limit; i++) {
        assert.equal((await h.client().post('/password/forgot', { email })).status, 202);
      }
      assertLimited(await h.client().post('/password/forgot', { email }));
    }
  });

  it('limits forgot-password per IP (20 per hour)', async () => {
    for (let i = 0; i < RATE_LIMITS.forgotIp.limit; i++) {
      assert.equal((await h.client({ ip: '203.0.113.30' }).post('/password/forgot', { email: `f${i}@example.com` })).status, 202);
    }
    assertLimited(await h.client({ ip: '203.0.113.30' }).post('/password/forgot', { email: 'f99@example.com' }));
  });

  it('limits confirmation-link resends per email (5 per hour), for known and unknown addresses alike', async () => {
    await h.signup('resender@example.com');
    for (const email of ['resender@example.com', 'never@example.com']) {
      for (let i = 0; i < RATE_LIMITS.resendEmail.limit; i++) {
        assert.equal((await h.client().post('/email/resend', { email })).status, 202);
      }
      assertLimited(await h.client().post('/email/resend', { email: email.toUpperCase() }));
    }
    h.advance(60 * MIN);
    assert.equal((await h.client().post('/email/resend', { email: 'resender@example.com' })).status, 202);
  });

  it('limits confirmation-link resends per IP (20 per hour)', async () => {
    for (let i = 0; i < RATE_LIMITS.resendIp.limit; i++) {
      assert.equal((await h.client({ ip: '203.0.113.35' }).post('/email/resend', { email: `r${i}@example.com` })).status, 202);
    }
    assertLimited(await h.client({ ip: '203.0.113.35' }).post('/email/resend', { email: 'r99@example.com' }));
    assert.equal((await h.client({ ip: '203.0.113.36' }).post('/email/resend', { email: 'r99@example.com' })).status, 202);
  });

  it('limits wrong current passwords on change (10 per 15 min)', async () => {
    const { client } = await h.signedIn('changer@example.com');
    for (let i = 0; i < RATE_LIMITS.changeUser.limit; i++) {
      assert.equal((await client.post('/password/change', { currentPassword: 'wrong guess number', newPassword: OTHER_PASSWORD })).status, 401);
    }
    assertLimited(await client.post('/password/change', { currentPassword: GOOD_PASSWORD, newPassword: OTHER_PASSWORD }));
  });

  it('limits reset / verify link submissions per IP (30 per 15 min)', async () => {
    for (let i = 0; i < RATE_LIMITS.tokenIp.limit; i++) {
      const r = await h.client({ ip: '203.0.113.40' }).post('/email/verify', { token: 'B'.repeat(43) });
      assert.equal(r.json.error, 'invalid_token');
    }
    assertLimited(await h.client({ ip: '203.0.113.40' }).post('/password/reset', { token: 'B'.repeat(43), password: OTHER_PASSWORD }));
  });

  it('keeps no email or IP in the counters table, and logs a block once per window', async () => {
    for (let i = 0; i < RATE_LIMITS.loginEmailIp.limit + 3; i++) {
      await h.client({ ip: '203.0.113.99' }).post('/login', { email: 'private@example.com', password: OTHER_PASSWORD });
    }
    const rows = (await h.db.prepare('SELECT key FROM rate_limits').all<{ key: string }>()).results;
    for (const row of rows) assert.match(row.key, /^[0-9a-f]{64}$/);
    const blocks = await h.db.prepare("SELECT COUNT(*) AS n FROM auth_events WHERE type = 'rate_limited'").first<{ n: number }>();
    assert.equal(blocks?.n, 1);
  });
});
