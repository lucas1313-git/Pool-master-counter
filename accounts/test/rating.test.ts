// The app's rating rules on the server (src/rating.ts, which imports js/lib/rating.js - the file the
// app itself runs): a club's games replayed by player id give exactly the ratings js/app.js made from
// them (test/fixtures/rating-replay.json, written from the app by tests/probe_rating_lib.js
// --write-fixture: one on one at every weight, free-for-alls, team games, Rotating Teams, an old team
// game, APA league matches, a rating set by hand and a reset). The same on the Workers runtime:
// test/workers-rating.ts.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_RATING, gameWeight, leagueMatchWeight, rateGame, rating, replayRatings, type RatingBook, type RatingGame } from '../src/rating.ts';
import { differences, eventsById, fixture, idOf, plain } from './rating-helpers.ts';

describe('ratings on the server: js/lib/rating.js through src/rating.ts', () => {
  // (the fixture was made by the app before 🛡 a regular against a newcomer - 2026-12-08: replayed under the rules as
  // they were; the share itself: tests/unit/rating.test.js)
  it(`replays the club's games by player id: every rating, games played and history point ${fixture.app} made`, () => {
    const was = rating.rules.newcomerFloor;
    rating.rules.newcomerFloor = 1;
    try {
      const result = replayRatings(eventsById(fixture.events));
      assert.deepEqual(differences(result.ratings), []);
      assert.deepEqual(Object.keys(result.rated), fixture.expected.rated);
    } finally {
      rating.rules.newcomerFloor = was;
    }
  });

  it("works out each game's weight from its own stored fields, as the app did", () => {
    for (const e of fixture.events) {
      if (e.manual) continue;
      const w = e.league ? leagueMatchWeight(e.league, e.scoreA ?? 0, e.scoreB ?? 0) : gameWeight(e.gameType ?? '', e.target ?? null, e.unit ?? null);
      assert.equal(w, e.weight, e.ts);
    }
  });

  it('gives each rated game its moves: every player\'s rating before and after', () => {
    const result = replayRatings(eventsById(fixture.events));
    assert.equal(result.games.length, fixture.events.filter((e) => !e.manual).length);
    assert.deepEqual(result.games[0]!.changes.map((c) => [c.key, c.rating - c.delta, c.rating]), [
      [idOf('Ann'), DEFAULT_RATING, DEFAULT_RATING + 12],
      [idOf('Gus'), DEFAULT_RATING, DEFAULT_RATING - 12],
    ]);
  });

  it('rates recorded games into a book one at a time, in time order = the replay', () => {
    const book: RatingBook = {};
    // (the fixture lists the league matches after the other games - the replay sorts, one at a time doesn't)
    const games = eventsById(fixture.events.filter((e) => !e.manual)).sort((a, b) => a.ts.localeCompare(b.ts));
    for (const g of games) rateGame(book, g as RatingGame);
    assert.deepEqual(plain(book), plain(replayRatings(games).ratings));
  });

  it('keeps two ids that differ only in case apart (the app would merge two such names)', () => {
    const game = { ts: '2026-12-07T20:00:00.000Z', winners: ['abc'], losers: ['ABC'], weight: 1 };
    assert.deepEqual(Object.keys(replayRatings([game]).ratings), ['abc', 'ABC']);
    assert.deepEqual(Object.keys(rating.replay([game]).ratings), ['abc']);
  });

  it('refuses a key that is no player id', () => {
    assert.throws(() => replayRatings([{ ts: '2026-12-07T20:00:00.000Z', winners: ['__proto__'], losers: ['x'] }]), TypeError);
    assert.throws(() => rateGame({}, { ts: '2026-12-07T20:00:00.000Z', winners: [''], losers: ['x'] }), TypeError);
  });
});
