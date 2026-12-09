// 🎱 What a game starter may write, and who hears of a new one (2026-12-09, the signed-in night test: a game starter
// could overwrite the Club's shared stats, ratings and history documents; "a manager could invite sock-puppet game
// starters"). The owner's words: "the 'games' role may write only an allowlist (poolMasterCounter.state.v2,
// poolMasterCounter.playerAdded.v1), with shape and size checks. Stats, ratings, graveyard, report archive and history
// documents are for owners and managers" - and "only the owner (or a super manager) names 🎱 game starters, or the owner
// is emailed when a manager does".
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Harness } from './helpers.ts';
import { MAX_STARTER_STATE_BYTES } from '../src/spaces.ts';
import { writeDocs } from '../src/space-store.ts';
import { expectStatus, joinVia, legacyJoinRequest, person, roleIn, spaceHarness, SPACE_NAME, world, type Person, type World } from './space-helpers.ts';

let h: Harness;
afterEach(() => {
  h.close();
});

const STATE = 'poolMasterCounter.state.v2';
const ADDED = 'poolMasterCounter.playerAdded.v1';

/** The scoreboard as js/app.js saves it (saveState: the localStorage text, sent as a JSON string). */
function board(players: string[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    players: players.map((name, i) => ({ id: `2026-12-09-${i}`, name, voice: i, playing: true, teamId: null, balls: 0 })),
    playerWins: {},
    teamWins: {},
    teamMvpWins: {},
    currentGame: { gameType: '8ball', target: 1, mode: 'individual', startedAt: null },
    queue: [],
    gameHistory: [],
    rotation: { enabled: false, order: [], every: 1 },
    gamesPlayedCount: 0,
    ...extra,
  });
}

