// Tonight's highlights (P35) on the Mac: a reel cut from the recordings with ffmpeg - each clip
// re-encoded to one size (16:9 1920x1080 or 9:16 1080x1920, the picture filled and centred),
// its score bug (a PNG the app draws - this ffmpeg has no text filter) laid over the bottom
// left, sound only when asked for, then the clips joined. The clips are chosen by the app (it
// knows the scores, the runs, who said yes - js/lib/highlights.js); this only cuts.
// A clip with a score card (🎞 One video's winning shots - js/cue-viewer.js, another PNG the app
// draws): the video goes on under it for its seconds (the last picture held if the recording
// stops), darkened, the card fading in over the middle - with a roll (clip.roll: the winner's
// number as a strip PNG, the old one over the new, and a glow), the old score rolling up into the
// new and its panel flashing gold as it lands, then the players' Q-Scores rolling the same way
// (clip.qroll); then straight to the next clip, the card
// and the dark fading off it as it starts (2026-11-26, the user: "make sure that the transition
// from the score card goes straight to the next clip") - after the last clip, all to black. Its
// fade (in, and off the next clip) as long as asked (opts.fade - 0: none, the card just there).
// How far it's got (opts.onProgress - 2026-11-28, the user: "is it possible to have also a progress
// bar for the job?"): { clip (the one being made, from 1), clips, done, total (seconds of video),
// joining (the last step), elapsed (ms) } - as each clip starts and ends, and every second while
// ffmpeg makes one (its -progress file).
// 🐞 Debug (clip.debug - 2026-11-28, the user: "debug the 'detect last shot moment' ... write on
// the video 1- shot detected 2- win clicked 3- reason for switching video"): the app's panel over
// the top left, each moment's label over the top right from that moment on.
// 🧊 A 3D scene before a clip (clip.scene - 2026-12-04, the user: "insert the 3d representation in
// between the winning shots so the final result would show the 3d timeline when players are
// matched, they start the play, then we see the real winning shot, then the score card"): a film
// the page drew frame by frame (js/night-play.js film - raw H.264, or JPEG pictures one after the
// other) made a piece like the clips - the same size, 30 fps, codec, and silence when the reel has
// sound, so they all still join without re-encoding; the card before fading off its start as off a
// clip's; its last picture then fading off the clip's start the same way (opts.fade - 0: a cut).
// No recording for its clip: no scene either.
// rec: the recorder's own helpers { ffmpeg, runFfmpeg, piecesFor, root }.
"use strict";
var fs = require("fs");
var os = require("os");
var path = require("path");
var childProcess = require("child_process");

// "Tonight's highlights 2026-10-29" -> a file name we can serve back
function reelFileName(name) {
  return (String(name || "Highlights").replace(/[\/\\:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 120) || "Highlights") + ".mp4";
}
function sizeFor(aspect, short) {
  short = Math.max(240, Math.min(2160, Math.round((short || 1080) / 2) * 2));
  var long = Math.round((short * 16) / 9 / 2) * 2;
  return aspect === "9:16" ? { w: short, h: long } : { w: long, h: short };
}

// a PNG's size (its IHDR) -> { w, h } or null
function pngSize(buf) {
  return buf && buf.length > 24 && buf.toString("ascii", 12, 16) === "IHDR" ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) } : null;
}
// where a score card goes on the picture: in the middle, its own size - smaller, to 90 % of the
// width, should the picture be narrower -> { k (its scale), x, y }
function placeCard(card, size) {
  var px = pngSize(card) || { w: Math.round(size.w * 0.5), h: Math.round(size.h * 0.5) };
  var k = Math.min(1, (size.w * 0.9) / px.w);
  return { k: k, x: Math.round((size.w - px.w * k) / 2), y: Math.round((size.h - px.h * k) / 2) };
}

// does this file have sound?
function hasAudio(rec, file, cb) {
  var probe = rec.ffmpeg() ? path.join(path.dirname(rec.ffmpeg()), "ffprobe") : null;
  if (!probe) return cb(false);
  childProcess.execFile(probe, ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", file], { timeout: 30000 }, function (err, stdout) {
    cb(!err && String(stdout).trim().length > 0);
  });
}

