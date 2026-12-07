// The permission matrix: every spaces / admin endpoint against every kind of caller - the space's
// owner, a manager, a player, a signed-in outsider, a signed-out browser, a session for an unconfirmed
// address, and a site manager who isn't a member. Each case runs in a fresh world.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { clientOf, count, legacyJoinRequest, person, ROLE_NAMES, roleIn, spaceHarness, world, type RoleName, type World } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

type Req = [method: 'GET' | 'POST', path: string, body?: unknown];

interface Case {
  name: string;
  /** Extra state the request needs (ids), made before it as the owner / others. */
  prep?: (w: World) => Promise<Record<string, string>>;
  req: (w: World, x: Record<string, string>) => Req;
  /** Expected status for the members, the outsider and the site manager (signed-out: 401, unconfirmed: 403). */
  expect: Record<'owner' | 'manager' | 'player' | 'outsider' | 'admin', number>;
}

// (a join request as one made before joining with the code was immediate: they stay answerable)
async function joinRequest(w: World): Promise<Record<string, string>> {
  const joiner = await person(h);
  return { requestId: await legacyJoinRequest(h, w.spaceId, joiner.user.id), joinerId: joiner.user.id };
}

async function playerInvite(w: World): Promise<Record<string, string>> {
  const r = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'invitee@example.com' });
  return { inviteId: r.json.invite.id };
}

const S = (w: World) => `/spaces/${w.spaceId}`;

