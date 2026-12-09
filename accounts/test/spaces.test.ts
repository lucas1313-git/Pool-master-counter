// Spaces (shared sessions): creating and listing, requests, invitations by email, members and roster
// links, soft delete and purge, site managers, the notices emailed, the audit trail, and the attacks:
// other spaces' ids (IDOR), role fields in bodies, approving your own request, races.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { normaliseInviteCode } from '../src/crypto.ts';
import { isSiteManager } from '../src/spaces.ts';
import { cleanupSpaces, inviteEmailHash, PURGE_AFTER_MS, removeMember } from '../src/space-store.ts';
import { GOOD_PASSWORD, type Client, type Harness } from './helpers.ts';
import {
  ADMIN_EMAIL,
  count,
  createSpace,
  expectStatus,
  handOver,
  joinVia,
  legacyJoinRequest,
  person,
  roleIn,
  siteManagerPerson,
  SPACE_NAME,
  spaceHarness,
  unconfirmedPerson,
  world,
} from './space-helpers.ts';

const DAY = 24 * 60 * 60 * 1000;

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});

/** Moves the clock on by `ms`, a day at a time, keeping these browsers' sessions in use (30 days idle ends one). */
async function laterOn(ms: number, ...clients: Client[]): Promise<void> {
  while (ms > 0) {
    const step = Math.min(ms, DAY);
    h.advance(step);
    ms -= step;
    for (const c of clients) await c.get('/me');
  }
}
afterEach(() => {
  h.close();
});

describe('site managers (ADMIN_EMAILS)', () => {
  it('GET /me says siteManager only for a confirmed address on the list, in any case', async () => {
    const admin = await siteManagerPerson(h, ADMIN_EMAIL);
    const other = await person(h);
    assert.equal((await admin.client.get('/me')).json.user.siteManager, true);
    assert.equal((await other.client.get('/me')).json.user.siteManager, false);
    assert.equal((await other.client.get('/me')).json.user.siteManagerSetup, undefined, 'never said to anyone else');
    assert.equal((await other.client.get('/spaces')).json.siteManager, false);
  });

  it('an unconfirmed account with the admin address gets nothing at all', async () => {
    const fake = await unconfirmedPerson(h, ADMIN_EMAIL);
    const r = await fake.client.get('/admin/spaces');
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'email_not_verified');
    // ...and its session was ended.
    assert.equal((await fake.client.get('/admin/spaces')).status, 401);
    assert.equal(isSiteManager(h.config, { email: ADMIN_EMAIL, email_verified_at: null, disabled_at: null, password_reset_at: 1 }), false);
    assert.equal(isSiteManager(h.config, { email: ADMIN_EMAIL, email_verified_at: 1, disabled_at: 5, password_reset_at: 1 }), false);
    assert.equal(isSiteManager(h.config, { email: ADMIN_EMAIL, email_verified_at: 1, disabled_at: null, password_reset_at: null }), false);
    assert.equal(isSiteManager(h.config, { email: 'BOSS@example.com', email_verified_at: 1, disabled_at: null, password_reset_at: 1 }), true);
  });

  // Security review 2026-12-06 (pre-hijacking): an attacker signs up with the admin's address before its
  // owner does and chooses the password; the owner presses "Confirm my email" in the message they get.
  it("a pre-hijacked admin address is not a site manager; the owner's password reset takes it back", async () => {
    const victim = await person(h, 'league-owner@example.com');
    const { id } = await createSpace(victim.client, 'Private league');
    await victim.client.post(`/spaces/${id}/docs/write`, { ops: [{ key: 'poolMasterCounter.contacts.v1', baseVersion: 0, value: 'phone numbers' }] });

    await h.signup(ADMIN_EMAIL, 'the attacker chose this');
    await h.confirm(ADMIN_EMAIL); // the address's real owner presses the button
    const attacker = h.client();
    expectStatus(await attacker.post('/login', { email: ADMIN_EMAIL, password: 'the attacker chose this' }), 200, 'attacker signs in');
    assert.equal((await attacker.get('/me')).json.user.siteManager, false);
    assert.equal((await attacker.get('/me')).json.user.siteManagerSetup, true, 'told to reset - only this address');
    assert.equal((await attacker.get('/spaces')).json.siteManager, false);
    const denied = await attacker.get('/admin/spaces');
    expectStatus(denied, 403, 'admin list');
    assert.match(denied.json.message, /Forgot password/);
    expectStatus(await attacker.get(`/spaces/${id}/docs/changes?since=0`), 404, "someone else's data");
    expectStatus(await attacker.get(`/admin/spaces/${id}`), 403, 'admin view');

    // The real owner uses "Forgot password": the attacker is out, the owner is the site manager.
    await h.client().post('/password/forgot', { email: ADMIN_EMAIL });
    await h.settle();
    const owner = h.client();
    expectStatus(await owner.post('/password/reset', { token: h.tokenFromEmail(ADMIN_EMAIL, 'reset-password'), password: GOOD_PASSWORD }), 200, 'reset');
    expectStatus(await attacker.get('/me'), 401, 'attacker session after the reset');
    expectStatus(await h.client().post('/login', { email: ADMIN_EMAIL, password: 'the attacker chose this' }), 401, "attacker's password");
    assert.equal((await owner.get('/me')).json.user.siteManager, true);
    assert.equal((await owner.get('/me')).json.user.siteManagerSetup, undefined, 'nothing left to set up');
    expectStatus(await owner.get(`/spaces/${id}/docs/changes?since=0`), 200, 'site manager reads');
    // Only the ADMIN_EMAILS address hears about the reset step; anyone else gets the plain refusal.
    const other = await person(h);
    const plain = await other.client.get('/admin/spaces');
    expectStatus(plain, 403, 'other');
    assert.doesNotMatch(plain.json.message, /Forgot password/);
  });

  it('look-alike addresses are not site managers; nothing in a body makes anyone one', async () => {
    const lookalike = await person(h, 'boss@example.com.evil.example');
    const r = await lookalike.client.get('/admin/spaces');
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'forbidden');
    const sneaky = await lookalike.client.post('/spaces', { name: 'X', siteManager: true });
    assert.equal(sneaky.status, 400);
    assert.equal(sneaky.json.field, 'siteManager');
    assert.equal((await lookalike.client.get('/me')).json.user.siteManager, false);
  });

  it('parses ADMIN_EMAILS: trimmed, lower-cased, junk dropped; none when unset', () => {
    assert.deepEqual(loadConfig({ ADMIN_EMAILS: ' A@B.example , nonsense,, c@d.example ' }).adminEmails, ['a@b.example', 'c@d.example']);
    assert.deepEqual(loadConfig({}).adminEmails, []);
  });
});

