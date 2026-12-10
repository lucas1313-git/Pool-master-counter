// 🎱 Virtual tables (2026-12-09, the owner: "if 2 players start a game in the same club, they should not be able to use
// the same players, they will get a virtual new pool table, so clubs could have multiple tables but not share active
// players"), the board's owner (the signed-in night test's C1.1: two tables and two managers collided on one live
// board), the same rack scored twice (C1.2) and a game's balls left sent after it (C4):
//   * each device playing for a Club gets its own table - the lowest number free -, the same one again while it's live;
//   * a player Playing at one table can't be made Playing at another; Standby players are free; benched, the table's
//     night over (🌙 End night, 5 a.m. where it's played, a manager's Close), a manager's Free, or 30 minutes without a
//     rack frees them;
//   * a game with a player who was Playing at another table when it was played is refused (409 player_at_other_table) -
//     as of when it was played;
//   * "Take over from Gus?" - the old board's next sync answers not_scorer; who runs tables, who only watches;
//   * the same race and rack, or the same players in the session within 5 s, from another device: 409 duplicate;
//   * POST .../games/:id/update: balls left and skunk only, the recorder or an admin, on the game's pool day.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { Client, Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, nextTs } from './club-helpers.ts';
import { expectStatus, joinVia, person, spaceHarness, world, type Person, type World } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness({ rateLimits: { clubGameUser: { limit: 100_000, windowMs: 60_000 }, clubGameIp: { limit: 100_000, windowMs: 60_000 } } });
  nextTs(Date.UTC(2026, 11, 6, 6, 0));
});
afterEach(() => {
  h.close();
});

const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const DEV_A = 'deviceAAAA01';
const DEV_B = 'deviceBBBB02';
const DEV_C = 'deviceCCCC03';
const DEV_D = 'deviceDDDD04';

interface TablesWorld extends World {
  starter: Person;
  ann: string;
  bo: string;
  cy: string;
  di: string;
}

