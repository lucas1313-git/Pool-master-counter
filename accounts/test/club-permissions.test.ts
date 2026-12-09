// The permission matrix of Clubs part 2: every new endpoint against every kind of caller - the Club's owner, a
// manager, a player, a signed-in outsider, a signed-out browser, a session for an unconfirmed address, and a super
// manager who isn't a member - each case in a fresh world. Then other Clubs' ids through one's own Club (IDOR), the
// cross-Club history scopes (decision 4), and the ground rules (Origin, JSON, unexpected fields).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { addPlayer, nextTs, recordOk } from './club-helpers.ts';
import { clientOf, createSpace, expectStatus, person, ROLE_NAMES, spaceHarness, world, type World } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

type Req = [method: 'GET' | 'POST', path: string, body?: unknown];
type Expect = Record<'owner' | 'manager' | 'player' | 'outsider' | 'admin', number>;

interface Case {
  name: string;
  prep?: (w: World, x: Base) => Promise<Record<string, string>>;
  req: (w: World, x: Base & Record<string, string>) => Req;
  expect: Expect;
  /** The 403's error code when it isn't 'forbidden' (a merge by a manager: 'owner_only' - 2026-12-09). */
  /** the 403's code: one for every role refused, or by role (the rest 'forbidden') */
  error403?: string | Partial<Record<keyof Expect, string>>;
}

/** What every case starts from: two players on the Club's roster and a game between them. */
interface Base {
  p1: string;
  p2: string;
  gameId: string;
  sessionId: string;
}

async function base(w: World): Promise<Base> {
  const p1 = await addPlayer(w.owner.client, w.spaceId, 'Luc');
  const p2 = await addPlayer(w.owner.client, w.spaceId, 'Bob');
  const g = await recordOk(w.owner.client, w.spaceId, { winners: [p1], losers: [p2] });
  return { p1, p2, gameId: g.id, sessionId: g.sessionId };
}

const S = (w: World) => `/spaces/${w.spaceId}`;
const ALL_SIGNED_IN: Expect = { owner: 200, manager: 200, player: 200, outsider: 200, admin: 200 };
const MEMBERS_READ: Expect = { owner: 200, manager: 200, player: 200, outsider: 404, admin: 200 };
const MANAGERS: Expect = { owner: 200, manager: 200, player: 403, outsider: 404, admin: 200 };
const SUPER_ONLY: Expect = { owner: 403, manager: 403, player: 403, outsider: 403, admin: 200 };

