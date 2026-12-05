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
  cues: frames(1, 9.4).map((t, k) => ({ at: at(t), u: 0.5 + k * 0.001, v: 0.5 })),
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
  const far = seen([{ at: at(30), tone: "white", clean: false, u: 0.5, v: 0.5 }]);
  far.drops.push({ at: at(31), pocket: "1,1" });
  far.moving = far.moving.concat(frames(30.1, 31).map(at));
  assert.deepEqual(S.shotsOf(far, "white").map((s) => s.pockets), [[at(6), at(10.4)]]);
  far.hits[0].clean = true;
  assert.deepEqual(S.shotsOf(far, "white").map((s) => s.pockets), [[at(6), at(10.4)], [at(31)]]);
  assert.deepEqual(S.hitsOf(far, "white"), [at(30)]);
  assert.deepEqual(S.hitsOf(far, "black"), []);
});

// 2026-11-28, the user: "sometimes there are 2 hits before the win, i need to app to find the win
// click, then look back to the last shot so the score board appears only on the last cue hit before
// the win" (Bob Falche vs Luc Martin, 8-Ball 2-1, 27 Nov: a ball in 20 s before the win, the 8 in at the
// end - unseen, the far corner - the clip ended after the first)
test("two shots before the win: the clip ends after the last one - its ball in, or the table still again", () => {
  const win = at(40);
  const two = { drops: [{ at: at(12), pocket: "0,0" }], cues: frames(5, 31.8).map((t, k) => ({ at: at(t), u: 0.3 + k * 0.001, v: 0.5 })),
    hits: [{ at: at(10), tone: "white", clean: false, u: 0.5, v: 0.5 }, { at: at(32), tone: "white", clean: false, u: 0.4, v: 0.6 }],
    lying: [], moving: frames(10.1, 13).concat(frames(32.1, 35.5)).map(at), frames: 600, tableFrames: 600 };
  const shots = S.shotsOf(two, "white", win);
  assert.deepEqual(shots.map((s) => [s.struckAt, s.pockets]), [[at(10), [at(12)]], [at(32), []]]);
  // (no ball seen going in after the last hit: the clip ends when the table's still again)
  const W = require("../../js/lib/winning-shots.js");
  const b = W.ballIn(win, shots);
  assert.equal(b.how, "still");
  assert.ok(Math.abs(b.at - at(35.5)) <= 150, b.at);
  // (its ball seen going in: then)
  two.drops.push({ at: at(33.4), pocket: "1,0" });
  assert.deepEqual(W.ballIn(win, S.shotsOf(two, "white", win)), { at: at(33.4), how: "pocket" });
  // (the win entered with the balls still rolling: the win at the latest)
  two.moving = two.moving.concat(frames(35.5, 45).map(at));
  assert.equal(W.ballIn(win, S.shotsOf(two, "white", win)).at, at(33.4));
  two.drops.pop();
  assert.deepEqual(W.ballIn(win, S.shotsOf(two, "white", win)), { at: win, how: "still" });
});

test("a hit: its spot bare, and the cue ball seen rolling away or the table rolling - not just gone", () => {
  const base = { drops: [], cues: frames(0, 9).map((t, k) => ({ at: at(t), u: 0.3 + k * 0.001, v: 0.5 })), lying: [], moving: [], frames: 300, tableFrames: 300 };
  const h = { at: at(8), tone: "white", clean: false, u: 0.5, v: 0.5 };
  assert.deepEqual(S.hitsOf(Object.assign({}, base, { hits: [h] }), "white"), []);
  assert.deepEqual(S.hitsOf(Object.assign({}, base, { hits: [h], lying: [{ at: at(8.6), u: 0.6, v: 0.5, tone: "white" }] }), "white"), [at(8)]);
  assert.deepEqual(S.hitsOf(Object.assign({}, base, { hits: [h], moving: [at(8.3)] }), "white"), [at(8)]);
  // (or a run of it rolling, a second after it last rolled)
  const rest = frames(4, 5).map((t) => ({ at: at(t), u: 0.5, v: 0.5, tone: "white" })), roll = frames(5, 5.6).map((t) => ({ at: at(t), u: 0.5 + (t - 5) * 0.3, v: 0.5, tone: "white" }));
  assert.deepEqual(S.hitsOf(Object.assign({}, base, { hits: [], lying: rest.concat(roll) }), "white"), [at(5)]);
  assert.deepEqual(S.hitsOf(Object.assign({}, base, { hits: [], lying: roll }), "white"), [at(5)]);
  // (...just picked up by hand - rolled back up the table after the game: not a hit; no cue on the table
  // in the 2.5 s before: not one either)
  assert.deepEqual(S.hitsOf(Object.assign({}, base, { hits: [], lying: roll, cues: frames(0, 1.5).map((t) => ({ at: at(t), u: 0.3 + t * 0.01, v: 0.5 })), pickups: [{ at: at(4.2), tone: "white", u: 0.1, v: 0.9 }] }), "white"), []);
  assert.deepEqual(S.hitsOf(Object.assign({}, base, { hits: [], lying: roll, cues: frames(0, 2).map((t) => ({ at: at(t), u: 0.3 + t * 0.01, v: 0.5 })) }), "white"), []);
  // (a hand over it, then its spot bare, the cue there: the bridge hand - the hit)
  assert.deepEqual(S.hitsOf(Object.assign({}, base, { hits: [], moving: [at(8.3)], pickups: [Object.assign({}, h)] }), "white"), [at(8)]);
});

