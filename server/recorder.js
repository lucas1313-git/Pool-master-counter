// The recorder's side on the computer (record.html records, cues.html
// finds the moments again). The recording page sends its video here in
// small pieces as it goes - an hours-long evening never has to fit in the
// browser - and this keeps it on disk, in ~/Movies/Pool Master Counter/:
//
//   2026-10-25 20h05/            one folder per recording
//     session.json               when it started, its parts (each with its
//                                start and end time), the crop it was made with
//     part-001.mp4, part-002...  the video, a new part every few minutes, so
//                                each one is quick to open and to jump around in
//     shots.json                 the camera's shots while it recorded (the balls
//                                into the pockets - where a winning shot's clip ends)
//   cues.json                    every cue (a marked moment), all recordings
//   Clips/                       the cues cut out as their own videos
//
// With ffmpeg on the computer (Homebrew's, or anywhere on the usual paths),
// each finished part is rewritten with its index at the front (instant
// jumps, no re-encoding), and a cue is cut out as a clip in a second.
// Without it the recording and the cues still work; clips don't.
//
//   POST   /api/rec/start                    { mime, ext, crop, camera } -> { id }
//   POST   /api/rec/:id/part/:n              (video bytes, appended; X-Started-At on the first)
//   POST   /api/rec/:id/part/:n/end          { startedAt, endedAt }
//   POST   /api/rec/:id/stop                 { endedAt }
//   POST   /api/rec/:id/pause, /resume        ⏸ paused / ▶ going on - the same recording ({ at })
//   POST   /api/rec/:id/shots                a shot the camera saw end (its balls into the pockets)
//   GET    /api/rec/:id/shots                the recording's shots -> { shots }
//   POST   /api/rec/:id/scan                 { at, notBefore, job, striker } 🔍 the ball that won it, found in
//                                            the recording -> { shots, ... } (server/shot-scan.js)
//   GET    /api/rec/scan/progress/:job       how far that's got -> { done, total } (s of video)
//   GET    /api/rec/sessions                 every recording, newest first
//   DELETE /api/rec/sessions/:id             to the Trash, with its cues (not while it records;
//                                            exported clips are kept)
//   GET    /api/rec/:id/file/:name           a part (seekable: Range requests); ?live=<token>: the
//                                            one still being recorded, as a copy to jump around in
//   GET    /api/rec/cues                     every cue, newest first
//   POST   /api/rec/cues                     a new cue -> the cue (with its id)
//   PATCH  /api/rec/cues/:cue                change it (finish it, rename it)
//   DELETE /api/rec/cues/:cue
//   POST   /api/rec/cues/:cue/clip           cut it out -> { file }
//   GET    /api/rec/clips/:name              a clip
//   POST   /api/rec/reel                     { clips, aspect, sound, name, fade, job } 🎞 the clips
//                                            joined into one video (server/reel.js) -> { file, ... }
//   POST   /api/rec/reel/scene               (its video bytes; X-Scene-Format) 🧊 a 3D scene, sent
//                                            before the reel that names it -> { id }
//   POST   /api/rec/reel/music               (a song's bytes; X-Music-Name) 🎵 music for the reel,
//                                            sent before it -> { id }
//   GET    /api/rec/info                     where it all goes, ffmpeg or not
//   GET    /api/rec/settings                 { keepDays } (0: keep them all)
//   POST   /api/rec/settings                 { keepDays: 0 | 7 | 14 | 30 | 90 }
// Like the camera relay: no login, the local network only.
//
// Keeping them (settings.json, keepDays): a recording older than that goes to
// the Trash on its own (at start-up, when the setting changes, every few
// hours) - its cues cut out as clips first (they're kept in Clips/), and one
// with cues it can't cut (no ffmpeg) is left alone. 0, the default: kept.

var fs = require("fs");
var path = require("path");
var os = require("os");
var childProcess = require("child_process");

var MAX_JSON = 256 * 1024;
// (a reel's request carries a small PNG score bug a clip - a winning shot's, its score card too)
var MAX_REEL_JSON = 64 * 1024 * 1024;
// (🧊 a 3D scene's film, sent before the reel - some 5 s of H.264, a few MB; as JPEG pictures, tens)
var MAX_SCENE_BYTES = 300 * 1024 * 1024, SCENE_KEEP_MS = 3 * 3600000;
// (🎵 a song for the reel - an MP3 of a few MB, a long WAV hundreds)
var MAX_MUSIC_BYTES = 500 * 1024 * 1024;
var reel = require("./reel");
var shotScan = require("./shot-scan");

function root() { return path.join(os.homedir(), "Movies", "Pool Master Counter"); }
function cuesFile() { return path.join(root(), "cues.json"); }
function settingsFile() { return path.join(root(), "settings.json"); }
var KEEP_DAYS = [0, 7, 14, 30, 90];
function loadSettings() { var s = readJson(settingsFile(), {}); return { keepDays: KEEP_DAYS.indexOf(s.keepDays) !== -1 ? s.keepDays : 0 }; }
function clipsDir() { return path.join(root(), "Clips"); }
// 🧊 One video's 3D scenes, between their upload and their reel (the computer's temporary folder)
function scenesDir() { return path.join(os.tmpdir(), "pmc-reel-scenes"); }
// (one whose reel never came: gone after 3 hours)
function sweepScenes(dir) {
  dir = dir || scenesDir();
  fs.readdirSync(dir).forEach(function (n) {
    var f = path.join(dir, n);
    try { if (Date.now() - fs.statSync(f).mtimeMs > SCENE_KEEP_MS) fs.rmSync(f, { force: true }); } catch (e) {}
  });
}
// 🎵 One video's music, the same way (gone after 3 hours, or once its reel is made)
function musicDir() { return path.join(os.tmpdir(), "pmc-reel-music"); }