describe('creating and listing spaces', () => {
  it('creates an empty space with its creator as owner and a long random invite code', async () => {
    const owner = await person(h);
    const { reply } = await createSpace(owner.client, '  Tuesday   8-Ball 🎱 at Joe’s  ');
    const space = reply.json.space;
    assert.match(space.id, /^[A-Za-z0-9_-]{24}$/);
    assert.equal(space.name, 'Tuesday 8-Ball 🎱 at Joe’s');
    assert.equal(space.role, 'owner');
    assert.equal(space.seq, 0);
    assert.equal(space.sizeBytes, 0);
    assert.equal(space.quotaBytes, 50 * 1024 * 1024);
    assert.match(space.inviteCode, /^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/);
    assert.equal(space.members.length, 1);
    assert.equal(space.members[0].role, 'owner');
    const list = await owner.client.get('/spaces');
    assert.deepEqual(
      list.json.spaces.map((s: any) => [s.id, s.role]),
      [[space.id, 'owner']],
    );
  });

  it('accepts emoji sequences with zero-width joiners in names', async () => {
    const owner = await person(h);
    const { reply } = await createSpace(owner.client, 'Family night 👨‍👩‍👧');
    assert.equal(reply.json.space.name, 'Family night 👨‍👩‍👧');
  });

  for (const [label, name] of [
    ['an empty name', '   '],
    ['an 81-character name', 'n'.repeat(81)],
    ['a control character', 'Joe\u0007s'],
    ['a bidi override', 'Joe‮s'],
    ['a zero-width space', 'Jo​e'],
    ['a non-string', 42],
  ] as const) {
    it(`refuses ${label}`, async () => {
      const owner = await person(h);
      const r = await owner.client.post('/spaces', { name });
      assert.equal(r.status, 400);
      assert.equal(r.json.error, 'invalid_input');
      assert.equal(r.json.field, 'name');
    });
  }

  it('lets one user own at most SPACES_PER_USER spaces, deleted ones included until purged', async () => {
    h.close();
    h = spaceHarness({ env: { SPACES_PER_USER: '2' } });
    const owner = await person(h);
    const a = await createSpace(owner.client, 'One');
    await createSpace(owner.client, 'Two');
    const third = await owner.client.post('/spaces', { name: 'Three' });
    assert.equal(third.status, 409);
    assert.equal(third.json.error, 'limit_reached');
    await owner.client.post(`/spaces/${a.id}/delete`, {});
    assert.equal((await owner.client.post('/spaces', { name: 'Three' })).status, 409);
    await laterOn(PURGE_AFTER_MS + 1000, owner.client);
    await cleanupSpaces(h.db, h.now);
    assert.equal((await owner.client.post('/spaces', { name: 'Three' })).status, 201);
  });

  it('limits space creation per user (10 a day)', async () => {
    h.close();
    h = spaceHarness({ env: { SPACES_PER_USER: '100' } });
    const owner = await person(h);
    for (let i = 0; i < 10; i++) expectStatus(await owner.client.post('/spaces', { name: `S${i}` }), 201);
    const r = await owner.client.post('/spaces', { name: 'S10' });
    assert.equal(r.status, 429);
    assert.equal(r.json.error, 'rate_limited');
  });

  it('wants JSON with its Content-Type and an allowed Origin on every change', async () => {
    const owner = await person(h);
    const plain = await owner.client.post('/spaces', undefined, {
      rawBody: JSON.stringify({ name: 'X' }),
      headers: { 'content-type': 'text/plain' },
    });
    assert.equal(plain.status, 415);
    assert.equal(plain.json.error, 'unsupported_media_type');
    const form = await owner.client.post('/spaces', undefined, {
      rawBody: 'name=X',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(form.status, 415);
    const foreign = await owner.client.post('/spaces', { name: 'X' }, { origin: 'https://evil.example' });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.json.error, 'origin_not_allowed');
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM spaces'), 0);
  });

  it('refuses bodies over 16 KB outside document writes', async () => {
    const owner = await person(h);
    const r = await owner.client.post('/spaces', { name: 'x', pad: 'p'.repeat(20_000) });
    assert.equal(r.status, 413);
  });

  it('players see the space but not its members, requests, invitations or invite code', async () => {
    const w = await world(h);
    const r = await w.player.client.get(`/spaces/${w.spaceId}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.space.role, 'player');
    for (const hidden of ['members', 'requests', 'invites', 'inviteCode']) assert.equal(r.json.space[hidden], undefined, hidden);
    const m = await w.manager.client.get(`/spaces/${w.spaceId}`);
    assert.equal(m.json.space.members.length, 3);
    assert.equal(m.json.space.inviteCode, w.inviteCode);
    for (const member of m.json.space.members) {
      assert.deepEqual(Object.keys(member).sort(), ['email', 'gamesRecorded', 'joinedAt', 'name', 'playerName', 'role', 'userId']);
    }
  });
});

describe('invite codes and requests', () => {
  it('normalises typed codes (case, dashes, spaces, O/0, I/L/1)', () => {
    assert.equal(normaliseInviteCode('abcde-fghjk-mnpqr-stvwx'), 'ABCDEFGHJKMNPQRSTVWX');
    assert.equal(normaliseInviteCode(' oooo1 iiiil 22222 33333 '), '00001111112222233333');
    assert.equal(normaliseInviteCode('ABCDE'), null);
    assert.equal(normaliseInviteCode('UUUUU-UUUUU-UUUUU-UUUUU'), null);
    assert.equal(normaliseInviteCode(42), null);
  });

  it('a join request made before joining was immediate: the owner still approves it, once; the requester never learns the space id before', async () => {
    const owner = await person(h);
    const joiner = await person(h);
    const { id } = await createSpace(owner.client);
    const requestId = await legacyJoinRequest(h, id, joiner.user.id);
    assert.equal((await joiner.client.get(`/spaces/${id}`)).status, 404);
    const mine = await joiner.client.get('/spaces/requests');
    assert.equal(mine.json.requests[0].status, 'pending');
    assert.equal(mine.json.requests[0].spaceName, SPACE_NAME);
    assert.equal(mine.json.requests[0].spaceId, undefined);
    assert.equal(JSON.stringify(mine.json).includes(id), false);

    const view = await owner.client.get(`/spaces/${id}`);
    assert.equal(view.json.space.requests.length, 1);
    assert.equal(view.json.space.requests[0].user.email, joiner.user.email);
    assert.equal(view.json.space.requests[0].canDecide, true);
    expectStatus(await owner.client.post(`/spaces/${id}/requests/${requestId}/approve`, {}), 200);
    assert.equal(await roleIn(h, id, joiner.user.id), 'player');
    assert.equal((await joiner.client.get(`/spaces/${id}`)).json.space.role, 'player');
    // approving twice: already answered
    const twice = await owner.client.post(`/spaces/${id}/requests/${requestId}/approve`, {});
    assert.equal(twice.status, 409);
    assert.equal(twice.json.error, 'not_pending');
  });

  it('an unknown or malformed code answers the same 404, and every try counts against the limit', async () => {
    const owner = await person(h);
    await createSpace(owner.client);
    const guesser = await person(h);
    const a = await guesser.client.post('/spaces/join', { inviteCode: 'AAAAA-AAAAA-AAAAA-AAAAA' });
    const b = await guesser.client.post('/spaces/join', { inviteCode: 'nonsense' });
    assert.equal(a.status, 404);
    assert.deepEqual(a.json, b.json);
    for (let i = 0; i < 28; i++) await guesser.client.post('/spaces/join', { inviteCode: 'AAAAA-AAAAA-AAAAA-AAAAA' });
    const blocked = await guesser.client.post('/spaces/join', { inviteCode: 'AAAAA-AAAAA-AAAAA-AAAAB' });
    assert.equal(blocked.status, 429);
  });

  it('a regenerated code replaces the old one at once', async () => {
    const w = await world(h);
    const r = await w.manager.client.post(`/spaces/${w.spaceId}/invite-code`, {});
    assert.equal(r.status, 200);
    assert.notEqual(r.json.inviteCode, w.inviteCode);
    const joiner = await person(h);
    assert.equal((await joiner.client.post('/spaces/join', { inviteCode: w.inviteCode })).status, 404);
    assert.equal(await roleIn(h, w.spaceId, joiner.user.id), null);
    assert.equal((await joiner.client.post('/spaces/join', { inviteCode: r.json.inviteCode })).status, 200);
    assert.equal(await roleIn(h, w.spaceId, joiner.user.id), 'player');
  });

  it('a denied or cancelled (old) join request makes nobody a member', async () => {
    const w = await world(h);
    const a = await person(h);
    const b = await person(h);
    const ra = await legacyJoinRequest(h, w.spaceId, a.user.id);
    const rb = await legacyJoinRequest(h, w.spaceId, b.user.id);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/requests/${ra}/deny`, {}), 200);
    expectStatus(await b.client.post(`/spaces/requests/${rb}/cancel`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, a.user.id), null);
    assert.equal(await roleIn(h, w.spaceId, b.user.id), null);
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/requests/${rb}/approve`, {})).json.error, 'not_pending');
    // someone else's request can't be cancelled
    const c = await person(h);
    const rc = await legacyJoinRequest(h, w.spaceId, c.user.id);
    assert.equal((await a.client.post(`/spaces/requests/${rc}/cancel`, {})).status, 404);
  });

  it('manager requests: the owner or a site manager approves, a manager cannot', async () => {
    const w = await world(h);
    const r = await w.player.client.post(`/spaces/${w.spaceId}/request-manager`, {});
    assert.equal(r.status, 202);
    assert.equal(r.json.request.kind, 'manager');
    const byManager = await w.manager.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {});
    assert.equal(byManager.status, 403);
    const view = await w.manager.client.get(`/spaces/${w.spaceId}`);
    assert.equal(view.json.space.requests.find((x: any) => x.id === r.json.request.id).canDecide, false);
    const pending = await w.admin.client.get('/admin/requests');
    assert.equal(pending.json.requests.length, 1);
    assert.equal(pending.json.requests[0].user.email, w.player.user.email);
    assert.equal(pending.json.requests[0].user.currentRole, 'player');
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'manager');
    const event = await h.db
      .prepare("SELECT actor_user_id, via_site_manager, target_user_id FROM space_events WHERE type = 'request_approved' ORDER BY id DESC")
      .first<any>();
    assert.equal(event.actor_user_id, w.admin.user.id);
    assert.equal(event.via_site_manager, 1);
    assert.equal(event.target_user_id, w.player.user.id);
  });

  it('nobody approves their own request - not even a site manager', async () => {
    const w = await world(h);
    const r = await w.admin.client.post('/spaces/join', { inviteCode: w.inviteCode, as: 'manager' });
    assert.equal(r.status, 202);
    assert.equal(await roleIn(h, w.spaceId, w.admin.user.id), 'player'); // (in with the code, as anyone is)
    const self = await w.admin.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {});
    assert.equal(self.status, 403);
    assert.equal(self.json.error, 'cannot_decide_own_request');
    assert.equal((await w.admin.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/deny`, {})).json.error, 'cannot_decide_own_request');
    assert.equal(await roleIn(h, w.spaceId, w.admin.user.id), 'player');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/requests/${r.json.request.id}/approve`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, w.admin.user.id), 'manager');
  });

  it('a new manager cannot approve the join request they made before (it is closed)', async () => {
    const w = await world(h);
    const u = await person(h);
    const join = await legacyJoinRequest(h, w.spaceId, u.user.id);
    const asManager = await u.client.post('/spaces/join', { inviteCode: w.inviteCode, as: 'manager' });
    // (in with the code at once: their old join request is closed already)
    assert.equal((await h.db.prepare('SELECT status FROM space_requests WHERE id = ?1').bind(join).first<any>()).status, 'superseded');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/requests/${asManager.json.request.id}/approve`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, u.user.id), 'manager');
    const own = await u.client.post(`/spaces/${w.spaceId}/requests/${join}/approve`, {});
    assert.equal(own.status, 409);
    assert.equal(own.json.error, 'not_pending');
  });

  it('two approvals of one request at the same time: one wins, one membership', async () => {
    const w = await world(h);
    const u = await person(h);
    const requestId = await legacyJoinRequest(h, w.spaceId, u.user.id);
    const path = `/spaces/${w.spaceId}/requests/${requestId}/approve`;
    const [a, b] = await Promise.all([w.owner.client.post(path, {}), w.manager.client.post(path, {})]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_members WHERE space_id = ?1 AND user_id = ?2', w.spaceId, u.user.id), 1);
    // (the world's own: the manager's request)
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'request_approved'"), 2);
  });

  it('a hand-over accepted while the new owner is being removed never leaves the space without exactly one owner', async () => {
    for (let round = 0; round < 3; round++) {
      h.close();
      h = spaceHarness();
      const w = await world(h);
      expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.player.user.id }), 202);
      const transfer = w.player.client.post(`/spaces/${w.spaceId}/transfer/accept`, {});
      const removal = w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {});
      const [t, r] = round % 2 ? await Promise.all([removal, transfer]).then(([x, y]) => [y, x]) : await Promise.all([transfer, removal]);
      const owners = await h.db
        .prepare("SELECT user_id FROM space_members WHERE space_id = ?1 AND role = 'owner'")
        .bind(w.spaceId)
        .all<{ user_id: string }>();
      assert.equal(owners.results.length, 1);
      const playerRole = await roleIn(h, w.spaceId, w.player.user.id);
      if (t!.status === 200) {
        assert.equal(playerRole, 'owner');
        assert.notEqual(r!.status, 204);
      } else {
        assert.equal(r!.status, 204);
        assert.equal(playerRole, null);
        assert.equal(owners.results[0]!.user_id, w.owner.user.id);
      }
    }
  });

  it('a demoted manager is refused at once, even for a request already on its way', async () => {
    const w = await world(h);
    const u = await person(h);
    const requestId = await legacyJoinRequest(h, w.spaceId, u.user.id);
    // The manager's approval and the owner's demotion at the same moment.
    const [approve, demote] = await Promise.all([
      w.manager.client.post(`/spaces/${w.spaceId}/requests/${requestId}/approve`, {}),
      w.owner.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/role`, { role: 'player' }),
    ]);
    assert.equal(demote.status, 200);
    if (approve.status !== 200) assert.equal(await roleIn(h, w.spaceId, u.user.id), null);
    const later = await person(h);
    const r2 = await legacyJoinRequest(h, w.spaceId, later.user.id);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/requests/${r2}/approve`, {})).status, 403);
  });
});