/** world() with a 🎱 game starter ("Gus Starter" - his scoreboard name is "Gus") and four players on the roster. */
async function tablesWorld(): Promise<TablesWorld> {
  const w = await world(h);
  const starter = await person(h, undefined, 'Gus Starter');
  await joinVia(w.owner.client, starter.client, w.spaceId, w.inviteCode);
  expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${starter.user.id}/role`, { role: 'starter' }), 200, 'make a game starter');
  const [ann, bo, cy, di] = [await addPlayer(w.owner.client, w.spaceId, 'Ann'), await addPlayer(w.owner.client, w.spaceId, 'Bo'), await addPlayer(w.owner.client, w.spaceId, 'Cy'), await addPlayer(w.owner.client, w.spaceId, 'Di')];
  return { ...w, starter, ann, bo, cy, di };
}

async function open(by: Client, w: World, device: string, status = 201): Promise<any> {
  const r = await by.post(`/spaces/${w.spaceId}/tables`, { device, timeZone: 'UTC', kind: 'tablet' });
  expectStatus(r, status, `open a table on ${device}`);
  return r.json.table;
}
function seat(by: Client, w: World, table: any, device: string, playerIds: string[]) {
  return by.post(`/spaces/${w.spaceId}/tables/${table.id}/seats`, { device, playerIds });
}
function game(by: Client, w: World, body: Record<string, unknown>) {
  return by.post(`/spaces/${w.spaceId}/games`, { gameType: '8ball', unit: 'rack', target: 1, ts: iso(h.now), ...body });
}
async function events(by: Client, spaceId: string, type: string): Promise<any[]> {
  const r = await by.get(`/spaces/${spaceId}/events?limit=100`);
  expectStatus(r, 200, 'events');
  return r.json.events.filter((e: any) => e.type === type);
}

describe('tables: each board its own', () => {
  it('a device gets the lowest number free, the same table again while it is live, and players only watch', async () => {
    const w = await tablesWorld();
    const t1 = await open(w.owner.client, w, DEV_A);
    assert.equal(t1.number, 1);
    assert.equal(t1.mine, true);
    assert.equal(t1.device, 'tablet');
    assert.equal(t1.day, '2026-12-06');
    const again = await open(w.owner.client, w, DEV_A, 200);
    assert.equal(again.id, t1.id, 'the same table while it is live');
    const t2 = await open(w.manager.client, w, DEV_B);
    const t3 = await open(w.starter.client, w, DEV_C);
    assert.deepEqual([t2.number, t3.number], [2, 3]);
    // (who runs tables: owners, managers and game starters - players watch, others don't see the Club)
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/tables`, { device: DEV_D }), 403, 'a player');
    expectStatus(await w.outsider.client.post(`/spaces/${w.spaceId}/tables`, { device: DEV_D }), 404, 'an outsider');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/tables`, { device: 'short' }), 400, 'a bad device id');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/tables`, { device: DEV_D, owner: true }), 400, 'an unexpected field');
    // Table 2 ends: the next board gets 2 again - the lowest free
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/tables/${t2.id}/end`, { device: DEV_B }), 200, 'end night on table 2');
    const t2b = await open(w.owner.client, w, DEV_D);
    assert.equal(t2b.number, 2);
    // the list: Table 1 first, who scores each (for those who run tables - never for players)
    const list = await w.starter.client.get(`/spaces/${w.spaceId}/tables?device=${DEV_C}`);
    expectStatus(list, 200, 'list');
    assert.deepEqual(list.json.tables.map((t: any) => t.number), [1, 2, 3]);
    assert.equal(list.json.tables[2].mine, true);
    assert.equal(list.json.tables[0].mine, false);
    assert.equal(list.json.tables[0].scorer.userId, w.owner.user.id);
    assert.equal(list.json.tables[0].scorer.name, 'Olive Owner');
    const seen = await w.player.client.get(`/spaces/${w.spaceId}/tables`);
    expectStatus(seen, 200, 'a player reads the list');
    assert.equal(seen.json.tables[0].scorer, null, "a player doesn't read who scores");
    expectStatus(await w.outsider.client.get(`/spaces/${w.spaceId}/tables`), 404, 'an outsider');
  });

  it('a player Playing at one table is refused at another; Standby players are free; benched, they go', async () => {
    const w = await tablesWorld();
    const t1 = await open(w.starter.client, w, DEV_A);
    const t2 = await open(w.manager.client, w, DEV_B);
    const r1 = await seat(w.starter.client, w, t1, DEV_A, [w.ann, w.bo]);
    expectStatus(r1, 200, 'seat Ann and Bo at Table 1');
    assert.deepEqual(r1.json.table.players.map((p: any) => p.name).sort(), ['Ann', 'Bo']);
    const refused = await seat(w.manager.client, w, t2, DEV_B, [w.ann, w.cy]);
    expectStatus(refused, 409, 'Ann at Table 2');
    assert.equal(refused.json.error, 'player_at_other_table');
    assert.equal(refused.json.players.length, 1);
    assert.equal(refused.json.players[0].playerId, w.ann);
    assert.equal(refused.json.players[0].name, 'Ann');
    assert.equal(refused.json.players[0].table.number, 1);
    assert.equal(refused.json.players[0].table.device, 'tablet');
    assert.equal(refused.json.players[0].table.scorer.name, 'Gus Starter');
    // (nothing changed: Cy isn't seated either)
    const list = await w.manager.client.get(`/spaces/${w.spaceId}/tables`);
    assert.deepEqual(list.json.tables[1].players, []);
    // Cy and Di - Standby at Table 1 - are free
    expectStatus(await seat(w.manager.client, w, t2, DEV_B, [w.cy, w.di]), 200, 'Cy and Di at Table 2');
    // Ann benched at Table 1: free for Table 2
    expectStatus(await seat(w.starter.client, w, t1, DEV_A, [w.bo]), 200, 'Ann benched');
    expectStatus(await seat(w.manager.client, w, t2, DEV_B, [w.cy, w.di, w.ann]), 200, 'Ann at Table 2 now');
    // ...and Table 1 can't have her back
    expectStatus(await seat(w.starter.client, w, t1, DEV_A, [w.bo, w.ann]), 409, 'Ann back at Table 1');
    // a player not on the roster, an id that isn't one, another device's seats
    expectStatus(await seat(w.starter.client, w, t1, DEV_A, ['00000000-0000-4000-8000-000000000000']), 400, 'not on the roster');
    expectStatus(await seat(w.starter.client, w, t1, DEV_A, ['x']), 400, 'not an id');
    const other = await seat(w.starter.client, w, t2, DEV_A, [w.bo]);
    expectStatus(other, 409, "another device's table");
    assert.equal(other.json.error, 'not_scorer');
    expectStatus(await seat(w.player.client, w, t1, DEV_A, []), 403, 'a player');
  });

  it('30 minutes without a rack frees a table\'s players; a rack keeps them', async () => {
    const w = await tablesWorld();
    const t1 = await open(w.owner.client, w, DEV_A);
    const t2 = await open(w.manager.client, w, DEV_B);
    expectStatus(await seat(w.owner.client, w, t1, DEV_A, [w.ann, w.bo]), 200, 'seat at Table 1');
    h.advance(20 * MIN);
    expectStatus(await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], tableId: t1.id, clientId: `${DEV_A}:${iso(h.now)}` }), 201, 'a rack at Table 1');
    h.advance(20 * MIN);
    expectStatus(await seat(w.manager.client, w, t2, DEV_B, [w.ann]), 409, '20 minutes after the rack: still held');
    h.advance(11 * MIN);
    expectStatus(await seat(w.manager.client, w, t2, DEV_B, [w.ann]), 200, '31 minutes after the rack: free');
    // Table 1's next rack with Ann is refused (she's at Table 2 now), and doesn't bring her old seat back
    const back = await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], tableId: t1.id, clientId: `${DEV_A}:${iso(h.now)}` });
    expectStatus(back, 409, 'Ann at Table 1 again');
    assert.equal(back.json.error, 'player_at_other_table');
    const list = await w.owner.client.get(`/spaces/${w.spaceId}/tables`);
    assert.deepEqual(list.json.tables[0].players, [], 'Table 1 holds nobody (its last rack was 31 minutes ago)');
    assert.deepEqual(list.json.tables[1].players.map((p: any) => p.name), ['Ann']);
  });

  it('a game is checked against who was where when it was played - a late game from the outbox is not refused for a move since', async () => {
    const w = await tablesWorld();
    const t1 = await open(w.owner.client, w, DEV_A);
    const t2 = await open(w.manager.client, w, DEV_B);
    const before = h.now;
    h.advance(2 * MIN);
    expectStatus(await seat(w.owner.client, w, t1, DEV_A, [w.ann, w.bo]), 200, 'Ann and Bo at Table 1');
    h.advance(MIN);
    // Table 2's game with Ann now: refused
    const now = await game(w.manager.client, w, { winners: [w.ann], losers: [w.cy], tableId: t2.id, ts: iso(h.now) });
    expectStatus(now, 409, 'Ann at Table 2 while Playing at Table 1');
    assert.equal(now.json.players[0].table.number, 1);
    // Table 2's game played before she sat at Table 1 - sent late: in
    expectStatus(await game(w.manager.client, w, { winners: [w.ann], losers: [w.cy], tableId: t2.id, ts: iso(before + MIN) }), 201, 'played before she was seated');
    // Ann moves to Table 2; Table 1's game played while she was there, sent late: in
    const atOne = h.now - 30_000;
    expectStatus(await seat(w.owner.client, w, t1, DEV_A, [w.bo]), 200, 'Ann benched at Table 1');
    h.advance(MIN);
    expectStatus(await seat(w.manager.client, w, t2, DEV_B, [w.ann, w.cy]), 200, 'Ann at Table 2');
    h.advance(MIN);
    const late = await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], tableId: t1.id, ts: iso(atOne) });
    expectStatus(late, 201, 'played at Table 1 while she was there');
    assert.equal(late.json.game.tableId, t1.id, 'games carry their table');
    // a game without a table isn't checked; a table of another Club isn't one
    expectStatus(await game(w.owner.client, w, { winners: [w.ann], losers: [w.di] }), 201, 'no table');
    const bad = await game(w.owner.client, w, { winners: [w.bo], losers: [w.di], tableId: '00000000-0000-4000-8000-000000000000' });
    expectStatus(bad, 400, 'no such table');
    assert.equal(bad.json.field, 'tableId');
    // the games API shows the table
    const listed = await w.owner.client.get(`/spaces/${w.spaceId}/games?limit=10`);
    assert.ok(listed.json.games.some((g: any) => g.tableId === t2.id));
    await assertRatingsReplay(h, 'tables');
  });
});

describe('tables: the board\'s owner', () => {
  it('"Take over from Gus?": the new device scores, the old one hears not_scorer, the Activity says it', async () => {
    const w = await tablesWorld();
    const t1 = await open(w.starter.client, w, DEV_A);
    expectStatus(await seat(w.starter.client, w, t1, DEV_A, [w.ann, w.bo]), 200, 'Gus seats them');
    const took = await w.manager.client.post(`/spaces/${w.spaceId}/tables/${t1.id}/take-over`, { device: DEV_B, kind: 'phone' });
    expectStatus(took, 200, 'take over');
    assert.equal(took.json.table.mine, true);
    assert.equal(took.json.table.scorer.userId, w.manager.user.id);
    assert.equal(took.json.table.device, 'phone');
    assert.deepEqual(took.json.table.players.map((p: any) => p.name).sort(), ['Ann', 'Bo'], 'its players stay seated');
    const gus = await seat(w.starter.client, w, t1, DEV_A, [w.ann, w.bo]);
    expectStatus(gus, 409, "Gus's next sync");
    assert.equal(gus.json.error, 'not_scorer');
    assert.equal(gus.json.ended, false);
    assert.equal(gus.json.table.scorer.userId, w.manager.user.id);
    expectStatus(await seat(w.manager.client, w, t1, DEV_B, [w.ann, w.bo]), 200, 'the new scorer syncs');
    // Gus's device opening a table again gets a new one (Table 1 isn't his any more)
    const t2 = await open(w.starter.client, w, DEV_A);
    assert.equal(t2.number, 2);
    // taking over from his own new table ends it ('moved' - one board, one table)
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/tables/${t1.id}/take-over`, { device: DEV_A }), 200, 'Gus takes Table 1 back');
    const list = await w.owner.client.get(`/spaces/${w.spaceId}/tables`);
    assert.deepEqual(list.json.tables.map((t: any) => t.number), [1]);
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/tables/${t1.id}/take-over`, { device: DEV_C }), 403, 'a player');
    const ev = await events(w.owner.client, w.spaceId, 'table_taken_over');
    assert.equal(ev.length, 2);
    assert.equal(ev[0].info.tableNumber, 1);
    assert.equal(ev[0].detail, `table:${t1.id}`);
    const filtered = await w.owner.client.get(`/spaces/${w.spaceId}/events?kind=tables`);
    expectStatus(filtered, 200, 'the tables filter');
    assert.equal(filtered.json.events.length, 2);
  });

  it('🌙 End night on its board, a manager\'s Close, a manager\'s Free - and nobody else', async () => {
    const w = await tablesWorld();
    const t1 = await open(w.starter.client, w, DEV_A);
    const t2 = await open(w.owner.client, w, DEV_B);
    expectStatus(await seat(w.starter.client, w, t1, DEV_A, [w.ann, w.bo]), 200, 'seat at Table 1');
    expectStatus(await seat(w.owner.client, w, t2, DEV_B, [w.cy, w.di]), 200, 'seat at Table 2');
    // a game starter can't end someone else's table, a player nobody's
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/tables/${t2.id}/end`, { device: DEV_A }), 403, "a starter, another board's table");
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/tables/${t1.id}/end`, {}), 403, 'a player');
    // a manager frees Cy at Table 2: Table 1 may seat her
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/tables/${t2.id}/players/${w.cy}/free`, {}), 403, 'a starter frees nobody');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/tables/${t2.id}/players/${w.cy}/free`, {}), 200, 'Free this player');
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/tables/${t2.id}/players/${w.cy}/free`, {}), 404, 'freed already');
    expectStatus(await seat(w.starter.client, w, t1, DEV_A, [w.ann, w.bo, w.cy]), 200, 'Cy at Table 1');
    // Gus's 🌙 End night: Table 1 ends, Ann, Bo and Cy are free
    const ended = await w.starter.client.post(`/spaces/${w.spaceId}/tables/${t1.id}/end`, { device: DEV_A });
    expectStatus(ended, 200, 'end night');
    assert.equal(ended.json.table.endReason, 'night');
    expectStatus(await seat(w.owner.client, w, t2, DEV_B, [w.di, w.ann]), 200, 'Ann at Table 2');
    // a manager closes Table 2
    const closed = await w.manager.client.post(`/spaces/${w.spaceId}/tables/${t2.id}/end`, {});
    expectStatus(closed, 200, 'Close this table');
    assert.equal(closed.json.table.endReason, 'closed');
    const list = await w.owner.client.get(`/spaces/${w.spaceId}/tables`);
    assert.deepEqual(list.json.tables, []);
    const gone = await seat(w.owner.client, w, t2, DEV_B, [w.di]);
    expectStatus(gone, 409, 'a closed table');
    assert.equal(gone.json.ended, true);
    assert.equal((await events(w.owner.client, w.spaceId, 'table_closed')).length, 1);
    const freed = await events(w.owner.client, w.spaceId, 'table_player_freed');
    assert.equal(freed.length, 1);
    assert.equal(freed[0].info.playerName, 'Cy');
    assert.equal(freed[0].info.tableNumber, 2);
  });

  it('a table ends with its pool day - 5 a.m. where it is played - and its number is free again', async () => {
    const w = await tablesWorld();
    const t1 = await open(w.owner.client, w, DEV_A);
    expectStatus(await seat(w.owner.client, w, t1, DEV_A, [w.ann, w.bo]), 200, 'seat');
    h.advance(16 * 60 * MIN + MIN); // 12:00 UTC -> 04:01 the next day: still the same pool day
    let list = await w.owner.client.get(`/spaces/${w.spaceId}/tables`);
    assert.equal(list.json.tables.length, 1);
    h.advance(60 * MIN); // 05:01: a new pool day
    list = await w.owner.client.get(`/spaces/${w.spaceId}/tables`);
    assert.deepEqual(list.json.tables, []);
    const row = await h.db.prepare('SELECT end_reason FROM club_tables WHERE id = ?1').bind(t1.id).first<{ end_reason: string }>();
    assert.equal(row?.end_reason, 'day');
    const next = await open(w.manager.client, w, DEV_B);
    assert.equal(next.number, 1);
    assert.equal(next.day, '2026-12-07');
    expectStatus(await seat(w.manager.client, w, next, DEV_B, [w.ann]), 200, 'Ann is free the next night');
  });
});

