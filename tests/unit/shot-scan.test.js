// 🔍 The shots in what server/shot-scan.js saw (2026-11-28, the user: "some shots take longer than
// you think, we need to make sure to wait for the ball to move to confirm that the shot is made.
// the ball will always be the cue ball, except for the 8 ball reversed game. i see a video where the
// shot is detected but not done yet as the player takes longer to line up the shot")
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../../server/shot-scan.js");

// what was seen (as the tracker gives it): the cue on the cloth from 1 s to 9 s - a long time lining it
// up - and "a ball in" at 6 s (a hand at the pocket, a shadow: while still aiming); the cue ball
// lying at the middle of the table till it's hit at 9.5 s, then off; the ball in at 10.4 s
const at = (s) => 1000000 + s * 1000;
const frames = (from, to) => { const out = []; for (let t = from; t < to; t += 1 / 15) out.push(t); return out; };
const lyingTill = (tone, s) => frames(0, s).map((t) => ({ at: at(t), u: 0.5, v: 0.5, tone })).concat(frames(s, 14).map((t) => ({ at: at(t), u: 0.5 - (t - s) * 0.2, v: 0.5, tone })));
const seen = (hits, lying) => ({
  drops: [{ at: at(6), pocket: "0,0" }, { at: at(10.4), pocket: "0,1" }],
  cues: frames(1, 9).map((t, k) => ({ at: at(t), u: 0.5 + k * 0.001, v: 0.5 })),
  hits, lying: lying || [], moving: frames(9.5, 11.2).map(at), frames: 300, tableFrames: 300
});

test("a ball in while the cue ball still lies where it was: not a shot - the one after it's hit is", () => {
  const shots = S.shotsOf(seen([{ at: at(9.5), tone: "white", clean: false }], lyingTill("white", 9.5)), "white");
  assert.equal(shots.length, 1);
  assert.deepEqual(shots[0].pockets, [at(10.4)]);
  assert.equal(shots[0].struckAt, at(9.5));
  assert.equal(shots[0].aimAt, at(9.5));
  assert.equal(shots[0].beganAt, at(1));
  // (its hit not seen - the cue ball seen rolling off: hit then)
  assert.deepEqual(S.shotsOf(seen([], lyingTill("white", 9.5)), "white").map((s) => [s.pockets, s.struckAt]), [[[at(10.4)], at(9.5)]]);
  assert.equal(S.rolledBefore(seen([], lyingTill("white", 9.5)), "white", at(10.4)), at(9.5));
  assert.equal(S.rolledBefore(seen([], lyingTill("white", 9.5)), "white", at(6)), null);
});

test("the cue ball not seen well enough to say: a ball in with a cue before it counts", () => {
  assert.deepEqual(S.shotsOf(seen([]), "white").map((s) => s.pockets), [[at(6), at(10.4)]]);
});

test("Reversed 8-Ball: the 8 is the ball that has to move", () => {
  const lying = lyingTill("black", 9.5).concat(frames(0, 11.8).map((t) => ({ at: at(t), u: 0.8, v: 0.8, tone: "white" })), frames(11.8, 14).map((t) => ({ at: at(t), u: 0.7, v: 0.8, tone: "white" })));
  // (the cue ball lying still through both - knocked on by the 8 after: the cue ball's way, neither's a shot)
  assert.deepEqual(S.shotsOf(seen([], lying), "white"), []);
  assert.deepEqual(S.shotsOf(seen([{ at: at(9.5), tone: "black", clean: false }], lying), "black").map((s) => [s.pockets, s.struckAt]), [[[at(10.4)], at(9.5)]]);
});

test("no cue seen before it: only with the cue ball seen hit, no hand on it (a cue the camera missed)", () => {
  const far = seen([{ at: at(30), tone: "white", clean: false }]);
  far.drops.push({ at: at(31), pocket: "1,1" });
  assert.deepEqual(S.shotsOf(far, "white").map((s) => s.pockets), [[at(6), at(10.4)]]);
  far.hits[0].clean = true;
  assert.deepEqual(S.shotsOf(far, "white").map((s) => s.pockets), [[at(6), at(10.4)], [at(31)]]);
  assert.deepEqual(S.hitsOf(far, "white"), [at(30)]);
  assert.deepEqual(S.hitsOf(far, "black"), []);
});
