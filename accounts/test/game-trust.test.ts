// Games a Club can trust (2026-12-09, the signed-in night test: a cheating manager, "Raf", inflated ratings with
// back-dated games and a fake backup import and took back a rival's real losses; a game starter's take-backs never
// reached the Club) - the owner's fixes A2, A3, A4, A10 part 4, A12.3 and A14.2, and the server base of D4:
//   * a game dated before its Club existed, or more than 10 minutes ahead, is refused;
//   * ⏳ held for the owner: a game sent more than 12 hours late ('late'), a member's 61st of the hour ('burst'), a backup
//     merged into a counted Club by anyone but its owner - or the owner's second that day ('import'); counted for
//     nothing until the owner counts them;
//   * a take-back says why and in what role, stays listed, and the owner can put it back - ratings exactly as before;
//   * a manager or a game starter takes back his own games of the day; the rest waits as a request;
//   * a bulk take-back; what a real game can hold; "Changes to my record".
// After every step that moves ratings, the stored ratings are what replaying the counted games gives.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { parseImportBatch } from '../src/club-import.ts';
import type { Client, Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, nextTs, recordGame, recordOk } from './club-helpers.ts';
import { count, expectStatus, joinVia, person, spaceHarness, world, type Person, type World } from './space-helpers.ts';

let h: Harness;
beforeEach(() => {
  h = spaceHarness({ rateLimits: { clubGameUser: { limit: 100_000, windowMs: 60_000 }, clubGameIp: { limit: 100_000, windowMs: 60_000 } } });
  // (each test's games from 6 a.m., a minute apart: six hours before the harness's now - never late; a test that moves
  // the clock gives its games their own times)
  nextTs(Date.UTC(2026, 11, 6, 6, 0));
});
afterEach(() => {
  h.close();
});

const MIN = 60_000;
const HOUR = 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();

interface TrustWorld extends World {
  starter: Person;
  a: string;
  b: string;
  c: string;
  d: string;
}