describe("each table's board", () => {
  it("a game starter writes Table 2's board (poolMasterCounter.state.v2.t2) as he writes the scoreboard - checked the same way", async () => {
    const w = await tablesWorld();
    const board = (extra: Record<string, unknown> = {}) =>
      JSON.stringify({ players: [{ id: 'p1', name: 'Ann', playing: true }], playerWins: {}, currentGame: { gameType: '8ball' }, gameHistory: [], ...extra });
    const write = (key: string, value: string) => w.starter.client.post(`/spaces/${w.spaceId}/docs/write`, { ops: [{ key, baseVersion: 0, value }] });
    expectStatus(await write('poolMasterCounter.state.v2.t2', board()), 200, "Table 2's board");
    expectStatus(await write('poolMasterCounter.state.v2.t50', board()), 200, "Table 50's board");
    expectStatus(await write('poolMasterCounter.state.v2.t51', board()), 403, 'no Table 51');
    expectStatus(await write('poolMasterCounter.state.v2.t1', board()), 403, "Table 1's board is the scoreboard's own");
    expectStatus(await write('poolMasterCounter.state.v2.t3', board({ players: 'nobody' })), 400, 'not a board');
  });
});

describe('the same rack scored twice (C1.2)', () => {
  it('the same race and rack from another device is a duplicate, with the stored game\'s id; the same device\'s is not', async () => {
    const w = await tablesWorld();
    const first = await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], raceId: 'race-1', rackNo: 3, clientId: `${DEV_A}:${iso(h.now)}` });
    expectStatus(first, 201, 'rack 3 on device A');
    assert.equal(first.json.game.rackNo, 3);
    h.advance(20_000);
    const second = await game(w.manager.client, w, { winners: [w.ann], losers: [w.bo], raceId: 'race-1', rackNo: 3, clientId: `${DEV_B}:${iso(h.now)}` });
    expectStatus(second, 409, 'rack 3 on device B');
    assert.equal(second.json.error, 'duplicate');
    assert.equal(second.json.gameId, first.json.game.id);
    // another winner of the same rack: still the same rack
    expectStatus(await game(w.manager.client, w, { winners: [w.bo], losers: [w.ann], raceId: 'race-1', rackNo: 3, clientId: `${DEV_B}:x${h.now}` }), 409, 'the other winner');
    // the same race and rack number with other players: another rack (two tables still on one board) - stored
    expectStatus(await game(w.manager.client, w, { winners: [w.cy], losers: [w.di], raceId: 'race-1', rackNo: 3, clientId: `${DEV_B}:z${h.now}` }), 201, 'other players');
    // device A's own next rack 3 (its undo's take-back went first) - and rack 4 from B
    const voided = await w.owner.client.post(`/spaces/${w.spaceId}/games/${first.json.game.id}/void`, { reason: 'board:undo' });
    expectStatus(voided, 200, 'undo rack 3');
    expectStatus(await game(w.manager.client, w, { winners: [w.bo], losers: [w.ann], raceId: 'race-1', rackNo: 3, clientId: `${DEV_B}:y${h.now}` }), 201, 'rack 3 again once the first was taken back');
    h.advance(10_000); // (more than 5 s after B's rack 3: the same players, but another rack)
    expectStatus(await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], raceId: 'race-1', rackNo: 4, clientId: `${DEV_A}:${iso(h.now)}` }), 201, 'rack 4');
    h.advance(10_000);
    expectStatus(await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], raceId: 'race-1', rackNo: 4, clientId: `${DEV_A}:${iso(h.now)}` }), 201, "the same device's own rack 4 again");
    await assertRatingsReplay(h, 'duplicates');
  });

  it('the same players in the same session within 5 seconds, from another device, is a duplicate', async () => {
    const w = await tablesWorld();
    const t = h.now - 10 * MIN;
    const first = await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], ts: iso(t), clientId: `${DEV_A}:a`, day: '2026-12-06' });
    expectStatus(first, 201, 'device A');
    const dup = await game(w.starter.client, w, { winners: [w.bo], losers: [w.ann], ts: iso(t + 3000), clientId: `${DEV_C}:c`, day: '2026-12-06' });
    expectStatus(dup, 409, 'device C, 3 s later');
    assert.equal(dup.json.gameId, first.json.game.id);
    expectStatus(await game(w.starter.client, w, { winners: [w.ann], losers: [w.bo], ts: iso(t + 6000), clientId: `${DEV_C}:d`, day: '2026-12-06' }), 201, '6 s later: another rack');
    expectStatus(await game(w.starter.client, w, { winners: [w.ann], losers: [w.cy], ts: iso(t + 7000), clientId: `${DEV_C}:e`, day: '2026-12-06' }), 201, 'other players');
    expectStatus(await game(w.starter.client, w, { winners: [w.ann], losers: [w.bo], ts: iso(t + 8000), clientId: `${DEV_C}:f`, day: '2026-12-05' }), 201, 'another session');
    // (a game sent without a client id - a script, not a board - says no device: not checked)
    expectStatus(await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], ts: iso(t + 1000), day: '2026-12-06' }), 201, 'no client id');
    // the same clientId again is still the stored game (200), not a duplicate refusal
    const again = await game(w.owner.client, w, { winners: [w.ann], losers: [w.bo], ts: iso(t), clientId: `${DEV_A}:a`, day: '2026-12-06' });
    expectStatus(again, 200, 'the same clientId');
    assert.equal(again.json.duplicate, true);
  });
});