describe('role fields and ids in bodies (no mass assignment)', () => {
  it('refuses unexpected fields instead of ignoring them', async () => {
    const w = await world(h);
    const S = `/spaces/${w.spaceId}`;
    const attempts: Array<[string, unknown, string]> = [
      ['/spaces', { name: 'X', role: 'owner' }, 'role'],
      ['/spaces', { name: 'X', ownerId: w.outsider.user.id }, 'ownerId'],
      ['/spaces/join', { inviteCode: w.inviteCode, role: 'manager' }, 'role'],
      ['/spaces/join', { inviteCode: w.inviteCode, spaceId: w.spaceId }, 'spaceId'],
      [`${S}/rename`, { name: 'X', id: 'other' }, 'id'],
      [`${S}/request-manager`, { role: 'owner' }, 'role'],
      [`${S}/invites`, { email: 'a@example.com', spaceId: 'x' }, 'spaceId'],
      [`${S}/transfer`, { userId: w.player.user.id, role: 'owner' }, 'role'],
    ];
    for (const [path, body, field] of attempts) {
      const client = path === '/spaces/join' ? w.outsider.client : w.owner.client;
      const r = await client.post(path, body);
      assert.equal(r.status, 400, `${path} ${JSON.stringify(body)}: ${JSON.stringify(r.json)}`);
      assert.equal(r.json.field, field);
    }
    const bad = await w.owner.client.post(`${S}/members/${w.player.user.id}/role`, { role: 'owner' });
    assert.equal(bad.status, 400);
    const badInvite = await w.owner.client.post(`${S}/invites`, { email: 'a@example.com', role: 'owner' });
    assert.equal(badInvite.status, 400);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_members WHERE role = 'owner'"), 1);
  });

  it("the owner can't change their own role, nor anyone the owner's", async () => {
    const w = await world(h);
    const self = await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.owner.user.id}/role`, { role: 'player' });
    assert.equal(self.status, 403);
    const byAdmin = await w.admin.client.post(`/spaces/${w.spaceId}/members/${w.owner.user.id}/role`, { role: 'player' });
    assert.equal(byAdmin.status, 403);
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), 'owner');
  });
});

describe("other spaces' ids (IDOR / BOLA)", () => {
  it('every endpoint answers 404 for a space you are not in, exactly as for one that does not exist', async () => {
    const w = await world(h);
    const other = await person(h);
    const mine = await createSpace(other.client, 'Mine');
    const missing = 'AAAAAAAAAAAAAAAAAAAAAAAA';
    const paths: Array<[string, unknown?]> = [
      [''],
      ['/events'],
      ['/docs/changes'],
      ['/rename', { name: 'pwned' }],
      ['/invite-code', {}],
      ['/transfer', { userId: other.user.id }],
      ['/leave', {}],
      ['/delete', {}],
      ['/request-manager', {}],
      ['/invites', { email: 'x@example.com' }],
      ['/docs/get', { keys: ['k'] }],
      ['/docs/write', { ops: [{ key: 'k', baseVersion: 0, value: 1 }] }],
      [`/members/${w.player.user.id}/remove`, {}],
      [`/members/${w.player.user.id}/role`, { role: 'manager' }],
      [`/members/${w.player.user.id}/player`, { playerName: 'X' }],
    ];
    for (const [suffix, body] of paths) {
      const method = body === undefined ? 'GET' : 'POST';
      const real = await other.client.call(method, `/spaces/${w.spaceId}${suffix}`, body);
      const fake = await other.client.call(method, `/spaces/${missing}${suffix}`, body);
      const junk = await other.client.call(method, `/spaces/..%2f${suffix}`, body);
      assert.equal(real.status, 404, `${suffix}: ${JSON.stringify(real.json)}`);
      assert.deepEqual(real.json, fake.json, suffix);
      assert.equal(junk.status, 404, suffix);
    }
    assert.equal((await other.client.get(`/spaces/${mine.id}`)).status, 200);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
  });

  it("an owner can't reach another space's requests, members or invitations through their own space", async () => {
    const w = await world(h);
    const other = await person(h);
    const mine = await createSpace(other.client, 'Mine');
    const joiner = await person(h);
    const req = await legacyJoinRequest(h, w.spaceId, joiner.user.id);
    const inv = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'someone@example.com' });
    const M = `/spaces/${mine.id}`;
    assert.equal((await other.client.post(`${M}/requests/${req}/approve`, {})).status, 404);
    assert.equal((await other.client.post(`${M}/requests/${req}/deny`, {})).status, 404);
    assert.equal((await other.client.post(`${M}/members/${w.player.user.id}/remove`, {})).status, 404);
    assert.equal((await other.client.post(`${M}/members/${w.player.user.id}/role`, { role: 'manager' })).status, 404);
    assert.equal((await other.client.post(`${M}/members/${w.player.user.id}/player`, { playerName: 'Pat' })).status, 404);
    assert.equal((await other.client.post(`${M}/transfer`, { userId: w.player.user.id })).status, 404);
    assert.equal((await other.client.post(`${M}/invites/${inv.json.invite.id}/revoke`, {})).status, 404);
    assert.equal(await roleIn(h, w.spaceId, joiner.user.id), null);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_invites WHERE status = 'pending'"), 1);
  });
});

describe('invitations by email', () => {
  it('answers the same whether the address has an account, is a member, or nothing; stores only a hash', async () => {
    const w = await world(h);
    const S = `/spaces/${w.spaceId}/invites`;
    const unknown = await w.owner.client.post(S, { email: 'nobody@example.com' });
    const existing = await w.owner.client.post(S, { email: w.outsider.user.email });
    const member = await w.owner.client.post(S, { email: w.player.user.email });
    for (const r of [unknown, existing, member]) {
      assert.equal(r.status, 202);
      assert.deepEqual(Object.keys(r.json).sort(), ['invite']);
      assert.deepEqual(Object.keys(r.json.invite).sort(), ['createdAt', 'emailHint', 'expiresAt', 'id', 'invitedBy', 'playerName', 'role', 'status']);
      assert.equal(r.json.invite.status, 'pending');
    }
    assert.equal(unknown.json.invite.emailHint, 'n***@example.com');
    await h.settle();
    // an email to each address, account or not; no token, no session name
    for (const to of ['nobody@example.com', w.outsider.user.email, w.player.user.email]) {
      const mail = h.outbox.latest(to, 'space-invite');
      assert.ok(mail, to);
      assert.equal(mail.link, 'https://poolmastercounter.com/manage');
      assert.equal(mail.text.includes(SPACE_NAME), false);
      assert.equal(/token|invite[-_ ]?code/i.test(mail.text), false);
    }
    const rows = await h.db.prepare('SELECT * FROM space_invites').all<any>();
    for (const row of rows.results) {
      assert.equal(JSON.stringify(row).includes('nobody@example.com'), false);
      assert.match(row.email_hash, /^[0-9a-f]{64}$/);
    }
    assert.equal(rows.results.some((r: any) => r.email_hash === inviteEmailHash('NOBODY@example.com ')), true);
    const events = await h.db.prepare("SELECT detail FROM space_events WHERE type = 'invite_created'").all<any>();
    // (the role and the invitation's id - its masked address is read from space_invites for Activity, never copied)
    assert.ok(events.results.every((e: any) => /^player;invite:[A-Za-z0-9_-]+$/.test(e.detail)));
  });

  it('becomes a membership by itself when the confirmed owner of the address signs in (2026-12-07)', async () => {
    const w = await world(h);
    const inv = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'later@example.com', role: 'player' });
    // the address signs up later; unconfirmed it can't even look, and nothing joins
    const early = await unconfirmedPerson(h, 'later@example.com');
    assert.equal((await early.client.get('/spaces/invites')).status, 403);
    assert.equal(await roleIn(h, w.spaceId, early.user.id), null);
    // someone else can't accept it
    assert.equal((await w.outsider.client.post(`/spaces/invites/${inv.json.invite.id}/accept`, {})).status, 404);
    await h.confirm('later@example.com');
    const login = h.client();
    expectStatus(await login.post('/login', { email: 'later@example.com', password: 'chalk the cue twice' }), 200);
    assert.equal(await roleIn(h, w.spaceId, early.user.id), 'player');
    assert.equal((await login.get('/spaces/invites')).json.invites.length, 0);
    const mine = (await login.get('/spaces')).json.spaces;
    assert.deepEqual(mine.map((s: any) => [s.id, s.name, s.role]), [[w.spaceId, SPACE_NAME, 'player']]);
    assert.equal((await login.get(`/spaces/${w.spaceId}`)).json.space.role, 'player');
    assert.equal((await login.post(`/spaces/invites/${inv.json.invite.id}/accept`, {})).status, 404);
    const event = await h.db
      .prepare("SELECT actor_user_id, target_user_id, detail FROM space_events WHERE type = 'invite_accepted' AND space_id = ?1")
      .bind(w.spaceId)
      .first<any>();
    assert.deepEqual({ ...event }, { actor_user_id: early.user.id, target_user_id: early.user.id, detail: 'player' });
  });

  it('a manager invitation waits for its Accept - never a manager by itself (security review 2026-12-07, Clubs part 2)', async () => {
    const w = await world(h);
    const inv = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'boss-to-be@example.com', role: 'manager' });
    expectStatus(inv, 202);
    const later = await person(h, 'boss-to-be@example.com');
    // signed in, listed their Clubs, listed their invitations: still not a member - it waits
    assert.equal((await later.client.get('/spaces')).json.spaces.length, 0);
    assert.equal(await roleIn(h, w.spaceId, later.user.id), null);
    const waiting = (await later.client.get('/spaces/invites')).json.invites;
    assert.deepEqual(waiting.map((i: any) => [i.id, i.role]), [[inv.json.invite.id, 'manager']]);
    expectStatus(await later.client.post(`/spaces/invites/${inv.json.invite.id}/accept`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, later.user.id), 'manager');
    // a player of the space invited as a manager: not upgraded by itself either
    const up = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: w.player.user.email, role: 'manager' });
    await w.player.client.get('/spaces');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
    expectStatus(await w.player.client.post(`/spaces/invites/${up.json.invite.id}/accept`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'manager');
    // a declined one leaves them out
    const no = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'no-thanks@example.com', role: 'manager' });
    const nope = await person(h, 'no-thanks@example.com');
    expectStatus(await nope.client.post(`/spaces/invites/${no.json.invite.id}/decline`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, nope.user.id), null);
  });

  it('waits to be accepted (not joined by itself) for a space the address left, or whose invitation it declined, before', async () => {
    const w = await world(h);
    const S = `/spaces/${w.spaceId}/invites`;
    // the player leaves; invited again, nothing pulls them back in - the invitation waits for them
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/leave`, {}), 204);
    const again = await w.owner.client.post(S, { email: w.player.user.email });
    assert.equal((await w.player.client.get('/spaces')).json.spaces.length, 0);
    const waiting = await w.player.client.get('/spaces/invites');
    assert.deepEqual(waiting.json.invites.map((i: any) => i.id), [again.json.invite.id]);
    expectStatus(await w.player.client.post(`/spaces/invites/${again.json.invite.id}/accept`, {}), 200);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
    // declined once: the next invitation to that space waits too
    const d = await person(h, 'declines@example.com');
    const first = await w.owner.client.post(S, { email: 'declines@example.com' });
    expectStatus(await d.client.post(`/spaces/invites/${first.json.invite.id}/decline`, {}), 200);
    const second = await w.owner.client.post(S, { email: 'declines@example.com' });
    assert.notEqual(second.json.invite.id, first.json.invite.id);
    assert.equal((await d.client.get('/spaces')).json.spaces.length, 0);
    assert.equal((await d.client.get('/spaces/invites')).json.invites[0].id, second.json.invite.id);
    assert.equal(await roleIn(h, w.spaceId, d.user.id), null);
  });

  it('revoked, declined and expired invitations do nothing', async () => {
    const w = await world(h);
    const S = `/spaces/${w.spaceId}/invites`;
    const a = await person(h, 'a@example.com');
    const b = await person(h, 'b@example.com');
    const c = await person(h, 'c@example.com');
    const ia = await w.manager.client.post(S, { email: 'a@example.com' });
    const ib = await w.manager.client.post(S, { email: 'b@example.com' });
    const ic = await w.manager.client.post(S, { email: 'c@example.com' });
    expectStatus(await w.manager.client.post(`${S}/${ia.json.invite.id}/revoke`, {}), 200);
    assert.equal((await a.client.post(`/spaces/invites/${ia.json.invite.id}/accept`, {})).status, 404);
    expectStatus(await b.client.post(`/spaces/invites/${ib.json.invite.id}/decline`, {}), 200);
    assert.equal((await b.client.post(`/spaces/invites/${ib.json.invite.id}/accept`, {})).status, 404);
    h.advance(15 * DAY);
    assert.equal((await c.client.get('/spaces/invites')).json.invites.length, 0);
    assert.equal((await c.client.post(`/spaces/invites/${ic.json.invite.id}/accept`, {})).status, 404);
    // ...and none of them joins by itself either
    for (const p of [a, b, c]) assert.equal((await p.client.get('/spaces')).json.spaces.length, 0);
    for (const p of [a, b, c]) assert.equal(await roleIn(h, w.spaceId, p.user.id), null);
  });

  it("a manager inviting the same address as a player can't undo the owner's manager invitation", async () => {
    const w = await world(h);
    const S = `/spaces/${w.spaceId}/invites`;
    const owners = await w.owner.client.post(S, { email: 'future@example.com', role: 'manager' });
    const managers = await w.manager.client.post(S, { email: 'future@example.com' });
    assert.equal(managers.status, 202);
    assert.equal(managers.json.invite.id, owners.json.invite.id);
    assert.equal(managers.json.invite.role, 'manager');
    const row = await h.db.prepare('SELECT role, invited_by FROM space_invites WHERE id = ?1').bind(owners.json.invite.id).first<any>();
    assert.deepEqual({ ...row }, { role: 'manager', invited_by: w.owner.user.id });
    // the owner can change it
    const changed = await w.owner.client.post(S, { email: 'future@example.com', role: 'player' });
    assert.equal(changed.json.invite.role, 'player');
  });

  it('accepting closes the pending join request it answers', async () => {
    const w = await world(h);
    const u = await person(h, 'joiner@example.com');
    const join = await legacyJoinRequest(h, w.spaceId, u.user.id);
    // (the invitation's address left the space before, so it waits to be accepted instead of joining by itself)
    await h.db
      .prepare("INSERT INTO space_events (created_at, space_id, type, actor_user_id, target_user_id) VALUES (?1, ?2, 'member_left', ?3, ?3)")
      .bind(h.now, w.spaceId, u.user.id)
      .run();
    const inv = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'joiner@example.com' });
    expectStatus(await u.client.post(`/spaces/invites/${inv.json.invite.id}/accept`, {}), 200);
    const row = await h.db.prepare('SELECT status FROM space_requests WHERE id = ?1').bind(join).first<any>();
    assert.equal(row.status, 'superseded');
  });

  it('limits invitation emails to one address (3 a day) without changing the answer', async () => {
    const w = await world(h);
    for (let i = 0; i < 5; i++) {
      const r = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'spammed@example.com' });
      assert.equal(r.status, 202);
    }
    await h.settle();
    assert.equal(h.outbox.messages.filter((m) => m.to === 'spammed@example.com').length, 3);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_invites WHERE status = 'pending'"), 1);
  });
});

