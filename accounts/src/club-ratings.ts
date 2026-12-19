// One rating everywhere (docs/clubs-design.md decision 2): every counted game, in every Club, moves its players'
// ratings with the app's own rules (js/lib/rating.js, through src/rating.ts). What the database keeps - each
// player's move in each game (game_players.rating_before / rating_after / games_before / delta) and their rating
// now (player_ratings) - is ALWAYS what replaying every counted game in (played_at, ord) order gives:
// replayRatings() over all of them, by player id.
//
// How it stays that way without replaying everything each time (settleRatings):
//   * work to do is in the rows themselves: a counted game whose players' moves aren't worked out yet (a game just
//     recorded or imported - rating_after NULL; a merge clears the merged players' moves too), and rating_dirty
//     (players whose moves must be recomputed from a point on: a game of theirs voided, their Club deleted or
//     restored);
//   * the replay starts at the earliest such point P and walks the counted games from there in order. A game is
//     worked out again when it has unworked players, a dirty player reaches it (at or after their point), or one of
//     its players is "affected" - their rating or games played, as the walk has them, differ from what the stored
//     rows say. Every other game's stored moves are right. The walk follows only the players whose moves may be wrong
//     (the frontier) and games not worked out yet - everyone else's state at a game is their own stored row there -
//     unless the frontier passes FRONTIER_MAX players, when it reads every game in order (security review
//     2026-12-07: a game 30 days late among made-up players read a month of every Club's games). A player's state
//     before P is their last counted game's (or the start);
//   * a game's moves depend only on its players' ratings and games played before it, so this gives exactly the
//     full replay's numbers - test/club-ratings.test.ts checks it against replayRatings() over every game;
//   * everything written goes in one batch, guarded by counters.ratings_epoch: every change that leaves work to do
//     moves the epoch on in its own transaction, so a replay that read before such a change writes nothing and
//     starts again (two replays at once can't interleave either);
//   * a long walk (an old backup imported into a busy database) stops after a budget of games: what it worked out
//     is written, and the players still affected are marked dirty from the next game on - the next call (the next
//     game recorded, the merge's own follow-up, or the daily cron) carries on from there.
import type { SqlDatabase, SqlStatement } from './db.ts';
import { DEFAULT_RATING, rateGame, type RatingBook } from './rating.ts';
import { msToTs } from './club-validate.ts';

/** Games walked per call by default (each read once; only those that need it are worked out again). */
export const SETTLE_BUDGET = 20_000;
/** A game moving a player more than this many points is a line of their "Changes to my record" (2026-12-09, D4). */
export const RATING_JUMP_POINTS = 50;
const PAGE = 500;
const WRITE_CHUNK = 400;
const MAX_ROUNDS = 6;
/**
 * While at most this many players' stored moves may be wrong (the walk's "frontier"), the walk follows their games
 * only (FRONTIER_PAGE at a time) instead of reading every game of every Club: a game recorded 30 days late, or an old
 * backup of players nobody else played, costs their own games - not a month of the whole database's (security
 * review 2026-12-07). A bigger frontier - a real cascade, a Club deleted - reads everything in order, as before.
 */
const FRONTIER_MAX = 64;
const FRONTIER_PAGE = 200;
/** Fetches again (a player joined the frontier mid-page) before the walk just reads everything in order. */
const MAX_REFETCHES = 32;

interface Point {
  playedAt: number;
  ord: number;
}

function before(a: Point, b: Point): boolean {
  return a.playedAt < b.playedAt || (a.playedAt === b.playedAt && a.ord < b.ord);
}

interface GameRow {
  id: string;
  played_at: number;
  ord: number;
  is_team: number;
  rotating: number;
  weight: number;
}

interface PlayerRow {
  game_id: string;
  player_id: string;
  won: number;
  rating_before: number | null;
  rating_after: number | null;
  games_before: number | null;
  delta: number | null;
}

interface State {
  rating: number;
  games: number;
}