describe("a game's balls left and skunk, sent after it (C4)", () => {
  it('only those two fields, by its recorder or an admin, on its pool day; the ratings stay', async () => {
    const w = await tablesWorld();
    const g = await game(w.starter.client, w, { winners: [w.ann], losers: [w.bo], gameType: '9ball', clientId: `${DEV_C}:g1` });
    expectStatus(g, 201, 'a 9-ball rack');
    const id = g.json.game.id;
    const weight = g.json.game.weight;
    const ratings = JSON.stringify((await h.db.prepare('SELECT player_id, rating, games FROM player_ratings ORDER BY player_id').all()).results);
    const up = await w.starter.client.post(`/spaces/${w.spaceId}/games/${id}/update`, { ballsLeftOnTable: 5, skunk: true });
    expectStatus(up, 200, 'the recorder');
    assert.equal(up.json.game.ballsLeftOnTable, 5);
    assert.equal(up.json.game.skunk, true);
    assert.equal(up.json.game.weight, weight);
    assert.equal(JSON.stringify((await h.db.prepare('SELECT player_id, rating, games FROM player_ratings ORDER BY player_id').all()).results), ratings, 'ratings unchanged');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/games/${id}/update`, { ballsLeftOnTable: 10 }), 400, 'past the rack (9-ball: 9)');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/games/${id}/update`, { winners: [w.bo] }), 400, 'any other field');
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/games/${id}/update`, {}), 400, 'nothing to change');
    const cleared = await w.manager.client.post(`/spaces/${w.spaceId}/games/${id}/update`, { ballsLeftOnTable: null });
    expectStatus(cleared, 200, 'a manager');
    assert.equal(cleared.json.game.ballsLeftOnTable, null);
    assert.equal(cleared.json.game.skunk, true, 'skunk left as it was');
    expectStatus(await w.player.client.post(`/spaces/${w.spaceId}/games/${id}/update`, { skunk: false }), 403, 'a player');
    // another game starter's game: not his
    const g2 = await game(w.owner.client, w, { winners: [w.cy], losers: [w.di], clientId: `${DEV_A}:g2` });
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/games/${g2.json.game.id}/update`, { skunk: true }), 403, "someone else's game");
    // taken back: 409; a day later: no longer
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g2.json.game.id}/void`, { reason: 'board:undo' }), 200, 'undo');
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g2.json.game.id}/update`, { skunk: true }), 409, 'taken back');
    h.advance(26 * 60 * MIN);
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/games/${id}/update`, { ballsLeftOnTable: 2 }), 403, 'the next day');
    expectStatus(await w.outsider.client.post(`/spaces/${w.spaceId}/games/${id}/update`, { ballsLeftOnTable: 2 }), 404, 'an outsider');
    await assertRatingsReplay(h, 'balls left');
  });
});
