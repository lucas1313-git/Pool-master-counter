// 🔍 The winning shot looked for in the recording, on the website (2026-12-06, the user: "go" for
// step 3 - js/rec-store.js answers POST /api/rec/:id/scan here): the Mac's ffmpeg decodes the
// recording 15 frames a second, 640x360, and server/shot-scan.js looks at them; in the browser, this
// worker decodes it with the browser's own VideoDecoder (WebCodecs) - the recording's frames read by
// js/mp4-clip.js, a few seconds at a time from a key frame - each frame drawn small on a canvas, and
// js/lib/shot-scan.js does the same looking. Off the page's thread: the recording page goes on.
//
//   postMessage({ pieces: [{ blob, from, to (s from its start), at (wall-clock ms of its start) }],
//     striker, until }) -> { type: "progress", done, total } (s of video), ...
//     -> { type: "done", found } | { type: "error", message }
// found: as server/shot-scan.js scanPieces gives it (shots, struck, drops, cueSeen, moved, hidden,
// frames, tableFrames)
var V = (/[?&]v=([^&#]+)/.exec(self.location.search) || [])[1];
importScripts("mp4-clip.js" + (V ? "?v=" + V : ""), "lib/shot-scan.js" + (V ? "?v=" + V : ""));

var WINDOW_S = 15; // (read and decoded this much at a time - each from the key frame before it)

self.onmessage = function (e) {
  var job = e.data || {};
  scan(job.pieces || [], job.striker === "black" ? "black" : "white", job.until).then(function (found) {
    self.postMessage({ type: "done", found: found });
  }, function (err) {
    self.postMessage({ type: "error", message: err && err.message || String(err) });
  });
};

function scan(pieces, striker, until) {
  var S = self.PMCShotScan, M = self.Mp4Clip, W = S.W, H = S.H, FPS = S.FPS;
  if (typeof VideoDecoder !== "function" || typeof OffscreenCanvas !== "function") return Promise.reject(new Error("this browser can't decode video here"));
  var track = S.tracker(), rnd = S.seeded(7), seen = 0, last = -1;
  var total = pieces.reduce(function (t, pc) { return t + Math.max(0, pc.to - pc.from); }, 0);
  // (a canvas the graphics card draws on: it shrinks a 1080p frame in a blink - one read back, small,
  // costs less than shrinking it in memory, about 4 ms against 10)
  var canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext("2d"), rgb = new Uint8Array(W * H * 3);
  function told() {
    var done = Math.min(total, seen / FPS);
    if (done <= last) return;
    last = done;
    self.postMessage({ type: "progress", done: done, total: total });
  }
  // (a frame, small, as ffmpeg's rgb24: red, green, blue)
  function look(frame) {
    ctx.drawImage(frame, 0, 0, W, H);
    var px = ctx.getImageData(0, 0, W, H).data;
    for (var i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
    return S.analyze(rgb, W, H, rnd);
  }
  return pieces.reduce(function (chain, pc) {
    return chain.then(function () {
      return M.indexBlob(pc.blob).then(function (ix) {
        var cfg = M.videoConfig(ix);
        if (!cfg) throw new Error("the recording's video can't be decoded here (not H.264)");
        // (the file's own clock: its first frame's time, as it's shown - B-frames: a little after it's
        // decoded, which ffmpeg takes off; frames taken 15 a second from the stretch's start, as
        // ffmpeg's fps filter does - each the nearest one decoded)
        var t0 = ix.start + (ix.shift || 0), from = pc.from + t0, to = pc.to + t0, k = 0, next = from;
        var wins = [];
        for (var ws = from; ws < to; ws += WINDOW_S) wins.push([ws, Math.min(to, ws + WINDOW_S)]);
        return wins.reduce(function (c2, w) {
          return c2.then(function () {
            return M.stretch(pc.blob, ix, w[0], w[1], "vide").then(function (st) {
              if (!st || !st.keep.length) return;
              var ts = st.keep[0].track.timescale, samples = st.keep[0].samples;
              return new Promise(function (resolve, reject) {
                var failed = null;
                var dec = new VideoDecoder({
                  output: function (frame) {
                    try {
                      var t = frame.timestamp / 1e6, found = null;
                      while (next < to && t >= next - 0.5 / 30) {
                        if (!found) found = look(frame);
                        track.add(found, Math.round(pc.at + pc.from * 1000 + (k * 1000) / FPS));
                        k++;
                        next = from + k / FPS;
                        if (++seen % FPS === 0) told();
                      }
                    } catch (err) { failed = failed || err; }
                    frame.close();
                  },
                  error: function (err) { failed = failed || err; }
                });
                dec.configure({ codec: cfg.codec, description: cfg.description, codedWidth: cfg.codedWidth, codedHeight: cfg.codedHeight, optimizeForLatency: false });
                var i = 0;
                (function feed() {
                  // (a few frames waiting at most - the decoder's pace)
                  while (i < samples.length && dec.decodeQueueSize < 16) {
                    var s = samples[i++];
                    dec.decode(new EncodedVideoChunk({ type: s.sync ? "key" : "delta", timestamp: Math.round((s.dts + s.cts) / ts * 1e6), duration: Math.round(s.duration / ts * 1e6), data: s.data }));
                  }
                  if (failed) { try { dec.close(); } catch (x) {} return reject(failed); }
                  if (i < samples.length) { dec.addEventListener("dequeue", feed, { once: true }); return; }
                  dec.flush().then(function () { dec.close(); if (failed) reject(failed); else resolve(); }, function (err) { try { dec.close(); } catch (x) {} reject(failed || err); });
                })();
              });
            });
          });
        }, Promise.resolve());
      });
    });
  }, Promise.resolve()).then(function () {
    seen = total * FPS; told();
    var found = track.done();
    found.shots = S.shotsOf(found, striker, until);
    found.struck = S.hitsOf(found, striker);
    found.cueSeen = S.cueTimes(found);
    return found;
  });
}
