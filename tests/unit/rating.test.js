// The rating rules (js/lib/rating.js) - and the replay of a club's games giving exactly the ratings
// the app made from them before the rules moved there (accounts/test/fixtures/rating-replay.json,
// from tests/probe_rating_lib.js --write-fixture).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const R = require("../../js/lib/rating.js");
const raceMath = require("../../js/lib/race-math.js");
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= (tol || 1e-12), a + " vs " + b);
const json = (x) => JSON.parse(JSON.stringify(x));
const entry = (name, rating, gamesPlayed, history) => ({ name, rating, gamesPlayed, history: history || [] });
const TS = "2026-10-01T20:00:00.000Z";
const sum = (book) => Object.keys(book).reduce((s, k) => s + book[k].rating, 0);

test("the scale: 400 to start, 20 games provisional, 24 then 8 a game, 500 points of history", () => {
  assert.equal(R.DEFAULT_RATING, 400);
  assert.equal(R.PROVISIONAL_GAMES, 20);
  assert.equal(R.K_PROVISIONAL, 24);
  assert.equal(R.K_ESTABLISHED, 8);
  assert.equal(R.HISTORY_CAP, 500);
});

test("expected score: race-math's eloExpectedScore (100 points = 2 to 1)", () => {
  near(R.expectedScore(500, 400), 2 / 3);
  [[400, 400], [431, 612], [900, 0], [355.5, 401.25]].forEach(([a, b]) => assert.equal(R.expectedScore(a, b), raceMath.eloExpectedScore(a, b)));
});

test("K: 24 for the first 20 games, 8 after", () => {
  assert.equal(R.kFactor(0), 24);
  assert.equal(R.kFactor(19), 24);
  assert.equal(R.kFactor(20), 8);
  assert.equal(R.kFactor(undefined), 8); // (an entry without a count: not provisional - as the app always read it)
});

test("weight: a rack 1, a race by the square root of its racks, Straight Pool by 14 balls a rack, at most 3", () => {
  assert.equal(R.gameWeight("8ball", 1, "rack"), 1);
  assert.equal(R.gameWeight("9ball", 5, "rack"), Math.sqrt(5));
  assert.equal(R.gameWeight("8ball", 9, "rack"), 3);
  assert.equal(R.gameWeight("8ball", 15, "rack"), 3);
  assert.equal(R.gameWeight("straight", 100, "points"), Math.sqrt(100 / 14));
  assert.equal(R.gameWeight("straight", 150, "points"), 3);
  assert.equal(R.gameWeight("straight", 3, "points"), 1);
  assert.equal(R.gameWeight("9ball38", 38, "points"), 1);
  assert.equal(R.gameWeight("onepocket", 8, "balls"), 1);
});

test("weight: a game saved without its unit takes its game type's (a target of 1 is a rack)", () => {
  assert.equal(R.gameWeight("9ball", 3, undefined, "rack"), Math.sqrt(3));
  assert.equal(R.gameWeight("straight", 100, undefined, "points"), Math.sqrt(100 / 14));
  assert.equal(R.gameWeight("straight", 1, undefined, "points"), 1);
  assert.equal(R.gameWeight("custom", 4, undefined, undefined), 2); // (no type known: a rack)
});

test("league weight: the racks played - APA 9-Ball's points by 10", () => {
  assert.equal(R.leagueMatchWeight({ format: "apa8ball" }, { scoreA: 5, scoreB: 3 }), Math.sqrt(8));
  assert.equal(R.leagueMatchWeight({ format: "apa9ball" }, { scoreA: 38, scoreB: 22 }), Math.sqrt(6));
  assert.equal(R.leagueMatchWeight({ format: "apa9ball" }, { scoreA: 4, scoreB: 0 }), 1);
  assert.equal(R.leagueMatchWeight(null, { scoreA: 20, scoreB: 1 }), 3);
});

test("names: any case, an accent typed two ways, two spaces - one player; ids (exact) as they are", () => {
  const book = { "José": entry("José", 450, 3), "Jo Bob": entry("Jo Bob", 410, 1) };
  assert.equal(R.findKey(book, "josé"), "José");
  assert.equal(R.findKey(book, "  jo   BOB "), "Jo Bob");
  assert.equal(R.findKey(book, "Nobody"), null);
  assert.equal(R.findKey(book, "josé", { exact: true }), null);
  assert.equal(R.findKey(book, "José", { exact: true }), "José");
  assert.equal(R.findKey({ "u-1": entry("u-1", 400, 0) }, "U-1", { exact: true }), null);
  assert.equal(R.capitalizeName("bob  mcDonald"), "Bob McDonald");
});

