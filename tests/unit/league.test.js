// League standings and merging (js/lib/league.js).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/lib/league.js");
const clone = (x) => JSON.parse(JSON.stringify(x));
const member = (name) => ({ name, skillLevel: 5, matchesPlayed: 0, matchesWon: 0, leaguePoints: 0 });
let n = 0;
const match = (a, b, winner, pa, pb, extra) => Object.assign({ id: "m" + ++n, ts: "2026-10-2" + (n % 9) + "T20:00:00.000Z", playerA: a, playerB: b, winner, leaguePointsA: pa, leaguePointsB: pb, season: 1, week: 1 }, extra || {});
const table = (l) => l.members.map((m) => m.name + ":" + m.matchesWon + "-" + (m.matchesPlayed - m.matchesWon) + "/" + m.leaguePoints).sort().join(" ");
const base = () => { const l = { id: "x", members: ["Ann", "Ben", "Cat"].map(member), matches: [match("Ann", "Ben", "Ann", 2, 0), match("Ben", "Cat", "Cat", 0, 2)], teams: [], deletedMatchIds: [] }; L.recomputeLeagueStandings(l); return l; };

test("standings are the sum of the matches", () => {
  assert.equal(table(base()), "Ann:1-0/2 Ben:0-2/0 Cat:1-0/2");
});
test("deleting a match and recomputing takes it out of the standings", () => {
  const l = base();
  l.matches.pop();
  L.recomputeLeagueStandings(l);
  assert.equal(table(l), "Ann:1-0/2 Ben:0-1/0 Cat:0-0/0");
});
test("merging another device's copy adds its new matches", () => {
  const a = base(), b = clone(a);
  b.matches.push(match("Ann", "Cat", "Ann", 2, 0));
  const added = L.mergeLeagueInto(a, b);
  assert.equal(added.length, 1);
  assert.equal(a.matches.length, 3);
});
test("merging the same copy twice changes nothing the second time", () => {
  const a = base(), b = clone(a);
  b.matches.push(match("Ann", "Cat", "Ann", 2, 0));
  L.mergeLeagueInto(a, clone(b));
  const before = table(a);
  assert.equal(L.mergeLeagueInto(a, clone(b)).length, 0);
  assert.equal(table(a), before);
});
test("a match deleted on one device stays deleted after a merge", () => {
  const a = base(), b = clone(a);
  const gone = a.matches[0].id;
  a.deletedMatchIds.push(gone);
  a.matches = a.matches.filter((m) => m.id !== gone);
  L.recomputeLeagueStandings(a);
  L.mergeLeagueInto(a, b);
  assert.ok(!a.matches.some((m) => m.id === gone));
});
test("the later edit of a match wins", () => {
  const a = base(), b = clone(a);
  Object.assign(b.matches[1], { winner: "Ben", leaguePointsA: 2, leaguePointsB: 0, editedAt: "2026-10-30T10:00:00.000Z" });
  L.mergeLeagueInto(a, b);
  assert.equal(a.matches.find((m) => m.id === b.matches[1].id).winner, "Ben");
});
test("merging either way round ends with the same standings", () => {
  const a = base(), b = clone(a);
  a.matches.push(match("Ann", "Cat", "Cat", 0, 2));
  b.matches.push(match("Ben", "Ann", "Ben", 2, 0));
  L.recomputeLeagueStandings(a); L.recomputeLeagueStandings(b);
  const ab = clone(a), ba = clone(b);
  L.mergeLeagueInto(ab, clone(b)); L.mergeLeagueInto(ba, clone(a));
  assert.equal(table(ab), table(ba));
});
test("an older league's counts are kept as a baseline, new matches add to them", () => {
  const old = { id: "o", members: [Object.assign(member("Ann"), { matchesPlayed: 4, matchesWon: 3, leaguePoints: 6 }), Object.assign(member("Ben"), { matchesPlayed: 4, matchesWon: 1, leaguePoints: 2 })], matches: [], teams: [] };
  L.takeLeagueStandingsBaseline(old);
  old.matches.push(match("Ben", "Ann", "Ben", 2, 0));
  L.recomputeLeagueStandings(old);
  assert.equal(table(old), "Ann:3-2/6 Ben:2-3/4");
});
test("a season's standings count only that season", () => {
  const l = base();
  l.matches.push(match("Ann", "Ben", "Ben", 0, 2, { season: 2 }));
  const s2 = L.leagueSeasonRows(l, 2);
  assert.deepEqual(s2.map((m) => m.name + ":" + m.matchesWon + "-" + (m.matchesPlayed - m.matchesWon)).sort(), ["Ann:0-1", "Ben:1-0", "Cat:0-0"]);
});
test("a team's points are its members' points", () => {
  const l = base();
  l.teams = [{ id: "t1", name: "Sharks", memberNames: ["Ann", "Cat"] }];
  const t = L.leagueTeamRows(l, l.members).find((x) => x.name === "Sharks");
  assert.equal(t.points, 4);
  assert.equal(L.leagueTeamForMember(l, "Cat").name, "Sharks");
});