const CASES: Case[] = [
  // a Club's roster
  { name: 'GET /spaces/:id/players', req: (w) => ['GET', `${S(w)}/players`], expect: MEMBERS_READ },
  { name: 'POST /spaces/:id/players/candidates', req: (w) => ['POST', `${S(w)}/players/candidates`, { name: 'Luc' }], expect: MANAGERS },
  {
    name: 'POST /spaces/:id/players (new)',
    req: (w) => ['POST', `${S(w)}/players`, { name: 'Newcomer', email: 'new@example.com', phone: '+15550107777' }],
    expect: { owner: 201, manager: 201, player: 403, outsider: 404, admin: 201 },
  },
  { name: 'POST /spaces/:id/players/:pid/update', req: (w, x) => ['POST', `${S(w)}/players/${x.p1}/update`, { active: false }], expect: MANAGERS },
  // (a player with games here is renamed by the owner only - finding A13, 2026-12-09)
  {
    name: 'POST /spaces/:id/players/:pid/update (a rename of a player with games)',
    req: (w, x) => ['POST', `${S(w)}/players/${x.p1}/update`, { name: 'Lucky' }],
    expect: { owner: 200, manager: 403, player: 403, outsider: 404, admin: 200 },
    error403: { manager: 'owner_only' },
  },
  // sessions
  { name: 'GET /spaces/:id/sessions', req: (w) => ['GET', `${S(w)}/sessions`], expect: MEMBERS_READ },
  {
    name: 'POST /spaces/:id/sessions',
    req: (w) => ['POST', `${S(w)}/sessions`, { kind: 'tournament', label: 'Cup' }],
    expect: { owner: 201, manager: 201, player: 403, outsider: 404, admin: 201 },
  },
  { name: 'GET /spaces/:id/sessions/:sid', req: (w, x) => ['GET', `${S(w)}/sessions/${x.sessionId}`], expect: MEMBERS_READ },
  { name: 'POST /spaces/:id/sessions/:sid/update', req: (w, x) => ['POST', `${S(w)}/sessions/${x.sessionId}/update`, { label: 'Night 1' }], expect: MANAGERS },
  // games
  {
    name: 'POST /spaces/:id/games',
    req: (w, x) => ['POST', `${S(w)}/games`, { ts: nextTs(), gameType: '8ball', winners: [x.p2], losers: [x.p1] }],
    expect: { owner: 201, manager: 201, player: 403, outsider: 404, admin: 201 },
  },
  { name: 'GET /spaces/:id/games', req: (w) => ['GET', `${S(w)}/games`], expect: MEMBERS_READ },
  { name: 'GET /spaces/:id/games/:gid', req: (w, x) => ['GET', `${S(w)}/games/${x.gameId}`], expect: MEMBERS_READ },
  // (2026-12-09: a take-back says why; a manager's of a game the owner recorded waits for the owner - 202)
  {
    name: 'POST /spaces/:id/games/:gid/void',
    req: (w, x) => ['POST', `${S(w)}/games/${x.gameId}/void`, { reason: 'wrong winner' }],
    expect: { owner: 200, manager: 202, player: 403, outsider: 404, admin: 200 },
  },
  { name: 'GET /spaces/:id/leaderboard', req: (w) => ['GET', `${S(w)}/leaderboard?games=1`], expect: MEMBERS_READ },
  // players across Clubs (the player role: their own Club's games - still 200)
  { name: 'GET /players/:pid', req: (_w, x) => ['GET', `/players/${x.p1}`], expect: MEMBERS_READ },
  { name: 'GET /players/:pid/history', req: (_w, x) => ['GET', `/players/${x.p1}/history`], expect: MEMBERS_READ },
  { name: 'GET /players/:pid/head-to-head/:other', req: (_w, x) => ['GET', `/players/${x.p1}/head-to-head/${x.p2}`], expect: MEMBERS_READ },
  { name: 'GET /players/me', req: () => ['GET', '/players/me'], expect: ALL_SIGNED_IN },
  {
    name: 'POST /players/merge',
    prep: async (w) => ({ dup: await addPlayer(w.owner.client, w.spaceId, 'Luc twice') }),
    req: (_w, x) => ['POST', '/players/merge', { fromPlayerId: x.dup, intoPlayerId: x.p1 }],
    // (2026-12-09, the signed-in night test: the owner of every Club involved, or a super manager - a manager no more)
    expect: { owner: 200, manager: 403, player: 404, outsider: 404, admin: 200 },
    error403: 'owner_only',
  },
  {
    name: 'POST /players/merge/:mid/undo',
    prep: async (w, x) => {
      const dup = await addPlayer(w.owner.client, w.spaceId, 'Luc twice');
      return { mergeId: (await w.owner.client.post('/players/merge', { fromPlayerId: dup, intoPlayerId: x.p1 })).json.mergeId };
    },
    req: (_w, x) => ['POST', `/players/merge/${x.mergeId}/undo`, {}],
    expect: { owner: 200, manager: 403, player: 404, outsider: 404, admin: 200 },
    error403: 'owner_only',
  },
  {
    name: 'POST /players/:pid/unlink',
    prep: async (w, x) => {
      // (2026-12-09: a typed address never links - the account asks, a manager confirms)
      await h.db.prepare('UPDATE players SET email_norm = ?1, phone_norm = NULL WHERE id = ?2').bind(w.player.user.email, x.p1).run();
      expectStatus(await w.player.client.post(`/players/${x.p1}/claim`, {}), 202);
      expectStatus(await w.owner.client.post(`${S(w)}/players/${x.p1}/link-requests/${w.player.user.id}/confirm`, {}), 200);
      return {};
    },
    req: (_w, x) => ['POST', `/players/${x.p1}/unlink`, {}],
    expect: SUPER_ONLY,
  },
  // imports: only the person who uploaded one sees it
  // (2026-12-09, A6.3: owners and managers of a Club, and super managers, only)
  { name: 'POST /imports', req: () => ['POST', '/imports', { timeZone: 'Europe/Paris' }], expect: { owner: 201, manager: 201, player: 403, outsider: 403, admin: 201 } },
  { name: 'GET /imports', req: () => ['GET', '/imports'], expect: ALL_SIGNED_IN },
  {
    name: 'GET /imports/:id (the owner\'s)',
    prep: async (w) => ({ importId: (await w.owner.client.post('/imports', {})).json.import.id }),
    req: (_w, x) => ['GET', `/imports/${x.importId}`],
    expect: { owner: 200, manager: 404, player: 404, outsider: 404, admin: 404 },
  },
  {
    name: 'POST /imports/:id/batches (the owner\'s)',
    prep: async (w) => ({ importId: (await w.owner.client.post('/imports', {})).json.import.id }),
    req: (_w, x) => ['POST', `/imports/${x.importId}/batches`, { roster: ['Luc'] }],
    expect: { owner: 200, manager: 404, player: 404, outsider: 404, admin: 404 },
  },
  {
    name: 'POST /imports/:id/merge (the owner\'s)',
    prep: async (w) => ({ importId: (await w.owner.client.post('/imports', {})).json.import.id }),
    req: (_w, x) => ['POST', `/imports/${x.importId}/merge`, { newClubName: 'From the backup', players: [] }],
    expect: { owner: 200, manager: 404, player: 404, outsider: 404, admin: 404 },
  },
  {
    name: 'POST /imports/:id/discard (the owner\'s)',
    prep: async (w) => ({ importId: (await w.owner.client.post('/imports', {})).json.import.id }),
    req: (_w, x) => ['POST', `/imports/${x.importId}/discard`, {}],
    expect: { owner: 200, manager: 404, player: 404, outsider: 404, admin: 404 },
  },
  // super managers
  { name: 'GET /admin/super-managers', req: () => ['GET', '/admin/super-managers'], expect: SUPER_ONLY },
  { name: 'POST /admin/super-managers', req: () => ['POST', '/admin/super-managers', { email: 'deputy@example.com' }], expect: { ...SUPER_ONLY, admin: 202 } },
  {
    name: 'POST /admin/super-managers/:id/remove',
    prep: async (w) => {
      await w.admin.client.post('/admin/super-managers', { email: w.outsider.user.email });
      return {};
    },
    req: (w) => ['POST', `/admin/super-managers/${w.outsider.user.id}/remove`, {}],
    expect: SUPER_ONLY,
  },
  { name: 'POST /admin/ratings/settle', req: () => ['POST', '/admin/ratings/settle', {}], expect: SUPER_ONLY },
  { name: 'GET /admin/ratings/check', req: () => ['GET', '/admin/ratings/check'], expect: SUPER_ONLY },
  // hand-overs offered to me
  { name: 'GET /spaces/handovers', req: () => ['GET', '/spaces/handovers'], expect: ALL_SIGNED_IN },
];

