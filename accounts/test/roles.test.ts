// The four kinds of people (2026-12-08, the owner: "i need a set of perrmission for super admins, admins, game
// starters, players"): per Club, its admins (the owner and managers), its 🎱 game starters (role 'starter': "can
// start games, ask to join clubs") and its players ("players can play": they see it); super managers everywhere.
// Who may create a Club (CLUB_CREATION "admins", production's default): admins and super managers only.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { addPlayer, recordGame, recordOk } from './club-helpers.ts';
import { createSpace, expectStatus, joinVia, person, roleIn, siteManagerPerson, SPACE_NAME, spaceHarness, world, type World } from './space-helpers.ts';

let h: Harness;
afterEach(() => {
  h.close();
});

/** world() plus a fourth member made a 🎱 game starter by the owner, and two players with contact details on the roster. */
async function startersWorld(): Promise<World & { starter: Awaited<ReturnType<typeof person>>; ana: string; bo: string }> {
  const w = await world(h);
  const starter = await person(h, undefined, 'Stella Starter');
  await joinVia(w.owner.client, starter.client, w.spaceId, w.inviteCode);
  expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${starter.user.id}/role`, { role: 'starter' }), 200, 'make a game starter');
  const ana = await addPlayer(w.owner.client, w.spaceId, 'Ana', { email: 'ana@example.com', phone: '+1 514 555 0101' });
  const bo = await addPlayer(w.owner.client, w.spaceId, 'Bo', { email: 'bo@example.com', phone: '+1 514 555 0102' });
  return { ...w, starter, ana, bo };
}

describe('🎱 a game starter', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it('is a role of its own, listed with the Club', async () => {
    const w = await startersWorld();
    assert.equal(await roleIn(h, w.spaceId, w.starter.user.id), 'starter');
    const mine = await w.starter.client.get('/spaces');
    expectStatus(mine, 200);
    assert.equal(mine.json.spaces.find((s: any) => s.id === w.spaceId).role, 'starter');
  });

  it('records games, starts a day or a race - not a tournament or a league', async () => {
    const w = await startersWorld();
    await recordOk(w.starter.client, w.spaceId, { winners: [w.ana], losers: [w.bo] });
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/sessions`, { kind: 'race', label: 'Race to 5' }), 201, 'a race');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/sessions`, { kind: 'day', day: '2026-12-05' }), 201, 'a day');
    for (const kind of ['tournament', 'league']) {
      expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/sessions`, { kind, label: 'Big one' }), 403, kind);
      expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/sessions`, { kind, label: 'Big one' }), 201, `${kind} by a manager`);
    }
    const t = await w.owner.client.post(`/spaces/${w.spaceId}/sessions`, { kind: 'tournament', label: 'Cup' });
    expectStatus(t, 201);
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/sessions/${t.json.session.id}/update`, { label: 'Mine now' }), 403, "a tournament's update");
  });

  it("never sees a contact detail, and can't take back a game he didn't record himself - it waits for a manager", async () => {
    const w = await startersWorld();
    const list = await w.starter.client.get(`/spaces/${w.spaceId}/players`);
    expectStatus(list, 200);
    assert.equal(list.json.players.length, 2);
    for (const p of list.json.players) assert.equal(p.contact, undefined, `${p.name}'s contact shown to a game starter`);
    const game = await recordOk(w.owner.client, w.spaceId, { winners: [w.ana], losers: [w.bo] });
    // (2026-12-09, A4: his own racks of the day he takes back himself - test/game-trust.test.ts; the owner's: a request)
    const asked = await w.starter.client.post(`/spaces/${w.spaceId}/games/${game.id}/void`, { reason: 'board:undo' });
    expectStatus(asked, 202, 'void');
    assert.deepEqual(asked.json, { requested: true, needs: 'manager' });
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/games/${game.id}`)).json.game.voided, false);
  });

  it('puts a new name on the roster to play - but no contact details, nobody from elsewhere', async () => {
    const w = await startersWorld();
    const r = await w.starter.client.post(`/spaces/${w.spaceId}/players`, { name: 'Cy' });
    expectStatus(r, 201, 'a name');
    await recordOk(w.starter.client, w.spaceId, { winners: [r.json.player.playerId], losers: [w.ana] });
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/players`, { name: 'Di', phone: '+1 514 555 0199' }), 403, 'with a phone');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/players`, { name: 'Ed', email: 'ed@example.com' }), 403, 'with an email');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/players`, { name: 'Ana 2', playerId: w.ana }), 403, 'by id');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/players/${w.ana}/update`, { name: 'Anna' }), 403, 'a rename');
  });

  it("writes the Club's board, never the managers-only documents", async () => {
    const w = await startersWorld();
    // (2026-12-09: only the board's two documents - test/starter-docs.test.ts has the rest of that rule)
    const board = JSON.stringify({ players: [{ id: 'p1', name: 'Ana' }], currentGame: { gameType: '8ball' }, gameHistory: [], playerWins: { p1: 3 } });
    const ok = await w.starter.client.post(`/spaces/${w.spaceId}/docs/write`, { ops: [{ key: 'poolMasterCounter.state.v2', baseVersion: 0, value: board }] });
    expectStatus(ok, 200, 'the board');
    const no = await w.starter.client.post(`/spaces/${w.spaceId}/docs/write`, { ops: [{ key: 'private:poolMasterCounter.contacts.v1', baseVersion: 0, value: {} }] });
    expectStatus(no, 403, 'the contacts');
    const mixed = await w.starter.client.post(`/spaces/${w.spaceId}/docs/write`, {
      ops: [{ key: 'poolMasterCounter.history.v1', baseVersion: 0, value: [] }, { key: 'private:poolMasterCounter.contacts.v1', baseVersion: 0, value: {} }],
    });
    expectStatus(mixed, 403, 'a batch with the contacts in it');
    const seen = await w.starter.client.get(`/spaces/${w.spaceId}/docs/changes?since=0`);
    expectStatus(seen, 200);
    assert.ok(seen.json.docs.every((d: any) => !String(d.key).startsWith('private:')));
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/docs/write`, { ops: [{ key: 'private:poolMasterCounter.contacts.v1', baseVersion: 0, value: {} }] }), 200, 'a manager, the contacts');
  });

  it("doesn't manage members: no roles, invitations, approvals or invite code", async () => {
    const w = await startersWorld();
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' }), 403, 'a role');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/invites`, { email: 'new@example.com' }), 403, 'an invitation');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/invite-code`, {}), 403, 'a new code');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/remove`, {}), 403, 'a removal');
  });
});

