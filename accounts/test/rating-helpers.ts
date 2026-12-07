// The club's games for the rating tests (test/rating.test.ts in Node, test/workers-rating.ts on the
// Workers runtime): test/fixtures/rating-replay.json, written from the app by
// tests/probe_rating_lib.js --write-fixture - the games as js/lib/rating.js takes them and the
// ratings js/app.js made from them before the rules moved to js/lib/rating.js.
import { readFileSync } from 'node:fs';
import type { ManualRating, RatingBook, RatingEvent, RatingGame } from '../src/rating.ts';

export type FixtureGame = RatingGame & { gameType?: string; target?: number; unit?: string; league?: string; scoreA?: number; scoreB?: number };

export interface RatingFixture {
  /** The app the expected ratings came from ("js/app.js at <commit>"). */
  app: string;
  events: Array<FixtureGame | ManualRating>;
  expected: { ratings: RatingBook; rated: string[] };
}

export const fixture = JSON.parse(readFileSync(new URL('./fixtures/rating-replay.json', import.meta.url), 'utf8')) as RatingFixture;

/** The app keys ratings by name; the server by player id. */
export const idOf = (name: string): string => `pl_${name.toLowerCase()}`;

export function eventsById(events: readonly RatingEvent[]): RatingEvent[] {
  return events.map((e) => (e.manual ? { ...e, name: idOf(e.name) } : { ...e, winners: e.winners.map(idOf), losers: e.losers.map(idOf) }));
}

/** As saved (JSON): no undefined keys, -0 as 0 - how the app's ratings were read back. */
export const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** Each expected player's rating, games played and history, against a book keyed by id. Returns the differences. */
export function differences(book: RatingBook): string[] {
  const out: string[] = [];
  const names = Object.keys(fixture.expected.ratings);
  if (Object.keys(book).length !== names.length) out.push(`${Object.keys(book).length} players, expected ${names.length}`);
  for (const name of names) {
    const want = fixture.expected.ratings[name]!;
    const got = book[idOf(name)];
    if (!got) {
      out.push(`${name}: missing`);
      continue;
    }
    const a = JSON.stringify(plain({ rating: got.rating, gamesPlayed: got.gamesPlayed, history: got.history }));
    const b = JSON.stringify({ rating: want.rating, gamesPlayed: want.gamesPlayed, history: want.history });
    if (a !== b) out.push(`${name}: ${got.rating}/${got.gamesPlayed}, expected ${want.rating}/${want.gamesPlayed}`);
  }
  return out;
}
