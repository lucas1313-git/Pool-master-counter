// 🔍 The winning shot found in a recording (server/shot-scan.js - 2026-11-28, the user: "i need a post
// analysis of the shots when building the videos, basically when the camera sees a cue on the table
// and a ball falling in the pocket before the win"), on a made-up recording (ffmpeg, 8 s): a green
// table on a brown floor, its six pockets dark, a still yellow ball, a cue on the cloth from 2 s to
// 3.9 s, then a white ball rolling from the middle into the top left pocket (in at 5 s); the
// recording zoomed in a little from 6 s (🎥 Follow the shooter) - the table found all along:
// - the ball in at 5 s (to a frame or so), a shot with it - begun when the cue was seen, the cue ball
//   hit at 4 s (its tip on it as the player lined it up, from 2 s: not the hit - 2026-11-28, the user:
//   "we need to make sure to wait for the ball to move to confirm that the shot is made");
// - nothing else in: not the still ball, not the zoom;
// - the same table each frame: its corners where they were drawn (to a few pixels);
// - no cue seen: the ball set rolling with nothing touching it - still a shot, begun then (a cue the
//   camera missed);
// - a hand carrying the ball into the pocket (someone tidying up): not a ball in, not a shot;
// - how far it's got, told as it goes (2026-11-28: "i need a progress bar on the looking for the
//   shot operation"): every second's worth, up to all 8 s;
// - the server's POST /api/rec/:id/scan: the same, kept in scan.json, asked again - no look; its
//   GET /api/rec/scan/progress/:job: all of it looked at, finished.
// usage: node tests/test_shot_scan.js
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const S = require("../server/shot-scan.js");

const FF = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"].find((f) => fs.existsSync(f));
if (!FF) { console.log("SKIP no ffmpeg"); process.exit(0); }
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-shot-scan-"));
const { table, make, makeFar } = require("./shot-scan-videos.js");
const T0 = Date.parse("2026-11-28T15:00:00");
const scan = (file, told, secs) => new Promise((ok) => S.scanPieces(FF, [{ file, from: 0, to: secs || 8, at: T0 }], (err, found) => ok({ err, found }), told ? (p) => told.push(p) : undefined));

