// 🏆 The winning shots of a recording (js/lib/winning-shots.js): every game won while it ran, named
// "winning shot [player] vs [player]-[game]-[score]-[time]" (the race score), and its 30-second clip.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const W = require("../../js/lib/winning-shots.js");

// games as the app keeps them (state.gameHistory, newest first), from 7 p.m. local on 2026-11-12
function night(startHour) {
  const live = [];
  let clock = new Date(2026, 10, 12, startHour === undefined ? 19 : startHour, 0).getTime();
  const rack = (o) => {
    clock += (o.gap || 10) * 60000;
    live.unshift({ ts: new Date(clock).toISOString(), gameType: o.gt || "8ball", gameLabel: o.gl || "8-Ball", target: o.target || 1, unit: o.unit || "rack", winnerNames: o.w, opponentNames: o.l,
      isTeam: !!o.team, wonRace: !!o.wonRace, raceInterrupted: !!o.stopped, raceTarget: o.race || 1, scores: o.scores || null, raceTally: o.tally || null,
      raceId: o.raceId, raceTeams: o.teams || null, rotatingTeams: !!o.rotating });
    return clock;
  };
  return { src: { gameHistory: live, playerStats: {} }, rack, now: () => clock };
}
const names = (list) => list.map((w) => w.name);

test("a race to 3 kept with no race score (older games): each rack's winner first, the games won then, the time", () => {
  const n = night();
  const from = n.now();
  n.rack({ w: ["Luc"], l: ["Bob"], race: 3 });
  n.rack({ w: ["Bob"], l: ["Luc"], race: 3 });
  n.rack({ w: ["Luc"], l: ["Bob"], race: 3 });
  const last = n.rack({ w: ["Luc"], l: ["Bob"], race: 3, wonRace: true });
  const wins = W.between(n.src, from, last + 1000);
  assert.deepEqual(names(wins), [
    "winning shot Luc vs Bob-8-Ball-1-0-2026-11-12-19h10m00",
    "winning shot Bob vs Luc-8-Ball-1-1-2026-11-12-19h20m00",
    "winning shot Luc vs Bob-8-Ball-2-1-2026-11-12-19h30m00",
    "winning shot Luc vs Bob-8-Ball-3-1-2026-11-12-19h40m00"
  ]);
  assert.equal(wins[3].at, last);
  assert.deepEqual(wins[1].winners, ["Bob"]);
  assert.deepEqual(wins[1].losers, [["Luc"]]);
});

test("partners, a game on its own with points, open play", () => {
  const n = night();
  const from = n.now();
  n.rack({ w: ["Luc", "Chris"], l: ["Bob", "Kim"], team: 1 });
  n.rack({ w: ["Luc"], l: ["Bob"], gt: "straight", gl: "Straight Pool", unit: "points", target: 100, scores: { Luc: 100, Bob: 45 } });
  n.rack({ w: ["Kim"], l: ["Jo"], gl: "9-Ball", gt: "9ball" });
  const last = n.rack({ w: ["Kim"], l: ["Jo"], gl: "9-Ball", gt: "9ball" });
  assert.deepEqual(names(W.between(n.src, from, last)), [
    "winning shot Luc & Chris vs Bob & Kim-8-Ball-1-0-2026-11-12-19h10m00",
    "winning shot Luc vs Bob-Straight Pool-100-45-2026-11-12-19h20m00",
    "winning shot Kim vs Jo-9-Ball-1-0-2026-11-12-19h30m00",
    "winning shot Kim vs Jo-9-Ball-2-0-2026-11-12-19h40m00"
  ]);
});

