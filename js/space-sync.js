// js/space-sync.js
// 🗄️ The online database (2026-12-06, the owner: "in the full version, I would like the option to be
// using the DB or the local (default) ... all local data should be in the db, including imported
// data"): this device's data kept in step with a shared session ("space") on the accounts backend -
// docs/sessions-api.md is the contract, accounts/ the backend, manage.html / admin.html the pages
// for who's in a session.
//
// The scoreboard itself doesn't change: it reads and writes localStorage and the big store
// (js/big-store.js) as always. This file, loaded after big-store.js and before app.js, watches those
// writes and copies them to the session; and it asks the session what changed, writes that here, and
// reloads the page so the scoreboard reads it. So the board always opens at once from this device's
// copy - with no network too - and catches up.
//
// - What goes online: the keys app.js hands over (configure: its data keys - never the device's own
//   settings, never a key, a token or a secret; the contact sheet only when asked: every member of a
//   session can read what's in it) and the big store's values. A localStorage key is a document of the
//   same name holding the stored string; a big value is "idb:pmc-big:<name>". A value over ~1.3 MB
//   goes in parts (the contract's convention).
// - This device's own data isn't lost by joining a session: it's kept aside (IndexedDB) and put
//   back by useLocal().
// - Two devices changing the same thing at once: the session's version wins here, and the page says so.
// - A player (read-only) never sends anything.
// - A reset on this device (most of the data gone at once) is never sent on by itself: the page asks.
//
// window.PMCSpaceSync: {
//   configure({ keys, big, contactsKey })  - app.js, once: which localStorage keys and big values are data
//   state() → { mode: "local"|"space", spaceId, spaceName, role, contacts, status, lastSyncAt, error, parked }
//     status: "off" (local) | "starting" | "syncing" | "ok" | "offline" | "signedOut" | "gone" | "full" |
//             "reset" (a reset here, not sent: see keepReset / dropReset) | "error"
//   onChange(fn)                           - fn(state) whenever it changes
//   api(method, path, body)                - the backend, as js/account-client.js's
//   available() → Promise<boolean>         - is there an accounts backend on this site
//   me() → Promise<user|null>, spaces() → Promise<{ spaces, siteManager }|{ error }>
//   create(name) → Promise<{ space }|{ error }>
//   useSpace(space, "upload"|"download") → Promise<{ ok }|{ error }>   (download reloads the page)
//   useLocal() → Promise                   - back to this device's own data (reloads)
//   setContacts(on), syncNow(), keepReset(), dropReset()
// }
(function () {
  "use strict";
  var API = "/api/account/";
  var META_KEY = "pmcSpaceSync.v1";
  var SHADOW_KEY = "pmcSpaceSync.shadow.v1";
  var RELOADS_KEY = "pmcSpaceSync.reloads";   // (sessionStorage) when this tab last reloaded for the session
  var NOTICE_KEY = "pmcSpaceSync.notice";     // (sessionStorage) what to say once reloaded
  var BIG_PREFIX = "idb:pmc-big:";
  var DOC_BYTES = 1300000;                    // a document's JSON (the backend refuses over 1,500,000)
  var PART_CHARS = 400000;
  var BATCH_OPS = 90, BATCH_BYTES = 5 * 1024 * 1024;
  var POLL_MS = 6000, POLL_HIDDEN_MS = 30000, PUSH_DELAY_MS = 1500;

  var ls = null;
  try { ls = window.localStorage; } catch (e) { ls = null; }
  var rawSet = Storage.prototype.setItem, rawRemove = Storage.prototype.removeItem, rawClear = Storage.prototype.clear;
  var big = window.PMCBigStore || null;
  var bigSetRaw = big ? big.set : null;

  var cfg = null;                 // { keys: { localStorage key: true }, big: [names], contactsKey }
  var meta = readJson(META_KEY) || { mode: "local" };
  var shadow = readJson(SHADOW_KEY) || {};   // document key → { v: version, h: hash of what's here, parts: { gen, count } }
  var dirty = {};                 // document key → true: changed here, not sent yet
  var st = { status: meta.mode === "space" ? "starting" : "off", lastSyncAt: 0, error: null, parked: false };
  var listeners = [];
  var busy = Promise.resolve();   // one thing at a time
  var pushTimer = null, pollTimer = null, stopped = false, conflictsSeen = 0;

  // ---- small things ----
  function readJson(key) {
    try { var raw = ls && ls.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function saveMeta() { try { rawSet.call(ls, META_KEY, JSON.stringify(meta)); } catch (e) {} }
  function saveShadow() { try { rawSet.call(ls, SHADOW_KEY, JSON.stringify(shadow)); } catch (e) {} }
  function hash(text) {
    // two 32-bit hashes and the length: only to tell "changed" from "the same"
    var a = 2166136261, b = 5381;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 16777619);
      b = (Math.imul(b, 33) + c) | 0;
    }
    return text.length + ":" + (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }
  function utf8Bytes(text) {
    var n = 0;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      n += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c <= 0xdbff ? (i++, 4) : 3;
    }
    return n;
  }
  function b64url(text) {
    return btoa(unescape(encodeURIComponent(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64url(text) {
    try { return decodeURIComponent(escape(atob(text.replace(/-/g, "+").replace(/_/g, "/")))); } catch (e) { return null; }
  }
  // a localStorage key as a document key (and back)
  function docKeyOf(lsKey) {
    return /^[A-Za-z0-9._:-]{1,200}$/.test(lsKey) && !/^(idb|b64):/.test(lsKey) ? lsKey : "b64:" + b64url(lsKey);
  }
  function lsKeyOf(docKey) {
    return docKey.indexOf("b64:") === 0 ? unb64url(docKey.slice(4)) : docKey;
  }
  // what a document key is here: { ls: key } / { big: name } / null (not this app's data, or not kept online)
  function place(docKey) {
    if (!cfg || docKey.indexOf(":part:") !== -1) return null;
    if (docKey.indexOf(BIG_PREFIX) === 0) {
      var name = docKey.slice(BIG_PREFIX.length);
      return cfg.big.indexOf(name) !== -1 ? { big: name } : null;
    }
    var k = lsKeyOf(docKey);
    if (k === null || !cfg.keys[k]) return null;
    if (k === cfg.contactsKey && !meta.contacts) return null;
    return { ls: k };
  }
  function allDocKeys() {
    if (!cfg) return [];
    var out = Object.keys(cfg.keys).filter(function (k) { return k !== cfg.contactsKey || meta.contacts; }).map(docKeyOf);
    return out.concat(cfg.big.map(function (n) { return BIG_PREFIX + n; }));
  }
  function canWrite() { return meta.role === "owner" || meta.role === "manager" || meta.siteManager === true; }
  function active() { return !!cfg && meta.mode === "space" && !!meta.spaceId && !stopped; }
  function set(status, error) {
    st.status = status;
    st.error = error || null;
    emit();
  }
  function emit() {
    var s = state();
    listeners.forEach(function (fn) { try { fn(s); } catch (e) {} });
  }
  function state() {
    return { mode: meta.mode === "space" ? "space" : "local", spaceId: meta.spaceId || null, spaceName: meta.spaceName || "", role: meta.role || null,
      siteManager: !!meta.siteManager, contacts: !!meta.contacts, status: st.status, lastSyncAt: st.lastSyncAt, error: st.error, parked: st.parked, conflicts: conflictsSeen };
  }
  function notice(key) { try { sessionStorage.setItem(NOTICE_KEY, key); } catch (e) {} }

  // ---- the backend (as js/account-client.js's api) ----
  function api(method, path, body) {
    var opts = { method: method, credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } };
    if (method !== "GET") {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body || {});
    }
    return fetch(API + path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
        if (data !== null && (typeof data !== "object" || Array.isArray(data))) data = null;
        if (res.ok) {
          if (!data && (res.status === 200 || res.status === 201)) return { ok: false, status: res.status, error: { error: "unavailable" } };
          return { ok: true, status: res.status, data: data || {} };
        }
        var err = data && typeof data.error === "string" ? data : { error: res.status === 429 ? "rate_limited" : res.status === 500 ? "server_error" : "unavailable" };
        if (res.status === 429 && typeof err.retryAfter !== "number") {
          var h = res.headers.get("Retry-After");
          if (h && /^\d+$/.test(h)) err.retryAfter = Number(h);
        }
        return { ok: false, status: res.status, error: err };
      });
    }, function () {
      return { ok: false, status: 0, error: { error: "network" } };
    });
  }
  var availablePromise = null;
  function available() {
    if (!availablePromise) {
      // → true | false (no accounts backend on this site) | "soon" (the backend is there, without the
      //   sessions yet: an older version answers "no such endpoint" where a current one says "not signed in")
      availablePromise = /^https?:$/.test(location.protocol) ? api("GET", "config").then(function (r) {
        if (!r.ok) { availablePromise = null; return false; }
        return api("GET", "spaces").then(function (s) {
          if (!s.ok && s.status === 404) return "soon";
          if (!s.ok && (s.status === 0 || s.status >= 500)) availablePromise = null;
          return true;
        });
      }) : Promise.resolve(false);
    }
    return availablePromise;
  }
  function me() {
    return api("GET", "me").then(function (r) { return r.ok && r.data.user ? r.data.user : null; });
  }

  // ---- this device's copy ----
  // → Promise<{ value }|null> (null: not here). A localStorage key's value is its string.
  function readLocal(docKey) {
    var p = place(docKey);
    if (!p) return Promise.resolve(null);
    if (p.ls) {
      var raw = null;
      try { raw = ls.getItem(p.ls); } catch (e) {}
      return Promise.resolve(raw === null ? null : { value: raw });
    }
    if (!big) return Promise.resolve(null);
    return big.load(p.big, undefined).then(function (v) { return v === undefined || v === null ? null : { value: v }; }, function () { return null; });
  }
  // writes a document's value here (null: removes it) → Promise<changed>
  function writeLocal(docKey, found) {
    var p = place(docKey);
    if (!p) return Promise.resolve(false);
    if (p.ls) {
      var now = null;
      try { now = ls.getItem(p.ls); } catch (e) {}
      if (found === null) {
        if (now === null) return Promise.resolve(false);
        rawRemove.call(ls, p.ls);
        return Promise.resolve(true);
      }
      if (typeof found.value !== "string" || found.value === now) return Promise.resolve(false);
      try {
        rawSet.call(ls, p.ls, found.value);
      } catch (e) {
        set("full", { error: "device_storage_full" });
        return Promise.resolve(false);
      }
      return Promise.resolve(true);
    }
    if (!big) return Promise.resolve(false);
    return readLocal(docKey).then(function (here) {
      var a = here ? JSON.stringify(here.value) : null, b = found ? JSON.stringify(found.value) : null;
      if (a === b) return false;
      return bigSetRaw.call(big, p.big, found ? found.value : undefined).then(function () { return true; }, function () { set("full", { error: "device_storage_full" }); return false; });
    });
  }

  // ---- watching the writes ----
  function touched(lsKey) {
    if (meta.mode !== "space") return;
    if (big && lsKey === big.GEN_KEY) { // (an import switched the big store's generation: all of it changed)
      if (cfg) cfg.big.forEach(function (n) { dirty[BIG_PREFIX + n] = true; });
    } else {
      dirty[docKeyOf(lsKey)] = true;
    }
    schedulePush();
  }
  if (ls) {
    Storage.prototype.setItem = function (k, v) {
      rawSet.call(this, k, v);
      if (this === ls) touched(String(k));
    };
    Storage.prototype.removeItem = function (k) {
      rawRemove.call(this, k);
      if (this === ls) touched(String(k));
    };
    Storage.prototype.clear = function () {
      if (this !== ls) { rawClear.call(this); return; }
      rawClear.call(this);
      saveMeta(); // (which session this device is in outlives a reset - what's sent of it is asked: "reset")
      saveShadow();
      if (meta.mode === "space") { allDocKeys().forEach(function (k) { dirty[k] = true; }); schedulePush(); }
    };
  }
  if (big) {
    big.set = function (name, value, g) {
      var done = bigSetRaw.apply(big, arguments);
      if (meta.mode === "space" && (g === undefined || g === big.gen())) { dirty[BIG_PREFIX + name] = true; schedulePush(); }
      return done;
    };
  }

  // ---- sending ----
  function schedulePush() {
    if (pushTimer || !active()) return;
    pushTimer = setTimeout(function () { pushTimer = null; queue(push); }, PUSH_DELAY_MS);
  }
  function queue(fn) {
    busy = busy.then(fn, fn).catch(function () {});
    return busy;
  }
  // a value as documents: [{ key, value }] - one, or its parts then the manifest
  function docsFor(docKey, value) {
    var text = JSON.stringify(value);
    if (utf8Bytes(text) <= DOC_BYTES) return { docs: [{ key: docKey, value: value }], hash: hash(text), parts: null };
    var gen = Math.random().toString(36).slice(2, 10) + Date.now().toString(36), chunks = [];
    for (var i = 0; i < text.length;) {
      var end = Math.min(text.length, i + PART_CHARS);
      var c = text.charCodeAt(end - 1);
      if (end < text.length && c >= 0xd800 && c <= 0xdbff) end -= 1; // (never between the halves of a pair)
      chunks.push(text.slice(i, end));
      i = end;
    }
    var docs = chunks.map(function (chunk, n) { return { key: docKey + ":part:" + gen + ":" + n, value: chunk, part: true }; });
    docs.push({ key: docKey, value: { $pmcParts: { v: 1, gen: gen, count: chunks.length, length: text.length } } });
    return { docs: docs, hash: hash(text), parts: { gen: gen, count: chunks.length } };
  }
  function partKeys(docKey, parts) {
    var out = [];
    for (var i = 0; parts && i < parts.count; i++) out.push(docKey + ":part:" + parts.gen + ":" + i);
    return out;
  }
  // what the backend said that ends it for now → true (handled)
  function failed(r) {
    var code = r.error && r.error.error;
    if (code === "not_signed_in" || code === "email_not_verified") { set("signedOut"); return true; }
    if (code === "not_found") { gone(); return true; }
    if (code === "quota_exceeded" || code === "storage_full" || code === "limit_reached") { set("full", r.error); return true; }
    if (code === "forbidden") { // (no longer a manager: read-only from here)
      meta.role = "player"; meta.siteManager = false; saveMeta();
      set("ok");
      return true;
    }
    set(code === "network" || code === "unavailable" || code === "rate_limited" || code === "busy" ? "offline" : "error", r.error);
    return true;
  }
  // no longer a member (or the session was deleted): back to this device's own data
  function gone() {
    stopped = true;
    notice("gone");
    useLocalNow().then(function () { location.reload(); });
  }

  function push() {
    if (!active() || !canWrite() || st.status === "reset" || st.status === "signedOut") return Promise.resolve();
    var keys = Object.keys(dirty).filter(function (k) { return !!place(k); });
    Object.keys(dirty).forEach(function (k) { delete dirty[k]; });
    if (!keys.length) return Promise.resolve();
    return Promise.all(keys.map(function (k) { return readLocal(k).then(function (found) { return { key: k, found: found }; }); })).then(function (items) {
      var changes = [];
      items.forEach(function (it) {
        var sh = shadow[it.key];
        if (!it.found) { if (sh && sh.h !== "-") changes.push({ key: it.key, del: true }); return; }
        var made = docsFor(it.key, it.found.value);
        if (!sh || sh.h !== made.hash) changes.push({ key: it.key, made: made });
      });
      if (!changes.length) return;
      // a reset here (most of what the session holds gone at once) isn't sent on by itself
      var dels = changes.filter(function (c) { return c.del; }).length;
      var held = Object.keys(shadow).filter(function (k) { return shadow[k].h !== "-"; }).length;
      if (dels >= 2 && dels * 2 >= held) {
        changes.forEach(function (c) { dirty[c.key] = true; });
        set("reset");
        return;
      }
      set("syncing");
      return sendChanges(changes).then(function (ok) {
        if (ok) { st.lastSyncAt = Date.now(); set("ok"); }
      });
    });
  }
  // → Promise<all sent>
  function sendChanges(changes) {
    var ops = [], old = [];
    changes.forEach(function (c) {
      var sh = shadow[c.key] || { v: 0 };
      if (c.del) ops.push({ base: c.key, op: { key: c.key, baseVersion: sh.v || 0, "delete": true } });
      else c.made.docs.forEach(function (d) { ops.push({ base: c.key, made: c.made, part: !!d.part, op: { key: d.key, baseVersion: d.part ? 0 : sh.v || 0, value: d.value } }); });
      if (sh.parts) old = old.concat(partKeys(c.key, sh.parts));
    });
    var batches = [], cur = [], bytes = 0;
    ops.forEach(function (o) {
      var size = o.op["delete"] ? 100 : utf8Bytes(JSON.stringify(o.op.value)) + 200;
      if (cur.length && (cur.length >= BATCH_OPS || bytes + size > BATCH_BYTES)) { batches.push(cur); cur = []; bytes = 0; }
      cur.push(o);
      bytes += size;
    });
    if (cur.length) batches.push(cur);
    var all = true;
    function next(i) {
      if (i >= batches.length) return Promise.resolve();
      return sendBatch(batches[i]).then(function (ok) {
        if (!ok) { all = false; batches.slice(i).forEach(function (b) { b.forEach(function (o) { dirty[o.base] = true; }); }); return; }
        return next(i + 1);
      });
    }
    return next(0).then(function () {
      saveShadow();
      if (all && old.length) return dropParts(old).then(function () { return true; });
      return all;
    });
  }
  function sendBatch(batch, tries) {
    return api("POST", "spaces/" + meta.spaceId + "/docs/write", { ops: batch.map(function (o) { return o.op; }) }).then(function (r) {
      if (r.ok) {
        var docs = r.data.docs || [];
        batch.forEach(function (o, i) {
          if (o.part || !docs[i]) return;
          shadow[o.base] = o.op["delete"] ? { v: docs[i].version, h: "-" } : { v: docs[i].version, h: o.made.hash, parts: o.made.parts || undefined };
        });
        return true;
      }
      if (r.status === 409 && r.error.error === "conflict" && Array.isArray(r.error.conflicts) && (tries || 0) < 3) {
        // changed on another device meanwhile: the session's version wins here; the rest is sent again
        var lost = {};
        return r.error.conflicts.reduce(function (p, doc) {
          return p.then(function () {
            if (!doc || typeof doc.key !== "string") return;
            var base = doc.key.split(":part:")[0];
            lost[base] = true;
            if (doc.key !== base) return;
            return applyRemote(doc.valueOmitted ? null : doc, doc.key).then(function (changed) { if (changed) reloadSoon("conflict"); });
          });
        }, Promise.resolve()).then(function () {
          var rest = batch.filter(function (o) { return !lost[o.base]; });
          return rest.length ? sendBatch(rest, (tries || 0) + 1) : true;
        });
      }
      failed(r);
      return false;
    });
  }
  // the parts of the generation before, now nobody's
  function dropParts(keys) {
    return api("POST", "spaces/" + meta.spaceId + "/docs/get", { keys: keys.slice(0, 100) }).then(function (r) {
      if (!r.ok) return;
      var ops = (r.data.docs || []).filter(function (d) { return d && !d.deleted; }).map(function (d) { return { key: d.key, baseVersion: d.version, "delete": true }; });
      if (!ops.length) return;
      return api("POST", "spaces/" + meta.spaceId + "/docs/write", { ops: ops }).then(function () {
        if (keys.length > 100) return dropParts(keys.slice(100));
      });
    });
  }

  // ---- receiving ----
  // a manifest's value, its parts read and joined → Promise<value> (rejects when they can't be had)
  function joinParts(docKey, manifest, tries) {
    var keys = partKeys(docKey, manifest), got = {};
    function fetchSome(want) {
      if (!want.length) return Promise.resolve();
      return api("POST", "spaces/" + meta.spaceId + "/docs/get", { keys: want.slice(0, 100) }).then(function (r) {
        if (!r.ok) throw new Error("parts");
        (r.data.docs || []).forEach(function (d) { if (d && !d.deleted && typeof d.value === "string") got[d.key] = d.value; });
        var left = want.slice(100).concat((r.data.omitted || []).filter(function (k) { return want.indexOf(k) !== -1; }));
        if (left.length === want.length) throw new Error("parts");
        return fetchSome(left);
      });
    }
    return fetchSome(keys).then(function () {
      var text = keys.map(function (k) { return got[k]; }).join("");
      if (keys.some(function (k) { return got[k] === undefined; }) || text.length !== manifest.length) {
        // (replaced meanwhile: the manifest again)
        if ((tries || 0) >= 2) throw new Error("parts");
        return api("POST", "spaces/" + meta.spaceId + "/docs/get", { keys: [docKey] }).then(function (r) {
          var d = r.ok && r.data.docs && r.data.docs[0];
          if (!d || d.deleted || !d.value || !d.value.$pmcParts) throw new Error("parts");
          return joinParts(docKey, d.value.$pmcParts, (tries || 0) + 1);
        });
      }
      return JSON.parse(text);
    });
  }
  // one document from the session written here → Promise<changed here>
  // (doc null: its value didn't come - read again)
  function applyRemote(doc, key) {
    if (!doc) {
      return api("POST", "spaces/" + meta.spaceId + "/docs/get", { keys: [key] }).then(function (r) {
        var d = r.ok && r.data.docs && r.data.docs[0];
        return d ? applyRemote(d, key) : false;
      });
    }
    if (!place(doc.key)) return Promise.resolve(false);
    delete dirty[doc.key];
    // (changed here too since the last time it was the same as the session's: the session's wins - said once reloaded)
    var known = shadow[doc.key];
    var mine = known ? readLocal(doc.key).then(function (here) { return (here ? hash(JSON.stringify(here.value)) : "-") !== known.h; }) : Promise.resolve(false);
    function done(changed) {
      return mine.then(function (edited) { if (changed && edited) conflictsSeen++; return changed; });
    }
    if (doc.deleted) {
      return mine.then(function () { return writeLocal(doc.key, null); }).then(function (changed) { shadow[doc.key] = { v: doc.version, h: "-" }; return done(changed); });
    }
    var manifest = doc.value && typeof doc.value === "object" && doc.value.$pmcParts;
    var valued = manifest && manifest.v === 1 && manifest.count > 0 && manifest.count < 2000 && /^[A-Za-z0-9]+$/.test(String(manifest.gen))
      ? joinParts(doc.key, manifest) : Promise.resolve(doc.value);
    return Promise.all([valued, mine]).then(function (got) {
      var value = got[0];
      return writeLocal(doc.key, { value: value }).then(function (changed) {
        shadow[doc.key] = { v: doc.version, h: hash(JSON.stringify(value)), parts: manifest ? { gen: manifest.gen, count: manifest.count } : undefined };
        return done(changed);
      });
    }, function () { return false; });
  }
  function poll() {
    if (!active() || st.status === "signedOut") return Promise.resolve();
    var any = false;
    function page() {
      return api("GET", "spaces/" + meta.spaceId + "/docs/changes?since=" + (meta.next || 0) + "&limit=200").then(function (r) {
        if (!r.ok) { failed(r); return; }
        if (r.data.resync) return takeAll(false).then(function (changed) { any = any || changed; });
        var docs = (r.data.docs || []).filter(function (d) { return d && typeof d.key === "string" && place(d.key) && (!shadow[d.key] || d.version > shadow[d.key].v); });
        return docs.reduce(function (p, d) {
          return p.then(function () { return applyRemote(d, d.key).then(function (changed) { any = any || changed; }); });
        }, Promise.resolve()).then(function () {
          meta.next = r.data.next;
          saveMeta();
          saveShadow();
          if (r.data.more) return page();
          st.lastSyncAt = Date.now();
          if (st.status !== "reset" && st.status !== "full") set("ok");
        });
      });
    }
    var before = conflictsSeen;
    return page().then(function () { if (any) reloadSoon(conflictsSeen > before ? "conflict" : "updated"); });
  }
  // everything the session holds, written here; what it doesn't hold, removed → Promise<changed here>
  function takeAll(fresh) {
    var latest = {}, cursor = 0;
    function page() {
      return api("GET", "spaces/" + meta.spaceId + "/docs/changes?since=" + cursor + "&limit=200").then(function (r) {
        if (!r.ok) throw r;
        (r.data.docs || []).forEach(function (d) { if (d && typeof d.key === "string" && (!latest[d.key] || d.version >= latest[d.key].version)) latest[d.key] = d; });
        cursor = r.data.next;
        if (r.data.more) return page();
      });
    }
    return page().then(function () {
      var any = false;
      if (fresh) shadow = {};
      return allDocKeys().reduce(function (p, key) {
        return p.then(function () {
          var d = latest[key];
          var step = d ? applyRemote(d, key) : writeLocal(key, null).then(function (changed) { delete shadow[key]; delete dirty[key]; return changed; });
          return step.then(function (changed) { any = any || changed; });
        });
      }, Promise.resolve()).then(function () {
        meta.next = cursor;
        saveMeta();
        saveShadow();
        return any;
      });
    });
  }
  // the scoreboard reads its data when it opens: what came in shows after a reload
  function reloadSoon(why) {
    var times = [];
    try { times = JSON.parse(sessionStorage.getItem(RELOADS_KEY) || "[]"); } catch (e) { times = []; }
    var now = Date.now();
    times = times.filter(function (t) { return now - t < 30000; });
    if (times.length >= 3) { st.error = { error: "stale" }; emit(); return; } // (never a reload loop: the page says to reload)
    times.push(now);
    try { sessionStorage.setItem(RELOADS_KEY, JSON.stringify(times)); } catch (e) {}
    notice(why);
    stopped = true;
    setTimeout(function () { location.reload(); }, 150);
  }

  // ---- this device's own data, kept aside while a session is used ----
  function park(run) {
    return new Promise(function (resolve, reject) {
      var req;
      try { req = indexedDB.open("pmc-space-sync", 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () { req.result.createObjectStore("kv"); };
      req.onerror = function () { reject(req.error || new Error("IndexedDB")); };
      req.onsuccess = function () {
        var db = req.result, tx = db.transaction("kv", "readwrite"), out = run(tx.objectStore("kv"));
        tx.oncomplete = function () { db.close(); resolve(out ? out.result : undefined); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error || new Error("IndexedDB")); };
      };
    });
  }
  function parkLocal() {
    var copy = { savedAt: Date.now(), ls: {}, big: {} };
    Object.keys(cfg.keys).forEach(function (k) {
      try { var v = ls.getItem(k); if (v !== null) copy.ls[k] = v; } catch (e) {}
    });
    return Promise.all(cfg.big.map(function (n) {
      return big ? big.load(n, undefined).then(function (v) { if (v !== undefined && v !== null) copy.big[n] = v; }, function () {}) : null;
    })).then(function () {
      return park(function (store) { store.put(copy, "local-profile"); });
    });
  }
  function useLocalNow() {
    return park(function (store) { return store.get("local-profile"); }).catch(function () { return null; }).then(function (copy) {
      var steps = Promise.resolve();
      if (copy && copy.ls && cfg) {
        Object.keys(cfg.keys).forEach(function (k) {
          try {
            if (Object.prototype.hasOwnProperty.call(copy.ls, k)) rawSet.call(ls, k, copy.ls[k]);
            else rawRemove.call(ls, k);
          } catch (e) {}
        });
        cfg.big.forEach(function (n) {
          steps = steps.then(function () { return big ? bigSetRaw.call(big, n, copy.big ? copy.big[n] : undefined).catch(function () {}) : null; });
        });
        steps = steps.then(function () { return park(function (store) { store.delete("local-profile"); }).catch(function () {}); });
      }
      return steps.then(function () {
        meta = { mode: "local" };
        shadow = {};
        saveMeta();
        saveShadow();
      });
    });
  }

  // ---- switching ----
  function useSpace(space, how) {
    if (!cfg) return Promise.resolve({ error: { error: "not_ready" } });
    if (!space || typeof space.id !== "string") return Promise.resolve({ error: { error: "invalid_input" } });
    var before = { meta: meta, shadow: shadow };
    stopped = true; // (nothing else runs meanwhile)
    return queue(function () {
      meta = { mode: "space", spaceId: space.id, spaceName: String(space.name || ""), role: space.role || null, siteManager: space.siteManager === true, contacts: !!before.meta.contacts, next: 0 };
      shadow = {};
      var work;
      if (how === "upload") {
        if (!canWrite()) return fail({ error: "forbidden" });
        // the session becomes what this device holds: what it held goes, then everything here is sent
        work = clearSpace().then(function () {
          stopped = false;
          saveMeta();
          saveShadow();
          allDocKeys().forEach(function (k) { dirty[k] = true; });
          set("syncing");
          return push().then(function () {
            return api("GET", "spaces/" + space.id + "/docs/changes?since=0&values=0&limit=1").then(function (r) {
              if (r.ok) { meta.next = r.data.seq; saveMeta(); }
              start();
              return st.status === "ok" || st.status === "syncing" ? { ok: true } : { ok: false, error: st.error || { error: "error" } };
            });
          });
        });
      } else {
        // the session's data comes here; this device's own is kept aside first (once)
        var parkedNow = before.meta.mode !== "space";
        var keep = parkedNow ? parkLocal() : Promise.resolve();
        work = keep.then(function () {
          return takeAll(true).then(null, function (r) {
            // (half of it here: this device's own data back - or the session it was in, read again)
            var undo = parkedNow ? useLocalNow() : (meta = before.meta, takeAll(true).then(null, function () {}));
            return Promise.resolve(undo).then(function () { throw r; });
          });
        }).then(function () {
          saveMeta();
          notice("joined");
          setTimeout(function () { location.reload(); }, 100);
          return { ok: true, reloading: true };
        });
      }
      return work.then(null, function (r) { return fail(r && r.error ? r.error : { error: "error" }); });
      function fail(error) {
        meta = before.meta;
        shadow = before.shadow;
        saveMeta();
        saveShadow();
        stopped = false;
        return { error: error };
      }
    });
  }
  // every document the session holds, deleted (a session started again from this device's data)
  function clearSpace() {
    var live = [], cursor = 0;
    function page() {
      return api("GET", "spaces/" + meta.spaceId + "/docs/changes?since=" + cursor + "&values=0&limit=2000").then(function (r) {
        if (!r.ok) throw r;
        var seen = {};
        (r.data.docs || []).forEach(function (d) { seen[d.key] = d; });
        Object.keys(seen).forEach(function (k) { live = live.filter(function (x) { return x.key !== k; }); if (!seen[k].deleted) live.push(seen[k]); });
        cursor = r.data.next;
        if (r.data.more) return page();
      });
    }
    function drop() {
      if (!live.length) return Promise.resolve();
      var some = live.splice(0, BATCH_OPS);
      return api("POST", "spaces/" + meta.spaceId + "/docs/write", { ops: some.map(function (d) { return { key: d.key, baseVersion: d.version, "delete": true }; }) }).then(function (r) {
        if (!r.ok) throw r;
        return drop();
      });
    }
    return page().then(drop);
  }
  function useLocal() {
    stopped = true;
    return queue(function () {
      return useLocalNow().then(function () { location.reload(); });
    });
  }

  // ---- running ----
  function tick() {
    clearTimeout(pollTimer);
    if (!active()) return;
    pollTimer = setTimeout(function () {
      queue(poll).then(function () { return queue(push); }).then(tick, tick);
    }, document.hidden ? POLL_HIDDEN_MS : POLL_MS);
  }
  function start() {
    stopped = false;
    if (!active()) return;
    park(function (store) { return store.get("local-profile"); }).then(function (copy) { st.parked = !!copy; emit(); }, function () {});
    api("GET", "spaces/" + meta.spaceId).then(function (r) {
      if (!r.ok || !r.data.space) { if (!r.ok && r.error.error === "not_found") gone(); return; }
      meta.spaceName = String(r.data.space.name || "");
      meta.role = r.data.space.role || null;
      meta.siteManager = r.data.space.siteManager === true;
      saveMeta();
      emit();
    });
    // (what changed here while nobody watched - another tab, a closed page - shows against the hashes)
    allDocKeys().forEach(function (k) { dirty[k] = true; });
    queue(poll).then(function () { return queue(push); }).then(tick, tick);
  }
  function syncNow() {
    if (!active()) return Promise.resolve();
    if (st.status === "signedOut" || st.status === "offline" || st.status === "full" || st.status === "error") st.status = "starting";
    allDocKeys().forEach(function (k) { dirty[k] = true; });
    return queue(poll).then(function () { return queue(push); }).then(function () { tick(); return state(); });
  }
  document.addEventListener("visibilitychange", function () {
    if (!active()) return;
    if (document.hidden) queue(push);
    else syncNow();
  });
  window.addEventListener("online", function () { if (active()) syncNow(); });

  window.PMCSpaceSync = {
    configure: function (c) {
      var keys = {};
      (c.keys || []).forEach(function (k) { keys[k] = true; });
      cfg = { keys: keys, big: (c.big || []).slice(), contactsKey: c.contactsKey || null };
      start();
    },
    state: state,
    onChange: function (fn) { listeners.push(fn); },
    api: api,
    available: available,
    me: me,
    spaces: function () { return api("GET", "spaces").then(function (r) { return r.ok ? r.data : { error: r.error }; }); },
    create: function (name) { return api("POST", "spaces", { name: name }).then(function (r) { return r.ok ? r.data : { error: r.error }; }); },
    useSpace: useSpace,
    useLocal: useLocal,
    setContacts: function (on) {
      meta.contacts = !!on;
      saveMeta();
      if (cfg && cfg.contactsKey && active()) {
        var key = docKeyOf(cfg.contactsKey);
        if (on) { dirty[key] = true; schedulePush(); }
        // (off: the session's copy goes - it was this device that put it there)
        else if (canWrite() && shadow[key] && shadow[key].h !== "-") {
          var v = shadow[key].v;
          delete shadow[key];
          saveShadow();
          queue(function () { return api("POST", "spaces/" + meta.spaceId + "/docs/write", { ops: [{ key: key, baseVersion: v, "delete": true }] }); });
        }
      }
      emit();
    },
    syncNow: syncNow,
    // a reset on this device, held back: send it on (the session is reset too)...
    keepReset: function () {
      if (st.status !== "reset") return Promise.resolve();
      var keys = Object.keys(dirty).filter(function (k) { return !!place(k); });
      Object.keys(dirty).forEach(function (k) { delete dirty[k]; });
      set("syncing");
      return queue(function () {
        return Promise.all(keys.map(function (k) { return readLocal(k).then(function (found) { return found ? { key: k, made: docsFor(k, found.value) } : { key: k, del: true }; }); })).then(function (changes) {
          changes = changes.filter(function (c) { var sh = shadow[c.key]; return c.del ? sh && sh.h !== "-" : !sh || sh.h !== c.made.hash; });
          return changes.length ? sendChanges(changes) : true;
        }).then(function (ok) { if (ok) { st.lastSyncAt = Date.now(); set("ok"); } });
      });
    },
    // ...or take the session's data again (the reset was this device's only)
    dropReset: function () {
      if (st.status !== "reset") return Promise.resolve();
      Object.keys(dirty).forEach(function (k) { delete dirty[k]; });
      return queue(function () { return takeAll(true); }).then(function () { notice("updated"); location.reload(); });
    },
    // (what the page says once reloaded: "updated" | "conflict" | "joined" | "gone" - read once)
    takeNotice: function () {
      var n = null;
      try { n = sessionStorage.getItem(NOTICE_KEY); sessionStorage.removeItem(NOTICE_KEY); } catch (e) {}
      return n;
    }
  };
})();