(async () => {
  try {
    const withCue = path.join(TMP, "with-cue.mp4"), noCue = path.join(TMP, "no-cue.mp4"), byHand = path.join(TMP, "by-hand.mp4"), farEnd = path.join(TMP, "far-end.mp4");
    make(withCue, true);
    make(noCue, false);
    make(byHand, false, true);
    makeFar(farEnd);
    // (one frame: the table where it was drawn - 640 x 360: half)
    const raw = cp.execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-ss", "1", "-i", withCue, "-frames:v", "1", "-vf", "scale=" + S.W + ":" + S.H, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const f = S.analyze(raw, S.W, S.H, S.seeded(7));
    const want = [[120, 60], [520, 60], [520, 260], [120, 260]], off = f ? Math.max(...f.quad.map((q, k) => Math.hypot(q[0] - want[k][0], q[1] - want[k][1]))) : null;
    check("the table found: its corners " + (f ? JSON.stringify(f.quad.map((q) => q.map(Math.round))) : "-") + " (drawn at " + JSON.stringify(want) + ", " + (off && off.toFixed(1)) + " px off), 2 balls on it (" + (f && f.balls.length) + " - and the 4 corner pockets' dark)",
      f && off <= 4 && f.balls.filter((b) => b.u > 0.1 && b.u < 0.9 && b.v > 0.1 && b.v < 0.9).length === 2, f && { quad: f.quad, balls: f.balls });

    const told = [];
    let { err, found } = await scan(withCue, told);
    const dones = told.map((p) => p.done);
    check("how far it's got, told as it went: " + JSON.stringify(dones) + " of " + (told[0] && told[0].total) + " s", told.length >= 7 && told.every((p) => p.total === 8) && dones.every((d, k) => k === 0 || d > dones[k - 1]) && dones[dones.length - 1] === 8, told);
    const rel = (t) => Math.round(t - T0);
    const shots = found ? found.shots : [], inAt = shots.length ? shots[0].pockets.map(rel) : [];
    check("looked at: " + (found && found.frames) + " frames, the table in " + (found && found.tableFrames) + " (the zoom too)", !err && found && found.frames >= 118 && found.tableFrames >= found.frames - 4, { err: err && err.message, frames: found && found.frames, tableFrames: found && found.tableFrames });
    check("the ball in at 5 s, the only one: " + JSON.stringify(found && found.drops.map((d) => rel(d.at))) + " - a shot with it " + JSON.stringify(shots.map((s) => ({ began: rel(s.beganAt), hit: s.struckAt && rel(s.struckAt), pockets: s.pockets.map(rel), source: s.source }))),
      found && shots.length === 1 && inAt.length >= 1 && inAt.every((t) => Math.abs(t - 5000) <= 250) && shots[0].source === "video" && shots[0].shot === true &&
      shots[0].struckAt && Math.abs(rel(shots[0].struckAt) - 4000) <= 150 && found.struck.map(rel).every((t) => Math.abs(t - 4000) <= 150) &&
      rel(shots[0].beganAt) >= 1900 && rel(shots[0].beganAt) <= 3900 && found.drops.every((d) => Math.abs(rel(d.at) - 5000) <= 250), found && { drops: found.drops, shots });
    check("...a cue seen from 2 s to 3.9 s: " + (found && found.cueSeen.length) + " frames (" + (found && found.cueSeen.length && rel(found.cueSeen[0])) + " to " + (found && found.cueSeen.length && rel(found.cueSeen[found.cueSeen.length - 1])) + " ms)",
      found && found.cueSeen.length >= 20 && found.cueSeen.every((t) => rel(t) >= 1900 && rel(t) <= 4000), found && found.cueSeen.map(rel));
    const rolled = found ? found.moved.map((r) => r.map(rel)) : [];
    check("🎱 balls seen rolling " + JSON.stringify(rolled) + ": the white one from 4 s till it went in - not 🎥 the zoom at 6 s; the table seen all along (" + JSON.stringify(found && found.hidden) + ")",
      rolled.length >= 1 && rolled.every((r) => r[0] >= 3900 && r[1] <= 5100) && rolled.some((r) => r[0] <= 4300 && r[1] >= 4600) && found.hidden.length === 0, found && { moved: rolled, hidden: found.hidden });
    ({ err, found } = await scan(noCue));
    const nc = found ? found.shots : [];
    check("no cue seen: the ball set rolling with nothing on it - a shot all the same, begun then: " + JSON.stringify(nc.map((s) => ({ began: rel(s.beganAt), pockets: s.pockets.map(rel) }))),
      !err && nc.length === 1 && Math.abs(rel(nc[0].pockets[0]) - 5000) <= 250 && rel(nc[0].beganAt) >= 4000 && rel(nc[0].beganAt) <= 4400, { err: err && err.message, shots: nc });
    ({ err, found } = await scan(byHand));
    check("a hand carrying the ball into the pocket: not a ball in (" + JSON.stringify(found && found.drops.map((d) => rel(d.at))) + "), not a shot (" + (found && found.shots.length) + ")", !err && found && found.drops.length === 0 && found.shots.length === 0, { err: err && err.message, found: found && { drops: found.drops, shots: found.shots } });
    // 🎱 the far end's shot after a ball in near the camera - the win entered at 9.5 s: the clip not ended 2 s
    // after the ball in (4.5 s) but 2 s after the red ball stopped (9 s)
    ({ err, found } = await scan(farEnd, null, 10));
    const W = require("../js/lib/winning-shots.js"), win = T0 + 9500;
    const fr = found ? found.moved.map((r) => r.map(rel)) : [], before = found ? W.clipSpan(win, T0, T0 + 10000, found.shots) : {}, after = found ? W.clipSpan(win, T0, T0 + 10000, found.shots, null, null, found) : {};
    check("🎱 a ball in at 2.5 s near the camera (" + JSON.stringify(found && found.shots.map((s) => s.pockets.map(rel))) + "), then a small ball rolling at the far end from 5 s to 7 s: seen rolling " + JSON.stringify(fr) +
      " - the clip ends at " + rel(after.endedAt) + " ms (" + after.how + "), not " + rel(before.endedAt) + " ms (" + before.how + ")",
      !err && found && before.how === "pocket" && Math.abs(rel(before.ballInAt) - 2500) <= 250 && fr.some((r) => r[0] <= 5300 && r[1] >= 6800 && r[1] <= 7200) &&
      after.how === "moving" && Math.abs(rel(after.endedAt) - 9000) <= 200, { err: err && err.message, shots: found && found.shots, moved: fr, before, after });

    // the server: POST /api/rec/:id/scan - a recording of the made-up video, the win entered at 6 s
    const HOME = path.join(TMP, "home"), id = "2026-11-28 15h00", dir = path.join(HOME, "Movies", "Pool Master Counter", id);
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(withCue, path.join(dir, "part-001.mp4"));
    fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ id, startedAt: T0, endedAt: T0 + 8000, mime: "video/mp4", ext: "mp4", parts: [{ n: 1, file: "part-001.mp4", startedAt: T0, endedAt: T0 + 8000 }] }));
    process.env.HOME = HOME;
    const routes = {};
    require("../server/recorder.js").attachRecorderRoutes({ get: (p, h) => { routes["GET " + p] = h; }, post: (p, h) => { routes["POST " + p] = h; }, patch: () => {}, delete: () => {}, put: () => {}, use: () => {} });
    const ask = (body) => new Promise((ok) => {
      const { Readable } = require("stream"), req = Readable.from([Buffer.from(JSON.stringify(body))]);
      req.params = { id };
      const res = { statusCode: 200, setHeader: () => {}, end: (s) => ok({ status: res.statusCode, body: JSON.parse(s) }) };
      routes["POST /api/rec/:id/scan"](req, res);
    });
    const progress = (job) => new Promise((ok) => {
      const res = { statusCode: 200, setHeader: () => {}, end: (s) => ok({ status: res.statusCode, body: JSON.parse(s) }) };
      routes["GET /api/rec/scan/progress/:job"]({ params: { job } }, res);
    });
    let r = await ask({ at: T0 + 6000, notBefore: 0, job: "t1" });
    const prog = await progress("t1");
    check("...how far it got, asked for by its job: " + JSON.stringify(prog.body), prog.status === 200 && prog.body.finished === true && prog.body.total > 6 && prog.body.done === prog.body.total && prog.body.back === false, prog);
    const kept = fs.existsSync(path.join(dir, "scan.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "scan.json"))) : null;
    check("the server's scan: " + r.status + ", the ball in at " + JSON.stringify(r.body.shots && r.body.shots.map((s) => s.pockets.map(rel))) + ", " + r.body.ms + " ms; kept in scan.json (" + (kept && Object.keys(kept).join(", ")) + ") - 🎱 the balls rolling with it " + JSON.stringify(r.body.moved && r.body.moved.map((x) => x.map(rel))),
      r.status === 200 && r.body.shots.length === 1 && Math.abs(rel(r.body.shots[0].pockets[0]) - 5000) <= 250 && r.body.tableFrames > 100 && kept && Object.keys(kept).length === 1 &&
      /^4\|/.test(Object.keys(kept)[0]) && Array.isArray(r.body.moved) && r.body.moved.length >= 1 && Array.isArray(r.body.hidden), r);
    const again = Date.now();
    r = await ask({ at: T0 + 6000, notBefore: 0 });
    check("...asked again: the same, not looked at again (" + (Date.now() - again) + " ms)", r.status === 200 && r.body.shots.length === 1 && Date.now() - again < 200, r);
  } finally {
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