describe('members, leaving and roster links', () => {
  it('links a member to a roster name (one name per member, one member per name)', async () => {
    const w = await world(h);
    const S = `/spaces/${w.spaceId}/members`;
    expectStatus(await w.manager.client.post(`${S}/${w.player.user.id}/player`, { playerName: '  Pat  ' }), 200);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}`)).json.space.me.playerName, 'Pat');
    assert.equal((await w.player.client.get('/spaces')).json.spaces[0].playerName, 'Pat');
    const taken = await w.owner.client.post(`${S}/${w.manager.user.id}/player`, { playerName: 'PAT' });
    assert.equal(taken.status, 409);
    assert.equal(taken.json.field, 'playerName');
    expectStatus(await w.owner.client.post(`${S}/${w.player.user.id}/player`, { playerName: 'Patricia' }), 200);
    expectStatus(await w.owner.client.post(`${S}/${w.manager.user.id}/player`, { playerName: 'Pat' }), 200);
    expectStatus(await w.owner.client.post(`${S}/${w.player.user.id}/player`, { playerName: null }), 200);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}`)).json.space.me.playerName, null);
    assert.equal((await w.owner.client.post(`${S}/${w.outsider.user.id}/player`, { playerName: 'X' })).status, 404);
    assert.equal((await w.owner.client.post(`${S}/${w.player.user.id}/player`, { playerName: 'Bad\u0000' })).status, 400);
  });

  it('removing a member removes their link and their access', async () => {
    const w = await world(h);
    await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Pat' });
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_player_links'), 0);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}`)).status, 404);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/docs/changes`)).status, 404);
  });

  // Security review 2026-12-06: a removed player's "make me a manager" request stayed in the owner's
  // list, and approving it brought them back - as a manager.
  it("removing a member, or leaving, closes their pending requests: nobody comes back through an old one", async () => {
    const w = await world(h);
    const asked = await w.player.client.post(`/spaces/${w.spaceId}/request-manager`, {});
    expectStatus(asked, 202, 'manager request');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 204, 'remove');
    const view = (await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space;
    assert.equal(view.requests.some((r: any) => r.id === asked.json.request.id), false);
    const approve = await w.owner.client.post(`/spaces/${w.spaceId}/requests/${asked.json.request.id}/approve`, {});
    expectStatus(approve, 409, 'approving the old request');
    assert.equal(approve.json.error, 'not_pending');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), null);
    assert.equal((await w.admin.client.get('/admin/requests')).json.requests.length, 0);
    // not with the code they knew (security review 2026-12-07: joining is immediate now, so that would undo the
    // removal) - with a new one, yes (as a player, in at once)
    expectStatus(await w.player.client.post('/spaces/join', { inviteCode: w.inviteCode }), 404, 'back with the old code');
    const fresh = await w.owner.client.post(`/spaces/${w.spaceId}/invite-code`, {});
    expectStatus(await w.player.client.post('/spaces/join', { inviteCode: fresh.json.inviteCode }), 200, 'back with a new code');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
    w.inviteCode = fresh.json.inviteCode;

    // leaving: the same
    const other = await person(h);
    await joinVia(w.owner.client, other.client, w.spaceId, w.inviteCode);
    const theirs = await other.client.post(`/spaces/${w.spaceId}/request-manager`, {});
    expectStatus(await other.client.post(`/spaces/${w.spaceId}/leave`, {}), 204, 'leave');
    const mine = (await other.client.get('/spaces/requests')).json.requests.find((r: any) => r.id === theirs.json.request.id);
    assert.equal(mine.status, 'superseded');
    // a removal refused (a manager removing a manager) closes nothing
    const req2 = await w.admin.client.post('/spaces/join', { inviteCode: w.inviteCode, as: 'manager' });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/requests/${req2.json.request.id}/approve`, {}), 200);
    const m2 = await person(h);
    await joinVia(w.owner.client, m2.client, w.spaceId, w.inviteCode);
    const pending = await m2.client.post(`/spaces/${w.spaceId}/request-manager`, {});
    await w.owner.client.post(`/spaces/${w.spaceId}/members/${m2.user.id}/role`, { role: 'manager' });
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${m2.user.id}/remove`, {}), 403, 'manager removing a manager');
    // ...and at the store, where the role is checked again in SQL
    assert.equal(await removeMember(h.db, w.spaceId, m2.user.id, 'manager', { userId: w.manager.user.id, siteManager: false }, h.now), false);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_requests WHERE id = ?1 AND status = 'pending'", pending.json.request.id), 1);
  });

  it('members leave; the owner has to hand the space over first', async () => {
    const w = await world(h);
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/leave`, {});
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'owner_must_transfer');
    await handOver(w.owner.client, w.manager, w.spaceId);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/leave`, {}), 204);
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), null);
    assert.equal(await roleIn(h, w.spaceId, w.manager.user.id), 'owner');
  });

  it("can't transfer to a non-member, and a site manager can transfer any space", async () => {
    const w = await world(h);
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.outsider.user.id });
    assert.equal(r.status, 404);
    await handOver(w.admin.client, w.player, w.spaceId);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'owner');
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), 'manager');
  });
});

