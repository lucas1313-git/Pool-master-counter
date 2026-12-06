import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { RATE_LIMITS } from '../src/rate-limit.ts';
import { GOOD_PASSWORD, Harness, OTHER_PASSWORD } from './helpers.ts';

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
  it('limits sign-in attempts per email (10 per 15 min), even with the right password', async () => {
    await h.signup('target@example.com');
    for (let i = 0; i < RATE_LIMITS.loginEmail.limit; i++) {
      // A different IP each time: the per-email limit is what stops this.
      const r = await h.client({ ip: `10.0.0.${i + 1}` }).post('/login', { email: 'target@example.com', password: OTHER_PASSWORD });
      assert.equal(r.status, 401);
    }
    const blocked = await h.client({ ip: '10.0.1.1' }).post('/login', { email: 'TARGET@example.com', password: GOOD_PASSWORD });
    assertLimited(blocked);
    assert.ok(blocked.json.retryAfter <= 15 * 60);

    h.advance(15 * MIN);
    const later = await h.client({ ip: '10.0.1.2' }).post('/login', { email: 'target@example.com', password: GOOD_PASSWORD });
    assert.equal(later.status, 200);
  });

  it('a successful sign-in clears the per-email counter', async () => {
    await h.signup('clears@example.com');
    for (let i = 0; i < RATE_LIMITS.loginEmail.limit - 1; i++) {
      await h.client().post('/login', { email: 'clears@example.com', password: OTHER_PASSWORD });
    }
    assert.equal((await h.client().post('/login', { email: 'clears@example.com', password: GOOD_PASSWORD })).status, 200);
    for (let i = 0; i < RATE_LIMITS.loginEmail.limit - 1; i++) {
      assert.equal((await h.client().post('/login', { email: 'clears@example.com', password: OTHER_PASSWORD })).status, 401);
    }
  });

  it('limits unknown emails the same way (no enumeration through the limiter)', async () => {
    for (let i = 0; i < RATE_LIMITS.loginEmail.limit; i++) {
      await h.client().post('/login', { email: 'ghost@example.com', password: OTHER_PASSWORD });
    }
    assertLimited(await h.client().post('/login', { email: 'ghost@example.com', password: OTHER_PASSWORD }));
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
      const r = await h.client({ ip: '203.0.113.20' }).post('/signup', { email: `s${i}@example.com`, password: GOOD_PASSWORD });
      assert.equal(r.status, 201);
    }
    assertLimited(await h.client({ ip: '203.0.113.20' }).post('/signup', { email: 'more@example.com', password: GOOD_PASSWORD }));
    assert.equal((await h.client({ ip: '203.0.113.21' }).post('/signup', { email: 'more@example.com', password: GOOD_PASSWORD })).status, 201);
    h.advance(60 * MIN);
    assert.equal((await h.client({ ip: '203.0.113.20' }).post('/signup', { email: 'again@example.com', password: GOOD_PASSWORD })).status, 201);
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

  it('limits verification-email resends per user (5 per hour)', async () => {
    const { client } = await h.signup('resender@example.com');
    for (let i = 0; i < RATE_LIMITS.resendUser.limit; i++) {
      assert.equal((await client.post('/email/resend')).status, 202);
    }
    assertLimited(await client.post('/email/resend'));
  });

  it('limits wrong current passwords on change (10 per 15 min)', async () => {
    const { client } = await h.signup('changer@example.com');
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
    for (let i = 0; i < RATE_LIMITS.loginEmail.limit + 3; i++) {
      await h.client().post('/login', { email: 'private@example.com', password: OTHER_PASSWORD });
    }
    const rows = (await h.db.prepare('SELECT key FROM rate_limits').all<{ key: string }>()).results;
    for (const row of rows) assert.match(row.key, /^[0-9a-f]{64}$/);
    const blocks = await h.db.prepare("SELECT COUNT(*) AS n FROM auth_events WHERE type = 'rate_limited'").first<{ n: number }>();
    assert.equal(blocks?.n, 1);
  });
});
