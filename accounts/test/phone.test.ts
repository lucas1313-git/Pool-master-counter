// The phone number (2026-12-07, the owner: "in the signin for an account, I need the email and the phone number of
// the person registering and a notification to say that we will send game ressults and invitations using these"):
// required at sign-up, checked and normalised; the person's own in GET /me and changed from the account page;
// the site manager's account lookup; never in a session's answers, an email or the audit trail; never unique.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { readPhone } from '../src/validate.ts';
import { GOOD_PASSWORD, Harness, TEST_PHONE } from './helpers.ts';
import { expectStatus, person, spaceHarness, world } from './space-helpers.ts';

const STORED = '+15550100000'; // TEST_PHONE, normalised
const DIGITS = '5550100000';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

describe('the phone number at sign-up', () => {
  it('is required, and stored normalised with the time the notice was seen', async () => {
    const missing = await h.client().post('/signup', { email: 'nophone@example.com', password: GOOD_PASSWORD });
    assert.equal(missing.status, 400);
    assert.equal(missing.json.error, 'invalid_input');
    assert.equal(missing.json.field, 'phone');
    const r = await h.client().post('/signup', { email: 'phone@example.com', password: GOOD_PASSWORD, phone: TEST_PHONE });
    expectStatus(r, 201);
    // (the sign-up answer is the usual public user: no phone in it)
    assert.equal(r.json.user.phone, undefined);
    const row = await h.db.prepare('SELECT phone, contact_notice_at, created_at FROM users WHERE email = ?1').bind('phone@example.com').first<any>();
    assert.equal(row.phone, STORED);
    assert.equal(row.contact_notice_at, h.now);
  });

  for (const [typed, stored] of [
    ['+1 (555) 010-0000', '+15550100000'],
    ['555.010.1234', '5550101234'],
    ['  +44 20 7946 0958 ', '+442079460958'],
    ['0612345678', '0612345678'],
    ['1234567', '1234567'],
    ['+123456789012345', '+123456789012345'],
    // (as a phone's contacts give it - 2026-12-08, the owner: "when I try to post all my phone numbers missed a number":
    // invisible marks, other spaces and dashes, full-width digits, an extension - made plain, cleanPhone)
    ['\u202A(514) 555\u20111234\u202C', '5145551234'],
    ['+1\u00A0514\u00A0555\u00A01234', '+15145551234'],
    ['+33\u202F6\u202F12\u202F34\u202F56\u202F78', '+33612345678'],
    ['\uFF15\uFF11\uFF14\uFF15\uFF15\uFF15\uFF11\uFF12\uFF13\uFF14', '5145551234'],
    ['555 010 0000 ext 12', '5550100000'],
    ['514-555-1234 x9', '5145551234'],
    ['555\u200B0100000', '5550100000'],
  ] as const) {
    it(`normalises ${JSON.stringify(typed)} to ${stored}`, () => {
      assert.equal(readPhone({ phone: typed }), stored);
    });
  }

  for (const [label, phone] of [
    ['6 digits', '123-456'],
    ['16 digits', '+1234567890123456'],
    ['letters', '555-CALL-NOW'],
    ['a + inside', '555+0100000'],
    ['two +', '++15550100000'],
    ['a slash', '555/010/0000'],
    ['a line break', '555\n0100000'],
    ['far too long', '1 '.repeat(30)],
    ['a number, not text', 5550100000],
    ['empty', '   '],
  ] as const) {
    it(`refuses ${label} under the phone field`, async () => {
      const r = await h.client().post('/signup', { email: 'bad.phone@example.com', password: GOOD_PASSWORD, phone });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'invalid_input');
      assert.equal(r.json.field, 'phone');
      assert.equal(await h.db.prepare('SELECT 1 AS x FROM users WHERE email = ?1').bind('bad.phone@example.com').first(), null);
    });
  }

  it('is never unique: two accounts can give the same number (an "already used" would tell who has an account)', async () => {
    expectStatus(await h.client().post('/signup', { email: 'a@example.com', password: GOOD_PASSWORD, phone: TEST_PHONE }), 201);
    expectStatus(await h.client().post('/signup', { email: 'b@example.com', password: GOOD_PASSWORD, phone: '+1 555 010 0000' }), 201);
  });

  it('never goes into the confirmation email, the audit trail or a log line', async () => {
    const logs: string[] = [];
    const original = { log: console.log, warn: console.warn, error: console.error };
    for (const k of ['log', 'warn', 'error'] as const) console[k] = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    try {
      await h.signedIn('quiet@example.com');
      await h.settle();
    } finally {
      Object.assign(console, original);
    }
    const mail = h.outbox.latest('quiet@example.com', 'verify-email')!;
    assert.equal(mail.text.includes(DIGITS) || mail.html.includes(DIGITS), false);
    const events = JSON.stringify((await h.db.prepare('SELECT * FROM auth_events').all()).results);
    assert.equal(events.includes(DIGITS), false);
    assert.equal(logs.join('\n').includes(DIGITS), false);
  });
});