describe('deleting and restoring', () => {
  it('a deleted space disappears for everyone but site managers, who can restore it', async () => {
    const w = await world(h);
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/delete`, {});
    assert.equal(r.status, 200);
    assert.equal(r.json.purgeAt, r.json.deletedAt + PURGE_AFTER_MS);
    for (const p of [w.owner, w.manager, w.player]) {
      assert.equal((await p.client.get(`/spaces/${w.spaceId}`)).status, 404);
      assert.equal((await p.client.get('/spaces')).json.spaces.length, 0);
      assert.equal((await p.client.get(`/spaces/${w.spaceId}/docs/changes`)).status, 404);
    }
    // the regular endpoints treat it as gone for site managers too
    assert.equal((await w.admin.client.get(`/spaces/${w.spaceId}`)).status, 404);
    assert.equal((await w.outsider.client.post('/spaces/join', { inviteCode: w.inviteCode })).status, 404);
    const list = await w.admin.client.get('/admin/spaces?deleted=only');
    assert.equal(list.json.spaces.length, 1);
    assert.equal(list.json.spaces[0].deletedAt, r.json.deletedAt);
    assert.equal((await w.admin.client.get('/admin/spaces?deleted=none')).json.spaces.length, 0);
    const one = await w.admin.client.get(`/admin/spaces/${w.spaceId}`);
    assert.equal(one.status, 200);
    assert.equal(one.json.space.owner.email, w.owner.user.email);
    const restored = await w.admin.client.post(`/admin/spaces/${w.spaceId}/restore`, {});
    assert.equal(restored.status, 200);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}`)).status, 200);
    assert.equal((await w.admin.client.post(`/admin/spaces/${w.spaceId}/restore`, {})).status, 409);
  });

  it('is purged 30 days after deletion, documents and all', async () => {
    const w = await world(h);
    await w.owner.client.post(`/spaces/${w.spaceId}/docs/write`, { ops: [{ key: 'a', baseVersion: 0, value: [1, 2, 3] }] });
    await w.owner.client.post(`/spaces/${w.spaceId}/delete`, {});
    await laterOn(PURGE_AFTER_MS - 1000, w.admin.client);
    await cleanupSpaces(h.db, h.now);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM spaces'), 1);
    h.advance(2000);
    await cleanupSpaces(h.db, h.now);
    for (const table of ['spaces', 'space_members', 'space_docs', 'space_requests', 'space_invites', 'space_player_links']) {
      assert.equal(await count(h, `SELECT COUNT(*) AS n FROM ${table}`), 0, table);
    }
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'space_purged' AND space_id = ?1", w.spaceId), 1);
    assert.equal((await w.admin.client.get(`/admin/spaces/${w.spaceId}`)).status, 404);
  });
});

