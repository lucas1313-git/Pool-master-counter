// One rating everywhere (docs/clubs-design.md decision 2): what the server stores - each player's move in each game
// and their rating now - must always be what replaying every counted game in time order with js/lib/rating.js
// gives (replayRatings by player id). Checked after games recorded in order and out of order (a device that was
// offline, an old game), free-for-alls, teams, Rotating Teams, every weight, voids, a Club deleted and restored,
// merges, a replay cut short by its budget, and two replays at once.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { settleRatings } from '../src/club-ratings.ts';
import { voidGame } from '../src/club-store.ts';
import { rateGame, type RatingBook } from '../src/rating.ts';
import type { Harness } from './helpers.ts';
import { addPlayer, assertRatingsReplay, clubWorld, nextTs, recordGame, recordOk, type ClubWorld } from './club-helpers.ts';
import { createSpace, expectStatus, person, spaceHarness } from './space-helpers.ts';

/** The rating walk's reads of games (in order, or following the players whose moves may change). */
const WALK_READ = /is_team, (g\.)?rotating, (g\.)?weight FROM games/;

let h: Harness;
beforeEach(() => {
  h = spaceHarness();
});
afterEach(() => {
  h.close();
});

/** A seeded random number generator: the same "random" nights every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Ten players, five in both Clubs (added to the bar as the same players), five only at Joe's. */
async function players(w: ClubWorld): Promise<{ joe: string[]; bar: string[] }> {
  const joe: string[] = [];
  for (const n of ['Luc', 'Bob', 'Bill', 'Ann', 'Gus', 'Cora', 'Dee', 'Eli', 'Fay', 'Hal']) joe.push(await addPlayer(w.owner.client, w.spaceId, n));
  const bar: string[] = [];
  for (const id of joe.slice(0, 5)) {
    const r = await w.owner.client.post(`/spaces/${w.barId}/players`, { name: `Bar ${bar.length}`, playerId: id });
    expectStatus(r, 200, 'existing player to the bar');
    bar.push(id);
  }
  return { joe, bar };
}

const KINDS = [
  { gameType: '8ball', unit: 'rack', target: 1 },
  { gameType: '9ball', unit: 'rack', target: 3 },
  { gameType: 'straight', unit: 'points', target: 100 },
  { gameType: '9ball38', unit: 'points', target: 38 },
  { gameType: 'onepocket', unit: 'balls', target: 8 },
  { gameType: 'custom', target: 7 },
];

function pick<T>(r: () => number, list: readonly T[], n: number): T[] {
  const copy = [...list];
  const out: T[] = [];
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(r() * copy.length), 1)[0]!);
  return out;
}

/** A random game among `pool`: one on one, a free-for-all, a team game or Rotating Teams, of a random kind. */
function randomGame(r: () => number, pool: string[], ts: string) {
  const shape = r();
  const kind = KINDS[Math.floor(r() * KINDS.length)]!;
  if (shape < 0.5) {
    const [a, b] = pick(r, pool, 2);
    return { ...kind, ts, winners: [a!], losers: [b!] };
  }
  if (shape < 0.7) {
    const [a, b, c] = pick(r, pool, 3);
    return { ...kind, ts, winners: [a!], losers: [b!, c!] };
  }
  const [a, b, c, d] = pick(r, pool, 4);
  return { ...kind, ts, winners: [a!, b!], losers: [c!, d!], isTeam: true, rotatingTeams: shape > 0.85 };
}