describe('the phone number afterwards', () => {
  it('GET /me has it (the person themselves); sign-in\'s answer does not', async () => {
    const { client } = await h.signedIn('me@example.com');
    const me = await client.get('/me');
    assert.equal(me.json.user.phone, STORED);
    const login = await h.client().post('/login', { email: 'me@example.com', password: GOOD_PASSWORD });
    assert.equal(login.json.user.phone, undefined);
  });

  it('POST /phone/change: adds or changes it (an account made before has none), notes the notice, audits without the number', async () => {
    const { client, user } = await h.signedIn('old@example.com');
    await h.db.prepare('UPDATE users SET phone = NULL, contact_notice_at = NULL WHERE id = ?1').bind(user.id).run();
    assert.equal((await client.get('/me')).json.user.phone, null);
    h.advance(1000);
    const r = await client.post('/phone/change', { phone: ' +33 6 12 34 56 78 ' });
    expectStatus(r, 200);
    assert.equal(r.json.user.phone, '+33612345678');
    assert.equal(r.json.user.email, 'old@example.com');
    assert.equal((await client.get('/me')).json.user.phone, '+33612345678');
    const row = await h.db.prepare('SELECT contact_notice_at FROM users WHERE id = ?1').bind(user.id).first<any>();
    assert.equal(row.contact_notice_at, h.now);
    const event = await h.db.prepare("SELECT * FROM auth_events WHERE type = 'phone_changed'").first<any>();
    assert.equal(event.user_id, user.id);
    assert.equal(event.detail, null);
    assert.equal(JSON.stringify(event).includes('612345678'), false);
  });

  it('refuses a bad number, other fields, no session, another site, and too many changes', async () => {
    h.close();
    h = new Harness({ rateLimits: { phoneUser: { limit: 2, windowMs: 15 * 60 * 1000 } } });
    const { client } = await h.signedIn('limits@example.com');
    const bad = await client.post('/phone/change', { phone: '12' });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.field, 'phone');
    const extra = await client.post('/phone/change', { phone: TEST_PHONE, email: 'x@example.com' });
    assert.equal(extra.status, 400);
    assert.equal(extra.json.field, 'email');
    assert.equal((await h.client().post('/phone/change', { phone: TEST_PHONE })).status, 401);
    assert.equal((await client.post('/phone/change', { phone: TEST_PHONE }, { origin: 'https://evil.example' })).status, 403);
    expectStatus(await client.post('/phone/change', { phone: '+1 555 010 0001' }), 200);
    expectStatus(await client.post('/phone/change', { phone: '+1 555 010 0002' }), 200);
    const third = await client.post('/phone/change', { phone: '+1 555 010 0003' });
    assert.equal(third.status, 429);
    assert.equal((await client.get('/me')).json.user.phone, '+15550100002');
  });

  it("is in no session answer - members, requests, invitations, activity, the site manager's lists - only the account lookup", async () => {
    const w = await world(h); // (everyone signed up with TEST_PHONE)
    await w.player.client.post(`/spaces/${w.spaceId}/request-manager`, {});
    await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'someone@example.com' });
    const answers = [
      await w.owner.client.get(`/spaces/${w.spaceId}`),
      await w.manager.client.get(`/spaces/${w.spaceId}`),
      await w.player.client.get(`/spaces/${w.spaceId}`),
      await w.owner.client.get('/spaces'),
      await w.owner.client.get(`/spaces/${w.spaceId}/events`),
      await w.player.client.get('/spaces/requests'),
      await w.admin.client.get('/admin/spaces'),
      await w.admin.client.get(`/admin/spaces/${w.spaceId}`),
      await w.admin.client.get('/admin/requests'),
      await w.admin.client.get('/admin/managers'),
      await w.admin.client.get('/admin/accounts?q=example'),
      await w.admin.client.get('/admin/events'),
    ];
    for (const r of answers) {
      expectStatus(r, 200);
      const text = JSON.stringify(r.json);
      assert.equal(text.includes(DIGITS), false, text.slice(0, 200));
      assert.equal(/"phone"/.test(text), false);
    }
    // the site manager's lookup of one account
    const one = await w.admin.client.get(`/admin/accounts/${w.player.user.id}`);
    assert.equal(one.json.account.phone, STORED);
    // a member asking for it the same way: not a site manager
    assert.equal((await w.owner.client.get(`/admin/accounts/${w.player.user.id}`)).status, 403);
    // and an invitation request's email to a manager carries the requester's address only
    const asker = await person(h, 'asker@example.com');
    await asker.client.post('/spaces/invite-requests', { managerEmail: w.owner.user.email, playerName: 'Asker' });
    await h.settle();
    const mail = h.outbox.latest(w.owner.user.email, 'invite-request')!;
    assert.equal(mail.text.includes(DIGITS) || mail.html.includes(DIGITS), false);
  });
});