// (2026-11-16, the user: "the winning shot names all say 1-0, use the race score")
test("Winner Stays, a race to 7 for the whole line: the race score kept with each rack, not the pairing's 1-0", () => {
  const n = night();
  const from = n.now();
  n.rack({ w: ["Bob"], l: ["Luc"], race: 7, tally: { Bob: 1, Luc: 0 } });
  n.rack({ w: ["Chris"], l: ["Bob"], race: 7, tally: { Bob: 1, Chris: 1 } });
  n.rack({ w: ["Luc"], l: ["Chris"], race: 7, tally: { Luc: 1, Chris: 1 } });
  const last = n.rack({ w: ["Bob"], l: ["Luc"], race: 7, tally: { "bob ": 6, Luc: 3 }, wonRace: true });
  const wins = W.between(n.src, from, last);
  assert.deepEqual(wins.map((w) => w.score), ["1-0", "1-1", "1-1", "6-3"]);
  assert.equal(wins[3].name, "winning shot Bob vs Luc-8-Ball-6-3-2026-11-12-19h40m00");
  assert.deepEqual(wins[3].sides, [{ names: ["Bob"], value: 6 }, { names: ["Luc"], value: 3 }]);
  assert.equal(wins[3].raceTo, 7);
  assert.equal(wins[3].points, false);
  assert.deepEqual(wins.map((w) => w.wonRace), [false, false, false, true]);
});

// (2026-11-26, the user: "when there is a race-to win, the transition could even be the winning
// window" - 🎞 One video's card after it)
test("the race won with a win: kept with it, or its score at the race's length; stopped early isn't; a single game isn't", () => {
  const n = night();
  const from = n.now();
  n.rack({ w: ["Kim"], l: ["Jo"], race: 2, tally: { Kim: 1, Jo: 0 } });
  n.rack({ w: ["Kim"], l: ["Jo"], race: 2, tally: { Kim: 2, Jo: 0 } });
  n.rack({ w: ["Jo"], l: ["Kim"], race: 5, tally: { Kim: 1, Jo: 2 }, stopped: true });
  const last = n.rack({ w: ["Jo"], l: ["Kim"] });
  assert.deepEqual(W.between(n.src, from, last).map((w) => w.wonRace), [false, true, false, false]);
});

test("partners: the team's race score when its players' agree; a points game in a race: its points", () => {
  const n = night();
  const from = n.now();
  n.rack({ w: ["Luc", "Chris"], l: ["Bob", "Kim"], team: 1, race: 5, tally: { Luc: 3, Chris: 3, Bob: 2, Kim: 2 } });
  n.rack({ w: ["Bob", "Kim"], l: ["Luc", "Chris"], team: 1, race: 5, tally: { Luc: 3, Chris: 4, Bob: 3, Kim: 3 } }); // (Chris's own count: one from before)
  const last = n.rack({ w: ["Luc"], l: ["Bob"], gt: "straight", gl: "Straight Pool", unit: "points", target: 50, race: 3, scores: { Luc: 50, Bob: 31 }, tally: { Luc: 1, Bob: 0 } });
  const wins = W.between(n.src, from, last);
  assert.deepEqual(wins.map((w) => w.score), ["3-2", "1-1", "50-31"]);
  assert.equal(wins[2].points, true);
  assert.equal(wins[2].raceTo, null);
});