describe('one rating everywhere = replaying every game with js/lib/rating.js', () => {
  it('a recorded game moves its players at once, by the rules the app uses', async () => {
    const w = await clubWorld(h);
    const luc = await addPlayer(w.owner.client, w.spaceId, 'Luc');
    const bob = await addPlayer(w.owner.client, w.spaceId, 'Bob');
    const ts = nextTs();
    const game = await recordOk(w.manager.client, w.spaceId, { ts, winners: [luc], losers: [bob], gameType: 'straight', unit: 'points', target: 100 });
    const book: RatingBook = {};
    const want = rateGame(book, { ts, winners: [luc], losers: [bob], weight: Math.sqrt(100 / 14) });
    assert.deepEqual(
      [...game.winners, ...game.losers].map((p: any) => [p.playerId, p.ratingBefore, p.ratingAfter, p.delta]),
      want.map((c) => [c.key, c.rating - c.delta, c.rating, c.delta]),
    );
    assert.equal(game.weight, Math.sqrt(100 / 14));
    const lb = (await w.player.client.get(`/spaces/${w.spaceId}/leaderboard`)).json.players;
    assert.equal(lb.find((p: any) => p.playerId === luc).rating, want[0]!.rating);
    await assertRatingsReplay(h, 'one game');
  });

  it('random nights in two Clubs - in order, late, and long before - always equal the full replay', async () => {
    const w = await clubWorld(h);
    const { joe, bar } = await players(w);
    const r = rng(20261207);
    const base = Date.UTC(2026, 10, 10, 19, 0, 0);
    // 120 games over five days, recorded in a shuffled order (devices offline, nights entered afterwards)
    const games = Array.from({ length: 120 }, (_, i) => {
      const atBar = r() < 0.35;
      return { space: atBar ? w.barId : w.spaceId, game: randomGame(r, atBar ? bar : joe, new Date(base + i * 3_600_000 + Math.floor(r() * 1000)).toISOString()) };
    });
    const order = pick(r, games.map((_, i) => i), games.length);
    let n = 0;
    for (const i of order) {
      const g = games[i]!;
      // (each Club's owner: a manager's games sent this late wait for the owner - 2026-12-09)
      const by = g.space === w.barId ? w.barOwner.client : w.owner.client;
      expectStatus(await recordGame(by, g.space, g.game), 201, `game ${i}`);
      n += 1;
      if (n % 30 === 0) await assertRatingsReplay(h, `after ${n} games`);
    }
    await assertRatingsReplay(h, 'all 120');
    // two games at the very same moment: the order the server stored them in decides, and the replay agrees
    const same = new Date(base + 5 * 3_600_000).toISOString();
    expectStatus(await recordGame(w.owner.client, w.spaceId, { ts: same, winners: [joe[6]!], losers: [joe[7]!] }), 201);
    expectStatus(await recordGame(w.barOwner.client, w.barId, { ts: same, winners: [bar[1]!], losers: [bar[2]!] }), 201);
    await assertRatingsReplay(h, 'two games at one moment');
  });

  it('a voided game, a Club deleted and restored, and a merge: the ratings follow, as the replay has them', async () => {
    const w = await clubWorld(h);
    const { joe, bar } = await players(w);
    const r = rng(7);
    const recorded: Array<{ space: string; id: string }> = [];
    for (let i = 0; i < 40; i++) {
      const atBar = i % 3 === 0;
      const g = await recordOk(atBar ? w.owner.client : w.manager.client, atBar ? w.barId : w.spaceId, randomGame(r, atBar ? bar : joe, nextTs()));
      recorded.push({ space: atBar ? w.barId : w.spaceId, id: g.id });
    }
    // void the third game (an early one: everything after it moves)
    const third = recorded[2]!;
    const voided = await (third.space === w.barId ? w.owner.client : w.manager.client).post(`/spaces/${third.space}/games/${third.id}/void`, { reason: 'wrong winner' });
    expectStatus(voided, 200, 'void');
    assert.equal(voided.json.game.counted, false);
    assert.deepEqual([...voided.json.game.winners, ...voided.json.game.losers].map((p: any) => p.ratingAfter), voided.json.game.winners.concat(voided.json.game.losers).map(() => null));
    await assertRatingsReplay(h, 'voided');
    // the bar deleted: its games stop counting at once; restored: they count again
    expectStatus(await w.barOwner.client.post(`/spaces/${w.barId}/delete`, {}), 200);
    await settleRatings(h.db, h.now);
    await assertRatingsReplay(h, 'bar deleted');
    const counted = await h.db.prepare('SELECT COUNT(*) AS n FROM games WHERE space_id = ?1 AND counted = 1').bind(w.barId).first<{ n: number }>();
    assert.equal(counted?.n, 0);
    expectStatus(await w.admin.client.post(`/admin/spaces/${w.barId}/restore`, {}), 200);
    await settleRatings(h.db, h.now);
    await assertRatingsReplay(h, 'bar restored');
    // a second record of Luc (who only ever played Hal, at an early date) found to be Luc: one person, one rating
    const extra = await addPlayer(w.owner.client, w.spaceId, 'Luc Again');
    // (by the owner: a manager's game sent this late waits for the owner - 2026-12-09)
    await recordOk(w.owner.client, w.spaceId, { ts: nextTs(Date.UTC(2026, 10, 7, 20, 0, 0)), winners: [extra], losers: [joe[9]!] });
    await assertRatingsReplay(h, 'before the merge');
    // (Luc also plays at the bar, which Joe's owner only manages: a super manager merges - 2026-12-09, safe merges)
    expectStatus(await w.admin.client.post('/players/merge', { fromPlayerId: extra, intoPlayerId: joe[0] }), 200, 'merge');
    await assertRatingsReplay(h, 'merged');
  });

  it('a long replay cut short by its budget carries on where it stopped - the same result', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { clubGameUser: { limit: 100_000, windowMs: 60_000 }, clubGameIp: { limit: 100_000, windowMs: 60_000 } } });
    const w = await clubWorld(h);
    const ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D', 'E', 'F']) ids.push(await addPlayer(w.owner.client, w.spaceId, n));
    const r = rng(99);
    let first: string | null = null;
    // (by a super manager: past 60 an hour, anyone else's games wait for the owner - 2026-12-09, A10)
    for (let i = 0; i < 1300; i++) {
      const g = await recordOk(w.admin.client, w.spaceId, randomGame(r, ids, nextTs()));
      first ??= g.id;
    }
    await assertRatingsReplay(h, 'before');
    // the first game taken back - straight at the store, so the replay is left to do in small steps
    assert.equal(await voidGame(h.db, { spaceId: w.spaceId, gameId: first!, actor: { userId: w.owner.user.id, siteManager: false }, now: h.now }), true);
    let rounds = 0;
    let cut = false;
    for (;;) {
      const out = await settleRatings(h.db, h.now, 600);
      rounds += 1;
      if (!out.done) cut = true;
      if (out.done || rounds > 20) break;
    }
    assert.ok(cut, 'the budget cut the replay short at least once');
    assert.ok(rounds > 1 && rounds <= 20, `${rounds} rounds`);
    await assertRatingsReplay(h, 'after a cut-short replay');
  });

  it('a game recorded 29 days late among players nobody else played costs their own games, not a month of the whole database (security review 2026-12-07)', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { clubGameUser: { limit: 100_000, windowMs: 60_000 }, clubGameIp: { limit: 100_000, windowMs: 60_000 } } });
    const w = await clubWorld(h);
    const ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D', 'E', 'F']) ids.push(await addPlayer(w.owner.client, w.spaceId, n));
    const r = rng(11);
    // a busy month at Joe's: 1,500 games over the last 28 days (sent by a super manager: anyone else's, this late and
    // this many an hour, would wait for the owner - 2026-12-09)
    for (let i = 0; i < 1500; i++) await recordOk(w.admin.client, w.spaceId, randomGame(r, ids, nextTs(h.now - 28 * 86_400_000 + i * 1_600_000)));
    // someone's free Club: two players of their own, and a game 29 days old - then one more of theirs, a week later
    const eve = await person(h);
    const evesClub = await createSpace(eve.client, 'Eve');
    const e1 = await addPlayer(eve.client, evesClub.id, 'E1');
    const e2 = await addPlayer(eve.client, evesClub.id, 'E2');
    await recordOk(eve.client, evesClub.id, { winners: [e1], losers: [e2], ts: nextTs(h.now - 22 * 86_400_000) });
    const proto = Object.getPrototypeOf(h.db.prepare('SELECT 1')) as { all: (...a: unknown[]) => Promise<{ results: unknown[] }> };
    const realAll = proto.all;
    let gamesRead = 0;
    proto.all = async function (this: { sql: string }, ...a: unknown[]) {
      const out = await realAll.apply(this, a);
      if (WALK_READ.test(this.sql)) gamesRead += out.results.length;
      return out;
    };
    let late;
    try {
      late = await eve.client.post(`/spaces/${evesClub.id}/games`, { gameType: '8ball', unit: 'rack', target: 1, ts: new Date(h.now - 29 * 86_400_000).toISOString(), winners: [e2], losers: [e1] });
    } finally {
      proto.all = realAll;
    }
    expectStatus(late, 201);
    assert.equal(late.json.ratingsPending, false, 'worked out at once');
    assert.ok(gamesRead <= 10, `the late game made the replay read ${gamesRead} games (theirs are 2; Joe's month is 1,500)`);
    await assertRatingsReplay(h, 'after the late game');
  });

  it('a replay that keeps losing to concurrent changes reads at most its budget per call (security review 2026-12-07)', async () => {
    h.close();
    h = spaceHarness({ rateLimits: { clubGameUser: { limit: 100_000, windowMs: 60_000 }, clubGameIp: { limit: 100_000, windowMs: 60_000 } } });
    const w = await clubWorld(h);
    const ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D', 'E', 'F']) ids.push(await addPlayer(w.owner.client, w.spaceId, n));
    const r = rng(7);
    let first: string | null = null;
    // (by a super manager: past 60 an hour, anyone else's games wait for the owner - 2026-12-09, A10)
    for (let i = 0; i < 1300; i++) {
      const g = await recordOk(w.admin.client, w.spaceId, randomGame(r, ids, nextTs()));
      first ??= g.id;
    }
    assert.equal(await voidGame(h.db, { spaceId: w.spaceId, gameId: first!, actor: { userId: w.owner.user.id, siteManager: false }, now: h.now }), true);
    // every replay write loses: someone records a game in between (the epoch moves on just before each write)
    const proto = Object.getPrototypeOf(h.db.prepare('SELECT 1')) as { all: (...a: unknown[]) => Promise<{ results: unknown[] }> };
    const realAll = proto.all;
    let gamesRead = 0;
    proto.all = async function (this: { sql: string }, ...a: unknown[]) {
      const out = await realAll.apply(this, a);
      if (WALK_READ.test(this.sql)) gamesRead += out.results.length;
      return out;
    };
    const realBatch = h.db.batch.bind(h.db);
    (h.db as { batch: typeof h.db.batch }).batch = async (statements) => {
      await h.db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'ratings_epoch'").run();
      return realBatch(statements);
    };
    try {
      const out = await settleRatings(h.db, h.now, 600);
      assert.equal(out.done, false);
      // (one page of slack: a pass reads whole pages)
      assert.ok(gamesRead <= 600 + 500, `one call read ${gamesRead} games for a budget of 600`);
    } finally {
      proto.all = realAll;
      (h.db as { batch: typeof h.db.batch }).batch = realBatch;
    }
    // and once the writes go through, the replay finishes with the full replay's numbers
    for (let i = 0; i < 20 && !(await settleRatings(h.db, h.now, 600)).done; i++);
    await assertRatingsReplay(h, 'after the contention');
  });

  it('two replays at once: one writes, the other reads again - never a mix', async () => {
    const w = await clubWorld(h);
    const ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D']) ids.push(await addPlayer(w.owner.client, w.spaceId, n));
    const r = rng(3);
    const firstIds: string[] = [];
    for (let i = 0; i < 60; i++) firstIds.push((await recordOk(w.manager.client, w.spaceId, randomGame(r, ids, nextTs()))).id);
    const actor = { userId: w.owner.user.id, siteManager: false };
    await voidGame(h.db, { spaceId: w.spaceId, gameId: firstIds[0]!, actor, now: h.now });
    await voidGame(h.db, { spaceId: w.spaceId, gameId: firstIds[5]!, actor, now: h.now });
    const outs = await Promise.all([settleRatings(h.db, h.now), settleRatings(h.db, h.now), settleRatings(h.db, h.now)]);
    assert.ok(outs.every((o) => o.done));
    await assertRatingsReplay(h, 'three replays at once');
  });
});