describe('the manager-request notice', () => {
  it('emails the owner (/manage) and the site managers (/admin): no token, no names, no session name', async () => {
    const w = await world(h);
    await w.player.client.post(`/spaces/${w.spaceId}/request-manager`, {});
    await h.settle();
    const toOwner = h.outbox.latest(w.owner.user.email, 'manager-request');
    const toAdmin = h.outbox.latest(ADMIN_EMAIL, 'manager-request');
    const toOther = h.outbox.latest('someone@elsewhere.example', 'manager-request');
    assert.ok(toOwner && toAdmin && toOther);
    assert.equal(toOwner.link, 'https://poolmastercounter.com/manage');
    assert.equal(toAdmin.link, 'https://poolmastercounter.com/admin');
    for (const mail of [toOwner, toAdmin]) {
      for (const secret of [SPACE_NAME, 'Pat Player', w.player.user.email, w.inviteCode, 'token=']) {
        assert.equal(mail.text.includes(secret) || mail.html.includes(secret), false, secret);
      }
    }
    assert.equal(h.outbox.messages.some((m) => m.to === w.player.user.email && m.kind === 'manager-request'), false);
  });

  it('sends at most 10 a day per space (the requests still count)', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { managerNoticeSpace: { limit: 3, windowMs: DAY } } });
    const w = await world(h); // (its manager's request used one)
    await h.settle(); // (its email sent - after the answer)
    h.outbox.messages.length = 0;
    for (let i = 0; i < 4; i++) {
      const u = await person(h);
      expectStatus(await u.client.post('/spaces/join', { inviteCode: w.inviteCode, as: 'manager' }), 202);
    }
    await h.settle();
    assert.equal(h.outbox.messages.filter((m) => m.to === w.owner.user.email && m.kind === 'manager-request').length, 2);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_requests WHERE kind = 'manager' AND status = 'pending'"), 4);
  });
});