var ffmpegPath;
function ffmpeg() {
  if (ffmpegPath !== undefined) return ffmpegPath;
  ffmpegPath = null;
  var tries = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"];
  (process.env.PATH || "").split(path.delimiter).forEach(function (d) { if (d) tries.push(path.join(d, "ffmpeg")); });
  for (var i = 0; i < tries.length; i++) {
    try { fs.accessSync(tries[i], fs.constants.X_OK); ffmpegPath = tries[i]; break; } catch (e) {}
  }
  return ffmpegPath;
}
function runFfmpeg(args, cb) {
  var bin = ffmpeg();
  if (!bin) return cb(new Error("ffmpeg isn't on this computer"));
  childProcess.execFile(bin, ["-hide_banner", "-loglevel", "error", "-y"].concat(args), { timeout: 10 * 60 * 1000 }, function (err, stdout, stderr) {
    cb(err ? new Error((stderr || err.message).toString().trim().split("\n").pop()) : null);
  });
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return fallback; }
}
function writeJson(file, obj) {
  var tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1));
  fs.renameSync(tmp, file);
}
function readBody(req, cb, limit) {
  var chunks = [], size = 0, done = false;
  req.on("data", function (c) { size += c.length; if (size > (limit || MAX_JSON)) { done = true; req.destroy(); cb(null); return; } chunks.push(c); });
  req.on("end", function () { if (done) return; done = true; try { cb(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { cb(null); } });
  req.on("error", function () { if (!done) { done = true; cb(null); } });
}
function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

// ids are folder names we made: "2026-10-25 20h05" (+ " (2)")
function sessionDir(id) {
  if (typeof id !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}h\d{2}( \(\d+\))?$/.test(id)) return null;
  return path.join(root(), id);
}
function partName(n, ext) { return "part-" + String(n).padStart(3, "0") + "." + ext; }
function pad2(n) { return String(n).padStart(2, "0"); }
function folderName(t) {
  var d = new Date(t);
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + "h" + pad2(d.getMinutes());
}
// a file name from a cue's name - letters, digits and - _ . only
function safeFileName(name) {
  return String(name || "clip").replace(/[\/\\:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 160) || "clip";
}

function loadSession(id) {
  var dir = sessionDir(id);
  if (!dir) return null;
  var s = readJson(path.join(dir, "session.json"), null);
  return s ? { dir: dir, s: s } : null;
}
function saveSession(x) { writeJson(path.join(x.dir, "session.json"), x.s); }

// A finished part with its index moved to the front: opens and jumps at
// once (no re-encoding). The part keeps its name; done next to it first.
function makeSeekable(dir, file, cb) {
  if (!ffmpeg() || !/\.mp4$/.test(file)) return cb && cb(null);
  var src = path.join(dir, file), tmp = path.join(dir, file.replace(/\.mp4$/, ".seek.mp4"));
  runFfmpeg(["-i", src, "-c", "copy", "-movflags", "+faststart", tmp], function (err) {
    if (err) { try { fs.unlinkSync(tmp); } catch (e) {} return cb && cb(err); }
    try { fs.renameSync(tmp, src); } catch (e) { return cb && cb(e); }
    cb && cb(null);
  });
}

// The file still being recorded can't be jumped around in (it grows, no
// index yet): asked for with ?live=<token>, a copy of it as it is now, its
// index at the front (no re-encoding - about half a second for 10 minutes
// of 1080p). One copy serves every request for 4 s, and a token keeps the
// copy it first got (a player reads it in pieces over time); the last 3
// copies are kept, and all go when the file ends.
var LIVE_COPY_MS = 4000, LIVE_COPIES_KEPT = 3;
var liveCopies = {}; // the part's path -> { list: [{ path, at, tokens }], making: [callbacks] | null }
function liveCopy(dir, file, token, cb) {
  var src = path.join(dir, file), st = liveCopies[src] || (liveCopies[src] = { list: [], making: null });
  var give = function (err, c) { if (err) return cb(err); c.tokens[token] = true; cb(null, c.path); };
  var known = st.list.filter(function (c) { return c.tokens[token]; })[0];
  if (known && fs.existsSync(known.path)) return cb(null, known.path);
  var fresh = st.list[st.list.length - 1];
  if (fresh && Date.now() - fresh.at < LIVE_COPY_MS && fs.existsSync(fresh.path)) return give(null, fresh);
  if (st.making) return st.making.push(give);
  st.making = [give];
  var at = Date.now(), ext = path.extname(file), out = path.join(dir, file.slice(0, -ext.length) + ".live-" + at + ext);
  runFfmpeg(["-i", src, "-c", "copy"].concat(ext === ".mp4" ? ["-movflags", "+faststart"] : []).concat([out]), function (err) {
    var waiting = st.making, c = err ? null : { path: out, at: at, tokens: {} };
    st.making = null;
    if (c) {
      st.list.push(c);
      while (st.list.length > LIVE_COPIES_KEPT) { try { fs.unlinkSync(st.list.shift().path); } catch (e) {} }
    } else { try { fs.unlinkSync(out); } catch (e) {} }
    waiting.forEach(function (w) { w(err, c); });
  });
}
function dropLiveCopies(dir, file) {
  delete liveCopies[path.join(dir, file)];
  var stem = file.replace(/\.\w+$/, "") + ".live-";
  try { fs.readdirSync(dir).forEach(function (n) { if (n.indexOf(stem) === 0) { try { fs.unlinkSync(path.join(dir, n)); } catch (e) {} } }); } catch (e) {}
}

// A new recording starts: any left open before it (the page closed or the computer slept - never
// stopped, or paused an hour ago and never gone on) ends where its last file does. (Not one still
// being written - another page recording - nor paused a moment ago.)
function closeLeftOpen() {
  var now = Date.now();
  try {
    fs.readdirSync(root()).forEach(function (n) {
      var x = loadSession(n);
      if (!x || x.s.endedAt) return;
      var last = x.s.parts[x.s.parts.length - 1], written = 0;
      if (last) { try { written = fs.statSync(path.join(x.dir, last.file)).mtimeMs; } catch (e) {} }
      if (x.s.pausedAt ? now - x.s.pausedAt < 3600000 : now - (written || x.s.startedAt) < 120000) return;
      var end = x.s.pausedAt || (last && last.endedAt) || written;
      x.s.endedAt = Math.round(end || x.s.startedAt);
      x.s.pausedAt = null;
      saveSession(x);
    });
  } catch (e) {}
}

function loadCues() { return readJson(cuesFile(), []); }
function saveCues(cues) { fs.mkdirSync(root(), { recursive: true }); writeJson(cuesFile(), cues); }

// The parts covering [from, to] (wall-clock ms) of the recordings, with
// where in each part that is (seconds).
function piecesFor(from, to) {
  var pieces = [];
  var dirs = [];
  try { dirs = fs.readdirSync(root()).filter(function (n) { return !!sessionDir(n); }); } catch (e) {}
  dirs.forEach(function (id) {
    var x = loadSession(id);
    if (!x) return;
    var parts = (x.s.parts || []).slice().sort(function (a, b) { return a.n - b.n; });
    parts.forEach(function (p, i) {
      // (the part still being recorded: up to now - ffmpeg reads what's there)
      var end = p.endedAt || (!x.s.endedAt && i === parts.length - 1 ? Date.now() : null);
      if (!p.startedAt || !end || end <= from || p.startedAt >= to) return;
      pieces.push({ file: path.join(x.dir, p.file), at: p.startedAt, from: Math.max(0, (from - p.startedAt) / 1000), to: (Math.min(to, end) - p.startedAt) / 1000 });
    });
  });
  pieces.sort(function (a, b) { return a.at - b.at; });
  return pieces;
}

// (outDir: another folder than Clips/ - a day's cue folder)
function cutClip(cue, cb, outDir) {
  if (!cue.startedAt || !cue.endedAt) return cb(new Error("the cue isn't finished"));
  var pieces = piecesFor(cue.startedAt, cue.endedAt);
  if (!pieces.length) return cb(new Error("no recording covers that moment"));
  fs.mkdirSync(outDir || clipsDir(), { recursive: true });
  var name = safeFileName(cue.name) + ".mp4", out = path.join(outDir || clipsDir(), name);
  if (pieces.length === 1) {
    var p = pieces[0];
    return runFfmpeg(["-ss", p.from.toFixed(2), "-i", p.file, "-t", (p.to - p.from).toFixed(2), "-c", "copy", "-avoid_negative_ts", "make_zero", "-movflags", "+faststart", out], function (err) { cb(err, name); });
  }
  // across parts: each piece cut, then joined
  var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-clip-")), list = [], i = 0;
  (function next() {
    if (i === pieces.length) {
      var listFile = path.join(tmpDir, "list.txt");
      fs.writeFileSync(listFile, list.map(function (f) { return "file '" + f.replace(/'/g, "'\\''") + "'"; }).join("\n"));
      return runFfmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", out], function (err) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        cb(err, name);
      });
    }
    var pc = pieces[i], piece = path.join(tmpDir, "piece-" + i + ".mp4");
    i++;
    runFfmpeg(["-ss", pc.from.toFixed(2), "-i", pc.file, "-t", (pc.to - pc.from).toFixed(2), "-c", "copy", "-avoid_negative_ts", "make_zero", piece], function (err) {
      if (err) { fs.rmSync(tmpDir, { recursive: true, force: true }); return cb(err); }
      list.push(piece);
      next();
    });
  })();
}

// A recording to the Trash (it can be put back from there), its cues with
// it - the clips already cut stay. -> { trash, cues } or throws.
function trashSession(id, x) {
  var trash = path.join(os.homedir(), ".Trash"), dest = path.join(trash, "Pool Master Counter " + id), k = 2;
  fs.mkdirSync(trash, { recursive: true });
  while (fs.existsSync(dest)) dest = path.join(trash, "Pool Master Counter " + id + " (" + k++ + ")");
  fs.renameSync(x.dir, dest);
  var span = { s: x.s.startedAt, e: x.s.endedAt || Date.now() };
  // (a 📌 kept cue stays, its clip in Clips/)
  var cues = loadCues(), left = cues.filter(function (c) {
    if (c.keep && c.clip) return true;
    return c.session ? c.session !== id : !(c.startedAt >= span.s && c.startedAt <= span.e);
  });
  if (left.length !== cues.length) saveCues(left);
  return { trash: dest, cues: cues.length - left.length };
}
function cuesOf(id, x) {
  var span = { s: x.s.startedAt, e: x.s.endedAt || Date.now() };
  return loadCues().filter(function (c) { return c.session ? c.session === id : c.startedAt >= span.s && c.startedAt <= span.e; });
}

// ---- 📁 A folder of each day's cues (2026-10-29 request) ----
// "Pool Master Cues 2026-10-29 Jo - Kim - Lee" in the recordings folder: the
// day's cues (not the 🎱 game marks) cut out as clips. Each pool day (it
// turns at 5 a.m. - js/lib/pool-day.js) is made once it's over (looked at
// every hour, the last 14 days), or now from the cues page; its name follows
// who's on its cues (renamed as more come). Deleted (from the cues page: to
// the Trash; or in the Finder), it isn't made again on its own.
var poolDay = require("../js/lib/pool-day.js");
var CUE_FOLDER_PREFIX = "Pool Master Cues ";
function cueFoldersFile() { return path.join(root(), "cue-folders.json"); }
function loadCueFolders() { var s = readJson(cueFoldersFile(), {}); return s && typeof s === "object" ? s : {}; }
function saveCueFolders(s) { fs.mkdirSync(root(), { recursive: true }); writeJson(cueFoldersFile(), s); }
function cueDay(c) { return poolDay.localDateStrFromTs(c.startedAt); }
function dayCues(date) { return loadCues().filter(function (c) { return c.kind !== "game" && c.startedAt && c.endedAt && cueDay(c) === date; }); }
// everyone on a day's cues (players, opponents, "A-vs-B", "Bob+Chris"), A-Z
function dayPlayers(cues) {
  var names = {};
  cues.forEach(function (c) {
    [c.player, c.opponent, c.matchup, c.cameraShooter].forEach(function (s) {
      String(s || "").split(/\s*(?:-vs-|\+|&|,| v )\s*/).forEach(function (n) { n = n.trim(); if (n) names[n.toLowerCase()] = names[n.toLowerCase()] || n; });
    });
  });
  return Object.keys(names).map(function (k) { return names[k]; }).sort(function (a, b) { return a.localeCompare(b); });
}
function cueFolderName(date, cues) {
  var players = dayPlayers(cues), list = players.join(" - ");
  // (a long night: as many as fit in a file name, then "+ n more")
  var room = 150 - (CUE_FOLDER_PREFIX + date + " ").length;
  for (var n = players.length; n > 0 && list.length > room; n--) list = players.slice(0, n - 1).join(" - ") + " + " + (players.length - n + 1) + " more";
  return safeFileName(CUE_FOLDER_PREFIX + date + (list ? " " + list : "")).replace(/\.+$/, "");
}
// the day's folder as it is on disk now (whatever its players say)
function existingCueFolder(date) {
  try {
    var hit = fs.readdirSync(root()).filter(function (n) { return n.indexOf(CUE_FOLDER_PREFIX + date) === 0 && fs.statSync(path.join(root(), n)).isDirectory(); })[0];
    return hit ? path.join(root(), hit) : null;
  } catch (e) { return null; }
}
// makes (or brings up to date) a day's folder -> cb(err, { name, dir, cut, files })
function buildCueFolder(date, cb) {
  var cues = dayCues(date);
  if (!cues.length) return cb(new Error("no cues that day"));
  var name = cueFolderName(date, cues), dir = path.join(root(), name), was = existingCueFolder(date);
  try {
    if (was && was !== dir) fs.renameSync(was, dir);
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) { return cb(e); }
  var cut = 0, i = 0;
  (function next() {
    if (i >= cues.length) {
      var state = loadCueFolders();
      state[date] = { name: name, built: Date.now(), deleted: false };
      saveCueFolders(state);
      return cb(null, { name: name, dir: dir, cut: cut, files: fs.readdirSync(dir).filter(function (f) { return /\.mp4$/.test(f); }).length });
    }
    var c = cues[i++];
    if (fs.existsSync(path.join(dir, safeFileName(c.name) + ".mp4"))) return next();
    cutClip(c, function (err) { if (!err) cut++; next(); }, dir);
  })();
}
// every finished day of the last 14 not made yet (nor deleted) -> cb(dates made)
var cueFoldersRunning = false;
function makeDueCueFolders(now, cb) {
  if (cueFoldersRunning || !ffmpeg()) return cb && cb([]);
  cueFoldersRunning = true;
  var today = poolDay.localDateStrFromTs(now), state = loadCueFolders(), days = {};
  loadCues().forEach(function (c) {
    if (c.kind === "game" || !c.startedAt || !c.endedAt || now - c.startedAt > 14 * 86400000) return;
    var d = cueDay(c);
    if (d !== today && !(state[d] && (state[d].built || state[d].deleted))) days[d] = true;
  });
  var dates = Object.keys(days).sort(), made = [];
  (function next(i) {
    if (i >= dates.length) { cueFoldersRunning = false; return cb && cb(made); }
    buildCueFolder(dates[i], function (err) { if (!err) made.push(dates[i]); next(i + 1); });
  })(0);
}
function deleteCueFolder(date) {
  var dir = existingCueFolder(date), state = loadCueFolders();
  state[date] = Object.assign(state[date] || {}, { deleted: true });
  saveCueFolders(state);
  if (!dir) return null;
  var trash = path.join(os.homedir(), ".Trash"), dest = path.join(trash, path.basename(dir)), k = 2;
  fs.mkdirSync(trash, { recursive: true });
  while (fs.existsSync(dest)) dest = path.join(trash, path.basename(dir) + " (" + k++ + ")");
  fs.renameSync(dir, dest);
  return dest;
}
// every day with cues (newest first): its folder's name, whether it's there, how many clips
function listCueFolders() {
  var state = loadCueFolders(), days = {};
  loadCues().forEach(function (c) { if (c.kind !== "game" && c.startedAt && c.endedAt) (days[cueDay(c)] = days[cueDay(c)] || []).push(c); });
  return Object.keys(days).sort().reverse().map(function (d) {
    var dir = existingCueFolder(d), files = 0;
    try { if (dir) files = fs.readdirSync(dir).filter(function (f) { return /\.mp4$/.test(f); }).length; } catch (e) {}
    return { date: d, name: dir ? path.basename(dir) : cueFolderName(d, days[d]), exists: !!dir, files: files, cues: days[d].length, deleted: !!(state[d] && state[d].deleted) && !dir };
  });
}

// Recordings older than keepDays: their cues cut out, then to the Trash.
// cb(names trashed).
var retentionRunning = false;
function applyRetention(now, cb) {
  var keep = loadSettings().keepDays;
  if (!keep || retentionRunning) return cb && cb([]);
  retentionRunning = true;
  var ids = [];
  try { ids = fs.readdirSync(root()).filter(function (n) { return !!sessionDir(n); }); } catch (e) {}
  var old = ids.map(function (id) { return { id: id, x: loadSession(id) }; }).filter(function (o) {
    return o.x && o.x.s.endedAt && now - o.x.s.endedAt > keep * 86400000;
  });
  var gone = [];
  (function next(i) {
    if (i >= old.length) { retentionRunning = false; return cb && cb(gone); }
    // (a game mark is a moment - nothing to cut, nothing to keep)
    var o = old[i], uncut = cuesOf(o.id, o.x).filter(function (c) { return !c.clip && c.endedAt && c.kind !== "game"; });
    if (uncut.length && !ffmpeg()) return next(i + 1); // (its cues can't be kept as clips: it stays)
    (function cutNext(j) {
      if (j >= uncut.length) {
        try { trashSession(o.id, o.x); gone.push(o.id); console.log("[recorder] " + o.id + " is older than " + keep + " days - moved to the Trash"); } catch (e) { console.warn("[recorder] couldn't move " + o.id + " to the Trash: " + e.message); }
        return next(i + 1);
      }
      cutClip(uncut[j], function (err, name) {
        if (err) { console.warn("[recorder] kept " + o.id + ": a cue couldn't be cut (" + err.message + ")"); return next(i + 1); }
        var cues = loadCues();
        cues.forEach(function (c) { if (c.id === uncut[j].id) c.clip = name; });
        saveCues(cues);
        cutNext(j + 1);
      });
    })(0);
  })(0);
}

function attachRecorderRoutes(app) {
  // (kept recordings: looked at shortly after start-up, then every 6 hours)
  setTimeout(function () { applyRetention(Date.now()); }, 15000).unref();
  setInterval(function () { applyRetention(Date.now()); }, 6 * 3600 * 1000).unref();
  // (📁 each finished day's cue folder: shortly after start-up, then every hour)
  setTimeout(function () { makeDueCueFolders(Date.now()); }, 20000).unref();
  setInterval(function () { makeDueCueFolders(Date.now()); }, 3600 * 1000).unref();
  app.get("/api/rec/cue-folders", function (req, res) { sendJson(res, 200, { folder: root(), today: poolDay.localDateStrFromTs(Date.now()), ffmpeg: !!ffmpeg(), days: listCueFolders() }); });
  app.post("/api/rec/cue-folders/:date", function (req, res) {
    var date = req.params.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendJson(res, 400, { error: "a date, like 2026-10-29" });
    if (!ffmpeg()) return sendJson(res, 500, { error: "ffmpeg isn't on this computer" });
    buildCueFolder(date, function (err, r) {
      if (err) return sendJson(res, 404, { error: err.message });
      sendJson(res, 200, { name: r.name, folder: r.dir, cut: r.cut, files: r.files });
    });
  });
  app.delete("/api/rec/cue-folders/:date", function (req, res) {
    var date = req.params.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendJson(res, 400, { error: "a date, like 2026-10-29" });
    try { sendJson(res, 200, { trash: deleteCueFolder(date) }); } catch (e) { sendJson(res, 500, { error: e.message }); }
  });
  app.get("/api/rec/settings", function (req, res) { sendJson(res, 200, loadSettings()); });
  app.post("/api/rec/settings", function (req, res) {
    readBody(req, function (b) {
      if (!b || KEEP_DAYS.indexOf(Number(b.keepDays)) === -1) return sendJson(res, 400, { error: "keepDays: one of " + KEEP_DAYS.join(", ") });
      fs.mkdirSync(root(), { recursive: true });
      writeJson(settingsFile(), { keepDays: Number(b.keepDays) });
      applyRetention(Date.now(), function (gone) { sendJson(res, 200, { keepDays: Number(b.keepDays), trashed: gone }); });
    });
  });

  app.get("/api/rec/info", function (req, res) {
    sendJson(res, 200, { folder: root(), ffmpeg: !!ffmpeg() });
  });

  app.post("/api/rec/start", function (req, res) {
    readBody(req, function (b) {
      if (!b) return sendJson(res, 400, { error: "bad request" });
      fs.mkdirSync(root(), { recursive: true });
      closeLeftOpen();
      var startedAt = Number(b.startedAt) || Date.now(), id = folderName(startedAt), k = 2;
      while (fs.existsSync(path.join(root(), id))) id = folderName(startedAt) + " (" + k++ + ")";
      var dir = path.join(root(), id);
      fs.mkdirSync(dir);
      var ext = b.ext === "webm" ? "webm" : "mp4";
      var s = { id: id, startedAt: startedAt, endedAt: null, mime: String(b.mime || ""), ext: ext, crop: b.crop || null, camera: String(b.camera || "").slice(0, 200), parts: [] };
      writeJson(path.join(dir, "session.json"), s);
      sendJson(res, 200, { id: id, folder: dir });
    });
  });

  app.post("/api/rec/:id/part/:n", function (req, res) {
    var x = loadSession(req.params.id), n = parseInt(req.params.n, 10);
    if (!x || !(n >= 1 && n < 10000)) return sendJson(res, 404, { error: "no such recording" });
    var file = partName(n, x.s.ext);
    if (!x.s.parts.some(function (p) { return p.n === n; })) {
      x.s.parts.push({ n: n, file: file, startedAt: Number(req.headers["x-started-at"]) || Date.now(), endedAt: null, bytes: 0 });
      saveSession(x);
    }
    var out = fs.createWriteStream(path.join(x.dir, file), { flags: "a" }), bytes = 0;
    req.on("data", function (c) { bytes += c.length; });
    req.pipe(out);
    out.on("finish", function () { sendJson(res, 200, { ok: true, bytes: bytes }); });
    out.on("error", function (e) { sendJson(res, 500, { error: e.message }); });
  });

  app.post("/api/rec/:id/part/:n/end", function (req, res) {
    readBody(req, function (b) {
      var x = loadSession(req.params.id), n = parseInt(req.params.n, 10);
      if (!x || !b) return sendJson(res, 404, { error: "no such recording" });
      var p = x.s.parts.filter(function (q) { return q.n === n; })[0];
      if (!p) return sendJson(res, 404, { error: "no such part" });
      if (Number(b.startedAt)) p.startedAt = Number(b.startedAt);
      p.endedAt = Number(b.endedAt) || Date.now();
      try { p.bytes = fs.statSync(path.join(x.dir, p.file)).size; } catch (e) {}
      saveSession(x);
      sendJson(res, 200, { ok: true });
      dropLiveCopies(x.dir, p.file);
      makeSeekable(x.dir, p.file, function (err) {
        if (err) console.warn("[recorder] couldn't index " + p.file + ": " + err.message);
      });
    });
  });

  // ⏸ Paused (the file so far ended - no new one till it goes on) and ▶ going on: the same recording
  app.post("/api/rec/:id/pause", function (req, res) {
    readBody(req, function (b) {
      var x = loadSession(req.params.id);
      if (!x) return sendJson(res, 404, { error: "no such recording" });
      if (!x.s.endedAt && !x.s.pausedAt) {
        x.s.pausedAt = (b && Number(b.at)) || Date.now();
        x.s.pauses = (x.s.pauses || []).concat([{ from: x.s.pausedAt, to: null }]);
        saveSession(x);
      }
      sendJson(res, 200, { ok: true });
    });
  });
  app.post("/api/rec/:id/resume", function (req, res) {
    readBody(req, function (b) {
      var x = loadSession(req.params.id);
      if (!x) return sendJson(res, 404, { error: "no such recording" });
      if (x.s.pausedAt) {
        var last = (x.s.pauses || [])[x.s.pauses.length - 1];
        if (last && !last.to) last.to = (b && Number(b.at)) || Date.now();
        x.s.pausedAt = null;
        saveSession(x);
      }
      sendJson(res, 200, { ok: true });
    });
  });

  app.post("/api/rec/:id/stop", function (req, res) {
    readBody(req, function (b) {
      var x = loadSession(req.params.id);
      if (!x) return sendJson(res, 404, { error: "no such recording" });
      x.s.endedAt = (b && Number(b.endedAt)) || Date.now();
      x.s.pausedAt = null;
      saveSession(x);
      sendJson(res, 200, { ok: true });
    });
  });

  // The camera's shots during a recording (record.html sends each one as it ends: when it began,
  // when the player got down on it, when everything was still again, the balls that went into a
  // pocket and when) - what a 🏆 winning shot's clip ends by (js/lib/winning-shots.js ballIn):
  // shots.json in the recording's folder
  var MAX_SHOTS = 20000;
  app.post("/api/rec/:id/shots", function (req, res) {
    readBody(req, function (b) {
      var x = loadSession(req.params.id);
      if (!x || !b) return sendJson(res, 404, { error: "no such recording" });
      var t = function (v) { v = Number(v); return isFinite(v) && v > 0 ? v : null; };
      var shot = { beganAt: t(b.beganAt), aimAt: t(b.aimAt), endedAt: t(b.endedAt), shot: !!b.shot, moved: typeof b.moved === "number" && isFinite(b.moved) ? b.moved : null,
        shooter: String(b.shooter || "").slice(0, 80), pockets: (Array.isArray(b.pockets) ? b.pockets : []).map(t).filter(Boolean).slice(0, 40) };
      if (!shot.endedAt) return sendJson(res, 400, { error: "no end" });
      var file = path.join(x.dir, "shots.json"), list = readJson(file, []);
      if (!Array.isArray(list)) list = [];
      list.push(shot);
      writeJson(file, list.slice(-MAX_SHOTS));
      sendJson(res, 200, { ok: true });
    });
  });
  app.get("/api/rec/:id/shots", function (req, res) {
    var x = loadSession(req.params.id);
    if (!x) return sendJson(res, 404, { error: "no such recording" });
    var list = readJson(path.join(x.dir, "shots.json"), []);
    sendJson(res, 200, { shots: Array.isArray(list) ? list : [] });
  });

  // 🔍 The ball that won a game, found in the recording itself (2026-11-28, the user: "it seem that
  // the app is not catching the shots. i need a post analysis of the shots when building the
  // videos" - server/shot-scan.js): the 45 s before the win was entered (from the game before's
  // win, if nearer) to a moment after - no shot there (the striker hit): back to 3 minutes.
  // What it found kept in scan.json in the recording's folder (one look per win - SCAN_VERSION: a
  // better look, looked at again).
  // striker: the ball the shots are made with - "white" (the cue ball), "black" (Reversed 8-Ball's 8)
  // -> { shots (as shots.json has them, source "video" - struckAt: the striker hit), hits [times the
  // striker was hit], drops [times a ball went in], cues (how many times a cue was seen), moved
  // [[from, to] - balls seen rolling], hidden [[from, to] - the table not to be seen, the balls not
  // where they lay after it], frames, tableFrames (the table found in), from, to, ms }
  // (SCAN_VERSION 4 - 2026-12-05, the user: "in the last video, the last shot got cut, again":
  // moved / hidden, so a clip never ends before the balls stopped rolling - js/lib/winning-shots.js
  // settled)
  // How far it's got (2026-11-28, the user: "i need a progress bar on the looking for the shot
  // operation"): job - the page's name for it - GET /api/rec/scan/progress/:job -> { done, total }
  // (seconds of video looked at, of all there is to look at), back (looking further back now - the
  // 45 s first: first), kept a minute after
  var SCAN_VERSION = shotScan.SCAN_VERSION, SCAN_BEFORE_MS = 45000, SCAN_BACK_MS = 3 * 60000, SCAN_AFTER_MS = 800;
  var scanJobs = {};
  app.get("/api/rec/scan/progress/:job", function (req, res) {
    var p = scanJobs[req.params.job];
    if (!p) return sendJson(res, 404, { error: "no such job" });
    sendJson(res, 200, p);
  });
  app.post("/api/rec/:id/scan", function (req, res) {
    readBody(req, function (b) {
      var x = loadSession(req.params.id), at = b && Number(b.at), notBefore = b && Number(b.notBefore) > 0 ? Number(b.notBefore) : 0;
      var job = b && typeof b.job === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(b.job) ? b.job : null, before = 0, striker = b && b.striker === "black" ? "black" : "white";
      var tell = function (p) { if (job) scanJobs[job] = { done: before + p.done, total: before + p.total, back: before > 0, first: before || p.total }; };
      var finish = function () { if (!job) return; scanJobs[job] = Object.assign({}, scanJobs[job], { finished: true }); var j = job; setTimeout(function () { delete scanJobs[j]; }, 60000); };
      if (!x || !(at > 0)) return sendJson(res, 404, { error: "no such recording" });
      if (!ffmpeg()) return sendJson(res, 409, { error: "ffmpeg isn't on this computer" });
      var file = path.join(x.dir, "scan.json"), kept = readJson(file, {}), key = SCAN_VERSION + "|" + Math.round(at) + "|" + Math.round(notBefore) + "|" + striker;
      if (kept && kept[key]) { tell({ done: 1, total: 1 }); finish(); return sendJson(res, 200, kept[key]); }
      var began = Date.now(), from = Math.max(notBefore, at - SCAN_BEFORE_MS), to = at + SCAN_AFTER_MS;
      var look = function (a, z, cb) {
        var pieces = piecesFor(a, z).filter(function (pc) { return pc.file.indexOf(x.dir + path.sep) === 0; });
        if (!pieces.length) return cb(null, null);
        var span = pieces.reduce(function (t, pc) { return t + Math.max(0, pc.to - pc.from); }, 0);
        tell({ done: 0, total: span });
        shotScan.scanPieces(ffmpeg(), pieces, function (err, found) { before += span; cb(err, found); }, tell, striker, at);
      };
      var said = function (found, a) {
        var out = { shots: found ? found.shots : [], hits: found ? found.struck : [], drops: found ? found.drops.map(function (d) { return d.at; }) : [], cues: found ? found.cueSeen.length : 0,
          moved: found ? found.moved : [], hidden: found ? found.hidden : [], frames: found ? found.frames : 0, tableFrames: found ? found.tableFrames : 0, from: a, to: to, ms: Date.now() - began };
        kept = readJson(file, {});
        if (!kept || typeof kept !== "object" || Array.isArray(kept)) kept = {};
        kept[key] = out;
        writeJson(file, kept);
        finish();
        sendJson(res, 200, out);
      };
      look(from, to, function (err, found) {
        if (err) { finish(); return sendJson(res, 500, { error: err.message }); }
        var back = Math.max(notBefore, at - SCAN_BACK_MS);
        if ((found && found.shots.length) || back >= from - 1000) return said(found, from);
        // (nothing in the 45 s: further back, the two looked at as one)
        look(back, from + 3000, function (err2, more) {
          if (err2 || !more) return said(found, from);
          if (found) { more.drops = more.drops.concat(found.drops); more.cueSeen = more.cueSeen.concat(found.cueSeen); more.shots = more.shots.concat(found.shots); more.struck = more.struck.concat(found.struck); more.frames += found.frames; more.tableFrames += found.tableFrames;
            more.moved = more.moved.concat(found.moved); more.hidden = more.hidden.concat(found.hidden); }
          said(more, back);
        });
      });
    });
  });

  app.get("/api/rec/sessions", function (req, res) {
    var list = [];
    try {
      fs.readdirSync(root()).forEach(function (n) {
        var x = loadSession(n);
        if (!x) return;
        // (no end yet: when its last file was written - recording still, or never stopped)
        var last = x.s.parts[x.s.parts.length - 1];
        if (!x.s.endedAt && last) try { x.s.writtenAt = fs.statSync(path.join(x.dir, last.file)).mtimeMs; } catch (e) {}
        list.push(x.s);
      });
    } catch (e) {}
    list.sort(function (a, b) { return b.startedAt - a.startedAt; });
    sendJson(res, 200, { folder: root(), sessions: list });
  });

  // A recording goes to the Trash (it can be put back from there) - its
  // cues with it, the clips already exported stay. Not while it records:
  // no end yet and a file written in the last minute (a recording that
  // was never stopped - the computer slept, the page closed - can go).
  app.delete("/api/rec/sessions/:id", function (req, res) {
    var x = loadSession(req.params.id);
    if (!x) return sendJson(res, 404, { error: "no such recording" });
    if (!x.s.endedAt) {
      var latest = 0;
      try { fs.readdirSync(x.dir).forEach(function (n) { latest = Math.max(latest, fs.statSync(path.join(x.dir, n)).mtimeMs); }); } catch (e) {}
      if (Date.now() - latest < 60000) return sendJson(res, 409, { error: "it's still recording - stop it first" });
    }
    var done;
    try { done = trashSession(req.params.id, x); } catch (e) { return sendJson(res, 500, { error: "couldn't move it to the Trash (" + e.message + ")" }); }
    sendJson(res, 200, { ok: true, trash: done.trash, cues: done.cues });
  });

  app.get("/api/rec/:id/file/:name", function (req, res) {
    var x = loadSession(req.params.id), name = req.params.name;
    if (!x || !/^part-\d{3,4}\.(mp4|webm)$/.test(name)) return sendJson(res, 404, { error: "not found" });
    var send = function (file) { res.sendFile(file, { headers: { "Cache-Control": "no-store" } }, function (err) { if (err && !res.headersSent) sendJson(res, 404, { error: "not found" }); }); };
    // (the file still being recorded, to jump around in: a copy of it as it is now)
    var part = x.s.parts.filter(function (p) { return p.file === name; })[0], token = String(req.query.live || "").slice(0, 40);
    if (token && part && !part.endedAt && ffmpeg()) {
      return liveCopy(x.dir, name, token, function (err, file) { send(err ? path.join(x.dir, name) : file); });
    }
    send(path.join(x.dir, name));
  });

  app.get("/api/rec/cues", function (req, res) {
    var cues = loadCues().slice().sort(function (a, b) { return (b.markedAt || 0) - (a.markedAt || 0); });
    sendJson(res, 200, { cues: cues, ffmpeg: !!ffmpeg() });
  });

  // (kind: "game" - a game mark, the moment a game started; none - a cue)
  // (keep: 📌 kept for good - its clip cut, never cleaned up, not deleted with its recording)
  // (kind: "win" - 🏆 a game's winning shot, winAt the moment the win was entered - js/cue-viewer.js)
  // (ballInAt: when the ball that won it went in, as the camera saw it - the clip ends 2 s after)
  // (autoStart / autoEnd: 🏆 its start and end as made - moved by hand since, if they're not its own)
  var CUE_FIELDS = ["name", "kind", "keep", "winAt", "player", "opponent", "matchup", "gameType", "gameLabel", "position", "note", "startedAt", "markedAt", "endedAt", "duration", "source", "session", "customName", "shotAt", "shotEndedAt", "cameraShooter", "ballInAt", "ballFrom", "ballHow", "autoStart", "autoEnd"];
  function pickCue(b, into) {
    CUE_FIELDS.forEach(function (k) {
      if (b[k] === undefined) return;
      into[k] = typeof b[k] === "number" || typeof b[k] === "boolean" ? b[k] : b[k] === null ? null : String(b[k]).slice(0, 300);
    });
    return into;
  }
  app.post("/api/rec/cues", function (req, res) {
    readBody(req, function (b) {
      if (!b) return sendJson(res, 400, { error: "bad request" });
      var cues = loadCues();
      var cue = pickCue(b, { id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), createdAt: Date.now() });
      cues.push(cue);
      saveCues(cues);
      sendJson(res, 200, cue);
    });
  });
  app.patch("/api/rec/cues/:cue", function (req, res) {
    readBody(req, function (b) {
      var cues = loadCues(), cue = cues.filter(function (c) { return c.id === req.params.cue; })[0];
      if (!cue || !b) return sendJson(res, 404, { error: "no such cue" });
      var was = cue.name;
      pickCue(b, cue);
      // (clip: null - its clip to be cut again: 🏆 a winning shot's start or stop changed)
      if (b.clip === null) delete cue.clip;
      // (clipFollows: its clip in Clips/ renamed with it - 🏆 a winning shot named again, with
      // its race score and time - unless a clip has that name already)
      if (b.clipFollows === true && cue.clip && cue.name !== was) {
        var from = path.join(clipsDir(), cue.clip), to = safeFileName(cue.name) + ".mp4";
        try {
          if (fs.existsSync(from) && !fs.existsSync(path.join(clipsDir(), to))) { fs.renameSync(from, path.join(clipsDir(), to)); cue.clip = to; }
        } catch (e) {}
      }
      saveCues(cues);
      sendJson(res, 200, cue);
    });
  });
  app.delete("/api/rec/cues/:cue", function (req, res) {
    var cues = loadCues(), left = cues.filter(function (c) { return c.id !== req.params.cue; });
    if (left.length === cues.length) return sendJson(res, 404, { error: "no such cue" });
    saveCues(left);
    sendJson(res, 200, { ok: true });
  });
  app.post("/api/rec/cues/:cue/clip", function (req, res) {
    var cues = loadCues(), cue = cues.filter(function (c) { return c.id === req.params.cue; })[0];
    if (!cue) return sendJson(res, 404, { error: "no such cue" });
    if (cue.kind === "game") return sendJson(res, 400, { error: "a game mark is a moment, not a clip" });
    cutClip(cue, function (err, name) {
      if (err) return sendJson(res, 500, { error: err.message });
      cue.clip = name;
      saveCues(cues);
      sendJson(res, 200, { file: name, folder: clipsDir() });
    });
  });
  // ✨ Tonight's highlights (P35): the clips the app picked, cut and joined
  // into one reel with their score bugs - server/reel.js
  // (job: the page's name for it - how far it's got: GET /api/rec/reel/progress/:job, kept a minute after)
  var reelJobs = {};
  app.post("/api/rec/reel", function (req, res) {
    readBody(req, function (body) {
      if (!body || !Array.isArray(body.clips)) return sendJson(res, 400, { error: "no clips" });
      var job = /^[A-Za-z0-9_-]{1,40}$/.test(String(body.job || "")) ? String(body.job) : null;
      buildHighlightReel(body, function (err, r) {
        if (job) {
          reelJobs[job] = Object.assign({}, reelJobs[job], { finished: true });
          setTimeout(function () { delete reelJobs[job]; }, 60000);
        }
        if (err) return sendJson(res, 500, { error: err.message });
        sendJson(res, 200, { file: r.file, seconds: r.seconds, clips: r.clips, scenes: r.scenes || 0, skipped: r.skipped, folder: path.dirname(r.path), songs: r.songs || 0, musicError: r.musicError || null });
      }, job ? function (p) { reelJobs[job] = p; } : null);
    }, MAX_REEL_JSON);
  });
  // 🧊 A 3D scene for 🎞 One video (2026-12-04 - js/cue-viewer.js draws it, js/night-play.js film): its
  // video as the page encoded it (X-Scene-Format: "h264" - a raw H.264 stream - or "mjpeg", JPEG
  // pictures one after the other), kept in a folder of its own until the reel that names it is made
  // (then deleted - see buildHighlightReel), or 3 hours -> { id, bytes }
  app.post("/api/rec/reel/scene", function (req, res) {
    var format = String(req.headers["x-scene-format"] || "") === "mjpeg" ? "mjpeg" : "h264";
    var id = "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try { fs.mkdirSync(scenesDir(), { recursive: true }); sweepScenes(); } catch (e) {}
    receiveFile(req, res, path.join(scenesDir(), id + "." + format), MAX_SCENE_BYTES, "the scene is too big", "no video", id);
  });
  // 🎵 A song for 🎵 One video's music (2026-12-21 - js/cue-viewer.js sends each one chosen, then the
  // reel naming them): its bytes as the file has them (X-Music-Name: its file name, for its kind - ffmpeg
  // reads what it is), kept like a 3D scene till its reel is made, or 3 hours -> { id, bytes }
  app.post("/api/rec/reel/music", function (req, res) {
    var named = "";
    try { named = decodeURIComponent(String(req.headers["x-music-name"] || "")); } catch (e) {}
    var ext = (/\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|aif|aiff|webm|mp4)$/i.exec(named) || [null, "audio"])[1].toLowerCase();
    var id = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    try { fs.mkdirSync(musicDir(), { recursive: true }); sweepScenes(musicDir()); } catch (e) {}
    receiveFile(req, res, path.join(musicDir(), id + "." + ext), MAX_MUSIC_BYTES, "the song is too big", "no music", id);
  });
  // (a request's bytes into file - over max: refused, nothing kept -> { id, bytes })
  function receiveFile(req, res, file, max, tooBig, none, id) {
    var bytes = 0, over = false;
    var out = fs.createWriteStream(file);
    req.on("data", function (c) {
      bytes += c.length;
      if (bytes <= max || over) return;
      over = true;
      req.unpipe(out);
      out.destroy();
      fs.rmSync(file, { force: true });
      sendJson(res, 413, { error: tooBig });
      req.destroy();
    });
    req.pipe(out);
    out.on("finish", function () {
      if (over) return;
      if (!bytes) { fs.rmSync(file, { force: true }); return sendJson(res, 400, { error: none }); }
      sendJson(res, 200, { id: id, bytes: bytes });
    });
    out.on("error", function (e) { if (!over && !res.headersSent) sendJson(res, 500, { error: e.message }); });
  }
  app.get("/api/rec/reel/progress/:job", function (req, res) {
    var p = reelJobs[req.params.job];
    if (!p) return sendJson(res, 404, { error: "no such job" });
    sendJson(res, 200, p);
  });
  app.get("/api/rec/highlights/:name", function (req, res) {
    var name = req.params.name;
    if (!/^[^\/\\]+\.mp4$/.test(name)) return sendJson(res, 404, { error: "not found" });
    res.sendFile(path.join(root(), "Highlights", name), { headers: { "Cache-Control": "no-store" } }, function (err) { if (err && !res.headersSent) sendJson(res, 404, { error: "not found" }); });
  });
  app.get("/api/rec/clips/:name", function (req, res) {
    var name = req.params.name;
    if (!/^[^\/\\]+\.mp4$/.test(name)) return sendJson(res, 404, { error: "not found" });
    res.sendFile(path.join(clipsDir(), name), { headers: { "Cache-Control": "no-store" } }, function (err) { if (err && !res.headersSent) sendJson(res, 404, { error: "not found" }); });
  });
}

// body: { clips: [{ from, to, bug: "data:image/png;base64,...", card (the same - a score card
// after it), cardSecs, roll (its old score rolling into the new - server/reel.js), qroll (the
// players' Q-Scores, the same way: [{ strip, x, y, w, h }]), debug (🐞: { panel, marks [{ at, png }] }),
// scene (🧊 a 3D scene before it: { id (POST /api/rec/reel/scene's), secs }) }], aspect,
// sound, name, fade (a card's, in and off - s), music (🎵 [{ id (POST /api/rec/reel/music's) }], in
// their order), table (the table's own sound under the music, 0-1 - 0.3) }
// (onProgress: how far it's got - see server/reel.js)
// (the 3D scenes it names: deleted once it's made - or not)
function buildHighlightReel(body, cb, onProgress) {
  var scenes = [];
  var sceneOf = function (s) {
    var id = s && /^s[a-z0-9]{6,30}$/.test(String(s.id || "")) ? String(s.id) : null, secs = s ? Number(s.secs) : 0;
    var file = id ? ["h264", "mjpeg"].map(function (ext) { return path.join(scenesDir(), id + "." + ext); }).filter(function (f) { return fs.existsSync(f); })[0] : null;
    if (!file) return null;
    scenes.push(file);
    return secs > 0 ? { file: file, format: path.extname(file).slice(1), secs: Math.max(0.5, Math.min(20, secs)) } : null;
  };
  // (🎵 its songs, as sent - deleted with the scenes)
  var named = [];
  try { named = fs.readdirSync(musicDir()); } catch (e) {}
  var songs = (Array.isArray(body.music) ? body.music : []).slice(0, 40).map(function (m) {
    var id = m && /^m[a-z0-9]{6,30}$/.test(String(m.id || "")) ? String(m.id) : null;
    var n = id ? named.filter(function (x) { return x.split(".")[0] === id; })[0] : null;
    return n ? path.join(musicDir(), n) : null;
  }).filter(Boolean);
  scenes = scenes.concat(songs);
  var lost = Array.isArray(body.music) && body.music.length > 0 && !songs.length;
  var made = cb;
  cb = function (err, r) {
    scenes.forEach(function (f) { fs.rmSync(f, { force: true }); });
    if (r && lost) r.musicError = "the music sent before it wasn't found";
    made(err, r);
  };
  var pngOf = function (v) {
    var m = /^data:image\/png;base64,([A-Za-z0-9+\/=]+)$/.exec(String(v || ""));
    return m ? Buffer.from(m[1], "base64") : null;
  };
  // (up to 200: 🎞 One video of a night's checked cues - js/cue-viewer.js)
  // (a card's roll: the winner's old number into the new - its box inside the card)
  var rollOf = function (r) {
    var strip = pngOf(r && r.strip), at = r ? [r.x, r.y, r.w, r.h, r.fx || 0, r.fy || 0].map(Number) : [];
    if (!strip || !at.every(isFinite) || !(at[2] > 0 && at[3] > 0)) return null;
    return { strip: strip, flash: pngOf(r.flash), x: Math.round(at[0]), y: Math.round(at[1]), w: Math.round(at[2]), h: Math.round(at[3]), fx: Math.round(at[4]), fy: Math.round(at[5]) };
  };
  // (🐞 debug: its panel, its moments' labels)
  var debugOf = function (d) {
    if (!d || typeof d !== "object") return null;
    var marks = Array.isArray(d.marks) ? d.marks.slice(0, 6).map(function (m) { return { at: Number(m && m.at), png: pngOf(m && m.png) }; }).filter(function (m) { return m.png && m.at > 0; }) : [];
    var panel = pngOf(d.panel);
    return panel || marks.length ? { panel: panel, marks: marks } : null;
  };
  var clips = body.clips.slice(0, 200).map(function (c) {
    var card = pngOf(c && c.card);
    return { from: Number(c && c.from), to: Number(c && c.to), bug: pngOf(c && c.bug), card: card, cardSecs: card ? Math.max(1, Math.min(12, Number(c.cardSecs) || 3)) : 0, roll: card ? rollOf(c.roll) : null,
      qroll: card && Array.isArray(c.qroll) ? c.qroll.slice(0, 12).map(rollOf).filter(Boolean) : [], debug: debugOf(c && c.debug), scene: sceneOf(c && c.scene) };
  }).filter(function (c) { return c.from > 0 && c.to > c.from && c.to - c.from <= 120000; });
  reel.buildReel({ ffmpeg: ffmpeg, runFfmpeg: runFfmpeg, piecesFor: piecesFor, root: root }, {
    clips: clips,
    aspect: body.aspect === "9:16" ? "9:16" : "16:9",
    sound: body.sound === true,
    size: Number(body.size) || 1080,
    fade: body.fade === undefined ? undefined : Number(body.fade),
    name: String(body.name || "Highlights").slice(0, 100),
    music: songs.length ? { files: songs, table: body.table === undefined ? 0.3 : Number(body.table) } : null,
    onProgress: onProgress || null
  }, cb);
}

module.exports = { attachRecorderRoutes: attachRecorderRoutes, _piecesFor: piecesFor, _applyRetention: applyRetention, _buildHighlightReel: buildHighlightReel, _makeDueCueFolders: makeDueCueFolders, _buildCueFolder: buildCueFolder, _deleteCueFolder: deleteCueFolder, _listCueFolders: listCueFolders, _cueFolderName: cueFolderName };
