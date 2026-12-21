// 🎬 Recording on the website (2026-12-06, the user: "if I run it all from the website, could it run
// in a second tab and can we keep the same functionnality?" - then "go"). On the Mac, record.html and
// cues.html hand it all to the computer's server (server/recorder.js): the video, the cues, the list
// of recordings. The website has nothing behind it, so this does that job in the page itself - the
// same requests, the same answers (PMCRecStore.fetch stands in for fetch on /api/rec/...), the same
// files - in a folder on this computer the user picks once (Chrome, Edge on a computer: Movies, say -
// a "Pool Master Counter" folder made inside it, as the Mac's own) or, where a browser can't, in its
// own storage:
//
//   Pool Master Counter/
//     2026-12-06 20h05/          session.json, part-001.mp4... (as the browser records them - a
//                                fragmented MP4, which plays and jumps as it is), shots.json
//     cues.json, settings.json
//     Clips/, Highlights/        (the Mac's, if it made any there)
//     Deleted recordings/        🗑 a recording deleted (on the Mac: the Trash) - emptied by hand
//
// The part being recorded: its 2-s pieces kept in this browser (IndexedDB) as they come - to be
// watched while it records, and nothing lost if the tab closes - then written to the folder as one
// file when it ends (a new one every 10 minutes, ⏸, ⏹). Pieces a closed tab left are written out the
// next time the recording or cues page opens (recover). A recording going on holds a lock ("pmc-rec-
// live <id>") so another tab never takes it for one left open.
// A cue cut out as a clip (⬇ Export, 📌, 📤, 🏆, 📁 the daily cue folders): js/mp4-clip.js copies its
// frames as they are, as ffmpeg -c copy does on the Mac - joined across two parts when it spans both.
// 🔍 The last shot looked for in the recording (POST :id/scan): js/shot-scan-worker.js decodes it with
// the browser's VideoDecoder and js/lib/shot-scan.js looks, as the Mac's ffmpeg + server/shot-scan.js
// do - found kept in the recording's scan.json, the Mac's own (each reads what the other found).
// The Mac's parts (made "faststart" by its ffmpeg) are read too: their clips cut, their shots looked for.
// 🎞 One video (POST reel - the 🧊 3D scenes sent before it, POST reel/scene, kept here till then):
// js/reel-worker.js decodes, draws and encodes it in the browser as server/reel.js has ffmpeg do,
// written into Highlights/ as it's made.
//
// window.PMCRecStore: {
//   ready() -> "server" | "local" (once: does /api/rec/info answer?), isLocal(),
//   fetch(url, init) - fetch, or its answer made here (on /api/rec/... with no server),
//   src(url) -> a URL to play or download: url itself with a server, else the file, made here,
//   folder() -> { kind: "picked" | "browser" | "", name, permission, canPick },
//   pick() / allow() / useBrowser() (with a tap), ensure() (the folder ready to write - asking, with
//   the tap it's in), folderBar(el, onChange) (the "📁 where it's saved" line), busy() (a part being
//   written: don't close the tab) }
(function () {
  "use strict";
  var ID_RE = /^\d{4}-\d{2}-\d{2} \d{2}h\d{2}( \(\d+\))?$/;
  var ROOT_NAME = "Pool Master Counter", DELETED = "Deleted recordings";
  var KEEP_DAYS = [0, 7, 14, 30, 90], MAX_SHOTS = 20000, OLD_PIECES_MS = 3 * 86400000;
  // (as server/recorder.js keeps them)
  var CUE_FIELDS = ["name", "kind", "keep", "winAt", "player", "opponent", "matchup", "gameType", "gameLabel", "position", "note", "startedAt", "markedAt", "endedAt", "duration", "source", "session", "customName", "shotAt", "shotEndedAt", "cameraShooter", "ballInAt", "ballFrom", "ballHow", "autoStart", "autoEnd"];
  var LIVE = "pmc-rec-live ", META = "pmc-rec-meta ";

  function tr(key, english, vars) {
    if (window.CT) return window.CT(key, english, vars);
    return String(english).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; });
  }
  function fail(status, text) { var e = new Error(text); e.status = status; return e; }

  // ---- With a server, or here: asked once ----
  var mode = null, modeNow = "";
  function ready() {
    if (!mode) {
      mode = fetch("/api/rec/info", { cache: "no-store" }).then(function (r) {
        // (read to the end, so the request is done with - a 404 page too)
        return r.text().then(function () { return r.ok && /json/.test(r.headers.get("Content-Type") || "") ? "server" : "local"; });
      }).then(null, function () {
        // (no answer at all: the Mac's own page with its server down for a moment - not the website)
        return /^(localhost|127\.0\.0\.1|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname) ? "server" : "local";
      }).then(function (m) { modeNow = m; return m; });
    }
    return mode;
  }
  function isLocal() { return modeNow === "local"; }

  // ---- This browser's own notes (IndexedDB): the folder, the pieces of the part being recorded ----
  var dbp = null;
  function db() {
    if (!dbp) dbp = new Promise(function (ok, no) {
      var r = indexedDB.open("pmc-rec-store", 1);
      r.onupgradeneeded = function () {
        r.result.createObjectStore("kv");
        r.result.createObjectStore("pieces", { autoIncrement: true }).createIndex("part", ["sid", "n"]);
      };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { dbp = null; no(r.error || new Error("IndexedDB")); };
    });
    return dbp;
  }
  // (work(stores) -> a request, whose result it resolves with once the transaction is done)
  function tx(names, rw, work) {
    return db().then(function (d) {
      return new Promise(function (ok, no) {
        var t = d.transaction(names, rw ? "readwrite" : "readonly"), out;
        var stores = [].concat(names).map(function (n) { return t.objectStore(n); });
        var req = work.apply(null, stores);
        if (req) req.onsuccess = function () { out = req.result; };
        t.oncomplete = function () { ok(out); };
        t.onerror = t.onabort = function () { no(t.error || new Error("IndexedDB")); };
      });
    });
  }
  function kvGet(k) { return tx("kv", false, function (s) { return s.get(k); }); }
  function kvSet(k, v) { return tx("kv", true, function (s) { return s.put(v, k); }); }

  // A piece of the part being recorded - and when the recording last had one (its "beat": still
  // recording, or stopped when)
  function addPiece(sid, n, blob) {
    var at = Date.now();
    return tx(["pieces", "kv"], true, function (pieces, kv) {
      pieces.add({ sid: sid, n: n, at: at, blob: blob });
      var g = kv.get("beats");
      g.onsuccess = function () {
        var beats = g.result || {};
        beats[sid] = at;
        Object.keys(beats).forEach(function (k) { if (at - beats[k] > OLD_PIECES_MS) delete beats[k]; });
        kv.put(beats, "beats");
      };
    });
  }
  function beats() { return kvGet("beats").then(function (b) { return b || {}; }, function () { return {}; }); }
  // the part as recorded so far -> { blob, firstAt, lastAt } or null
  function partBlob(sid, n, type) {
    return tx("pieces", false, function (s) { return s.index("part").getAll([sid, n]); }).then(function (list) {
      if (!list || !list.length) return null;
      return { blob: new Blob(list.map(function (x) { return x.blob; }), { type: type }), firstAt: list[0].at, lastAt: list[list.length - 1].at };
    });
  }
  function dropPieces(sid, n) {
    return tx("pieces", true, function (s) {
      var c = s.index("part").openKeyCursor(IDBKeyRange.only([sid, n]));
      c.onsuccess = function () { var k = c.result; if (k) { s.delete(k.primaryKey); k.continue(); } };
    });
  }
  // every part with pieces kept: [{ sid, n, firstAt, lastAt }]
  function keptParts() {
    var parts = {};
    return tx("pieces", false, function (s) {
      var c = s.index("part").openCursor();
      c.onsuccess = function () {
        var k = c.result;
        if (!k) return;
        var v = k.value, key = v.sid + "#" + v.n, p = parts[key] || (parts[key] = { sid: v.sid, n: v.n, firstAt: v.at, lastAt: v.at });
        p.lastAt = Math.max(p.lastAt, v.at);
        k.continue();
      };
    }).then(function () { return Object.keys(parts).map(function (k) { return parts[k]; }); });
  }

  // ---- One thing at a time (session.json, cues.json - across this site's tabs too) ----
  function locked(name, work) { return navigator.locks ? navigator.locks.request(name, work) : Promise.resolve().then(work); }
  var live = {}; // id -> letting go of its lock (a recording going on in this tab)
  function holdLive(id) {
    if (!navigator.locks || live[id]) return;
    navigator.locks.request(LIVE + id, function () { return new Promise(function (ok) { live[id] = ok; }); });
  }
  function letGo(id) { if (live[id]) { live[id](); delete live[id]; } }
  // (the recordings going on, in any tab)
  function liveIds() {
    if (!navigator.locks || !navigator.locks.query) return Promise.resolve(Object.keys(live));
    return navigator.locks.query().then(function (s) {
      return (s.held || []).map(function (l) { return l.name; }).filter(function (n) { return n.indexOf(LIVE) === 0; }).map(function (n) { return n.slice(LIVE.length); });
    }, function () { return Object.keys(live); });
  }

  // ---- The folder ----
  var root = null, rootName = "", rootKind = "";
  var saved = null; // as kept: { handle, kind, name }, false (none), null (not looked yet)
  var hourly = null;
  var listeners = [], fresh = false;
  var others = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("pmc-rec-store") : null;
  if (others) others.onmessage = function () { saved = null; root = null; fresh = false; folder().then(changed); };
  function changed() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }
  function canPick() { return typeof window.showDirectoryPicker === "function"; }
  function perm(h, ask) {
    if (!h.queryPermission) return Promise.resolve("granted"); // (this browser's own storage)
    return ask ? h.requestPermission({ mode: "readwrite" }) : h.queryPermission({ mode: "readwrite" });
  }
  function loadSaved() {
    if (saved !== null) return Promise.resolve(saved);
    return kvGet("folder").then(function (f) { saved = f && f.handle ? f : false; return saved; }, function () { saved = false; return saved; });
  }
  function use(f) {
    root = f.handle; rootName = f.name; rootKind = f.kind;
    // (the first time it's ready on this page: pieces a closed tab left written out, old recordings
    // let go of if asked - then the pages look again)
    if (!fresh) { fresh = true; recover().then(applyRetention).catch(function () {}).then(changed).then(makeDueCueFolders).then(function (m) { if (m.length) changed(); }); }
    // (📁 the daily cue folders: looked at every hour while a page is open)
    if (!hourly) hourly = setInterval(function () { makeDueCueFolders().then(function (m) { if (m.length) changed(); }); }, 3600000);
  }
  function folder() {
    return loadSaved().then(function (f) {
      if (!f) return { kind: "", name: "", permission: "none", canPick: canPick() };
      return perm(f.handle, false).then(function (p) {
        if (p === "granted") use(f);
        return { kind: f.kind, name: f.name, permission: p, canPick: canPick() };
      }, function () { return { kind: f.kind, name: f.name, permission: "denied", canPick: canPick() }; });
    });
  }
  function keep(f) {
    saved = f; fresh = false;
    use(f);
    return kvSet("folder", f).catch(function () {}).then(function () {
      if (others) try { others.postMessage("folder"); } catch (e) {}
      changed();
      return f;
    });
  }
  // 📁 Choose a folder (with a tap): Movies or anywhere - a "Pool Master Counter" folder made inside it,
  // unless it's that one
  function pick() {
    return window.showDirectoryPicker({ id: "pmc-recordings", mode: "readwrite", startIn: "videos" }).then(function (h) {
      if (h.name === ROOT_NAME) return keep({ handle: h, kind: "picked", name: h.name });
      return h.getDirectoryHandle(ROOT_NAME, { create: true }).then(function (sub) { return keep({ handle: sub, kind: "picked", name: h.name + " › " + ROOT_NAME }); });
    });
  }
  // (Chrome asks again on a later visit - unless "Allow on every visit" was picked)
  function allow() {
    return loadSaved().then(function (f) {
      if (!f) throw fail(409, tr("rec.folderNeeded", "Choose a folder for the recordings first"));
      return perm(f.handle, true).then(function (p) {
        if (p !== "granted") throw fail(409, tr("rec.folderRefused", "Saving to that folder wasn't allowed"));
        use(f);
        changed();
        return f;
      });
    });
  }
  // (no folder to pick in this browser: its own storage - to be saved out from there)
  function useBrowser() {
    return navigator.storage.getDirectory().then(function (o) { return o.getDirectoryHandle(ROOT_NAME, { create: true }); }).then(function (h) {
      if (navigator.storage.persist) navigator.storage.persist().catch(function () {});
      return keep({ handle: h, kind: "browser", name: ROOT_NAME });
    });
  }
  // the folder, ready to write - asked for with the tap this is in, if need be
  function ensure() {
    return ready().then(function (m) {
      if (m !== "local" || root) return;
      return folder().then(function (st) {
        if (root) return;
        if (st.permission === "prompt") return allow();
        if (!st.kind || st.permission === "denied") return canPick() ? pick() : useBrowser();
      });
    });
  }
  // (a request with no folder ready: said, not asked - no tap)
  function quietly() {
    if (root) return Promise.resolve();
    return folder().then(function (st) {
      if (root) return;
      throw fail(409, st.permission === "prompt" ? tr("rec.folderAllowFirst", "📁 Allow saving to “{{name}}” again (above)", { name: st.name }) : tr("rec.folderChooseFirst", "📁 Choose a folder for the recordings (above)"));
    });
  }

  // ---- Files ----
  function each(dir, fn) {
    var it = dir.entries(), out = [];
    function step() { return it.next().then(function (r) { if (r.done) return out; var v = fn(r.value[0], r.value[1]); if (v !== undefined) out.push(v); return step(); }); }
    return step();
  }
  function fileOf(dir, name) { return dir.getFileHandle(name).then(function (h) { return h.getFile(); }); }
  function readJson(dir, name, fallback) {
    return fileOf(dir, name).then(function (f) { return f.text(); }).then(function (t) { return JSON.parse(t); }).catch(function () { return fallback; });
  }
  // (written whole: the browser swaps it in at the end - never half a file)
  function writeFile(dir, name, data) {
    return dir.getFileHandle(name, { create: true }).then(function (h) { return h.createWritable(); }).then(function (w) {
      return w.write(data).then(function () { return w.close(); }, function (e) { return w.abort().catch(function () {}).then(function () { throw e; }); });
    });
  }
  function writeJson(dir, name, obj) { return writeFile(dir, name, JSON.stringify(obj, null, 1)); }
  function has(dir, name, kind) {
    return (kind === "dir" ? dir.getDirectoryHandle(name) : dir.getFileHandle(name)).then(function () { return true; }, function () { return false; });
  }
  // "name", else "name (2)"...
  function freeName(dir, name, ext) {
    var k = 1;
    function next() { var n = k === 1 ? name + (ext || "") : name + " (" + k + ")" + (ext || ""); k++; return Promise.all([has(dir, n), has(dir, n, "dir")]).then(function (r) { return r[0] || r[1] ? next() : n; }); }
    return next();
  }
  function partName(n, ext) { return "part-" + String(n).padStart(3, "0") + "." + ext; }
  function pad2(n) { return String(n).padStart(2, "0"); }
  function folderName(t) {
    var d = new Date(t);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + "h" + pad2(d.getMinutes());
  }
  function safeFileName(name) { return String(name || "clip").replace(/[\/\\:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 160) || "clip"; }
  function typeOf(ext) { return ext === "webm" ? "video/webm" : "video/mp4"; }

  function loadSession(id) {
    if (!ID_RE.test(String(id))) return Promise.resolve(null);
    return root.getDirectoryHandle(id).then(function (dir) {
      return readJson(dir, "session.json", null).then(function (s) { return s ? { dir: dir, s: s } : null; });
    }, function () { return null; });
  }
  function saveSession(x) { return writeJson(x.dir, "session.json", x.s); }
  function withSession(id, work) {
    return locked(META + id, function () {
      return loadSession(id).then(function (x) { if (!x) throw fail(404, "no such recording"); return work(x); });
    });
  }
  function loadCues() { return readJson(root, "cues.json", []).then(function (c) { return Array.isArray(c) ? c : []; }); }
  // work(cues) -> true: save them
  function withCues(work) {
    return locked(META + "cues", function () {
      return loadCues().then(function (cues) {
        var out = work(cues);
        return Promise.resolve(out && out.save ? writeJson(root, "cues.json", cues) : null).then(function () { return out; });
      });
    });
  }
  function loadSettings() { return readJson(root, "settings.json", {}).then(function (s) { return { keepDays: KEEP_DAYS.indexOf(s.keepDays) !== -1 ? s.keepDays : 0 }; }); }

  // every recording, newest first (one still open: when it last had a piece, or its last file was written)
  // (every recording: [{ dir, s }])
  function allSessions() {
    return each(root, function (name, h) { return h.kind === "directory" && ID_RE.test(name) ? name : undefined; }).then(function (ids) {
      return Promise.all(ids.map(loadSession));
    }).then(function (list) { return list.filter(Boolean); });
  }
  function listSessions() {
    return Promise.all([allSessions(), beats()]).then(function (r) {
      var list = r[0].filter(Boolean), beat = r[1];
      return Promise.all(list.map(function (x) {
        if (x.s.endedAt) return x.s;
        var last = x.s.parts[x.s.parts.length - 1];
        if (beat[x.s.id]) { x.s.writtenAt = beat[x.s.id]; return x.s; }
        if (!last) return x.s;
        return fileOf(x.dir, last.file).then(function (f) { x.s.writtenAt = f.lastModified; return x.s; }, function () { return x.s; });
      }));
    }).then(function (list) { return list.sort(function (a, b) { return b.startedAt - a.startedAt; }); });
  }

  // A part's pieces, written to the folder as one file (its size noted), then let go of here
  var writing = 0;
  function writePart(id, n) {
    writing++;
    return loadSession(id).then(function (x) {
      if (!x) return;
      var p = x.s.parts.filter(function (q) { return q.n === n; })[0], file = p ? p.file : partName(n, x.s.ext);
      return partBlob(id, n, typeOf(x.s.ext)).then(function (got) {
        if (!got) return;
        return writeFile(x.dir, file, got.blob).then(function () {
          return withSession(id, function (y) {
            var q = y.s.parts.filter(function (v) { return v.n === n; })[0];
            if (!q) { q = { n: n, file: file, startedAt: got.firstAt, endedAt: null, bytes: 0 }; y.s.parts.push(q); y.s.parts.sort(function (a, b) { return a.n - b.n; }); }
            q.bytes = got.blob.size;
            if (!q.endedAt) q.endedAt = got.lastAt;
            return saveSession(y);
          });
        }).then(function () { return dropPieces(id, n); });
      });
    }).then(function () { writing--; }, function (e) { writing--; throw e; });
  }
  // Pieces a closed tab left (not a recording going on): written out to their recording's folder,
  // and the recording ended there - it was this browser's, and no tab holds it any more. One whose
  // folder is gone - another folder chosen since, or it was deleted - kept 3 days in case.
  function recover() {
    return Promise.all([keptParts(), liveIds()]).then(function (r) {
      var held = r[1];
      return r[0].filter(function (k) { return held.indexOf(k.sid) === -1; }).reduce(function (chain, k) {
        return chain.then(function () {
          return loadSession(k.sid).then(function (x) {
            if (!x) { if (Date.now() - k.lastAt > OLD_PIECES_MS) return dropPieces(k.sid, k.n); return; }
            return writePart(k.sid, k.n).then(function () {
              return withSession(k.sid, function (y) {
                if (y.s.endedAt) return;
                y.s.endedAt = Math.round(y.s.pausedAt || Math.max.apply(null, y.s.parts.map(function (p) { return p.endedAt || 0; }).concat([k.lastAt])));
                y.s.pausedAt = null;
                return saveSession(y);
              });
            });
          });
        }).catch(function (e) { console.warn("[rec-store] couldn't write out " + k.sid + " part " + k.n + ": " + e.message); });
      }, Promise.resolve());
    });
  }
  // A new recording starts: any left open (the tab closed, the computer slept) ends where it last
  // had something - not one going on in a tab, nor one written to in the last 2 minutes (the Mac's
  // server recording into the same folder), nor paused less than an hour ago
  function closeLeftOpen() {
    return Promise.all([listSessions(), liveIds()]).then(function (r) {
      var now = Date.now(), held = r[1];
      return Promise.all(r[0].filter(function (s) { return !s.endedAt && held.indexOf(s.id) === -1; }).map(function (s) {
        var written = s.writtenAt || 0;
        if (s.pausedAt ? now - s.pausedAt < 3600000 : now - (written || s.startedAt) < 120000) return;
        return withSession(s.id, function (x) {
          if (x.s.endedAt) return;
          var last = x.s.parts[x.s.parts.length - 1];
          x.s.endedAt = Math.round(x.s.pausedAt || (last && last.endedAt) || written || x.s.startedAt);
          x.s.pausedAt = null;
          return saveSession(x);
        });
      }));
    });
  }
  function cuesOf(s, cues) {
    var span = { s: s.startedAt, e: s.endedAt || Date.now() };
    return cues.filter(function (c) { return c.session ? c.session === s.id : c.startedAt >= span.s && c.startedAt <= span.e; });
  }
  // 🗑 A recording to "Deleted recordings" (it can be put back from there - the Mac puts it in the
  // Trash), its cues with it - a 📌 kept one with its clip stays. (Chrome moves files, not folders:
  // its files one by one - session.json last, so a move that fails leaves it listed, to try again -
  // then its empty folder let go.)
  function moveFolder(name, to, toName, last) {
    return root.getDirectoryHandle(name).then(function (dir) {
      return each(dir, function (n, h) { return h; }).then(function (handles) {
        if (handles.some(function (h) { return h.kind !== "file" || typeof h.move !== "function"; })) throw fail(500, tr("rec.cantMove", "this browser can't move a folder - delete it on the computer instead"));
        handles.sort(function (a, b) { return (a.name === last) - (b.name === last); });
        return freeName(to, toName).then(function (free) {
          return to.getDirectoryHandle(free, { create: true }).then(function (dest) {
            return handles.reduce(function (chain, h) { return chain.then(function () { return h.move(dest); }); }, Promise.resolve());
          }).then(function () { return root.removeEntry(name); }).then(function () { return free; });
        });
      });
    });
  }
  function trash(id) {
    return loadSession(id).then(function (x) {
      if (!x) throw fail(404, "no such recording");
      return root.getDirectoryHandle(DELETED, { create: true }).then(function (bin) { return moveFolder(id, bin, id, "session.json"); }).then(function (name) { return DELETED + "/" + name; }).then(function (where) {
        return withCues(function (cues) {
          var mine = cuesOf(x.s, cues).filter(function (c) { return !(c.keep && c.clip); }), left = cues.filter(function (c) { return mine.indexOf(c) === -1; });
          cues.length = 0;
          Array.prototype.push.apply(cues, left);
          return { save: mine.length > 0, n: mine.length };
        }).then(function (r) { return { where: where, cues: r.n }; });
      });
    });
  }
  // Recordings older than keepDays: their cues cut out as clips (kept in Clips/), then to "Deleted
  // recordings" - one whose cue can't be cut stays -> [ids]
  var retaining = false;
  function applyRetention() {
    if (retaining) return Promise.resolve([]);
    retaining = true;
    return loadSettings().then(function (st) {
      if (!st.keepDays) return [];
      return Promise.all([listSessions(), loadCues()]).then(function (r) {
        var now = Date.now(), gone = [];
        return r[0].filter(function (s) { return s.endedAt && now - s.endedAt > st.keepDays * 86400000; }).reduce(function (chain, s) {
          return chain.then(function () {
            var uncut = cuesOf(s, r[1]).filter(function (c) { return !c.clip && c.endedAt && c.kind !== "game"; });
            return uncut.reduce(function (ch, c) { return ch.then(function () { return clipFor(c); }); }, Promise.resolve()).then(function () {
              return trash(s.id).then(function () { gone.push(s.id); });
            }).catch(function (e) { console.warn("[rec-store] kept " + s.id + ": " + e.message); });
          });
        }, Promise.resolve()).then(function () { return gone; });
      });
    }).then(function (g) { retaining = false; return g; }, function (e) { retaining = false; throw e; });
  }

  // ---- ✂ A cue cut out as a clip (js/mp4-clip.js - the frames as they are, no re-encoding) ----
  // the parts covering [from, to] (wall-clock ms), and where in each that is (s from its start)
  function piecesFor(from, to) {
    return allSessions().then(function (xs) {
      var pieces = [];
      xs.forEach(function (x) {
        var parts = x.s.parts.slice().sort(function (a, b) { return a.n - b.n; });
        parts.forEach(function (p, i) {
          // (the part still being recorded: up to now)
          var end = p.endedAt || (!x.s.endedAt && i === parts.length - 1 ? Date.now() : null);
          if (!p.startedAt || !end || end <= from || p.startedAt >= to) return;
          pieces.push({ x: x, p: p, at: p.startedAt, from: Math.max(0, (from - p.startedAt) / 1000), to: (Math.min(to, end) - p.startedAt) / 1000 });
        });
      });
      return pieces.sort(function (a, b) { return a.at - b.at; });
    });
  }
  // (a part: as recorded so far, while its pieces are here - else the folder's file)
  function partFile(x, p) { return partBlob(x.s.id, p.n, typeOf(x.s.ext)).then(function (got) { return got ? got.blob : fileOf(x.dir, p.file); }); }
  // -> the clip's file name, in Clips/ (or outDir: a day's cue folder)
  function cutClip(cue, outDir) {
    if (!cue.startedAt || !cue.endedAt) return Promise.reject(fail(400, "the cue isn't finished"));
    if (!window.Mp4Clip) return Promise.reject(fail(500, "the clip cutter (js/mp4-clip.js) isn't loaded"));
    return piecesFor(cue.startedAt, cue.endedAt).then(function (pieces) {
      if (!pieces.length) throw fail(404, "no recording covers that moment");
      if (pieces.some(function (pc) { return pc.x.s.ext === "webm"; })) throw fail(500, tr("rec.cutNoWebm", "this browser recorded WebM - only MP4 can be cut here"));
      return Promise.all(pieces.map(function (pc) {
        return partFile(pc.x, pc.p).then(function (blob) {
          return window.Mp4Clip.indexBlob(blob).then(function (ix) {
            if (!ix.init || !(ix.progressive || ix.fragments.length)) return null;
            // (the part's own clock starts at its first frame's time)
            return window.Mp4Clip.stretch(blob, ix, pc.from + ix.start, pc.to + ix.start);
          });
        });
      }));
    }).then(function (list) {
      list = list.filter(Boolean);
      if (!list.length) throw fail(404, "no video at that moment");
      var made = window.Mp4Clip.write(list);
      var name = safeFileName(cue.name) + ".mp4";
      return (outDir ? Promise.resolve(outDir) : root.getDirectoryHandle("Clips", { create: true })).then(function (d) {
        return writeFile(d, name, new Blob([made.bytes], { type: "video/mp4" }));
      }).then(function () { return name; });
    });
  }
  // a cue's clip, cut and noted on it (unless it has one) -> its name
  function clipFor(c) {
    if (c.clip) return Promise.resolve(c.clip);
    return cutClip(c).then(function (name) {
      return withCues(function (cues) { cues.forEach(function (x) { if (x.id === c.id) x.clip = name; }); return { save: true }; }).then(function () { c.clip = name; return name; });
    });
  }

  // ---- 📁 A folder of each day's cues (as server/recorder.js): "Pool Master Cues 2026-10-29 Jo - Kim"
  // in the recordings folder, the day's cues (not 🎱 game marks) cut out as clips. A finished day of
  // the last 14 is made on its own (a page open: when it opens, then every hour - not while it
  // records), or now from the cues list; deleted, not made again on its own ----
  var CUE_FOLDER_PREFIX = "Pool Master Cues ";
  function poolDayOf(t) {
    if (window.PMCLib && window.PMCLib.poolDay) return window.PMCLib.poolDay.localDateStrFromTs(t);
    var d = new Date(t); if (d.getHours() < 5) d.setDate(d.getDate() - 1);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }
  function loadCueFolders() { return readJson(root, "cue-folders.json", {}).then(function (s) { return s && typeof s === "object" ? s : {}; }); }
  function withCueFolders(work) { return locked(META + "cue-folders", function () { return loadCueFolders().then(function (st) { work(st); return writeJson(root, "cue-folders.json", st); }); }); }
  function dayCues(cues, date) { return cues.filter(function (c) { return c.kind !== "game" && c.startedAt && c.endedAt && poolDayOf(c.startedAt) === date; }); }
  function dayPlayers(cues) {
    var names = {};
    cues.forEach(function (c) {
      [c.player, c.opponent, c.matchup, c.cameraShooter].forEach(function (v) {
        String(v || "").split(/\s*(?:-vs-|\+|&|,| v )\s*/).forEach(function (n) { n = n.trim(); if (n) names[n.toLowerCase()] = names[n.toLowerCase()] || n; });
      });
    });
    return Object.keys(names).map(function (k) { return names[k]; }).sort(function (a, b) { return a.localeCompare(b); });
  }
  function cueFolderName(date, cues) {
    var players = dayPlayers(cues), list = players.join(" - ");
    var room = 150 - (CUE_FOLDER_PREFIX + date + " ").length;
    for (var n = players.length; n > 0 && list.length > room; n--) list = players.slice(0, n - 1).join(" - ") + " + " + (players.length - n + 1) + " more";
    return safeFileName(CUE_FOLDER_PREFIX + date + (list ? " " + list : "")).replace(/\.+$/, "");
  }
  // (the day's folder as it is now, whatever its players say -> its name or null)
  function existingCueFolder(date) {
    return each(root, function (n, h) { return h.kind === "directory" && n.indexOf(CUE_FOLDER_PREFIX + date) === 0 ? n : undefined; }).then(function (l) { return l[0] || null; });
  }
  function listCueFolders() {
    return Promise.all([loadCues(), loadCueFolders(), each(root, function (n, h) { return h.kind === "directory" && n.indexOf(CUE_FOLDER_PREFIX) === 0 ? h : undefined; })]).then(function (r) {
      var days = {}, state = r[1];
      r[0].forEach(function (c) { if (c.kind !== "game" && c.startedAt && c.endedAt) (days[poolDayOf(c.startedAt)] = days[poolDayOf(c.startedAt)] || []).push(c); });
      return Promise.all(Object.keys(days).sort().reverse().map(function (d) {
        var dir = r[2].filter(function (h) { return h.name.indexOf(CUE_FOLDER_PREFIX + d) === 0; })[0];
        return (dir ? each(dir, function (n) { return /\.mp4$/.test(n) ? n : undefined; }) : Promise.resolve([])).then(function (files) {
          return { date: d, name: dir ? dir.name : cueFolderName(d, days[d]), exists: !!dir, files: files.length, cues: days[d].length, deleted: !!(state[d] && state[d].deleted) && !dir };
        });
      }));
    });
  }
  // makes (or brings up to date) a day's folder -> { name, cut, files }
  function buildCueFolder(date) {
    return loadCues().then(function (all) {
      var cues = dayCues(all, date);
      if (!cues.length) throw fail(404, "no cues that day");
      var name = cueFolderName(date, cues);
      return existingCueFolder(date).then(function (was) {
        // (its players changed: the folder renamed - its files moved into one of the new name)
        return was && was !== name ? moveFolder(was, root, name) : name;
      }).then(function (n) {
        name = n;
        return root.getDirectoryHandle(name, { create: true });
      }).then(function (dir) {
        var cut = 0;
        return cues.reduce(function (chain, c) {
          return chain.then(function () {
            return has(dir, safeFileName(c.name) + ".mp4").then(function (there) {
              if (!there) return cutClip(c, dir).then(function () { cut++; }, function () {});
            });
          });
        }, Promise.resolve()).then(function () {
          return withCueFolders(function (st) { st[date] = { name: name, built: Date.now(), deleted: false }; });
        }).then(function () { return each(dir, function (n) { return /\.mp4$/.test(n) ? n : undefined; }); }).then(function (files) { return { name: name, cut: cut, files: files.length }; });
      });
    });
  }
  var foldering = false;
  function makeDueCueFolders() {
    if (foldering || !root) return Promise.resolve([]);
    foldering = true;
    return Promise.all([liveIds(), loadCues(), loadCueFolders()]).then(function (r) {
      if (r[0].length) return [];
      var now = Date.now(), today = poolDayOf(now), days = {};
      r[1].forEach(function (c) {
        if (c.kind === "game" || !c.startedAt || !c.endedAt || now - c.startedAt > 14 * 86400000) return;
        var d = poolDayOf(c.startedAt);
        if (d !== today && !(r[2][d] && (r[2][d].built || r[2][d].deleted))) days[d] = true;
      });
      var made = [];
      return Object.keys(days).sort().reduce(function (chain, d) {
        return chain.then(function () { return buildCueFolder(d).then(function () { made.push(d); }, function () {}); });
      }, Promise.resolve()).then(function () { return made; });
    }).then(function (m) { foldering = false; return m; }, function () { foldering = false; return []; });
  }
  // 🗑 a day's folder to "Deleted recordings" - not made again on its own
  function deleteCueFolder(date) {
    return withCueFolders(function (st) { st[date] = Object.assign(st[date] || {}, { deleted: true }); }).then(function () {
      return existingCueFolder(date);
    }).then(function (name) {
      if (!name) return null;
      return root.getDirectoryHandle(DELETED, { create: true }).then(function (bin) { return moveFolder(name, bin, name); }).then(function (n) { return DELETED + "/" + n; });
    });
  }

  // ---- 🔍 The ball that won it, looked for in the recording (as server/recorder.js's POST :id/scan) ----
  // the 45 s before the win was entered (from the game before's, if nearer) to a moment after - no shot
  // there: back to 3 minutes; what was found kept in scan.json, per win
  var SCAN_VERSION = 4; // (js/lib/shot-scan.js's - tests/probe_shot_scan_web.js checks they agree)
  var SCAN_BEFORE_MS = 45000, SCAN_BACK_MS = 3 * 60000, SCAN_AFTER_MS = 800, scanJobs = {};
  var VER = (function () { var c = document.currentScript, m = c && /[?&]v=([^&#]+)/.exec(c.src || ""); return m ? m[1] : ""; })();
  function canScan() { return typeof VideoDecoder === "function" && typeof OffscreenCanvas === "function" && typeof Worker === "function"; }
  // (the looking itself, in a worker of its own: the page goes on)
  function lookInWorker(pieces, striker, until, tell) {
    return new Promise(function (ok, no) {
      var w = new Worker("js/shot-scan-worker.js" + (VER ? "?v=" + VER : ""));
      w.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === "progress") tell({ done: m.done, total: m.total });
        else if (m.type === "done") { w.terminate(); ok(m.found); }
        else if (m.type === "error") { w.terminate(); no(fail(500, m.message)); }
      };
      w.onerror = function (e) { w.terminate(); no(fail(500, e.message || "the video couldn't be looked at")); };
      w.postMessage({ pieces: pieces, striker: striker, until: until });
    });
  }
  function scanWin(id, b) {
    var at = b && Number(b.at), notBefore = b && Number(b.notBefore) > 0 ? Number(b.notBefore) : 0, striker = b && b.striker === "black" ? "black" : "white";
    var job = b && typeof b.job === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(b.job) ? b.job : null, before = 0;
    var tell = function (p) { if (job) scanJobs[job] = { done: before + p.done, total: before + p.total, back: before > 0, first: before || p.total }; };
    var finish = function () { if (!job) return; scanJobs[job] = Object.assign({}, scanJobs[job], { finished: true }); var j = job; setTimeout(function () { delete scanJobs[j]; }, 60000); };
    var J = function (status, json) { return { status: status, json: json }; };
    return loadSession(id).then(function (x) {
      if (!x || !(at > 0)) return J(404, { error: "no such recording" });
      if (!canScan()) return J(409, { error: tr("rec.cantScan", "this browser can't look through a video (it needs Chrome or Edge)") });
      var key = SCAN_VERSION + "|" + Math.round(at) + "|" + Math.round(notBefore) + "|" + striker;
      return readJson(x.dir, "scan.json", {}).then(function (kept) {
        if (kept && kept[key]) { tell({ done: 1, total: 1 }); finish(); return J(200, kept[key]); }
        var began = Date.now(), from = Math.max(notBefore, at - SCAN_BEFORE_MS), to = at + SCAN_AFTER_MS;
        var look = function (a, z) {
          return piecesFor(a, z).then(function (pieces) {
            pieces = pieces.filter(function (pc) { return pc.x.s.id === id; });
            if (!pieces.length) return null;
            var span = pieces.reduce(function (t, pc) { return t + Math.max(0, pc.to - pc.from); }, 0);
            tell({ done: 0, total: span });
            return Promise.all(pieces.map(function (pc) { return partFile(pc.x, pc.p).then(function (blob) { return { blob: blob, from: pc.from, to: pc.to, at: pc.at }; }); }))
              .then(function (list) { return lookInWorker(list, striker, at, tell); })
              .then(function (found) { before += span; return found; });
          });
        };
        var said = function (found, a) {
          var out = { shots: found ? found.shots : [], hits: found ? found.struck : [], drops: found ? found.drops.map(function (d) { return d.at; }) : [], cues: found ? found.cueSeen.length : 0,
            moved: found ? found.moved : [], hidden: found ? found.hidden : [], frames: found ? found.frames : 0, tableFrames: found ? found.tableFrames : 0, from: a, to: to, ms: Date.now() - began, source: "website" };
          return locked(META + id + " scan", function () {
            return readJson(x.dir, "scan.json", {}).then(function (k2) {
              if (!k2 || typeof k2 !== "object" || Array.isArray(k2)) k2 = {};
              k2[key] = out;
              return writeJson(x.dir, "scan.json", k2);
            });
          }).then(function () { finish(); return J(200, out); });
        };
        return look(from, to).then(function (found) {
          var back = Math.max(notBefore, at - SCAN_BACK_MS);
          if ((found && found.shots.length) || back >= from - 1000) return said(found, from);
          // (nothing in the 45 s: further back, the two looked at as one)
          return look(back, from + 3000).then(function (more) {
            if (!more) return said(found, from);
            if (found) {
              more.drops = more.drops.concat(found.drops); more.cueSeen = more.cueSeen.concat(found.cueSeen); more.shots = more.shots.concat(found.shots); more.struck = more.struck.concat(found.struck);
              more.frames += found.frames; more.tableFrames += found.tableFrames; more.moved = more.moved.concat(found.moved); more.hidden = more.hidden.concat(found.hidden);
            }
            return said(more, back);
          }, function () { return said(found, from); });
        });
      });
    }).then(null, function (e) { finish(); throw e; });
  }

  // ---- 🎞 One video: the clips with their captions, cards, rolls and 3D scenes, made in a worker ----
  var reelJobs = {}, sceneFilms = {}, songFiles = {}, SCENE_KEEP_MS = 3 * 3600000;
  function canReel() { return canScan() && typeof VideoEncoder === "function" && typeof VideoFrame === "function"; }
  function reelFileName(name) { return (String(name || "Highlights").replace(/[\/\\:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 120) || "Highlights") + ".mp4"; }
  function sizeFor(aspect, short) {
    short = Math.max(240, Math.min(2160, Math.round((short || 1080) / 2) * 2));
    var long = Math.round((short * 16) / 9 / 2) * 2;
    return aspect === "9:16" ? { w: short, h: long } : { w: long, h: short };
  }
  // (the app's PNGs come as data: URLs)
  function pngOf(v) {
    var m = /^data:image\/png;base64,([A-Za-z0-9+\/=]+)$/.exec(String(v || ""));
    if (!m) return null;
    var bin = atob(m[1]), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: "image/png" });
  }
  function rollOf(r) {
    var strip = pngOf(r && r.strip), at = r ? [r.x, r.y, r.w, r.h, r.fx || 0, r.fy || 0].map(Number) : [];
    if (!strip || !at.every(isFinite) || !(at[2] > 0 && at[3] > 0)) return null;
    return { strip: strip, flash: pngOf(r.flash), x: Math.round(at[0]), y: Math.round(at[1]), w: Math.round(at[2]), h: Math.round(at[3]), fx: Math.round(at[4]), fy: Math.round(at[5]) };
  }
  function debugOf(d) {
    if (!d || typeof d !== "object") return null;
    var marks = Array.isArray(d.marks) ? d.marks.slice(0, 6).map(function (m) { return { at: Number(m && m.at), png: pngOf(m && m.png) }; }).filter(function (m) { return m.png && m.at > 0; }) : [];
    var panel = pngOf(d.panel);
    return panel || marks.length ? { panel: panel, marks: marks } : null;
  }
  // (a 🧊 scene sent before its reel: kept in this page, 3 hours at most)
  function keepScene(blob, format) {
    var now = Date.now();
    Object.keys(sceneFilms).forEach(function (k) { if (now - sceneFilms[k].at > SCENE_KEEP_MS) delete sceneFilms[k]; });
    var id = "s" + now.toString(36) + Math.random().toString(36).slice(2, 8);
    sceneFilms[id] = { blob: blob, format: format === "mjpeg" ? "mjpeg" : "h264", at: now };
    return id;
  }
  // (🎵 a song sent before its reel: the same - 2026-12-21)
  function keepSong(blob) {
    var now = Date.now();
    Object.keys(songFiles).forEach(function (k) { if (now - songFiles[k].at > SCENE_KEEP_MS) delete songFiles[k]; });
    var id = "m" + now.toString(36) + Math.random().toString(36).slice(2, 8);
    songFiles[id] = { blob: blob, at: now };
    return id;
  }
  // 🎵 the songs, decoded by the browser at 48 kHz (each one's channels as Float32Arrays - one channel: the
  // same in both) - only as much as the video needs (secs, the last one cut there); one it can't read:
  // left out -> Promise of { tracks [{ L, R }], bad (how many couldn't be read) }
  function decodeSongs(blobs, secs) {
    var tracks = [], got = 0, bad = 0, SR = 48000;
    if (!blobs.length || typeof OfflineAudioContext !== "function") return Promise.resolve({ tracks: tracks, bad: blobs.length });
    return blobs.reduce(function (chain, blob) {
      return chain.then(function () {
        if (got >= secs) return;
        return blob.arrayBuffer().then(function (buf) { return new OfflineAudioContext(2, 1, SR).decodeAudioData(buf); }).then(function (ab) {
          var n = Math.min(ab.length, Math.ceil((secs - got + 1) * SR)), L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L;
          if (n < SR / 2) { bad++; return; }
          tracks.push({ L: L.slice(0, n), R: R.slice(0, n) });
          got += n / SR;
        }, function () { bad++; });
      });
    }, Promise.resolve()).then(function () { return { tracks: tracks, bad: bad }; });
  }
  function makeReel(body) {
    var J = function (status, json) { return { status: status, json: json }; };
    if (!body || !Array.isArray(body.clips)) return Promise.resolve(J(400, { error: "no clips" }));
    if (!canReel()) return Promise.resolve(J(409, { error: tr("rec.cantReel", "this browser can't make a video (it needs Chrome or Edge)") }));
    var job = /^[A-Za-z0-9_-]{1,40}$/.test(String(body.job || "")) ? String(body.job) : null, used = [];
    var finish = function () { if (!job) return; reelJobs[job] = Object.assign({}, reelJobs[job], { finished: true }); var j = job; setTimeout(function () { delete reelJobs[j]; }, 60000); };
    var clips = body.clips.slice(0, 200).map(function (c) {
      var card = pngOf(c && c.card), sid = c && c.scene && /^s[a-z0-9]{6,30}$/.test(String(c.scene.id || "")) ? String(c.scene.id) : null, film = sid && sceneFilms[sid];
      if (film) used.push(sid);
      return { from: Number(c && c.from), to: Number(c && c.to), bug: pngOf(c && c.bug), card: card, cardSecs: card ? Math.max(1, Math.min(12, Number(c.cardSecs) || 3)) : 0, roll: card ? rollOf(c.roll) : null,
        qroll: card && Array.isArray(c.qroll) ? c.qroll.slice(0, 12).map(rollOf).filter(Boolean) : [], debug: debugOf(c && c.debug),
        film: film && Number(c.scene.secs) > 0 ? { blob: film.blob, format: film.format, secs: Math.max(0.5, Math.min(20, Number(c.scene.secs))) } : null };
    }).filter(function (c) { return c.from > 0 && c.to > c.from && c.to - c.from <= 120000; });
    if (!clips.length) return Promise.resolve(J(500, { error: "no clips" }));
    var name = reelFileName(String(body.name || "Highlights").slice(0, 100)), skipped = [], songs = null, musicError = null;
    // (🎵 the songs sent before it, in their order)
    var songIds = (Array.isArray(body.music) ? body.music : []).slice(0, 40).map(function (m) { return m && /^m[a-z0-9]{6,30}$/.test(String(m.id || "")) ? String(m.id) : null; }).filter(function (id) { return id && songFiles[id]; });
    if (Array.isArray(body.music) && body.music.length && !songIds.length) musicError = "the music sent before it wasn't found";
    // (each clip's recording, with its card's seconds after it - none: left out, its scene with it)
    return Promise.all(clips.map(function (c) {
      return piecesFor(c.from, c.card ? c.to + c.cardSecs * 1000 : c.to).then(function (ps) {
        return Promise.all(ps.map(function (pc) { return partFile(pc.x, pc.p).then(function (blob) { return { blob: blob, from: pc.from, to: pc.to, at: pc.at }; }); }));
      });
    })).then(function (all) {
      var steps = [];
      clips.forEach(function (c, k) {
        if (!all[k].length) { skipped.push(k); return; }
        if (c.film) steps.push({ whose: k, film: c.film });
        steps.push({ whose: k, from: c.from, to: c.to, pieces: all[k], bug: c.bug, card: c.card, cardSecs: c.cardSecs, roll: c.roll, qroll: c.qroll, debug: c.debug });
      });
      if (!steps.length) throw fail(404, "no recording covers those moments");
      steps[steps.length - 1].last = true;
      // (🎵 as many seconds of the songs as the video will be - its clips, cards and scenes)
      var secs = steps.reduce(function (t, st) { return t + (st.film ? st.film.secs : (st.to - st.from) / 1000 + (st.card ? st.cardSecs : 0)); }, 0) + 2;
      return (songIds.length ? decodeSongs(songIds.map(function (id) { return songFiles[id].blob; }), secs) : Promise.resolve(null)).then(function (d) {
        if (d && !d.tracks.length) musicError = "this browser couldn't read the music files";
        songs = d && d.tracks.length ? { tracks: d.tracks, table: body.table === undefined ? 0.3 : Math.max(0, Math.min(1, Number(body.table) || 0)) } : null;
        return root.getDirectoryHandle("Highlights", { create: true });
      }).then(function (dir) { return dir.getFileHandle(name, { create: true }); }).then(function (out) {
        return new Promise(function (ok, no) {
          var w = new Worker("js/reel-worker.js" + (VER ? "?v=" + VER : ""));
          w.onmessage = function (e) {
            var m = e.data || {};
            if (m.type === "progress") { if (job) reelJobs[job] = { clip: m.clip, clips: m.clips, done: m.done, total: m.total, joining: m.joining, elapsed: m.elapsed }; }
            else if (m.type === "done") { w.terminate(); ok(m); }
            else if (m.type === "error") { w.terminate(); no(fail(500, m.message)); }
          };
          w.onerror = function (e) { w.terminate(); no(fail(500, e.message || "the video couldn't be made")); };
          // (🎵 the songs' samples handed over, not copied)
          var moved = songs ? songs.tracks.reduce(function (all, t) { return all.concat([t.L.buffer, t.R.buffer]); }, []) : [];
          w.postMessage({ size: sizeFor(body.aspect === "9:16" ? "9:16" : "16:9", Number(body.size) || 1080), sound: body.sound === true, fade: body.fade === undefined ? undefined : Number(body.fade), clips: clips.length, out: out, steps: steps, music: songs }, moved);
        });
      });
    }).then(function (r) {
      used.forEach(function (id) { delete sceneFilms[id]; });
      songIds.forEach(function (id) { delete songFiles[id]; });
      finish();
      if (songs && !r.songs) musicError = "this browser can't put sound in a video";
      return J(200, { file: name, seconds: r.seconds, clips: r.clips, scenes: r.scenes, skipped: skipped, sound: r.sound, folder: rootName + " › Highlights", songs: r.songs || 0, musicError: musicError });
    }, function (e) { used.forEach(function (id) { delete sceneFilms[id]; }); songIds.forEach(function (id) { delete songFiles[id]; }); finish(); throw e; });
  }

  function pickCue(b, into) {
    CUE_FIELDS.forEach(function (k) {
      if (b[k] === undefined) return;
      into[k] = typeof b[k] === "number" || typeof b[k] === "boolean" ? b[k] : b[k] === null ? null : String(b[k]).slice(0, 300);
    });
    return into;
  }
  function num(v) { v = Number(v); return isFinite(v) && v > 0 ? v : null; }

  // ---- The requests, answered here: as server/recorder.js does ----
  var LATER = function () { throw fail(501, tr("rec.notOnWebsite", "Not on the website yet - on the Mac's own page (localhost) it works")); };
  function route(method, p, body, headerOf) {
    var m, J = function (status, json) { return { status: status, json: json }; };
    if (p === "info" && method === "GET") return Promise.resolve(J(200, { folder: root ? rootName : "", ffmpeg: false, cut: true, local: true, kind: root ? rootKind : "" }));
    if (!root) return Promise.reject(fail(409, tr("rec.folderChooseFirst", "📁 Choose a folder for the recordings (above)")));
    if (p === "settings") {
      if (method === "GET") return loadSettings().then(function (s) { return J(200, s); });
      if (!body || KEEP_DAYS.indexOf(Number(body.keepDays)) === -1) return Promise.resolve(J(400, { error: "keepDays: one of " + KEEP_DAYS.join(", ") }));
      return writeJson(root, "settings.json", { keepDays: Number(body.keepDays) }).then(applyRetention).then(function (gone) { return J(200, { keepDays: Number(body.keepDays), trashed: gone }); });
    }
    if (p === "start" && method === "POST") {
      if (!body) return Promise.resolve(J(400, { error: "bad request" }));
      return closeLeftOpen().catch(function () {}).then(function () {
        var startedAt = Number(body.startedAt) || Date.now();
        return freeName(root, folderName(startedAt));
      }).then(function (id) {
        return root.getDirectoryHandle(id, { create: true }).then(function (dir) {
          var ext = body.ext === "webm" ? "webm" : "mp4";
          var s = { id: id, startedAt: Number(body.startedAt) || Date.now(), endedAt: null, mime: String(body.mime || ""), ext: ext, crop: body.crop || null, camera: String(body.camera || "").slice(0, 200), parts: [] };
          return writeJson(dir, "session.json", s);
        }).then(function () { holdLive(id); return J(200, { id: id, folder: rootName }); });
      });
    }
    if (p === "sessions" && method === "GET") return listSessions().then(function (list) { return J(200, { folder: rootName, sessions: list, local: true }); });
    if ((m = /^sessions\/([^\/]+)$/.exec(p)) && method === "DELETE") {
      var sid = decodeURIComponent(m[1]);
      return Promise.all([loadSession(sid), liveIds(), beats()]).then(function (r) {
        if (!r[0]) return J(404, { error: "no such recording" });
        if (r[1].indexOf(sid) !== -1 || (!r[0].s.endedAt && Date.now() - (r[2][sid] || 0) < 60000)) return J(409, { error: "it's still recording - stop it first" });
        return trash(sid).then(function (d) { return J(200, { ok: true, trash: d.where, where: d.where, cues: d.cues, local: true }); });
      });
    }
    if (p === "cues") {
      if (method === "GET") return loadCues().then(function (cues) { return J(200, { cues: cues.slice().sort(function (a, b) { return (b.markedAt || 0) - (a.markedAt || 0); }), ffmpeg: false, cut: true, scan: canScan(), reel: canReel(), local: true }); });
      if (method === "POST") {
        if (!body) return Promise.resolve(J(400, { error: "bad request" }));
        var cue = pickCue(body, { id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), createdAt: Date.now() });
        return withCues(function (cues) { cues.push(cue); return { save: true }; }).then(function () { return J(200, cue); });
      }
    }
    if ((m = /^cues\/([^\/]+)$/.exec(p))) {
      var cid = decodeURIComponent(m[1]);
      if (method === "PATCH") {
        var renamed = null;
        return withCues(function (cues) {
          var c = cues.filter(function (x) { return x.id === cid; })[0];
          if (!c || !body) return { cue: null };
          var was = c.name;
          pickCue(body, c);
          if (body.clip === null) delete c.clip;
          if (body.clipFollows === true && c.clip && c.name !== was) renamed = c;
          return { save: true, cue: c };
        }).then(function (r) {
          if (!r.cue) return J(404, { error: "no such cue" });
          if (!renamed) return J(200, r.cue);
          // (its clip in Clips/ renamed with it - unless one has that name already)
          var to = safeFileName(renamed.name) + ".mp4";
          return root.getDirectoryHandle("Clips").then(function (clips) {
            return has(clips, to).then(function (taken) {
              if (taken) return;
              return clips.getFileHandle(renamed.clip).then(function (h) { return h.move ? h.move(to) : null; }).then(function () {
                return withCues(function (cues) { cues.forEach(function (x) { if (x.id === cid) x.clip = to; }); return { save: true }; });
              }).then(function () { r.cue.clip = to; });
            });
          }).catch(function () {}).then(function () { return J(200, r.cue); });
        });
      }
      if (method === "DELETE") {
        return withCues(function (cues) {
          var left = cues.filter(function (c) { return c.id !== cid; });
          if (left.length === cues.length) return { gone: false };
          cues.length = 0; Array.prototype.push.apply(cues, left);
          return { save: true, gone: true };
        }).then(function (r) { return r.gone ? J(200, { ok: true }) : J(404, { error: "no such cue" }); });
      }
    }
    if ((m = /^cues\/([^\/]+)\/clip$/.exec(p)) && method === "POST") {
      var kid = decodeURIComponent(m[1]);
      return loadCues().then(function (cues) {
        var c = cues.filter(function (x) { return x.id === kid; })[0];
        if (!c) return J(404, { error: "no such cue" });
        if (c.kind === "game") return J(400, { error: "a game mark is a moment, not a clip" });
        delete c.clip; // (cut again, as the Mac does)
        return clipFor(c).then(function (name) { return J(200, { file: name, folder: rootName + " › Clips" }); });
      });
    }
    if (p === "cue-folders" && method === "GET") return listCueFolders().then(function (days) { return J(200, { folder: rootName, today: poolDayOf(Date.now()), ffmpeg: false, cut: true, days: days, local: true }); });
    if ((m = /^cue-folders\/(\d{4}-\d{2}-\d{2})$/.exec(p))) {
      if (method === "POST") return buildCueFolder(m[1]).then(function (r) { return J(200, { name: r.name, folder: rootName + " › " + r.name, cut: r.cut, files: r.files }); });
      if (method === "DELETE") return deleteCueFolder(m[1]).then(function (where) { return J(200, { trash: where, where: where, local: true }); });
    }
    if (p === "reel" && method === "POST") return makeReel(body);
    if (p === "reel/music" && method === "POST") {
      if (!(body instanceof Blob) || !body.size) return Promise.resolve(J(400, { error: "no music" }));
      if (body.size > 500 * 1024 * 1024) return Promise.resolve(J(413, { error: "the song is too big" }));
      return Promise.resolve(J(200, { id: keepSong(body), bytes: body.size }));
    }
    if (p === "reel/scene" && method === "POST") {
      if (!(body instanceof Blob) || !body.size) return Promise.resolve(J(400, { error: "no video" }));
      if (body.size > 300 * 1024 * 1024) return Promise.resolve(J(413, { error: "the scene is too big" }));
      return Promise.resolve(J(200, { id: keepScene(body, headerOf("X-Scene-Format")), bytes: body.size }));
    }
    if ((m = /^reel\/progress\/([^\/]+)$/.exec(p)) && method === "GET") return Promise.resolve(reelJobs[m[1]] ? J(200, reelJobs[m[1]]) : J(404, { error: "no such job" }));
    if ((m = /^scan\/progress\/([^\/]+)$/.exec(p)) && method === "GET") return Promise.resolve(scanJobs[m[1]] ? J(200, scanJobs[m[1]]) : J(404, { error: "no such job" }));
    if ((m = /^([^\/]+)\/scan$/.exec(p)) && method === "POST") return scanWin(decodeURIComponent(m[1]), body);
    if ((m = /^(clips|highlights)\/([^\/]+\.mp4)$/.exec(p)) && method === "GET") {
      var name = decodeURIComponent(m[2]);
      return root.getDirectoryHandle(m[1] === "clips" ? "Clips" : "Highlights").then(function (d) { return fileOf(d, name); }).then(function (f) { return { status: 200, blob: f }; }, function () { return J(404, { error: "not found" }); });
    }
    if ((m = /^([^\/]+)\/part\/(\d+)(\/end)?$/.exec(p)) && method === "POST") {
      var id = decodeURIComponent(m[1]), n = parseInt(m[2], 10);
      if (!(n >= 1 && n < 10000)) return Promise.resolve(J(404, { error: "no such recording" }));
      if (!m[3]) {
        if (!(body instanceof Blob)) return Promise.resolve(J(400, { error: "no video" }));
        var startedAt = Number(headerOf("X-Started-At")) || Date.now();
        return withSession(id, function (x) {
          if (x.s.parts.some(function (q) { return q.n === n; })) return;
          x.s.parts.push({ n: n, file: partName(n, x.s.ext), startedAt: startedAt, endedAt: null, bytes: 0 });
          return saveSession(x);
        }).then(function () { return addPiece(id, n, body); }).then(function () { return J(200, { ok: true, bytes: body.size }); });
      }
      // (its end: noted, then the part written to the folder as one file)
      return withSession(id, function (x) {
        var q = x.s.parts.filter(function (v) { return v.n === n; })[0];
        if (!q) throw fail(404, "no such part");
        if (body && Number(body.startedAt)) q.startedAt = Number(body.startedAt);
        q.endedAt = (body && Number(body.endedAt)) || Date.now();
        return saveSession(x);
      }).then(function () { return writePart(id, n); }).then(function () { return J(200, { ok: true }); });
    }
    if ((m = /^([^\/]+)\/(pause|resume|stop)$/.exec(p)) && method === "POST") {
      var rid = decodeURIComponent(m[1]), what = m[2], at = (body && Number(body.at)) || Date.now();
      return withSession(rid, function (x) {
        if (what === "pause" && !x.s.endedAt && !x.s.pausedAt) { x.s.pausedAt = at; x.s.pauses = (x.s.pauses || []).concat([{ from: at, to: null }]); return saveSession(x); }
        if (what === "resume" && x.s.pausedAt) {
          var last = (x.s.pauses || [])[x.s.pauses.length - 1];
          if (last && !last.to) last.to = at;
          x.s.pausedAt = null;
          return saveSession(x);
        }
        if (what === "stop") { x.s.endedAt = (body && Number(body.endedAt)) || Date.now(); x.s.pausedAt = null; return saveSession(x); }
      }).then(function () { if (what === "stop") letGo(rid); return J(200, { ok: true }); });
    }
    if ((m = /^([^\/]+)\/shots$/.exec(p))) {
      var shid = decodeURIComponent(m[1]);
      if (method === "GET") return loadSession(shid).then(function (x) { if (!x) return J(404, { error: "no such recording" }); return readJson(x.dir, "shots.json", []).then(function (l) { return J(200, { shots: Array.isArray(l) ? l : [] }); }); });
      if (!body) return Promise.resolve(J(404, { error: "no such recording" }));
      var shot = { beganAt: num(body.beganAt), aimAt: num(body.aimAt), endedAt: num(body.endedAt), shot: !!body.shot, moved: typeof body.moved === "number" && isFinite(body.moved) ? body.moved : null,
        shooter: String(body.shooter || "").slice(0, 80), pockets: (Array.isArray(body.pockets) ? body.pockets : []).map(num).filter(Boolean).slice(0, 40) };
      if (!shot.endedAt) return Promise.resolve(J(400, { error: "no end" }));
      return withSession(shid, function (x) {
        return readJson(x.dir, "shots.json", []).then(function (l) { if (!Array.isArray(l)) l = []; l.push(shot); return writeJson(x.dir, "shots.json", l.slice(-MAX_SHOTS)); });
      }).then(function () { return J(200, { ok: true }); });
    }
    if ((m = /^([^\/]+)\/file\/(part-\d{3,4}\.(mp4|webm))$/.exec(p)) && method === "GET") {
      var fid = decodeURIComponent(m[1]), file = m[2], pn = parseInt(file.slice(5), 10);
      // (the part being recorded, or not yet written: as recorded so far - else the folder's file)
      return loadSession(fid).then(function (x) {
        if (!x) return J(404, { error: "not found" });
        return partBlob(fid, pn, typeOf(m[3])).then(function (got) {
          if (got) return { status: 200, blob: got.blob };
          return fileOf(x.dir, file).then(function (f) { return { status: 200, blob: f }; }, function () { return J(404, { error: "not found" }); });
        });
      });
    }
    return Promise.resolve(J(404, { error: "not found" }));
  }

  function headers(init) {
    var h = init && init.headers;
    return function (name) {
      if (!h) return "";
      if (typeof h.get === "function") return h.get(name) || "";
      for (var k in h) if (k.toLowerCase() === name.toLowerCase()) return String(h[k]);
      return "";
    };
  }
  function answer(r) {
    if (r.blob) return new Response(r.blob, { status: 200, headers: { "Content-Type": r.blob.type || "application/octet-stream" } });
    return new Response(JSON.stringify(r.json), { status: r.status, headers: { "Content-Type": "application/json; charset=utf-8" } });
  }
  // a request answered here -> { status, json } or { status, blob }
  function here(u, init) {
    var method = String(init && init.method || "GET").toUpperCase(), raw = init && init.body, body = null;
    var p = u.slice(u.indexOf("/api/rec/") + 9).split("?")[0];
    if (raw instanceof Blob) body = raw;
    else if (typeof raw === "string") try { body = JSON.parse(raw || "{}"); } catch (e) { body = null; }
    // (where it's saved: said even with no folder yet)
    return (p === "info" ? folder().catch(function () {}) : quietly()).then(function () { return route(method, p, body, headers(init)); })
      .catch(function (e) { return { status: e.status || 500, json: { error: e.message } }; });
  }
  // fetch - or, on /api/rec/... with no server, the same answer made here
  function storeFetch(url, init) {
    var u = typeof url === "string" ? url : url && url.url || "";
    if (u.indexOf("/api/rec/") === -1) return fetch(url, init);
    return ready().then(function (m) { return m !== "local" ? fetch(url, init) : here(u, init).then(answer); });
  }
  // A URL to play or download: the server's - or the file, made here (the last one of each kind let go)
  var made = {};
  function src(url) {
    return ready().then(function (m) {
      if (m !== "local") return url;
      return here(url).then(function (r) {
        if (!r.blob) throw new Error(r.json && r.json.error || "not found");
        return r.blob;
      }).then(function (b) {
        var kind = /\/file\//.test(url) ? "video" : "download";
        if (made[kind]) { var old = made[kind]; setTimeout(function () { URL.revokeObjectURL(old); }, kind === "download" ? 60000 : 0); }
        return (made[kind] = URL.createObjectURL(b));
      });
    });
  }

  // ---- 📁 Where it's saved: the line, and its button ----
  var styled = false;
  function style() {
    if (styled) return;
    styled = true;
    var s = document.createElement("style");
    s.textContent = ".pmc-folder-bar{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap;margin:0 0 12px;padding:10px 14px;border-radius:12px;background:var(--panel,#241010);border:1px solid var(--border,#4a1e1e)}" +
      ".pmc-folder-bar.ask{border:2px solid var(--accent,#e8b923)}.pmc-folder-bar .t{flex:1 1 260px;min-width:0;overflow-wrap:anywhere}.pmc-folder-bar .tip{display:block;color:var(--text-dim,#c9a2a2);font-size:.88rem;margin-top:2px}" +
      ".pmc-folder-bar button{font:inherit;border-radius:10px;border:1px solid var(--border,#4a1e1e);background:var(--panel,#241010);color:var(--text,#f6efe9);padding:8px 14px;cursor:pointer;min-height:40px}" +
      ".pmc-folder-bar.ask button.go{background:var(--accent,#e8b923);color:#1a0a0a;border-color:var(--accent,#e8b923);font-weight:700}";
    document.head.appendChild(s);
  }
  function folderBar(el, onChange) {
    if (!el) return;
    var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    function render() {
      ready().then(function (m) {
        if (m !== "local") { el.hidden = true; return; }
        return folder().then(function (st) {
          style();
          var ask = !root, text, tip = "", btn = "", alt = "";
          if (st.permission === "prompt") {
            text = tr("rec.folderPrompt", "📁 Chrome needs your OK to save the recordings in “{{name}}” again.", { name: st.name });
            tip = tr("rec.folderTip", "Pick “Allow on every visit” and it won't ask again.");
            btn = '<button type="button" class="go" data-f="allow">' + esc(tr("rec.folderAllow", "📁 Allow")) + "</button>";
          } else if (root && rootKind === "picked") {
            text = tr("rec.folderOk", "📁 Saving to “{{name}}” on this computer", { name: rootName });
            alt = '<button type="button" data-f="pick">' + esc(tr("rec.folderChange", "Change")) + "</button>";
          } else if (root) {
            text = tr("rec.folderBrowser", "📁 Saving in this browser's own storage");
            if (st.canPick) alt = '<button type="button" data-f="pick">' + esc(tr("rec.folderChoose", "📁 Choose a folder")) + "</button>";
          } else {
            text = tr("rec.folderNone", "📁 On the website, this browser saves the recordings in a folder on this computer.");
            tip = st.canPick ? tr("rec.folderNoneTip", "Movies is a good choice: a “Pool Master Counter” folder is made inside it.") : "";
            btn = '<button type="button" class="go" data-f="' + (st.canPick ? "pick" : "browser") + '">' + esc(st.canPick ? tr("rec.folderChoose", "📁 Choose a folder") : tr("rec.folderUseBrowser", "📁 Save in this browser")) + "</button>";
          }
          el.className = "pmc-folder-bar" + (ask ? " ask" : "");
          el.innerHTML = '<span class="t">' + esc(text) + (tip ? '<span class="tip">' + esc(tip) + "</span>" : "") + "</span>" + btn + alt;
          el.hidden = false;
        });
      }).catch(function () {});
    }
    el.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-f]");
      if (!b) return;
      var f = b.getAttribute("data-f");
      (f === "allow" ? allow() : f === "browser" ? useBrowser() : pick()).catch(function (err) {
        if (err && err.name !== "AbortError") { var t = el.querySelector(".tip") || el.querySelector(".t"); if (t) t.textContent = err.message; }
      });
    });
    listeners.push(function () { render(); if (onChange) onChange(); });
    // (again once the page's language has come - js/camera-i18n.js)
    var was = window.onCameraI18nReady;
    window.onCameraI18nReady = function () { if (typeof was === "function") was(); render(); };
    render();
  }

  window.PMCRecStore = {
    ready: ready, isLocal: isLocal, fetch: storeFetch, src: src,
    folder: folder, pick: pick, allow: allow, useBrowser: useBrowser, ensure: ensure, folderBar: folderBar,
    busy: function () { return writing > 0 || Object.keys(live).length > 0; },
    // (tests: a folder of their own - this browser's storage, as if picked)
    _useDirectory: function (handle, name) { return keep({ handle: handle, kind: "picked", name: name || handle.name }); }
  };
})();