// One clip's source as one file: the part it's in, or (across parts) the
// pieces joined without re-encoding. -> cb(err, { file, from, dur, at (when its
// first picture was, wall-clock ms) })
function clipSource(rec, clip, tmpDir, i, cb) {
  var pieces = rec.piecesFor(clip.from, clip.to);
  if (!pieces.length) return cb(new Error("no recording covers that moment"));
  var at = pieces[0].at + pieces[0].from * 1000;
  if (pieces.length === 1) return cb(null, { file: pieces[0].file, from: pieces[0].from, dur: pieces[0].to - pieces[0].from, at: at });
  var list = [], k = 0;
  (function next() {
    if (k === pieces.length) {
      var listFile = path.join(tmpDir, "list-" + i + ".txt"), joined = path.join(tmpDir, "joined-" + i + ".mp4");
      fs.writeFileSync(listFile, list.map(function (f) { return "file '" + f.replace(/'/g, "'\\''") + "'"; }).join("\n"));
      return rec.runFfmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", joined], function (err) {
        cb(err, { file: joined, from: 0, dur: (clip.to - clip.from) / 1000, at: at });
      });
    }
    var pc = pieces[k], piece = path.join(tmpDir, "piece-" + i + "-" + k + ".mp4");
    k++;
    rec.runFfmpeg(["-ss", pc.from.toFixed(3), "-i", pc.file, "-t", (pc.to - pc.from).toFixed(3), "-c", "copy", "-avoid_negative_ts", "make_zero", piece], function (err) {
      if (err) return cb(err);
      list.push(piece);
      next();
    });
  })();
}

// A 3D scene's source (step: { film: { file, format "h264" | "mjpeg", secs }, clip (the clip it's
// before) }): its film as the page drew it - a raw H.264 stream, or JPEG pictures one after the other,
// 30 a second, read as they are - none when no recording covers its clip (the clip will be left out:
// no scene for nothing) -> cb(err, { file, from, dur, at, demux (how ffmpeg's to read it) })
function sceneSource(rec, step, tmpDir, i, cb) {
  if (!rec.piecesFor(step.clip.from, step.clip.to).length) return cb(new Error("no recording covers its clip"));
  var demux = step.film.format === "mjpeg" ? ["-f", "image2pipe", "-framerate", "30", "-c:v", "mjpeg"] : ["-f", "h264", "-framerate", "30"];
  cb(null, { file: step.film.file, from: 0, dur: step.film.secs, at: 0, demux: demux });
}
// (a 3D scene has no sound - silence under it, when the reel has sound)
function noAudio(rec, file, cb) { cb(false); }
// a made piece's last picture as a PNG (file) -> cb(file, or null)
function lastPicture(rec, seg, file, cb) {
  rec.runFfmpeg(["-sseof", "-0.3", "-i", seg, "-an", "-update", "1", file], function (err) { cb(!err && fs.existsSync(file) ? file : null); });
}

// opts: { clips: [{ from, to (wall-clock ms), bug: PNG Buffer or null, card: PNG Buffer
// or null (its score card after it), cardSecs, roll: { strip, flash (PNG Buffers), x, y, w, h
// (the number's box in the card), fx, fy (the glow's corner) } or null, qroll: [{ strip, x, y,
// w, h }] (the Q-Scores'), debug: { panel (PNG Buffer or null), marks [{ at (wall-clock ms), png }] }
// or null, scene: { file, format, secs } (a 3D scene before it - see sceneSource) or null }],
// aspect "16:9" | "9:16", sound (false), size (the short side, 1080),
// name, outDir (default <recordings>/Highlights), fade (a score card's, s - 0.4), music: { files (🎵 the
// songs, in their order), table (the table's own sound under them, 0-1) } or null - see addMusic }
// -> cb(err, { file, path, seconds, clips (made), scenes (3D scenes made), skipped (the clips left out),
// songs (🎵 the songs under it) | musicError (why there's none - made without it) })
function buildReel(rec, opts, cb) {
  if (!rec.ffmpeg()) return cb(new Error("ffmpeg isn't on this computer"));
  var clips = (opts.clips || []).filter(function (c) { return c && c.to > c.from; });
  if (!clips.length) return cb(new Error("no clips"));
  // (what's made, one after the other: each clip - one with a 3D scene before it: the scene first,
  // { film, clip }; whose: the clip each one is for, from 0)
  var steps = [], whose = [];
  clips.forEach(function (c, k) {
    if (c.scene && c.scene.file && c.scene.secs > 0) { steps.push({ film: c.scene, clip: c }); whose.push(k); }
    steps.push(c); whose.push(k);
  });
  var size = sizeFor(opts.aspect, opts.size), sound = !!opts.sound;
  var outDir = opts.outDir || path.join(rec.root(), "Highlights");
  fs.mkdirSync(outDir, { recursive: true });
  var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-reel-"));
  // (carry: the score card before - { card (its PNG), strips [{ file, r }] (its numbers - landed),
  // k, x, y, fade } - laid over the next clip's start as it fades off)
  // (a 3D scene's carry: { still (its last picture, a PNG the reel's size), fade } - fading off the clip
  // after it)
  var segs = [], skipped = [], seconds = 0, i = 0, carry = null, madeScenes = 0;
  var fade = typeof opts.fade === "number" && isFinite(opts.fade) ? Math.max(0, Math.min(2, opts.fade)) : 0.4;
  var SOUND_OUT = 0.6, SOUND_CUT = 0.15;
  function done(err, result) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    cb(err, result);
  }
  // (the seconds the video will be, the clips done so far - made or left out - and the one being made;
  // a 3D scene: its clip's, its seconds counted)
  var plan = steps.reduce(function (t, c) { return t + planned(c); }, 0), madeSecs = 0, began = Date.now();
  function planned(c) { return c.film ? c.film.secs : (c.to - c.from) / 1000 + (c.card && c.card.length ? c.cardSecs || 3 : 0); }
  // (music: 🎵 the songs being put under it, once joined)
  function told(now, joining, music) {
    if (typeof opts.onProgress !== "function") return;
    var got = joining ? plan : Math.min(plan, madeSecs + (now || 0));
    try { opts.onProgress({ clip: i ? whose[i - 1] + 1 : 0, clips: clips.length, done: Math.round(got * 10) / 10, total: Math.round(plan * 10) / 10, joining: !!joining, music: !!music, elapsed: Date.now() - began }); } catch (e) {}
  }
  (function next() {
    told();
    if (i === steps.length) {
      if (!segs.length) return done(new Error("no recording covers those moments"));
      told(0, true);
      var name = reelFileName(opts.name), out = path.join(outDir, name);
      var listFile = path.join(tmpDir, "reel.txt");
      // (🎵 with music: joined first, the songs put under it after)
      var music = opts.music && opts.music.files && opts.music.files.length ? opts.music : null, joined = music ? path.join(tmpDir, "joined.mp4") : out;
      fs.writeFileSync(listFile, segs.map(function (f) { return "file '" + f.replace(/'/g, "'\\''") + "'"; }).join("\n"));
      return rec.runFfmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", joined], function (err) {
        var made = function (more) { return Object.assign({ file: name, path: out, seconds: Math.round(seconds * 10) / 10, clips: segs.length - madeScenes, scenes: madeScenes, skipped: skipped }, more); };
        if (err || !music) return done(err, err ? null : made({}));
        told(0, true, true);
        addMusic(rec, joined, out, seconds, music, function (merr, songs) {
          if (!merr) return done(null, made({ songs: songs }));
          // (the songs couldn't go under it: the video as it was, all the same)
          try { fs.renameSync(joined, out); } catch (e) { try { fs.copyFileSync(joined, out); } catch (e2) { return done(e2); } }
          done(null, made({ musicError: merr.message }));
        });
      });
    }
    var clip = steps[i], n = i, card = clip.card && clip.card.length ? clip.card : null, cardSecs = card ? clip.cardSecs || 3 : 0, film = clip.film || null;
    var cardOut = carry, end = n === steps.length - 1, f = card ? Math.min(fade, cardSecs / 2) : 0, mySecs = planned(clip);
    i++;
    told();
    // (a score card: the recording after the clip too, under it; a 3D scene: its film - see sceneSource)
    (film ? sceneSource : clipSource)(rec, card ? { from: clip.from, to: clip.to + cardSecs * 1000 } : clip, tmpDir, n, function (err, src) {
      if (err) { if (!film) skipped.push(whose[n]); madeSecs += mySecs; return next(); }
      (film ? noAudio : hasAudio)(rec, src.file, function (audio) {
        var seg = path.join(tmpDir, "seg-" + n + ".mp4");
        // (the card from where the clip ends; all of it: the clip and the card)
        var cardAt = card ? Math.max(0.5, Math.min(src.dur, (clip.to - src.at) / 1000)) : 0, total = card ? cardAt + cardSecs : src.dur;
        var num = function (v) { return v.toFixed(3); };
        var args = src.demux ? src.demux.concat(["-i", src.file]) : ["-ss", num(src.from), "-t", num(src.dur), "-i", src.file];
        var inputs = 1, bugInput = -1, silenceInput = -1, mine = null;
        var still = function (buf, name, secs) {
          var file = path.join(tmpDir, name + "-" + n + ".png");
          fs.writeFileSync(file, buf);
          args.push("-loop", "1", "-framerate", "30", "-t", num(secs), "-i", file);
          return { file: file, input: inputs++ };
        };
        if (clip.bug && clip.bug.length) {
          var bugFile = path.join(tmpDir, "bug-" + n + ".png");
          fs.writeFileSync(bugFile, clip.bug);
          args.push("-i", bugFile);
          bugInput = inputs++;
        }
        // the card: where it goes (its own size - smaller should the video be), its pieces - the
        // strips that roll (the score's, the Q-Scores')
        if (card) {
          mine = placeCard(card, size);
          mine.card = still(card, "card", total);
          mine.strips = [];
          if (clip.roll) {
            mine.strips.push({ r: clip.roll, s: still(clip.roll.strip, "strip", total) });
            if (clip.roll.flash) mine.flash = still(clip.roll.flash, "flash", total);
          }
          (clip.qroll || []).forEach(function (q, k) { mine.strips.push({ r: q, s: still(q.strip, "q" + k, total), q: true }); });
        }
        // (the card before, fading off this clip: its own, its numbers landed)
        var before = cardOut && !cardOut.still ? { k: cardOut.k, x: cardOut.x, y: cardOut.y } : null;
        if (before) {
          before.card = { input: inputs++ };
          args.push("-loop", "1", "-framerate", "30", "-t", num(cardOut.fade + 0.1), "-i", cardOut.card);
          before.strips = cardOut.strips.map(function (st) {
            args.push("-loop", "1", "-framerate", "30", "-t", num(cardOut.fade + 0.1), "-i", st.file);
            return { r: st.r, input: inputs++ };
          });
        }
        // (the 3D scene before: its last picture, fading off this clip)
        var tail = cardOut && cardOut.still ? { input: inputs++, fade: Math.min(cardOut.fade, total / 2) } : null;
        if (tail) args.push("-loop", "1", "-framerate", "30", "-t", num(tail.fade + 0.1), "-i", cardOut.still);
        if (sound && !audio) {
          args.push("-f", "lavfi", "-t", num(total), "-i", "anullsrc=r=48000:cl=stereo");
          silenceInput = inputs++;
        }
        // the picture: filled and centred (a card: the last picture held, should the recording
        // stop first - a 3D scene too, should its film come a frame short), the bug over the bottom
        // left (till the card)
        var graph = "[0:v]scale=" + size.w + ":" + size.h + ":force_original_aspect_ratio=increase,crop=" + size.w + ":" + size.h + ",setsar=1,fps=30,format=yuv420p" + (card || film ? ",tpad=stop_mode=clone:stop_duration=" + num(total) : "") + "[v0]";
        var last = "v0", label = 0;
        // lays [in] (a still, how it's to look - fades) over the picture at (x, y) -> graph
        var lay = function (input, look, x, y, extra) {
          var tag = "l" + (label++), outTag = "o" + label;
          graph += ";[" + input + ":v]format=rgba" + look + "[" + tag + "];[" + last + "][" + tag + "]overlay=x=" + Math.round(x) + ":y=" + Math.round(y) + ":format=auto" + (extra || "") + "[" + outTag + "]";
          last = outTag;
        };
        var scaled = function (k) { return k < 1 ? ",scale=iw*" + k.toFixed(4) + ":-1" : ""; };
        var dimOf = function (d) { return "color=c=black@0.6:s=" + size.w + "x" + size.h + ":r=30:d=" + num(d) + ",format=rgba"; };
        if (bugInput !== -1) {
          graph += ";[" + bugInput + ":v]scale=w='min(iw," + Math.round(size.w * 0.9) + ")':h=-1[bug];[" + last + "][bug]overlay=x=" + Math.round(size.w * 0.035) + ":y=main_h-overlay_h-" + Math.round(size.h * 0.045) + ":format=auto" + (card ? ":enable='lt(t," + num(cardAt) + ")'" : "") + "[vb]";
          last = "vb";
        }
        // the card before: fading off this clip's start, the dark with it
        if (before) {
          var going = ",fade=t=out:st=0:d=" + num(cardOut.fade) + ":alpha=1";
          graph += ";" + dimOf(cardOut.fade + 0.1) + going + "[dimout];[" + last + "][dimout]overlay=format=auto:eof_action=pass[vo]";
          last = "vo";
          lay(before.card.input, scaled(before.k) + going, before.x, before.y, ":eof_action=pass");
          before.strips.forEach(function (st) {
            lay(st.input, ",crop=" + st.r.w + ":" + st.r.h + ":0:" + st.r.h + scaled(before.k) + going, before.x + st.r.x * before.k, before.y + st.r.y * before.k, ":eof_action=pass");
          });
        }
        // the 3D scene before: its last picture over this clip's start, fading off it (the caption
        // under it - the clip comes through, all of it)
        if (tail) lay(tail.input, ",fade=t=out:st=0:d=" + num(tail.fade) + ":alpha=1", 0, 0, ":eof_action=pass");
        // the card: the video darker, the card fading in over the middle
        if (card) {
          // (no fade: there at once)
          var coming = f > 0 ? ",fade=t=in:st=" + num(cardAt) + ":d=" + num(f) + ":alpha=1" : "", from = f > 0 ? "" : ":enable='gte(t," + num(cardAt) + ")'";
          graph += ";" + dimOf(total) + coming + "[dim];[" + last + "][dim]overlay=format=auto" + from + "[vd]";
          last = "vd";
          lay(mine.card.input, scaled(mine.k) + coming, mine.x, mine.y, from);
          // the old score turning into the new: the winner's number rolling up (a box of the
          // strip, moving down it - eased), its panel flashing gold as the new one lands; then the
          // Q-Scores, all at once (no score rolling: they go first)
          var rollAt = cardAt + Math.min(f + 0.3, cardSecs * 0.3), d = Math.min(0.6, cardSecs * 0.25), landed = rollAt + d;
          var qAt = mine.strips.some(function (st) { return !st.q; }) ? landed + Math.min(0.15, cardSecs * 0.05) : rollAt;
          mine.strips.forEach(function (st) {
            var r = st.r, at = st.q ? qAt : rollAt, p = "(t-" + num(at) + ")/" + num(d);
            var y = "if(lt(t," + num(at) + "),0,if(gt(t," + num(at + d) + ")," + r.h + "," + r.h + "*" + p + "*" + p + "*(3-2*" + p + ")))";
            lay(st.s.input, ",crop=" + r.w + ":" + r.h + ":0:'" + y + "'" + scaled(mine.k) + coming, mine.x + r.x * mine.k, mine.y + r.y * mine.k, from);
            if (!st.q && mine.flash) lay(mine.flash.input, scaled(mine.k) + ",fade=t=in:st=" + num(landed - 0.05) + ":d=0.12:alpha=1,fade=t=out:st=" + num(landed + 0.15) + ":d=0.7:alpha=1", mine.x + r.fx * mine.k, mine.y + r.fy * mine.k);
          });
        }
        // 🐞 debug (clip.debug - js/cue-viewer.js): its panel over the top left all along, the
        // card's time too; its moments' labels (the shot the camera detected, the win clicked,
        // the switch - { at (wall-clock ms), png }) over the top right from their moment on, one
        // under the other - a moment not in this piece of video: not shown (its row kept)
        if (clip.debug) {
          if (clip.debug.panel) lay(still(clip.debug.panel, "debug", total).input, "", size.w * 0.02, size.h * 0.03);
          var markY = size.h * 0.03;
          clip.debug.marks.forEach(function (m, k) {
            var px = pngSize(m.png) || { w: 0, h: 0 }, at = (m.at - src.at) / 1000;
            if (at > -0.05 && at < total) lay(still(m.png, "mark" + k, total).input, "", size.w * 0.98 - px.w, markY, at > 0 ? ":enable='gte(t," + num(at) + ")'" : "");
            markY += px.h + size.h * 0.012;
          });
        }
        // (a card after the last clip: the video ends - to black)
        graph += ";[" + last + "]" + (card && end && f > 0 ? "fade=t=out:st=" + num(total - f) + ":d=" + num(f) + "," : "") + "format=yuv420p[v]";
        if (sound) {
          // (the sound: a moment's turn at the cut after a card - the end: fading out)
          var af = ["aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo"];
          if (card) af.push("apad");
          if (cardOut) af.push("afade=t=in:st=0:d=" + SOUND_CUT);
          if (card) af.push("afade=t=out:st=" + num(total - (end ? SOUND_OUT : SOUND_CUT)) + ":d=" + (end ? SOUND_OUT : SOUND_CUT));
          graph += ";[" + (silenceInput !== -1 ? silenceInput : 0) + ":a]" + af.join(",") + "[a]";
        }
        args.push("-filter_complex", graph, "-map", "[v]");
        if (sound) args.push("-map", "[a]", "-c:a", "aac", "-b:a", "128k");
        else args.push("-an");
        args.push("-t", num(total), "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-r", "30", "-g", "60", "-pix_fmt", "yuv420p", seg);
        // (how far ffmpeg is in this one, every second)
        var progFile = path.join(tmpDir, "progress-" + n + ".txt");
        var watch = setInterval(function () {
          var t = 0;
          try { var m = String(fs.readFileSync(progFile)).match(/out_time_us=\d+/g); if (m) t = Number(m[m.length - 1].split("=")[1]) / 1e6; } catch (e) {}
          told(Math.min(mySecs, total > 0 ? t / total * mySecs : 0));
        }, 1000);
        rec.runFfmpeg(["-progress", progFile].concat(args), function (err2) {
          clearInterval(watch);
          madeSecs += mySecs;
          // (a 3D scene that couldn't be made: its clip all the same, the card before fading off it)
          if (err2) { if (!film) skipped.push(whose[n]); return next(); }
          segs.push(seg);
          seconds += total;
          // (a 3D scene: its last picture fading off its clip - no fade: a cut)
          if (film) {
            madeScenes++;
            carry = null;
            if (!(fade > 0)) return next();
            return lastPicture(rec, seg, path.join(tmpDir, "last-" + n + ".png"), function (png) { carry = png ? { still: png, fade: fade } : null; next(); });
          }
          carry = card && f > 0 ? { card: mine.card.file, strips: mine.strips.map(function (st) { return { file: st.s.file, r: st.r }; }), k: mine.k, x: mine.x, y: mine.y, fade: f } : null;
          next();
        });
      });
    });
  })();
}

// 🎵 The music under the whole video (2026-12-21, the user: "while making the final movie, I would like
// to be able to add a sound track of my choice to the movie by uploading multiple files of music"): the
// songs one after the other in the order chosen - from the first again when they run out - faded in at
// the start, out over the last 3 s; the table's own sound under them (music.table: its loudness - 0.3
// under the music, 1 as loud, 0 none; the music a little down when the table's as loud). A song that
// can't be read: left out. -> cb(err, how many songs are in it)
function addMusic(rec, video, out, secs, music, cb) {
  var probe = path.join(path.dirname(rec.ffmpeg()), "ffprobe"), lengths = [];
  var table = Math.max(0, Math.min(1, Number(music.table) || 0)), gain = table >= 1 ? 0.7 : table > 0 ? 0.9 : 1;
  var num = function (v) { return v.toFixed(3); };
  (function next(k) {
    if (k < music.files.length) {
      return childProcess.execFile(probe, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", music.files[k]], { timeout: 30000 }, function (err, stdout) {
        var d = parseFloat(String(stdout || "").trim());
        lengths.push(!err && d > 0.5 ? d : 0);
        next(k + 1);
      });
    }
    var songs = music.files.filter(function (f, k) { return lengths[k] > 0; }), lens = lengths.filter(function (d) { return d > 0; });
    if (!songs.length) return cb(new Error("none of the music files could be read"));
    // (as many as the video needs - round again when they run out)
    var list = [], got = 0;
    for (var j = 0; got < secs && list.length < 60; j++) { list.push(songs[j % songs.length]); got += lens[j % songs.length]; }
    hasAudio(rec, video, function (audio) {
      var args = ["-i", video];
      list.forEach(function (f) { args.push("-i", f); });
      var graph = list.map(function (f, k) { return "[" + (k + 1) + ":a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[s" + k + "]"; }).join(";") +
        ";" + list.map(function (f, k) { return "[s" + k + "]"; }).join("") + "concat=n=" + list.length + ":v=0:a=1,atrim=0:" + num(secs) + ",asetpts=PTS-STARTPTS,volume=" + gain +
        ",afade=t=in:d=0.5,afade=t=out:st=" + num(Math.max(0, secs - 3)) + ":d=" + num(Math.min(3, secs)) + "[mus]";
      if (audio && table > 0) graph += ";[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=" + table + "[tab];[tab][mus]amix=inputs=2:duration=longest:normalize=0,atrim=0:" + num(secs) + "[a]";
      else graph += ";[mus]anull[a]";
      args.push("-filter_complex", graph, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-t", num(secs), "-movflags", "+faststart", out);
      rec.runFfmpeg(args, function (err) { cb(err, err ? 0 : songs.length); });
    });
  })(0);
}

module.exports = { buildReel: buildReel, reelFileName: reelFileName, sizeFor: sizeFor, addMusic: addMusic };