// (2026-11-26, the user: "the score I see is the +1 from the rack I need to see the race to score
// instead" - Rotating Teams, partners changing every rack: each pair's own wins in the race)
test("Rotating Teams: each pair's own wins in the race, counted - not its players' own, not the pairing's 1-0", () => {
  const n = night();
  const from = n.now();
  const r = { team: 1, rotating: 1, race: 5, raceId: "race-a" };
  n.rack({ ...r, w: ["Luigi", "Luc"], l: ["Vinan", "Suresh"], tally: { Luigi: 1, Luc: 1, Vinan: 0, Suresh: 0 } });
  n.rack({ ...r, w: ["Vinan", "Chris"], l: ["Luc", "Suresh"], tally: { Vinan: 1, Chris: 1, Luc: 1, Suresh: 0 } });
  n.rack({ ...r, w: ["Luc", "Suresh"], l: ["Vinan", "Chris"], tally: { Luc: 2, Suresh: 1, Vinan: 1, Chris: 1 } });
  n.rack({ ...r, w: ["Luc", "Suresh"], l: ["Vinan", "Chris"], tally: { Luc: 3, Suresh: 2, Vinan: 1, Chris: 1 } });
  // (Luigi's and Vinan's own wins agree - 2 - but together they had none)
  const last = n.rack({ ...r, w: ["Luigi", "Vinan"], l: ["Luc", "Suresh"], tally: { Luigi: 2, Vinan: 2, Luc: 3, Suresh: 2 } });
  const wins = W.between(n.src, from, last);
  assert.deepEqual(wins.map((w) => w.score), ["1-0", "1-0", "1-1", "2-1", "1-2"]);
  assert.equal(wins[3].name, "winning shot Luc & Suresh vs Vinan & Chris-8-Ball-2-1-2026-11-12-19h40m00");
  assert.deepEqual(wins.map((w) => w.raceTo), [5, 5, 5, 5, 5]);
});

test("a team race: counted within its own race (its raceId; none kept: since the last race was won)", () => {
  const n = night();
  const from = n.now();
  n.rack({ w: ["Kim", "Jo"], l: ["Bob", "Al"], team: 1, race: 2 });
  n.rack({ w: ["Kim", "Jo"], l: ["Bob", "Al"], team: 1, race: 2, wonRace: true });
  n.rack({ w: ["Kim", "Jo"], l: ["Bob", "Al"], team: 1, race: 3, raceId: "b" });
  n.rack({ w: ["Kim", "Al"], l: ["Bob", "Jo"], team: 1, race: 3, raceId: "c" }); // (🏁 two races at once)
  const last = n.rack({ w: ["Bob", "Al"], l: ["Kim", "Jo"], team: 1, race: 3, raceId: "b" });
  assert.deepEqual(W.between(n.src, from, last).map((w) => w.score), ["1-0", "2-0", "1-0", "1-0", "1-1"]);
});

test("a team game kept with the teams' own count (raceTeams): the board's, as it was", () => {
  const n = night();
  const from = n.now();
  const last = n.rack({ w: ["Luc", "Suresh"], l: ["Vinan", "Chris"], team: 1, rotating: 1, race: 5, raceId: "a",
    tally: { Luc: 4, Suresh: 2, Vinan: 3, Chris: 3 }, teams: [{ names: ["Vinan", "Chris"], wins: 3 }, { names: ["Suresh", "Luc"], wins: 4 }] });
  const wins = W.between(n.src, from, last);
  assert.deepEqual(wins.map((w) => w.score), ["4-3"]);
});

// (2026-11-26, the user: "I would like to see with a similar animation the q-score of the winners going up",
// "on the left I want to see the q-score of the winner(s) and in the right the q-score of the losers")
test("the winners' Q-Scores just before the game and after it, from their rating history (src.ratings) - each side's too", () => {
  const n = night();
  const from = n.now();
  const t1 = n.rack({ w: ["Luc", "Chris"], l: ["Bob", "Kim"], team: 1 });
  const t2 = n.rack({ w: ["Bob"], l: ["Luc"] });
  const iso = (t) => new Date(t).toISOString();
  n.src.ratings = {
    "luc ": { name: "Luc", history: [{ ts: iso(t1 - 3600000), rating: 400, delta: 0 }, { ts: iso(t1), rating: 411.4, delta: 7.2, fromGame: true }, { ts: iso(t2), rating: 405, delta: -6.4, fromGame: true }] },
    Chris: { name: "Chris", history: [{ ts: iso(t1 + 400), rating: 388, fromGame: true }] }, // (no delta, nothing before: left out)
    Bob: { name: "Bob", history: [{ ts: iso(t2 - 60000), rating: 450, delta: 3 }, { ts: iso(t2 + 300), rating: 456, fromGame: true }] }, // (within the second, no delta: the one before)
    Kim: { name: "Kim", history: [{ ts: iso(t1), rating: 380, delta: -7, fromGame: true }] }
  };
  const wins = W.between(n.src, from, t2);
  assert.deepEqual(wins.map((w) => w.ratings), [[{ name: "Luc", from: 404, to: 411 }], [{ name: "Bob", from: 450, to: 456 }]]);
  assert.deepEqual(wins.map((w) => w.sides.map((sd) => sd.ratings)), [
    [[{ name: "Luc", from: 404, to: 411 }], [{ name: "Kim", from: 387, to: 380 }]],
    [[{ name: "Bob", from: 450, to: 456 }], [{ name: "Luc", from: 411, to: 405 }]]
  ]);
  delete n.src.ratings;
  assert.equal(W.between(n.src, from, t2)[0].ratings, undefined);
});