interface Update {
  i: string; // game id
  p: string; // player id
  b: number; // rating before
  a: number; // rating after
  g: number; // games before
  d: number; // delta
}

export interface SettleOutcome {
  /** Nothing left to work out. */
  done: boolean;
  /** Counted games read. */
  walked: number;
  /** Games whose moves were worked out (again). */
  recomputed: number;
}

/** The statement that moves the ratings epoch on: in the same batch as anything that leaves ratings to recompute. */
export function bumpRatingsEpoch(db: SqlDatabase): SqlStatement {
  return db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'ratings_epoch'");
}

async function epochNow(db: SqlDatabase): Promise<number> {
  const row = await db.prepare("SELECT value FROM counters WHERE name = 'ratings_epoch'").first<{ value: number }>();
  return row?.value ?? 0;
}

/** Each player's state just before P: their last counted game's (rating after it, games played with it), or the start. */
async function statesBefore(db: SqlDatabase, players: string[], p: Point): Promise<Map<string, State>> {
  const out = new Map<string, State>();
  for (let i = 0; i < players.length; i += 200) {
    const chunk = players.slice(i, i + 200);
    const { results } = await db
      .prepare(
        `SELECT j.value AS player_id,
           (SELECT gp.rating_after FROM game_players gp
              WHERE gp.player_id = j.value AND gp.counted = 1 AND gp.rating_after IS NOT NULL
                AND (gp.played_at < ?2 OR (gp.played_at = ?2 AND gp.ord < ?3))
              ORDER BY gp.played_at DESC, gp.ord DESC LIMIT 1) AS rating,
           (SELECT gp.games_before FROM game_players gp
              WHERE gp.player_id = j.value AND gp.counted = 1 AND gp.rating_after IS NOT NULL
                AND (gp.played_at < ?2 OR (gp.played_at = ?2 AND gp.ord < ?3))
              ORDER BY gp.played_at DESC, gp.ord DESC LIMIT 1) AS games_before
         FROM json_each(?1) AS j`,
      )
      .bind(JSON.stringify(chunk), p.playedAt, p.ord)
      .all<{ player_id: string; rating: number | null; games_before: number | null }>();
    for (const r of results) {
      out.set(r.player_id, r.rating === null || r.games_before === null ? { rating: DEFAULT_RATING, games: 0 } : { rating: r.rating, games: r.games_before + 1 });
    }
  }
  return out;
}

