// ☁️ The online database (2026-12-06, the owner: "in the full version, I would like the option to be using
// the DB or the local (default). If we are using the db, we need security access permissions, and the
// capability to create names sessions ... if someone decides to use the DB, all local data should be in the
// db, including imported data"): this device's side of a shared session. The backend (accounts/) calls a
// session a "space"; docs/sessions-api.md is the contract this file follows.
//
// What it does, in the app's own words:
// - On this device (the default): nothing here runs - no hooks, no requests. Only the ☁️ panel asks
//   /api/account/config once, to know whether Online can be offered at all.
// - Online: every synced localStorage key, and each IndexedDB big value (js/big-store.js) as
//   "idb:pmc-big:<name>", is one document of the session. app.js hands over the list (cloudSyncedKeys) -
//   what a backup carries, minus this device's own settings and anything secret. A key that looks like a
//   credential (apikey, secret, token, password, credential) is never sent nor written, whatever the list.
// - Pushing: every save of a synced key is seen in one place - localStorage's setItem/removeItem and
//   PMCBigStore.set, wrapped once the device is online (136 save points in app.js) - and pushed about 2 s later, in all-or-nothing batches with the
//   version last read for each key (baseVersion). A value over ~1.4 MB goes up in parts.
// - The queue survives anything: the keys waiting (rec.pending) are kept with the device's record, and
//   each key's last synced value is remembered as a hash, so a change made offline, in a closed tab or in
//   a crash is found again (local hash ≠ synced hash) and pushed once the network is back.
// - Pulling: GET docs/changes?since=<cursor> about every 8 s while the page shows (every minute when
//   hidden), at once on focus and when the network comes back; errors back off up to a minute. What
//   comes in is checked (JSON only, no __proto__/constructor/prototype keys, the shape app.js expects),
//   written to localStorage / IndexedDB, and app.js reloads its in-memory copies without a page reload.
//   Applied only at a quiet moment (no popup open, nothing being typed, no tap in the last 1.5 s) on a
//   device that can score, so a remote change never lands under a half-finished tap - and at the latest
//   20 s after the device was last touched, whatever is open on it (app.js cloudQuiet, 2026-12-18).
// - Two devices changing the same key (a 409, or a change arriving for a key with unsent changes here):
//   a three-way merge against the last synced value (kept in IndexedDB, "pmc-cloud"):
//     · a side that didn't change a part takes the other side's;
//     · lists of records with an identity (games and history entries by ts, players by id, days by
//       date...) are merged record by record: added on either side → kept, removed on one side and left
//       as it was on the other → removed (an ↩ undo stays undone), changed on both → merged field by field;
//       lists of plain values (a queue of ids, the rated games) as sets the same way;
//     · counters app.js names (each player's and team's wins in the race, games played) add both sides'
//       changes - two racks scored at once on two devices are two wins;
//     · anything else changed on both sides: the session's value wins, and this device's whole value of
//       that key is kept as a copy here (IndexedDB "pmc-cloud" › kept) to download from ☁️ Where your
//       data lives, with a short notice - nothing is ever dropped silently. app.js marks derived data
//       (the report archive, rebuilt from the games) "quiet": no copy, no notice for it.
// - One tab syncs per device (Web Locks; a localStorage lease where there are none); the other tabs
//   follow its writes through the "storage" event and a BroadcastChannel.
// - A player of a session (read-only): the device downloads and follows the session but never pushes;
//   a save of a synced key is refused before it reaches storage and app.js puts the screen back.
// - 🎱 Each virtual table's board (2026-12-09, see boardDoc): the board this device shows is its table's - Table 1's is
//   the scoreboard's own document, Table 2's on "poolMasterCounter.state.v2.t2"... -, and a device watching a table
//   another device scores has its saves of the board refused like a player's.
// - 🎱 A game starter's device (2026-12-09): pushes only the board's state and the days players were added
//   (STARTER_DOCS - the server takes nothing else from it); its other saves stay on the device, unsent and unrefused,
//   until the Club's own value comes over them.
// - 🔐 Another manager's device wrote what comes in (security review 2026-12-06,
//   docs/security-review-2026-12-06-client.md): a part manifest whose parts can't be had is left out like
//   any value of the wrong shape (it no longer stops every later change, nor a device switching to the
//   session); a write that landed but whose answer was lost comes back as this device's own (rec.sent), not
//   merged as someone else's (a race win counted twice); and when the session's data stops the app's start
//   on this device, 🛟 a bar offers a way out - the syncing goes on so a fix comes in by itself.
//
// window.PMCCloud: {
//   init(cfg), start() - see app.js cloudInit (cfg: lsKeys, bigNames, privateKeys, droppedKeys, validate,
//     merge, reload, quiet, onStatus, onNotice, onElsewhere; validate / merge / reload are by local key)
//   status(), record(), isOnline(), isReadOnly(), available(), me(), api(method, path, body),
//   spaces(), requests(), join(code) (in at once), requestInvite(managerEmail, playerName), inviteRequests(),
//   cancelInviteRequest(id), askManager(spaceId, kind) (kind "starter": 🎱 ask to be a game starter), cancelRequest(id), leave(spaceId), forget(),
//   spaceView(spaceId), decideRequest(spaceId, requestId, approve, role), checkRole() (📲 Host a game, 2026-12-29),
//   create(name, email, onProgress), use(space, email, onProgress), goLocal(), syncNow(),
//   freshClub(name, email, carry) (🏛 a new, empty Club from a device in another - Clubs part 2),
//   club.{roster, rosterFull, merge, ratings, members, gamesSince, candidates, addPlayer, updatePlayer, sessions, startSession, postGame, gameIdByClientId, voidGame, leaderboardEvery,
//     leaderboard, history, headToHead, startImport, importPart, discardImport, updateGame, tables, openTable, seatTable,
//     takeOverTable, endTable} (docs/clubs-api.md, answers checked; postGame / updateGame / voidGame / seatTable /
//     endTable take { keepalive } last),
//   board.{set(n, "push" | "pull"), number(), watch(on), watching()} (🎱 which virtual table's board this device shows,
//     and whether it only watches it - 2026-12-09),
//   keptList(), keptGet(id), keptDrop(id), seenConflicts(), lastInput(), rescue(error) (🛟 - app.js, when its
//   start failed; cfg.rescueWords() gives the bar its words)
//   _stats, _merge3, _mergeFor, _clean, _hash (for the tests)
// }
(function () {
  "use strict";

  var API = "/api/account/";
  var RECORD_KEY = "poolMasterCounter.cloud.v1";
  var LEASE_KEY = "poolMasterCounter.cloudLeader.v1";
  var GEN_KEY = "poolMasterCounter.bigStoreGen.v1";
  var BIG_PREFIX = "idb:pmc-big:";
  // 🔒 Managers-only documents (2026-12-06, the owner: contacts and camera samples "stored online but
  // readable ONLY by the session's owner, managers and site managers"): what app.js names private
  // (cfg.privateKeys - contacts, Recover Data copies; camera samples too until player recognition went,
  // 2026-12-10) is the document "private:<its key>".
  // The server never sends those to a player (docs/sessions-api.md "Keys"); a player's device simply has
  // none. Sessions made before this held them under their plain names: a manager's device moves them
  // (migrate()), and a player's device drops the copies it was sent then.
  var PRIVATE_PREFIX = "private:";
  var MIGRATION = 1; // (rec.mig: the layout this device has brought its session to)
  var DOC_KEY_RE = /^[A-Za-z0-9._:-]{1,200}$/;
  var PART_RE = /^(.+):part:([A-Za-z0-9]{8,32}):(\d{1,4})$/;
  var GEN_RE = /^[A-Za-z0-9]{8,32}$/;
  // (the server refuses these keys too - docs/sessions-api.md "Keys")
  var SECRET_RE = /api[-_.]?key|secret|token|password|passwd|credential/i;
  var UNSAFE_KEYS = { "__proto__": true, "constructor": true, "prototype": true };
  var MAX_DOC_BYTES = 1400000; // (the server's cap is 1,500,000 bytes of JSON; parts above this)
  var PART_CHARS = 400000;
  var BATCH_OPS = 100, BATCH_BYTES = 6000000;
  var POLL_MS = 8000, HIDDEN_POLL_MS = 60000, PUSH_DELAY_MS = 2000, MAX_BACKOFF_MS = 60000;
  var ROLE_CHECK_MS = 5 * 60 * 1000;

  var LS = null;
  try { LS = window.localStorage; } catch (e) { LS = null; }
  var hasStorage = typeof Storage !== "undefined" && !!LS;
  var rawGetItem = hasStorage ? Storage.prototype.getItem : null;
  var rawSetItem = hasStorage ? Storage.prototype.setItem : null;
  var rawRemoveItem = hasStorage ? Storage.prototype.removeItem : null;
  function lsGet(k) {
    try { return rawGetItem.call(LS, k); } catch (e) { return null; }
  }
  function lsSet(k, v) {
    rawSetItem.call(LS, k, v);
  }
  function lsRemove(k) {
    try { rawRemoveItem.call(LS, k); } catch (e) {}
  }

  var cfg = null;
  var lsKeySet = {}, bigNameSet = {};
  var privateLocal = {}; // local key (an LS key, or "idb:pmc-big:<name>") -> true: kept as "private:<key>"
  var droppedKeys = {}; // documents an earlier build synced that stay on each device now (deleted from the session)
  var rec = freshRecord();
  var started = false, hooked = false, applying = 0;
  var leader = false, releaseLock = null, leaseTimer = null;
  var tabId = Math.random().toString(36).slice(2);
  var channel = null;
  var timer = null, timerAt = 0, busy = false, failures = 0, lastRoleCheck = 0;
  var stamps = {}; // key -> how many local writes so far (a push clears only what it sent)
  var state = { phase: "off", code: null, progress: null };
  var lastInputAt = 0;
  var memBase = {}, memKept = [], memKeptId = 0;
  var stats = { pushes: 0, pushConflicts: 0, pulls: 0, applied: 0, merges: 0, keptFields: 0, blocked: 0 }; // (for the tests)
  var availablePromise = null;

  // ---------------------------------------------------------------- the device's record
  // (sent: each key's value on its way up - its hash - until the answer comes: a write that landed but whose
  // answer was lost comes back in the next pull as this device's own, not as another device's change - its
  // race wins would otherwise be counted twice, security review 2026-12-06)
  function freshRecord() {
    // (board / watch: 🎱 the table whose board this device shows - 1 is the scoreboard's own document - and whether it
    // only watches it; see boardDoc below)
    return { v: 1, mode: "local", space: null, email: "", phase: "ready", cursor: 0, versions: {}, hashes: {}, sent: {}, pending: [], unseen: 0, lastSyncAt: 0, mig: 0, board: 1, watch: false };
  }
  function loadRecord() {
    var r = freshRecord(), raw = lsGet(RECORD_KEY), parsed = null;
    try { parsed = raw ? JSON.parse(raw) : null; } catch (e) { parsed = null; }
    if (!isPlain(parsed)) return r;
    if (parsed.mode === "online") r.mode = "online";
    if (isPlain(parsed.space) && typeof parsed.space.id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(parsed.space.id)) {
      r.space = {
        id: parsed.space.id,
        name: typeof parsed.space.name === "string" ? parsed.space.name.slice(0, 120) : "",
        role: ["owner", "manager", "starter", "player"].indexOf(parsed.space.role) !== -1 ? parsed.space.role : "player",
        siteManager: parsed.space.siteManager === true,
        serial: serialOf(parsed.space.serial),
        ratingsMode: ["counted", "pending", "excluded"].indexOf(parsed.space.ratingsMode) !== -1 ? parsed.space.ratingsMode : null
      };
    }
    if (!r.space) r.mode = "local";
    if (typeof parsed.email === "string") r.email = parsed.email.slice(0, 254);
    if (parsed.phase === "uploading" || parsed.phase === "ready") r.phase = parsed.phase;
    if (typeof parsed.cursor === "number" && parsed.cursor >= 0) r.cursor = Math.floor(parsed.cursor);
    ["versions", "hashes", "sent"].forEach(function (f) {
      if (!isPlain(parsed[f])) return;
      Object.keys(parsed[f]).forEach(function (k) {
        var v = parsed[f][k];
        if (!DOC_KEY_RE.test(k) || UNSAFE_KEYS[k]) return;
        if (f === "versions" ? typeof v === "number" && v >= 0 : typeof v === "string") r[f][k] = v;
      });
    });
    if (Array.isArray(parsed.pending)) r.pending = parsed.pending.filter(function (k) { return typeof k === "string" && DOC_KEY_RE.test(k); });
    if (typeof parsed.unseen === "number") r.unseen = parsed.unseen;
    if (typeof parsed.lastSyncAt === "number") r.lastSyncAt = parsed.lastSyncAt;
    if (typeof parsed.mig === "number") r.mig = parsed.mig;
    if (typeof parsed.board === "number" && parsed.board >= 1 && parsed.board <= MAX_BOARDS && Math.floor(parsed.board) === parsed.board) r.board = parsed.board;
    if (parsed.watch === true) r.watch = true;
    return r;
  }
  function saveRecord() {
    try { lsSet(RECORD_KEY, JSON.stringify(rec)); } catch (e) { console.warn("Could not keep the online session's record.", e); }
  }

  // ---------------------------------------------------------------- small helpers
  function isPlain(o) {
    return !!o && typeof o === "object" && !Array.isArray(o);
  }
  // 🏛 A Club's serial number (Clubs part 2): "C-000123" - shown discreetly, never anything else
  function serialOf(v) {
    return typeof v === "string" && /^C-\d{1,12}$/.test(v) ? v : null;
  }
  function has(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }
  function deepEqual(a, b) {
    if (a === b) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
    var arr = Array.isArray(a);
    if (arr !== Array.isArray(b)) return false;
    var i;
    if (arr) {
      if (a.length !== b.length) return false;
      for (i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
      return true;
    }
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (i = 0; i < ka.length; i++) if (!has(b, ka[i]) || !deepEqual(a[ka[i]], b[ka[i]])) return false;
    return true;
  }
  // cyrb53: a quick fingerprint of a value's text - is it still what was last synced?
  function hash(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(36) + "." + (h1 >>> 0).toString(36) + "." + str.length.toString(36);
  }
  function utf8Length(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1;
      else if (c < 0x800) n += 2;
      else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }
  function newGen() {
    var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789", out = "";
    var bytes = new Uint8Array(12);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (var j = 0; j < bytes.length; j++) bytes[j] = Math.floor(Math.random() * 256);
    for (var i = 0; i < bytes.length; i++) out += chars.charAt(bytes[i] % chars.length);
    return out;
  }
  function uniq(list) {
    var seen = Object.create(null), out = [];
    list.forEach(function (k) { if (!seen[k]) { seen[k] = true; out.push(k); } });
    return out;
  }
  function wait(ms) {
    return new Promise(function (ok) { setTimeout(ok, ms); });
  }

  // Every value from the server is someone else's input: plain JSON only, and never a key that could
  // reach an object's prototype once app.js merges it (__proto__, constructor, prototype).
  function clean(v, depth) {
    depth = depth || 0;
    if (depth > 200) throw new Error("too deep");
    if (v === null || typeof v === "string" || typeof v === "boolean") return v;
    if (typeof v === "number") { if (!isFinite(v)) throw new Error("not a JSON number"); return v; }
    if (Array.isArray(v)) return v.map(function (x) { return clean(x, depth + 1); });
    if (typeof v === "object") {
      var out = {};
      Object.keys(v).forEach(function (k) {
        if (UNSAFE_KEYS[k]) return;
        out[k] = clean(v[k], depth + 1);
      });
      return out;
    }
    throw new Error("not JSON");
  }
  function hasUnsafeKeys(v, depth) {
    depth = depth || 0;
    if (depth > 200 || !v || typeof v !== "object") return false;
    if (Array.isArray(v)) return v.some(function (x) { return hasUnsafeKeys(x, depth + 1); });
    return Object.keys(v).some(function (k) { return UNSAFE_KEYS[k] || hasUnsafeKeys(v[k], depth + 1); });
  }

  // ---------------------------------------------------------------- which keys
  // A document's key ("k" everywhere below) and the local key it's kept under (an LS key, or
  // "idb:pmc-big:<name>"): the same, but for a managers-only one - "private:" + the local key - and for the board of
  // a 🎱 virtual table past the first (below).
  function localOf(k) {
    if (BOARD_DOC_RE.test(k)) return BOARD_LOCAL;
    return k.indexOf(PRIVATE_PREFIX) === 0 ? k.slice(PRIVATE_PREFIX.length) : k;
  }
  function docOf(local) {
    if (local === BOARD_LOCAL) return boardDoc(boardNo());
    return privateLocal[local] === true ? PRIVATE_PREFIX + local : local;
  }
  // 🎱 Each virtual table's board (2026-12-09, the owner: "if 2 players start a game in the same club ... they will get
  // a virtual new pool table"; the signed-in night test's C1: two tables and two managers collided on one live board):
  // a Club's devices shared one scoreboard document, so two tables scored at once mixed their players and racks. Now
  // the board this device shows is its table's: Table 1's is the scoreboard's own document (a Club with one table works
  // as it always did), Table 2's on are "poolMasterCounter.state.v2.t2"... (accounts/src/space-store.ts
  // TABLE_BOARD_DOC_RE takes them from game starters too). Only that one is synced here - the other tables' boards
  // that come in are left alone - and app.js picks it (board.set: its own table, or one it watches; see app.js
  // tableUse). Watching (board.watch): this device's saves of the board are refused like a player's (put back), and
  // the scorer's come in at once.
  var BOARD_LOCAL = "poolMasterCounter.state.v2";
  var MAX_BOARDS = 50;
  var BOARD_DOC_RE = /^poolMasterCounter\.state\.v2\.t([2-9]|[1-4]\d|50)$/;
  function boardDoc(n) {
    return n > 1 ? BOARD_LOCAL + ".t" + n : BOARD_LOCAL;
  }
  function boardNo() {
    return rec.board > 1 && rec.board <= MAX_BOARDS ? rec.board : 1;
  }
  function isBoardDoc(k) {
    return k === BOARD_LOCAL || BOARD_DOC_RE.test(k);
  }
  function isBigLocal(l) {
    return l.indexOf(BIG_PREFIX) === 0 && bigNameSet[l.slice(BIG_PREFIX.length)] === true;
  }
  function isBigKey(k) {
    return isBigLocal(localOf(k));
  }
  function isSyncedKey(k) {
    if (typeof k !== "string" || !DOC_KEY_RE.test(k) || SECRET_RE.test(k) || PART_RE.test(k)) return false;
    var l = localOf(k);
    // (a private one under its plain name - an earlier build's - or the other way round: not this build's)
    if (docOf(l) !== k) return false;
    return lsKeySet[l] === true || isBigLocal(l);
  }
  function docKeys() {
    return Object.keys(lsKeySet).concat(Object.keys(bigNameSet).map(function (n) { return BIG_PREFIX + n; })).map(docOf).filter(isSyncedKey);
  }
  function bigDocKeys() {
    return Object.keys(bigNameSet).map(function (n) { return docOf(BIG_PREFIX + n); });
  }
  // app.js hears local keys (what its reloaders, checks and merge options are named after)
  function reloadApp(keys) {
    if (cfg && cfg.reload && keys.length) cfg.reload(uniq(keys.map(localOf)));
  }

  // ---------------------------------------------------------------- the backend
  function apiError(status, err) {
    var e = new Error((err && err.error) || "error");
    e.status = status;
    e.code = (err && err.error) || "unavailable";
    if (err && typeof err.retryAfter === "number") e.retryAfter = err.retryAfter;
    if (err && Array.isArray(err.conflicts)) e.conflicts = err.conflicts;
    if (err && typeof err.field === "string") e.field = err.field.slice(0, 40);
    // (409 merged_name: the player that name is now in the Club - the board uses them, never a new one: 2026-12-09)
    if (err && err.error === "merged_name" && isPlain(err.player) && typeof err.player.playerId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(err.player.playerId) && typeof err.player.name === "string") {
      e.player = { playerId: err.player.playerId, name: err.player.name.slice(0, 120) };
    }
    // (🔤 2026-12-09: the roster name a refused one looks like - 409 name_lookalike)
    if (err && typeof err.like === "string") e.like = err.like.slice(0, 80);
    // (🎱 2026-12-09: the stored game a rack duplicates; the players another table holds; the table a board no longer scores)
    if (err && typeof err.gameId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(err.gameId)) e.gameId = err.gameId;
    if (err && Array.isArray(err.players)) e.players = err.players.slice(0, 32).map(heldPlayerOf).filter(function (p) { return p !== null; });
    if (err && isPlain(err.table)) e.table = tableOf(err.table);
    if (err && err.ended === true) e.ended = true;
    return e;
  }
  // (how: { keepalive: true } - a request that outlives the page: app.js sends the Club's games that way when the page
  // is hidden or left, C4)
  function api(method, path, body, how) {
    var opts = { method: method, credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } };
    if (method !== "GET") {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body || {});
    }
    if (how && how.keepalive) opts.keepalive = true;
    return fetch(API + path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        // (JSON.parse only - never anything that could run what came back)
        if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
        if (data !== null && !isPlain(data)) data = null;
        if (res.ok) {
          if (!data && res.status !== 204) return { ok: false, status: res.status, error: { error: "unavailable" } };
          return { ok: true, status: res.status, data: data || {} };
        }
        var err = { error: data && typeof data.error === "string" ? data.error : res.status === 429 ? "rate_limited" : res.status >= 500 ? "server_error" : "unavailable" };
        if (data && typeof data.message === "string") err.message = data.message;
        if (data && typeof data.field === "string") err.field = data.field;
        if (data && typeof data.like === "string") err.like = data.like;
        if (data && typeof data.retryAfter === "number") err.retryAfter = data.retryAfter;
        if (data && Array.isArray(data.conflicts)) err.conflicts = data.conflicts;
        // (🎱 2026-12-09: the stored game a rack is a duplicate of; the players held at another table; the table a board
        // no longer scores - checked where they're read, below)
        if (data && typeof data.gameId === "string") err.gameId = data.gameId;
        if (data && Array.isArray(data.players)) err.players = data.players;
        if (data && isPlain(data.table)) err.table = data.table;
        if (data && data.ended === true) err.ended = true;
        if (res.status === 429 && err.retryAfter === undefined) {
          var h = res.headers.get("Retry-After");
          if (h && /^\d+$/.test(h)) err.retryAfter = Number(h);
        }
        return { ok: false, status: res.status, error: err };
      });
    }, function () {
      return { ok: false, status: 0, error: { error: "network" } };
    });
  }
  // the same, rejecting with an error that says what went wrong (status, code)
  function call(method, path, body, how) {
    return api(method, path, body, how).then(function (r) {
      if (!r.ok) throw apiError(r.status, r.error);
      return r.data;
    });
  }
  function spacePath(rest) {
    return "spaces/" + encodeURIComponent(rec.space.id) + rest;
  }

  // Is there an accounts backend on this site? (poolmastercounter.com: yes; github.io, the Mac app's
  // localhost:4173 and the iOS app: no - their /api/account/config isn't the accounts JSON)
  function available() {
    if (!availablePromise) {
      if (!/^https?:$/.test(location.protocol) || typeof fetch !== "function") availablePromise = Promise.resolve(false);
      else {
        availablePromise = api("GET", "config").then(function (r) {
          var yes = !!(r.ok && typeof r.data.minPasswordLength === "number");
          if (!yes && r.status === 0) availablePromise = null; // (no network: asked again later)
          return yes;
        });
      }
    }
    return availablePromise;
  }
  // the signed-in user; null when signed out; { error } when the backend couldn't say
  // (one answer for 30 s: the board's corner, its notices, its tables and its Club pickers each ask as a page opens -
  // 2026-12-10, every device of an account polling together stays far under the server's read limit; an error isn't kept)
  var meKept = null;
  // (fresh: asked again whatever was kept - 📲 a host's link opened right after signing in, 2026-12-29)
  function me(fresh) {
    if (!fresh && meKept && Date.now() - meKept.at < 30000) return meKept.answer;
    var answer = api("GET", "me").then(function (r) {
      if (r.ok && isPlain(r.data.user) && typeof r.data.user.email === "string") return r.data.user;
      if (r.status === 401 || (!r.ok && r.error.error === "email_not_verified")) return null;
      return { error: r.ok ? { error: "unavailable" } : r.error };
    });
    meKept = { at: Date.now(), answer: answer };
    answer.then(function (u) { if (u && u.error && meKept && meKept.answer === answer) meKept = null; }, function () { meKept = null; });
    return answer;
  }

  // ---------------------------------------------------------------- IndexedDB: last synced values, kept copies
  var dbPromise = null;
  function cloudDb() {
    if (!dbPromise) {
      dbPromise = new Promise(function (ok, fail) {
        var req;
        try { req = indexedDB.open("pmc-cloud", 1); } catch (e) { fail(e); return; }
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains("base")) db.createObjectStore("base");
          if (!db.objectStoreNames.contains("kept")) db.createObjectStore("kept", { keyPath: "id", autoIncrement: true });
        };
        req.onsuccess = function () { ok(req.result); };
        req.onerror = function () { fail(req.error || new Error("IndexedDB unavailable")); };
      });
      dbPromise.catch(function () {});
    }
    return dbPromise;
  }
  function idb(storeName, mode, run) {
    return cloudDb().then(function (db) {
      return new Promise(function (ok, fail) {
        var tx = db.transaction(storeName, mode), req = run(tx.objectStore(storeName));
        tx.oncomplete = function () { ok(req ? req.result : undefined); };
        tx.onerror = tx.onabort = function () { fail(tx.error || new Error("IndexedDB failed")); };
      });
    });
  }
  function baseGet(key) {
    if (has(memBase, key)) return Promise.resolve(memBase[key]);
    return idb("base", "readonly", function (s) { return s.get(key); }).then(function (v) {
      return v && has(v, "value") ? v.value : undefined;
    }, function () { return undefined; });
  }
  function basePut(key, value) {
    memBase[key] = value;
    return idb("base", "readwrite", function (s) { return value === undefined ? s.delete(key) : s.put({ value: value }, key); }).then(function () {
      delete memBase[key];
    }, function () {});
  }
  function baseClear() {
    memBase = {};
    return idb("base", "readwrite", function (s) { return s.clear(); }).then(null, function () {});
  }
  function keptAdd(entry) {
    return idb("kept", "readwrite", function (s) { return s.add(entry); }).then(null, function () {
      entry.id = "m" + (++memKeptId);
      memKept.push(entry);
    });
  }
  function keptList() {
    return idb("kept", "readonly", function (s) { return s.getAll(); }).then(function (all) {
      return (all || []).concat(memKept);
    }, function () { return memKept.slice(); }).then(function (all) {
      return all.map(function (e) { return { id: e.id, key: e.key, at: e.at, spaceName: e.spaceName, paths: e.paths }; }).sort(function (a, b) { return b.at - a.at; });
    });
  }
  function keptGet(id) {
    var mem = memKept.filter(function (e) { return e.id === id; })[0];
    if (mem) return Promise.resolve(mem);
    return idb("kept", "readonly", function (s) { return s.get(id); });
  }
  function keptDrop(id) {
    memKept = memKept.filter(function (e) { return e.id !== id; });
    return idb("kept", "readwrite", function (s) { return s.delete(id); }).then(null, function () {});
  }

  // ---------------------------------------------------------------- the local values
  function bigName(k) {
    return localOf(k).slice(BIG_PREFIX.length);
  }
  // { present, value, text }: an LS key's stored string as it is; a big value as JSON
  function readLocal(k) {
    if (isBigKey(k)) {
      if (!window.PMCBigStore) return Promise.resolve({ present: false, value: undefined, text: "" });
      return window.PMCBigStore.load(bigName(k), null).then(function (v) {
        var present = v !== null && v !== undefined;
        return { present: present, value: present ? v : undefined, text: present ? JSON.stringify(v) : "" };
      }, function () { return { present: false, value: undefined, text: "", failed: true }; });
    }
    var s = lsGet(localOf(k));
    return Promise.resolve({ present: s !== null, value: s === null ? undefined : s, text: s === null ? "" : s });
  }
  var rawBigSet = null;
  // writes what came from the session (never seen as a local change)
  function writeLocal(k, value) {
    applying++;
    try {
      if (isBigKey(k)) {
        if (!window.PMCBigStore) return Promise.resolve();
        var setter = rawBigSet || window.PMCBigStore.set;
        return Promise.resolve(setter.call(window.PMCBigStore, bigName(k), value === undefined ? null : value)).then(function () { applying--; }, function (e) { applying--; throw e; });
      }
      if (value === undefined) lsRemove(localOf(k));
      else lsSet(localOf(k), value);
      applying--;
      return Promise.resolve();
    } catch (e) {
      applying--;
      return Promise.reject(e);
    }
  }
  function textOf(k, value) {
    if (value === undefined) return "";
    return isBigKey(k) ? JSON.stringify(value) : value;
  }

  // A value from the session, checked before anything uses it. LS keys hold JSON text: parsed, cleaned of
  // prototype keys, its shape checked by app.js (cfg.validate). Big values: cleaned and checked the same.
  // → { ok, value (as stored: a string for LS, the structure for big), parsed } or { ok: false }
  function vet(k, value) {
    try {
      if (value === undefined || value === null && isBigKey(k)) return { ok: true, value: undefined, parsed: undefined };
      var parsed;
      if (isBigKey(k)) parsed = value;
      else {
        if (typeof value !== "string") return { ok: false };
        parsed = JSON.parse(value);
      }
      var unsafe = hasUnsafeKeys(parsed);
      var cleaned = clean(parsed);
      if (cfg.validate && !cfg.validate(localOf(k), cleaned)) return { ok: false };
      if (isBigKey(k)) return { ok: true, value: cleaned, parsed: cleaned };
      return { ok: true, value: unsafe ? JSON.stringify(cleaned) : value, parsed: cleaned };
    } catch (e) {
      return { ok: false };
    }
  }
  function parseLocal(k, local) {
    if (!local.present) return undefined;
    if (isBigKey(k)) return local.value;
    try { return JSON.parse(local.value); } catch (e) { return local.value; }
  }

  // ---------------------------------------------------------------- the three-way merge
  var ID_FIELDS = ["ts", "id", "dateStr", "date"];
  function matches(path, patterns) {
    return (patterns || []).some(function (p) {
      if (p.length !== path.length) return false;
      for (var i = 0; i < p.length; i++) if (p[i] !== "*" && p[i] !== path[i]) return false;
      return true;
    });
  }
  // what identifies each item of these lists: "=" (plain values, each once), a field every item has
  // (ts, id, dateStr, date), or null (no identity - the list is one value)
  function listIdentity(lists) {
    var all = [];
    lists.forEach(function (l) { if (Array.isArray(l)) all.push(l); });
    var unique = function (l, f) {
      var seen = {};
      for (var i = 0; i < l.length; i++) {
        var id = itemId(l[i], f);
        if (id === null || seen[id]) return false;
        seen[id] = true;
      }
      return true;
    };
    var prim = all.every(function (l) { return l.every(function (x) { return x === null || typeof x !== "object"; }); });
    if (prim) return all.every(function (l) { return unique(l, "="); }) ? "=" : null;
    for (var j = 0; j < ID_FIELDS.length; j++) {
      var f = ID_FIELDS[j];
      if (all.every(function (l) { return unique(l, f); })) return f;
    }
    return null;
  }
  function itemId(x, f) {
    if (f === "=") return x !== null && typeof x === "object" ? null : "=" + JSON.stringify(x);
    if (!isPlain(x)) return null;
    var v = x[f];
    return typeof v === "string" || typeof v === "number" ? "#" + v : null;
  }
  function byId(list, f) {
    var map = Object.create(null);
    (Array.isArray(list) ? list : []).forEach(function (x) { map[itemId(x, f)] = x; });
    return map;
  }
  function merge3(base, local, server, opts) {
    // (hasBase: the last synced value is known - a counter missing from it was 0 then)
    var ctx = { opts: opts || {}, conflicts: [], hasBase: base !== undefined };
    var value = m3(base, local, server, [], ctx);
    // (on a copy: the merge shares parts of both sides, which stay as they came - and the sides with it, read only: app.js
    // puts the seating back from one of them when the merge left fewer than two players seated, C1.3)
    if (ctx.opts.after && value !== undefined) value = ctx.opts.after(JSON.parse(JSON.stringify(value)), { base: base, local: local, server: server });
    return { value: value, conflicts: ctx.conflicts };
  }
  function m3(base, local, server, path, ctx) {
    // A counter adds up both sides' changes - before anything else: two racks scored at once take a
    // count from 4 to 5 on each device, and that's 6, not 5. (Only against a known last synced value:
    // without one, the same number on both sides is taken as it is.)
    if (typeof local === "number" && typeof server === "number" && (typeof base === "number" || ctx.hasBase) && matches(path, ctx.opts.counters)) {
      var b = typeof base === "number" ? base : 0;
      return Math.max(0, b + (local - b) + (server - b));
    }
    if (deepEqual(local, server)) return local;
    if (deepEqual(local, base)) return server; // (only the session changed it)
    if (deepEqual(server, base)) return local; // (only this device changed it)
    // changed on both sides
    if (isPlain(local) && isPlain(server)) {
      var bo = isPlain(base) ? base : {}, out = {};
      var keys = uniq(Object.keys(server).concat(Object.keys(local)));
      keys.forEach(function (k) {
        if (UNSAFE_KEYS[k]) return;
        var v = m3(has(bo, k) ? bo[k] : undefined, has(local, k) ? local[k] : undefined, has(server, k) ? server[k] : undefined, path.concat(k), ctx);
        if (v !== undefined) out[k] = v;
      });
      return out;
    }
    if (Array.isArray(local) && Array.isArray(server)) {
      var f = listIdentity([base, local, server]);
      if (f) return mergeLists(Array.isArray(base) ? base : [], local, server, f, path, ctx);
    }
    if (!matches(path, ctx.opts.derived)) ctx.conflicts.push(path.join("."));
    return server;
  }
  function mergeLists(base, local, server, f, path, ctx) {
    var b = byId(base, f), l = byId(local, f), s = byId(server, f), out = [];
    server.forEach(function (item) {
      var id = itemId(item, f);
      if (has(l, id)) out.push(m3(has(b, id) ? b[id] : undefined, l[id], item, path.concat(id), ctx));
      else if (has(b, id) && deepEqual(item, b[id])) return; // (removed here, untouched there: removed)
      else {
        // (added there - or removed here but changed there: the change is kept)
        if (has(b, id) && !matches(path.concat(id), ctx.opts.derived)) ctx.conflicts.push(path.concat(id).join("."));
        out.push(item);
      }
    });
    local.forEach(function (item) {
      var id = itemId(item, f);
      if (has(s, id)) return;
      if (has(b, id) && deepEqual(item, b[id])) return; // (removed there, untouched here: removed)
      out.push(item); // (added here - or changed here while removed there: kept)
    });
    if (f === "ts" && out.length > 1) {
      var desc = server.length > 1 ? String(server[0].ts) >= String(server[server.length - 1].ts) : local.length > 1 ? String(local[0].ts) >= String(local[local.length - 1].ts) : true;
      out.sort(function (x, y) {
        var a = String(x.ts), c = String(y.ts);
        return desc ? (a < c ? 1 : a > c ? -1 : 0) : (a < c ? -1 : a > c ? 1 : 0);
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- hooks: the app's saves
  function online() {
    return rec.mode === "online" && !!rec.space;
  }
  function readOnly() {
    return online() && rec.space.role === "player" && !rec.space.siteManager;
  }
  // 🔒 The managers-only documents (contacts, Recover Data copies): an admin's device - the owner's, a
  // manager's, a super manager's - reads and writes them. A 🎱 game starter's (2026-12-08: "game starters can start
  // games") writes the rest of the Club as an admin's does, and never these: as on a player's device, they're left
  // empty here (the server neither sends nor takes them).
  function privateOk() {
    return online() && (rec.space.role === "owner" || rec.space.role === "manager" || !!rec.space.siteManager);
  }
  function isPrivateDoc(k) {
    return typeof k === "string" && k.indexOf(PRIVATE_PREFIX) === 0;
  }
  // a document this device may not change: every one on a player's device (put back at once - "view only"). A game
  // starter's device changes the rest of its documents here, only never sends them (keptHere)
  // - and 🎱 the board of a table this device only watches (another device scores it: rec.watch)
  function locked(k) {
    return readOnly() || (online() && rec.watch === true && typeof k === "string" && isBoardDoc(k));
  }
  // 🎱 What a game starter's device sends (2026-12-09, the signed-in night test: a game starter overwrote the Club's
  // shared stats, ratings and history): the board's state and the days players were added - all the server takes from
  // them (accounts/src/space-store.ts STARTER_DOC_KEYS). Every other document - the managers-only ones too - stays on
  // the device as the app saves it: never sent (no 403s to loop on), never refused (no "admins only" notice), and the
  // Club's own value comes over it whenever the Club's changes.
  var STARTER_DOCS = { "poolMasterCounter.state.v2": true, "poolMasterCounter.playerAdded.v1": true };
  function starterOnly() {
    return online() && rec.space.role === "starter" && !rec.space.siteManager;
  }
  function keptHere(k) {
    // (🎱 a table's board, Table 2's on, is the scoreboard's too)
    return starterOnly() && STARTER_DOCS[k] !== true && !BOARD_DOC_RE.test(k);
  }
  function watching() {
    return started && online() && rec.phase !== "downloading";
  }
  var blockedKeys = [], blockTimer = null, blockedAt = Object.create(null);
  function blocked(keys) {
    stats.blocked++;
    blockedKeys = blockedKeys.concat(keys);
    if (blockTimer) return;
    blockTimer = setTimeout(function () {
      var now = Date.now();
      // (the screen back to what's stored - the session's. Not again within 1.5 s for the same key: a screen
      // that saves as it's drawn - the Contact Sheet giving a name its local id, on a player's device that
      // has no contacts - would otherwise be refused, redrawn and refused again, forever. Its in-memory copy
      // then stays as drawn; nothing of it is stored or sent.)
      var ks = uniq(blockedKeys).filter(function (k) { return !(now - (blockedAt[k] || 0) < 1500); });
      ks.forEach(function (k) { blockedAt[k] = now; });
      blockedKeys = [];
      blockTimer = null;
      reloadApp(ks);
      // (🎱 the board of a table another device scores: app.js asks "Take over from Gus?")
      if (now - lastInputAt < 3000 && cfg.onNotice) cfg.onNotice(readOnly() ? "viewOnly" : ks.some(isBoardDoc) ? "watching" : "adminsOnly");
    }, 0);
  }
  function installHooks() {
    if (hooked || !hasStorage) return;
    hooked = true;
    Storage.prototype.setItem = function (k, v) {
      if (this !== LS || !watching() || applying) return rawSetItem.call(this, k, v);
      k = String(k);
      if (k === GEN_KEY) {
        if (readOnly()) { blocked(bigDocKeys()); return; }
        rawSetItem.call(this, k, v);
        localWrite(bigDocKeys().filter(function (bk) { return !locked(bk); }));
        return;
      }
      var dk = docOf(k);
      if (!isSyncedKey(dk)) return rawSetItem.call(this, k, v);
      if (locked(dk)) {
        // (the same as what's stored - nothing to refuse, nothing to put back)
        if (lsGet(k) !== String(v)) blocked([dk]);
        return;
      }
      rawSetItem.call(this, k, v);
      localWrite([dk]);
    };
    Storage.prototype.removeItem = function (k) {
      if (this !== LS || !watching() || applying) return rawRemoveItem.call(this, k);
      k = String(k);
      if (k === RECORD_KEY) {
        // (this device's record wiped - ⚠️ Reset everything takes every poolMasterCounter.* key: the
        // device leaves the session, and none of what's being wiped here goes up as deletions)
        rawRemoveItem.call(this, k);
        forget();
        return;
      }
      var dk = docOf(k);
      if (!isSyncedKey(dk)) return rawRemoveItem.call(this, k);
      if (locked(dk)) { blocked([dk]); return; }
      rawRemoveItem.call(this, k);
      localWrite([dk]);
    };
    var rawClear = Storage.prototype.clear;
    Storage.prototype.clear = function () {
      if (this === LS && watching() && !applying) forget();
      return rawClear.call(this);
    };
    hookBigStore();
  }
  // The device back to "on this device" without saving anything (its storage is being emptied).
  function forget() {
    stopSync();
    rec = freshRecord();
    started = false;
    blockedKeys = [];
    setState("off", null);
  }
  function hookBigStore() {
    var store = window.PMCBigStore;
    if (!store || rawBigSet) return;
    rawBigSet = store.set;
    store.set = function (name, value, g) {
      var p = rawBigSet.call(store, name, value, g);
      if (!watching() || applying || !bigNameSet[name]) return p;
      var current = g === undefined || g === null || String(g) === store.gen();
      if (!current) return p; // (an import's new generation: counted once it's switched to - GEN_KEY)
      var k = docOf(BIG_PREFIX + name);
      return Promise.resolve(p).then(function (r) {
        if (locked(k)) {
          // (a player's device: back to the session's value)
          baseGet(k).then(function (b) { if (b !== undefined) writeLocal(k, b).then(function () { blocked([k]); }); });
        } else localWrite([k]);
        return r;
      });
    };
  }
  function localWrite(keys) {
    keys.forEach(function (k) { stamps[k] = (stamps[k] || 0) + 1; });
    if (!leader) {
      // (another tab syncs: it hears this - the "storage" event for localStorage, this for the rest)
      post({ t: "dirty", keys: keys });
      return;
    }
    addPending(keys);
    schedule(PUSH_DELAY_MS);
    emit();
  }
  function addPending(keys) {
    var before = rec.pending.length;
    // (🎱 a game starter's device: only the board's two documents ever wait to go up - keptHere)
    rec.pending = uniq(rec.pending.concat(keys.filter(function (k) { return isSyncedKey(k) && !keptHere(k); })));
    if (rec.pending.length !== before) saveRecord();
  }

  // ---------------------------------------------------------------- tabs
  function post(msg) {
    try { if (channel) channel.postMessage(msg); } catch (e) {}
  }
  function listenTabs() {
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel("pmc-cloud");
        channel.onmessage = function (e) {
          var m = e.data;
          if (!isPlain(m) || !Array.isArray(m.keys) && m.t !== "status") return;
          if (m.t === "dirty" && leader) {
            var ks = m.keys.filter(isSyncedKey);
            addPending(ks);
            schedule(PUSH_DELAY_MS);
            reloadApp(ks);
          } else if (m.t === "applied" && !leader) {
            reloadApp(m.keys.filter(isSyncedKey));
          } else if (m.t === "status" && !leader && isPlain(m.state)) {
            state = { phase: String(m.state.phase || ""), code: m.state.code ? String(m.state.code) : null, progress: typeof m.state.progress === "number" ? m.state.progress : null };
            emit(true);
          }
        };
      }
    } catch (e) { channel = null; }
    window.addEventListener("storage", function (e) {
      if (e.storageArea !== LS) return;
      if (e.key === RECORD_KEY) {
        var was = rec, now = loadRecord();
        var moved = was.mode !== now.mode || (was.space && was.space.id) !== (now.space && now.space.id);
        if (moved) {
          if (cfg.onElsewhere) cfg.onElsewhere();
          return;
        }
        if (!leader) { rec = now; emit(); }
        return;
      }
      if (!started || !online() || e.key === null) return;
      if (isSyncedKey(docOf(e.key)) || e.key === GEN_KEY) {
        var keys = e.key === GEN_KEY ? bigDocKeys() : [docOf(e.key)];
        // (another tab saved, or the syncing tab took in the session's change: this tab's copy follows)
        reloadApp(keys);
        if (leader && !readOnly()) {
          addPending(keys.filter(function (lk) { return !locked(lk); }));
          schedule(PUSH_DELAY_MS);
        }
      }
    });
  }
  // One tab per device syncs: the one holding the Web Lock (or, without Web Locks, a lease renewed in
  // localStorage every 4 s and taken over after 12 s of silence).
  // → a promise, kept once this tab syncs
  var seeking = false, leaderWaiters = [];
  function seekLeadership() {
    return new Promise(function (resolve) {
      if (leader) { resolve(true); return; }
      leaderWaiters.push(resolve);
      if (seeking) return;
      seeking = true;
      if (navigator.locks && navigator.locks.request) {
        navigator.locks.request("pmc-cloud-sync", function () {
          seeking = false;
          if (!online()) return null;
          return new Promise(function (release) {
            releaseLock = release;
            becomeLeader();
          });
        }).catch(function () { seeking = false; });
        return;
      }
      var renew = function () {
        var now = Date.now(), cur = null;
        try { cur = JSON.parse(lsGet(LEASE_KEY) || "null"); } catch (e) { cur = null; }
        if (!online()) return;
        if (!cur || cur.id === tabId || now - (cur.at || 0) > 12000) {
          try { lsSet(LEASE_KEY, JSON.stringify({ id: tabId, at: now })); } catch (e) {}
          if (!leader) { seeking = false; becomeLeader(); }
        } else if (leader && cur.id !== tabId) {
          leader = false;
        }
      };
      renew();
      leaseTimer = setInterval(renew, 4000);
    });
  }
  function becomeLeader() {
    leader = true;
    // (the record as the last syncing tab left it - unless this tab is busy with it: an upload)
    if (!busy) rec = loadRecord();
    var waiters = leaderWaiters;
    leaderWaiters = [];
    waiters.forEach(function (w) { w(true); });
    if (!online()) { dropLeadership(); return; }
    // (what changed while no tab was syncing - another tab, a crash, the camera page)
    scanAll().then(function () { schedule(0); });
  }
  function dropLeadership() {
    leader = false;
    seeking = false;
    if (releaseLock) { releaseLock(); releaseLock = null; }
    if (leaseTimer) { clearInterval(leaseTimer); leaseTimer = null; }
    clearTimeout(timer);
    timer = null;
  }

  // ---------------------------------------------------------------- status
  function status() {
    var s = { mode: online() ? "online" : "local", phase: state.phase, code: state.code, progress: state.progress, pending: rec.pending.length,
      readOnly: readOnly(), privateOk: privateOk(), space: rec.space ? { id: rec.space.id, name: rec.space.name, role: rec.space.role, siteManager: rec.space.siteManager, serial: rec.space.serial || null, ratingsMode: rec.space.ratingsMode || null } : null,
      uploading: rec.phase === "uploading", unseen: rec.unseen, lastSyncAt: rec.lastSyncAt, leader: leader };
    return s;
  }
  function setState(phase, code, progress) {
    state = { phase: phase, code: code || null, progress: typeof progress === "number" ? progress : null };
    emit();
  }
  function emit(fromOtherTab) {
    if (leader && !fromOtherTab) post({ t: "status", state: state });
    if (cfg && cfg.onStatus) cfg.onStatus(status());
  }

  // ---------------------------------------------------------------- the loop
  function schedule(ms) {
    if (!leader || !online()) return;
    var at = Date.now() + ms;
    if (timer && timerAt <= at) return;
    clearTimeout(timer);
    timerAt = at;
    timer = setTimeout(tick, ms);
  }
  function nextPoll() {
    return document.visibilityState === "hidden" ? HIDDEN_POLL_MS : POLL_MS;
  }
  function tick() {
    timer = null;
    if (!leader || !online()) return;
    if (busy) { schedule(500); return; }
    busy = true;
    var work;
    if (rec.phase === "uploading") work = uploadAll(null);
    else {
      work = refreshRole().then(function () {
        return pull(false);
      }).then(function (pulled) {
        return push(0).then(function (pushed) {
          // (🔒 an earlier session's documents moved, once - after this device's own changes went up)
          return migrate().then(function () { return pulled !== "later" && pushed !== "later"; });
        });
      });
    }
    work.then(function (done) {
      busy = false;
      failures = 0;
      rec.lastSyncAt = Date.now();
      setState(rec.pending.length || done === false ? "syncing" : "synced", null);
      schedule(done === false ? 1500 : rec.pending.length ? PUSH_DELAY_MS : nextPoll());
    }, function (e) {
      busy = false;
      handleError(e);
    });
  }
  function handleError(e) {
    var status = e && typeof e.status === "number" ? e.status : -1;
    var code = (e && e.code) || "error";
    failures++;
    var backoff = Math.min(MAX_BACKOFF_MS, 2000 * Math.pow(2, Math.min(failures - 1, 5)));
    if (status === 0) {
      setState("offline", "network");
    } else if (status === 401 || code === "email_not_verified") {
      setState("signedOut", code);
      backoff = Math.max(backoff, 15000);
    } else if (status === 404 && code === "not_found") {
      // (the session was deleted, or this account isn't in it any more - the backend's own answer, not a
      // page missing on a site without it)
      gone();
      return;
    } else if (status === 403 && code === "forbidden") {
      lastRoleCheck = 0;
      setState("syncing", code);
      backoff = 1000;
    } else if (status === 429) {
      setState("syncing", code);
      backoff = Math.max(1000, ((e && e.retryAfter) || 30) * 1000);
    } else if (status === 503) {
      setState("syncing", code);
      backoff = 1000;
    } else if (code === "quota_exceeded" || code === "storage_full" || code === "limit_reached" || code === "payload_too_large") {
      setState("error", code);
      if (cfg.onNotice && failures === 1) cfg.onNotice("full", { code: code });
      backoff = MAX_BACKOFF_MS;
    } else {
      setState("error", code);
      if (e && !e.status) console.warn("Online sync:", e);
    }
    schedule(backoff);
  }
  function gone() {
    var name = rec.space ? rec.space.name : "";
    stopSync();
    rec.mode = "local";
    rec.pending = [];
    saveRecord();
    setState("off", null);
    if (cfg.onNotice) cfg.onNotice("gone", { name: name });
  }
  function stopSync() {
    dropLeadership();
    busy = false;
  }

  // The role this account has now (a manager made a player, or the other way round)
  function refreshRole() {
    if (Date.now() - lastRoleCheck < ROLE_CHECK_MS) return Promise.resolve();
    lastRoleCheck = Date.now();
    return call("GET", spacePath("")).then(function (d) {
      var sp = d.space;
      if (!isPlain(sp)) return;
      var role = ["owner", "manager", "starter", "player"].indexOf(sp.role) !== -1 ? sp.role : null;
      var siteManager = sp.siteManager === true;
      if (!role && !siteManager) throw apiError(404, { error: "not_found" });
      var wasReadOnly = readOnly(), wasPrivate = privateOk();
      rec.space.role = role || "manager";
      rec.space.siteManager = siteManager;
      if (typeof sp.name === "string") rec.space.name = sp.name.slice(0, 120);
      if (serialOf(sp.serial)) rec.space.serial = sp.serial;
      // (⏳ a Club waiting for a super manager's approval: its games don't count for ratings yet - the board says "N
      // games here, not counted yet", B4 of the signed-in night test, 2026-12-09)
      rec.space.ratingsMode = ["counted", "pending", "excluded"].indexOf(sp.ratingsMode) !== -1 ? sp.ratingsMode : null;
      saveRecord();
      if (!wasReadOnly && readOnly()) return becameReadOnly();
      // (🎱 an admin made a game starter: the managers-only documents leave; a player or a game starter made an
      // admin: they're fetched - a player made a game starter has nothing to fetch)
      if (wasPrivate && !privateOk()) return lostPrivate();
      if (!wasPrivate && privateOk()) return becameManager();
      emit();
    });
  }
  // A manager made a player: unsent changes can't go up any more - each is kept as a copy (☁️), and the
  // screen goes back to the session's values. 🔒 The managers-only documents leave this device (a player
  // doesn't read them, and the server won't send their changes any more).
  function becameReadOnly() {
    var keys = rec.pending.slice();
    rec.pending = [];
    saveRecord();
    return Promise.all(keys.map(function (k) {
      return readLocal(k).then(function (local) {
        if (local.present) keepCopy(k, local.text, ["(role)"]);
        return baseGet(k).then(function (b) { return writeLocal(k, b); });
      });
    })).then(dropPrivateHere).then(function (dropped) {
      reloadApp(keys.concat(dropped));
      if (cfg.onNotice) cfg.onNotice("viewOnlyNow", { kept: keys.length });
      emit();
    });
  }
  // 🎱 A manager made a game starter: their unsent changes to the managers-only documents - and, since 2026-12-09, to
  // every document but the board's two (keptHere) - are kept as copies (☁️), and the managers-only documents leave this
  // device (the server won't send or take them any more); the board goes on syncing.
  function lostPrivate() {
    var keys = rec.pending.filter(function (k) { return isPrivateDoc(k) || keptHere(k); });
    rec.pending = rec.pending.filter(function (k) { return keys.indexOf(k) === -1; });
    saveRecord();
    return Promise.all(keys.map(function (k) {
      return readLocal(k).then(function (local) { if (local.present) keepCopy(k, local.text, ["(role)"]); });
    })).then(dropPrivateHere).then(function (dropped) {
      reloadApp(keys.concat(dropped));
      emit();
    });
  }
  // 🔒 A player made a manager: the managers-only documents, which this device's cursor went past while it
  // couldn't read them, are fetched now - over what a player's device had under those keys (what the app works
  // out at start, each name's local id: never sent, so nothing of a player's device goes into them).
  function becameManager() {
    return dropPrivateHere().then(function () {
      var keys = docKeys().filter(function (k) { return k.indexOf(PRIVATE_PREFIX) === 0; });
      if (!keys.length) return;
      return call("POST", spacePath("/docs/get"), { keys: keys }).then(function (d) {
        var got = (Array.isArray(d.docs) ? d.docs : []).filter(function (doc) { return isPlain(doc) && keys.indexOf(doc.key) !== -1 && typeof doc.version === "number"; });
        var changed = [];
        return got.reduce(function (p, doc) {
          return p.then(function () {
            return wholeOrBad(doc, null).then(function (remote) {
              return takeRemote(doc.key, doc.version, remote).then(function (did) { if (did) changed.push(doc.key); });
            });
          });
        }, Promise.resolve()).then(function () {
          saveRecord();
          reloadApp(changed);
          post({ t: "applied", keys: changed });
          emit();
        });
      });
    });
  }
  // what's under the managers-only keys here, gone - with what the record knew of them
  function dropPrivateHere() {
    var keys = docKeys().filter(function (k) { return k.indexOf(PRIVATE_PREFIX) === 0; }), dropped = [];
    return keys.reduce(function (p, k) {
      return p.then(function () {
        delete rec.versions[k];
        delete rec.hashes[k];
        delete rec.sent[k];
        Object.keys(rec.versions).forEach(function (pk) { var m = PART_RE.exec(pk); if (m && m[1] === k) delete rec.versions[pk]; });
        rec.pending = rec.pending.filter(function (x) { return x !== k; });
        return basePut(k, undefined).then(function () { return readLocal(k); }).then(function (local) {
          if (!local.present) return;
          return writeLocal(k, undefined).then(function () { dropped.push(k); });
        });
      });
    }, Promise.resolve()).then(function () {
      saveRecord();
      return dropped;
    });
  }

  // ---------------------------------------------------------------- pull
  // every change since the cursor (or everything, from 0), all pages
  function fetchChanges(since) {
    var docs = [], seq = since;
    var page = function (from) {
      return call("GET", spacePath("/docs/changes?since=" + from + "&limit=500&values=1")).then(function (d) {
        if (d.resync === true) return { resync: true };
        (Array.isArray(d.docs) ? d.docs : []).forEach(function (doc) { if (isPlain(doc) && typeof doc.key === "string") docs.push(doc); });
        seq = typeof d.next === "number" ? d.next : seq;
        if (d.more === true && typeof d.next === "number" && d.next > from) return page(d.next);
        return { docs: docs, next: seq };
      });
    };
    return page(since);
  }
  function pull(fromZero) {
    var quiet = rescueMode || readOnly() || !cfg.quiet || cfg.quiet();
    if (!quiet) return Promise.resolve("later");
    return fetchChanges(fromZero ? 0 : rec.cursor).then(function (r) {
      if (r.resync) return pull(true);
      return applyDocs(r.docs, r.next, !!fromZero);
    });
  }
  // the newest of each key (a key written again between two pages comes back twice)
  function newest(docs) {
    var best = Object.create(null);
    docs.forEach(function (d) {
      if (typeof d.version !== "number") return;
      if (!best[d.key] || best[d.key].version < d.version) best[d.key] = d;
    });
    return best;
  }
  // a big value's parts back into one value - from the ones already here, else asked for
  function assemble(key, manifest, stash) {
    var m = manifest.$pmcParts;
    if (!isPlain(m) || m.v !== 1 || typeof m.gen !== "string" || !GEN_RE.test(m.gen) || typeof m.count !== "number" || m.count < 1 || m.count > 2000 || Math.floor(m.count) !== m.count || typeof m.length !== "number") {
      return Promise.reject(apiError(-1, { error: "bad_parts" }));
    }
    var keys = [], i;
    for (i = 0; i < m.count; i++) keys.push(key + ":part:" + m.gen + ":" + i);
    var got = Object.create(null);
    keys.forEach(function (k) { if (stash && typeof stash[k] === "string") got[k] = stash[k]; });
    var missing = keys.filter(function (k) { return !has(got, k); });
    var fetchSome = function (list) {
      if (!list.length) return Promise.resolve();
      return call("POST", spacePath("/docs/get"), { keys: list.slice(0, 100) }).then(function (d) {
        var gone = false;
        (Array.isArray(d.docs) ? d.docs : []).forEach(function (doc) {
          if (!isPlain(doc) || keys.indexOf(doc.key) === -1) return;
          if (doc.deleted || typeof doc.value !== "string") gone = true;
          else {
            got[doc.key] = doc.value;
            // (known, so the next write of this value deletes them)
            if (typeof doc.version === "number") rec.versions[doc.key] = doc.version;
          }
        });
        // (a part deleted or never there: a writer replaced this value meanwhile - read again next time)
        if (gone || (Array.isArray(d.missing) && d.missing.some(function (k) { return list.indexOf(k) !== -1; }))) throw apiError(-1, { error: "parts_missing" });
        var omitted = Array.isArray(d.omitted) ? d.omitted.filter(function (k) { return list.indexOf(k) !== -1; }) : [];
        return fetchSome(list.slice(100).concat(omitted).filter(function (k) { return !has(got, k); }));
      });
    };
    return fetchSome(missing).then(function () {
      if (keys.some(function (k) { return !has(got, k); })) throw apiError(-1, { error: "parts_missing" });
      var text = keys.map(function (k) { return got[k]; }).join("");
      if (text.length !== m.length) throw apiError(-1, { error: "parts_length" });
      try { return JSON.parse(text); } catch (e) { throw apiError(-1, { error: "bad_parts" }); }
    });
  }
  function isManifest(v) {
    return isPlain(v) && isPlain(v.$pmcParts) && Object.keys(v).length === 1;
  }
  // a document's value, whole: parts joined, an omitted value fetched
  function wholeValue(doc, stash) {
    if (doc.deleted) return Promise.resolve(undefined);
    var start = doc.valueOmitted ? call("POST", spacePath("/docs/get"), { keys: [doc.key] }).then(function (d) {
      var got = (Array.isArray(d.docs) ? d.docs : []).filter(function (x) { return isPlain(x) && x.key === doc.key; })[0];
      if (!got) throw apiError(-1, { error: "missing" });
      doc.version = got.version;
      return got.deleted ? undefined : got.value;
    }) : Promise.resolve(doc.value);
    return start.then(function (v) {
      if (isManifest(v)) return assemble(doc.key, v, stash);
      return v;
    });
  }
  // A document's value whole - or BAD when it can't be had (a part manifest that can't be right, or parts
  // that aren't there). Parts missing are read once more: a writer replacing the value meanwhile has a
  // newer manifest by now; the same manifest with its parts still missing is broken for good (another
  // manager's device wrote a generation nobody wrote the parts of) - left out like any value this app can't
  // use, instead of stopping every later change from coming in (security review 2026-12-06).
  function wholeOrBad(doc, stash) {
    var sorted = function (e) {
      if (e && e.status === -1) return BAD;
      throw e;
    };
    return wholeValue(doc, stash).then(null, function (e) {
      if (!(e && e.status === -1 && e.code === "parts_missing")) return sorted(e);
      return call("POST", spacePath("/docs/get"), { keys: [doc.key] }).then(function (d) {
        var again = (Array.isArray(d.docs) ? d.docs : []).filter(function (x) { return isPlain(x) && x.key === doc.key && typeof x.version === "number"; })[0];
        if (!again || again.version <= (doc.version || 0)) return BAD;
        doc.version = again.version;
        doc.deleted = again.deleted === true;
        doc.value = again.value;
        doc.valueOmitted = again.valueOmitted === true;
        return wholeValue(doc, null).then(null, sorted);
      });
    });
  }
  function applyDocs(docs, next, everything) {
    var best = newest(docs), stash = Object.create(null), changed = [];
    Object.keys(best).forEach(function (k) {
      var d = best[k];
      if (!PART_RE.test(k)) return;
      if (d.deleted) delete rec.versions[k];
      else {
        rec.versions[k] = d.version;
        if (typeof d.value === "string") stash[k] = d.value;
      }
    });
    var keys = Object.keys(best).filter(function (k) {
      if (!isSyncedKey(k)) return false;
      return everything || best[k].version > (rec.versions[k] || 0);
    });
    var chain = Promise.resolve();
    keys.forEach(function (k) {
      chain = chain.then(function () {
        // (parts that don't add up: left out, like any value this app can't use - see wholeOrBad)
        return wholeOrBad(best[k], stash).then(function (remote) {
          return takeRemote(k, best[k].version, remote).then(function (did) { if (did) changed.push(k); });
        });
      });
    });
    return chain.then(function () {
      if (!everything) return;
      // (read again from the start: what's here and no longer there was deleted meanwhile)
      return docKeys().filter(function (k) { return !best[k]; }).reduce(function (p, k) {
        return p.then(function () {
          return readLocal(k).then(function (local) {
            if (!local.present) { delete rec.versions[k]; delete rec.hashes[k]; return; }
            return takeRemote(k, 0, undefined).then(function (did) { if (did) changed.push(k); });
          });
        });
      }, Promise.resolve());
    }).then(function () {
      if (typeof next === "number") rec.cursor = next;
      stats.pulls++;
      stats.applied += changed.length;
      saveRecord();
      if (changed.length) {
        reloadApp(changed);
        post({ t: "applied", keys: changed });
        // (🛟 the app didn't come up on the data it had: the session's change may be the fix - open again)
        if (rescueMode) setTimeout(function () { location.reload(); }, 400);
      }
      emit();
    });
  }
  // One key from the session: kept as it is here when it's unchanged here; merged when this device has
  // changes not sent yet. True when the value here changed.
  var BAD = { bad: true }; // (a value that couldn't be read whole: its parts don't add up)
  function takeRemote(k, version, rawRemote) {
    var v = rawRemote === BAD ? { ok: false } : vet(k, rawRemote);
    if (!v.ok) {
      // (not a shape this app can use: never loaded here; a manager's device sends its own over it)
      console.warn("Online sync: left out a value that isn't what this app expects (" + k + ").");
      var badText = rawRemote === BAD ? "bad:" + version : rawRemote === undefined ? "" : isBigKey(k) ? JSON.stringify(rawRemote) : String(rawRemote);
      rec.versions[k] = version;
      rec.hashes[k] = hash(badText);
      delete rec.sent[k];
      return Promise.resolve(false);
    }
    var remoteText = textOf(k, v.value);
    var remoteHash = v.value === undefined ? "" : hash(remoteText);
    return readLocal(k).then(function (local) {
      if (has(rec.sent, k)) {
        // (any of the values sent and not answered yet: the one that landed may be older than the last sent -
        // a write refused as a conflict with this device's own lost-answer write)
        var own = String(rec.sent[k]).split(" ").indexOf(remoteHash) !== -1;
        delete rec.sent[k];
        if (own) {
          // (this device's own write, landed - its answer was lost on the way back: the session holds exactly
          // what was sent, so nothing to merge; what changed here since goes up on top of it)
          rec.versions[k] = version;
          rec.hashes[k] = remoteHash;
          var sameHere = (local.present ? hash(local.text) : "") === remoteHash;
          if (sameHere) rec.pending = rec.pending.filter(function (x) { return x !== k; });
          else if (!locked(k)) addPending([k]);
          return basePut(k, v.parsed).then(function () { return false; });
        }
      }
      // (changed here since it was last synced? a key never synced counts as changed when it's here)
      var localHash = local.present ? hash(local.text) : "";
      var synced = has(rec.hashes, k) ? rec.hashes[k] : null;
      // (🎱 a game starter's device: what it keeps here is never "changed here" - the Club's value comes over it)
      var dirty = !locked(k) && !keptHere(k) && (synced === null ? local.present : localHash !== synced);
      if (!dirty || local.failed) {
        if (local.text === remoteText && local.present === (v.value !== undefined)) {
          rec.versions[k] = version;
          rec.hashes[k] = hash(remoteText);
          return basePut(k, v.parsed).then(function () { return false; });
        }
        return writeLocal(k, v.value).then(function () {
          rec.versions[k] = version;
          rec.hashes[k] = hash(remoteText);
          rec.pending = rec.pending.filter(function (x) { return x !== k; });
          return basePut(k, v.parsed).then(function () { return true; });
        });
      }
      return resolveConflict(k, version, v, local).then(function () { return true; });
    });
  }
  // Changed here and there: merged (see the top of this file). The merged value is this device's now,
  // based on the session's version - it goes up with the next push.
  function resolveConflict(k, version, v, local) {
    return baseGet(k).then(function (base) {
      var mine = parseLocal(k, local);
      var theirs = v.parsed;
      var opts = (cfg.merge && cfg.merge[localOf(k)]) || {};
      var result;
      if (deepEqual(mine, theirs)) result = { value: theirs, conflicts: [] };
      else result = merge3(base, mine, theirs, opts);
      var merged = result.value;
      // (as it's kept: one side's own text byte for byte when that side won whole, else the merge as JSON)
      var mergedStored;
      if (merged === undefined) mergedStored = undefined;
      else if (isBigKey(k)) mergedStored = merged;
      else if (merged === theirs) mergedStored = v.value;
      else if (merged === mine && local.present) mergedStored = local.value;
      else mergedStored = JSON.stringify(merged);
      stats.merges++;
      if (result.conflicts.length) stats.keptFields += result.conflicts.length;
      var remoteText = textOf(k, v.value);
      var keepIt = result.conflicts.length && !opts.quiet && local.present;
      return (keepIt ? keepCopy(k, local.text, result.conflicts) : Promise.resolve()).then(function () {
        return writeLocal(k, mergedStored);
      }).then(function () {
        rec.versions[k] = version;
        rec.hashes[k] = hash(remoteText);
        var same = textOf(k, mergedStored) === remoteText;
        if (same) rec.pending = rec.pending.filter(function (x) { return x !== k; });
        else addPending([k]);
        return basePut(k, theirs);
      });
    });
  }
  function keepCopy(k, text, paths) {
    rec.unseen = (rec.unseen || 0) + 1;
    saveRecord();
    if (cfg.onNotice) cfg.onNotice("conflict", { key: k });
    return keptAdd({ key: localOf(k), at: Date.now(), spaceName: rec.space ? rec.space.name : "", paths: (paths || []).slice(0, 20), text: text });
  }

  // ---------------------------------------------------------------- push
  // Everything to send for one key: one op - or its parts, then the manifest - plus the old parts to delete.
  function opsFor(k, local) {
    var base = rec.versions[k] || 0;
    var oldParts = Object.keys(rec.versions).filter(function (pk) {
      var m = PART_RE.exec(pk);
      return m && m[1] === k;
    }).map(function (pk) { return { key: pk, baseVersion: rec.versions[pk], delete: true }; });
    if (!local.present) {
      if (!base) return { ops: [], parts: [], deletes: oldParts, bytes: 0 };
      return { ops: [{ key: k, baseVersion: base, delete: true }], parts: [], deletes: oldParts, bytes: 64 };
    }
    var value = local.value;
    var text = JSON.stringify(value);
    var bytes = utf8Length(text);
    if (bytes <= MAX_DOC_BYTES) return { ops: [{ key: k, baseVersion: base, value: value }], parts: [], deletes: oldParts, bytes: bytes + k.length + 64 };
    var gen = newGen(), parts = [], i = 0, at = 0;
    while (at < text.length) {
      var end = Math.min(text.length, at + PART_CHARS);
      var c = text.charCodeAt(end - 1);
      if (end < text.length && c >= 0xd800 && c <= 0xdbff) end--; // (never between a surrogate pair's halves)
      parts.push({ key: k + ":part:" + gen + ":" + i, baseVersion: 0, value: text.slice(at, end) });
      at = end;
      i++;
    }
    // (each part goes as a JSON string: its quotes escaped - counted as they'll be sent)
    var sent = utf8Length(JSON.stringify(text));
    return { ops: [{ key: k, baseVersion: base, value: { $pmcParts: { v: 1, gen: gen, count: parts.length, length: text.length } } }], parts: parts, deletes: oldParts, bytes: sent + parts.length * 300 };
  }
  // the units, packed into batches of at most 100 ops and ~6 MB; a unit too big for one batch goes alone:
  // its parts first, then its manifest with the old parts' deletions
  function batchesOf(units) {
    var batches = [], cur = { ops: [], bytes: 0, units: [] };
    var flush = function () { if (cur.ops.length) batches.push(cur); cur = { ops: [], bytes: 0, units: [] }; };
    units.forEach(function (u) {
      var all = u.parts.concat(u.ops, u.deletes);
      if (all.length <= BATCH_OPS && u.bytes <= BATCH_BYTES) {
        if (cur.ops.length + all.length > BATCH_OPS || cur.bytes + u.bytes > BATCH_BYTES) flush();
        cur.ops = cur.ops.concat(all);
        cur.bytes += u.bytes;
        cur.units.push(u);
        return;
      }
      flush();
      var partBatch = { ops: [], bytes: 0, units: [] };
      u.parts.forEach(function (p) {
        var b = utf8Length(JSON.stringify(p.value)) + 300;
        if (partBatch.ops.length >= BATCH_OPS || partBatch.bytes + b > BATCH_BYTES) { batches.push(partBatch); partBatch = { ops: [], bytes: 0, units: [] }; }
        partBatch.ops.push(p);
        partBatch.bytes += b;
      });
      if (partBatch.ops.length) batches.push(partBatch);
      var tail = u.ops.concat(u.deletes), first = true;
      while (tail.length) {
        batches.push({ ops: tail.slice(0, BATCH_OPS), bytes: 1000, units: first ? [u] : [] });
        tail = tail.slice(BATCH_OPS);
        first = false;
      }
    });
    flush();
    return batches;
  }
  function writeBatch(ops) {
    return call("POST", spacePath("/docs/write"), { ops: ops }).then(function (d) {
      stats.pushes++;
      (Array.isArray(d.docs) ? d.docs : []).forEach(function (doc) {
        if (!isPlain(doc) || typeof doc.key !== "string" || typeof doc.version !== "number") return;
        if (PART_RE.test(doc.key) && doc.deleted) delete rec.versions[doc.key];
        else rec.versions[doc.key] = doc.version;
      });
      return d;
    });
  }
  // The keys to look at: those waiting, and (scanAll) any whose value here isn't what was last synced.
  function scanAll() {
    var keys = docKeys();
    return Promise.all(keys.map(function (k) {
      return readLocal(k).then(function (local) {
        if (local.failed) return;
        var h = local.present ? hash(local.text) : "";
        var synced = rec.hashes[k] || "";
        if (h !== synced && (local.present || rec.versions[k])) addPending([k]);
      });
    })).then(function () { emit(); });
  }
  function push(attempt) {
    if (readOnly()) {
      if (rec.pending.length) { rec.pending = []; saveRecord(); }
      return Promise.resolve();
    }
    // (the app didn't come up on the session's data - 🛟 below: nothing of this device's goes up meanwhile)
    if (rescueMode) return Promise.resolve();
    // (🎱 a game starter's device: the board's two documents only - what waited from before a role change stays here)
    if (rec.pending.some(keptHere)) { rec.pending = rec.pending.filter(function (k) { return !keptHere(k); }); saveRecord(); }
    // (🎱 a watched table's board never goes up from here)
    if (rec.pending.some(locked)) { rec.pending = rec.pending.filter(function (k) { return !locked(k); }); saveRecord(); }
    var keys = rec.pending.filter(isSyncedKey);
    if (!keys.length) return Promise.resolve();
    var sentStamps = {};
    keys.forEach(function (k) { sentStamps[k] = stamps[k] || 0; });
    return Promise.all(keys.map(readLocal)).then(function (locals) {
      var units = [];
      keys.forEach(function (k, i) {
        var local = locals[i];
        if (local.failed) return;
        // (the same as last synced - nothing to send; "" is a key not there, on both sides)
        var h = local.present ? hash(local.text) : "";
        if (h === (rec.hashes[k] || "")) { donePending(k, sentStamps[k]); return; }
        var u = opsFor(k, local);
        if (!u.ops.length && !u.deletes.length) { rec.hashes[k] = h; donePending(k, sentStamps[k]); return; }
        u.key = k;
        u.hash = h;
        u.parsed = parseLocal(k, local);
        units.push(u);
      });
      // (what's on its way up, kept with the record before it goes - see freshRecord's "sent")
      units.forEach(function (u) {
        var was = has(rec.sent, u.key) ? String(rec.sent[u.key]).split(" ").filter(function (h) { return h !== u.hash; }) : [];
        rec.sent[u.key] = was.slice(-4).concat([u.hash]).join(" ");
      });
      saveRecord();
      if (!units.length) return;
      setState("syncing", null);
      var batches = batchesOf(units);
      var chain = Promise.resolve();
      batches.forEach(function (b) {
        chain = chain.then(function () {
          return writeBatch(b.ops).then(function () {
            b.units.forEach(function (u) {
              rec.hashes[u.key] = u.hash;
              delete rec.sent[u.key];
              donePending(u.key, sentStamps[u.key]);
              basePut(u.key, u.parsed);
            });
            saveRecord();
          });
        });
      });
      return chain.then(null, function (e) {
        if (!(e && e.status === 409 && e.code === "conflict" && Array.isArray(e.conflicts))) throw e;
        if (attempt >= 6) throw e;
        stats.pushConflicts++;
        // (someone changed one of these keys meanwhile: merged here, then sent again)
        var quiet = !cfg.quiet || cfg.quiet();
        if (!quiet) return "later";
        return resolvePushConflicts(e.conflicts).then(function () { return push(attempt + 1); });
      });
    });
  }
  function donePending(k, sentStamp) {
    if ((stamps[k] || 0) !== sentStamp) return; // (saved again while it was going up: it goes again)
    rec.pending = rec.pending.filter(function (x) { return x !== k; });
  }
  function resolvePushConflicts(conflicts) {
    var changed = [];
    return conflicts.reduce(function (p, c) {
      return p.then(function () {
        if (!isPlain(c) || typeof c.key !== "string" || typeof c.version !== "number") return;
        if (PART_RE.test(c.key)) { rec.versions[c.key] = c.version; return; }
        if (!isSyncedKey(c.key)) { rec.versions[c.key] = c.version; return; }
        return wholeOrBad(c, null).then(function (remote) {
          return takeRemote(c.key, c.version, remote).then(function (did) { if (did) changed.push(c.key); });
        });
      });
    }, Promise.resolve()).then(function () {
      saveRecord();
      if (changed.length) {
        reloadApp(changed);
        post({ t: "applied", keys: changed });
      }
    });
  }

  // ---------------------------------------------------------------- 🔒 moving an earlier session's documents
  // Sessions made before the managers-only documents held contacts, camera samples and Recover Data copies
  // under their plain names - readable by every player - and Challonge's push records, which stay on each
  // device now (they pair with each device's own Challonge token: one manager could point another's pushes
  // elsewhere - security review 2026-12-06). Once per device and session (rec.mig), after a round's push:
  // - a manager's device: each private one goes under "private:<key>" - this device's copy, or with none
  //   here the session's old one (read whole, checked like anything that comes in) - and its plain document
  //   is deleted with its parts, in the same all-or-nothing batch (when another manager's device moved it
  //   first, only the plain one is deleted); the push records' documents are deleted (each device keeps its
  //   own). A conflict (someone moved one meanwhile): tried again at the next round.
  // - a player's device: the copies it was sent under the plain names are dropped from it (wherever the record
  //   says the earlier build synced them), and the server never sends the new ones.
  function migrate() {
    if (rec.mig >= MIGRATION || !online()) return Promise.resolve();
    if (!privateOk()) {
      return dropOldCopies().then(function () {
        rec.mig = MIGRATION;
        saveRecord();
      });
    }
    var changedHere = [];
    return listServerKeys().then(function (server) {
      var units = [], loose = [];
      var partsOf = function (k) {
        return Object.keys(server.versions).filter(function (pk) {
          var m = PART_RE.exec(pk);
          return m && m[1] === k;
        }).map(function (pk) { return { key: pk, baseVersion: server.versions[pk], delete: true }; });
      };
      var chain = Promise.resolve();
      Object.keys(privateLocal).forEach(function (l) {
        var newK = PRIVATE_PREFIX + l;
        if (!server.versions[l]) return; // (nothing under the plain name)
        var dels = [{ key: l, baseVersion: server.versions[l], delete: true }].concat(partsOf(l));
        if (server.versions[newK]) {
          loose = loose.concat(dels);
          return;
        }
        chain = chain.then(function () {
          return readLocal(newK).then(function (local) {
            if (local.failed) return null;
            if (local.present) return local;
            return wholeOrBad({ key: l, version: server.versions[l], deleted: false, valueOmitted: true }, null).then(function (raw) {
              var v = raw === BAD ? { ok: false } : vet(newK, raw);
              if (!v.ok || v.value === undefined) return { gone: true };
              return { present: true, value: v.value, text: textOf(newK, v.value), fromServer: true };
            });
          }).then(function (local) {
            if (!local) return; // (this device's copy can't be read just now: next round)
            if (local.gone) { loose = loose.concat(dels); return; } // (the old one is nothing this app can use)
            rec.versions[newK] = 0;
            var u = opsFor(newK, local);
            u.key = newK;
            u.hash = hash(local.text);
            u.parsed = parseLocal(newK, local);
            u.local = local;
            u.stamp = stamps[newK] || 0;
            u.deletes = u.deletes.concat(dels);
            units.push(u);
          });
        });
      });
      Object.keys(droppedKeys).forEach(function (k) {
        if (server.versions[k]) loose.push({ key: k, baseVersion: server.versions[k], delete: true });
        loose = loose.concat(partsOf(k));
      });
      return chain.then(function () {
        if (loose.length) units.push({ key: null, ops: [], parts: [], deletes: loose, bytes: loose.length * 100 });
        return batchesOf(units).reduce(function (p, b) {
          return p.then(function () {
            return writeBatch(b.ops).then(function () {
              return Promise.all(b.units.map(function (u) {
                if (!u.key) return null;
                rec.hashes[u.key] = u.hash;
                donePending(u.key, u.stamp);
                basePut(u.key, u.parsed);
                if (!u.local.fromServer) return null;
                changedHere.push(u.key);
                return writeLocal(u.key, u.local.value);
              })).then(saveRecord);
            });
          });
        }, Promise.resolve());
      });
    }).then(function () {
      forgetOldNames();
      rec.mig = MIGRATION;
      saveRecord();
      if (changedHere.length) {
        reloadApp(changedHere);
        post({ t: "applied", keys: changedHere });
      }
    }, function (e) {
      if (e && e.status === 409) return;
      throw e;
    });
  }
  // (a player: what came under the plain names leaves this device. A player's device holds only the session's
  // data - its own went when it switched, and it can't change a synced key - so whatever is under such a key
  // here is the session's copy, or what the app worked out from it at start (each name's local id): all of it
  // goes, wherever the record says the earlier build synced it.)
  function dropOldCopies() {
    var changed = [];
    return Object.keys(privateLocal).reduce(function (p, l) {
      return p.then(function () {
        if (!has(rec.hashes, l)) return;
        var newK = PRIVATE_PREFIX + l;
        return readLocal(newK).then(function (local) {
          if (!local.present) return;
          return writeLocal(newK, undefined).then(function () { changed.push(newK); });
        });
      });
    }, Promise.resolve()).then(function () {
      forgetOldNames();
      if (changed.length) {
        reloadApp(changed);
        post({ t: "applied", keys: changed });
      }
    });
  }
  function forgetOldNames() {
    Object.keys(privateLocal).concat(Object.keys(droppedKeys)).forEach(function (k) {
      delete rec.versions[k];
      delete rec.hashes[k];
      delete rec.sent[k];
    });
    Object.keys(rec.versions).forEach(function (pk) {
      var m = PART_RE.exec(pk);
      if (m && (privateLocal[m[1]] || droppedKeys[m[1]])) delete rec.versions[pk];
    });
    rec.pending = rec.pending.filter(isSyncedKey);
  }

  // ---------------------------------------------------------------- the first upload (create from this device)
  // Everything synced goes into the session, in batches; resumable - an interrupted upload goes on from
  // what the server already has (its keys and versions, listed without values).
  function listServerKeys() {
    var versions = Object.create(null), next = 0;
    var page = function (from) {
      return call("GET", spacePath("/docs/changes?since=" + from + "&limit=2000&values=0")).then(function (d) {
        (Array.isArray(d.docs) ? d.docs : []).forEach(function (doc) {
          if (!isPlain(doc) || typeof doc.key !== "string" || typeof doc.version !== "number") return;
          if (doc.deleted) delete versions[doc.key];
          else versions[doc.key] = doc.version;
        });
        next = typeof d.next === "number" ? d.next : next;
        if (d.more === true && typeof d.next === "number" && d.next > from) return page(d.next);
        return { versions: versions, next: next };
      });
    };
    return page(0);
  }
  function uploadAll(onProgress) {
    setState("uploading", null, 0);
    var report = function (f) {
      setState("uploading", null, f);
      if (onProgress) onProgress(f);
    };
    return listServerKeys().then(function (server) {
      var keys = docKeys();
      return Promise.all(keys.map(readLocal)).then(function (locals) {
        var units = [], total = 0;
        keys.forEach(function (k, i) {
          var local = locals[i];
          if (local.failed || !local.present) return;
          var h = hash(local.text);
          // (already up from an earlier try: the same value at the version it got)
          if (rec.hashes[k] === h && server.versions[k] && rec.versions[k] === server.versions[k]) return;
          rec.versions[k] = server.versions[k] || 0;
          // (parts of an earlier try: deleted at the end)
          Object.keys(rec.versions).forEach(function (pk) { var m = PART_RE.exec(pk); if (m && m[1] === k) delete rec.versions[pk]; });
          var u = opsFor(k, local);
          u.key = k;
          u.hash = h;
          u.parsed = parseLocal(k, local);
          units.push(u);
          total += u.bytes;
        });
        var batches = batchesOf(units), sent = 0;
        report(total ? 0 : 1);
        return batches.reduce(function (p, b) {
          return p.then(function () {
            return writeUpload(b.ops).then(function () {
              b.units.forEach(function (u) {
                rec.hashes[u.key] = u.hash;
                basePut(u.key, u.parsed);
              });
              sent += b.bytes;
              saveRecord();
              report(total ? Math.min(0.98, sent / total) : 1);
            });
          });
        }, Promise.resolve());
      });
    }).then(function () {
      // (the parts no manifest points at - left by an interrupted try - go; then the cursor)
      return listServerKeys();
    }).then(function (server) {
      var live = {};
      return Promise.all(docKeys().map(function (k) {
        if (!server.versions[k]) return null;
        return readLocal(k).then(function (local) {
          if (!local.present) return;
          var text = JSON.stringify(local.value);
          if (utf8Length(text) > MAX_DOC_BYTES) live[k] = true;
        });
      })).then(function () {
        var stale = Object.keys(server.versions).filter(function (pk) {
          var m = PART_RE.exec(pk);
          if (!m) return false;
          var mine = Object.keys(rec.versions).some(function (x) { return x === pk; });
          return !mine || !live[m[1]];
        });
        var dels = stale.map(function (pk) { return { key: pk, baseVersion: server.versions[pk], delete: true }; });
        var chain = Promise.resolve();
        for (var i = 0; i < dels.length; i += BATCH_OPS) {
          (function (slice) { chain = chain.then(function () { return writeBatch(slice).then(null, function () {}); }); })(dels.slice(i, i + BATCH_OPS));
        }
        return chain.then(function () {
          Object.keys(server.versions).forEach(function (k) { if (!PART_RE.test(k) || rec.versions[k]) rec.versions[k] = server.versions[k]; });
          rec.cursor = server.next;
          rec.phase = "ready";
          rec.pending = [];
          saveRecord();
          report(1);
          return scanAll();
        });
      });
    });
  }
  // a batch of the first upload: a lost answer is sent again; a 409 whose values are exactly the ones sent
  // means it had landed - otherwise this device's value goes over the server's (it's the source now)
  function writeUpload(ops, tries) {
    tries = tries || 0;
    return writeBatch(ops).then(null, function (e) {
      if (tries >= 4) throw e;
      if (e && e.status === 0) return wait(1500 * (tries + 1)).then(function () { return writeUpload(ops, tries + 1); });
      if (e && e.status === 503) return wait(1000).then(function () { return writeUpload(ops, tries + 1); });
      if (e && e.status === 409 && e.code === "conflict" && Array.isArray(e.conflicts)) {
        var byKey = Object.create(null);
        e.conflicts.forEach(function (c) { if (isPlain(c) && typeof c.key === "string") byKey[c.key] = c; });
        var again = [];
        ops.forEach(function (op) {
          var c = byKey[op.key];
          if (!c) { again.push(op); return; }
          if (!op.delete && !c.deleted && !c.valueOmitted && deepEqual(c.value, op.value)) { rec.versions[op.key] = c.version; return; }
          var o = { key: op.key, baseVersion: c.version };
          if (op.delete) o.delete = true; else o.value = op.value;
          again.push(o);
        });
        if (!again.length) return;
        return writeUpload(again, tries + 1);
      }
      throw e;
    });
  }

  // ---------------------------------------------------------------- download (a session to this device)
  // The session's data replaces this device's: every synced key written at once (the big values into a
  // new generation first, switched to in the same localStorage write - js/big-store.js), nothing merged.
  function downloadAll(onProgress) {
    var report = function (f) {
      setState("downloading", null, f);
      if (onProgress) onProgress(f);
    };
    report(0);
    var docs = [], pages = 0;
    var page = function (from) {
      return call("GET", spacePath("/docs/changes?since=" + from + "&limit=500&values=1")).then(function (d) {
        (Array.isArray(d.docs) ? d.docs : []).forEach(function (doc) { if (isPlain(doc) && typeof doc.key === "string") docs.push(doc); });
        pages++;
        report(Math.min(0.8, pages * 0.15));
        if (d.more === true && typeof d.next === "number" && d.next > from) return page(d.next);
        return typeof d.next === "number" ? d.next : 0;
      });
    };
    return page(0).then(function (next) {
      var best = newest(docs), stash = Object.create(null), versions = Object.create(null), values = Object.create(null);
      Object.keys(best).forEach(function (k) {
        var d = best[k];
        if (d.deleted) return;
        versions[k] = d.version;
        if (PART_RE.test(k) && typeof d.value === "string") stash[k] = d.value;
      });
      var keys = docKeys().filter(function (k) { return best[k] && !best[k].deleted; });
      return keys.reduce(function (p, k) {
        return p.then(function () {
          // (a value that can't be had whole - a broken part manifest - is left out like a value of the wrong
          // shape: the switch goes on with everything else, security review 2026-12-06)
          return wholeOrBad(best[k], stash).then(function (raw) {
            var v = raw === BAD ? { ok: false } : vet(k, raw);
            values[k] = v.ok ? { value: v.value, parsed: v.parsed } : { bad: true, text: raw === BAD ? "bad" : textOf(k, isBigKey(k) ? raw : String(raw)) };
            if (best[k].version) versions[k] = best[k].version;
          });
        });
      }, Promise.resolve()).then(function () {
        report(0.9);
        return { next: next, versions: versions, values: values };
      });
    }).then(function (got) {
      return writeAllLocal(got.values).then(function () { return got; });
    }).then(function (got) {
      rec.versions = got.versions;
      rec.hashes = {};
      docKeys().forEach(function (k) {
        var v = got.values[k];
        // (a value left out stays out: empty here, nothing to send until this device saves that key)
        if (v && !v.bad) rec.hashes[k] = hash(textOf(k, v.value));
      });
      rec.cursor = got.next;
      rec.pending = [];
      rec.phase = "ready";
      saveRecord();
      return baseClear().then(function () {
        return Promise.all(Object.keys(got.values).map(function (k) { return got.values[k].bad ? null : basePut(k, got.values[k].parsed); }));
      }).then(function () { report(1); });
    });
  }
  function writeAllLocal(values) {
    var store = window.PMCBigStore;
    var gen = store && store.available() ? store.newGen() : null;
    // (a value the session holds in a shape this app can't use: left empty here - never this device's own)
    var bigWrites = gen ? bigDocKeys().map(function (k) {
      var v = values[k];
      return (rawBigSet || store.set).call(store, bigName(k), v && !v.bad ? v.value : null, gen);
    }) : [];
    applying++;
    return Promise.all(bigWrites).then(function () {
      // (all of it or none of it: what was here comes back if a write fails - storage full)
      // (local keys; a managers-only one's value comes as "private:<key>" - a player gets none: left empty)
      var lsKeys = Object.keys(lsKeySet).filter(function (k) { return isSyncedKey(docOf(k)); });
      var before = {};
      lsKeys.concat([GEN_KEY]).forEach(function (k) { before[k] = lsGet(k); });
      try {
        lsKeys.forEach(function (k) {
          var v = values[docOf(k)];
          if (v && !v.bad) lsSet(k, v.value);
          else lsRemove(k);
        });
        if (!gen && store) {
          bigDocKeys().forEach(function (k) {
            var v = values[k];
            store.set(bigName(k), v && !v.bad ? v.value : null); // (no IndexedDB: their old localStorage keys)
          });
        }
        if (gen) lsSet(GEN_KEY, gen);
      } catch (e) {
        Object.keys(before).forEach(function (k) { lsRemove(k); });
        Object.keys(before).forEach(function (k) { if (before[k] !== null) { try { lsSet(k, before[k]); } catch (e2) {} } });
        throw e;
      }
    }).then(function () { applying--; }, function (e) { applying--; throw e; });
  }

  // ---------------------------------------------------------------- what the ☁️ panel asks for
  function spaces() {
    return call("GET", "spaces").then(function (d) {
      var list = (Array.isArray(d.spaces) ? d.spaces : []).filter(function (s) {
        return isPlain(s) && typeof s.id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(s.id) && typeof s.name === "string";
      }).map(function (s) {
        // (playerName: my roster name there - the board's "🎉 You won!"; joinedAt: when I came in - its one-time
        // "🎉 You joined" card: 2026-12-09)
        return { id: s.id, name: s.name.slice(0, 120), role: ["owner", "manager", "starter", "player"].indexOf(s.role) !== -1 ? s.role : "player", memberCount: typeof s.memberCount === "number" ? s.memberCount : null, serial: serialOf(s.serial),
          playerName: typeof s.playerName === "string" ? s.playerName.slice(0, 120) : null, joinedAt: typeof s.joinedAt === "number" ? s.joinedAt : null };
      });
      // (canCreateClub: Club admins and super managers create Clubs - 2026-12-08)
      return { siteManager: d.siteManager === true, canCreateClub: d.canCreateClub !== false, spaces: list };
    });
  }
  function requests() {
    return call("GET", "spaces/requests").then(function (d) {
      return (Array.isArray(d.requests) ? d.requests : []).filter(function (r) {
        return isPlain(r) && typeof r.id === "string" && typeof r.status === "string";
      }).map(function (r) {
        return { id: r.id, kind: r.kind === "manager" || r.kind === "starter" ? r.kind : "join", status: r.status, spaceName: typeof r.spaceName === "string" ? r.spaceName.slice(0, 120) : "", createdAt: typeof r.createdAt === "number" ? r.createdAt : 0 };
      });
    });
  }
  // 🔑 in with the code at once (2026-12-07): { space: { id, name, role }, role } - checked before the panel uses it.
  // A Club whose code joins wait for a manager answers 202 { waiting: true, request } with no space (X2 of the
  // signed-in night test, 2026-12-09) -> { waiting: true, spaceName }: the panel says the request waits
  function join(code) {
    return call("POST", "spaces/join", { inviteCode: String(code || "").slice(0, 64) }).then(function (d) {
      if (d && d.waiting === true && !isPlain(d.space)) {
        var q = isPlain(d.request) ? d.request : {};
        // (requestId: 📲 a host's link takes the request back, or watches it answered - 2026-12-29)
        return { waiting: true, spaceName: typeof q.spaceName === "string" ? q.spaceName.slice(0, 120) : "", requestId: idOf(q.id) };
      }
      var s = isPlain(d.space) ? d.space : null;
      if (!s || typeof s.id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(s.id) || typeof s.name !== "string") throw apiError(-1, { error: "unavailable" });
      var role = ["owner", "manager", "starter", "player"].indexOf(s.role) !== -1 ? s.role : "player";
      return { space: { id: s.id, name: s.name.slice(0, 120), role: role, serial: serialOf(s.serial) }, role: role };
    });
  }
  // ✉️ "Request an invitation": the answer is the same whoever the address is (202 { ok }); the manager, if it
  // is one, gets an email with a link that adds this person
  function requestInvite(managerEmail, playerName) {
    return call("POST", "spaces/invite-requests", { managerEmail: String(managerEmail || "").slice(0, 254), playerName: String(playerName || "").slice(0, 320) });
  }
  function inviteRequests() {
    return call("GET", "spaces/invite-requests").then(function (d) {
      return (Array.isArray(d.inviteRequests) ? d.inviteRequests : []).filter(function (r) {
        return isPlain(r) && typeof r.id === "string" && /^[0-9a-f-]{36}$/.test(r.id) && typeof r.status === "string";
      }).map(function (r) {
        return { id: r.id, status: r.status, emailHint: typeof r.emailHint === "string" ? r.emailHint.slice(0, 260) : "", playerName: typeof r.playerName === "string" ? r.playerName.slice(0, 120) : "" };
      });
    });
  }
  function cancelInviteRequest(id) {
    return call("POST", "spaces/invite-requests/" + encodeURIComponent(id) + "/cancel", {});
  }
  function askManager(spaceId, kind) {
    return call("POST", "spaces/" + encodeURIComponent(spaceId) + "/request-manager", kind === "starter" ? { kind: "starter" } : {}).then(function (d) {
      var q = isPlain(d) && isPlain(d.request) ? d.request : {};
      return { requestId: idOf(q.id), status: typeof q.status === "string" ? q.status : "pending" };
    });
  }
  // 📲 Host a game (2026-12-29, the owner: "people could ask permission to join my session from their own computer in
  // the website"): the Club as this account sees it - its invite code and who waits for an answer, for its owner and
  // managers (a player gets neither) - names only: an email is never the board's to show. The requests pending, kinds
  // "join" (the code needs approval), "starter" (🎱 ask to be a game starter) and "manager".
  function spaceView(spaceId) {
    return call("GET", "spaces/" + encodeURIComponent(spaceId)).then(function (d) {
      var s = isPlain(d.space) ? d.space : null;
      if (!s || !idOf(s.id)) throw apiError(-1, { error: "unavailable" });
      var requests = (Array.isArray(s.requests) ? s.requests : []).filter(function (r) {
        return isPlain(r) && idOf(r.id) && r.status === "pending";
      }).map(function (r) {
        var u = isPlain(r.user) ? r.user : {};
        return {
          id: r.id,
          kind: r.kind === "manager" || r.kind === "starter" ? r.kind : "join",
          createdAt: typeof r.createdAt === "number" ? r.createdAt : 0,
          userId: idOf(u.id),
          name: typeof u.name === "string" && u.name.trim() ? u.name.trim().slice(0, 120) : null,
          canDecide: r.canDecide === true
        };
      });
      return {
        id: s.id,
        name: typeof s.name === "string" ? s.name.slice(0, 120) : "",
        role: ["owner", "manager", "starter", "player"].indexOf(s.role) !== -1 ? s.role : null,
        siteManager: s.siteManager === true,
        inviteCode: typeof s.inviteCode === "string" ? s.inviteCode.replace(/[^A-Za-z0-9]/g, "").slice(0, 40) : null,
        joinApproval: s.joinApproval === true,
        requests: requests
      };
    });
  }
  // ✅ Let in / ✖ Not now: a request approved (a "let me in" as a 🎱 game starter when `role` says so) or denied
  function decideRequest(spaceId, requestId, approve, role) {
    return call("POST", "spaces/" + encodeURIComponent(spaceId) + "/requests/" + encodeURIComponent(requestId) + "/" + (approve ? "approve" : "deny"), approve && role === "starter" ? { role: "starter" } : {});
  }
  // the role this account has in its Club right now, asked at once (a 🎱 game starter just let in scores without
  // waiting for the 5-minute check) - null off line
  function checkRole() {
    if (!online()) return Promise.resolve(null);
    lastRoleCheck = 0;
    return refreshRole().then(function () { return rec.space ? rec.space.role : null; });
  }
  function cancelRequest(id) {
    return call("POST", "spaces/requests/" + encodeURIComponent(id) + "/cancel", {});
  }
  function leave(spaceId) {
    return call("POST", "spaces/" + encodeURIComponent(spaceId) + "/leave", {}).then(function () {
      if (rec.space && rec.space.id === spaceId) {
        stopSync();
        rec = freshRecord();
        saveRecord();
        setState("off", null);
      }
    });
  }
  function goOnline(space, email, keep) {
    stopSync();
    rec = freshRecord();
    rec.mode = "online";
    rec.space = { id: space.id, name: space.name, role: space.role, siteManager: !!space.siteManager, serial: serialOf(space.serial) };
    rec.email = email || "";
    if (keep !== false) saveRecord();
  }
  // ➕ A new session from this device: created empty (its owner), then everything here goes up.
  function create(name, email, onProgress) {
    return call("POST", "spaces", { name: String(name || "").slice(0, 80) }).then(function (d) {
      var sp = d.space;
      if (!isPlain(sp) || typeof sp.id !== "string") throw apiError(-1, { error: "unavailable" });
      goOnline({ id: sp.id, name: String(sp.name || name).slice(0, 120), role: "owner", siteManager: sp.siteManager === true, serial: sp.serial }, email);
      rec.phase = "uploading";
      rec.mig = MIGRATION; // (made by this build: nothing under the old names to move)
      saveRecord();
      return baseClear();
    }).then(function () {
      started = true;
      installHooks();
      // (this tab syncs from now on - the one uploading; another tab of this device reloads and follows)
      busy = true;
      return Promise.race([seekLeadership(), wait(3000)]);
    }).then(function () {
      return uploadAll(onProgress).then(function () {
        busy = false;
        lastRoleCheck = Date.now();
        setState("synced", null);
        schedule(0);
      }, function (e) {
        busy = false;
        schedule(5000); // (it goes on from where it stopped)
        throw e;
      });
    });
  }
  // A session to this device (joined, or one of mine made elsewhere): its data replaces this device's.
  function use(space, email, onProgress) {
    stopSync();
    var was = rec;
    // (kept in storage only once all of it is here: a download cut short leaves this device as it was)
    goOnline(space, email, false);
    rec.phase = "downloading";
    started = true;
    installHooks();
    return downloadAll(onProgress).then(function () {
      rec.phase = "ready";
      saveRecord();
    }, function (e) {
      // (nothing changed here: back as it was)
      rec = was;
      saveRecord();
      setState(online() ? "syncing" : "off", null);
      throw e;
    });
  }
  // 📱 Back to this device only: the sync stops, everything stays here (the session stays online).
  function goLocal() {
    stopSync();
    var space = rec.space;
    rec.mode = "local";
    rec.pending = [];
    rec.phase = "ready";
    saveRecord();
    setState("off", null);
    return space;
  }
  function syncNow() {
    if (!online()) return;
    lastRoleCheck = 0;
    if (leader) {
      clearTimeout(timer);
      timer = null;
      schedule(0);
    } else seekLeadership();
  }

  // 🏛 A new Club made from a device that already works from one (Clubs part 2, the owner, 2026-12-07: "when I
  // start a new Club while I am already in a running Club, the new Club should restart a new current session the
  // game results and the players should also reset except for their history"). The Club is made empty, its owner
  // the person signed in; this device's copy of the Club it worked from is cleared - every synced key, as an empty
  // Club downloaded would leave it - and nothing of that Club is deleted online. `carry` (local key -> stored
  // text) goes into the new Club as this device's first change: app.js carries the contact sheet over (the people
  // a manager adds players from). Refused while changes made here haven't reached the old Club yet (`pending`).
  function freshClub(name, email, carry) {
    if (online() && rec.pending.length) return Promise.reject(apiError(-1, { error: "pending" }));
    return call("POST", "spaces", { name: String(name || "").slice(0, 80) }).then(function (d) {
      var sp = d.space;
      if (!isPlain(sp) || typeof sp.id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(sp.id)) throw apiError(-1, { error: "unavailable" });
      stopSync();
      goOnline({ id: sp.id, name: String(sp.name || name).slice(0, 120), role: "owner", siteManager: sp.siteManager === true, serial: sp.serial }, email, false);
      rec.phase = "ready";
      rec.mig = MIGRATION; // (made by this build: nothing under the old names to move)
      started = true;
      installHooks();
      return baseClear().then(function () { return writeAllLocal({}); }).then(function () {
        var keys = [];
        applying++;
        try {
          Object.keys(carry || {}).forEach(function (k) {
            var dk = docOf(k);
            if (typeof carry[k] !== "string" || !lsKeySet[k] || !isSyncedKey(dk)) return;
            lsSet(k, carry[k]);
            keys.push(dk);
          });
        } finally { applying--; }
        rec.pending = keys;
        saveRecord();
        setState("syncing", null);
        return { id: sp.id, name: rec.space.name, serial: rec.space.serial };
      });
    });
  }

  // ---------------------------------------------------------------- 🎱 which table's board (see boardDoc)
  // The board this device shows from now on: table n's. how "push" - a table this device has just started: its own
  // board goes up as that table's, over whatever an earlier night left there; "pull" - a table it watches or takes over:
  // that table's board comes down over this device's (no merge: they're two tables' boards, not two edits of one). The
  // old table's board stays on the server, untouched. Resolves true when the board here changed.
  function setBoard(n, how) {
    n = Math.floor(Number(n));
    if (!(n >= 1 && n <= MAX_BOARDS) || !online() || !lsKeySet[BOARD_LOCAL]) return Promise.resolve(false);
    var was = boardDoc(boardNo()), doc = boardDoc(n);
    rec.board = n;
    rec.pending = rec.pending.filter(function (k) { return k !== was; });
    saveRecord();
    return call("POST", spacePath("/docs/get"), { keys: [doc] }).then(function (d) {
      var got = (Array.isArray(d.docs) ? d.docs : []).filter(function (x) { return isPlain(x) && x.key === doc && typeof x.version === "number"; })[0];
      if (boardNo() !== n) return false; // (switched again meanwhile)
      return readLocal(doc).then(function (local) {
        var localText = local.present ? local.text : "";
        if (how === "pull") {
          // (this device's board counts as clean: the table's comes over it whole)
          rec.versions[doc] = 0;
          rec.hashes[doc] = local.present ? hash(localText) : "";
          delete rec.sent[doc];
          if (!got || got.deleted) { saveRecord(); return false; }
          return wholeOrBad(got, null).then(function (remote) {
            return takeRemote(doc, got.version, remote);
          }).then(function (did) {
            saveRecord();
            if (did) { reloadApp([doc]); post({ t: "applied", keys: [doc] }); }
            emit();
            return did;
          });
        }
        // push: the table's stored version (if any) known, its value the merge's base; this device's board goes up over it
        rec.versions[doc] = got ? got.version : 0;
        delete rec.hashes[doc];
        delete rec.sent[doc];
        var base = got && !got.deleted ? (function () { try { return JSON.parse(String(got.value)); } catch (e) { return undefined; } })() : undefined;
        return basePut(doc, base).then(function () {
          if (local.present && !locked(doc)) addPending([doc]);
          saveRecord();
          schedule(0);
          return false;
        });
      });
    });
  }
  // Only watching the board (another device scores this table) - or not any more.
  function watchBoard(on) {
    on = !!on;
    if (!online() || rec.watch === on) return;
    rec.watch = on;
    if (on) rec.pending = rec.pending.filter(function (k) { return !isBoardDoc(k); });
    saveRecord();
    emit();
  }

  // ---------------------------------------------------------------- 🏛 a Club's structured data (Clubs part 2)
  // docs/clubs-api.md: the roster, players across Clubs, sessions, finished games, the Club Leaderboard, a player's
  // history and head-to-head, imports. What the server answers is someone else's input: ids and codes are checked by
  // their shape, numbers by their type, names kept as text (app.js shows them as text) - nothing else of an answer is
  // passed on. Every call rejects with an error carrying its status and code (call()).
  var ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
  function txt(v, max) { return typeof v === "string" ? v.slice(0, max || 120) : null; }
  function numOr(v, dflt) { return typeof v === "number" && isFinite(v) ? v : dflt; }
  function idOf(v) { return typeof v === "string" && ID_RE.test(v) ? v : null; }
  function clubRef(c) {
    return isPlain(c) && idOf(c.id) ? { id: c.id, name: txt(c.name), serial: serialOf(c.serial), playerName: txt(c.playerName), active: c.active !== false } : null;
  }
  function listOf(v, fn) {
    return (Array.isArray(v) ? v : []).map(fn).filter(function (x) { return x !== null; });
  }
  function rosterEntry(p) {
    if (!isPlain(p) || !idOf(p.playerId) || typeof p.name !== "string") return null;
    var out = { playerId: p.playerId, name: p.name.slice(0, 120), active: p.active !== false, rating: numOr(p.rating, null), ratingGames: numOr(p.ratingGames, 0),
      provisional: p.provisional !== false, member: p.member === true,
      // (⏳ a player of another Club, waiting for their Accept here - A6, 2026-12-09)
      pending: p.pending === true };
    if (isPlain(p.contact)) out.contact = { email: txt(p.contact.email, 254), phone: txt(p.contact.phone, 40) };
    // (an admin's roster: the member account linked to the player - its own email is the account's, read only on the
    // 📇 Contact sheet; a new email waiting for its link - B6, 2026-12-09)
    if (idOf(p.memberUserId)) out.memberUserId = p.memberUserId;
    if (isPlain(p.emailPending) && typeof p.emailPending.to === "string") out.emailPending = p.emailPending.to.slice(0, 260);
    return out;
  }
  function sessionOf(s) {
    if (!isPlain(s) || !idOf(s.id)) return null;
    return { id: s.id, kind: txt(s.kind, 20), label: txt(s.label), day: typeof s.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? s.day : null,
      startedAt: numOr(s.startedAt, null), endedAt: numOr(s.endedAt, null), fromImport: s.fromImport === true, gameCount: numOr(s.gameCount, 0) };
  }
  function nameRef(p) {
    return isPlain(p) && idOf(p.playerId) ? { playerId: p.playerId, name: txt(p.name) || "" } : null;
  }
  function historyGame(g) {
    if (!isPlain(g) || typeof g.ts !== "string") return null;
    var r = isPlain(g.rating) && typeof g.rating.delta === "number" ? { before: numOr(g.rating.before, null), after: numOr(g.rating.after, null), delta: g.rating.delta } : null;
    var club = isPlain(g.club) && typeof g.club.name === "string" ? { id: idOf(g.club.id), name: g.club.name.slice(0, 120), serial: serialOf(g.club.serial) } : null;
    var session = isPlain(g.session) ? { id: idOf(g.session.id), kind: txt(g.session.kind, 20), label: txt(g.session.label), day: txt(g.session.day, 10) } : null;
    return { gameId: idOf(g.gameId), ts: g.ts.slice(0, 40), club: club, session: session, gameType: txt(g.gameType, 40), gameLabel: txt(g.gameLabel, 80),
      unit: txt(g.unit, 10), target: numOr(g.target, null), isTeam: g.isTeam === true, result: g.result === "won" ? "won" : "lost",
      teammates: listOf(g.teammates, nameRef), opponents: listOf(g.opponents, nameRef), rating: r, wonRace: g.wonRace === true, skunk: g.skunk === true };
  }
  function summaryOf(p) {
    if (!isPlain(p) || !idOf(p.playerId)) return null;
    return { playerId: p.playerId, name: txt(p.name) || "", rating: numOr(p.rating, null), ratingGames: numOr(p.ratingGames, 0), provisional: p.provisional !== false,
      clubs: listOf(p.clubs, clubRef), me: p.me === true };
  }
  function cursorOf(v) {
    return typeof v === "string" && v.length <= 400 && /^[A-Za-z0-9_.~=-]+$/.test(v) ? v : null;
  }
  // (a Leaderboard as the server answers it, checked - a Club's or 🏛 Every Club's)
  function leaderboardOf(d) {
    var clubOf = function (c) {
      return isPlain(c) && typeof c.rating === "number" && isFinite(c.rating) ? { rating: c.rating, ratingGames: numOr(c.ratingGames, 0), provisional: c.provisional !== false, onboarded: c.onboarded === true } : null;
    };
    return {
      truncated: d.methodGamesTruncated === true,
      players: listOf(d.players, function (p) {
        if (!isPlain(p) || !idOf(p.playerId) || typeof p.name !== "string") return null;
        return { playerId: p.playerId, name: p.name.slice(0, 120), wasName: typeof p.wasName === "string" ? p.wasName.slice(0, 120) : null,
          active: p.active !== false, games: numOr(p.games, 0), wins: numOr(p.wins, 0), losses: numOr(p.losses, 0),
          winRate: numOr(p.winRate, 0), rating: numOr(p.rating, 400), ratingGames: numOr(p.ratingGames, 0), provisional: p.provisional !== false, onboarded: p.onboarded === true,
          club: clubOf(p.club),
          racesWon: numOr(p.racesWon, 0), skunkWins: numOr(p.skunkWins, 0), avgDominanceRatio: numOr(p.avgDominanceRatio, 0), lastPlayedAt: numOr(p.lastPlayedAt, null),
          methodGames: listOf(p.methodGames, function (g) {
            if (!isPlain(g) || typeof g.ts !== "string") return null;
            return { ts: g.ts.slice(0, 40), won: g.won === true, opp: numOr(g.opp, null), names: listOf(g.names, function (n) { return typeof n === "string" ? n.slice(0, 120) : null; }) };
          }) };
      })
    };
  }
  // 🎱 a virtual table as the server answers it (accounts/src/club-tables.ts) - its number, who scores it (their name:
  // text), on what kind of device, whether it's this device's, who is Playing at it
  function tableOf(t) {
    if (!isPlain(t) || !idOf(t.id) || typeof t.number !== "number") return null;
    return { id: t.id, number: Math.max(1, Math.min(MAX_BOARDS, Math.floor(t.number))), day: txt(t.day, 10), startedAt: numOr(t.startedAt, null),
      lastSeenAt: numOr(t.lastSeenAt, null), lastRackAt: numOr(t.lastRackAt, null), endedAt: numOr(t.endedAt, null), endReason: txt(t.endReason, 10),
      scorer: isPlain(t.scorer) ? { userId: idOf(t.scorer.userId), name: txt(t.scorer.name) } : null, scorerSince: numOr(t.scorerSince, null),
      device: ["phone", "tablet", "computer"].indexOf(t.device) !== -1 ? t.device : null, mine: t.mine === true,
      players: listOf(t.players, function (p) { return isPlain(p) && idOf(p.playerId) ? { playerId: p.playerId, name: txt(p.name) || "", seatedAt: numOr(p.seatedAt, null) } : null; }) };
  }
  // ...and a player another table holds ("Ann is playing at Table 1 (Kim's tablet)")
  function heldPlayerOf(p) {
    if (!isPlain(p) || !idOf(p.playerId)) return null;
    var t = isPlain(p.table) ? p.table : {};
    return { playerId: p.playerId, name: txt(p.name) || "", table: { id: idOf(t.id), number: numOr(t.number, null), scorer: isPlain(t.scorer) ? txt(t.scorer.name) : null,
      device: ["phone", "tablet", "computer"].indexOf(t.device) !== -1 ? t.device : null } };
  }
  function clubPath(spaceId, rest) {
    var id = spaceId || (rec.space && rec.space.id);
    if (!id || !ID_RE.test(id)) throw apiError(-1, { error: "not_found" });
    return "spaces/" + encodeURIComponent(id) + rest;
  }
  function q(params) {
    var parts = [];
    Object.keys(params).forEach(function (k) { if (params[k] !== undefined && params[k] !== null && params[k] !== "") parts.push(k + "=" + encodeURIComponent(String(params[k]))); });
    return parts.length ? "?" + parts.join("&") : "";
  }
  var club = {
    // the Club's roster (another of my Clubs': spaceId) - inactive ones too with `inactive`
    roster: function (spaceId, inactive) {
      return call("GET", clubPath(spaceId, "/players" + (inactive ? "?inactive=1" : ""))).then(function (d) { return listOf(d.players, rosterEntry); });
    },
    // ...every one, with the names a scoreboard must never make again (2026-12-09, "one merge must hold everywhere"):
    // `aliases` - the names merged away here and who they are now (the end of the merged_into chain; intoName null when
    // that player isn't on this roster) - and `removed`, the players taken off it -> { players, aliases, removed }
    rosterFull: function (spaceId) {
      return call("GET", clubPath(spaceId, "/players?inactive=1")).then(function (d) {
        return {
          players: listOf(d.players, rosterEntry),
          aliases: listOf(d.aliases, function (a) {
            if (!isPlain(a) || typeof a.name !== "string" || !idOf(a.playerId) || !idOf(a.intoPlayerId)) return null;
            return { name: a.name.slice(0, 120), playerId: a.playerId, intoPlayerId: a.intoPlayerId, intoName: txt(a.intoName), at: numOr(a.at, 0) };
          }),
          removed: listOf(d.removed, function (r) {
            if (!isPlain(r) || typeof r.name !== "string" || !idOf(r.playerId)) return null;
            return { name: r.name.slice(0, 120), playerId: r.playerId, at: numOr(r.at, 0) };
          })
        };
      });
    },
    // 🔀 two players made one in the database - the owner of every Club of both only (else 403 owner_only) -> { mergeId }
    merge: function (fromPlayerId, intoPlayerId) {
      return call("POST", "players/merge", { fromPlayerId: fromPlayerId, intoPlayerId: intoPlayerId }).then(function (d) {
        return { mergeId: idOf(d.mergeId), ratingsPending: d.ratingsPending === true };
      });
    },
    // each player's ratings as the Club has them (B4, 2026-12-09): its Leaderboard over all time, without the methods'
    // games - the Club's own rating (`club`), the one rating from every Club's games, and their games here
    ratings: function (spaceId) {
      return call("GET", clubPath(spaceId, "/leaderboard")).then(leaderboardOf);
    },
    // the Club's games played since `from` (Unix ms), taken back ones too (its admins see them) - each one's time, and
    // whether, why it was taken back: the board drops from its history what a manager took back on /manage (B4.3) ->
    // [{ ts, voided, voidReason }] (at most `pages` × 200, newest first)
    gamesSince: function (spaceId, from, pages) {
      var out = [];
      var page = function (cursor, left) {
        return call("GET", clubPath(spaceId, "/games" + q({ from: from, voided: 1, limit: 200, cursor: cursor }))).then(function (d) {
          (Array.isArray(d.games) ? d.games : []).forEach(function (g) {
            if (isPlain(g) && typeof g.ts === "string") out.push({ ts: g.ts.slice(0, 40), voided: g.voided === true || typeof g.voidedAt === "number", voidReason: txt(g.voidReason, 200) });
          });
          var next = cursorOf(d.cursor);
          return next && left > 1 ? page(next, left - 1) : out;
        });
      };
      return page(null, pages || 3);
    },
    // the Club's member accounts as its admins see them (GET /spaces/:id): each one's own email, shown read only on
    // the 📇 Contact sheet beside the player linked to them (B6) - [] for anyone else
    members: function (spaceId) {
      return call("GET", clubPath(spaceId, "")).then(function (d) {
        var sp = isPlain(d.space) ? d.space : {};
        return listOf(sp.members, function (m) {
          if (!isPlain(m) || !idOf(m.userId) || typeof m.email !== "string") return null;
          return { userId: m.userId, email: m.email.slice(0, 254), name: txt(m.name), playerName: txt(m.playerName) };
        });
      });
    },
    // who a new name might be (decision 1): among the players this manager may see
    candidates: function (body) {
      return call("POST", clubPath(null, "/players/candidates"), body).then(function (d) {
        return listOf(d.candidates, function (c) {
          if (!isPlain(c) || !idOf(c.playerId)) return null;
          return { playerId: c.playerId, name: txt(c.name) || "", match: listOf(c.match, function (m) { return ["email", "phone", "name"].indexOf(m) !== -1 ? m : null; }),
            automatic: c.automatic === true, onThisRoster: c.onThisRoster === true, clubs: listOf(c.clubs, clubRef), rating: numOr(c.rating, null), ratingGames: numOr(c.ratingGames, 0) };
        });
      });
    },
    // onto the roster: { name, email?, phone? } or { name, playerId } -> { player, matched: "new" | "auto" | "existing" }
    addPlayer: function (body, spaceId) {
      return call("POST", clubPath(spaceId, "/players"), body).then(function (d) {
        var p = rosterEntry(d.player);
        if (!p) throw apiError(-1, { error: "unavailable" });
        return { player: p, matched: ["new", "auto", "existing", "asked"].indexOf(d.matched) !== -1 ? d.matched : "new", pending: d.pending === true };
      });
    },
    updatePlayer: function (playerId, body, spaceId) {
      return call("POST", clubPath(spaceId, "/players/" + encodeURIComponent(playerId) + "/update"), body).then(function (d) { return rosterEntry(d.player); });
    },
    sessions: function (limit) {
      return call("GET", clubPath(null, "/sessions" + q({ limit: limit }))).then(function (d) { return listOf(d.sessions, sessionOf); });
    },
    // a session ({ kind: "day", day } is that day's: found or made) -> session
    startSession: function (body, spaceId) {
      return call("POST", clubPath(spaceId, "/sessions"), body).then(function (d) {
        var s = sessionOf(d.session);
        if (!s) throw apiError(-1, { error: "unavailable" });
        return s;
      });
    },
    // a finished game (docs/clubs-api.md "Game record") -> { gameId, duplicate, ratingsPending } (how: { keepalive } -
    // sent as the page is hidden or left, C4). A rack another device already scored rejects with code "duplicate" and
    // the stored game's id (err.gameId); a player Playing at another table, "player_at_other_table" (err.players)
    postGame: function (spaceId, body, how) {
      return call("POST", clubPath(spaceId, "/games"), body, how).then(function (d) {
        return { gameId: isPlain(d.game) ? idOf(d.game.id) : null, sessionId: isPlain(d.game) ? idOf(d.game.sessionId) : null, duplicate: d.duplicate === true,
          voided: isPlain(d.game) && d.game.voided === true, ratingsPending: d.ratingsPending === true };
      });
    },
    // a game's balls left and skunk, after it (C4: the game went the moment it was won) -> true
    updateGame: function (spaceId, gameId, body, how) {
      return call("POST", clubPath(spaceId, "/games/" + encodeURIComponent(gameId) + "/update"), body, how).then(function () { return true; });
    },
    // 🎱 the Club's live tables (this device's says mine) -> [table]
    tables: function (device, spaceId) {
      return call("GET", clubPath(spaceId, "/tables" + q({ device: device }))).then(function (d) { return listOf(d.tables, tableOf); });
    },
    // this device's table tonight: the one it scores, else a new one -> { table, created }
    openTable: function (body, spaceId) {
      return call("POST", clubPath(spaceId, "/tables"), body).then(function (d) {
        var t = tableOf(d.table);
        if (!t) throw apiError(-1, { error: "unavailable" });
        return { table: t, created: d.created === true };
      });
    },
    // who is Playing at this device's table now (its heartbeat too) -> table; rejects "player_at_other_table"
    // (err.players) or "not_scorer" (err.table, err.ended)
    seatTable: function (tableId, body, spaceId, how) {
      return call("POST", clubPath(spaceId, "/tables/" + encodeURIComponent(tableId) + "/seats"), body, how).then(function (d) { return tableOf(d.table); });
    },
    takeOverTable: function (tableId, body, spaceId) {
      return call("POST", clubPath(spaceId, "/tables/" + encodeURIComponent(tableId) + "/take-over"), body).then(function (d) { return tableOf(d.table); });
    },
    // 🌙 its night over (this device's table: body.device), or a manager's Close -> table
    endTable: function (tableId, body, spaceId, how) {
      return call("POST", clubPath(spaceId, "/tables/" + encodeURIComponent(tableId) + "/end"), body, how).then(function (d) { return tableOf(d.table); });
    },
    gameIdByClientId: function (spaceId, clientId) {
      return call("GET", clubPath(spaceId, "/games" + q({ clientId: clientId, limit: 1 }))).then(function (d) {
        var g = Array.isArray(d.games) ? d.games[0] : null;
        return isPlain(g) ? idOf(g.id) : null;
      });
    },
    // the counted game at that time in the Club (a game is known by its time: another device's, taken back here) -
    // within 4 ms of it: an edited game sent again may sit a millisecond or two later (app.js clubPostOne)
    gameIdAt: function (spaceId, ms) {
      return call("GET", clubPath(spaceId, "/games" + q({ from: ms, to: ms + 4, limit: 5 }))).then(function (d) {
        var g = (Array.isArray(d.games) ? d.games : []).filter(function (x) { return isPlain(x) && x.voided !== true && typeof x.playedAt === "number" && x.playedAt >= ms && x.playedAt < ms + 4; })[0];
        return g ? idOf(g.id) : null;
      });
    },
    // a take-back, with why (2026-12-09: "board:undo", "board:fix", "board:winner", "board:reset" - the server needs one)
    // -> { requested: true, needs } when it waits for a manager (202: not this account's to take back alone), else
    // { requested: false }. A server from before then refuses the reason field: it's sent again without one.
    voidGame: function (spaceId, gameId, reason, how) {
      var p = clubPath(spaceId, "/games/" + encodeURIComponent(gameId) + "/void");
      var asked = function (d) { return { requested: !!(d && d.requested === true), needs: d && d.needs === "owner" ? "owner" : "manager" }; };
      if (!reason) return call("POST", p, {}, how).then(asked);
      return call("POST", p, { reason: reason }, how).then(asked, function (err) {
        if (err && err.status === 400 && err.field === "reason" && err.code === "invalid_input") return call("POST", p, {}, how).then(asked);
        throw err;
      });
    },
    // a Club's Leaderboard over [from, to) (this Club's, or `spaceId`'s - one of mine) - each player's games for the
    // other ranking methods with it, and `club`: the rating from that Club's games alone (null from a server before it)
    leaderboard: function (from, to, spaceId) {
      return call("GET", clubPath(spaceId, "/leaderboard" + q({ from: from, to: to, games: 1 }))).then(leaderboardOf);
    },
    // 🏛 Every Club: every Club of mine together over [from, to) - the one rating, no `club`
    leaderboardEvery: function (from, to) {
      return call("GET", "leaderboard" + q({ from: from, to: to, games: 1 })).then(leaderboardOf);
    },
    // a player's history (newest first, a page at a time) - only what the server lets this account see
    history: function (playerId, cursor, limit) {
      return call("GET", "players/" + encodeURIComponent(playerId) + "/history" + q({ cursor: cursor, limit: limit })).then(function (d) {
        return { player: summaryOf(d.player), scope: d.scope === "all" ? "all" : "clubs", games: listOf(d.games, historyGame), cursor: cursorOf(d.cursor) };
      });
    },
    headToHead: function (playerId, otherId, cursor) {
      return call("GET", "players/" + encodeURIComponent(playerId) + "/head-to-head/" + encodeURIComponent(otherId) + q({ cursor: cursor, limit: 50 })).then(function (d) {
        var t = isPlain(d.totals) ? d.totals : {};
        return { player: nameRef(d.player), other: nameRef(d.other), totals: { games: numOr(t.games, 0), wins: numOr(t.wins, 0), losses: numOr(t.losses, 0), together: numOr(t.together, 0), togetherWins: numOr(t.togetherWins, 0) },
          games: listOf(d.games, historyGame), cursor: cursorOf(d.cursor) };
      });
    },
    // 💾 a local backup into the database: a staged import (a temporary Club only its uploader sees), its parts
    startImport: function (label, timeZone) {
      return call("POST", "imports", { label: label, timeZone: timeZone }).then(function (d) {
        var i = isPlain(d.import) ? d.import : null;
        if (!i || !idOf(i.id)) throw apiError(-1, { error: "unavailable" });
        return { id: i.id };
      });
    },
    importPart: function (importId, part) {
      return call("POST", "imports/" + encodeURIComponent(importId) + "/batches", part).then(function (d) {
        var i = isPlain(d.import) ? d.import : {};
        return { games: numOr(i.games, 0), players: numOr(i.players, 0), skipped: numOr(d.skipped, 0) };
      });
    },
    discardImport: function (importId) {
      return call("POST", "imports/" + encodeURIComponent(importId) + "/discard", {});
    }
  };

  // ---------------------------------------------------------------- 🛟 a way out
  // (security review 2026-12-06) A session's data comes from other people's devices. A value whose shape
  // the checks let through but a screen can't take would stop the app's start on this device - at every
  // start, as the data stays - and with it the syncing that could bring the fix. So on a device working
  // from a session, when the app hasn't come up (start()) a moment after an error, or long after the page
  // loaded: the syncing starts anyway (pulls only - the session's managers' fix comes in, and the page
  // opens again with it), and a bar says so, with 🔄 Try again (the board - not the address's page, which
  // may be the one that broke) and 📱 Back to this device (this device's copy of the session's data
  // cleared - the session stays online; changes not sent yet saved to a file first).
  var appUp = false, rescueMode = false, rescueEl = null;
  var RESCUE_WORDS = {
    title: "⚠️ This session's data stopped the app from opening on this device.",
    help: "Its managers can put it right: this device takes the fix in by itself. Or work from this device without it.",
    retry: "🔄 Try again",
    local: "📱 Back to this device",
    confirm: "Clear this session's data from this device? The session stays online, and you can switch to it again later. Changes not sent yet are saved to a file first.",
    yes: "Clear it and open",
    cancel: "Cancel"
  };
  function rescueWords() {
    var w = {};
    Object.keys(RESCUE_WORDS).forEach(function (k) { w[k] = RESCUE_WORDS[k]; });
    try {
      var t = cfg && cfg.rescueWords ? cfg.rescueWords() : null;
      if (t) Object.keys(w).forEach(function (k) { if (typeof t[k] === "string" && t[k] && !/^cloud\./.test(t[k])) w[k] = t[k]; });
    } catch (e) {}
    return w;
  }
  function watchStart() {
    var r = loadRecord();
    if (r.mode !== "online" || !r.space) return;
    var soon = function () { setTimeout(function () { if (!appUp) rescue(); }, 1500); };
    window.addEventListener("error", function (e) { if (!appUp && e && e.message) soon(); });
    window.addEventListener("unhandledrejection", function () { if (!appUp) soon(); });
    var late = function () { setTimeout(function () { if (!appUp) rescue(); }, 20000); };
    if (document.readyState === "complete") late();
    else window.addEventListener("load", late);
  }
  // (err: app.js's start threw - see its boot() guard)
  function rescue(err) {
    if (rescueEl || (appUp && !err)) return;
    var r = loadRecord();
    if (r.mode !== "online" || !r.space) return;
    rescueMode = true;
    if (cfg && !started) {
      rec = r;
      started = true;
      installHooks();
      seekLeadership();
    } else if (cfg) syncNow();
    showRescue();
  }
  function showRescue() {
    if (rescueEl || !document.body) return;
    var w = rescueWords();
    var el = function (tag, text, id) {
      var n = document.createElement(tag);
      if (text !== undefined) n.textContent = text;
      if (id) n.id = id;
      return n;
    };
    var btn = function (text, id, primary) {
      var b = el("button", text, id);
      b.type = "button";
      b.className = "btn " + (primary ? "btn-primary" : "btn-ghost");
      b.style.cssText = "min-height:48px;padding:0 18px;margin:6px 10px 0 0;font:inherit;font-weight:700;border-radius:10px;cursor:pointer;" +
        (primary ? "background:var(--accent,#e8b923);color:var(--on-accent,#241a00);border:1px solid var(--accent,#e8b923)" : "background:transparent;color:inherit;border:1px solid var(--border,#7a4a4a)");
      return b;
    };
    var bar = el("div", undefined, "cloud-rescue");
    bar.setAttribute("role", "alertdialog");
    bar.setAttribute("aria-labelledby", "cloud-rescue-title");
    bar.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:2147483000;box-sizing:border-box;max-height:80vh;overflow:auto;padding:16px;" +
      "background:var(--bg-card,#2e1414);color:var(--text,#f6efe9);border-top:3px solid var(--accent,#e8b923);box-shadow:0 -10px 30px rgba(0,0,0,.55);font:18px/1.35 system-ui,-apple-system,sans-serif";
    var title = el("p", w.title, "cloud-rescue-title");
    title.style.cssText = "margin:0 0 6px;font-weight:800;font-size:20px";
    var help = el("p", w.help);
    help.style.cssText = "margin:0 0 4px";
    var row = el("div");
    var retry = btn(w.retry, "btn-cloud-rescue-retry", true);
    var local = btn(w.local, "btn-cloud-rescue-local", false);
    row.appendChild(retry);
    row.appendChild(local);
    var ask = el("div", undefined, "cloud-rescue-confirm");
    ask.hidden = true;
    var askText = el("p", w.confirm);
    askText.style.cssText = "margin:12px 0 4px";
    var yes = btn(w.yes, "btn-cloud-rescue-yes", true);
    var cancel = btn(w.cancel, "btn-cloud-rescue-cancel", false);
    ask.appendChild(askText);
    ask.appendChild(yes);
    ask.appendChild(cancel);
    [title, help, row, ask].forEach(function (n) { bar.appendChild(n); });
    // (the board, not the address's own page: that page may be the one the data broke)
    retry.addEventListener("click", function () { location.replace(location.pathname + location.search); });
    local.addEventListener("click", function () { ask.hidden = false; yes.focus(); });
    cancel.addEventListener("click", function () { ask.hidden = true; local.focus(); });
    yes.addEventListener("click", function () {
      yes.disabled = true;
      leaveSessionData().then(null, function () {}).then(function () { location.replace(location.pathname + location.search); });
    });
    document.body.appendChild(bar);
    rescueEl = bar;
    try { retry.focus({ preventScroll: true }); } catch (e) {}
  }
  function hideRescue() {
    if (rescueEl && rescueEl.parentNode) rescueEl.parentNode.removeChild(rescueEl);
    rescueEl = null;
    rescueMode = false;
  }
  // 📱 Back to this device, from the 🛟 bar: this device's copy of the session's data cleared (every key it
  // synced - the app's list when it got that far, else the keys the record has a synced value of; never the
  // record's versions alone: those list whatever the session holds, a document named like a device setting
  // too), the device on its own again. Changes not sent yet go to a file first.
  function leaveSessionData() {
    var r = loadRecord();
    // (the record's keys are documents' - "private:<key>" for a managers-only one: its local key here)
    var known = Object.keys(lsKeySet).concat(Object.keys(r.hashes).map(localOf)).filter(function (k) {
      return DOC_KEY_RE.test(k) && !PART_RE.test(k) && !SECRET_RE.test(k) && k !== RECORD_KEY && k !== LEASE_KEY && k !== GEN_KEY;
    });
    var lsKeys = uniq(known.filter(function (k) { return k.indexOf(BIG_PREFIX) !== 0; }));
    var bigNames = uniq(Object.keys(bigNameSet).concat(known.filter(function (k) { return k.indexOf(BIG_PREFIX) === 0; }).map(function (k) { return k.slice(BIG_PREFIX.length); })))
      .filter(function (n) { return /^[A-Za-z0-9]{1,60}$/.test(n); });
    var store = window.PMCBigStore;
    var pending = r.pending.map(localOf);
    var save = !pending.length ? Promise.resolve() : Promise.all(pending.map(function (k) {
      if (k.indexOf(BIG_PREFIX) === 0) return store ? store.load(k.slice(BIG_PREFIX.length), null).then(null, function () { return null; }) : Promise.resolve(null);
      return Promise.resolve(lsGet(k));
    })).then(function (vals) {
      var out = { savedAt: new Date().toISOString(), session: r.space ? r.space.name : "", notSentYet: {} };
      pending.forEach(function (k, i) { if (vals[i] !== null && vals[i] !== undefined) out.notSentYet[k] = vals[i]; });
      try {
        var url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }));
        var a = document.createElement("a");
        a.href = url;
        a.download = "pool-master-counter-not-sent-" + out.savedAt.replace(/[:.]/g, "-") + ".json";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 1000);
      } catch (e) {}
      return wait(600);
    });
    return save.then(function () {
      stopSync();
      applying++;
      lsKeys.forEach(lsRemove);
      var bigs = store ? bigNames.map(function (n) { return Promise.resolve((rawBigSet || store.set).call(store, n, null)).then(null, function () {}); }) : [];
      return Promise.all(bigs).then(function () {
        applying--;
        rec = freshRecord();
        saveRecord();
        started = false;
        hideRescue();
        return baseClear();
      }, function () { applying--; });
    });
  }

  // ---------------------------------------------------------------- start-up
  function init(c) {
    cfg = c || {};
    lsKeySet = {};
    bigNameSet = {};
    (cfg.lsKeys || []).forEach(function (k) { if (typeof k === "string" && DOC_KEY_RE.test(k) && !SECRET_RE.test(k)) lsKeySet[k] = true; });
    (cfg.bigNames || []).forEach(function (n) { if (typeof n === "string" && /^[A-Za-z0-9]{1,60}$/.test(n)) bigNameSet[n] = true; });
    privateLocal = {};
    droppedKeys = {};
    (cfg.privateKeys || []).forEach(function (k) { if (typeof k === "string" && (lsKeySet[k] === true || isBigLocal(k))) privateLocal[k] = true; });
    (cfg.droppedKeys || []).forEach(function (k) { if (typeof k === "string" && DOC_KEY_RE.test(k) && !lsKeySet[k] && !SECRET_RE.test(k)) droppedKeys[k] = true; });
    rec = loadRecord();
    if (online()) {
      // (hooked before anything else is saved: a player's device refuses its own saves from the start)
      started = true;
      installHooks();
    }
    document.addEventListener("pointerdown", function () { lastInputAt = Date.now(); }, true);
    document.addEventListener("keydown", function () { lastInputAt = Date.now(); }, true);
    // (text that comes without a key: dictation, a paste, the keyboard's suggestions - 2026-12-18: what's left alone
    // for a while no longer holds the other devices' changes back, so "being typed" has to see these too)
    document.addEventListener("input", function () { lastInputAt = Date.now(); }, true);
    listenTabs();
    // (on whenever this device is online - from the start, or from a session made or picked later)
    document.addEventListener("visibilitychange", function () {
      if (!online()) return;
      // (back to the app: at once; leaving it: what's waiting goes now)
      schedule(document.visibilityState === "hidden" ? (rec.pending.length ? 0 : HIDDEN_POLL_MS) : 0);
    });
    window.addEventListener("focus", function () { if (online()) schedule(0); });
    window.addEventListener("online", function () { if (online()) { failures = 0; schedule(0); } });
    window.addEventListener("offline", function () { if (online()) setState("offline", "network"); });
  }
  function start() {
    appUp = true;
    // (🛟 shown while the app was slow to come up, or after an error that didn't stop it: it's up - gone again)
    if (rescueEl) hideRescue();
    if (!cfg || !online()) { setState("off", null); return; }
    started = true;
    installHooks();
    setState(rec.phase === "uploading" ? "uploading" : "syncing", null);
    seekLeadership();
  }
  function lastInput() {
    return lastInputAt;
  }

  window.PMCCloud = {
    RECORD_KEY: RECORD_KEY,
    init: init,
    start: start,
    status: status,
    record: function () { return JSON.parse(JSON.stringify(rec)); },
    isOnline: online,
    isReadOnly: readOnly,
    available: available,
    me: me,
    api: api,
    spaces: spaces,
    requests: requests,
    join: join,
    requestInvite: requestInvite,
    inviteRequests: inviteRequests,
    cancelInviteRequest: cancelInviteRequest,
    askManager: askManager,
    cancelRequest: cancelRequest,
    // 📲 Host a game (2026-12-29): the Club's code and pending requests for its admins, ✅ / ✖, the role now
    spaceView: spaceView,
    decideRequest: decideRequest,
    checkRole: checkRole,
    leave: leave,
    create: create,
    freshClub: freshClub,
    club: club,
    // 🎱 which table's board this device shows (1: the scoreboard's own document), and whether it only watches it
    board: {
      set: setBoard,
      number: function () { return boardNo(); },
      watch: watchBoard,
      watching: function () { return online() && rec.watch === true; }
    },
    use: use,
    goLocal: goLocal,
    forget: forget,
    syncNow: syncNow,
    keptList: keptList,
    keptGet: keptGet,
    keptDrop: keptDrop,
    lastInput: lastInput,
    seenConflicts: function () { if (rec.unseen) { rec.unseen = 0; saveRecord(); emit(); } },
    rescue: rescue,
    _stats: function () { return JSON.parse(JSON.stringify(stats)); },
    _merge3: merge3,
    // (the merge options app.js gave a local key - with _merge3, a probe merges two boards as a sync would)
    _mergeFor: function (localKey) { return cfg && cfg.merge ? cfg.merge[localKey] : undefined; },
    _clean: clean,
    _hash: hash
  };
  watchStart();
})();