describe('🙂 a player', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it("sees the Club's games but records nothing", async () => {
    const w = await startersWorld();
    await recordOk(w.owner.client, w.spaceId, { winners: [w.ana], losers: [w.bo] });
    const games = await w.player.client.get(`/spaces/${w.spaceId}/games`);
    expectStatus(games, 200);
    assert.equal(games.json.games.length, 1);
    expectStatus(await recordGame(w.player.client, w.spaceId, { winners: [w.ana], losers: [w.bo] }), 403, 'a game');
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/sessions`, { kind: 'race', label: 'x' }), 403, 'a race');
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/players`, { name: 'Cy' }), 403, 'a name');
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/docs/write`, { ops: [{ key: 'poolMasterCounter.board.v1', baseVersion: 0, value: {} }] }), 403, 'the board');
  });
});

describe('🛠 admins and game starters', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it('a manager moves people between player and game starter - only the owner names or changes a manager', async () => {
    const w = await startersWorld();
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' }), 200, 'player → starter');
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'starter');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.starter.user.id}/role`, { role: 'player' }), 200, 'starter → player');
    assert.equal(await roleIn(h, w.spaceId, w.starter.user.id), 'player');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'manager' }), 403, 'naming a manager');
    const other = await person(h, undefined, 'Mo Manager');
    await joinVia(w.owner.client, other.client, w.spaceId, w.inviteCode, 'manager');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${other.user.id}/role`, { role: 'starter' }), 403, 'changing a manager');
    assert.equal(await roleIn(h, w.spaceId, other.user.id), 'manager');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${other.user.id}/role`, { role: 'starter' }), 200, 'the owner, a manager → starter');
    assert.equal(await roleIn(h, w.spaceId, other.user.id), 'starter');
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/members/${other.user.id}/role`, { role: 'manager' }), 200, 'a super manager');
  });

  it('a manager invites a game starter; accepting makes them one, never lower than they are', async () => {
    const w = await startersWorld();
    const newbie = await person(h, 'newbie@example.com', 'Nell Newbie');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/invites`, { email: 'newbie@example.com', role: 'starter' }), 202, 'invite');
    const mine = await newbie.client.get('/spaces/invites');
    expectStatus(mine, 200);
    const invite = mine.json.invites.find((i: any) => i.spaceName === SPACE_NAME);
    assert.ok(invite, JSON.stringify(mine.json));
    expectStatus(await newbie.client.post(`/spaces/invites/${invite.id}/accept`, {}), 200, 'accept');
    assert.equal(await roleIn(h, w.spaceId, newbie.user.id), 'starter');
    // (a manager invited as a game starter stays a manager)
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: w.manager.user.email, role: 'starter' }), 202);
    const theirs = await w.manager.client.get('/spaces/invites');
    const again = theirs.json.invites.find((i: any) => i.spaceName === SPACE_NAME);
    if (again) await w.manager.client.post(`/spaces/invites/${again.id}/accept`, {});
    assert.equal(await roleIn(h, w.spaceId, w.manager.user.id), 'manager');
  });

  it('a hand-over can go to a game starter', async () => {
    const w = await startersWorld();
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/transfer`, { userId: w.starter.user.id }), 202, 'offer');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/transfer/accept`, {}), 200, 'accept');
    assert.equal(await roleIn(h, w.spaceId, w.starter.user.id), 'owner');
    assert.equal(await roleIn(h, w.spaceId, w.owner.user.id), 'manager');
  });
});