const CASES: Case[] = [
  { name: 'GET /spaces/:id', req: (w) => ['GET', S(w)], expect: { owner: 200, manager: 200, player: 200, outsider: 404, admin: 200 } },
  {
    name: 'POST /spaces/:id/rename',
    req: (w) => ['POST', `${S(w)}/rename`, { name: 'Renamed' }],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/invite-code',
    req: (w) => ['POST', `${S(w)}/invite-code`, {}],
    expect: { owner: 200, manager: 200, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/transfer',
    req: (w) => ['POST', `${S(w)}/transfer`, { userId: w.player.user.id }],
    expect: { owner: 202, manager: 403, player: 403, outsider: 404, admin: 202 },
  },
  {
    // (offered to the player: only they can take it - 404 "no hand-over for you" for every other member)
    name: 'POST /spaces/:id/transfer/accept',
    prep: async (w) => {
      await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.player.user.id });
      return {};
    },
    req: (w) => ['POST', `${S(w)}/transfer/accept`, {}],
    expect: { owner: 404, manager: 404, player: 200, outsider: 404, admin: 404 },
  },
  {
    name: 'POST /spaces/:id/transfer/decline',
    prep: async (w) => {
      await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.player.user.id });
      return {};
    },
    req: (w) => ['POST', `${S(w)}/transfer/decline`, {}],
    expect: { owner: 404, manager: 404, player: 200, outsider: 404, admin: 404 },
  },
  {
    name: 'POST /spaces/:id/transfer/cancel',
    prep: async (w) => {
      await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.player.user.id });
      return {};
    },
    req: (w) => ['POST', `${S(w)}/transfer/cancel`, {}],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/leave',
    req: (w) => ['POST', `${S(w)}/leave`, {}],
    expect: { owner: 409, manager: 204, player: 204, outsider: 404, admin: 404 },
  },
  {
    name: 'POST /spaces/:id/delete',
    req: (w) => ['POST', `${S(w)}/delete`, {}],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'GET /spaces/:id/events',
    req: (w) => ['GET', `${S(w)}/events`],
    expect: { owner: 200, manager: 200, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/request-manager',
    req: (w) => ['POST', `${S(w)}/request-manager`, {}],
    expect: { owner: 409, manager: 409, player: 202, outsider: 404, admin: 404 },
  },
  {
    name: 'POST /spaces/:id/requests/:rid/approve (join)',
    prep: joinRequest,
    req: (w, x) => ['POST', `${S(w)}/requests/${x.requestId}/approve`, {}],
    expect: { owner: 200, manager: 200, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/requests/:rid/deny (join)',
    prep: joinRequest,
    req: (w, x) => ['POST', `${S(w)}/requests/${x.requestId}/deny`, {}],
    expect: { owner: 200, manager: 200, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/requests/:rid/approve (manager)',
    prep: async (w) => {
      const r = await w.player.client.post(`/spaces/${w.spaceId}/request-manager`, {});
      return { requestId: r.json.request.id };
    },
    req: (w, x) => ['POST', `${S(w)}/requests/${x.requestId}/approve`, {}],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/requests/:rid/deny (manager)',
    prep: async (w) => {
      const r = await w.player.client.post(`/spaces/${w.spaceId}/request-manager`, {});
      return { requestId: r.json.request.id };
    },
    req: (w, x) => ['POST', `${S(w)}/requests/${x.requestId}/deny`, {}],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/members/:player/role',
    req: (w) => ['POST', `${S(w)}/members/${w.player.user.id}/role`, { role: 'manager' }],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/members/:manager/role',
    req: (w) => ['POST', `${S(w)}/members/${w.manager.user.id}/role`, { role: 'player' }],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/members/:player/remove',
    req: (w) => ['POST', `${S(w)}/members/${w.player.user.id}/remove`, {}],
    expect: { owner: 204, manager: 204, player: 403, outsider: 404, admin: 204 },
  },
  {
    name: 'POST /spaces/:id/members/:manager/remove',
    req: (w) => ['POST', `${S(w)}/members/${w.manager.user.id}/remove`, {}],
    expect: { owner: 204, manager: 403, player: 403, outsider: 404, admin: 204 },
  },
  {
    name: 'POST /spaces/:id/members/:owner/remove',
    req: (w) => ['POST', `${S(w)}/members/${w.owner.user.id}/remove`, {}],
    expect: { owner: 403, manager: 403, player: 403, outsider: 404, admin: 403 },
  },
  {
    name: 'POST /spaces/:id/members/:player/player',
    req: (w) => ['POST', `${S(w)}/members/${w.player.user.id}/player`, { playerName: 'Pat' }],
    expect: { owner: 200, manager: 200, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/invites (player)',
    req: (w) => ['POST', `${S(w)}/invites`, { email: 'new@example.com' }],
    expect: { owner: 202, manager: 202, player: 403, outsider: 404, admin: 202 },
  },
  {
    name: 'POST /spaces/:id/invites (manager)',
    req: (w) => ['POST', `${S(w)}/invites`, { email: 'new@example.com', role: 'manager' }],
    expect: { owner: 202, manager: 403, player: 403, outsider: 404, admin: 202 },
  },
  {
    name: 'POST /spaces/:id/invites/:iid/revoke (player invitation)',
    prep: playerInvite,
    req: (w, x) => ['POST', `${S(w)}/invites/${x.inviteId}/revoke`, {}],
    expect: { owner: 200, manager: 200, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/invites/:iid/revoke (manager invitation)',
    prep: async (w) => {
      const r = await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'boss2@example.com', role: 'manager' });
      return { inviteId: r.json.invite.id };
    },
    req: (w, x) => ['POST', `${S(w)}/invites/${x.inviteId}/revoke`, {}],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
  },
  {
    name: 'GET /spaces/:id/docs/changes',
    req: (w) => ['GET', `${S(w)}/docs/changes?since=0`],
    expect: { owner: 200, manager: 200, player: 200, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/docs/get',
    req: (w) => ['POST', `${S(w)}/docs/get`, { keys: ['poolMasterCounter.state.v2'] }],
    expect: { owner: 200, manager: 200, player: 200, outsider: 404, admin: 200 },
  },
  {
    name: 'POST /spaces/:id/docs/write',
    req: (w) => ['POST', `${S(w)}/docs/write`, { ops: [{ key: 'poolMasterCounter.state.v2', baseVersion: 0, value: { a: 1 } }] }],
    expect: { owner: 200, manager: 200, player: 403, outsider: 404, admin: 200 },
  },
  // not tied to one space
  { name: 'POST /spaces', req: () => ['POST', '/spaces', { name: 'Another' }], expect: { owner: 201, manager: 201, player: 201, outsider: 201, admin: 201 } },
  { name: 'GET /spaces', req: () => ['GET', '/spaces'], expect: { owner: 200, manager: 200, player: 200, outsider: 200, admin: 200 } },
  // (2026-12-07: in at once with the code - the same answer for someone already in)
  {
    name: 'POST /spaces/join',
    req: (w) => ['POST', '/spaces/join', { inviteCode: w.inviteCode }],
    expect: { owner: 200, manager: 200, player: 200, outsider: 200, admin: 200 },
  },
  {
    name: 'POST /spaces/join as manager',
    req: (w) => ['POST', '/spaces/join', { inviteCode: w.inviteCode, as: 'manager' }],
    expect: { owner: 409, manager: 409, player: 202, outsider: 202, admin: 202 },
  },
  { name: 'GET /spaces/requests', req: () => ['GET', '/spaces/requests'], expect: { owner: 200, manager: 200, player: 200, outsider: 200, admin: 200 } },
  { name: 'GET /spaces/invites', req: () => ['GET', '/spaces/invites'], expect: { owner: 200, manager: 200, player: 200, outsider: 200, admin: 200 } },
  {
    name: 'POST /spaces/invite-requests',
    req: () => ['POST', '/spaces/invite-requests', { managerEmail: 'someone@example.com', playerName: 'Rack Attack' }],
    expect: { owner: 202, manager: 202, player: 202, outsider: 202, admin: 202 },
  },
  {
    name: 'GET /spaces/invite-requests',
    req: () => ['GET', '/spaces/invite-requests'],
    expect: { owner: 200, manager: 200, player: 200, outsider: 200, admin: 200 },
  },
  // (a token nobody was sent: the one 404 for everyone - the real ones are in spaces-join.test.ts)
  {
    name: 'POST /spaces/invite-requests/view',
    req: () => ['POST', '/spaces/invite-requests/view', { token: 'A'.repeat(43) }],
    expect: { owner: 404, manager: 404, player: 404, outsider: 404, admin: 404 },
  },
  // site managers only
  ...(
    [
      ['GET /admin/spaces', () => ['GET', '/admin/spaces']],
      ['GET /admin/spaces/:id', (w: World) => ['GET', `/admin/spaces/${w.spaceId}`]],
      ['GET /admin/requests', () => ['GET', '/admin/requests']],
      ['GET /admin/managers', () => ['GET', '/admin/managers']],
      ['GET /admin/accounts', () => ['GET', '/admin/accounts?q=example']],
      ['GET /admin/accounts/:userId', (w: World) => ['GET', `/admin/accounts/${w.player.user.id}`]],
      ['GET /admin/events', () => ['GET', '/admin/events']],
    ] as Array<[string, (w: World) => Req]>
  ).map(([name, req]): Case => ({ name, req, expect: { owner: 403, manager: 403, player: 403, outsider: 403, admin: 200 } })),
  {
    name: 'POST /admin/spaces/:id/restore (deleted space)',
    prep: async (w) => {
      await w.owner.client.post(`/spaces/${w.spaceId}/delete`, {});
      return {};
    },
    req: (w) => ['POST', `/admin/spaces/${w.spaceId}/restore`, {}],
    expect: { owner: 403, manager: 403, player: 403, outsider: 403, admin: 200 },
  },
];

describe('spaces permission matrix', () => {
  for (const testCase of CASES) {
    it(testCase.name, async () => {
      for (const role of ROLE_NAMES) {
        h.close();
        h = spaceHarness();
        const w = await world(h);
        const extra = testCase.prep ? await testCase.prep(w) : {};
        const [method, path, body] = testCase.req(w, extra);
        const r = await clientOf(w, role).call(method, path, body);
        const expected =
          role === 'signedOut' ? 401 : role === 'unconfirmed' ? 403 : testCase.expect[role as keyof Case['expect']];
        assert.equal(r.status, expected, `${testCase.name} as ${role}: ${r.status} ${JSON.stringify(r.json)}`);
        if (role === 'signedOut') assert.equal(r.json.error, 'not_signed_in');
        if (role === 'unconfirmed') assert.equal(r.json.error, 'email_not_verified');
        if (expected === 404) assert.equal(r.json.error, 'not_found');
        if (expected === 403 && role !== 'unconfirmed') assert.equal(r.json.error, 'forbidden', `${testCase.name} as ${role}`);
      }
    });
  }
});

describe('what the matrix changes really happened (and only then)', () => {
  it('a refused removal, role change or transfer leaves the members as they were', async () => {
    const w = await world(h);
    const before = await count(h, 'SELECT COUNT(*) AS n FROM space_members WHERE space_id = ?1', w.spaceId);
    for (const role of ['player', 'outsider', 'signedOut'] as RoleName[]) {
      const c = clientOf(w, role);
      await c.post(`/spaces/${w.spaceId}/members/${w.manager.user.id}/remove`, {});
      await c.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'manager' });
      await c.post(`/spaces/${w.spaceId}/transfer`, { userId: w.player.user.id });
    }
    await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'manager' });
    await w.manager.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.manager.user.id });
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM space_members WHERE space_id = ?1', w.spaceId), before);
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), 'owner');
    assert.equal(await roleIn(h, w.spaceId, w.manager.user.id), 'manager');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'player');
  });

  it('a transfer makes the old owner a manager, and only the new owner can then rename', async () => {
    const w = await world(h);
    const offer = await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.player.user.id });
    assert.equal(offer.status, 202);
    // (nothing changes until they say yes)
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), 'owner');
    assert.equal(offer.json.handover.toUserId, w.player.user.id);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}`)).json.space.me.handoverOffered, true);
    const r = await w.player.client.post(`/spaces/${w.spaceId}/transfer/accept`, {});
    assert.equal(r.status, 200);
    assert.equal(r.json.space.role, 'owner');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'owner');
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), 'manager');
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/rename`, { name: 'Mine again' })).status, 403);
    assert.equal((await w.player.client.post(`/spaces/${w.spaceId}/rename`, { name: 'Pat now' })).status, 200);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_members WHERE space_id = ?1 AND role = 'owner'", w.spaceId), 1);
  });
});
