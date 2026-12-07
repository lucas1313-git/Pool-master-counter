// The app's rating rules on the server (docs/clubs-design.md "Ratings": one rating everywhere,
// computed by the server from every game in every Club). Not a copy: js/lib/rating.js itself, the
// file the app runs, so a game moves its players' ratings here exactly as on a device.
//
// It's a plain-JS UMD file (the app loads it with a <script> tag), typed by js/lib/rating.d.ts. Node
// imports it as CommonJS (the repo root's package.json is "type": "commonjs"): the default import is
// its module.exports, the whole API. Only the default import: Node can't see names through the UMD
// wrapper, so `import { replay } from '../../js/lib/rating.js'` fails when the module loads (and
// TypeScript doesn't catch it) - import from this file instead. wrangler's esbuild bundles it the
// same way (its CommonJS interop) for the Workers runtime: test/workers-rating.ts runs it there.
//
// The server keys ratings by player id (players.id), so every call here matches keys exactly
// (options.exact) - two ids that differ only in case are two players, unlike the app's names.
import ratingLib from '../../js/lib/rating.js';

export type RatingBook = ratingLib.RatingBook;
export type RatingEntry = ratingLib.RatingEntry;
export type RatingPoint = ratingLib.RatingPoint;
export type RatingGame = ratingLib.RatingGame;
export type ManualRating = ratingLib.ManualRating;
export type RatingEvent = ratingLib.RatingEvent;
export type RatingChange = ratingLib.RatingChange;
export type AppliedChange = ratingLib.AppliedChange;
export type ReplayOptions = ratingLib.ReplayOptions;
export type ReplayResult = ratingLib.ReplayResult;

/** The whole library, as the app has it (its own name matching - for app-shaped data only). */
export const rating = ratingLib;

export const DEFAULT_RATING = ratingLib.DEFAULT_RATING;
export const PROVISIONAL_GAMES = ratingLib.PROVISIONAL_GAMES;

/** How much a game counts (1 = a rack): its game type, target and unit, as stored with it. */
export function gameWeight(gameType: string, target: number | null, unit: string | null, typeUnit?: string | null): number {
  return ratingLib.gameWeight(gameType, target, unit, typeUnit);
}

/** How much a league match counts: its racks played (APA 9-Ball: points / 10). */
export function leagueMatchWeight(format: string | null, scoreA: number, scoreB: number): number {
  return ratingLib.leagueMatchWeight({ format: format ?? undefined }, { scoreA, scoreB });
}

// (a player id is a book key: a plain object's - never "__proto__", never empty)
function checkIds(ids: readonly string[]): void {
  for (const id of ids) {
    if (typeof id !== 'string' || id === '' || id === '__proto__') throw new TypeError(`not a player id: ${JSON.stringify(id)}`);
  }
}

function checkEvents(events: readonly RatingEvent[]): void {
  for (const e of events) {
    if (e.manual) checkIds([e.name]);
    else checkIds([...e.winners, ...e.losers]);
  }
}

/**
 * Every rating from nothing (or from `options.ratings`), replaying the games - and ratings set by
 * hand - in time order: what the stored ratings must always equal. `games` gives each rated game's
 * moves (rating_before = rating - delta, rating_after = rating).
 */
export function replayRatings(events: readonly RatingEvent[], options: Omit<ReplayOptions, 'exact'> = {}): ReplayResult {
  checkEvents(events);
  return ratingLib.replay(events, { ...options, exact: true });
}

/** One game rated into `book` (changed in place), as it's recorded - its moves, in order. */
export function rateGame(book: RatingBook, game: RatingGame): AppliedChange[] {
  checkEvents([game]);
  return ratingLib.rateGame(book, game, { exact: true });
}