describe('Clubs part 2 permission matrix', () => {
  for (const testCase of CASES) {
    it(testCase.name, async () => {
      for (const role of ROLE_NAMES) {
        h.close();
        h = spaceHarness();
        const w = await world(h);
        const b = await base(w);
        const extra = testCase.prep ? await testCase.prep(w, b) : {};
        const [method, path, body] = testCase.req(w, { ...b, ...extra });
        const r = await clientOf(w, role).call(method, path, body);
        const expected = role === 'signedOut' ? 401 : role === 'unconfirmed' ? 403 : testCase.expect[role as keyof Expect];
        assert.equal(r.status, expected, `${testCase.name} as ${role}: ${r.status} ${JSON.stringify(r.json)}`);
        if (role === 'signedOut') assert.equal(r.json.error, 'not_signed_in');
        if (role === 'unconfirmed') assert.equal(r.json.error, 'email_not_verified');
        if (expected === 404) assert.equal(r.json.error, 'not_found');
        const want403 = typeof testCase.error403 === 'object' ? (testCase.error403[role as keyof Expect] ?? 'forbidden') : (testCase.error403 ?? 'forbidden');
        if (expected === 403 && role !== 'unconfirmed') assert.equal(r.json.error, want403, `${testCase.name} as ${role}`);
      }
    });
  }
});