describe('🏛 who may create a Club (CLUB_CREATION "admins")', () => {
  beforeEach(() => {
    h = spaceHarness({ env: { CLUB_CREATION: 'admins' } });
  });

  it('not a new account, a player or a game starter; a super manager, an owner or a manager - and GET /spaces says which', async () => {
    const boss = await siteManagerPerson(h, 'boss@example.com', 'The Boss');
    const fresh = await person(h, undefined, 'Fran Fresh');
    const r = await fresh.client.post('/spaces', { name: 'Mine' });
    expectStatus(r, 403, 'a new account');
    assert.equal(r.json.error, 'cannot_create_club');
    assert.equal((await fresh.client.get('/spaces')).json.canCreateClub, false);

    assert.equal((await boss.client.get('/spaces')).json.canCreateClub, true);
    const { id, inviteCode } = await createSpace(boss.client, 'Boss Club');
    await joinVia(boss.client, fresh.client, id, inviteCode);
    expectStatus(await boss.client.post(`/spaces/${id}/members/${fresh.user.id}/role`, { role: 'starter' }), 200);
    expectStatus(await fresh.client.post('/spaces', { name: 'Mine' }), 403, 'a game starter');
    assert.equal((await fresh.client.get('/spaces')).json.canCreateClub, false);

    expectStatus(await boss.client.post(`/spaces/${id}/members/${fresh.user.id}/role`, { role: 'manager' }), 200);
    assert.equal((await fresh.client.get('/spaces')).json.canCreateClub, true);
    const own = await fresh.client.post('/spaces', { name: 'Mine' });
    expectStatus(own, 201, 'a manager');
    // (the owner of that one now - but a Club she made herself gives no right to create Clubs: 2026-12-09, the signed-in
    // night test - so with the first one left, no more; test/admin-brakes.test.ts has the rest of that rule)
    expectStatus(await fresh.client.post(`/spaces/${id}/leave`, {}), 204, 'leave the first');
    const second = await fresh.client.post('/spaces', { name: 'Second' });
    expectStatus(second, 403, 'the owner of a Club of her own making');
    assert.equal(second.json.error, 'cannot_create_club');
    assert.equal((await fresh.client.get('/spaces')).json.canCreateClub, false);
  });
});

describe('👑 a super manager: every Club together (GET /admin/players)', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it("lists every Club's players once, with their details and Clubs; finds by name, phone digits or Club; nobody else may", async () => {
    const w = await startersWorld();
    const other = await createSpace(w.outsider.client, 'Sunday Pool');
    // (the same Ana - same email and phone - in a second Club, under another name there)
    await addPlayer(w.outsider.client, other.id, 'Ana B.', { email: 'ana@example.com', phone: '+1 514 555 0101' });
    await addPlayer(w.outsider.client, other.id, 'Zed', { phone: '+33 6 12 34 56 78' });

    const all = await w.admin.client.get('/admin/players');
    expectStatus(all, 200);
    assert.deepEqual(all.json.players.map((p: any) => p.name), ['Ana', 'Bo', 'Zed']);
    const ana = all.json.players[0];
    assert.deepEqual(ana.contact, { email: 'ana@example.com', phone: '+15145550101' });
    assert.deepEqual(ana.clubs.map((x: any) => [x.name, x.rosterName]), [['Sunday Pool', 'Ana B.'], ["Tuesday 8-Ball at Joe's", 'Ana']]);

    assert.deepEqual((await w.admin.client.get('/admin/players?q=612345')).json.players.map((p: any) => p.name), ['Zed']);
    assert.deepEqual((await w.admin.client.get('/admin/players?q=sunday')).json.players.map((p: any) => p.name), ['Ana', 'Zed']);
    assert.deepEqual((await w.admin.client.get('/admin/players?q=ana%20b')).json.players.map((p: any) => p.name), ['Ana']);
    const page = await w.admin.client.get('/admin/players?limit=2');
    assert.equal(page.json.players.length, 2);
    const next = await w.admin.client.get(`/admin/players?limit=2&cursor=${page.json.cursor}`);
    assert.deepEqual(next.json.players.map((p: any) => p.name), ['Zed']);

    // (a super manager changes a player's details through any of their Clubs)
    expectStatus(await w.admin.client.post(`/spaces/${other.id}/players/${ana.playerId}/update`, { phone: '+1 514 555 0111' }), 200, 'an edit');
    assert.equal((await w.admin.client.get('/admin/players?q=ana')).json.players[0].contact.phone, '+15145550111');

    for (const who of [w.owner, w.manager, w.starter, w.player, w.outsider]) {
      expectStatus(await who.client.get('/admin/players'), 403, who.user.email);
    }
  });
});