test("the race as it stood at a moment - for a cue's caption", () => {
  const n = night();
  const t1 = n.rack({ w: ["Bob"], l: ["Luc"], race: 3, tally: { Bob: 1, Luc: 0 } });
  const t2 = n.rack({ w: ["Chris"], l: ["Bob"], race: 3, tally: { Bob: 1, Chris: 1 } });
  const t3 = n.rack({ w: ["Bob"], l: ["Chris"], race: 3, tally: { Bob: 3, Chris: 1 }, wonRace: true });
  assert.equal(W.scoreAt(n.src, t1 - 1000), null);
  assert.deepEqual(W.scoreAt(n.src, t2 + 1000), { wins: { bob: 1, luc: 0, chris: 1 }, raceTo: 3, unit: "rack" });
  assert.deepEqual(W.scoreAt(n.src, t3 + 1000).wins, {}); // (won: the next race from 0)
  assert.equal(W.stamp(t3), "2026-11-12-19h30m00");
});

test("only the games won while it recorded - across 5 a.m. too", () => {
  const n = night(3); // 3:10 a.m. on, the night before's pool day
  const t1 = n.rack({ w: ["Luc"], l: ["Bob"] });
  const t2 = n.rack({ w: ["Bob"], l: ["Luc"], gap: 120 }); // 5:10 a.m., the next pool day
  const t3 = n.rack({ w: ["Luc"], l: ["Bob"], gap: 30 });
  assert.deepEqual(W.between(n.src, t1 + 1000, t3 - 1000).map((w) => w.at), [t2]);
  assert.deepEqual(W.between(n.src, t1, t3).map((w) => w.at), [t1, t2, t3]);
  assert.deepEqual(W.between(n.src, t3 + 1, t3 + 3600000), []);
  assert.deepEqual(W.between({}, t1, t3), []);
});

test("its clip: 25 s before the win to 5 s after, inside the recording", () => {
  assert.deepEqual(W.clipSpan(100000, 0, 200000), { startedAt: 75000, endedAt: 105000 });
  assert.deepEqual(W.clipSpan(100000, 90000, 102000), { startedAt: 90000, endedAt: 102000 });
  assert.equal(W.AFTER_MS + W.BEFORE_MS, 30000);
});