async function gamesFrom(db: SqlDatabase, from: Point, inclusive: boolean, limit: number): Promise<GameRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, played_at, ord, is_team, rotating, weight FROM games
       WHERE counted = 1 AND (played_at > ?1 OR (played_at = ?1 AND ord ${inclusive ? '>=' : '>'} ?2))
       ORDER BY played_at, ord LIMIT ?3`,
    )
    .bind(from.playedAt, from.ord, limit)
    .all<GameRow>();
  return results;
}

/**
 * Each player's state just before their own point (a per-player statesBefore): their last counted, worked-out game
 * before it, or the start.
 */
async function statesAt(db: SqlDatabase, wanted: Array<{ p: string; a: number; o: number }>): Promise<Map<string, State>> {
  const out = new Map<string, State>();
  for (let i = 0; i < wanted.length; i += 200) {
    const { results } = await db
      .prepare(
        `WITH w AS (SELECT json_extract(j.value, '$.p') AS p, json_extract(j.value, '$.a') AS a, json_extract(j.value, '$.o') AS o
                    FROM json_each(?1) AS j)
         SELECT w.p AS player_id,
           (SELECT gp.rating_after FROM game_players gp
              WHERE gp.player_id = w.p AND gp.counted = 1 AND gp.rating_after IS NOT NULL
                AND (gp.played_at < w.a OR (gp.played_at = w.a AND gp.ord < w.o))
              ORDER BY gp.played_at DESC, gp.ord DESC LIMIT 1) AS rating,
           (SELECT gp.games_before FROM game_players gp
              WHERE gp.player_id = w.p AND gp.counted = 1 AND gp.rating_after IS NOT NULL
                AND (gp.played_at < w.a OR (gp.played_at = w.a AND gp.ord < w.o))
              ORDER BY gp.played_at DESC, gp.ord DESC LIMIT 1) AS games_before
         FROM w`,
      )
      .bind(JSON.stringify(wanted.slice(i, i + 200)))
      .all<{ player_id: string; rating: number | null; games_before: number | null }>();
    for (const r of results) {
      out.set(r.player_id, r.rating === null || r.games_before === null ? { rating: DEFAULT_RATING, games: 0 } : { rating: r.rating, games: r.games_before + 1 });
    }
  }
  return out;
}

/**
 * The counted games after `from` that one of `players` played, or that have a move not worked out yet - the only
 * games whose moves can change while the players whose stored moves may be wrong are these few (indexes:
 * game_players_player and game_players_unrated).
 */
async function frontierGames(db: SqlDatabase, players: string[], from: Point, inclusive: boolean, limit: number): Promise<GameRow[]> {
  const cmp = inclusive ? '>=' : '>';
  const { results } = await db
    .prepare(
      `SELECT g.id, g.played_at, g.ord, g.is_team, g.rotating, g.weight FROM games g
       WHERE g.counted = 1 AND (g.played_at > ?1 OR (g.played_at = ?1 AND g.ord ${cmp} ?2))
         AND g.id IN (
           SELECT gp.game_id FROM game_players gp
           WHERE gp.player_id IN (SELECT j.value FROM json_each(?3) AS j) AND gp.counted = 1
             AND (gp.played_at > ?1 OR (gp.played_at = ?1 AND gp.ord ${cmp} ?2))
           UNION
           SELECT gp.game_id FROM game_players gp
           WHERE gp.counted = 1 AND gp.rating_after IS NULL
             AND (gp.played_at > ?1 OR (gp.played_at = ?1 AND gp.ord ${cmp} ?2)))
       ORDER BY g.played_at, g.ord LIMIT ?4`,
    )
    .bind(from.playedAt, from.ord, JSON.stringify(players), limit)
    .all<GameRow>();
  return results;
}

async function playersOf(db: SqlDatabase, gameIds: string[]): Promise<Map<string, PlayerRow[]>> {
  const { results } = await db
    .prepare(
      `SELECT game_id, player_id, won, rating_before, rating_after, games_before, delta FROM game_players
       WHERE game_id IN (SELECT j.value FROM json_each(?1) AS j)`,
    )
    .bind(JSON.stringify(gameIds))
    .all<PlayerRow>();
  const out = new Map<string, PlayerRow[]>();
  for (const r of results) {
    const list = out.get(r.game_id);
    if (list) list.push(r);
    else out.set(r.game_id, [r]);
  }
  // (the order the rules see the players in doesn't change anyone's move; sorted for a stable walk)
  for (const list of out.values()) list.sort((a, b) => (a.player_id < b.player_id ? -1 : a.player_id > b.player_id ? 1 : 0));
  return out;
}

/** Where the replay has to start: the earliest unworked counted game or dirty point - null when there's nothing to do. */
async function workToDo(db: SqlDatabase): Promise<{ start: Point; dirty: Map<string, Point> } | null> {
  const { results: dirtyRows } = await db.prepare('SELECT player_id, played_at, ord FROM rating_dirty').all<{ player_id: string; played_at: number; ord: number }>();
  const unworked = await db
    .prepare('SELECT played_at, ord FROM game_players WHERE counted = 1 AND rating_after IS NULL ORDER BY played_at, ord LIMIT 1')
    .first<{ played_at: number; ord: number }>();
  const dirty = new Map<string, Point>(dirtyRows.map((r) => [r.player_id, { playedAt: r.played_at, ord: r.ord }]));
  let start: Point | null = unworked ? { playedAt: unworked.played_at, ord: unworked.ord } : null;
  for (const p of dirty.values()) if (start === null || before(p, start)) start = p;
  return start === null ? null : { start, dirty };
}

/**
 * Works out every rating move that needs it (see the top of this file), within `budget` games walked. Safe to call
 * any time, from anywhere, as often as wanted: with nothing to do it costs two small reads.
 */
export async function settleRatings(db: SqlDatabase, now: number, budget = SETTLE_BUDGET): Promise<SettleOutcome> {
  let walked = 0;
  let recomputed = 0;
  // Games read by every pass of this call, the ones whose write lost to a concurrent change included: the budget
  // bounds what one call costs (security review 2026-12-07 - before, each lost round walked a whole budget again, up
  // to MAX_ROUNDS times: someone recording games without pause could make one request read 6 x 20,000 games, past a
  // Worker's D1 query allowance, and never let a replay write).
  let read = 0;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (round > 0 && read >= budget) break;
    const epoch = await epochNow(db);
    const work = await workToDo(db);
    if (!work) return { done: true, walked, recomputed };
    const left = Math.max(PAGE, budget - read);
    const pass = await walk(db, work.start, work.dirty, left);
    read += pass.walked;
    const statements: SqlStatement[] = [
      // (refused - rolling the whole batch back - when anything that leaves ratings to recompute happened since the epoch was read)
      db.prepare("UPDATE counters SET value = CASE WHEN value = ?1 THEN value + 1 ELSE NULL END WHERE name = 'ratings_epoch'").bind(epoch),
    ];
    for (let i = 0; i < pass.updates.length; i += WRITE_CHUNK) {
      statements.push(
        db
          .prepare(
            `UPDATE game_players SET
               rating_before = json_extract(j.value, '$.b'), rating_after = json_extract(j.value, '$.a'),
               games_before = json_extract(j.value, '$.g'), delta = json_extract(j.value, '$.d')
             FROM json_each(?1) AS j
             WHERE game_players.game_id = json_extract(j.value, '$.i') AND game_players.player_id = json_extract(j.value, '$.p')`,
          )
          .bind(JSON.stringify(pass.updates.slice(i, i + WRITE_CHUNK))),
      );
    }
    // (2026-12-09, the end of the evening - the owner's D4: "rating moves over 50 points at once" go on the player's
    // "Changes to my record" - src/record-changes.ts: once per game and player, written with the move itself)
    const jumps = pass.updates.filter((u) => Math.abs(u.d) > RATING_JUMP_POINTS);
    for (let i = 0; i < jumps.length; i += WRITE_CHUNK) {
      statements.push(
        db
          .prepare(
            `INSERT INTO record_changes (player_id, space_id, game_id, kind, actor_user_id, role, reason, ref_id, amount, created_at)
             SELECT json_extract(j.value, '$.p'), g.space_id, g.id, 'rating_jump', NULL, NULL, NULL, NULL, json_extract(j.value, '$.d'), ?2
             FROM json_each(?1) AS j JOIN games g ON g.id = json_extract(j.value, '$.i')
             WHERE NOT EXISTS (SELECT 1 FROM record_changes rc WHERE rc.game_id = g.id AND rc.kind = 'rating_jump' AND rc.player_id = json_extract(j.value, '$.p'))`,
          )
          .bind(JSON.stringify(jumps.slice(i, i + WRITE_CHUNK).map((u) => ({ i: u.i, p: u.p, d: u.d }))), now),
      );
    }
    // the dirty marks read are dealt with; a walk cut short leaves the players still affected (and the dirty ones it
    // didn't reach yet) dirty from the next game on, so the next pass starts after where this one stopped
    if (pass.cleared.length > 0) {
      statements.push(db.prepare('DELETE FROM rating_dirty WHERE player_id IN (SELECT j.value FROM json_each(?1) AS j)').bind(JSON.stringify(pass.cleared)));
    }
    if (pass.carryOn.length > 0) {
      statements.push(
        db
          .prepare(
            `INSERT INTO rating_dirty (player_id, played_at, ord)
             SELECT json_extract(j.value, '$.p'), json_extract(j.value, '$.a'), json_extract(j.value, '$.o') FROM json_each(?1) AS j WHERE true
             ON CONFLICT (player_id) DO UPDATE SET played_at = excluded.played_at, ord = excluded.ord
               WHERE (excluded.played_at, excluded.ord) < (rating_dirty.played_at, rating_dirty.ord)`,
          )
          .bind(JSON.stringify(pass.carryOn)),
      );
    }
    const touched = [...pass.touched];
    for (let i = 0; i < touched.length; i += WRITE_CHUNK) statements.push(refreshPlayerRatings(db, touched.slice(i, i + WRITE_CHUNK), now));
    try {
      await db.batch(statements);
    } catch (err) {
      if (err instanceof Error && /constraint failed/i.test(err.message)) continue; // someone changed something meanwhile: read again
      throw err;
    }
    walked += pass.walked;
    recomputed += pass.recomputed;
    // (reached the end: anything left now came after this pass read - one more round looks; cut short: carry on
    // while the budget lasts)
    if (pass.stoppedAt && read >= budget) return { done: false, walked, recomputed };
  }
  return { done: (await workToDo(db)) === null, walked, recomputed };
}

/** player_ratings for these players, from their latest worked-out counted game (the start without one). */
export function refreshPlayerRatings(db: SqlDatabase, players: string[], now: number): SqlStatement {
  return db
    .prepare(
      `INSERT INTO player_ratings (player_id, rating, games, updated_at)
       SELECT j.value,
         COALESCE((SELECT gp.rating_after FROM game_players gp
                   WHERE gp.player_id = j.value AND gp.counted = 1 AND gp.rating_after IS NOT NULL
                   ORDER BY gp.played_at DESC, gp.ord DESC LIMIT 1), ?2),
         COALESCE((SELECT gp.games_before + 1 FROM game_players gp
                   WHERE gp.player_id = j.value AND gp.counted = 1 AND gp.rating_after IS NOT NULL
                   ORDER BY gp.played_at DESC, gp.ord DESC LIMIT 1), 0),
         ?3
       FROM json_each(?1) AS j WHERE EXISTS (SELECT 1 FROM players p WHERE p.id = j.value)
       ON CONFLICT (player_id) DO UPDATE SET rating = excluded.rating, games = excluded.games, updated_at = excluded.updated_at`,
    )
    .bind(JSON.stringify(players), DEFAULT_RATING, now);
}

interface Pass {
  updates: Update[];
  touched: Set<string>;
  /** The dirty marks read: they all go, and carryOn puts back what is still to do. */
  cleared: string[];
  carryOn: Array<{ p: string; a: number; o: number }>;
  /** The last game walked when the budget ran out (null: the walk reached the end). */
  stoppedAt: Point | null;
  walked: number;
  recomputed: number;
}

async function walk(db: SqlDatabase, start: Point, dirty: Map<string, Point>, budget: number): Promise<Pass> {
  // The players whose stored moves may be wrong from here on are the affected (their rating or games played, as the
  // walk has them, differ from what the stored rows say) and the dirty ones not reached yet. The walk FOLLOWS every
  // player who has been one of those in this pass (the frontier: it only grows, so a player falling back in step and
  // out again doesn't make it fetch again) and keeps its own state (book) for them, reading every game of theirs.
  // Everyone else's stored moves are right up to the game at hand, so their state at a game is read from their own
  // row there (its rating_before / games_before), or - a move not worked out yet - from their last worked-out game
  // before it.
  const book = new Map<string, State>();
  const affected = new Set<string>();
  const forced = new Map(dirty);
  const followed = new Set<string>(dirty.keys());
  const updates: Update[] = [];
  const touched = new Set<string>(dirty.keys());
  let walked = 0;
  let recomputed = 0;
  let cursor: Point = start;
  let inclusive = true;
  let last: Point | null = null;
  let refetches = 0;
  pages: for (;;) {
    if (walked >= budget) break;
    const frontier = [...followed];
    const scan = frontier.length > FRONTIER_MAX || refetches >= MAX_REFETCHES;
    const want = Math.min(scan ? PAGE : FRONTIER_PAGE, budget - walked);
    const page = scan ? await gamesFrom(db, cursor, inclusive, want) : await frontierGames(db, frontier, cursor, inclusive, want);
    if (page.length === 0) {
      last = null;
      break;
    }
    const rows = await playersOf(db, page.map((g) => g.id));
    // states to read first: a dirty player met before the walk knows them (their state before the start), and anyone
    // else's first move not worked out yet in this page (their state before that game)
    const fromStart = new Set<string>();
    const unworkedAt = new Map<string, Point>();
    for (const g of page) {
      for (const r of rows.get(g.id) ?? []) {
        if (followed.has(r.player_id)) {
          if (!book.has(r.player_id)) fromStart.add(r.player_id);
        } else if (r.rating_after === null && !unworkedAt.has(r.player_id)) {
          unworkedAt.set(r.player_id, { playedAt: g.played_at, ord: g.ord });
        }
      }
    }
    const earlier = await statesBefore(db, [...fromStart], start);
    const unworkedStates = await statesAt(db, [...unworkedAt].map(([p, pt]) => ({ p, a: pt.playedAt, o: pt.ord })));
    for (let index = 0; index < page.length; index++) {
      const g = page[index]!;
      const at: Point = { playedAt: g.played_at, ord: g.ord };
      const players = rows.get(g.id) ?? [];
      const needs = players.some(
        (r) => r.rating_after === null || affected.has(r.player_id) || (forced.has(r.player_id) && !before(at, forced.get(r.player_id)!)),
      );
      if (!needs) {
        // (its stored moves are right: the followed players move on with them)
        for (const r of players) if (followed.has(r.player_id)) book.set(r.player_id, { rating: r.rating_after!, games: r.games_before! + 1 });
        continue;
      }
      recomputed += 1;
      const states = new Map<string, State>();
      for (const r of players) {
        const id = r.player_id;
        let s = book.get(id);
        if (!s && followed.has(id)) s = earlier.get(id) ?? (await statesBefore(db, [id], start)).get(id);
        if (!s && r.rating_after !== null && r.rating_before !== null && r.games_before !== null) s = { rating: r.rating_before, games: r.games_before };
        if (!s) {
          const pt = unworkedAt.get(id);
          s = pt && pt.playedAt === at.playedAt && pt.ord === at.ord ? unworkedStates.get(id) : (await statesAt(db, [{ p: id, a: at.playedAt, o: at.ord }])).get(id);
        }
        states.set(id, s ?? { rating: DEFAULT_RATING, games: 0 });
      }
      const mini: RatingBook = {};
      for (const r of players) {
        const s = states.get(r.player_id)!;
        mini[r.player_id] = { name: r.player_id, rating: s.rating, gamesPlayed: s.games, history: [] };
      }
      const applied = rateGame(mini, {
        ts: msToTs(g.played_at),
        winners: players.filter((r) => r.won === 1).map((r) => r.player_id),
        losers: players.filter((r) => r.won === 0).map((r) => r.player_id),
        team: g.is_team === 1,
        rotating: g.rotating === 1,
        weight: g.weight,
      });
      if (applied.length !== players.length) throw new Error(`game ${g.id} could not be rated`);
      const moved = new Map(applied.map((c) => [c.key, c]));
      let grew = false;
      for (const r of players) {
        const s = states.get(r.player_id)!;
        const c = moved.get(r.player_id)!;
        const next: Update = { i: g.id, p: r.player_id, b: c.rating - c.delta, a: c.rating, g: s.games, d: c.delta };
        if (r.rating_before !== next.b || r.rating_after !== next.a || r.games_before !== next.g || r.delta !== next.d) updates.push(next);
        touched.add(r.player_id);
        if (forced.has(r.player_id) && !before(at, forced.get(r.player_id)!)) forced.delete(r.player_id);
        // affected: the walk's state differs from what the stored row said after this game
        if (r.rating_after !== next.a || r.games_before !== next.g) {
          affected.add(r.player_id);
          if (!followed.has(r.player_id)) {
            followed.add(r.player_id);
            grew = true;
          }
        } else affected.delete(r.player_id);
        if (followed.has(r.player_id)) book.set(r.player_id, { rating: next.a, games: next.g + 1 });
      }
      // Following the frontier only, a player who just joined it may have games later in this page's span - or after
      // it, if this was its last game - that the page didn't fetch: fetch again from just after this game (a short
      // page no longer means the end).
      if (!scan && grew) {
        if (index < page.length - 1) refetches += 1;
        walked += page.length; // (every game fetched counts against the budget, the ones fetched again too)
        cursor = at;
        inclusive = false;
        last = cursor;
        continue pages;
      }
    }
    walked += page.length;
    const tail = page[page.length - 1]!;
    cursor = { playedAt: tail.played_at, ord: tail.ord };
    inclusive = false;
    if (page.length < want) {
      last = null; // the end
      break;
    }
    last = cursor;
  }
  const stoppedAt = last;
  // Reached the end: every dirty mark read is dealt with (a player with no counted game after their point keeps the
  // state they had before it - refreshed with the others). Cut short at game G: the players still affected, and the
  // dirty players it didn't reach, are dirty again - from just after G (a mark before G with no game of theirs up to
  // G means the same there), or from their own later point - so the next pass starts after G.
  const carryOn: Array<{ p: string; a: number; o: number }> = [];
  if (stoppedAt) {
    const after = { a: stoppedAt.playedAt, o: stoppedAt.ord + 1 };
    for (const id of affected) carryOn.push({ p: id, ...after });
    for (const [id, pt] of forced) {
      if (affected.has(id)) continue;
      carryOn.push(before(stoppedAt, pt) ? { p: id, a: pt.playedAt, o: pt.ord } : { p: id, ...after });
    }
  }
  return { updates, touched, cleared: [...dirty.keys()], carryOn, stoppedAt, walked, recomputed };
}

/**
 * Every rating from nothing, as replayRatings() over every counted game in (played_at, ord) order would give it -
 * for tests and the super managers' check: { ratings: player id -> { rating, games }, moves: game id -> player id ->
 * { before, after, gamesBefore, delta } }. Reads every counted game (fine for a check, not for every request).
 */
export async function storedRatings(db: SqlDatabase): Promise<{
  ratings: Map<string, State>;
  moves: Map<string, Map<string, { before: number | null; after: number | null; gamesBefore: number | null; delta: number | null }>>;
}> {
  const { results: rated } = await db.prepare('SELECT player_id, rating, games FROM player_ratings').all<{ player_id: string; rating: number; games: number }>();
  const ratings = new Map(rated.map((r) => [r.player_id, { rating: r.rating, games: r.games }]));
  const { results } = await db
    .prepare('SELECT game_id, player_id, rating_before, rating_after, games_before, delta FROM game_players WHERE counted = 1')
    .all<{ game_id: string; player_id: string; rating_before: number | null; rating_after: number | null; games_before: number | null; delta: number | null }>();
  const moves = new Map<string, Map<string, { before: number | null; after: number | null; gamesBefore: number | null; delta: number | null }>>();
  for (const r of results) {
    const m = moves.get(r.game_id) ?? new Map();
    m.set(r.player_id, { before: r.rating_before, after: r.rating_after, gamesBefore: r.games_before, delta: r.delta });
    moves.set(r.game_id, m);
  }
  return { ratings, moves };
}

/** Every counted game as js/lib/rating.js takes it, in (played_at, ord) order - what the stored ratings must equal replayed. */
export async function countedGamesForReplay(db: SqlDatabase): Promise<Array<{ id: string; ts: string; winners: string[]; losers: string[]; team: boolean; rotating: boolean; weight: number }>> {
  const { results: games } = await db
    .prepare('SELECT id, played_at, ord, is_team, rotating, weight FROM games WHERE counted = 1 ORDER BY played_at, ord')
    .all<GameRow>();
  const rows = games.length ? await playersOf(db, games.map((g) => g.id)) : new Map<string, PlayerRow[]>();
  return games.map((g) => {
    const players = rows.get(g.id) ?? [];
    return {
      id: g.id,
      ts: msToTs(g.played_at),
      winners: players.filter((r) => r.won === 1).map((r) => r.player_id),
      losers: players.filter((r) => r.won === 0).map((r) => r.player_id),
      team: g.is_team === 1,
      rotating: g.rotating === 1,
      weight: g.weight,
    };
  });
}

/** A Club's own ratings: games read a page at a time. */
const CLUB_ONLY_PAGE = 2_000;

/**
 * A Club's own ratings (2026-12-07, the owner: "i want to be able to see the leaderboard by Club it should use the
 * score, events and performances of the players when they were performing in the Club"): the same rules replayed over
 * this Club's counted games alone - everyone from the start, nothing from other Clubs - before `to`, in (played_at,
 * ord) order, as the one rating's walk takes them. Worked out when asked (its Leaderboard), nothing stored: what it
 * reads is the Club's games and their players, a page at a time.
 */
export async function clubOnlyRatings(db: SqlDatabase, spaceId: string, to: number): Promise<Map<string, State>> {
  const states = new Map<string, State>();
  let after = { at: -1, ord: -1 };
  for (;;) {
    const { results } = await db
      .prepare(
        `SELECT g.id, g.played_at, g.ord, g.is_team, g.rotating, g.weight, gp.player_id, gp.won
           FROM (SELECT id, played_at, ord, is_team, rotating, weight FROM games
                  WHERE space_id = ?1 AND counted = 1 AND played_at < ?2 AND (played_at, ord) > (?3, ?4)
                  ORDER BY played_at, ord LIMIT ?5) AS g
           JOIN game_players gp ON gp.game_id = g.id
          ORDER BY g.played_at, g.ord, gp.player_id`,
      )
      .bind(spaceId, to, after.at, after.ord, CLUB_ONLY_PAGE)
      .all<GameRow & { player_id: string; won: number }>();
    let i = 0;
    let games = 0;
    while (i < results.length) {
      const g = results[i]!;
      const players: Array<{ player_id: string; won: number }> = [];
      while (i < results.length && results[i]!.id === g.id) players.push(results[i++]!);
      games += 1;
      after = { at: g.played_at, ord: g.ord };
      const mini: RatingBook = {};
      for (const r of players) {
        const s = states.get(r.player_id) ?? { rating: DEFAULT_RATING, games: 0 };
        mini[r.player_id] = { name: r.player_id, rating: s.rating, gamesPlayed: s.games, history: [] };
      }
      const applied = rateGame(mini, {
        ts: msToTs(g.played_at),
        winners: players.filter((r) => r.won === 1).map((r) => r.player_id),
        losers: players.filter((r) => r.won === 0).map((r) => r.player_id),
        team: g.is_team === 1,
        rotating: g.rotating === 1,
        weight: g.weight,
      });
      const moved = new Map(applied.map((c) => [c.key, c]));
      for (const r of players) {
        const c = moved.get(r.player_id);
        if (c) states.set(r.player_id, { rating: c.rating, games: (states.get(r.player_id)?.games ?? 0) + 1 });
      }
    }
    if (games < CLUB_ONLY_PAGE) return states;
  }
}
