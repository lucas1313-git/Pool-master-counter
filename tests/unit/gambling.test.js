// 💰 Gambling's money rules (js/lib/gambling.js) - on games shaped like js/lib/night-timeline.js racks() gives them,
// from each player's saved copies (PLAYER_STATS) and the open session (state.gameHistory).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../../js/lib/gambling.js");
const N = require("../../js/lib/night-timeline.js");

const at = (day, hh, mm) => new Date(day + "T" + String(hh).padStart(2, "0") + ":" + String(mm || 0).padStart(2, "0") + ":00").toISOString();
const rack = (ts, type, winners, losers, balls) => ({ ts, g: { ts, gameType: type, gameLabel: type, ballsLeftOnTable: balls === undefined ? null : balls }, winners, losers });
const S = (o) => G.normalize(Object.assign({ players: ["Luc", "Bob", "Cid"], from: "2026-12-01" }, o || {}), "2026-12-29");

test("normalize: the defaults - balls counted at 1 a ball, $, every game (no day to count from), nobody marked", () => {
  const s = G.normalize(null);
  assert.deepEqual(s, { countBalls: true, ballPrice: 1, winPrices: {}, currency: "$", from: "", players: [], excluded: [], payments: [] });
  const t = G.normalize({ ballPrice: "0,5", winPrices: { "8ball": "2", bad: -1 }, currency: "  €  ", players: ["Bob", "Bob", "", 3], payments: [{ id: "p", ts: "x", from: "A", to: "A", amount: 5 }, { id: "q", ts: "y", from: "A", to: "B", amount: "0" }] }, "2026-12-29");
  assert.equal(t.ballPrice, 0.5);
  assert.deepEqual(t.winPrices, { "8ball": 2 });
  assert.equal(t.currency, "€");
  assert.deepEqual(t.players, ["Bob"]);
  assert.deepEqual(t.payments, [], "a payment to oneself, or of nothing, is dropped");
});

test("prices: a win is 1 point, 9-ball and 10-ball $5; balls left at $1 each, never in 9-ball / 10-ball / snooker", () => {
  const s = S();
  assert.equal(G.winPrice("8ball", s), 1);
  assert.equal(G.winPrice("9ball", s), 5);
  assert.equal(G.winPrice("10ball", s), 5);
  assert.deepEqual(G.gamePrice({ gameType: "8ball", ballsLeftOnTable: 3 }, s), { win: 1, balls: 3, ballsAmount: 3, total: 4 });
  assert.deepEqual(G.gamePrice({ gameType: "9ball", ballsLeftOnTable: 3 }, s), { win: 5, balls: 0, ballsAmount: 0, total: 5 });
  assert.equal(G.gamePrice({ gameType: "8ball", ballsLeftOnTable: 3 }, S({ countBalls: false })).total, 1, "balls off: the win alone");
  assert.equal(G.gamePrice({ gameType: "8ball", ballsLeftOnTable: 4 }, S({ ballPrice: 0.25, winPrices: { "8ball": 2 } })).total, 3);
});

test("ledger: only marked players, from the day set on (none set: every game), a left-out game kept but moving nothing", () => {
  const racks = [
    rack(at("2026-11-30", 21), "8ball", ["Luc"], ["Bob"], 2), // (before the day set)
    rack(at("2026-12-26", 20), "8ball", ["Luc"], ["Bob"], 3), // Bob owes Luc 4
    rack(at("2026-12-26", 20, 10), "8ball", ["Luc"], ["Dee"], 5), // (Dee isn't marked)
    rack(at("2026-12-26", 20, 20), "9ball", ["Bob"], ["Luc"], 4), // Luc owes Bob 5
    rack(at("2026-12-26", 20, 30), "8ball", ["Bob"], ["Luc"], 6) // left out
  ];
  const s = S({ excluded: [at("2026-12-26", 20, 30)] });
  const L = G.ledger(racks, s);
  assert.equal(L.entries.length, 3);
  assert.equal(L.entries[2].excluded, true);
  assert.deepEqual(L.entries[2].moves, []);
  assert.equal(G.owed(L.entries, "Bob", "Luc"), -1, "Bob owed Luc 4, Luc owed Bob 5: Luc owes Bob 1");
  assert.equal(G.owed(L.entries, "Luc", "Bob"), 1);
  assert.deepEqual(G.balances(L.entries).map((b) => [b.from, b.to, b.amount]), [["Luc", "Bob", 1]]);
  assert.deepEqual(L.players, ["Bob", "Luc"]);
  // (no day set: the game before it counts too - Bob owes 3 more)
  assert.equal(G.owed(G.ledger(racks, S({ from: "", excluded: s.excluded })).entries, "Luc", "Bob"), -2);
});

test("a team game: each loser owes the price, split among the winners; three beaten: each owes the winner", () => {
  const s = S({ players: ["Luc", "Bob", "Cid", "Dee"] });
  const L = G.ledger([rack(at("2026-12-26", 20), "8ball", ["Luc", "Cid"], ["Bob", "Dee"], 3)], s);
  assert.deepEqual(L.entries[0].moves, [
    { from: "Bob", to: "Luc", amount: 2 }, { from: "Bob", to: "Cid", amount: 2 },
    { from: "Dee", to: "Luc", amount: 2 }, { from: "Dee", to: "Cid", amount: 2 }
  ]);
  const M = G.ledger([rack(at("2026-12-26", 20), "9ball", ["Luc"], ["Bob", "Cid", "Dee"])], s);
  assert.equal(G.owed(M.entries, "Luc", null), -15, "Luc is owed 5 by each of the three");
  // (only the marked ones: Dee not marked - Bob alone pays, the whole of it to Luc)
  const O = G.ledger([rack(at("2026-12-26", 20), "8ball", ["Luc", "Dee"], ["Bob"], 1)], S());
  assert.deepEqual(O.entries[0].moves, [{ from: "Bob", to: "Luc", amount: 2 }]);
});

