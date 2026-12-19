// 🔍 The winning shot found in the recording itself - on the Mac: ffmpeg decodes the recording's
// pieces, 15 frames a second, small, and js/lib/shot-scan.js does the looking (moved there
// 2026-12-06 so the website can look too - js/shot-scan-worker.js decodes in the browser).
"use strict";
var childProcess = require("child_process");
var lib = require("../js/lib/shot-scan.js");
var W = lib.W, H = lib.H, FPS = lib.FPS, analyze = lib.analyze, tracker = lib.tracker, shotsOf = lib.shotsOf, hitsOf = lib.hitsOf, cueTimes = lib.cueTimes, seeded = lib.seeded;

// The recording's pieces [{ file, from, to (s in it), at (wall-clock ms of its start) }], one
// after the other, looked at frame by frame -> cb(err, { shots, drops, cues, moved, hidden, frames, tableFrames })
// (onProgress: how far it's got - { done, total } seconds of video, every second's worth; striker:
// "white" - the cue ball - or "black" - Reversed 8-Ball's 8; until: the win entered - a shot over by
// then at the latest)
function scanPieces(ffmpeg, pieces, cb, onProgress, striker, until) {
  var track = tracker(), k = 0, rnd = seeded(7), seen = 0;
  var total = pieces.reduce(function (t, pc) { return t + Math.max(0, pc.to - pc.from); }, 0);
  var last = -1, told = function () {
    var done = Math.min(total, seen / FPS);
    if (typeof onProgress !== "function" || done <= last) return;
    last = done;
    try { onProgress({ done: done, total: total }); } catch (e) {}
  };
  (function next() {
    if (k === pieces.length) { seen = total * FPS; told(); var found = track.done(); found.shots = shotsOf(found, striker, until); found.struck = hitsOf(found, striker); found.cueSeen = cueTimes(found); return cb(null, found); }
    var pc = pieces[k++], frameBytes = W * H * 3, buf = Buffer.alloc(0), idx = 0;
    var args = ["-hide_banner", "-loglevel", "error", "-ss", pc.from.toFixed(3), "-i", pc.file, "-t", (pc.to - pc.from).toFixed(3), "-an",
      "-vf", "fps=" + FPS + ",scale=" + W + ":" + H, "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"];
    var child = childProcess.spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] }), err = "";
    child.stdout.on("data", function (chunk) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      while (buf.length >= frameBytes) {
        var frame = buf.subarray(0, frameBytes);
        buf = buf.subarray(frameBytes);
        track.add(analyze(frame, W, H, rnd), Math.round(pc.at + pc.from * 1000 + (idx++ * 1000) / FPS));
        if (++seen % FPS === 0) told();
      }
    });
    child.stderr.on("data", function (d) { err += d; });
    child.on("error", function (e) { cb(e); });
    child.on("close", function (code) { if (code) return cb(new Error("ffmpeg: " + (err.trim().split("\n").pop() || code))); next(); });
  })();
}

module.exports = Object.assign({}, lib, { scanPieces: scanPieces });