test("one on one: two newcomers +12 / -12, the book not touched", () => {
  const book = {};
  assert.deepEqual(R.pairwise(book, "Kai", "Lin", 1), [{ name: "Kai", delta: 12 }, { name: "Lin", delta: -12 }]);
  assert.deepEqual(book, {});
});

// (the rules as they were before 🛡 a regular against a newcomer - for the tests of everything else, and the fixture
// the app made then)
function withOldRule(fn) {
  const was = R.rules.newcomerFloor;
  R.rules.newcomerFloor = 1;
  try { return fn(); } finally { R.rules.newcomerFloor = was; }
}

test("one on one: one speed - each side's averaged (a regular and a newcomer: 16); the regular moves by a share of it, the newcomer all of it", () => {
  const book = { Reg: entry("Reg", 400, 30) };
  assert.equal(R.pairK(book, "Reg", "Newb"), 16);
  const changes = R.pairwise(book, "Reg", "Newb", 1);
  assert.equal(changes[0].delta, Math.round(8 * 0.2), "the regular: 20% of 8 against no games");
  assert.equal(changes[1].delta, -8, "the newcomer: all of it");
  withOldRule(() => assert.deepEqual(R.pairwise(book, "Reg", "Newb", 1).map((c) => c.delta), [8, -8]));
});

test("🛡 a regular against a newcomer (2026-12-08): 20% of the move against no games, rising to all of it at 20 games", () => {
  assert.deepEqual([0, 5, 10, 15, 20, 45].map((g) => Math.round(R.moveShare(30, g) * 100) / 100), [0.2, 0.4, 0.6, 0.8, 1, 1]);
  assert.equal(R.moveShare(19, 0), 1, "a newcomer moves all of it, whoever they play");
  assert.equal(R.moveShare(20, 0), 0.2, "20 games: a regular");
  // a strong newcomer at 400 beats a regular at 600: +13 for the newcomer, -3 for the regular (it was -13)
  const book = { Reg: entry("Reg", 600, 50) };
  assert.deepEqual(R.pairwise(book, "Newb", "Reg", 1).map((c) => c.delta), [13, -3]);
  // ...the regular's win counts as little (no farming newcomers): 16 * (1 - 0.8) = 3.2, then 20% of it
  assert.deepEqual(R.pairwise(book, "Reg", "Newb", 1).map((c) => c.delta), [1, -3]);
  // 10 games in: 60%
  const ten = { Reg: entry("Reg", 600, 50), Mid: entry("Mid", 400, 10) };
  assert.deepEqual(R.pairwise(ten, "Mid", "Reg", 1).map((c) => c.delta), [13, -Math.round(16 * 0.8 * 0.6)]);
  // the knob: the tests of the app as it was set it to 1
  withOldRule(() => assert.equal(R.moveShare(30, 0), 1));
});

test("🛡 ...in every way a game is rated: a free-for-all by the one they're measured against, teams by the other side's games averaged", () => {
  const book = { Reg: entry("Reg", 500, 40), Old: entry("Old", 500, 40) };
  // free-for-all: Reg beats two newcomers - measured against the strongest of them (no games): 20%
  const ffa = R.multiWay(book, ["Reg"], ["Ned", "Nia"], 1);
  const full = withOldRule(() => R.multiWay(book, ["Reg"], ["Ned", "Nia"], 1));
  assert.equal(ffa[0].delta, Math.round(full[0].delta * 0.2 / 1) || Math.round(((8 + 24) / 2) * (1 - R.expectedScore(500, 400)) * 0.2));
  assert.deepEqual(ffa.slice(1), full.slice(1), "the newcomers: all of it");
  // a team game: two regulars beat two newcomers - each regular 20% of the stake, the newcomers all of it
  const stake = ((8 + 8 + 24 + 24) / 4) * (1 - R.expectedScore(500, 400));
  assert.deepEqual(R.team(book, ["Reg", "Old"], ["Ned", "Nia"], 1).map((c) => c.delta), [Math.round(stake * 0.2), Math.round(stake * 0.2), -Math.round(stake), -Math.round(stake)]);
  // Rotating Teams: the same share, at each one's own speed
  const e = R.expectedScore(500, 400);
  assert.deepEqual(R.rotatingTeams(book, ["Reg", "Old"], ["Ned", "Nia"], 1).map((c) => c.delta), [Math.round(8 * (1 - e) * 0.2), Math.round(8 * (1 - e) * 0.2), -Math.round(24 * (1 - e)), -Math.round(24 * (1 - e))]);
  // two regulars: nothing changes
  assert.deepEqual(R.pairwise(book, "Reg", "Old", 1), withOldRule(() => R.pairwise(book, "Reg", "Old", 1)));
});