describe('the manager-request notice to site managers', () => {
  it('stops at 30 a day per site manager, all spaces together', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { managerNoticeAdmin: { limit: 2, windowMs: DAY } } });
    const asker = await person(h);
    for (let i = 0; i < 4; i++) {
      const owner = await person(h);
      const { inviteCode } = await createSpace(owner.client, `Space ${i}`);
      expectStatus(await asker.client.post('/spaces/join', { inviteCode, as: 'manager' }), 202);
    }
    await h.settle();
    assert.equal(h.outbox.messages.filter((m) => m.to === ADMIN_EMAIL).length, 2);
    // the owners still hear about their own space (up to the requester's 5 a day)
    assert.equal(h.outbox.messages.filter((m) => m.kind === 'manager-request' && m.to.startsWith('person')).length, 4);
  });
});

describe('site managers manage every space', () => {
  it('lists spaces with owner, counts and size; searches by name or owner email; pages with a cursor', async () => {
    const w = await world(h);
    const other = await person(h, 'zed@example.com');
    for (let i = 0; i < 3; i++) {
      h.advance(1000);
      await createSpace(other.client, `Zed league ${i}`);
    }
    const all = await w.admin.client.get('/admin/spaces?limit=2');
    assert.equal(all.json.spaces.length, 2);
    assert.ok(all.json.cursor);
    const next = await w.admin.client.get(`/admin/spaces?limit=2&cursor=${all.json.cursor}`);
    assert.equal(next.json.spaces.length, 2);
    const ids = new Set([...all.json.spaces, ...next.json.spaces].map((s: any) => s.id));
    assert.equal(ids.size, 4);
    const tuesday = (await w.admin.client.get('/admin/spaces?q=tuesday')).json.spaces;
    assert.equal(tuesday.length, 1);
    assert.equal(tuesday[0].owner.email, w.owner.user.email);
    assert.equal(tuesday[0].memberCount, 3);
    assert.equal(tuesday[0].managerCount, 1);
    assert.equal((await w.admin.client.get('/admin/spaces?q=zed@')).json.spaces.length, 3);
    assert.equal((await w.admin.client.get('/admin/spaces?cursor=notacursor!')).status, 400);
    assert.equal((await w.admin.client.get('/admin/spaces?limit=1000')).status, 400);
  });

  it('looks up accounts by email - never a hash or a token', async () => {
    const w = await world(h);
    const r = await w.admin.client.get('/admin/accounts?q=example.com&limit=2');
    assert.equal(r.status, 200);
    assert.equal(r.json.accounts.length, 2);
    for (const a of r.json.accounts) {
      assert.deepEqual(Object.keys(a).sort(), ['countedClubs', 'createdAt', 'disabled', 'email', 'emailVerified', 'memberships', 'name', 'noNewClubs', 'ownedSpaces', 'siteManager', 'superManager', 'userId']);
    }
    let seen = r.json.accounts.length;
    let cursor = r.json.cursor;
    while (cursor) {
      const page = await w.admin.client.get(`/admin/accounts?q=example.com&limit=2&cursor=${cursor}`);
      seen += page.json.accounts.length;
      cursor = page.json.cursor;
    }
    assert.equal(seen, 6);
    const boss = (await w.admin.client.get('/admin/accounts?q=boss')).json.accounts[0];
    assert.equal(boss.siteManager, true);
    const one = await w.admin.client.get(`/admin/accounts/${w.owner.user.id}`);
    assert.equal(one.json.account.email, w.owner.user.email);
    assert.deepEqual(one.json.spaces.map((s: any) => s.role), ['owner']);
    assert.equal(JSON.stringify(one.json).includes('scrypt'), false);
  });

  it('lists every owner and manager, and the audit trail', async () => {
    const w = await world(h);
    const managers = await w.admin.client.get('/admin/managers');
    assert.deepEqual(managers.json.managers.map((m: any) => m.role).sort(), ['manager', 'owner']);
    const events = await w.admin.client.get(`/admin/events?spaceId=${w.spaceId}&limit=100`);
    const types = events.json.events.map((e: any) => e.type);
    assert.ok(types.includes('space_created'));
    assert.ok(types.includes('request_approved'));
    const owners = await w.owner.client.get(`/spaces/${w.spaceId}/events`);
    assert.deepEqual(owners.json.events.map((e: any) => e.type), types);
  });

  it('changes any role, removes members, deletes', async () => {
    const w = await world(h);
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'manager' }), 200);
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/remove`, {}), 204);
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/delete`, {}), 200);
    const trail = await h.db.prepare('SELECT type, via_site_manager FROM space_events WHERE actor_user_id = ?1 ORDER BY id').bind(w.admin.user.id).all<any>();
    assert.deepEqual(
      trail.results.map((e: any) => [e.type, e.via_site_manager]),
      [
        ['member_role_changed', 1],
        ['member_removed', 1],
        ['space_deleted', 1],
      ],
    );
  });
});

describe('the audit trail', () => {
  it('records who, what, the target and when - never a name, an email or a code', async () => {
    const w = await world(h);
    await w.owner.client.post(`/spaces/${w.spaceId}/rename`, { name: 'Secret Name 123' });
    await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'hidden@example.com' });
    await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/player`, { playerName: 'Hidden Player' });
    const code = await w.owner.client.post(`/spaces/${w.spaceId}/invite-code`, {});
    const rows = await h.db.prepare('SELECT * FROM space_events').all<any>();
    const text = JSON.stringify(rows.results);
    for (const secret of ['Secret Name', 'hidden@example.com', 'Hidden Player', code.json.inviteCode, w.inviteCode, SPACE_NAME]) {
      assert.equal(text.includes(secret), false, secret);
    }
    const created = rows.results.find((r: any) => r.type === 'space_created');
    assert.equal(created.actor_user_id, w.owner.user.id);
    assert.equal(created.space_id, w.spaceId);
    assert.ok(created.created_at > 0);
    assert.ok(created.ip);
    const linked = rows.results.find((r: any) => r.type === 'player_linked');
    assert.equal(linked.target_user_id, w.player.user.id);
  });
});