test("a ball in more than 20 s after the last hit seen (one in between missed): a shot of its own", () => {
  const late = { drops: [{ at: at(31), pocket: "1,1" }], cues: frames(20, 30).map((t, k) => ({ at: at(t), u: 0.3 + k * 0.001, v: 0.5 })),
    hits: [{ at: at(8), tone: "white", clean: false, u: 0.5, v: 0.5 }], lying: [], moving: frames(8.1, 10).map(at), frames: 600, tableFrames: 600 };
  late.cues = frames(2, 8).map((t, k) => ({ at: at(t), u: 0.2 + k * 0.001, v: 0.5 })).concat(late.cues);
  const W = require("../../js/lib/winning-shots.js");
  assert.deepEqual(W.ballIn(at(35), S.shotsOf(late, "white", at(35))), { at: at(31), how: "pocket" });
});

// 🎱 2026-12-05, the user: "in the last video, the last shot got cut, again" (4 Dec, 8-Ball 2-0: a ball
// in near the camera, then the other player's shot from the far end - the 8 in 9 s later, no hit seen,
// its ball in missed - the clip ended after the first): any ball seen rolling, anywhere on the table.
// A frame as analyze gives it: the table at 100..500 x 50..250 of the 640 x 360 picture - the picture
// moved pan px and zoomed in zoom times (🎥 Follow the shooter), the table's outline found off by flick
// (the far end the most); the balls [{ u, v }] on it
const frameOf = (balls, o) => {
  o = o || {};
  const pan = o.pan || 0, flick = o.flick || 0, z = o.zoom || 1, w = 640, h = 360;
  const px = (u, v) => [320 + (400 * u + 100 + pan - 320) * z, 180 + (200 * v + 50 - 180) * z];
  return { quad: [px(0, 0), px(1, 0), px(1, 1), px(0, 1)], toPx: [400 * z, 0, 320 + (100 + pan - 320) * z, 0, 200 * z, 180 - 130 * z, 0, 0, 1], area: 80000 * z * z, w, h,
    view: new Uint8Array(w * h).fill(1), lab: new Int32Array(w * h), thin: [], big: [], covered: o.covered || 0,
    zones: Array.from({ length: 8 }, () => ({ on: 0, big: false, dark: 0 })),
    balls: balls.map((b) => { const p = px(b.u, b.v); return { x: p[0], y: p[1], u: b.u, v: b.v + flick * (1 - b.v), area: 40, ratio: 1.5, tone: b.tone || "colour" }; }) };
};
const lerp = (a, b, t0, t1, t) => { const k = Math.max(0, Math.min(1, (t - t0) / (t1 - t0))); return { u: a.u + (b.u - a.u) * k, v: a.v + (b.v - a.v) * k }; };
const play = (till, ballsAt, optsAt) => {
  const tr = S.tracker();
  frames(0, till).forEach((t, k) => { const balls = ballsAt(t, k); tr.add(balls ? frameOf(balls, optsAt ? optsAt(t, k) : {}) : null, at(t)); });
  return tr.done();
};
const overlaps = (list, a, b) => list.some((r) => r[0] <= at(b) && r[1] >= at(a));