// 2026-11-26, the user: "stop the cue about 2 seconds after the last shot finishes ... when the ball
// goes in + 2 seconds" - the camera's shots during the recording (record.html keeps them)
test("its clip with the camera's shots: 30 s ending 2 s after the ball went in", () => {
  const win = 200000;
  // the winning shot: down on it at 150 s, a ball in at 158 s and the last at 161 s, all still at 166 s;
  // the win entered at 200 s; a shot before it, and the racking after the win
  const shots = [
    { beganAt: 100000, aimAt: 101000, endedAt: 112000, shot: true, pockets: [108000] },
    { beganAt: 149000, aimAt: 150000, endedAt: 166000, shot: true, pockets: [158000, 161000] },
    { beganAt: 210000, aimAt: null, endedAt: 260000, shot: true, pockets: [215000, 230000] }
  ];
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots), { startedAt: 133000, endedAt: 163000, ballInAt: 161000, how: "pocket" });
  // no ball seen going in: 2 s after everything was still again
  const still = [{ beganAt: 149000, aimAt: 150000, endedAt: 166000, shot: true, pockets: [] }];
  assert.deepEqual(W.clipSpan(win, 0, 400000, still), { startedAt: 138000, endedAt: 168000, ballInAt: 166000, how: "still" });
  // ...but not still before the win was entered (someone racking straight away): as before
  const busy = [{ beganAt: 149000, aimAt: 150000, endedAt: 230000, shot: true, pockets: [] }];
  assert.deepEqual(W.clipSpan(win, 0, 400000, busy), { startedAt: 175000, endedAt: 205000 });
  // a ball into a pocket after the win was entered (the racking) isn't the one
  const late = [{ beganAt: 149000, aimAt: 150000, endedAt: 230000, shot: true, pockets: [161000, 215000] }];
  assert.equal(W.clipSpan(win, 0, 400000, late).ballInAt, 161000);
  // the last shot more than 3 minutes before the win, or no shots: as before
  assert.deepEqual(W.clipSpan(win, 0, 400000, [{ beganAt: 10000, aimAt: 10000, endedAt: 15000, shot: true, pockets: [12000] }]), { startedAt: 175000, endedAt: 205000 });
  assert.deepEqual(W.clipSpan(win, 0, 400000, []), { startedAt: 175000, endedAt: 205000 });
  assert.deepEqual(W.clipSpan(win, 0, 400000), { startedAt: 175000, endedAt: 205000 });
  // someone leaning over the table (not a shot, no ball in) isn't the winning shot - the one before it is
  const lean = shots.slice(0, 2).concat([{ beganAt: 180000, aimAt: null, endedAt: 184000, shot: false, pockets: [] }]);
  assert.equal(W.clipSpan(win, 0, 400000, lean).ballInAt, 161000);
  // inside the recording
  assert.deepEqual(W.clipSpan(win, 140000, 162000, shots), { startedAt: 140000, endedAt: 162000, ballInAt: 161000, how: "pocket" });
  // the game before won at 170 s: the shot at 150 s was that game's (the camera missed this one's) - as before
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, 170000), { startedAt: 175000, endedAt: 205000 });
  // ...won at 120 s: the shot at 150 s is this one's
  assert.equal(W.clipSpan(win, 0, 400000, shots, 120000).ballInAt, 161000);
});

// 2026-11-26, the user: "i want to be able to control how long before I click on the winner score
// the winning cue will stop, say I click at 4:05:00 and I set 5 seconds ... from the start that is
// [x] seconds before till [x] seconds before the click"
test("its clip with the start and stop chosen: before (or after) the win was entered", () => {
  // entered at 100 s: start 30 s before, stop 5 s before -> 70 s to 95 s
  assert.deepEqual(W.clipSpan(100000, 0, 200000, null, null, { startMs: 30000, stopMs: 5000 }), { startedAt: 70000, endedAt: 95000 });
  // stop 0: the moment it was entered; a minus number: after it (-5000: as before)
  assert.deepEqual(W.clipSpan(100000, 0, 200000, null, null, { startMs: 20000, stopMs: 0 }), { startedAt: 80000, endedAt: 100000 });
  assert.deepEqual(W.clipSpan(100000, 0, 200000, null, null, { startMs: 25000, stopMs: -5000 }), W.clipSpan(100000, 0, 200000));
  // inside the recording
  assert.deepEqual(W.clipSpan(100000, 80000, 200000, null, null, { startMs: 30000, stopMs: 5000 }), { startedAt: 80000, endedAt: 95000 });
  // the camera saw the ball go in (161 s, the win entered at 200 s): as long a clip (25 s), ending 2 s after it
  const shots = [{ beganAt: 149000, aimAt: 150000, endedAt: 166000, shot: true, pockets: [158000, 161000] }];
  assert.deepEqual(W.clipSpan(200000, 0, 400000, shots, null, { startMs: 30000, stopMs: 5000 }), { startedAt: 138000, endedAt: 163000, ballInAt: 161000, how: "pocket" });
  // ...not looked for (ballIn: false): the numbers
  assert.deepEqual(W.clipSpan(200000, 0, 400000, shots, null, { startMs: 30000, stopMs: 5000, ballIn: false }), { startedAt: 170000, endedAt: 195000 });
  // 2026-11-28, the user: "2 s after the last shot ... I want to be able to change the 2": 4 s after it
  assert.deepEqual(W.clipSpan(200000, 0, 400000, shots, null, { startMs: 30000, stopMs: 5000, tailMs: 4000 }), { startedAt: 140000, endedAt: 165000, ballInAt: 161000, how: "pocket" });
});