test("one on one: the favourite wins less, the underdog more; a longer game more", () => {
  const book = { Hi: entry("Hi", 600, 5), Lo: entry("Lo", 400, 5) };
  assert.equal(R.pairwise(book, "Hi", "Lo", 1)[0].delta, Math.round(24 * (1 - 0.8)));
  assert.equal(R.pairwise(book, "Lo", "Hi", 1)[0].delta, Math.round(24 * 0.8));
  assert.equal(R.pairwise({}, "Mo", "Ned", R.gameWeight("straight", 100, "points"))[0].delta, 32);
});

test("free-for-all: each player once, against the strongest on the other side", () => withOldRule(() => {
  const book = { Ann: entry("Ann", 450, 25), Ben: entry("Ben", 500, 5), Cal: entry("Cal", 380, 5) };
  const changes = R.multiWay(book, ["Ann"], ["Ben", "Cal"], 1);
  const vsBen = R.expectedScore(450, 500);
  assert.deepEqual(changes, [
    { name: "Ann", delta: Math.round(((8 + 24) / 2) * (1 - vsBen)) },
    { name: "Ben", delta: -Math.round(((24 + 8) / 2) * R.expectedScore(500, 450)) },
    { name: "Cal", delta: -Math.round(((24 + 8) / 2) * R.expectedScore(380, 450)) }
  ]);
}));

test("free-for-all: a name twice sees its first move (as the app's entry moved in place)", () => {
  const changes = R.multiWay({}, ["Kim"], ["Lou", "lou"], 1);
  assert.equal(changes.length, 3);
  assert.equal(changes[1].delta, -12);
  assert.equal(changes[2].delta, -Math.round(24 * R.expectedScore(388, 400)));
  // exact keys: two players
  const exact = R.multiWay({}, ["k"], ["l", "L"], 1, { exact: true });
  assert.equal(exact[1].delta, exact[2].delta);
});

test("team game: the team wins and loses together - one stake, one speed, the points add up", () => withOldRule(() => {
  const book = { Ola: entry("Ola", 480, 25) };
  const changes = R.team(book, ["Ola", "Pia"], ["Quin", "Rex"], 1);
  const k = (8 + 24 + 24 + 24) / 4;
  const d = Math.round(k * (1 - R.expectedScore((480 + 400) / 2, 400)));
  assert.deepEqual(changes.map((c) => c.delta), [d, d, -d, -d]);
}));

test("🔁 Rotating Teams: each player's own speed; the losers lose the winners' stake", () => withOldRule(() => {
  const book = { Ola: entry("Ola", 400, 25) };
  const changes = R.rotatingTeams(book, ["Ola", "Tam"], ["Uma", "Vic"], 1);
  assert.deepEqual(changes.map((c) => c.delta), [4, 12, -12, -12]);
}));

test("a game's way: team / rotating / free-for-all / one on one; a side with nobody: not rated", () => {
  const book = { Ola: entry("Ola", 400, 25) };
  const g = (extra) => Object.assign({ ts: TS, winners: ["Ola", "Tam"], losers: ["Uma", "Vic"], weight: 1 }, extra);
  assert.deepEqual(R.gameChanges(book, g({ team: true })), R.team(book, ["Ola", "Tam"], ["Uma", "Vic"], 1));
  assert.deepEqual(R.gameChanges(book, g({ team: true, rotating: true })), R.rotatingTeams(book, ["Ola", "Tam"], ["Uma", "Vic"], 1));
  assert.deepEqual(R.gameChanges(book, g({})), R.multiWay(book, ["Ola", "Tam"], ["Uma", "Vic"], 1));
  assert.deepEqual(R.gameChanges(book, { ts: TS, winners: ["A"], losers: ["B"] }), R.pairwise(book, "A", "B", 1));
  assert.deepEqual(R.gameChanges(book, { ts: TS, winners: ["A"], losers: [] }), []);
  assert.deepEqual(R.rateGame(book, { ts: TS, winners: [], losers: ["B"] }), []);
});