/** world() with a 🎱 game starter ("Stella Starter") and four players on the roster. */
async function trustWorld(): Promise<TrustWorld> {
  const w = await world(h);
  const starter = await person(h, undefined, 'Stella Starter');
  await joinVia(w.owner.client, starter.client, w.spaceId, w.inviteCode);
  expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/members/${starter.user.id}/role`, { role: 'starter' }), 200, 'make a game starter');
  const [a, b, c, d] = [await addPlayer(w.owner.client, w.spaceId, 'Ana'), await addPlayer(w.owner.client, w.spaceId, 'Bo'), await addPlayer(w.owner.client, w.spaceId, 'Cy'), await addPlayer(w.owner.client, w.spaceId, 'Di')];
  return { ...w, starter, a, b, c, d };
}

async function ratingsNow(): Promise<string> {
  const { results } = await h.db.prepare('SELECT player_id, rating, games FROM player_ratings ORDER BY player_id').all<{ player_id: string; rating: number; games: number }>();
  return JSON.stringify(results);
}
async function movesNow(): Promise<string> {
  const { results } = await h.db
    .prepare('SELECT game_id, player_id, rating_before, rating_after, games_before, delta FROM game_players WHERE counted = 1 ORDER BY game_id, player_id')
    .all();
  return JSON.stringify(results);
}
const ratingOf = async (id: string) => (await h.db.prepare('SELECT rating, games FROM player_ratings WHERE player_id = ?1').bind(id).first<{ rating: number; games: number }>()) ?? { rating: 400, games: 0 };
const clubCreated = async (spaceId: string) => (await h.db.prepare('SELECT created_at FROM spaces WHERE id = ?1').bind(spaceId).first<{ created_at: number }>())!.created_at;
async function events(by: Client, spaceId: string, type: string): Promise<any[]> {
  const r = await by.get(`/spaces/${spaceId}/events?limit=100`);
  expectStatus(r, 200, 'events');
  return r.json.events.filter((e: any) => e.type === type);
}

/** A backup staged by `by`: these games (as js/app.js keeps them), in one part. Its id. */
async function stagedBackup(by: Client, games: Array<{ ts: string; w: string[]; l: string[] }>): Promise<string> {
  const imp = await by.post('/imports', { label: 'Old phone', timeZone: 'America/Toronto' });
  expectStatus(imp, 201, 'start an import');
  const part = await by.post(`/imports/${imp.json.import.id}/batches`, {
    gameHistory: games.map((g) => ({ ts: g.ts, gameType: '8ball', gameLabel: '8-Ball', target: 1, unit: 'rack', winnerNames: g.w, opponentNames: g.l })),
  });
  expectStatus(part, 200, 'a part');
  return imp.json.import.id;
}
/** Merges an import into a Club, every imported player new. The answer. */
async function mergeAllNew(by: Client, importId: string, spaceId: string) {
  const s = await by.get(`/imports/${importId}`);
  expectStatus(s, 200, 'suggestions');
  return by.post(`/imports/${importId}/merge`, { spaceId, players: s.json.players.filter((p: any) => p.games > 0).map((p: any) => ({ key: p.key, new: true })) });
}

describe('📅 back-dated and future games (A2.1)', () => {
  it('a game dated before its Club existed is refused - for everyone; one more than 10 minutes ahead too, saying so', async () => {
    const w = await trustWorld();
    const created = await clubCreated(w.spaceId);
    for (const by of [w.manager.client, w.owner.client, w.admin.client]) {
      const r = await recordGame(by, w.spaceId, { ts: iso(created - MIN), winners: [w.a], losers: [w.b] });
      assert.equal(r.status, 400, JSON.stringify(r.json));
      assert.equal(r.json.field, 'ts');
      assert.match(r.json.message, /before its Club existed/);
    }
    const ahead = await recordGame(w.manager.client, w.spaceId, { ts: iso(h.now + 11 * MIN), winners: [w.a], losers: [w.b] });
    assert.equal(ahead.status, 400);
    assert.equal(ahead.json.field, 'ts');
    assert.match(ahead.json.message, /10 minutes/);
    expectStatus(await recordGame(w.manager.client, w.spaceId, { ts: iso(h.now + 9 * MIN), winners: [w.a], losers: [w.b] }), 201, '9 minutes ahead');
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM games WHERE space_id = ?1', w.spaceId), 1);
  });
});

describe('⏳ late games wait for the owner (A2.2)', () => {
  it("a manager's game sent 13 hours late is held: counted for nothing, off the Leaderboard and the players' lists, until the owner counts it", async () => {
    const w = await trustWorld();
    await recordOk(w.owner.client, w.spaceId, { winners: [w.c], losers: [w.d] });
    const before = await ratingsNow();
    const g = await recordOk(w.manager.client, w.spaceId, { ts: iso(h.now - 13 * HOUR), winners: [w.a], losers: [w.b] });
    assert.equal(g.held, 'late');
    assert.equal(g.counted, false);
    assert.equal(g.winners[0].ratingAfter, null);
    assert.equal(await ratingsNow(), before, 'no rating moved');
    // a player doesn't see it; whoever records games does
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/games/${g.id}`)).status, 404);
    assert.ok(!(await w.player.client.get(`/spaces/${w.spaceId}/games`)).json.games.some((x: any) => x.id === g.id));
    assert.ok((await w.manager.client.get(`/spaces/${w.spaceId}/games`)).json.games.some((x: any) => x.id === g.id));
    const lb = (await w.player.client.get(`/spaces/${w.spaceId}/leaderboard`)).json.players;
    assert.equal(lb.find((p: any) => p.playerId === w.a).games, 0, 'off the Leaderboard');
    // ⏳ the owner's list; nobody else's
    const held = await w.owner.client.get(`/spaces/${w.spaceId}/held-games`);
    expectStatus(held, 200);
    assert.deepEqual(held.json.late.map((x: any) => [x.id, x.held, x.recordedBy.name]), [[g.id, 'late', 'Manny Manager']]);
    assert.equal((await w.manager.client.get(`/spaces/${w.spaceId}/held-games`)).status, 403);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/held-games`)).status, 403);
    assert.equal((await w.outsider.client.get(`/spaces/${w.spaceId}/held-games`)).status, 404);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/held-games/count`, { gameIds: [g.id] })).status, 403);
    // Count them: now it counts, and only now do ratings move
    const counted = await w.owner.client.post(`/spaces/${w.spaceId}/held-games/count`, { gameIds: [g.id] });
    expectStatus(counted, 200);
    assert.equal(counted.json.counted, 1);
    assert.notEqual(await ratingsNow(), before);
    assert.equal((await ratingOf(w.a)).games, 1);
    const after = (await w.player.client.get(`/spaces/${w.spaceId}/games/${g.id}`)).json.game;
    assert.deepEqual([after.held, after.counted], [null, true]);
    assert.equal((await events(w.owner.client, w.spaceId, 'held_games_counted'))[0].detail, 'games:1');
    await assertRatingsReplay(h, 'counted');
  });

  it("the owner's and a super manager's own late games count at once - and anyone's sent within 12 hours", async () => {
    const w = await trustWorld();
    assert.equal((await recordOk(w.owner.client, w.spaceId, { ts: iso(h.now - 20 * HOUR), winners: [w.a], losers: [w.b] })).held, null);
    assert.equal((await recordOk(w.admin.client, w.spaceId, { ts: iso(h.now - 21 * HOUR), winners: [w.a], losers: [w.b] })).held, null);
    assert.equal((await recordOk(w.manager.client, w.spaceId, { ts: iso(h.now - 11 * HOUR), winners: [w.a], losers: [w.b] })).held, null);
    assert.equal((await ratingOf(w.a)).games, 3);
    await assertRatingsReplay(h, 'counted at once');
  });

  it('“Take them back”: voided with the reason held:late, on nobody\'s record', async () => {
    const w = await trustWorld();
    const g = await recordOk(w.manager.client, w.spaceId, { ts: iso(h.now - 14 * HOUR), winners: [w.a], losers: [w.b] });
    const back = await w.owner.client.post(`/spaces/${w.spaceId}/held-games/take-back`, { gameIds: [g.id] });
    expectStatus(back, 200);
    assert.equal(back.json.takenBack, 1);
    const voided = (await w.owner.client.get(`/spaces/${w.spaceId}/games?voided=1`)).json.games.find((x: any) => x.id === g.id);
    assert.deepEqual([voided.voided, voided.voidReason, voided.voidRole, voided.voidedBy.name], [true, 'held:late', 'owner', 'Olive Owner']);
    // (no take-back line: it never counted - the line saying it was sent with an earlier date stays: 2026-12-09, D4)
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM record_changes WHERE kind = 'voided'"), 0);
    assert.deepEqual((await w.owner.client.get(`/spaces/${w.spaceId}/held-games`)).json.late, []);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}`)).json.space.gameCount, 0);
  });
});

describe('🚀 a burst: at most 60 games an hour from one member (A10.4)', () => {
  it("the next ones wait for the owner - the owner's own too; a super manager's never; 🚩 held_games says how many", async () => {
    const w = await trustWorld();
    for (let i = 0; i < 60; i++) assert.equal((await recordOk(w.owner.client, w.spaceId, { winners: [w.a], losers: [w.b] })).held, null, `game ${i + 1}`);
    const sixtyFirst = await recordOk(w.owner.client, w.spaceId, { winners: [w.a], losers: [w.b] });
    assert.equal(sixtyFirst.held, 'burst');
    assert.equal(sixtyFirst.counted, false);
    for (let i = 0; i < 61; i++) assert.equal((await recordOk(w.admin.client, w.spaceId, { winners: [w.c], losers: [w.d] })).held, null);
    const flags = (await w.admin.client.get('/admin/spaces?deleted=none')).json.spaces.find((s: any) => s.id === w.spaceId);
    assert.ok(flags.flags.includes('held_games'));
    const d = flags.flagDetails.held_games;
    assert.deepEqual([d.count, d.late, d.burst, d.import, d.group, d.people], [1, 0, 1, 0, 'recorded', [{ userId: w.owner.user.id, name: 'Olive Owner', count: 1 }]]);
    assert.deepEqual((await w.owner.client.get(`/spaces/${w.spaceId}/held-games`)).json.late.map((x: any) => x.held), ['burst']);
    // an hour later, the owner's games count again
    h.advance(HOUR + MIN);
    assert.equal((await recordOk(w.owner.client, w.spaceId, { ts: iso(h.now - MIN), winners: [w.a], losers: [w.b] })).held, null);
    await assertRatingsReplay(h, 'a burst');
  });
});

describe('📦 backups merged into a counted Club (A2.3, A10.4)', () => {
  it("a manager's: held under “Imports to approve” (who, dates, how many); games after the upload dropped; each new player in the Activity; 🚩 back-dated; ratings move once the owner counts them", async () => {
    const w = await trustWorld();
    const created = await clubCreated(w.spaceId);
    const id = await stagedBackup(w.manager.client, [
      { ts: iso(created - 20 * 24 * HOUR), w: ['Xa'], l: ['Yo'] },
      { ts: iso(h.now - 3 * 24 * HOUR), w: ['Yo'], l: ['Xa'] },
      { ts: iso(h.now - 2 * 24 * HOUR), w: ['Xa'], l: ['Zed'] },
    ]);
    // a game played after the upload began - a part sent an hour later: "from the future" of the backup
    h.advance(HOUR);
    expectStatus(await w.manager.client.post(`/imports/${id}/batches`, { gameHistory: [{ ts: iso(h.now - 10 * MIN), gameType: '8ball', winnerNames: ['Zed'], opponentNames: ['Yo'] }] }), 200);
    const r = await mergeAllNew(w.manager.client, id, w.spaceId);
    expectStatus(r, 200, 'merge');
    assert.deepEqual([r.json.gamesAdded, r.json.gamesAfterUpload, r.json.heldForOwner, r.json.playersNew], [3, 1, true, 3]);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM games WHERE held = 'import' AND counted = 0"), 3);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM player_ratings WHERE games > 0"), 0, 'nobody rated yet');
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM space_events WHERE type = 'club_player_added' AND detail = 'import'"), 3);
    const held = (await w.owner.client.get(`/spaces/${w.spaceId}/held-games`)).json.imports;
    assert.equal(held.length, 1);
    assert.deepEqual([held[0].importId, held[0].uploadedBy.name, held[0].games, held[0].firstPlayedAt, held[0].lastPlayedAt], [id, 'Manny Manager', 3, created - 20 * 24 * HOUR, h.now - HOUR - 2 * 24 * HOUR]);
    // 🚩 games dated before the Club existed, and who recorded them (a super manager's list - src/club-flags.ts)
    const listed = (await w.admin.client.get('/admin/spaces?deleted=none')).json.spaces.find((s: any) => s.id === w.spaceId);
    assert.ok(listed.flags.includes('backdated'));
    const manny = [{ userId: w.manager.user.id, name: 'Manny Manager', count: 1 }];
    assert.deepEqual([listed.flagDetails.backdated.count, listed.flagDetails.backdated.group, listed.flagDetails.backdated.people], [1, 'recorded', manny]);
    const held3 = listed.flagDetails.held_games;
    assert.deepEqual([held3.count, held3.late, held3.burst, held3.import, held3.people[0].userId], [3, 0, 0, 3, w.manager.user.id]);
    // the owner counts them: now they move ratings
    const counted = await w.owner.client.post(`/spaces/${w.spaceId}/held-games/count`, { importId: id });
    expectStatus(counted, 200);
    assert.equal(counted.json.counted, 3);
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM player_ratings WHERE games > 0"), 3);
    await assertRatingsReplay(h, 'the backup counted');
  });

  it("the owner's first backup of the day counts at once; a second there that day waits; a backup kept as a new Club is its uploader's own", async () => {
    const w = await trustWorld();
    const first = await mergeAllNew(w.owner.client, await stagedBackup(w.owner.client, [{ ts: iso(h.now - 3 * 24 * HOUR), w: ['Xa'], l: ['Yo'] }]), w.spaceId);
    expectStatus(first, 200);
    assert.equal(first.json.heldForOwner, false);
    const second = await mergeAllNew(w.owner.client, await stagedBackup(w.owner.client, [{ ts: iso(h.now - 4 * 24 * HOUR), w: ['Ra'], l: ['Sol'] }]), w.spaceId);
    expectStatus(second, 200);
    assert.equal(second.json.heldForOwner, true);
    h.advance(25 * HOUR);
    const third = await mergeAllNew(w.owner.client, await stagedBackup(w.owner.client, [{ ts: iso(h.now - 5 * 24 * HOUR), w: ['Tia'], l: ['Uma'] }]), w.spaceId);
    expectStatus(third, 200);
    assert.equal(third.json.heldForOwner, false);
    // the owner's own backup, older than the Club: no 🚩 back-dated
    const id = await stagedBackup(w.manager.client, [{ ts: iso(h.now - 200 * 24 * HOUR), w: ['Pa'], l: ['Qu'] }]);
    const s = await w.manager.client.get(`/imports/${id}`);
    const own = await w.manager.client.post(`/imports/${id}/merge`, { newClubName: 'From my phone', players: s.json.players.map((p: any) => ({ key: p.key, new: true })) });
    expectStatus(own, 200);
    assert.deepEqual([own.json.newClub, own.json.heldForOwner, own.json.gamesAdded], [true, false, 1]);
    const listed = (await w.admin.client.get('/admin/spaces?deleted=none')).json.spaces.find((x: any) => x.id === own.json.spaceId);
    assert.ok(!listed.flags.includes('backdated'), JSON.stringify(listed.flags));
    await assertRatingsReplay(h, 'backups');
  });
});

describe('↩ taking a game back (A3)', () => {
  it('asks why; keeps the players, the score, the reason and the role for the Activity; stays listed for managers, marked', async () => {
    const w = await trustWorld();
    const g = await recordOk(w.owner.client, w.spaceId, { winners: [w.a], losers: [w.b], details: { scores: { [w.a]: 1, [w.b]: 0 } } });
    const recorded = (await events(w.owner.client, w.spaceId, 'game_recorded'))[0];
    assert.equal(recorded.detail, `game:${g.id}`);
    assert.deepEqual([recorded.info.recorder.name, recorded.info.recorderUserId, recorded.info.playedAt, recorded.info.recordedAt], ['Olive Owner', w.owner.user.id, g.playedAt, g.recordedAt]);
    assert.deepEqual(recorded.info.players, [{ name: 'Ana', won: true, score: 1 }, { name: 'Bo', won: false, score: 0 }]);
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, {})).json.field, 'reason');
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'x'.repeat(201) })).json.field, 'reason');
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'Wrong winner' });
    expectStatus(r, 200);
    assert.deepEqual([r.json.game.voided, r.json.game.voidReason, r.json.game.voidRole, r.json.game.voidedBy.name, r.json.game.voidedAt], [true, 'Wrong winner', 'owner', 'Olive Owner', h.now]);
    const ev = (await events(w.owner.client, w.spaceId, 'game_voided'))[0];
    assert.equal(ev.detail, `game:${g.id}`);
    assert.deepEqual([ev.info.reason, ev.info.role, ev.info.players.length], ['Wrong winner', 'owner', 2]);
    assert.equal((await h.db.prepare("SELECT detail FROM space_events WHERE type = 'game_voided'").first<{ detail: string }>())!.detail, `game:${g.id}`, 'detail stays a code');
    // listed for managers (with who recorded it), gone for players
    const listed = (await w.manager.client.get(`/spaces/${w.spaceId}/games?voided=1`)).json.games[0];
    assert.deepEqual([listed.id, listed.recordedBy.name, listed.voidReason], [g.id, 'Olive Owner', 'Wrong winner']);
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/games?voided=1`)).json.games.length, 0);
    // a player sees a game, never who recorded it
    const g2 = await recordOk(w.manager.client, w.spaceId, { winners: [w.a], losers: [w.b] });
    assert.equal((await w.player.client.get(`/spaces/${w.spaceId}/games/${g2.id}`)).json.game.recordedBy, null);
    assert.equal((await w.manager.client.get(`/spaces/${w.spaceId}/games/${g2.id}`)).json.game.recordedBy.userId, w.manager.user.id);
  });

  it('↺ put back by the owner or a super manager: counted again, ratings exactly as before, audited - not by a manager', async () => {
    const w = await trustWorld();
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) ids.push((await recordOk(w.owner.client, w.spaceId, { winners: [[w.a, w.b, w.c][i % 3]!], losers: [[w.b, w.c, w.d][i % 3]!] })).id);
    const before = await ratingsNow();
    const moves = await movesNow();
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${ids[1]}/void`, { reason: 'Wrong winner' }), 200);
    assert.notEqual(await ratingsNow(), before);
    await assertRatingsReplay(h, 'voided');
    for (const by of [w.manager.client, w.player.client, w.starter.client]) assert.equal((await by.post(`/spaces/${w.spaceId}/games/${ids[1]}/restore`, {})).status, 403);
    assert.equal((await w.outsider.client.post(`/spaces/${w.spaceId}/games/${ids[1]}/restore`, {})).status, 404);
    const back = await w.owner.client.post(`/spaces/${w.spaceId}/games/${ids[1]}/restore`, {});
    expectStatus(back, 200);
    assert.deepEqual([back.json.game.voided, back.json.game.counted, back.json.game.voidReason], [false, true, null]);
    assert.equal(await ratingsNow(), before, 'every rating as before');
    assert.equal(await movesNow(), moves, 'every move as before');
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/games/${ids[1]}/restore`, {})).status, 409);
    const ev = (await events(w.owner.client, w.spaceId, 'game_restored'))[0];
    assert.deepEqual([ev.detail, ev.info.role], [`game:${ids[1]}`, 'owner']);
    // a super manager too
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${ids[4]}/void`, { reason: 'x' }), 200);
    expectStatus(await w.admin.client.post(`/spaces/${w.spaceId}/games/${ids[4]}/restore`, {}), 200);
    assert.equal(await ratingsNow(), before);
    await assertRatingsReplay(h, 'put back');
  });

  it("a manager takes back his own game of the day himself; someone else's, or an older one of his, waits for the owner - who takes it back or keeps it", async () => {
    const w = await trustWorld();
    const mine = await recordOk(w.manager.client, w.spaceId, { winners: [w.a], losers: [w.b] });
    const direct = await w.manager.client.post(`/spaces/${w.spaceId}/games/${mine.id}/void`, { reason: 'Typo' });
    expectStatus(direct, 200);
    assert.equal(direct.json.game.voidRole, 'manager');
    // the owner's game: a request - once, however many times asked
    const theirs = await recordOk(w.owner.client, w.spaceId, { winners: [w.c], losers: [w.d] });
    for (let i = 0; i < 2; i++) {
      const asked = await w.manager.client.post(`/spaces/${w.spaceId}/games/${theirs.id}/void`, { reason: 'Cy never played' });
      expectStatus(asked, 202);
      assert.deepEqual(asked.json, { requested: true, needs: 'owner' });
    }
    assert.equal(await count(h, "SELECT COUNT(*) AS n FROM game_void_requests WHERE status = 'pending'"), 1);
    assert.equal((await events(w.owner.client, w.spaceId, 'game_void_requested')).length, 1);
    assert.deepEqual((await w.manager.client.get(`/spaces/${w.spaceId}/void-requests`)).json.requests, [], "a manager's request is the owner's to answer");
    const list = (await w.owner.client.get(`/spaces/${w.spaceId}/void-requests`)).json.requests;
    assert.deepEqual(list.map((r: any) => [r.gameId, r.needs, r.reason, r.requesterRole, r.requestedBy.name, r.game.id]), [[theirs.id, 'owner', 'Cy never played', 'manager', 'Manny Manager', theirs.id]]);
    assert.equal((await w.manager.client.post(`/spaces/${w.spaceId}/void-requests/${list[0].id}/approve`, {})).status, 403);
    const ok = await w.owner.client.post(`/spaces/${w.spaceId}/void-requests/${list[0].id}/approve`, {});
    expectStatus(ok, 200);
    assert.deepEqual([ok.json.game.voided, ok.json.game.voidReason, ok.json.game.voidedBy.name], [true, 'Cy never played', 'Olive Owner']);
    const approved = (await events(w.owner.client, w.spaceId, 'game_void_approved'))[0];
    assert.deepEqual([approved.info.reason, approved.info.requester.name], ['Cy never played', 'Manny Manager']);
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/void-requests/${list[0].id}/approve`, {})).status, 404);
    // his own game, older than today (and 12 hours): a request too - kept by the owner
    const old = await recordOk(w.manager.client, w.spaceId, { ts: iso(h.now - 11 * HOUR), winners: [w.a], losers: [w.c] });
    h.advance(2 * HOUR);
    expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/games/${old.id}/void`, { reason: 'Never mind' }), 202);
    const req = (await w.owner.client.get(`/spaces/${w.spaceId}/void-requests`)).json.requests[0];
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/void-requests/${req.id}/decline`, {}), 200);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/games/${old.id}`)).json.game.voided, false);
    assert.equal((await events(w.owner.client, w.spaceId, 'game_void_declined'))[0].info.requester.name, 'Manny Manager');
    await assertRatingsReplay(h, 'requests');
  });

  it('D4: each player of a game taken back or put back finds it in “Changes to my record”', async () => {
    const w = await trustWorld();
    const pat = await addPlayer(w.owner.client, w.spaceId, 'Pat', { email: w.player.user.email });
    assert.equal((await w.player.client.get('/players/me')).json.player.playerId, pat, 'linked from the account\'s side');
    const g = await recordOk(w.owner.client, w.spaceId, { winners: [w.a], losers: [pat] });
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'Pat was at work' }), 200);
    h.advance(MIN);
    expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/restore`, {}), 200);
    const mine = await w.player.client.get('/players/me/changes');
    expectStatus(mine, 200);
    assert.equal(mine.json.player.playerId, pat);
    assert.deepEqual(
      mine.json.changes.map((x: any) => [x.kind, x.club.id, x.club.serial, x.actor.name, x.role, x.reason, x.game.id, x.game.winners[0].name, x.game.losers[0].name]),
      [
        ['restored', w.spaceId, 'C-000001', 'Olive Owner', 'owner', null, g.id, 'Ana', 'Pat'],
        ['voided', w.spaceId, 'C-000001', 'Olive Owner', 'owner', 'Pat was at work', g.id, 'Ana', 'Pat'],
      ],
    );
    assert.deepEqual((await w.manager.client.get('/players/me/changes')).json, { player: null, changes: [], unseen: 0, seenAt: null });
    // the last 60 days
    await h.db.prepare('UPDATE record_changes SET created_at = created_at - ?1').bind(61 * 24 * HOUR).run();
    assert.deepEqual((await w.player.client.get('/players/me/changes')).json.changes, []);
  });
});