// 🎱 2026-12-05, the user: "in the last video, the last shot got cut, again" (4 Dec, 8-Ball 2-0: a ball
// in at 15:29:39.8, then the other player's shot from the far end - the 8 in at 48.6, unseen; the win
// entered at 52.0: the clip ended at 41.8) - what the recording showed rolling (server/shot-scan.js
// moved / hidden): never ended before it stopped
test("its clip never ends before the balls stopped rolling - a ball in only decides it when it was the last thing", () => {
  const win = 200000, shots = [{ beganAt: 149000, aimAt: 150000, endedAt: 166000, shot: true, pockets: [158000, 161000] }];
  // the far end's shot at 185 s, no hit or ball in seen there - the balls seen rolling till 188.9 s
  const far = { moved: [[150500, 163000], [185000, 188900]], hidden: [] };
  assert.deepEqual(W.settled(win, far), { at: 188900, how: "moving" });
  assert.deepEqual(W.shotEnd(win, shots, null, far), { at: 188900, how: "moving", ballAt: 161000 });
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, null, null, far), { startedAt: 160900, endedAt: 190900, ballInAt: 188900, how: "moving" });
  // (the tail and the start chosen still go: 4 s after, 25 s long)
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, null, { startMs: 30000, stopMs: 5000, tailMs: 4000 }, far), { startedAt: 167900, endedAt: 192900, ballInAt: 188900, how: "moving" });
  // the balls stopped before the ball in (the last one dropping): the ball in, as before
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, null, null, { moved: [[150500, 160500]], hidden: [] }), { startedAt: 133000, endedAt: 163000, ballInAt: 161000, how: "pocket" });
  // the table hidden after it (someone in front of the camera), the balls not where they lay: when it was seen again
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, null, null, { moved: [[150500, 161500]], hidden: [[162000, 170000]] }), { startedAt: 142000, endedAt: 172000, ballInAt: 170000, how: "unseen" });
  // still rolling when the win was entered: the win, then the tail
  assert.equal(W.clipSpan(win, 0, 400000, shots, null, null, { moved: [[185000, 203000]], hidden: [] }).endedAt, 202000);
  // rolling after the win was entered (the racking) isn't the shot's
  assert.equal(W.clipSpan(win, 0, 400000, shots, null, null, { moved: [[150500, 160500], [205000, 230000]], hidden: [[201000, 204000]] }).endedAt, 163000);
  // ✋ by hand: the numbers
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, null, { startMs: 30000, stopMs: 5000, ballIn: false }, far), { startedAt: 170000, endedAt: 195000 });
  // nothing seen rolling, or not looked at (the camera page's own shots): as before
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, null, null, { moved: [], hidden: [] }), W.clipSpan(win, 0, 400000, shots));
  assert.equal(W.settled(win, null), null);
  // inside the recording
  assert.equal(W.clipSpan(win, 0, 189500, shots, null, null, far).endedAt, 189500);
});