test("rated into the book: history points stamped with the game, games played counted", () => {
  const book = {};
  const applied = R.rateGame(book, { ts: TS, winners: ["kai"], losers: ["Lin"], weight: 1 });
  assert.deepEqual(applied, [{ name: "kai", key: "kai", delta: 12, rating: 412 }, { name: "Lin", key: "Lin", delta: -12, rating: 388 }]);
  assert.deepEqual(book.kai, { name: "kai", rating: 412, gamesPlayed: 1, history: [{ ts: TS, rating: 412, delta: 12, fromGame: true }] });
  R.rateGame(book, { ts: "2026-10-01T21:00:00.000Z", winners: ["Lin"], losers: ["KAI"], weight: 1 });
  assert.equal(book.kai.gamesPlayed, 2);
  assert.equal(Object.keys(book).length, 2);
  assert.equal(sum(book), 800);
});

test("a history keeps its last 500 points (options.historyCap: another number)", () => {
  const book = {};
  for (let i = 0; i < 510; i++) R.bump(book, "A", 1, "t" + String(i).padStart(4, "0"));
  assert.equal(book.A.history.length, 500);
  assert.equal(book.A.gamesPlayed, 510);
  assert.equal(book.A.history[0].ts, "t0010");
  R.bump(book, "B", 1, "x", { historyCap: 0 });
  assert.equal(book.B.history.length, 0);
});

test("a rating set by hand: a point, not a game", () => {
  const book = { Hal: entry("Hal", 400, 3) };
  R.setRating(book, "hal", 520, TS);
  assert.deepEqual(book.Hal, { name: "Hal", rating: 520, gamesPlayed: 3, history: [{ ts: TS, rating: 520, delta: 120 }] });
});

test("undo: revertGame puts the book back exactly as before the game", () => {
  const book = { Ann: entry("Ann", 430, 22, [{ ts: "a", rating: 430, delta: 5, fromGame: true }]), Ben: entry("Ben", 380, 4) };
  const before = json(book);
  R.rateGame(book, { ts: TS, winners: ["Ann"], losers: ["Ben", "Cal"], weight: 2 });
  assert.notDeepEqual(json(book), before);
  assert.equal(R.revertGame(book, ["Ann", "Ben", "Cal"], TS), true);
  assert.deepEqual(json(book).Ann, before.Ann);
  assert.deepEqual(json(book).Ben, before.Ben);
  assert.deepEqual(book.Cal, entry("Cal", 400, 0)); // (the newcomer's entry stays, at the start)
  assert.equal(R.revertGame(book, ["Ann"], TS), false);
});

test("a day restarted: revertSince takes back every point from then on, games and by hand", () => {
  const book = {};
  R.rateGame(book, { ts: "2026-10-01T10:00:00.000Z", winners: ["A"], losers: ["B"] });
  R.rateGame(book, { ts: "2026-10-02T10:00:00.000Z", winners: ["B"], losers: ["A"] });
  R.setRating(book, "A", 450, "2026-10-02T11:00:00.000Z");
  const popped = R.revertSince(book, Date.parse("2026-10-02T00:00:00.000Z"));
  assert.deepEqual(Object.keys(popped), ["A", "B"]);
  assert.equal(popped.A.length, 2);
  assert.deepEqual([book.A.rating, book.A.gamesPlayed, book.B.rating, book.B.gamesPlayed], [412, 1, 388, 1]);
});

test("a game deleted: retract takes its point out of the middle, the later points move with it", () => {
  const book = {};
  R.rateGame(book, { ts: "t1", winners: ["A"], losers: ["B"] });
  R.rateGame(book, { ts: "t2", winners: ["B"], losers: ["A"] });
  const later = book.A.history[1].rating;
  const removed = R.retract(book, "t1");
  assert.equal(removed.A[0].delta, 12);
  assert.equal(book.A.history.length, 1);
  assert.equal(book.A.history[0].rating, later - 12);
  assert.equal(book.A.rating, later - 12);
  assert.equal(book.A.gamesPlayed, 1);
});

test("case variants: \"bob\" and \"Bob\" one player - games played summed, the latest point's rating", () => {
  const out = R.consolidateCaseVariants({
    bob: entry("bob", 430, 5, [{ ts: "b", rating: 430, delta: 30, fromGame: true }]),
    Bob: entry("Bob", 415, 25, [{ ts: "a", rating: 415, delta: -15, fromGame: true }]),
    zed: entry("zed", 377, 2),
    Ann: entry("Ann", 400, 0)
  });
  assert.equal(out.changed, true);
  assert.deepEqual(Object.keys(out.ratings), ["Bob", "Zed", "Ann"]);
  assert.deepEqual([out.ratings.Bob.rating, out.ratings.Bob.gamesPlayed, out.ratings.Bob.history.map((h) => h.ts).join()], [430, 30, "a,b"]);
  assert.equal(R.consolidateCaseVariants({ Ann: entry("Ann", 400, 0) }).changed, false);
});