test("payments: take off the debt - a part, then the rest; the history's running balance", () => {
  const racks = [rack(at("2026-12-26", 20), "8ball", ["Luc"], ["Bob"], 4), rack(at("2026-12-26", 21), "9ball", ["Luc"], ["Bob"])];
  const s = S({ payments: [{ id: "p1", ts: at("2026-12-27", 12), from: "Bob", to: "Luc", amount: 6 }] });
  let L = G.ledger(racks, s);
  assert.equal(G.owed(L.entries, "Bob", "Luc"), 4, "5 + 5 owed, 6 paid");
  const h = G.history(L.entries, "Bob", "Luc");
  assert.deepEqual(h.map((r) => [r.entry.kind, r.delta, r.balance]), [["game", 5, 5], ["game", 5, 10], ["payment", -6, 4]]);
  s.payments.push({ id: "p2", ts: at("2026-12-28", 12), from: "Bob", to: "Luc", amount: 4, all: true });
  L = G.ledger(racks, s);
  assert.equal(G.owed(L.entries, "Bob", "Luc"), 0);
  assert.deepEqual(G.balances(L.entries), []);
  // (Luc's side of it, against everyone: the same, the other way)
  assert.deepEqual(G.history(L.entries, "Luc", null).map((r) => r.balance), [-5, -10, -4, 0]);
});

test("balances: each pair once, the largest first, with the wins and balls behind it", () => {
  const racks = [
    rack(at("2026-12-26", 20), "8ball", ["Luc"], ["Bob"], 3),
    rack(at("2026-12-26", 20, 10), "8ball", ["Luc"], ["Bob"], 2),
    rack(at("2026-12-26", 20, 20), "8ball", ["Cid"], ["Bob"], 0),
    rack(at("2026-12-26", 20, 30), "8ball", ["Bob"], ["Luc"], 1)
  ];
  const b = G.balances(G.ledger(racks, S()).entries);
  assert.deepEqual(b, [
    { from: "Bob", to: "Luc", amount: 5, wins: 2, balls: 5, lost: 1 },
    { from: "Bob", to: "Cid", amount: 1, wins: 1, balls: 0, lost: 0 }
  ]);
});

test("night-timeline racks(): every day's games once - a winner's and a loser's copy made one, the open session's too", () => {
  const ts1 = at("2026-12-26", 20), ts2 = at("2026-12-27", 21), ts3 = at("2026-12-29", 19);
  const g = (ts, result, winners, opp, mates, balls) => ({ ts, gameType: "8ball", gameLabel: "8-Ball", result, winnerNames: winners, opponentNames: opp, teammateNames: mates || [], ballsLeftOnTable: balls });
  const src = {
    playerStats: {
      Luc: { sessions: [{ date: "2026-12-26", games: [g(ts1, "won", ["Luc"], ["Bob"], [], 3)] }, { date: "2026-12-27", games: [g(ts2, "lost", ["Bob"], ["Bob"], [], 2)] }] },
      Bob: { sessions: [{ date: "2026-12-26", games: [g(ts1, "lost", ["Luc"], ["Luc"], [], 3)] }, { date: "2026-12-27", games: [g(ts2, "won", ["Bob"], ["Luc"], [], 2)] }] }
    },
    gameHistory: [{ ts: ts3, gameType: "9ball", gameLabel: "9-Ball", winnerNames: ["Luc"], opponentNames: ["Bob"] }]
  };
  const r = N.racks(src);
  assert.deepEqual(r.map((x) => [x.ts, x.winners, x.losers]), [[ts1, ["Luc"], ["Bob"]], [ts2, ["Bob"], ["Luc"]], [ts3, ["Luc"], ["Bob"]]]);
  assert.equal(N.racks(src, "2026-12-27").length, 1, "one day: that day's");
  const L = G.ledger(r, S());
  assert.equal(G.owed(L.entries, "Bob", "Luc"), 4 + 5 - 3, "Bob: 4 (a win + 3 balls) + 5 (9-ball), Luc: 3 (a win + 2 balls)");
});

test("fuzzy: the whole name, its start, a word's start, inside, then the letters in order - accents and case aside", () => {
  const list = ["Bob Smith", "Bobby", "Rob", "Marc-André", "Jo-Ann Bobet", "Cid"];
  assert.deepEqual(G.fuzzy("bob", list), ["Bob Smith", "Bobby", "Jo-Ann Bobet"]);
  assert.deepEqual(G.fuzzy("smi", list), ["Bob Smith"]);
  assert.deepEqual(G.fuzzy("marc andre", list), ["Marc-André"]);
  assert.deepEqual(G.fuzzy("bs", list), ["Bob Smith"], "the letters in order");
  assert.deepEqual(G.fuzzy("bb", ["Bob Smith", "Bobby"]), ["Bobby", "Bob Smith"], "the tighter first");
  assert.deepEqual(G.fuzzy("", ["A", "B"]), ["A", "B"]);
  assert.deepEqual(G.fuzzy("zzz", list), []);
});
