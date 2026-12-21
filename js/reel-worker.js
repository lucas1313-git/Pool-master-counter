// 🎞 One video on the website (2026-12-06, the user: "also when done go for step 4" - js/rec-store.js
// answers POST /api/rec/reel here): what server/reel.js has ffmpeg do on the Mac, done in the browser,
// off the page's thread - each clip's recording decoded (js/mp4-clip.js reads it, the browser's
// VideoDecoder / AudioDecoder), every picture drawn again on a canvas the reel's size, the recording
// filling it, with what goes over it - the caption (bottom left, till the card), the score card fading
// in over the darkened video, its numbers rolling (the score, then the Ratings) and the gold flash as
// the new one lands, the card before fading off the next clip's start, a 🧊 3D scene's last picture
// fading off its clip's, 🐞 debug's panel and moments, to black after the last card - then encoded
// (VideoEncoder H.264, AudioEncoder AAC) and written straight into the folder as it's made (an MP4,
// its index at the end - Mp4Clip.Writer). The same timings as server/reel.js (see there for the why).
//
//   postMessage({ size: { w, h }, sound, fade, clips (how many), out (the file's handle - Highlights/),
//     steps: [{ whose (the clip it's for), film: { blob, format, secs } (a 🧊 scene) - or a clip:
//     { from, to (wall-clock ms), cardSecs, last, pieces [{ blob, from, to (s), at (ms) }] - the
//     recording from its start to its end (and its card's seconds), bug, card (Blobs - PNGs), roll
//     { strip, flash (Blobs), x, y, w, h, fx, fy }, qroll [{ strip, x, y, w, h }], debug { panel,
//     marks [{ at, png }] } }], music: { tracks [{ L, R }] (🎵 the songs, Float32Arrays at 48 kHz - js/rec-store.js
//     decoded them), table (the table's own sound under them, 0-1) } or null })
//   -> { type: "progress", clip, clips, done, total, joining, elapsed } ...
//   -> { type: "done", seconds, clips, scenes, sound, songs } | { type: "error", message }
var V = (/[?&]v=([^&#]+)/.exec(self.location.search) || [])[1];
importScripts("mp4-clip.js" + (V ? "?v=" + V : ""));

var M = self.Mp4Clip, FPS = 30, SR = 48000, GOP = 60, SOUND_OUT = 0.6, SOUND_CUT = 0.15;
var H264 = ["avc1.640028", "avc1.4d0028", "avc1.42e028", "avc1.640033"];

self.onmessage = function (e) {
  build(e.data || {}).then(function (r) {
    self.postMessage(Object.assign({ type: "done" }, r));
  }, function (err) {
    self.postMessage({ type: "error", message: err && err.message || String(err) });
  });
};

// ---- a file's index, read once (a part may serve several clips) ----
var indexes = new WeakMap();
function indexOf(blob) {
  if (!indexes.has(blob)) indexes.set(blob, M.indexBlob(blob));
  return indexes.get(blob);
}
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

// ---- pictures from a decoder, asked for in order: frameAt(t) - the latest at or before t (seconds
// from the start), held after the last (ffmpeg's tpad); pieces one after the other ----
// loadPiece(i) -> Promise<{ config, chunks [{ type, timestamp (µs), data }], start (s - its first
// picture's time on its own clock), span (s) } | null (no more)>
function decoded(loadPiece) {
  var queue = [], ended = false, failed = null, dec = null, chunks = null, ci = 0, offset = 0, start = 0, span = 0, pi = 0, wake = null;
  function ring() { if (wake) { var w = wake; wake = null; w(); } }
  function open() {
    return loadPiece(pi++).then(function (p) {
      if (!p) { ended = true; return; }
      chunks = p.chunks; ci = 0; start = p.start; span = p.span;
      dec = new VideoDecoder({
        output: function (frame) {
          var t = offset + frame.timestamp / 1e6 - start;
          // (a later piece's key-frame run-up, before its stretch: the piece before showed that time)
          if (offset > 0 && t < offset - 0.001) { frame.close(); return; }
          queue.push({ t: t, frame: frame });
          ring();
        },
        error: function (err) { failed = failed || err; ring(); }
      });
      dec.configure(p.config);
    });
  }
  function fill(t) {
    if (failed) return Promise.reject(failed);
    while (queue.length > 1 && queue[1].t <= t + 1e-6) queue.shift().frame.close();
    var last = queue[queue.length - 1];
    if (ended || (last && last.t > t)) return Promise.resolve();
    if (!dec) return open().then(function () { return fill(t); });
    if (ci >= chunks.length) {
      // (this piece's all fed: the rest out, then the next piece, on after it)
      var d = dec;
      dec = null;
      return d.flush().then(function () { d.close(); offset += span; return fill(t); });
    }
    while (ci < chunks.length && dec.decodeQueueSize < 6 && queue.length < 8) dec.decode(new EncodedVideoChunk(chunks[ci++]));
    var mine = dec;
    return new Promise(function (resolve) {
      wake = resolve;
      mine.addEventListener("dequeue", function on() { mine.removeEventListener("dequeue", on); if (wake === resolve) ring(); });
    }).then(function () { return fill(t); });
  }
  return {
    frameAt: function (t) {
      return fill(t).then(function () {
        while (queue.length > 1 && queue[1].t <= t + 1e-6) queue.shift().frame.close();
        return queue.length ? queue[0].frame : null;
      });
    },
    close: function () { queue.forEach(function (q) { q.frame.close(); }); queue = []; if (dec) try { dec.close(); } catch (e) {} dec = null; }
  };
}

// a clip's recording: its pieces (parts), each from its key frame
function clipVideo(pieces) {
  return decoded(function (i) {
    var pc = pieces[i];
    if (!pc) return Promise.resolve(null);
    return indexOf(pc.blob).then(function (ix) {
      var cfg = M.videoConfig(ix);
      if (!cfg) throw new Error("the recording's video can't be decoded here (not H.264)");
      return M.stretch(pc.blob, ix, pc.from + ix.start, pc.to + ix.start, "vide").then(function (st) {
        var k = st && st.keep[0], ts = k ? k.track.timescale : 1;
        return {
          config: { codec: cfg.codec, description: cfg.description, codedWidth: cfg.codedWidth, codedHeight: cfg.codedHeight },
          chunks: (k ? k.samples : []).map(function (s) { return { type: s.sync ? "key" : "delta", timestamp: Math.round((s.dts + s.cts) / ts * 1e6), data: s.data }; }),
          start: pc.from + ix.start + (ix.shift || 0), span: pc.to - pc.from
        };
      });
    });
  });
}

// a 🧊 3D scene's film (js/night-play.js film): a raw H.264 stream (Annex B: start codes, its SPS
// in it), or JPEG pictures one after the other - 30 a second
function sceneVideo(film) {
  return film.blob.arrayBuffer().then(function (buf) {
    var b = new Uint8Array(buf);
    if (film.format === "mjpeg") {
      var jpegs = [], s = -1;
      for (var i = 0; i + 1 < b.length; i++) {
        if (b[i] !== 0xff) continue;
        if (b[i + 1] === 0xd8 && s < 0) s = i;
        else if (b[i + 1] === 0xd9 && s >= 0) { jpegs.push(new Blob([b.subarray(s, i + 2)], { type: "image/jpeg" })); s = -1; i++; }
      }
      var shownAt = -1, shown = null;
      return {
        frameAt: function (t) {
          var k = Math.min(jpegs.length - 1, Math.floor(t * FPS + 1e-6));
          if (k < 0) return Promise.resolve(null);
          if (k === shownAt) return Promise.resolve(shown);
          return createImageBitmap(jpegs[k]).then(function (bm) { if (shown) shown.close(); shown = bm; shownAt = k; return bm; });
        },
        close: function () { if (shown) shown.close(); }
      };
    }
    // (the access units: a picture's slice with whatever came before it - SPS, PPS, SEI)
    var nals = [], i0 = -1;
    for (var j = 0; j + 2 < b.length; j++) {
      if (b[j] === 0 && b[j + 1] === 0 && b[j + 2] === 1) {
        var st = j > 0 && b[j - 1] === 0 ? j - 1 : j;
        if (i0 >= 0) nals.push(b.subarray(i0, st));
        i0 = st; j += 2;
      }
    }
    if (i0 >= 0) nals.push(b.subarray(i0));
    var units = [], pending = [], sps = null;
    nals.forEach(function (n) {
      var h = n[2] === 1 ? 3 : 4, type = n[h] & 0x1f;
      if (type === 7 && !sps) sps = n.subarray(h);
      if (type === 1 || type === 5) { pending.push(n); var all = new Uint8Array(pending.reduce(function (t, x) { return t + x.length; }, 0)), o = 0; pending.forEach(function (x) { all.set(x, o); o += x.length; }); units.push({ key: type === 5, data: all }); pending = []; }
      else pending.push(n);
    });
    if (!sps || !units.length) throw new Error("the 3D scene's film couldn't be read");
    var hex = function (v) { return (v < 16 ? "0" : "") + v.toString(16); };
    var codec = "avc1." + hex(sps[1]) + hex(sps[2]) + hex(sps[3]);
    var once = false;
    return decoded(function () {
      if (once) return Promise.resolve(null);
      once = true;
      return Promise.resolve({ config: { codec: codec }, chunks: units.map(function (u, k) { return { type: u.key ? "key" : "delta", timestamp: Math.round(k * 1e6 / FPS), data: u.data }; }), start: 0, span: film.secs });
    });
  });
}

// a clip's sound, as one stretch (s from its start) - n samples a channel at 48 kHz, silence where
// there's none
function clipSound(pieces, n) {
  var L = new Float32Array(n), R = new Float32Array(n), offset = 0;
  return pieces.reduce(function (chain, pc) {
    return chain.then(function () {
      return indexOf(pc.blob).then(function (ix) {
        var cfg = M.audioConfig(ix), here = offset;
        offset += pc.to - pc.from;
        if (!cfg) return;
        return M.stretch(pc.blob, ix, pc.from + ix.start, pc.to + ix.start).then(function (st) {
          var k = st && st.keep.filter(function (e) { return e.track.handler === "soun"; })[0];
          if (!k || !k.samples.length) return;
          var ts = k.track.timescale, zero = pc.from + ix.start, failed = null;
          var dec = new AudioDecoder({
            output: function (ad) {
              try {
                var frames = ad.numberOfFrames, ch = ad.numberOfChannels, ratio = ad.sampleRate / SR;
                var at = Math.round((here + ad.timestamp / 1e6 - zero) * SR), planes = [];
                for (var c = 0; c < Math.min(2, ch); c++) { var p = new Float32Array(frames); ad.copyTo(p, { planeIndex: c, format: "f32-planar" }); planes.push(p); }
                if (planes.length === 1) planes.push(planes[0]);
                var count = Math.floor(frames / ratio);
                for (var i = 0; i < count; i++) {
                  var o = at + i;
                  if (o < 0 || o >= n) continue;
                  var x = i * ratio, x0 = Math.floor(x), w = x - x0, x1 = Math.min(frames - 1, x0 + 1);
                  L[o] = planes[0][x0] * (1 - w) + planes[0][x1] * w;
                  R[o] = planes[1][x0] * (1 - w) + planes[1][x1] * w;
                }
              } catch (err) { failed = failed || err; }
              ad.close();
            },
            error: function (err) { failed = failed || err; }
          });
          dec.configure(cfg);
          k.samples.forEach(function (s) { dec.decode(new EncodedAudioChunk({ type: "key", timestamp: Math.round(s.dts / ts * 1e6), data: s.data })); });
          return dec.flush().then(function () { dec.close(); if (failed) throw failed; });
        });
      });
    });
  }, Promise.resolve()).then(function () { return { L: L, R: R }; });
}

function bitmap(blob) { return blob ? createImageBitmap(blob) : Promise.resolve(null); }

function build(job) {
  var W = job.size.w, H = job.size.h, sound = !!job.sound;
  var fade = typeof job.fade === "number" && isFinite(job.fade) ? clamp(job.fade, 0, 2) : 0.4;
  var steps = job.steps || [], began = Date.now();
  var canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext("2d", { alpha: false });
  var writer = new M.Writer(), vtrack = null, atrack = null, out = null, writes = Promise.resolve(), failed = null;
  var venc = null, aenc = null, frameNo = 0, audioPos = 0, made = 0, scenes = 0, seconds = 0;
  var plan = steps.reduce(function (t, s) { return t + planned(s); }, 0), madeSecs = 0;
  function planned(s) { return s.film ? s.film.secs : (s.to - s.from) / 1000 + (s.card ? s.cardSecs || 3 : 0); }
  // (a step's length as made: its recording from where it starts, its card's seconds after the clip's end)
  function lengthOf(st) {
    var film = st.film || null, card = !film && st.card ? st : null, cardSecs = card ? st.cardSecs || 3 : 0;
    var srcAt = film ? 0 : st.pieces[0].at + st.pieces[0].from * 1000, srcDur = film ? film.secs : st.pieces.reduce(function (t, p) { return t + (p.to - p.from); }, 0);
    var cardAt = card ? clamp((st.to - srcAt) / 1000, 0.5, srcDur) : 0, total = film ? film.secs : card ? cardAt + cardSecs : srcDur;
    return { srcAt: srcAt, srcDur: srcDur, cardAt: cardAt, total: total, frames: Math.max(1, Math.round(total * FPS)) };
  }
  // 🎵 the music under it all (2026-12-21 - as server/reel.js addMusic): the songs one after the other,
  // round again when they run out, in over 0.5 s, out over the last 3 s; the table's own sound under them
  var music = job.music && Array.isArray(job.music.tracks) ? job.music : null, tracks = [], musicLen = 0, allSamples = 0;
  if (music) tracks = music.tracks.filter(function (t) { return t && t.L && t.L.length > 0 && t.R && t.R.length === t.L.length; });
  musicLen = tracks.reduce(function (t, k) { return t + k.L.length; }, 0);
  if (!musicLen) music = null;
  else allSamples = steps.reduce(function (t, st) { return t + lengthOf(st).frames * (SR / FPS); }, 0);
  var tableGain = music ? clamp(Number(music.table) || 0, 0, 1) : 1, musicGain = tableGain >= 1 ? 0.7 : tableGain > 0 ? 0.9 : 1;
  function mixMusic(L, R) {
    var p = audioPos % musicLen, k = 0, IN = 0.5 * SR, OUT = 3 * SR;
    while (p >= tracks[k].L.length) { p -= tracks[k].L.length; k++; }
    var t = tracks[k];
    for (var i = 0; i < L.length; i++) {
      var at = audioPos + i, g = musicGain;
      if (at < IN) g *= at / IN;
      if (at > allSamples - OUT) g *= Math.max(0, (allSamples - at) / OUT);
      L[i] = Math.max(-1, Math.min(1, L[i] * tableGain + t.L[p] * g));
      R[i] = Math.max(-1, Math.min(1, R[i] * tableGain + t.R[p] * g));
      if (++p >= t.L.length) { p = 0; k = (k + 1) % tracks.length; t = tracks[k]; }
    }
  }
  function told(whose, now, joining) {
    self.postMessage({ type: "progress", clip: whose + 1, clips: job.clips, done: Math.round((joining ? plan : Math.min(plan, madeSecs + now)) * 10) / 10, total: Math.round(plan * 10) / 10, joining: !!joining, elapsed: Date.now() - began });
  }
  function put(bytes) { writes = writes.then(function () { return out.write(bytes); }); }
  function onChunk(kind) {
    return function (chunk, meta) {
      try {
        var data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        if (kind === "vide") {
          if (!vtrack) vtrack = writer.track({ handler: "vide", timescale: FPS * 1000, width: W, height: H, stsd: M.stsdAvc(W, H, new Uint8Array(meta.decoderConfig.description)) });
          writer.sample(vtrack, data.length, 1000, chunk.type === "key");
        } else {
          if (!atrack) atrack = writer.track({ handler: "soun", timescale: SR, stsd: M.stsdAac(SR, 2, new Uint8Array(meta.decoderConfig.description)) });
          writer.sample(atrack, data.length, Math.round((chunk.duration || 1024 * 1e6 / SR) * SR / 1e6), true);
        }
        put(data);
      } catch (err) { failed = failed || err; }
    };
  }
  function room(enc) {
    if (failed) return Promise.reject(failed);
    if (enc.encodeQueueSize <= 4) return Promise.resolve();
    return new Promise(function (resolve) { enc.addEventListener("dequeue", function on() { if (enc.encodeQueueSize <= 2) { enc.removeEventListener("dequeue", on); resolve(); } }); });
  }
  function openEncoders() {
    var tries = H264.slice();
    function nextCodec() {
      if (!tries.length) return Promise.reject(new Error("this browser can't encode H.264 video"));
      var cfg = { codec: tries.shift(), width: W, height: H, bitrate: 8000000, framerate: FPS, avc: { format: "avc" }, latencyMode: "quality" };
      return VideoEncoder.isConfigSupported(cfg).then(function (r) { return r && r.supported ? cfg : nextCodec(); }, nextCodec);
    }
    return nextCodec().then(function (cfg) {
      venc = new VideoEncoder({ output: onChunk("vide"), error: function (err) { failed = failed || err; } });
      venc.configure(cfg);
      if (!sound || typeof AudioEncoder !== "function") { sound = false; return; }
      var acfg = { codec: "mp4a.40.2", sampleRate: SR, numberOfChannels: 2, bitrate: 128000 };
      // (no AAC encoder in this browser: the video without its sound)
      return AudioEncoder.isConfigSupported(acfg).then(function (r) {
        if (!r || !r.supported) { sound = false; return; }
        aenc = new AudioEncoder({ output: onChunk("soun"), error: function (err) { failed = failed || err; } });
        aenc.configure(acfg);
      }, function () { sound = false; });
    });
  }
  function emitSound(L, R) {
    if (music) mixMusic(L, R);
    for (var o = 0; o < L.length; o += 1024) {
      var n = Math.min(1024, L.length - o), data = new Float32Array(n * 2);
      data.set(L.subarray(o, o + n), 0);
      data.set(R.subarray(o, o + n), n);
      var ad = new AudioData({ format: "f32-planar", sampleRate: SR, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(audioPos * 1e6 / SR), data: data });
      aenc.encode(ad);
      ad.close();
      audioPos += n;
    }
  }
  // (the picture filling the reel, centred)
  function cover(img) {
    if (!img) return;
    var iw = img.displayWidth || img.width, ih = img.displayHeight || img.height, k = Math.max(W / iw, H / ih);
    ctx.drawImage(img, (W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k);
  }
  function dark(a) { if (a <= 0) return; ctx.globalAlpha = 1; ctx.fillStyle = "rgba(0,0,0," + (0.6 * a) + ")"; ctx.fillRect(0, 0, W, H); }
  function placeCard(bm) { var k = Math.min(1, (W * 0.9) / bm.width); return { k: k, x: Math.round((W - bm.width * k) / 2), y: Math.round((H - bm.height * k) / 2) }; }

  // one step: a clip (with its card), or a 🧊 scene -> what goes over the next one's start (carry)
  function makeStep(st, n, carry) {
    var film = st.film || null, card = !film && st.card ? st : null, cardSecs = card ? st.cardSecs || 3 : 0, f = card ? Math.min(fade, cardSecs / 2) : 0;
    var m = lengthOf(st), srcAt = m.srcAt, cardAt = m.cardAt, total = m.total;
    var frames = m.frames, mySecs = planned(st), src = null, look = {};
    var before = carry && !carry.still ? carry : null, tail = carry && carry.still ? { still: carry.still, fade: Math.min(carry.fade, total / 2) } : null;
    return Promise.all([
      bitmap(!film && st.bug), bitmap(card && st.card), bitmap(card && st.roll && st.roll.strip), bitmap(card && st.roll && st.roll.flash),
      Promise.all(card && st.qroll ? st.qroll.map(function (q) { return bitmap(q.strip); }) : []),
      bitmap(!film && st.debug && st.debug.panel), Promise.all(!film && st.debug ? st.debug.marks.map(function (m) { return bitmap(m.png); }) : [])
    ]).then(function (bms) {
      look.bug = bms[0];
      if (card && bms[1]) {
        look.card = Object.assign({ bm: bms[1] }, placeCard(bms[1]));
        look.strips = [];
        if (bms[2]) look.strips.push({ bm: bms[2], r: st.roll });
        look.flash = bms[3];
        bms[4].forEach(function (bm, k) { if (bm) look.strips.push({ bm: bm, r: st.qroll[k], q: true }); });
        look.rollAt = cardAt + Math.min(f + 0.3, cardSecs * 0.3);
        look.d = Math.min(0.6, cardSecs * 0.25);
        look.landed = look.rollAt + look.d;
        look.qAt = look.strips.some(function (s) { return !s.q; }) ? look.landed + Math.min(0.15, cardSecs * 0.05) : look.rollAt;
      }
      look.panel = bms[5];
      look.marks = [];
      var markY = H * 0.03;
      bms[6].forEach(function (bm, k) {
        if (!bm) return;
        var at = (st.debug.marks[k].at - srcAt) / 1000;
        if (at > -0.05 && at < total) look.marks.push({ bm: bm, at: at, y: markY });
        markY += bm.height + H * 0.012;
      });
      return film ? sceneVideo(film) : clipVideo(st.pieces);
    }).then(function (s) {
      src = s;
      // the sound: the clip's own (a scene's: silence) - a moment's turn in after a card, out at its end
      if (!sound) return;
      var nA = frames * (SR / FPS);
      return (film ? Promise.resolve({ L: new Float32Array(nA), R: new Float32Array(nA) }) : clipSound(st.pieces, nA)).then(function (a) {
        var ramp = function (from, len, up) {
          for (var i = 0; i < len; i++) { var o = from + i; if (o < 0 || o >= nA) continue; var g = up ? i / len : 1 - i / len; a.L[o] *= g; a.R[o] *= g; }
        };
        if (carry) ramp(0, Math.round(SOUND_CUT * SR), true);
        if (card) { var out2 = st.last ? SOUND_OUT : SOUND_CUT, len = Math.round(out2 * SR); ramp(nA - len, len, false); }
        emitSound(a.L, a.R);
      });
    }).then(function () {
      var i = 0;
      function draw(img, t) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, W, H);
        cover(img);
        // the caption, bottom left (till the card)
        if (look.bug && (!card || t < cardAt)) {
          var bw = Math.min(look.bug.width, W * 0.9), bh = look.bug.height * bw / look.bug.width;
          ctx.drawImage(look.bug, Math.round(W * 0.035), H - bh - Math.round(H * 0.045), bw, bh);
        }
        // the card before, fading off this start - the dark with it, its numbers as they landed
        if (before && t < before.fade) {
          var ab = 1 - t / before.fade;
          dark(ab);
          ctx.globalAlpha = ab;
          ctx.drawImage(before.bm, before.x, before.y, before.bm.width * before.k, before.bm.height * before.k);
          before.strips.forEach(function (s) { var r = s.r; ctx.drawImage(s.bm, 0, r.h, r.w, r.h, before.x + r.x * before.k, before.y + r.y * before.k, r.w * before.k, r.h * before.k); });
          ctx.globalAlpha = 1;
        }
        // the 🧊 scene before: its last picture fading off
        if (tail && t < tail.fade) { ctx.globalAlpha = 1 - t / tail.fade; ctx.drawImage(tail.still, 0, 0, W, H); ctx.globalAlpha = 1; }
        // the card: the video darker, the card fading in over the middle, its numbers rolling
        if (look.card) {
          var ac = f > 0 ? clamp((t - cardAt) / f, 0, 1) : t >= cardAt ? 1 : 0;
          if (ac > 0) {
            var c = look.card;
            dark(ac);
            ctx.globalAlpha = ac;
            ctx.drawImage(c.bm, c.x, c.y, c.bm.width * c.k, c.bm.height * c.k);
            look.strips.forEach(function (s) {
              var r = s.r, at = s.q ? look.qAt : look.rollAt, p = clamp((t - at) / look.d, 0, 1), y = t < at ? 0 : t > at + look.d ? r.h : r.h * p * p * (3 - 2 * p);
              ctx.globalAlpha = ac;
              ctx.drawImage(s.bm, 0, y, r.w, r.h, c.x + r.x * c.k, c.y + r.y * c.k, r.w * c.k, r.h * c.k);
              if (!s.q && look.flash) {
                var fi = clamp((t - (look.landed - 0.05)) / 0.12, 0, 1), fo = 1 - clamp((t - (look.landed + 0.15)) / 0.7, 0, 1);
                if (fi * fo > 0) { ctx.globalAlpha = fi * fo; ctx.drawImage(look.flash, c.x + r.fx * c.k, c.y + r.fy * c.k, look.flash.width * c.k, look.flash.height * c.k); }
              }
            });
            ctx.globalAlpha = 1;
          }
        }
        // 🐞 its panel, top left; its moments, top right from their moment on
        if (look.panel) ctx.drawImage(look.panel, W * 0.02, H * 0.03);
        look.marks.forEach(function (m) { if (m.at <= 0 || t >= m.at) ctx.drawImage(m.bm, W * 0.98 - m.bm.width, m.y); });
        // (a card after the last clip: to black)
        if (card && st.last && f > 0 && t > total - f) { ctx.fillStyle = "rgba(0,0,0," + clamp((t - (total - f)) / f, 0, 1) + ")"; ctx.fillRect(0, 0, W, H); }
      }
      function next() {
        if (i >= frames) return Promise.resolve();
        var t = i / FPS;
        return src.frameAt(t).then(function (img) {
          draw(img, t);
          var vf = new VideoFrame(canvas, { timestamp: Math.round(frameNo * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
          venc.encode(vf, { keyFrame: i === 0 || frameNo % GOP === 0 });
          vf.close();
          frameNo++;
          i++;
          if (i % FPS === 0) told(st.whose, Math.min(mySecs, i / FPS));
          return room(venc);
        }).then(next);
      }
      return next();
    }).then(function () {
      src.close();
      madeSecs += mySecs;
      seconds += frames / FPS;
      if (film) {
        scenes++;
        // (its last picture fading off its clip - no fade: a cut)
        return fade > 0 ? createImageBitmap(canvas).then(function (still) { return { still: still, fade: fade }; }) : null;
      }
      made++;
      return card && f > 0 && look.card ? { bm: look.card.bm, k: look.card.k, x: look.card.x, y: look.card.y, strips: look.strips, fade: f } : null;
    }, function (err) { if (src) src.close(); throw err; });
  }

  return job.out.createWritable().then(function (w) {
    out = w;
    put(writer.head());
    return openEncoders();
  }).then(function () {
    return steps.reduce(function (chain, st, n) {
      return chain.then(function (carry) { told(st.whose, 0); return makeStep(st, n, carry); });
    }, Promise.resolve(null));
  }).then(function () {
    told(steps.length ? steps[steps.length - 1].whose : 0, 0, true);
    return Promise.all([venc.flush(), aenc ? aenc.flush() : null]);
  }).then(function () {
    if (failed) throw failed;
    venc.close(); if (aenc) aenc.close();
    return writes;
  }).then(function () {
    var end = writer.tail();
    return out.write(end.moov).then(function () { return out.write({ type: "write", position: end.sizeAt, data: end.size }); }).then(function () { return out.close(); });
  }).then(function () {
    return { seconds: Math.round(seconds * 10) / 10, clips: made, scenes: scenes, sound: sound, songs: sound && music ? tracks.length : 0 };
  }, function (err) {
    try { if (venc) venc.close(); if (aenc) aenc.close(); } catch (e) {}
    return (out ? out.abort().catch(function () {}) : Promise.resolve()).then(function () { throw err; });
  });
}