// ---- Team matches (a team night on one table) ----
const teamLeague = () => {
  const l = { id: "t", members: ["Ann", "Ben", "Cat", "Dan", "Eve", "Fay"].map(member), deletedMatchIds: [],
    teams: [{ id: "A", name: "Aces", memberNames: ["Ann", "Ben"] }, { id: "B", name: "Bulls", memberNames: ["Cat", "Dan"] }, { id: "C", name: "Cues", memberNames: ["Eve", "Fay"] }],
    teamMatches: [{ id: "tm1", season: 1, week: 1, table: "1", teamA: "A", teamB: "B", planned: 2, startedAt: "2026-10-21T20:00:00.000Z", endedAt: null }],
    matches: [] };
  l.matches.push(match("Ann", "Cat", "Ann", 3, 0, { scoreA: 2, scoreB: 0, teamMatchId: "tm1" }));
  return l;
};
test("a team match's score: individual matches won, racks, still going", () => {
  const l = teamLeague();
  const r = L.teamMatchResult(l, l.teamMatches[0]);
  assert.deepEqual([r.winsA, r.winsB, r.racksA, r.racksB, r.played, r.planned, r.done, r.winner], [1, 0, 2, 0, 1, 2, false, null]);
});
test("an ended team match has a winner - or a tie", () => {
  const l = teamLeague();
  l.matches.push(match("Dan", "Ben", "Dan", 2, 1, { scoreA: 2, scoreB: 1, teamMatchId: "tm1" }));
  l.teamMatches[0].endedAt = "2026-10-21T22:00:00.000Z";
  assert.equal(L.teamMatchResult(l, l.teamMatches[0]).winner, "tie");
  l.matches[1].winner = "Ben";
  assert.equal(L.teamMatchResult(l, l.teamMatches[0]).winner, "A");
});
test("team standings: team matches won first, then individual matches, then points", () => {
  const l = teamLeague();
  l.matches.push(match("Ben", "Dan", "Ben", 2, 0, { scoreA: 2, scoreB: 0, teamMatchId: "tm1" }));
  l.teamMatches[0].endedAt = "2026-10-21T22:00:00.000Z";
  // a week-2 match for the Cues (no team match ended): individual wins only
  l.matches.push(match("Eve", "Cat", "Eve", 3, 0, { scoreA: 2, scoreB: 0, week: 2 }));
  l.matches.push(match("Fay", "Dan", "Fay", 3, 0, { scoreA: 2, scoreB: 0, week: 2 }));
  l.matches.push(match("Eve", "Dan", "Eve", 3, 0, { scoreA: 2, scoreB: 0, week: 2 }));
  const rows = L.leagueTeamStandings(l, 1);
  assert.deepEqual(rows.map((r) => r.name + ":" + r.nightsWon + "-" + r.nightsLost + "/" + r.matchesWon + "-" + r.matchesLost + "/" + r.racksFor + "-" + r.racksAgainst), ["Aces:1-0/2-0/4-0", "Cues:0-0/3-0/6-0", "Bulls:0-1/0-5/0-10"]);
  const week2 = L.leagueTeamStandings(l, 1, 2);
  assert.equal(week2[0].name, "Cues");
  assert.equal(week2.find((r) => r.name === "Aces").matchesWon, 0);
  assert.deepEqual(L.leagueWeeksPlayed(l, 1), [1, 2]);
});
test("a week's player sums", () => {
  const l = teamLeague();
  l.matches.push(match("Ann", "Dan", "Dan", 0, 2, { week: 2 }));
  assert.equal(L.leagueMatchSums(l, 1, 2).Ann.played, 1);
  assert.equal(L.leagueMatchSums(l, 1, 1).Ann.won, 1);
});
test("merging keeps both devices' team matches, an ended copy winning", () => {
  const a = teamLeague(), b = clone(a);
  b.teamMatches[0].endedAt = "2026-10-21T22:00:00.000Z";
  b.teamMatches.push({ id: "tm2", season: 1, week: 1, table: "2", teamA: "C", teamB: "B", planned: 2, startedAt: "2026-10-21T20:05:00.000Z", endedAt: null });
  L.mergeLeagueInto(a, b);
  assert.equal(a.teamMatches.length, 2);
  assert.ok(a.teamMatches.find((t) => t.id === "tm1").endedAt);
});

// ---- 📅 the season's schedule ----
const meetings = (weeks) => { const seen = {}; weeks.forEach((w) => w.forEach((p) => { if (p[1] === null) return; const k = [p[0], p[1]].sort().join("-"); seen[k] = (seen[k] || 0) + 1; })); return seen; };
test("6 teams: 5 weeks, 3 meetings a week, everyone plays everyone once, nobody twice in a week", () => {
  const weeks = L.roundRobinSchedule(["A", "B", "C", "D", "E", "F"], 1);
  assert.equal(weeks.length, 5);
  weeks.forEach((w) => {
    assert.equal(w.length, 3);
    const teams = w.flat();
    assert.equal(new Set(teams).size, 6);
  });
  const m = meetings(weeks);
  assert.equal(Object.keys(m).length, 15);
  assert.ok(Object.values(m).every((c) => c === 1));
});
test("5 teams: a bye each week, last in the week, each team sits out once", () => {
  const weeks = L.roundRobinSchedule(["A", "B", "C", "D", "E"], 1);
  assert.equal(weeks.length, 5);
  const byes = weeks.map((w) => { assert.equal(w[w.length - 1][1], null); return w[w.length - 1][0]; });
  assert.equal(new Set(byes).size, 5);
  assert.equal(Object.keys(meetings(weeks)).length, 10);
});
test("two rounds: home and away, every pair twice, the other way round", () => {
  const weeks = L.roundRobinSchedule(["A", "B", "C", "D"], 2);
  assert.equal(weeks.length, 6);
  assert.ok(Object.values(meetings(weeks)).every((c) => c === 2));
  assert.deepEqual(weeks[3][0], [weeks[0][0][1], weeks[0][0][0]]);
});
test("fewer than two teams: no schedule", () => {
  assert.deepEqual(L.roundRobinSchedule(["A"], 1), []);
});
