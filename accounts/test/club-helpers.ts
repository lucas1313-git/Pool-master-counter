// Fixtures for the Clubs part 2 tests (players, games, ratings, imports, super managers): on top of the spaces
// world - a Club with its owner, a manager and a player, an outsider, a super manager - a second Club with its own
// owner, and helpers to put players on rosters and record games the way the app will.
import assert from 'node:assert/strict';
import { countedGamesForReplay, storedRatings } from '../src/club-ratings.ts';
import { replayRatings } from '../src/rating.ts';
import type { Client, Harness, Reply } from './helpers.ts';
import { createSpace, expectStatus, person, world, type Person, type World } from './space-helpers.ts';

export interface ClubWorld extends World {
  /** A second Club ("Bar Club"), owned by `barOwner`; the world's owner is a manager there. */
  barId: string;
  barOwner: Person;
}

export async function clubWorld(h: Harness): Promise<ClubWorld> {
  const w = await world(h);
  const barOwner = await person(h, undefined, 'Bob Barowner');
  const bar = await createSpace(barOwner.client, 'Bar Club');
  // the world's owner joins the bar as a player, then is made a manager there
  expectStatus(await w.owner.client.post('/spaces/join', { inviteCode: bar.inviteCode }), 200);
  expectStatus(await barOwner.client.post(`/spaces/${bar.id}/members/${w.owner.user.id}/role`, { role: 'manager' }), 200);
  return { ...w, barId: bar.id, barOwner };
}

/** Puts a new player on a Club's roster (by a manager there); their id. */
export async function addPlayer(by: Client, spaceId: string, name: string, contact: { email?: string; phone?: string } = {}): Promise<string> {
  const r = await by.post(`/spaces/${spaceId}/players`, { name, ...contact });
  assert.ok(r.status === 201 || r.status === 200, `add ${name}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.player.playerId as string;
}

// (the harness says 2026-12-06 12:00: the games start 11.5 hours before - since 2026-12-09 one sent more than 12 hours
// after it was played waits for the Club's owner, src/clubs.ts LATE_GAME_MS - and never pass "now"; at the end of the
// window they start over, a second later each time, so no two games of a file share a time. A test that wants a game
// played long before says so: nextTs(at).)
const CLOCK_START = Date.UTC(2026, 11, 6, 0, 30, 0);
const CLOCK_END = Date.UTC(2026, 11, 6, 12, 0, 0);
let clock = CLOCK_START;
let laps = 0;
/** A fresh game time (ISO), a minute after the last one (or `at`). */
export function nextTs(at?: number): string {
  if (at !== undefined) clock = at;
  else {
    clock += 60_000;
    if (clock >= CLOCK_END && clock < CLOCK_END + 60_000) clock = CLOCK_START + ++laps * 1000;
  }
  return new Date(clock).toISOString();
}

/** Records a finished game; the answer. */
export function recordGame(
  by: Client,
  spaceId: string,
  game: { winners: string[]; losers: string[]; ts?: string; gameType?: string; [k: string]: unknown },
): Promise<Reply> {
  return by.post(`/spaces/${spaceId}/games`, { gameType: '8ball', unit: 'rack', target: 1, ts: nextTs(), ...game });
}

export async function recordOk(by: Client, spaceId: string, game: Parameters<typeof recordGame>[2]): Promise<any> {
  const r = await recordGame(by, spaceId, game);
  expectStatus(r, 201, 'record a game');
  return r.json.game;
}

/**
 * The stored ratings must be what replaying every counted game in order with js/lib/rating.js gives: every player's
 * rating and games played, and every game's moves.
 */
export async function assertRatingsReplay(h: Harness, label = ''): Promise<void> {
  const games = await countedGamesForReplay(h.db);
  const replayed = replayRatings(games);
  const stored = await storedRatings(h.db);
  assert.equal(replayed.games.length, games.length, `${label}: every counted game rated`);
  for (const [id, entry] of Object.entries(replayed.ratings)) {
    const s = stored.ratings.get(id);
    assert.deepEqual(s, { rating: entry.rating, games: entry.gamesPlayed }, `${label}: player ${id}`);
  }
  // players with a stored rating but no counted game are back at the start
  for (const [id, s] of stored.ratings) {
    if (!replayed.ratings[id]) assert.deepEqual(s, { rating: 400, games: 0 }, `${label}: player ${id} has no counted game`);
  }
  const played = new Map<string, number>();
  replayed.games.forEach((g, i) => {
    const id = games[i]!.id;
    assert.equal(g.ts, games[i]!.ts, `${label}: the replay kept the stored order`);
    for (const ch of g.changes) {
      const m = stored.moves.get(id)?.get(ch.key);
      const before = played.get(ch.key) ?? 0;
      played.set(ch.key, before + 1);
      assert.deepEqual(m, { before: ch.rating - ch.delta, after: ch.rating, gamesBefore: before, delta: ch.delta }, `${label}: game ${id} player ${ch.key}`);
    }
  });
  const pending = await h.db.prepare('SELECT COUNT(*) AS n FROM game_players WHERE counted = 1 AND rating_after IS NULL').first<{ n: number }>();
  assert.equal(pending?.n, 0, `${label}: no move left to work out`);
}

export type { Person };