test("replay: the games in time order whatever order they come in; a rating set by hand after a game at the same instant", () => {
  const events = [
    { ts: "2026-10-01T20:02:00.000Z", winners: ["B"], losers: ["A"], weight: 1 },
    { ts: "2026-10-01T20:01:00.000Z", winners: ["A"], losers: ["B"], weight: 2 },
    { ts: "2026-10-01T20:01:00.000Z", manual: true, name: "B", rating: 300 },
    { ts: "2026-10-01T20:03:00.000Z", manual: true, name: "A", rating: 400, reset: true },
    { winners: ["A"], losers: ["B"] } // (no time: left out)
  ];
  const a = R.replay(events), b = R.replay(events.slice().reverse());
  assert.deepEqual(json(a), json(b));
  assert.deepEqual(a.ratings.B.history.map((h) => [h.delta, !!h.fromGame]), [[-24, true], [-76, false], [Math.round(24 * (1 - R.expectedScore(300, 424))), true]]);
  assert.deepEqual([a.ratings.A.rating, a.ratings.A.gamesPlayed], [400, 0]);
  assert.deepEqual(Object.keys(a.rated), ["2026-10-01T20:01:00.000Z", "2026-10-01T20:02:00.000Z"]);
  assert.deepEqual(a.games.map((g) => g.changes.map((c) => c.name + c.delta).join()), ["A24,B-24", "B" + a.games[1].changes[0].delta + ",A" + a.games[1].changes[1].delta]);
});

test("replay = the same games rated one by one", () => {
  const games = [];
  const names = ["Ann", "Ben", "Cal", "Dee"];
  for (let i = 0; i < 60; i++) games.push({ ts: "2026-10-01T" + String(10 + Math.floor(i / 6)).padStart(2, "0") + ":" + String((i % 6) * 10).padStart(2, "0") + ":00.000Z", winners: [names[i % 4]], losers: [names[(i + 1 + (i % 3)) % 4]], weight: 1 + (i % 3) / 2 });
  const book = {};
  games.forEach((g) => R.rateGame(book, g));
  assert.deepEqual(json(R.replay(games).ratings), json(book));
  // (the points add up only while nobody's a regular against a newcomer - the rules as they were)
  withOldRule(() => {
    const old = {};
    games.forEach((g) => R.rateGame(old, g));
    assert.equal(sum(old), 1600);
  });
});

test("replay from a book given (options.ratings): it isn't changed", () => {
  const start = { Ann: entry("Ann", 600, 40) };
  const copy = json(start);
  const out = R.replay([{ ts: TS, winners: ["Ben"], losers: ["Ann"] }], { ratings: start });
  assert.deepEqual(start, copy);
  assert.ok(out.ratings.Ann.rating < 600);
});

// (made by the app before 🛡 a regular against a newcomer: replayed under the rules as they were)
test("the club's games replayed give exactly the ratings the app made from them (accounts/test/fixtures/rating-replay.json)", () => withOldRule(() => {
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "accounts", "test", "fixtures", "rating-replay.json"), "utf8"));
  // the weights as the server will work them out, from each game's own fields
  fixture.events.forEach((e) => {
    if (e.manual) return;
    const w = e.league ? R.leagueMatchWeight({ format: e.league }, e) : R.gameWeight(e.gameType, e.target, e.unit);
    assert.equal(e.weight, w, e.ts);
  });
  const out = R.replay(fixture.events);
  assert.deepEqual(json(out.ratings), fixture.expected.ratings);
  assert.deepEqual(Object.keys(out.rated), fixture.expected.rated);
  // ...and by ids, matched exactly (the server's way)
  const id = (n) => "player-" + n.toLowerCase();
  const byId = R.replay(fixture.events.map((e) => (e.manual ? Object.assign({}, e, { name: id(e.name) }) : Object.assign({}, e, { winners: e.winners.map(id), losers: e.losers.map(id) }))), { exact: true });
  Object.keys(fixture.expected.ratings).forEach((n) => {
    const want = fixture.expected.ratings[n], got = byId.ratings[id(n)];
    assert.deepEqual([got.rating, got.gamesPlayed, json(got.history)], [want.rating, want.gamesPlayed, want.history], n);
  });
}));