/** world() plus a fourth member the owner made a 🎱 game starter. */
async function startersWorld(): Promise<World & { starter: Person }> {
  const w = await world(h);
  const starter = await person(h, undefined, 'Stella Starter');
  await joinVia(w.owner.client, starter.client, w.spaceId, w.inviteCode);
  expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${starter.user.id}/role`, { role: 'starter' }), 200, 'make a game starter');
  return { ...w, starter };
}

const write = (p: Person, spaceId: string, ops: unknown[]) => p.client.post(`/spaces/${spaceId}/docs/write`, { ops });

describe("🎱 a game starter's documents", () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  it("writing idb:pmc-big:playerStats gets 403 - and the ratings, the graveyard, the report archive and the history too; a manager's are written", async () => {
    const w = await startersWorld();
    const stats = await write(w.starter, w.spaceId, [{ key: 'idb:pmc-big:playerStats', baseVersion: 0, value: { Ana: { sessions: [] } } }]);
    expectStatus(stats, 403, 'playerStats');
    assert.equal(stats.json.error, 'forbidden');
    assert.match(stats.json.message, /owner and managers/);
    for (const [key, value] of [
      ['poolMasterCounter.ratings.v1', JSON.stringify({ Ana: { rating: 900, history: [] } })],
      ['poolMasterCounter.ratedGames.v1', JSON.stringify([])],
      ['poolMasterCounter.graveyardPlayers.v1', JSON.stringify({})],
      ['poolMasterCounter.removedPlayers.v1', JSON.stringify({})],
      ['idb:pmc-big:reportArchive', []],
      ['poolMasterCounter.gameHistory.v1', JSON.stringify([])],
      ['poolMasterCounter.board.v1', { racks: 3 }],
    ] as const) {
      expectStatus(await write(w.starter, w.spaceId, [{ key, baseVersion: 0, value }]), 403, key);
      expectStatus(await write(w.manager, w.spaceId, [{ key, baseVersion: 0, value }]), 200, `${key} by a manager`);
    }
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: ['idb:pmc-big:playerStats'] })).json.missing.length, 1, 'nothing written');
  });

  it('runs a whole night on the board: racks scored, a player added, a game ended - every write goes through', async () => {
    const w = await startersWorld();
    let v = 0;
    let added = 0;
    const night = [
      [STATE, board(['Ana', 'Bo'])],
      [STATE, board(['Ana', 'Bo'], { playerWins: { '2026-12-09-0': 1 }, gamesPlayedCount: 1 })],
      [ADDED, JSON.stringify({ Ana: '2026-12-09T20:00:00.000Z', Bo: '2026-12-09T20:00:00.000Z', Cy: '2026-12-09T21:30:00.000Z' })],
      [STATE, board(['Ana', 'Bo', 'Cy'], { playerWins: { '2026-12-09-0': 2 }, gamesPlayedCount: 2 })],
      [
        STATE,
        board(['Ana', 'Bo', 'Cy'], {
          playerWins: {},
          gamesPlayedCount: 0,
          gameHistory: [{ ts: '2026-12-09T22:00:00.000Z', winnerNames: ['Ana'], opponentNames: ['Bo'], winnerIds: ['2026-12-09-0'], tags: [], raceTeams: null }, 'Ana won 8-Ball'],
        }),
      ],
    ] as const;
    for (const [key, value] of night) {
      const base = key === STATE ? v : added;
      const r = await write(w.starter, w.spaceId, [{ key, baseVersion: base, value }]);
      expectStatus(r, 200, key);
      if (key === STATE) v = r.json.docs[0].version;
      else added = r.json.docs[0].version;
    }
    assert.equal(v, 4);
    // (and both at once, as the app's push batches them)
    expectStatus(
      await write(w.starter, w.spaceId, [
        { key: STATE, baseVersion: v, value: board(['Ana', 'Bo', 'Cy', 'Di']) },
        { key: ADDED, baseVersion: added, value: JSON.stringify({ Di: '2026-12-09T23:00:00.000Z' }) },
      ]),
      200,
      'both',
    );
  });

  it('a batch with any other document in it: nothing written', async () => {
    const w = await startersWorld();
    const r = await write(w.starter, w.spaceId, [
      { key: STATE, baseVersion: 0, value: board(['Ana']) },
      { key: 'idb:pmc-big:playerStats', baseVersion: 0, value: {} },
    ]);
    expectStatus(r, 403);
    assert.deepEqual((await w.owner.client.post(`/spaces/${w.spaceId}/docs/get`, { keys: [STATE] })).json.missing, [STATE]);
  });

  it('only in the shape the app saves: the text it keeps (a JSON string), an object with its players, game, history and wins', async () => {
    const w = await startersWorld();
    const bad = async (key: string, value: unknown, label: string) => {
      const r = await write(w.starter, w.spaceId, [{ key, baseVersion: 0, value }]);
      expectStatus(r, 400, label);
      assert.equal(r.json.error, 'invalid_input');
      assert.equal(r.json.field, 'ops[0].value');
    };
    await bad(STATE, JSON.parse(board(['Ana'])), 'an object, not the text');
    await bad(STATE, '{not json', 'not JSON inside');
    await bad(STATE, JSON.stringify([1, 2]), 'a list');
    await bad(STATE, JSON.stringify({ players: [] }), 'no game, history or wins');
    await bad(STATE, board(['Ana'], { players: [{ id: 'x' }] }), 'a player without a name');
    await bad(STATE, board(['Ana'], { players: [{ id: { $gt: 1 }, name: 'Ana' }] }), 'an id that is an object');
    await bad(STATE, board(['Ana'], { players: [{ id: 'x', name: 'A'.repeat(201) }] }), 'a 201-character name');
    await bad(STATE, board(['Ana'], { gameHistory: { ts: 'x' } }), 'a history that is an object');
    await bad(STATE, board(['Ana'], { gameHistory: [{ ts: 'x', winnerIds: { a: 1 } }] }), "a game's winnerIds an object");
    await bad(STATE, board(['Ana'], { playerWins: { a: 'many' } }), 'wins that are words');
    await bad(STATE, board(['Ana'], { teamWins: [] }), 'team wins a list');
    await bad(STATE, board(['Ana'], { queue: 'Ana' }), 'a queue that is text');
    await bad(ADDED, JSON.stringify({ Ana: 5 }), 'a day that is a number');
    await bad(ADDED, JSON.stringify(['Ana']), 'a list of names');
    // (a manager's device isn't held to it: the server stores any JSON for them, as before)
    expectStatus(await write(w.manager, w.spaceId, [{ key: STATE, baseVersion: 0, value: { racks: 3 } }]), 200, 'a manager');
  });

  it(`no bigger than ${MAX_STARTER_STATE_BYTES} bytes from a game starter (a night's is tens of KB): 413 - a manager's goes up to the usual 1.5 MB`, async () => {
    const w = await startersWorld();
    const many = Array.from({ length: 9000 }, (_, i) => `Player number ${i} with a long name`);
    const big = board(many);
    assert.ok(JSON.stringify(big).length > MAX_STARTER_STATE_BYTES && JSON.stringify(big).length < 1_400_000);
    const r = await write(w.starter, w.spaceId, [{ key: STATE, baseVersion: 0, value: big }]);
    expectStatus(r, 413);
    assert.equal(r.json.error, 'payload_too_large');
    assert.equal(r.json.field, 'ops[0].value');
    expectStatus(await write(w.manager, w.spaceId, [{ key: STATE, baseVersion: 0, value: big }]), 200, 'a manager');
    const huge = JSON.stringify(Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`A player called ${i}`, '2026-12-09T20:00:00.000Z'])));
    expectStatus(await write(w.starter, w.spaceId, [{ key: ADDED, baseVersion: 0, value: huge }]), 413, 'the days players were added');
  });

  it("never deletes the board; may delete an older big board's parts, never write one", async () => {
    const w = await startersWorld();
    expectStatus(await write(w.owner, w.spaceId, [{ key: STATE, baseVersion: 0, value: board(['Ana']) }]), 200);
    expectStatus(await write(w.starter, w.spaceId, [{ key: STATE, baseVersion: 1, delete: true }]), 403, 'delete the board');
    const part = `${STATE}:part:abcdefgh12:0`;
    expectStatus(await write(w.owner, w.spaceId, [{ key: part, baseVersion: 0, value: 'xyz' }]), 200, 'a part, by the owner');
    expectStatus(await write(w.starter, w.spaceId, [{ key: part, baseVersion: 0, value: 'abc' }]), 403, 'write a part');
    expectStatus(await write(w.starter, w.spaceId, [{ key: part, baseVersion: 1, delete: true }]), 200, 'delete an old part');
    expectStatus(await write(w.starter, w.spaceId, [{ key: 'idb:pmc-big:playerStats:part:abcdefgh12:0', baseVersion: 0, delete: true }]), 403, "another document's part");
  });

  it('the write checks the role again in its own SQL: a manager made a game starter while the batch was on its way lands nothing of theirs', async () => {
    const w = await startersWorld();
    const ops = [{ key: 'idb:pmc-big:playerStats', baseVersion: 0, text: '{}', bytes: 2 }];
    const actor = { userId: w.starter.user.id, siteManager: false };
    const base = { spaceId: w.spaceId, actor, now: h.now, quotaBytes: h.config.spaceQuotaBytes, totalBytes: h.config.spacesTotalBytes };
    assert.equal((await writeDocs(h.db, { ...base, ops })).kind, 'gone');
    const text = JSON.stringify(board(['Ana']));
    assert.equal((await writeDocs(h.db, { ...base, ops: [{ key: STATE, baseVersion: 0, text, bytes: text.length }] })).kind, 'ok', 'the board is theirs');
  });
});

describe('🎱 naming a game starter: the owner hears of a manager doing it', () => {
  beforeEach(() => {
    h = spaceHarness();
  });

  const notices = (w: World) => h.outbox.messages.filter((m) => m.kind === 'starter-named' && m.to === w.owner.user.email);

  it('a manager invites one, makes a player one, lets someone in as one: an email to the owner each time - the Club № and the role, no names', async () => {
    const w = await world(h);
    const serial = (await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.serial;
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/invites`, { email: 'sock.puppet@example.com', role: 'starter' }), 202, 'an invitation as a game starter');
    await h.settle();
    assert.equal(notices(w).length, 1);
    const m = notices(w)[0]!;
    assert.match(m.subject, /game starter/);
    assert.ok(m.text.includes(`№ ${serial}`), m.text);
    assert.equal(m.link, 'https://poolmastercounter.com/manage');
    for (const typed of [SPACE_NAME, 'Manny', 'Pat', 'sock.puppet', w.manager.user.email]) assert.equal(m.text.includes(typed) || m.html.includes(typed), false, `"${typed}" in the email`);

    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' }), 200, 'a player made one');
    await h.settle();
    assert.equal(notices(w).length, 2);

    const asker = await person(h, undefined, 'Ash Asker');
    const request = await legacyJoinRequest(h, w.spaceId, asker.user.id);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/requests/${request}/approve`, { role: 'starter' }), 200, 'let in as one');
    assert.equal(await roleIn(h, w.spaceId, asker.user.id), 'starter');
    await h.settle();
    assert.equal(notices(w).length, 3);
    // (an invitation as a player, a starter made a player again: nothing)
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/invites`, { email: 'friend@example.com' }), 202);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'player' }), 200);
    await h.settle();
    assert.equal(notices(w).length, 3);
  });

  it('the owner or a super manager naming one sends nothing', async () => {
    const w = await world(h);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/invites`, { email: 'helper@example.com', role: 'starter' }), 202);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' }), 200);
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'player' }), 200);
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' }), 200);
    await h.settle();
    assert.equal(h.outbox.messages.filter((m) => m.kind === 'starter-named').length, 0);
  });

  it('at most 20 a day per Club - past that the change is made, without an email', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { starterNoticeSpace: { limit: 1, windowMs: 24 * 60 * 60 * 1000 } } });
    const w = await world(h);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' }), 200);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'player' }), 200);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/members/${w.player.user.id}/role`, { role: 'starter' }), 200);
    await h.settle();
    assert.equal(notices(w).length, 1);
    assert.equal(await roleIn(h, w.spaceId, w.player.user.id), 'starter');
  });
});