describe('🎱 a game starter takes back the racks he recorded himself (A4)', () => {
  it("his own rack of the day goes at once, audited with his role - the same pool day by his device's time zone; anything else waits for a manager", async () => {
    const w = await trustWorld();
    const g = await recordOk(w.starter.client, w.spaceId, { winners: [w.a], losers: [w.b] });
    const r = await w.starter.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'board:undo' });
    expectStatus(r, 200);
    assert.equal(r.json.game.voidRole, 'starter');
    const ev = (await events(w.owner.client, w.spaceId, 'game_voided'))[0];
    assert.deepEqual([ev.actor.userId, ev.info.role, ev.info.reason], [w.starter.user.id, 'starter', 'board:undo']);
    // 5:30 a.m. in Toronto (10:30 UTC), and 15 1/2 hours later - 9 p.m. there, still that pool day
    const morning = Date.UTC(2026, 11, 6, 10, 30);
    const zoned = await recordOk(w.starter.client, w.spaceId, { ts: iso(morning), day: '2026-12-06', timeZone: 'America/Toronto', winners: [w.c], losers: [w.d] });
    const unzoned = await recordOk(w.starter.client, w.spaceId, { ts: iso(morning + MIN), winners: [w.d], losers: [w.c] });
    const ownerGame = await recordOk(w.owner.client, w.spaceId, { winners: [w.a], losers: [w.c] });
    h.advance(14 * HOUR);
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/games/${zoned.id}/void`, { reason: 'board:undo' }), 200, 'the same pool day');
    const asked = await w.starter.client.post(`/spaces/${w.spaceId}/games/${unzoned.id}/void`, { reason: 'board:fix' });
    expectStatus(asked, 202, 'no time zone, over 12 hours');
    assert.deepEqual(asked.json, { requested: true, needs: 'manager' });
    expectStatus(await w.starter.client.post(`/spaces/${w.spaceId}/games/${ownerGame.id}/void`, { reason: 'board:undo' }), 202, "the owner's game");
    // any manager answers a game starter's request
    const list = (await w.manager.client.get(`/spaces/${w.spaceId}/void-requests`)).json.requests;
    assert.deepEqual(list.map((x: any) => [x.gameId, x.needs, x.requestedBy.name]).sort(), [[unzoned.id, 'manager', 'Stella Starter'], [ownerGame.id, 'manager', 'Stella Starter']].sort());
    assert.equal((await w.starter.client.get(`/spaces/${w.spaceId}/void-requests`)).status, 403);
    for (const x of list) expectStatus(await w.manager.client.post(`/spaces/${w.spaceId}/void-requests/${x.id}/approve`, {}), 200);
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM games WHERE voided_at IS NULL AND space_id = ?1', w.spaceId), 0);
    await assertRatingsReplay(h, "a game starter's take-backs");
  });
});

describe('🗑 many games taken back at once (A12.3)', () => {
  it("the owner takes back a session's games in one go - one recompute, one game_voided each; a dry run counts first", async () => {
    const w = await trustWorld();
    const games = [];
    for (let i = 0; i < 5; i++) games.push(await recordOk(w.owner.client, w.spaceId, { winners: [w.a], losers: [w.b] }));
    const sessionId = games[0].sessionId;
    const dry = await w.owner.client.post(`/spaces/${w.spaceId}/games/void-many`, { sessionId, dryRun: true });
    expectStatus(dry, 200);
    assert.deepEqual(dry.json, { dryRun: true, games: 5, voided: 5, requested: 0, skipped: 0 });
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM games WHERE voided_at IS NOT NULL'), 0, 'nothing written');
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/games/void-many`, { sessionId })).json.field, 'reason');
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/games/void-many`, { sessionId, reason: 'A made-up night' });
    expectStatus(r, 200);
    assert.deepEqual([r.json.voided, r.json.requested, r.json.skipped, r.json.ratingsPending], [5, 0, 0, false]);
    assert.equal((await events(w.owner.client, w.spaceId, 'game_voided')).length, 5);
    assert.deepEqual(await ratingOf(w.a), { rating: 400, games: 0 });
    assert.equal(await count(h, 'SELECT COUNT(*) AS n FROM record_changes'), 10, 'a line per player per game');
    await assertRatingsReplay(h, 'a session taken back');
  });

  it("a manager's selection: his own games of the day taken back, the others asked of the owner", async () => {
    const w = await trustWorld();
    const mine = [await recordOk(w.manager.client, w.spaceId, { winners: [w.a], losers: [w.b] }), await recordOk(w.manager.client, w.spaceId, { winners: [w.b], losers: [w.a] })];
    await recordOk(w.owner.client, w.spaceId, { winners: [w.c], losers: [w.d] });
    await recordOk(w.owner.client, w.spaceId, { winners: [w.d], losers: [w.c] });
    const r = await w.manager.client.post(`/spaces/${w.spaceId}/games/void-many`, { sessionId: mine[0].sessionId, reason: 'Wrong table' });
    expectStatus(r, 200);
    assert.deepEqual([r.json.voided, r.json.requested, r.json.skipped], [2, 2, 0]);
    assert.equal((await w.owner.client.get(`/spaces/${w.spaceId}/void-requests`)).json.requests.length, 2);
    for (const by of [w.starter.client, w.player.client]) assert.equal((await by.post(`/spaces/${w.spaceId}/games/void-many`, { sessionId: mine[0].sessionId, reason: 'x' })).status, 403);
    assert.equal((await w.outsider.client.post(`/spaces/${w.spaceId}/games/void-many`, { sessionId: mine[0].sessionId, reason: 'x' })).status, 404);
    await assertRatingsReplay(h, "a manager's selection");
  });

  it('🧹 Clean up: by who recorded them, a backup, before the Club existed, when they were sent - at least one criterion', async () => {
    const w = await trustWorld();
    const created = await clubCreated(w.spaceId);
    const id = await stagedBackup(w.owner.client, [{ ts: iso(created - 24 * HOUR), w: ['Xa'], l: ['Yo'] }, { ts: iso(h.now - 2 * 24 * HOUR), w: ['Yo'], l: ['Xa'] }]);
    expectStatus(await mergeAllNew(w.owner.client, id, w.spaceId), 200);
    await recordOk(w.manager.client, w.spaceId, { winners: [w.a], losers: [w.b] });
    h.advance(2 * HOUR);
    await recordOk(w.manager.client, w.spaceId, { ts: iso(h.now - MIN), winners: [w.b], losers: [w.a] });
    await recordOk(w.starter.client, w.spaceId, { ts: iso(h.now - MIN), winners: [w.c], losers: [w.d] });
    // (the backups to pick from)
    const imports = (await w.manager.client.get(`/spaces/${w.spaceId}/game-imports`)).json.imports;
    assert.deepEqual(imports.map((i: any) => [i.importId, i.uploadedBy.name, i.games, i.held]), [[id, 'Olive Owner', 2, 0]]);
    const dry = async (pick: Record<string, unknown>) => (await w.owner.client.post(`/spaces/${w.spaceId}/games/void-many`, { ...pick, dryRun: true })).json.games;
    assert.equal(await dry({ recordedBy: w.manager.user.id }), 2);
    assert.equal(await dry({ importId: id }), 2);
    assert.equal(await dry({ beforeClubExisted: true }), 1);
    assert.equal(await dry({ sentAfter: h.now - HOUR }), 2);
    assert.equal(await dry({ sentAfter: h.now - 3 * HOUR, sentBefore: h.now - HOUR }), 3, 'the backup and the first game');
    assert.equal(await dry({ recordedBy: w.manager.user.id, sentAfter: h.now - HOUR }), 1, 'every criterion');
    assert.equal((await w.owner.client.post(`/spaces/${w.spaceId}/games/void-many`, { reason: 'x' })).json.field, 'gameIds');
    const r = await w.owner.client.post(`/spaces/${w.spaceId}/games/void-many`, { beforeClubExisted: true, reason: 'Before the Club' });
    expectStatus(r, 200);
    assert.equal(r.json.voided, 1);
    await assertRatingsReplay(h, 'cleaned up');
  });
});

describe('🧾 what a real game holds (A14.2)', () => {
  it('balls left within the rack, scores from 0 to the target, a league match of at most 200 racks, a target of at most 50 racks or 500 points', async () => {
    const w = await trustWorld();
    const bad = async (game: Record<string, unknown>, field: string) => {
      const r = await recordGame(w.owner.client, w.spaceId, { winners: [w.a], losers: [w.b], ...game });
      assert.equal(r.status, 400, `${JSON.stringify(game)}: ${JSON.stringify(r.json)}`);
      assert.equal(r.json.field, field);
    };
    const good = async (game: Record<string, unknown>) => expectStatus(await recordGame(w.owner.client, w.spaceId, { winners: [w.a], losers: [w.b], ...game }), 201, JSON.stringify(game));
    await bad({ gameType: '9ball', ballsLeftOnTable: 10 }, 'ballsLeftOnTable');
    await good({ gameType: '9ball', ballsLeftOnTable: 9 });
    await bad({ gameType: '10ball', ballsLeftOnTable: 11 }, 'ballsLeftOnTable');
    await good({ gameType: '8ball', ballsLeftOnTable: 15 });
    await bad({ gameType: '8ball', ballsLeftOnTable: 16 }, 'ballsLeftOnTable');
    await bad({ gameType: '8ball', unit: 'rack', target: 51 }, 'target');
    await good({ gameType: '8ball', unit: 'rack', target: 50 });
    await bad({ gameType: 'straight', unit: 'points', target: 501 }, 'target');
    await good({ gameType: 'straight', unit: 'points', target: 500 });
    await bad({ gameType: 'straight', target: 501 }, 'target'); // (straight pool's unit: points)
    await bad({ target: 5, details: { scores: { [w.a]: -1 } } }, 'details.scores');
    await bad({ gameType: 'straight', unit: 'points', target: 100, details: { scores: { [w.a]: 116 } } }, 'details.scores');
    await good({ gameType: 'straight', unit: 'points', target: 100, details: { scores: { [w.a]: 100, [w.b]: 0 } } });
    await good({ gameType: '8ball', unit: 'rack', target: 1, details: { scores: { [w.a]: 7, [w.b]: 3 } } }); // (a rack's balls)
    await bad({ details: { scores: { [w.a]: 1001 } }, target: undefined, unit: undefined, gameType: 'custom' }, 'details.scores');
    await bad({ league: { format: 'apa9ball', scoreA: 150, scoreB: 51 } }, 'league');
    await good({ league: { format: 'apa9ball', scoreA: 100, scoreB: 100 } });
  });

  it("a backup's odd values are left out, never the whole game; a league match past 200 racks is skipped", () => {
    const p = parseImportBatch(
      {
        gameHistory: [
          { ts: '2026-11-20T20:00:00.000Z', gameType: '9ball', unit: 'rack', target: 120, ballsLeftOnTable: 12, winnerNames: ['Ann'], opponentNames: ['Ben'], scores: { Ann: 7, Ben: -3 } },
          { ts: '2026-11-20T21:00:00.000Z', gameType: 'straight', unit: 'points', target: 100, ballsLeftOnTable: 14, winnerNames: ['Ann'], opponentNames: ['Ben'], scores: { Ann: 100, Ben: 40 } },
        ],
        leagues: [{ format: 'apa9ball', matches: [{ ts: '2026-11-21T20:00:00.000Z', playerA: 'Ann', playerB: 'Ben', winner: 'Ann', scoreA: 150, scoreB: 60 }] }],
      },
      Date.UTC(2026, 11, 6),
      'UTC',
    );
    assert.equal(p.games.length, 2);
    const [odd, fine] = p.games;
    assert.deepEqual([odd!.target, odd!.balls, odd!.scores], [null, null, { ann: 7 }]);
    assert.deepEqual([fine!.target, fine!.balls, fine!.scores], [100, 14, { ann: 100, ben: 40 }]);
    assert.equal(p.skipped, 1, 'the league match');
    // and a game more than 10 minutes ahead of the upload: skipped too
    assert.equal(parseImportBatch({ gameHistory: [{ ts: '2026-12-06T00:11:00.000Z', winnerNames: ['Ann'], opponentNames: ['Ben'] }] }, Date.UTC(2026, 11, 6), 'UTC').skipped, 1);
  });
});

describe('🔒 who may - the new routes', () => {
  it('each route against the owner, a manager, a game starter, a player, an outsider and a super manager', async () => {
    const cases: Array<{ name: string; req: (w: TrustWorld, x: { gameId: string; sessionId: string }) => [string, string, unknown?]; want: Record<string, number> }> = [
      { name: 'restore', req: (w, x) => ['POST', `/spaces/${w.spaceId}/games/${x.gameId}/restore`, {}], want: { owner: 200, manager: 403, starter: 403, player: 403, outsider: 404, admin: 200 } },
      { name: 'held-games', req: (w) => ['GET', `/spaces/${w.spaceId}/held-games`], want: { owner: 200, manager: 403, starter: 403, player: 403, outsider: 404, admin: 200 } },
      { name: 'held-games/count', req: (w, x) => ['POST', `/spaces/${w.spaceId}/held-games/count`, { gameIds: [x.gameId] }], want: { owner: 200, manager: 403, starter: 403, player: 403, outsider: 404, admin: 200 } },
      { name: 'void-requests', req: (w) => ['GET', `/spaces/${w.spaceId}/void-requests`], want: { owner: 200, manager: 200, starter: 403, player: 403, outsider: 404, admin: 200 } },
      { name: 'game-imports', req: (w) => ['GET', `/spaces/${w.spaceId}/game-imports`], want: { owner: 200, manager: 200, starter: 403, player: 403, outsider: 404, admin: 200 } },
      { name: 'void-many', req: (w, x) => ['POST', `/spaces/${w.spaceId}/games/void-many`, { sessionId: x.sessionId, dryRun: true }], want: { owner: 200, manager: 200, starter: 403, player: 403, outsider: 404, admin: 200 } },
      { name: 'players/me/changes', req: () => ['GET', '/players/me/changes'], want: { owner: 200, manager: 200, starter: 200, player: 200, outsider: 200, admin: 200 } },
    ];
    for (const kase of cases) {
      for (const role of ['owner', 'manager', 'starter', 'player', 'outsider', 'admin'] as const) {
        h.close();
        h = spaceHarness();
        const w = await trustWorld();
        const g = await recordOk(w.owner.client, w.spaceId, { winners: [w.a], losers: [w.b] });
        expectStatus(await w.owner.client.post(`/spaces/${w.spaceId}/games/${g.id}/void`, { reason: 'set up' }), 200);
        const [method, path, body] = kase.req(w, { gameId: g.id, sessionId: g.sessionId });
        const r = await w[role].client.call(method, path, body);
        assert.equal(r.status, kase.want[role], `${kase.name} as ${role}: ${JSON.stringify(r.json)}`);
      }
    }
  });
});