// 2026-12-18, the user: "When I click the win button, that's when the video clip stops, but this is not
// correct. The video should stop when the ball falls into the pocket ... I don't want to have to wait
// for the button to be clicked"
test("the win's entry doesn't end the clip: someone in front of the camera entering it, or no shot found - what the recording showed", () => {
  const win = 200000, shots = [{ beganAt: 149000, aimAt: 150000, endedAt: 166000, shot: true, pockets: [158000, 161000] }];
  const ball = { startedAt: 133000, endedAt: 163000, ballInAt: 161000, how: "pocket" };
  // the table not seen from 10 s after the ball in till the win was entered (the look ends 0.8 s after
  // it) - whoever entered it, between the camera and the table: the ball in, then the tail
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, null, null, { moved: [[150500, 160500]], hidden: [[171000, 200800]] }), ball);
  assert.equal(W.settled(win, { moved: [], hidden: [[171000, 200800]] }), null);
  // ...seen again a moment before it was entered (stepped aside to tap): the same
  assert.deepEqual(W.clipSpan(win, 0, 400000, shots, null, null, { moved: [[150500, 160500]], hidden: [[171000, 198000]] }), ball);
  // ...seen again 3 s or more before it - the game going on: when it was seen again, as before
  assert.equal(W.clipSpan(win, 0, 400000, shots, null, null, { moved: [[150500, 160500]], hidden: [[171000, 197000]] }).how, "unseen");
  // no shot found (no cue ball seen hit, no cue seen) but the recording looked at: when the balls last
  // stopped rolling, then the tail - not 5 s after the win was entered
  const far = { moved: [[150500, 163000], [185000, 188900]], hidden: [] };
  assert.deepEqual(W.shotEnd(win, [], null, far), { at: 188900, how: "moving", ballAt: null });
  assert.deepEqual(W.clipSpan(win, 0, 400000, [], null, null, far), { startedAt: 160900, endedAt: 190900, ballInAt: 188900, how: "moving" });
  // ...a ball seen going in as they stopped (times, as kept - or { at }, as found): the ball in
  assert.deepEqual(W.clipSpan(win, 0, 400000, [], null, null, Object.assign({ drops: [161000, 189200] }, far)), { startedAt: 161200, endedAt: 191200, ballInAt: 189200, how: "pocket" });
  assert.deepEqual(W.shotEnd(win, [], null, Object.assign({ drops: [{ at: 189200 }] }, far)), { at: 189200, how: "pocket" });
  // ...the balls rolling on after it: when they stopped (ballAt: the ball in)
  assert.deepEqual(W.shotEnd(win, [], null, Object.assign({ drops: [187000] }, far)), { at: 188900, how: "moving", ballAt: 187000 });
  // ...a "ball in" with nothing seen rolling before it (a hand at a pocket, a shadow), or after the win
  // was entered, or in the game before: not one
  assert.deepEqual(W.shotEnd(win, [], null, Object.assign({ drops: [176000, 201000] }, far)), { at: 188900, how: "moving", ballAt: null });
  assert.equal(W.shotEnd(win, [], 170000, { drops: [161000], moved: [[150500, 163000]], hidden: [] }), null);
  // nothing seen rolling, no ball in, or not looked at: the numbers chosen
  assert.deepEqual(W.clipSpan(win, 0, 400000, [], null, null, { moved: [], hidden: [], drops: [] }), { startedAt: 175000, endedAt: 205000 });
  assert.deepEqual(W.clipSpan(win, 0, 400000, [], null, null, null), { startedAt: 175000, endedAt: 205000 });
  // ✋ by hand: the numbers, whatever it showed
  assert.deepEqual(W.clipSpan(win, 0, 400000, [], null, { startMs: 30000, stopMs: 5000, ballIn: false }, far), { startedAt: 170000, endedAt: 195000 });
});