describe("other Clubs' ids through my own Club (IDOR / BOLA)", () => {
  it("another Club's players, sessions and games answer 404 through mine - exactly as unknown ones; its players can't be in my games", async () => {
    const w = await world(h);
    const b = await base(w);
    const other = await person(h);
    const mine = await createSpace(other.client, 'Mine');
    const M = `/spaces/${mine.id}`;
    const unknown = '00000000-0000-4000-8000-000000000000';
    const pairs: Array<[string, string, unknown?]> = [
      ['POST', `${M}/players/${b.p1}/update`, { name: 'Mine now' }],
      ['GET', `${M}/sessions/${b.sessionId}`],
      ['POST', `${M}/sessions/${b.sessionId}/update`, { label: 'x' }],
      ['GET', `${M}/games/${b.gameId}`],
      ['POST', `${M}/games/${b.gameId}/void`, { reason: 'x' }],
    ];
    for (const [method, path, body] of pairs) {
      const real = await other.client.call(method, path, body);
      const fake = await other.client.call(method, path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, unknown), body);
      assert.equal(real.status, 404, `${path}: ${JSON.stringify(real.json)}`);
      assert.deepEqual(real.json, fake.json, path);
    }
    // adding another Club's player to mine by id: 404 (not one I may see); recording with them: 400, not on my roster
    assert.equal((await other.client.post(`${M}/players`, { name: 'Luc', playerId: b.p1 })).status, 404);
    const mp = await addPlayer(other.client, mine.id, 'Mo');
    const r = await other.client.post(`${M}/games`, { ts: nextTs(), gameType: '8ball', winners: [mp], losers: [b.p1] });
    assert.equal(r.status, 400);
    assert.equal(r.json.field, 'losers[0]');
    // and nothing of Joe's moved
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/players`)).json.players.find((p: any) => p.playerId === b.p1).name, 'Luc');
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/games/${b.gameId}`)).json.game.voided, false);
  });

  it('a manager of one Club sees the games of its roster\'s players in the Clubs they manage or belong to - no other Club\'s, and no one else\'s (narrowed 2026-12-07)', async () => {
    const w = await world(h);
    const b = await base(w);
    const other = await person(h);
    const mine = await createSpace(other.client, 'Mine');
    const mo = await addPlayer(other.client, mine.id, 'Mo');
    const zed = await addPlayer(other.client, mine.id, 'Zed');
    await recordOk(other.client, mine.id, { winners: [mo], losers: [zed] });
    // Joe's manager: Mo isn't on Joe's roster - 404; Luc is - 200, every Club
    assert.equal((await w.manager.client.get(`/players/${mo}/history`)).status, 404);
    expectStatus(await w.manager.client.get(`/players/${b.p1}/history`), 200);
    // the other owner adds Luc too (by email+phone they'd need; here a super manager puts Luc on that roster)
    expectStatus(await w.admin.client.post(`/spaces/${mine.id}/players`, { name: 'Luc', playerId: b.p1 }), 200);
    await recordOk(other.client, mine.id, { winners: [b.p1], losers: [mo] });
    // now each manager sees Luc's games in their own Club only (not the other's); Joe's player-role member Joe's
    const asManager = (await w.manager.client.get(`/players/${b.p1}/history`)).json;
    assert.deepEqual(asManager.games.map((g: any) => g.club.name), ["Tuesday 8-Ball at Joe's"]);
    assert.equal(asManager.scope, 'clubs');
    const asOther = (await other.client.get(`/players/${b.p1}/history`)).json;
    assert.deepEqual(asOther.games.map((g: any) => g.club.name), ['Mine']);
    assert.equal(asOther.scope, 'clubs');
    assert.deepEqual(asOther.player.clubs.map((c: any) => c.name), ['Mine']);
    // head-to-head through Joe's manager: Mo played Luc only in Mine - nothing
    assert.deepEqual((await w.manager.client.get(`/players/${b.p1}/head-to-head/${mo}`)).json.totals, { games: 0, wins: 0, losses: 0, together: 0, togetherWins: 0 });
    const asPlayer = (await w.player.client.get(`/players/${b.p1}/history`)).json;
    assert.deepEqual(asPlayer.games.map((g: any) => g.club.name), ["Tuesday 8-Ball at Joe's"]);
    assert.equal(asPlayer.scope, 'clubs');
    // the player-role member can't use head-to-head to see Mine's games either
    const h2h = (await w.player.client.get(`/players/${b.p1}/head-to-head/${mo}`)).json;
    assert.deepEqual(h2h.totals, { games: 0, wins: 0, losses: 0, together: 0, togetherWins: 0 });
  });
});

describe('ground rules on the new routes', () => {
  it('every POST needs our Origin and JSON; unexpected fields are refused, never ignored', async () => {
    const w = await world(h);
    const b = await base(w);
    for (const path of [`/spaces/${w.spaceId}/players`, '/players/merge', '/imports', `/spaces/${w.spaceId}/games`]) {
      const foreign = await w.owner.client.post(path, {}, { origin: 'https://evil.example' });
      assert.equal(foreign.status, 403, path);
      assert.equal(foreign.json.error, 'origin_not_allowed');
      const form = await w.owner.client.post(path, undefined, { rawBody: 'name=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
      assert.equal(form.status, 415, path);
    }
    const mass: Array<[string, unknown, string]> = [
      [`/spaces/${w.spaceId}/players`, { name: 'X', userId: w.owner.user.id }, 'userId'],
      [`/spaces/${w.spaceId}/players/${b.p1}/update`, { name: 'X', playerId: b.p2 }, 'playerId'],
      [`/spaces/${w.spaceId}/sessions`, { kind: 'race', spaceId: 'x' }, 'spaceId'],
      ['/players/merge', { fromPlayerId: b.p1, intoPlayerId: b.p2, force: true }, 'force'],
      ['/imports', { label: 'x', uploadedBy: w.player.user.id }, 'uploadedBy'],
      ['/admin/super-managers', { email: 'a@example.com', source: 'env' }, 'source'],
    ];
    for (const [path, body, field] of mass) {
      const r = await w.admin.client.post(path, body);
      assert.equal(r.status, 400, `${path}: ${JSON.stringify(r.json)}`);
      assert.equal(r.json.field, field, path);
    }
  });
});