test("🎱 a ball rolling at the far end after a ball in near the camera: seen rolling - the picture moving, the outline found differently, a ball jumping about: not", () => {
  const found = play(12, (t, k) => {
    // still balls; one at the near end rolling into the bottom left pocket from 1 s to 2 s; a small one at
    // the far end rolling from 6 s to 8 s; from 3 s to 5 s one still ball run together with its shadow
    // every other frame (half a ball back and forth)
    const balls = [{ u: 0.3 + (t >= 3 && t < 5 && k % 2 ? 0.005 : 0), v: 0.6 }, { u: 0.7, v: 0.4 }, { u: 0.5, v: 0.8 }, lerp({ u: 0.2, v: 0.08 }, { u: 0.6, v: 0.12 }, 6, 8, t)];
    if (t < 2) balls.push(lerp({ u: 0.4, v: 0.7 }, { u: 0.05, v: 0.95 }, 1, 2, t));
    return balls;
  }, (t, k) => {
    // (🎥 the picture gliding over and zooming in from 9 s to 9.5 s; the far edge found further and
    // further down from 10 s to 10.3 s - an arm along it - back up from 11 s; found two ways frame to
    // frame from 11.5 s)
    const glide = Math.max(0, Math.min(1, (t - 9) / 0.5)), drift = Math.max(0, Math.min(1, (t - 10) / 0.3)) - Math.max(0, Math.min(1, (t - 11) / 0.3));
    return { pan: glide * 30, zoom: 1 + glide * 0.25, flick: drift * 0.08 + (t >= 11.5 && k % 2 ? 0.03 : 0) };
  });
  assert.ok(overlaps(found.moved, 1.2, 1.8), JSON.stringify(found.moved));
  const far = found.moved.filter((r) => r[0] <= at(6.1) && r[1] >= at(7.9))[0];
  assert.ok(far && far[1] <= at(8.1), JSON.stringify(found.moved));
  // (not the shadow, not 🎥 the picture moving at 9 s, not the outline found differently at 10 s)
  assert.ok(!overlaps(found.moved, 2.3, 5.9) && !overlaps(found.moved, 8.2, 12), JSON.stringify(found.moved));
  assert.deepEqual(found.hidden, []);
  // the clip: not ended 2 s after the ball in near the camera - 2 s after the far end's balls stopped
  const W = require("../../js/lib/winning-shots.js");
  const shots = [{ beganAt: at(0.5), aimAt: at(1), endedAt: at(3), shot: true, pockets: [at(2)] }];
  const span = W.clipSpan(at(12), 0, at(60), shots, null, null, found);
  assert.equal(span.how, "moving");
  assert.ok(Math.abs(span.endedAt - at(10)) <= 100, span.endedAt - at(0));
  assert.deepEqual(W.clipSpan(at(12), 0, at(60), shots), { startedAt: at(4) - 30000, endedAt: at(4), ballInAt: at(2), how: "pocket" });
});

test("🎱 the table not seen for a while (someone in front of it): only counts when the balls moved meanwhile", () => {
  const still = [{ u: 0.3, v: 0.6 }, { u: 0.7, v: 0.4 }];
  // walked past from 2 s to 3 s - the balls where they lay: nothing
  assert.deepEqual(play(6, (t) => t >= 2 && t < 3 ? null : still.concat([{ u: 0.2, v: 0.08 }])).hidden, []);
  // ...the far ball elsewhere after: as if it rolled all along - till the table was seen again
  const moved = play(6, (t) => t >= 2 && t < 3 ? null : still.concat([t < 2 ? { u: 0.2, v: 0.08 } : { u: 0.5, v: 0.1 }]));
  assert.equal(moved.hidden.length, 1);
  assert.ok(Math.abs(moved.hidden[0][0] - at(2)) <= 70 && Math.abs(moved.hidden[0][1] - at(3)) <= 70, JSON.stringify(moved.hidden));
  // the table found but most of it under someone leaning over it, a ball gone meanwhile: the same
  const leant = play(6, (t) => t >= 2 && t < 3 ? still : still.concat(t < 2 ? [{ u: 0.2, v: 0.08 }] : []), (t) => ({ covered: t >= 2 && t < 3 ? 0.5 : 0 }));
  assert.equal(leant.hidden.length, 1);
  // too short a moment to say (a frame or two): nothing
  assert.deepEqual(play(6, (t) => t >= 2 && t < 2.2 ? null : still.concat([t < 2 ? { u: 0.2, v: 0.08 } : { u: 0.5, v: 0.1 }])).hidden, []);
});

test("🎱 the same balls in the same spots before and after: each seen in most frames on one side there on the other", () => {
  const lay = (pts) => pts.map(([u, v]) => ({ u, v })), five = (pts) => [0, 1, 2, 3, 4].map(() => lay(pts));
  assert.equal(S.sameSpots(five([[0.2, 0.3], [0.7, 0.6]]), five([[0.205, 0.3], [0.7, 0.61]])), true);
  assert.equal(S.sameSpots(five([[0.2, 0.3], [0.7, 0.6]]), five([[0.2, 0.3]])), false);
  assert.equal(S.sameSpots(five([[0.2, 0.3]]), five([[0.2, 0.3], [0.5, 0.5]])), false);
  assert.equal(S.sameSpots(five([[0.2, 0.3]]), five([[0.3, 0.3]])), false);
  // (missed in a frame, something seen once: the same)
  const flaky = five([[0.2, 0.3], [0.7, 0.6]]);
  flaky[1] = lay([[0.2, 0.3]]); flaky[3] = lay([[0.2, 0.3], [0.7, 0.6], [0.9, 0.1]]);
  assert.equal(S.sameSpots(five([[0.2, 0.3], [0.7, 0.6]]), flaky), true);
  // (too few frames, no balls at all: can't say)
  assert.equal(S.sameSpots(five([[0.2, 0.3]]).slice(0, 2), five([[0.2, 0.3]])), false);
  assert.equal(S.sameSpots(five([]), five([])), false);
});
