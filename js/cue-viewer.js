// The cue viewer / adjuster - on the recording page (record.html, while it
// records) and the cues page (cues.html). Every cue (a marked moment, kept by
// server/recorder.js) plays straight from the recording - the file still
// being written included - and can be set right by hand: a timeline with the
// cue's span and a little before and after it, its start and end dragged or
// set at the playhead (I / O), nudged a second at a time; then saved, and
// exported - cut out with ffmpeg and downloaded on the spot (also kept in
// the Clips folder).
//
// ⏪ The whole recording (2026-10-30): a timeline of the recording being
// played - the one still being recorded too, start to now - to go back to
// any moment (drag; the last 10 min / hour / all; ±10 s, ±1 min; 🔴 Live) and
// ＋ add a cue there, named after the game being played then (its 🎱 mark).
//
// 🏆 Winning shots (2026-11-12): on each recording, a 30-second clip of the
// winning shot of every game the scoreboard saw won while it ran (on this
// computer - its saved games, js/lib/winning-shots.js), cut into the Clips
// folder and named "winning shot Luc vs Bob-8-Ball-3-2" - green in the list
// and on the timelines.
//
// 🧊 3D scenes in 🎞 One video (2026-12-04): before every checked winning
// shot, ▶ Play's scene of its game from 🧊 The night in 3D (2026-12-05: who
// plays when they changed since the scene before, then "Game N" and the score
// so far - never its winner) - drawn frame by frame here, joined in on the
// computer (see scenesFor).
//
// 🎯 Review shots and 🏁 After the game (2026-12-28): the viewer in two sections that fold (js/fold-sections.js) -
// the player, ⏮ 5 s before the camera's last shot, ⏪ back X s, its speed, the whole recording and the cue being set
// right; then 🏆 the recordings' winning shots, the checked cues exported or made 🎞 one video with its 🎵 music, the
// list and the daily folders. Each says what came of what was done in it on its own line.
//
// PMCCueViewer.mount(container, { compact, sessions, onDelete(cueId) }) ->
// { refresh, select(id), state() }. A cue (🗑 on its row) and a whole
// recording (🗑 on its timeline - to the Trash, with its cues) can be
// deleted, a second click confirming. PMCCueViewer.nameFor(cue) - the cue's name,
// [player]-vs-[opponent]-[game]-[game N of raceto M]-[duration]-[date]-[time]-cued, with
// its own start and length (record.html names new cues with it too).
(function () {
  "use strict";
  var CONTEXT_MS = 30000; // shown before and after a cue on its timeline
  var POLL_MS = 5000;

  function pad2(n) { return String(n).padStart(2, "0"); }
  function durationText(ms) { var s = Math.max(0, Math.round(ms / 1000)); return (s >= 60 ? Math.floor(s / 60) + "m" : "") + pad2(s % 60) + "s"; }
  function stamp(t) { var d = new Date(t); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + "-" + pad2(d.getHours()) + "h" + pad2(d.getMinutes()) + "m" + pad2(d.getSeconds()); }
  // the shooter and who they play against ("Luigi-vs-Bob"); nobody selected:
  // the two sides ("Luc-vs-Bob"), or the table
  function whoOf(c) {
    if (c.player) return c.player + (c.opponent ? "-vs-" + c.opponent : "");
    return c.matchup || "Table";
  }
  function nameFor(c) {
    return [whoOf(c), c.gameLabel, c.position, c.endedAt ? durationText(c.endedAt - c.startedAt) : "", stamp(c.startedAt), "cued"].filter(Boolean).join("-");
  }
  function clockOf(t) { var d = new Date(t); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds()) + "." + Math.floor(d.getMilliseconds() / 100); }
  function len(ms) { if (!(ms >= 0)) return "-"; var s = Math.round(ms / 1000); return (s >= 3600 ? Math.floor(s / 3600) + ":" + pad2(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ":" + pad2(s % 60); }
  function when(t) { var d = new Date(t); return d.toLocaleDateString() + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds()); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  // (the page's words: js/camera-i18n.js's CT when the page has it, else English)
  function tr(key, english, vars) {
    if (window.CT) return window.CT(key, english, vars);
    return String(english).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; });
  }
  // 📊 Usage tracking (js/analytics.js, on the pages that have it - cues.html, record.html): 🎞 One video
  // made, 🔍 the shots looked for - how many, how long; never a name, a file or a folder
  function ga(name, params) {
    try { if (window.PMCAnalytics && window.PMCAnalytics.id()) window.PMCAnalytics.track(name, (typeof params === "function" ? params() : params) || {}); } catch (e) {}
  }
  // (the computer's server - or, on the website, js/rec-store.js answering the same in the page)
  function recFetch(u, o) { return window.PMCRecStore ? window.PMCRecStore.fetch(u, o) : fetch(u, o); }
  function onWebsite() { return !!(window.PMCRecStore && window.PMCRecStore.isLocal()); }
  // (what can't be cut out here: no ffmpeg on the computer - the website cuts its own, js/rec-store.js)
  function noCutWhy() { return onWebsite() ? tr("rec.cutNotOnWebsite", "Cutting clips isn't on the website yet") : "Needs ffmpeg on the computer"; }
  function api(path, body, method) {
    return recFetch(path, { method: method || (body === undefined ? "GET" : "POST"), headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; }); });
  }
  // 🧊 The night in 3D's scripts (js/night-play.js and a view's - 🎞 One video's 3D scenes), fetched only
  // when asked for - the recording page stays light while it records - with this script's own ?v= tag
  var VER = (function () { var s = document.currentScript, m = s && /[?&]v=([^&#]+)/.exec(s.src || ""); return m ? m[1] : ""; })();
  var scripts = {};
  function loadScript(file) {
    if (!scripts[file]) {
      scripts[file] = new Promise(function (resolve, reject) {
        var el = document.createElement("script");
        el.src = file + (VER ? "?v=" + VER : "");
        el.onload = function () { resolve(); };
        el.onerror = function () { delete scripts[file]; reject(new Error(file + " couldn't be loaded")); };
        document.head.appendChild(el);
      });
    }
    return scripts[file];
  }
  // (view: "map" - 🗺️ Map - or "braid" - 🧵 The whole night)
  function night3dScripts(view) {
    return (window.PMCNightPlay ? Promise.resolve() : loadScript("js/night-play.js")).then(function () {
      if (view === "braid") return window.PMCNightBraid ? null : loadScript("js/night-braid.js");
      return window.PMCNightMap ? null : loadScript("js/night-map.js");
    });
  }
  // (the page's language, for the night's date and times)
  function pageLang() { return document.documentElement.lang || navigator.language || "en"; }

  var CSS = [
    ".cv { display: block; }",
    ".cv video { width: 100%; aspect-ratio: 16 / 9; max-height: 52vh; background: #000; border-radius: 12px; display: block; }",
    // (nothing chosen to watch yet: no empty player, no speed buttons - see load())
    ".cv .cv-video:not([src]), .cv .cv-video:not([src]) ~ .cv-speed { display: none; }",
    ".cv .cv-name { font-weight: 800; color: var(--accent, #e8b923); margin: 8px 2px 4px; overflow-wrap: anywhere; min-height: 1.3em; }",
    ".cv .cv-name input { width: 100%; font: inherit; background: #120606; color: inherit; border: 1px solid var(--border, #4a1e1e); border-radius: 8px; padding: 6px 8px; }",
    ".cv .cv-line { position: relative; height: 54px; margin: 10px 0 6px; background: #120606; border-radius: 10px; cursor: pointer; touch-action: none; user-select: none; }",
    ".cv .cv-span { position: absolute; top: 8px; bottom: 8px; background: rgba(232,185,35,0.35); border: 2px solid var(--accent, #e8b923); border-radius: 6px; }",
    ".cv .cv-handle { position: absolute; top: 0; bottom: 0; width: 22px; margin-left: -11px; cursor: ew-resize; display: flex; align-items: center; justify-content: center; }",
    ".cv .cv-handle::after { content: ''; width: 8px; height: 100%; border-radius: 4px; background: var(--accent, #e8b923); box-shadow: 0 0 0 2px #1a0a0a; }",
    ".cv .cv-head { position: absolute; top: -4px; bottom: -4px; width: 3px; margin-left: -1px; background: #fff; pointer-events: none; }",
    ".cv .cv-tick { position: absolute; bottom: 2px; font-size: 0.72rem; color: var(--text-dim, #c9a2a2); transform: translateX(-50%); pointer-events: none; }",
    ".cv .cv-live { position: absolute; top: 0; bottom: 0; right: 0; background: repeating-linear-gradient(45deg, rgba(255,77,77,0.15) 0 6px, transparent 6px 12px); pointer-events: none; }",
    ".cv .cv-marks { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; align-items: center; margin: 6px 0; }",
    ".cv .cv-marks .t { font-variant-numeric: tabular-nums; font-weight: 700; }",
    ".cv .cv-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }",
    ".cv button, .cv a.cv-btn { font: inherit; border-radius: 9px; border: 1px solid var(--border, #4a1e1e); background: var(--panel, #241010); color: inherit; padding: 6px 11px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 5px; min-height: 36px; }",
    ".cv button.primary { background: var(--accent, #e8b923); color: #1a0a0a; border-color: var(--accent, #e8b923); font-weight: 800; }",
    ".cv button:disabled { opacity: 0.45; cursor: default; }",
    ".cv .cv-status { color: var(--text-dim, #c9a2a2); font-size: 0.9rem; min-height: 1.2em; margin: 4px 2px; }",
    // (🎞 One video being made: the words bigger, a bar under them - see showMaking)
    ".cv .cv-status.making { color: var(--text, #f6efe9); font-size: 1.35rem; font-weight: 700; margin: 10px 2px; }",
    ".cv .cv-prog { height: 16px; background: #120606; border: 1px solid var(--border, #4a1e1e); border-radius: 9px; overflow: hidden; margin: 8px 0 6px; }",
    ".cv .cv-prog-bar { height: 100%; width: 0; background: var(--accent, #e8b923); border-radius: 9px; transition: width 0.9s linear; }",
    ".cv .cv-prog-sub { font-size: 1rem; font-weight: 600; color: var(--text-dim, #c9a2a2); }",
    ".cv .cv-dirty { color: #ff8be0; font-weight: 700; }",
    ".cv table { width: 100%; border-collapse: collapse; margin-top: 10px; }",
    ".cv td { padding: 6px 4px; border-bottom: 1px solid var(--border, #4a1e1e); vertical-align: middle; }",
    ".cv td.n { font-weight: 700; overflow-wrap: anywhere; cursor: pointer; }",
    ".cv tr.sel td { background: rgba(232,185,35,0.13); }",
    ".cv tr.open td.n { color: #ff4d4d; }",
    ".cv input[type=search] { font: inherit; width: 100%; background: #120606; color: inherit; border: 1px solid var(--border, #4a1e1e); border-radius: 8px; padding: 7px 9px; margin-top: 10px; }",
    ".cv .cv-sessions { margin-top: 16px; }",
    ".cv .cv-session { background: var(--panel, #241010); border: 1px solid var(--border, #4a1e1e); border-radius: 12px; padding: 8px 10px; margin-bottom: 8px; }",
    ".cv .cv-tl { position: relative; height: 30px; background: #120606; border-radius: 8px; margin-top: 6px; cursor: pointer; overflow: hidden; }",
    ".cv .cv-tl .c { position: absolute; top: 4px; bottom: 4px; min-width: 4px; background: var(--accent, #e8b923); border-radius: 3px; opacity: 0.85; }",
    // (🎱 game marks: blue lines, apart from the gold ⭐ cues)
    ".cv .cv-tl .c.g { top: 0; bottom: 0; width: 3px !important; min-width: 3px; margin-left: -1px; background: #3fa9f5; opacity: 1; border-radius: 1px; z-index: 2; }",
    ".cv tr.game td.n { color: #3fa9f5; }",
    ".cv tr.game td.n::before { content: ''; display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: #3fa9f5; margin-right: 6px; }",
    ".cv tr:not(.game) td.n::before { content: ''; display: inline-block; width: 10px; height: 10px; border-radius: 50%; background: var(--accent, #e8b923); margin-right: 6px; }",
    // (🏆 winning shots: green, apart from both)
    ".cv tr.win td.n { color: #4fd18b; }",
    ".cv tr.win td.n::before { background: #4fd18b; }",
    ".cv tr.win a.cv-btn { color: #4fd18b; border-color: #4fd18b; }",
    // (🏆 one day's winning shots shown - see shownCues; the short list cut: its "Show all")
    ".cv .cv-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; padding: 8px 10px; border: 1px solid #4fd18b; border-radius: 10px; color: #4fd18b; font-weight: 700; }",
    ".cv .cv-filter[hidden] { display: none; }",
    ".cv .cv-filter button, .cv .cv-more { min-height: 36px; }",
    ".cv .cv-filter label { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; color: var(--text, #f6efe9); }",
    ".cv .cv-filter input[type=checkbox] { width: 18px; height: 18px; margin: 0; }",
    ".cv .cv-tl .c.w, .cv .cv-wline .c.w { background: #4fd18b; }",
    // (🏆 a box on each recording, one 🏆 Winning shots above them for the checked ones - see winningShots)
    ".cv .cv-sess-pick { display: inline-flex; align-items: center; justify-content: center; min-width: 32px; min-height: 32px; cursor: pointer; }",
    ".cv .cv-sess-pick input, .cv .cv-sess-group input[type=checkbox] { width: 20px; height: 20px; margin: 0; accent-color: #4fd18b; cursor: pointer; }",
    ".cv .cv-session.picked { border-color: #4fd18b; }",
    ".cv .cv-sess-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 4px 0 8px; padding: 6px 8px; border: 1px solid #4fd18b; border-radius: 10px; }",
    ".cv .cv-sess-group label { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; }",
    ".cv .cv-sess-group .cv-wins { min-height: 36px; color: #4fd18b; border-color: #4fd18b; font-weight: 700; }",
    ".cv .cv-legend { margin-left: 10px; }",
    ".cv .cv-legend .lg { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin: 0 4px 0 8px; vertical-align: -1px; }",
    ".cv .cv-tl .h { position: absolute; top: 0; bottom: 0; width: 2px; background: #fff; }",
    ".cv .dim { color: var(--text-dim, #c9a2a2); font-size: 0.9rem; }",
    // (🏆 why a winning shot's clip ends where it does - ✋ by the win's entry, no shot found: said in colour)
    // (drawn from the cell's own data-why: the name stays the cell's only text)
    ".cv td.n[data-why]::after { content: attr(data-why); display: block; font-weight: 400; font-size: 0.82rem; color: var(--text-dim, #c9a2a2); margin-top: 2px; }",
    ".cv td.n.hand[data-why]::after { color: #ffb84d; }",
    ".cv td.x { width: 1%; white-space: nowrap; text-align: right; }",
    ".cv button.cv-del { min-height: 32px; padding: 4px 9px; }",
    ".cv button.cv-del.sure { background: #b3261e; border-color: #b3261e; color: #fff; font-weight: 800; }",
    ".cv .cv-session-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }",
    ".cv .cv-session-head .cv-del { margin-left: auto; }",
    // ☑ the checked cues, done together
    ".cv .cv-group { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; padding: 6px 8px; border: 1px solid var(--border, #4a1e1e); border-radius: 10px; }",
    ".cv .cv-group button { min-height: 36px; }",
    ".cv .cv-group button.cv-group-del.sure { background: #b3261e; border-color: #b3261e; color: #fff; font-weight: 800; }",
    ".cv .cv-group button.ready { background: var(--accent, #e8b923); color: #1a0d0d; font-weight: 800; }",
    // 🎞 One video's choices (and 🏆 the winning shots' start and stop, above the recordings)
    ".cv .cv-one-opts, .cv .cv-win-opts { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; margin-top: 6px; padding: 0 8px; }",
    ".cv .cv-one-opts label, .cv .cv-win-opts label { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; }",
    ".cv .cv-one-opts input[type=checkbox], .cv .cv-win-opts input[type=checkbox] { width: 18px; height: 18px; margin: 0; }",
    ".cv .cv-one-opts input[type=number], .cv .cv-win-opts input[type=number] { width: 4.5em; }",
    ".cv .cv-one-opts label.off { opacity: 0.45; }",
    // (🧊 3D scenes: which view - greyed while they're off)
    ".cv .cv-one-opts select { font: inherit; min-height: 32px; background: #120606; color: inherit; border: 1px solid var(--border, #4a1e1e); border-radius: 8px; padding: 2px 6px; }",
    ".cv .cv-one-opts select:disabled { opacity: 0.45; }",
    // (🎵 One video's music: the songs in their order, ＋ more, the table's sound under them)
    ".cv .cv-one-music { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin-top: 6px; padding: 0 8px; }",
    ".cv .cv-one-music label { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; }",
    ".cv .cv-one-music select { font: inherit; min-height: 32px; background: #120606; color: inherit; border: 1px solid var(--border, #4a1e1e); border-radius: 8px; padding: 2px 6px; }",
    ".cv .cv-one-music select:disabled, .cv .cv-one-music label.off { opacity: 0.45; }",
    ".cv .cv-songs { display: inline-flex; flex-wrap: wrap; gap: 6px; }",
    ".cv .cv-song { display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px 2px 10px; border: 1px solid var(--border, #4a1e1e); border-radius: 999px; background: var(--panel, #241010); max-width: 100%; }",
    ".cv .cv-song b { color: var(--accent, #e8b923); }",
    ".cv .cv-song .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 22ch; }",
    ".cv .cv-song button { min-height: 30px; padding: 2px 8px; border-radius: 999px; }",
    ".cv label.cv-music-add { border-radius: 9px; border: 1px solid var(--border, #4a1e1e); background: var(--panel, #241010); padding: 6px 11px; cursor: pointer; min-height: 36px; }",
    ".cv label.cv-music-add input { display: none; }",
    ".cv .cv-win-opts { margin: 4px 0 8px; padding: 0; }",
    ".cv .cv-win-opts > span:first-child { color: #4fd18b; }",
    ".cv .cv-win-opts input[type=radio] { width: 18px; height: 18px; margin: 0; }",
    ".cv td.pk { width: 1%; }",
    ".cv td.pk input { width: 20px; height: 20px; margin: 0; }",
    ".cv .kept { color: var(--accent, #e8b923); }",
    // 🐢 slow motion: the speed, a frame at a time
    ".cv .cv-speed { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 6px 0 2px; }",
    ".cv .cv-speed button { min-height: 36px; min-width: 48px; }",
    ".cv .cv-speed button.on { background: var(--accent, #e8b923); border-color: var(--accent, #e8b923); color: #1a0d0d; font-weight: 800; }",
    ".cv .cv-speed .cv-rate { font-weight: 800; margin-left: 6px; }",
    // ⏮ the last shot and ⏪ back X s, at the top of 🎯 Review shots
    ".cv .cv-jump { margin: 0 0 10px; gap: 8px 10px; }",
    ".cv .cv-jump button { min-height: 48px; font-size: 1.05rem; }",
    ".cv .cv-back { display: inline-flex; align-items: center; gap: 6px; }",
    ".cv .cv-back input { font: inherit; width: 4.5em; min-height: 44px; background: #120606; color: inherit; border: 1px solid var(--border, #4a1e1e); border-radius: 8px; padding: 4px 8px; }",
    ".cv .cv-review-empty { margin: 4px 2px; }",
    // (the recording page's selects fill their row: here, as wide as what they say)
    ".cv select { width: auto; max-width: 100%; }",
    // (a folder's path, one long word: wrapped on a phone)
    ".cv .cv-folders-box, .cv .cv-sessions { overflow-wrap: anywhere; }",
    ".cv .cv-review-empty[hidden] { display: none; }",
    ".cv .cv-sec:first-child { margin-top: 14px; }",
    // ⏪ the whole recording, start to now
    ".cv .cv-whole { margin: 10px 0 4px; padding: 8px 10px; border: 1px solid var(--border, #4a1e1e); border-radius: 12px; }",
    ".cv .cv-whole-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }",
    ".cv .cv-whole-what { font-variant-numeric: tabular-nums; }",
    ".cv .cv-whole-what .on-air { color: var(--rec, #ff4d4d); font-weight: 800; }",
    ".cv .cv-whole-what .paused { color: var(--accent, #e8b923); font-weight: 800; }",
    ".cv .cv-wline .gap { position: absolute; top: 0; bottom: 18px; min-width: 2px; background: repeating-linear-gradient(45deg, rgba(232,185,35,0.28) 0 5px, transparent 5px 10px); pointer-events: none; }",
    ".cv .cv-zoom { margin-left: auto; display: inline-flex; gap: 4px; }",
    ".cv .cv-zoom button { min-height: 34px; padding: 4px 10px; }",
    ".cv .cv-zoom button.on { background: var(--accent, #e8b923); border-color: var(--accent, #e8b923); color: #1a0d0d; font-weight: 800; }",
    ".cv .cv-wline { position: relative; height: 64px; margin: 34px 0 6px; background: #120606; border-radius: 10px; cursor: pointer; touch-action: none; user-select: none; }",
    ".cv .cv-wline .c { position: absolute; top: 8px; bottom: 24px; min-width: 4px; background: var(--accent, #e8b923); border-radius: 3px; opacity: 0.85; pointer-events: none; }",
    ".cv .cv-wline .c.g { top: 2px; bottom: 20px; width: 3px; min-width: 3px; margin-left: -1px; background: #3fa9f5; opacity: 1; border-radius: 1px; }",
    ".cv .cv-wline .tk { position: absolute; bottom: 2px; font-size: 0.72rem; color: var(--text-dim, #c9a2a2); transform: translateX(-50%); pointer-events: none; white-space: nowrap; font-variant-numeric: tabular-nums; }",
    ".cv .cv-whead { position: absolute; top: -4px; bottom: -4px; width: 3px; margin-left: -1px; background: #fff; box-shadow: 0 0 0 1px #000; pointer-events: none; z-index: 3; }",
    ".cv .cv-wlive { position: absolute; top: 0; bottom: 0; right: 0; width: 6px; background: var(--rec, #ff4d4d); border-radius: 0 10px 10px 0; animation: cv-blink 1s steps(2) infinite; pointer-events: none; }",
    "@keyframes cv-blink { 50% { opacity: 0.3; } }",
    ".cv .cv-wbubble { position: absolute; top: -32px; transform: translateX(-50%); background: #000; color: #fff; border: 1px solid var(--accent, #e8b923); border-radius: 6px; padding: 2px 8px; font-size: 0.85rem; font-weight: 700; white-space: nowrap; pointer-events: none; z-index: 4; font-variant-numeric: tabular-nums; }",
    ".cv .cv-wnav button { min-height: 40px; }",
    ".cv .cv-wat { font-weight: 800; font-variant-numeric: tabular-nums; margin: 0 6px; }",
    ".cv .cv-wnav .cv-addcue { margin-left: auto; min-height: 44px; }",
    // a narrow screen: a cue's name on its own line, its date and length under it (not a squeezed column each)
    "@media (max-width: 640px) {",
    "  .cv table, .cv tbody { display: block; }",
    "  .cv tr { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 6px; padding: 6px 0; border-bottom: 1px solid var(--border, #4a1e1e); }",
    "  .cv td { border-bottom: 0; padding: 1px 4px; }",
    "  .cv td:only-child { grid-column: 1 / -1; }",
    "  .cv td.pk { grid-column: 1; grid-row: 1 / span 3; }",
    "  .cv td.n, .cv td.n ~ td { grid-column: 2; }",
    "  .cv td.n ~ td:empty { display: none; }",
    "  .cv td.x { grid-column: 3 !important; grid-row: 1 / span 3; width: auto; }",
    "  .cv .cv-wnav .cv-addcue { margin-left: 0; }",
    "}"
  ].join("\n");

  // (the sections' bars: js/fold-sections.js folds them - its chevron)
  var CHEVRON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';

  // (each viewer's own radio buttons - two on one page don't share them)
  var mounts = 0;
  function mount(root, opts) {
    opts = opts || {};
    var mountN = ++mounts;
    if (!document.getElementById("cv-style")) {
      var st = document.createElement("style");
      st.id = "cv-style"; st.textContent = CSS;
      document.head.appendChild(st);
    }
    root.classList.add("cv");
    root.innerHTML =
      // 🎯 Review shots (2026-12-28, the owner: "a section called review shots so it is clear that we keep recording while
      // we review shots"): the player, ⏮ the last shot and ⏪ back X s, its speed, the whole recording, the cue being set right
      '<section class="fold-sec cv-sec" data-sec="review" data-fold="cv-review">' +
      '<button type="button" class="fold-bar"><span class="fold-text"><span class="fold-title"><span data-i18n="rec.reviewTitle">' + esc(tr("rec.reviewTitle", "🎯 Review shots")) + '</span> <small class="fold-note cv-keeps" hidden data-i18n="rec.reviewNote">' + esc(tr("rec.reviewNote", "(will keep recording)")) + '</small></span>' +
      '<span class="fold-sum" data-i18n="rec.reviewSummary">' + esc(tr("rec.reviewSummary", "⏮ The last shot · ⏪ Back in time · 🐢 Slow motion · ⭐ Cues set right")) + '</span></span><span class="fold-chev" aria-hidden="true">' + CHEVRON + '</span></button>' +
      '<div class="fold-body">' +
      // ⏮ 5 s before the camera's last shot, ⏪ back as many seconds as asked (see lastShot, backBy)
      '<div class="cv-row cv-jump" hidden>' +
      '<button data-j="last-shot" class="primary cv-lastshot" data-i18n="rec.lastShot" data-i18n-title="rec.lastShotTitle" title="' + esc(tr("rec.lastShotTitle", "The camera's shots (📷 the camera page watching the table): from 5 s before the player got down on the last one - again for the one before")) + '">' + esc(tr("rec.lastShot", "⏮ 5 s before the last shot")) + '</button>' +
      '<span class="cv-back"><button data-j="back" data-i18n="rec.backBy" data-i18n-title="rec.backTitle" title="' + esc(tr("rec.backTitle", "Back this many seconds from where it plays (from now when nothing plays) - for a doubtful shot")) + '">' + esc(tr("rec.backBy", "⏪ Back")) + '</button>' +
      '<input type="number" class="cv-back-secs" min="1" max="3600" step="1" inputmode="numeric" data-i18n-aria-label="rec.backSecsAria" aria-label="' + esc(tr("rec.backSecsAria", "Seconds to go back")) + '"> ' + esc(tr("rec.secondsUnit", "s")) + '</span></div>' +
      '<p class="dim cv-review-empty" data-i18n="rec.reviewEmpty">' + esc(tr("rec.reviewEmpty", "Nothing recorded yet: start recording, and the shots are here to go back to while it goes on.")) + '</p>' +
      '<video class="cv-video" controls playsinline></video>' +
      // 🐢 slow motion, to look at a foul: the speed, and a frame at a time (keys , and .)
      '<div class="cv-speed"><span class="dim">🐢 Speed</span>' +
      '<button data-speed="1" class="on">1×</button><button data-speed="0.5">½×</button><button data-speed="0.25">¼×</button><button data-speed="0.125">⅛×</button>' +
      '<button data-a="frame-back" title="One frame back (,)">◀ 1 frame</button><button data-a="pp" title="Play / pause (space)">⏯</button><button data-a="frame-fwd" title="One frame on (.)">1 frame ▶</button>' +
      '<span class="cv-rate dim"></span></div>' +
      // ⏪ the whole recording - the one being recorded too: back to any moment, a cue added there
      '<div class="cv-whole" hidden>' +
      '<div class="cv-whole-head"><b data-i18n="rec.wholeTitle">⏪ The whole recording</b><span class="cv-whole-what dim"></span>' +
      '<span class="cv-zoom"><button data-z="600000" data-i18n="rec.zoom10">10 min</button><button data-z="3600000" data-i18n="rec.zoom60">1 h</button><button data-z="0" class="on" data-i18n="rec.zoomAll">All</button></span></div>' +
      '<div class="cv-wline" data-i18n-title="rec.wholeHint" title="Click or drag to go back to any moment"><div class="cv-wmarks"></div><div class="cv-wlive" hidden></div><div class="cv-whead" hidden></div><div class="cv-wbubble" hidden></div></div>' +
      '<div class="cv-row cv-wnav">' +
      '<button data-w="-60000" data-i18n="rec.back1m" title="Shift + ←">⏪ 1 min</button><button data-w="-10000" data-i18n="rec.back10" title="←">◀ 10 s</button>' +
      '<button data-w="10000" data-i18n="rec.fwd10" title="→">10 s ▶</button><button data-w="60000" data-i18n="rec.fwd1m" title="Shift + →">1 min ⏩</button>' +
      '<button data-w="live" class="cv-golive" data-i18n="rec.goLive">🔴 Live</button><span class="cv-wat"></span>' +
      '<button data-a="new" class="primary cv-addcue" data-i18n="rec.addCueHere">＋ Add a cue here (N)</button></div>' +
      '</div>' +
      '<div class="cv-name"></div>' +
      '<div class="cv-edit" hidden>' +
      '  <div class="cv-line" title="Drag the yellow handles to set the start and the end; click to go there"><div class="cv-live" hidden></div><div class="cv-span"></div><div class="cv-handle" data-h="start"></div><div class="cv-handle" data-h="end"></div><div class="cv-head"></div></div>' +
      '  <div class="cv-marks">' +
      '    <span>Start</span><div class="cv-row"><span class="t cv-st"></span><button data-a="s-1">−1 s</button><button data-a="s+1">+1 s</button><button data-a="s-here" title="I">⟦ Set start here (I)</button></div>' +
      '    <span>End</span><div class="cv-row"><span class="t cv-et"></span><button data-a="e-1">−1 s</button><button data-a="e+1">+1 s</button><button data-a="e-here" title="O">Set end here (O) ⟧</button></div>' +
      '  </div>' +
      '  <div class="cv-row">' +
      '    <button data-a="play">▶ Play the cue</button><button data-a="from-start">⏮ Its start</button>' +
      '    <button data-a="save" class="primary">💾 Save</button><button data-a="revert">↺ Undo changes</button>' +
      '    <button data-a="export" class="primary">⬇ Export</button><button data-a="rename">✎ Name</button><button data-a="delete">🗑</button>' +
      '  </div>' +
      '</div>' +
      '<div class="cv-status" data-sec="review"></div>' +
      '</div></section>' +
      // 🏁 After the game (the owner: "the export functions should be in a section called 'After the game'"): 🏆 the
      // recordings' winning shots, then the checked cues - ⬇ exported, 🎞 one video with its choices and 🎵 its music - and the list
      '<section class="fold-sec cv-sec" data-sec="after" data-fold="cv-after">' +
      '<button type="button" class="fold-bar"><span class="fold-text"><span class="fold-title" data-i18n="rec.afterTitle">' + esc(tr("rec.afterTitle", "🏁 After the game")) + '</span>' +
      '<span class="fold-sum" data-i18n="rec.afterSummary">' + esc(tr("rec.afterSummary", "🏆 Winning shots · 🎞 One video · 🎵 Music · ⬇ Export")) + '</span></span><span class="fold-chev" aria-hidden="true">' + CHEVRON + '</span></button>' +
      '<div class="fold-body">' +
      (opts.sessions ? '<div class="cv-sessions"><b>Recordings</b>' +
        // 🏆 the winning shots' start and stop (see winOpts)
        '<div class="cv-win-opts" title="' + esc(tr("rec.winOptsTitle", "From the moment the win is entered on the scoreboard - entered at 4:05:00, start 25 s before, stop 5 s before: the clip is 4:04:35 to 4:04:55. 🏆 Winning shots again: the clips made with other numbers are cut again (not one you moved by hand).")) + '">' +
        '<span>' + esc(tr("rec.winButton", "🏆 Winning shots")) + ':</span>' +
        '<label>' + esc(tr("rec.winStart", "Start")) + ' <input type="number" class="cv-win-from" min="2" max="600" step="1"> ' + esc(tr("rec.winSecsBefore", "s before")) + '</label>' +
        '<span>' + esc(tr("rec.winStop", "Stop")) + ':</span>' +
        '<label title="' + esc(tr("rec.winBallTitle", "The recording looked at again, frame by frame: the last ball into a pocket before the win was entered, with a cue on the table before it - each clip ends this many seconds after it, as long a clip as the numbers make. Not found: after the balls last stopped rolling. Nothing seen rolling: by hand.")) + '"><input type="radio" class="cv-win-shot" name="cv-win-end-' + mountN + '"> ' + esc(tr("rec.winBallLead", "🔍")) +
        ' <input type="number" class="cv-win-tail" min="0" max="30" step="0.5"> ' + esc(tr("rec.winBallAfter", "s after the ball that won it went in (found in the video)")) + '</label>' +
        '<label><input type="radio" class="cv-win-hand" name="cv-win-end-' + mountN + '"> ' + esc(tr("rec.winByHand", "✋ by hand:")) + ' <input type="number" class="cv-win-to" min="0" max="120" step="1"> ' + esc(tr("rec.secondsUnit", "s")) +
        ' <select class="cv-win-when"><option value="before">' + esc(tr("rec.winBefore", "before")) + '</option><option value="after">' + esc(tr("rec.winAfter", "after")) + '</option></select> ' + esc(tr("rec.winEntered", "the win is entered")) + '</label></div>' +
        // 🏆 the checked recordings' winning shots, all of them in one go (see winningShots)
        '<div class="cv-sess-group"><label><input type="checkbox" class="cv-sess-all"> ' + esc(tr("rec.sessAll", "All")) + '</label><span class="dim cv-sess-picked"></span>' +
        '<button class="cv-wins" disabled title="' + esc(tr("rec.winCheckedTitle", "A clip of the winning shot of every game won during the checked recordings, in one list in the order they were won (their start and stop: the 🏆 numbers above): winning shot [player] vs [player]-[game]-[score]")) + '">' + esc(tr("rec.winButton", "🏆 Winning shots")) + "</button></div>" +
        '<div class="cv-sess dim">Loading...</div></div>' : "") +
      '<div class="cv-status" data-sec="after"></div>' +
      '<div class="cv-group"><label><input type="checkbox" class="cv-pick-all"> All</label><span class="dim cv-picked">none checked</span>' +
      '<button class="cv-group-del" data-g="delete" disabled>🗑 Delete</button><button data-g="export" disabled title="Cut each one out and download it">⬇ Export</button>' +
      '<button data-g="keep" disabled title="Cut out and kept for good - not cleaned up, not deleted with its recording">📌 Save (keep forever)</button><button data-g="share" disabled title="This computer\'s share menu">📤 Share</button>' +
      '<button data-g="one" disabled title="' + esc(tr("rec.oneVideoTitle", "The checked clips joined into one video, in the order they happened, each with its caption: who plays who, the race score (a points game: the points), the time; after each winning shot, the score card (a race won: the race-won screen)")) + '">' + esc(tr("rec.oneVideo", "🎞 One video")) + "</button></div>" +
      '<div class="cv-one-opts"><span class="dim">' + esc(tr("rec.oneVideo", "🎞 One video")) + ':</span>' +
      '<label title="' + esc(tr("rec.oneCardsTitle", "After each winning shot, the score after it (a race won: the race-won screen)")) + '"><input type="checkbox" class="cv-one-cards"> ' + esc(tr("rec.oneCards", "Score cards")) + '</label>' +
      '<label title="' + esc(tr("rec.oneCaptionsTitle", "At the bottom left of each clip: who plays who, the race score (a points game: the points), the time - a clicked cue: ⭐ Best shot of the day, who shot it, the game, the time")) + '"><input type="checkbox" class="cv-one-captions"> ' + esc(tr("rec.oneCaptions", "Captions")) + '</label>' +
      '<label class="cv-one-card-opt" title="' + esc(tr("rec.oneQTitle", "On the score card: the winners' ratings going up to the new ones, the losers' going down")) + '"><input type="checkbox" class="cv-one-q"> ' + esc(tr("rec.oneQ", "Ratings")) + '</label>' +
      '<label class="cv-one-card-opt" title="' + esc(tr("rec.oneFadeTitle", "How long the score card takes to fade in, and to fade off onto the next clip, in seconds (0: no fade)")) + '">' + esc(tr("rec.oneFade", "Fade")) + ' <input type="number" class="cv-one-fade" min="0" max="2" step="0.1" inputmode="decimal"> ' + esc(tr("rec.secondsUnit", "s")) + '</label>' +
      '<label class="cv-one-card-opt" title="' + esc(tr("rec.oneCardSecsTitle", "How long the score card stays, in seconds (a race won: 2 s more)")) + '">' + esc(tr("rec.oneCardSecs", "On screen")) + ' <input type="number" class="cv-one-secs" min="1" max="10" step="0.5" inputmode="decimal"> ' + esc(tr("rec.secondsUnit", "s")) + '</label>' +
      '<label title="' + esc(tr("rec.one3dTitle", "Before every winning shot: The night in 3D showing who plays, the game number and the score so far - never who wins it")) + '"><input type="checkbox" class="cv-one-3d"> ' + esc(tr("rec.one3d", "🧊 3D scenes")) + '</label>' +
      '<select class="cv-one-3d-view" aria-label="' + esc(tr("rec.one3dView", "Which 3D view")) + '"><option value="map">' + esc(tr("night3d.viewMap", "🗺️ Map")) + '</option><option value="braid">' + esc(tr("night3d.viewBraid", "🧵 The whole night")) + '</option></select>' +
      '<label title="' + esc(tr("rec.oneDebugTitle", "Written on each clip as it happens, to check the shot found in the video: the shot (🎱 the cue ball hit), the ball that won the game going in (📷), the win entered on the scoreboard (🏆), and why the video goes on to the next clip there (⏭) - a video of its own (\"debug\" in its name)")) + '"><input type="checkbox" class="cv-one-debug"> ' + esc(tr("rec.oneDebug", "🐞 Debug")) + '</label></div>' +
      // 🎵 its music (see songs)
      '<div class="cv-one-music" title="' + esc(tr("rec.oneMusicTitle", "Music over the whole video: the songs one after the other in this order (from the first again if the video is longer), fading out at the end - kept on this device for the next video")) + '"><span class="dim">' + esc(tr("rec.oneMusic", "🎵 Music")) + ':</span>' +
      '<span class="cv-songs"></span>' +
      '<label class="cv-music-add"><input type="file" class="cv-music-file" accept="audio/*" multiple>' + esc(tr("rec.oneMusicAdd", "＋ Add music")) + '</label>' +
      '<label class="cv-one-table-opt" title="' + esc(tr("rec.oneTableTitle", "The recording's own sound - the balls, the room - under the music")) + '">' + esc(tr("rec.oneTable", "Table sound")) + ' <select class="cv-one-table">' +
      '<option value="quiet">' + esc(tr("rec.oneTableQuiet", "under the music")) + '</option><option value="full">' + esc(tr("rec.oneTableFull", "as loud")) + '</option><option value="off">' + esc(tr("rec.oneTableOff", "off")) + "</option></select></label></div>" +
      '<div class="cv-row" style="margin-top:8px"><span class="dim cv-info"></span></div>' +
      '<input type="search" class="cv-search" placeholder="Find a cue - player, game, date...">' +
      '<div class="cv-filter" hidden></div>' +
      '<table><tbody class="cv-rows"></tbody></table>' +
      // 📁 each day's cues, as a folder of clips in the recordings folder
      (opts.sessions ? '<div class="cv-sessions cv-folders-box"><b>📁 Daily cue folders</b> <span class="dim cv-folders-where"></span><div class="cv-folders dim">Loading...</div></div>' : "") +
      '</div></section>';

    // (the two sections open or folded as they were left - js/fold-sections.js, on the pages that have it)
    if (window.PMCFold) window.PMCFold.apply(root);
    var q = function (sel) { return root.querySelector(sel); };
    var video = q(".cv-video");
    // (ffmpeg: the Mac's - 🔍, 🎞 One video; cutOk: clips can be cut - the Mac with ffmpeg, or the website)
    // (scanOk: 🔍 the last shot can be looked for in the video - the Mac with ffmpeg, or the website)
    // (reelOk: 🎞 One video can be made - the Mac with ffmpeg, or the website)
    var cues = [], sessions = [], ffmpeg = false, cutOk = false, scanOk = false, reelOk = false, folder = "";
    var sel = null;   // the cue being viewed: a copy with the edits { id, startedAt, endedAt, name, ... }
    var saved = null; // as stored
    var play = null;  // { session, parts, index, stopAt }
    var dirty = false;
    var refreshTimer = null;
    var sure = null; // { what: "cue" | "session", id, until } - the 🗑 asking "Delete?"; a second click deletes

    // Each section says what came of what was done in it, on its own line (2026-12-28): "review" or "after" - not
    // given, the section last clicked in. The long jobs (🎞 One video, 🔍 the shots looked for, 🏆) say it in 🏁 After
    // the game, where they're asked for.
    var lastSec = "review";
    root.addEventListener("click", function (e) { var sec = e.target.closest && e.target.closest(".cv-sec"); if (sec) lastSec = sec.getAttribute("data-sec"); }, true);
    function statusLine(where) { return q('.cv-status[data-sec="' + (where || lastSec) + '"]') || q(".cv-status"); }
    function status(text, where) { var el = statusLine(where); el.classList.remove("making"); el.textContent = text || ""; }
    // 🎞 how far One video has got (2026-11-28, the user: "the text "Making one video of 22 clips
    // (7:23) - a few minutes" should be bigger and is it possible to have also a progress bar for
    // the job?"): the words bigger, a bar under them, the clip it's on and the time left - p: the
    // server's { clip, clips, done, total, joining, elapsed } (null: not started yet)
    function showMaking(text, p) {
      var pct = p && p.total > 0 ? Math.max(0, Math.min(100, Math.round(p.done / p.total * 100))) : 0;
      if (p && p.joining) pct = 100;
      var sub = !p ? tr("rec.oneStarting", "Getting the clips ready...") : p.joining ? (p.music ? tr("rec.oneMusicMixing", "🎵 Putting the music under it...") : tr("rec.oneJoining", "Joining them into one video...")) : tr("rec.oneProgress", "Clip {{i}} of {{n}} · {{pct}}%", { i: p.clip, n: p.clips, pct: pct });
      var left = p && !p.joining && p.done > 0 && p.elapsed > 5000 && pct >= 3 ? p.elapsed * (p.total - p.done) / p.done : null;
      showProgress(text, pct, sub + (left !== null ? " · " + leftText(left) : ""));
    }
    function leftText(ms) { return ms < 60000 ? tr("rec.oneLeftSoon", "less than a minute left") : tr("rec.oneLeftMin", "about {{n}} min left", { n: Math.round(ms / 60000) }); }
    // the words, a bar (pct %) under them, a line under that - another job's words: a bar of its own
    // (not this one's going back to the start)
    function showProgress(text, pct, sub) {
      var el = statusLine("after");
      el.classList.add("making");
      if (!el.querySelector(".cv-prog") || el.querySelector(".cv-prog-text").textContent !== text) el.innerHTML = '<div class="cv-prog-text"></div><div class="cv-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100"><div class="cv-prog-bar"></div></div><div class="cv-prog-sub"></div>';
      el.querySelector(".cv-prog-text").textContent = text;
      el.querySelector(".cv-prog").setAttribute("aria-valuenow", pct);
      el.querySelector(".cv-prog-bar").style.width = pct + "%";
      el.querySelector(".cv-prog-sub").textContent = sub;
    }
    // 🔍 the looking at the video for each win's ball, as it goes (2026-11-28, the user: "i need a
    // progress bar on the looking for the shot operation"): win k (from 0) of n, how far into its
    // video (the server's { done, total, back, first } - asked every second: the 45 s before it
    // most of its share of the bar, further back the rest), the time left from how long it's taken
    // (began) -> Promise of what was found - several recordings: k and n count all their wins, rec says
    // which recording it's in ("recording 2 of 3")
    function lookFor(sessionId, at, notBefore, k, n, began, gameType, rec) {
      var job = "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), part = 0, poll = null;
      var draw = function () {
        var done = k + part, pct = Math.round(100 * done / n), took = Date.now() - began;
        var left = done >= 0.5 && took > 4000 ? took * (n - done) / done : null;
        showProgress(tr("rec.scanTitle", "🔍 Looking at the video for the ball that won each game..."), pct, tr("rec.scanProgress", "Win {{i}} of {{n}} · {{pct}}%", { i: k + 1, n: n, pct: pct }) + (rec ? " · " + rec : "") + (left !== null ? " · " + leftText(left) : ""));
      };
      var stop = function () { if (poll) clearInterval(poll); poll = null; };
      draw();
      poll = setInterval(function () {
        api("/api/rec/scan/progress/" + job).then(function (p) {
          if (!poll || !(p.total > 0)) return;
          var f = p.back ? 0.8 + 0.2 * (p.done - p.first) / Math.max(1, p.total - p.first) : 0.8 * p.done / p.total;
          part = Math.max(part, Math.min(1, f));
          draw();
        }).catch(function () {});
      }, 1000);
      // (the ball the shots are made with: the cue ball - Reversed 8-Ball: the 8)
      return api("/api/rec/" + encodeURIComponent(sessionId) + "/scan", { at: at, notBefore: notBefore, job: job, striker: gameType === "8ballreversed" ? "black" : "white" }).then(function (r) { stop(); return r; }, function (e) { stop(); throw e; });
    }

    // ---- the recordings: a moment (wall-clock ms) -> which file, how far in ----
    function partsOf(s) { return (s.parts || []).slice().sort(function (a, b) { return a.n - b.n; }); }
    function locate(t, sessionId) {
      var list = sessionId ? sessions.filter(function (s) { return s.id === sessionId; }).concat(sessions.filter(function (s) { return s.id !== sessionId; })) : sessions;
      for (var i = 0; i < list.length; i++) {
        var s = list[i], parts = partsOf(s);
        for (var j = 0; j < parts.length; j++) {
          var p = parts[j], end = p.endedAt || (j === parts.length - 1 ? Date.now() : parts[j + 1].startedAt);
          var from = j === 0 ? Math.min(p.startedAt, s.startedAt) - 1000 : p.startedAt;
          if (t >= from && t < end + (j === parts.length - 1 ? 2000 : 0)) return { session: s, parts: parts, index: j, offset: Math.max(0, (t - p.startedAt) / 1000) };
        }
      }
      // (a moment in a ⏸ pause: where the recording went on)
      for (i = 0; i < list.length; i++) {
        var ps = partsOf(list[i]);
        for (var k = 1; k < ps.length; k++) if (t >= (ps[k - 1].endedAt || ps[k].startedAt) && t < ps[k].startedAt) return { session: list[i], parts: ps, index: k, offset: 0 };
      }
      return null;
    }
    function sessionSpan(s) {
      var parts = partsOf(s), last = parts[parts.length - 1];
      // still recording (no end, not ⏸ paused, a file written in the last minute - not one never
      // stopped): up to now - its last file may have just ended, the next one not heard of yet
      var paused = !s.endedAt && !!s.pausedAt;
      var live = !s.endedAt && !paused && !(s.writtenAt && Date.now() - s.writtenAt > 60000);
      return { start: s.startedAt, end: s.endedAt || (live ? Date.now() : paused ? s.pausedAt : Math.max((last && last.endedAt) || 0, s.writtenAt || 0) || s.startedAt + 1000), live: live, paused: paused };
    }
    function seekTo(t, stopAt, autoplay) {
      var at = locate(t, sel && sel.session);
      if (!at) { status("That moment isn't in a recording (was it recording then?)"); return false; }
      var sameFile = !wanted && play && play.session.id === at.session.id && play.index === at.index && video.src && video.readyState >= 1;
      play = { session: at.session, parts: at.parts, index: at.index, stopAt: stopAt || null };
      if (sameFile && !(play.parts[at.index].endedAt === null && at.offset > (video.duration || 0) - 1)) {
        try { video.currentTime = at.offset; } catch (e) {}
        if (autoplay) { var p0 = video.play(); if (p0 && p0.catch) p0.catch(function () {}); }
        return true;
      }
      load(at.index, at.offset, autoplay);
      return true;
    }
    // 🐢 the speed (kept for every file played - a new src would put it back to 1)
    var rate = 1, FRAME = 1 / 30;
    function setRate(r) {
      rate = r;
      video.defaultPlaybackRate = r;
      video.playbackRate = r;
      root.querySelectorAll(".cv-speed button[data-speed]").forEach(function (b) { b.classList.toggle("on", +b.getAttribute("data-speed") === r); });
      q(".cv-rate").textContent = r === 1 ? "" : "slow motion " + (r === 0.5 ? "½" : r === 0.25 ? "¼" : "⅛") + "×";
    }
    function stepFrame(dir) {
      if (!video.src) return;
      video.pause();
      try { video.currentTime = Math.max(0, video.currentTime + dir * FRAME); } catch (e) {}
    }
    root.querySelector(".cv-speed").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-speed")) { setRate(+b.getAttribute("data-speed")); return; }
      var a = b.getAttribute("data-a");
      if (a === "frame-back") stepFrame(-1);
      else if (a === "frame-fwd") stepFrame(1);
      else if (a === "pp" && video.src) { if (video.paused) { var go = video.play(); if (go && go.catch) go.catch(function () {}); } else video.pause(); }
    });
    // , and . a frame back / on; s: slower (1 -> ½ -> ¼ -> ⅛ -> 1) - unless typing
    document.addEventListener("keydown", function (e) {
      if (!root.isConnected || (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (opts.keysWhen && !opts.keysWhen()) return;
      if (e.key === ",") { e.preventDefault(); stepFrame(-1); }
      else if (e.key === ".") { e.preventDefault(); stepFrame(1); }
      else if (e.key === "s" || e.key === "S") { e.preventDefault(); setRate(rate === 1 ? 0.5 : rate === 0.5 ? 0.25 : rate === 0.25 ? 0.125 : 1); }
    });
    var wanted = null; // (on the website: the file a URL is being made for, to play once it's there)
    function load(index, offset, autoplay) {
      var p = play.parts[index];
      play.index = index;
      // (the file still being recorded: a copy of it as it is now, to jump around in - asked
      // fresh each time, so it reaches the latest seconds)
      // (the player comes in above the lines and the list the first time: the page moves
      // along with it, so what was clicked stays under the finger)
      var below = q(".cv-name"), top0 = video.getAttribute("src") ? null : below.getBoundingClientRect().top;
      var url = "/api/rec/" + encodeURIComponent(play.session.id) + "/file/" + encodeURIComponent(p.file) + (p.endedAt ? "" : "?live=" + Date.now());
      video.onloadedmetadata = function () {
        video.onloadedmetadata = null;
        video.playbackRate = rate;
        try { video.currentTime = Math.max(0, offset); } catch (e) {}
        if (autoplay) { var go = video.play(); if (go && go.catch) go.catch(function () {}); }
      };
      var show = function (u) {
        video.src = u;
        if (top0 !== null) { var moved = below.getBoundingClientRect().top - top0; if (moved > 0) window.scrollBy(0, moved); }
      };
      if (!onWebsite()) { wanted = null; show(url); return; }
      // (on the website: the file from the folder - or as recorded so far - made here first; only
      // the last one asked for is shown)
      var want = wanted = { file: play.session.id + "/" + p.file };
      window.PMCRecStore.src(url).then(function (u) { if (wanted === want) { wanted = null; show(u); } })
        .catch(function (e) { if (wanted === want) wanted = null; status("Couldn't open the recording: " + e.message); });
    }
    function wallTime() {
      if (!play || !play.parts[play.index]) return null;
      return play.parts[play.index].startedAt + video.currentTime * 1000;
    }
    video.addEventListener("timeupdate", function () {
      if (play && play.stopAt && wallTime() >= play.stopAt) { video.pause(); play.stopAt = null; }
      renderLine();
      renderSessionHeads();
      renderWhole();
    });
    // a file re-indexed (made quick to jump in) while it played: back to the same moment
    var lastRetryAt = 0;
    video.addEventListener("error", function () {
      if (!play || !play.parts[play.index] || Date.now() - lastRetryAt < 5000) return;
      var t = play.parts[play.index].startedAt + (video.currentTime || 0) * 1000;
      lastRetryAt = Date.now();
      setTimeout(function () { refresh().then(function () { seekTo(t, play && play.stopAt, true); }); }, 800);
    });
    video.addEventListener("ended", function () {
      if (!play) return;
      var cur = sessions.filter(function (x) { return x.id === play.session.id; })[0] || play.session;
      var lastKnown = play.index + 1 >= play.parts.length;
      // the newest recorded (the file still being recorded, as it was a moment ago): stops there
      if (!play.parts[play.index].endedAt) { status(tr("rec.atLatest", "⏺ That's the latest recorded - 🔴 Live for the newest seconds.")); return; }
      // (the last file heard of ended while it records: on into the next one)
      if (lastKnown && !play.stopAt && sessionSpan(cur).live) {
        var t = wallTime() + 200, was = play;
        refresh().then(function () {
          if (play !== was) return;
          var fresh = sessions.filter(function (x) { return x.id === was.session.id; })[0];
          if (fresh && partsOf(fresh).length > was.parts.length) seekTo(t, null, true);
          else status(tr("rec.atLatest", "⏺ That's the latest recorded - 🔴 Live for the newest seconds."));
        });
        return;
      }
      if (lastKnown) return;
      if (play.stopAt && play.parts[play.index + 1].startedAt >= play.stopAt) return;
      load(play.index + 1, 0, true);
    });

    // ---- ⏪ the whole recording: the one being played (or recorded), start to now ----
    var zoomMs = 0, wdrag = null;
    function wholeSession() {
      if (play) { var cur = sessions.filter(function (x) { return x.id === play.session.id; })[0]; if (cur) return cur; }
      return sessions.filter(function (x) { var sp = sessionSpan(x); return sp.live || sp.paused; })[0] || sessions[0] || null;
    }
    function playingIn(s) { return play && play.session.id === s.id ? wallTime() : null; }
    function wholeWindow(s) {
      if (wdrag) return wdrag.w;
      var sp = sessionSpan(s), end = Math.max(sp.end, sp.start + 1000);
      if (!zoomMs || end - sp.start <= zoomMs) return { s: sp.start, e: end };
      var t = playingIn(s), from;
      if (t === null || t > end - zoomMs * 0.75) from = end - zoomMs;
      else from = Math.min(end - zoomMs, Math.max(sp.start, t - zoomMs / 2));
      return { s: Math.max(sp.start, from), e: Math.max(sp.start, from) + zoomMs };
    }
    function agoText(s, t) {
      var sp = sessionSpan(s);
      return clockOf(t).slice(0, 8) + " · " + (sp.live ? tr("rec.ago", "{{time}} ago", { time: len(Date.now() - t) }) : tr("rec.in", "{{time}} in", { time: len(t - sp.start) }));
    }
    function renderWhole() {
      var box = q(".cv-whole"), s = wholeSession();
      box.hidden = !s;
      // (🎯 Review shots: ⏮ / ⏪ once there's a recording to go back in, "(will keep recording)" while one records)
      q(".cv-jump").hidden = !s;
      q(".cv-review-empty").hidden = !!s;
      q(".cv-keeps").hidden = !sessions.some(function (x) { return sessionSpan(x).live; });
      if (!s) return;
      var sp = sessionSpan(s), w = wholeWindow(s), line = q(".cv-wline");
      var p = function (t) { return Math.max(0, Math.min(100, (t - w.s) / (w.e - w.s) * 100)); };
      q(".cv-whole-what").innerHTML = esc(s.id) + " · " + (sp.live ? '<span class="on-air">' + esc(tr("rec.wholeLive", "● recording · {{time}} so far", { time: len(sp.end - sp.start) })) + "</span>" :
        sp.paused ? '<span class="paused">' + esc(tr("rec.wholePaused", "⏸ paused · {{time}} so far", { time: len(sp.end - sp.start) })) + "</span>" : esc(len(sp.end - sp.start)));
      // (the ⏸ pauses: gaps between its files)
      var ps = partsOf(s), gaps = "";
      for (var g = 1; g < ps.length; g++) {
        var from = ps[g - 1].endedAt, to = ps[g].startedAt;
        if (from && to - from > 3000 && to >= w.s && from <= w.e) gaps += '<div class="gap" title="' + esc(tr("rec.pauseGap", "⏸ paused")) + '" style="left:' + p(from) + "%;width:" + (p(to) - p(from)) + '%"></div>';
      }
      // the cues (gold) and the games' starts (blue), and the time along it
      var marks = cues.filter(function (c) { return (c.session ? c.session === s.id : c.startedAt >= sp.start && c.startedAt <= sp.end) && (c.endedAt || sp.end) >= w.s && c.startedAt <= w.e; }).map(function (c) {
        if (c.kind === "game") return '<div class="c g" title="' + esc(c.name || "Game") + '" style="left:' + p(c.startedAt) + '%"></div>';
        return '<div class="c' + (c.kind === "win" ? " w" : "") + '" title="' + esc(c.name || nameFor(c)) + '" style="left:' + p(c.startedAt) + "%;width:" + Math.max(0.3, p(c.endedAt || sp.end) - p(c.startedAt)) + '%"></div>';
      }).join("");
      var span = w.e - w.s, steps = [10000, 30000, 60000, 300000, 600000, 900000, 1800000, 3600000, 7200000], step = steps[steps.length - 1];
      for (var i = 0; i < steps.length; i++) if (span / steps[i] <= 10) { step = steps[i]; break; }
      var ticks = "";
      for (var k = Math.ceil(w.s / step) * step; k <= w.e; k += step) {
        if (p(k) < 3 || p(k) > 97) continue;
        ticks += '<div class="tk" style="left:' + p(k) + '%">' + clockOf(k).slice(0, step < 60000 ? 8 : 5) + "</div>";
      }
      q(".cv-wmarks").innerHTML = gaps + marks + ticks;
      q(".cv-wlive").hidden = !(sp.live && w.e >= sp.end - 1000);
      var t = wdrag ? wdrag.t : playingIn(s), head = q(".cv-whead");
      head.hidden = t === null || t < w.s || t > w.e;
      if (!head.hidden) head.style.left = p(t) + "%";
      q(".cv-wat").textContent = t !== null ? "▶ " + agoText(s, t) : tr("rec.notPlaying", "Click or drag the line to go back to any moment");
      q(".cv-golive").hidden = !sp.live;
      root.querySelectorAll(".cv-zoom button").forEach(function (b) { b.classList.toggle("on", +b.getAttribute("data-z") === zoomMs); });
      line.setAttribute("data-s", w.s);
      line.setAttribute("data-e", w.e);
    }
    // (the recording grows: its line moves on every second)
    setInterval(function () { if (root.isConnected && !wdrag && sessions.some(function (x) { return sessionSpan(x).live; })) renderWhole(); }, 1000);
    // ±10 s, ±1 min from the playhead (from now when nothing plays), 🔴 Live
    function wholeStep(delta) {
      var s = wholeSession();
      if (!s) return;
      var sp = sessionSpan(s), from = playingIn(s), playing = !play || !video.paused;
      if (delta === "live") { seekTo(Math.max(sp.start, sp.end - 8000), null, true); return; }
      if (from === null) from = sp.end;
      seekTo(Math.max(sp.start, Math.min(sp.end - 1500, from + delta)), null, playing);
      renderWhole();
    }
    root.querySelector(".cv-whole").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) return;
      if (b.hasAttribute("data-z")) { zoomMs = +b.getAttribute("data-z"); renderWhole(); return; }
      if (b.hasAttribute("data-w")) { var w = b.getAttribute("data-w"); wholeStep(w === "live" ? "live" : +w); }
    });
    // ⏮ 5 s before the last shot (2026-12-28, the owner: "a button that goes directly 5 seconds before the last shot,
    // use shot detection for this"): the camera's shots kept with the recording (shots.json - record.html sends each
    // one as its balls stop), from 5 s before the player got down on it - where 🎯 Auto cue's clips start. Pressed
    // again while that shot's still on screen: the one before it.
    var SHOT_LEAD_MS = 5000;
    var shotJump = null; // { session, at: the shot's start, end } - the shot it went to
    function shotStartOf(x) { return x.aimAt || x.beganAt || 0; }
    // (to the second - two shots can be a few seconds apart)
    function shotClock(t) { return new Date(t).toLocaleTimeString(pageLang(), { hour: "numeric", minute: "2-digit", second: "2-digit" }); }
    function lastShot() {
      var s = wholeSession();
      if (!s) return;
      api("/api/rec/" + encodeURIComponent(s.id) + "/shots").then(function (r) {
        var sp = sessionSpan(s);
        var shots = (r.shots || []).filter(function (x) { return x && x.shot && shotStartOf(x) >= sp.start - 1000; }).sort(function (a, b) { return shotStartOf(a) - shotStartOf(b); });
        var t = playingIn(s);
        var again = shotJump && shotJump.session === s.id && t !== null && t >= shotJump.at - SHOT_LEAD_MS - 1500 && t <= shotJump.end + 15000;
        var pick = null;
        shots.forEach(function (x) { if (!again || shotStartOf(x) < shotJump.at) pick = x; });
        if (!pick) {
          status(again ? tr("rec.lastShotNoMore", "⏮ No shot before that one in this recording.") : tr("rec.lastShotNone", "⏮ No shot seen in this recording yet - the camera page finds them (📷 Set Up Camera on the scoreboard, the table calibrated)."), "review");
          return;
        }
        var at = shotStartOf(pick), back = shots.length - shots.indexOf(pick);
        shotJump = { session: s.id, at: at, end: pick.endedAt || at };
        if (!seekTo(Math.max(sp.start, at - SHOT_LEAD_MS), null, true)) return;
        status(back === 1 ? tr("rec.lastShotAt", "⏮ The last shot ({{time}}), from 5 s before it - again for the one before.", { time: shotClock(at) })
          : tr("rec.shotBackAt", "⏮ {{n}} shots back ({{time}}), from 5 s before it - again for the one before.", { n: back, time: shotClock(at) }), "review");
        renderWhole();
      }).catch(function (e) { status(tr("rec.lastShotFailed", "⏮ Couldn't read the camera's shots: {{error}}", { error: e.message }), "review"); });
    }
    // ⏪ back as many seconds as asked (the owner: "an imput to go back X seconds so we can review doubtful shots"):
    // from where it plays, or from now when nothing plays - the number kept on this device
    var BACK_KEY = "pmc-cv-back-secs";
    var backInput = q(".cv-back-secs");
    var backKept = 0;
    try { backKept = Math.round(+localStorage.getItem(BACK_KEY)); } catch (e) {}
    backInput.value = backKept >= 1 ? Math.min(3600, backKept) : 10;
    function backBy() {
      var secs = Math.max(1, Math.min(3600, Math.round(+backInput.value))) || 10;
      backInput.value = secs;
      try { localStorage.setItem(BACK_KEY, String(secs)); } catch (e) {}
      wholeStep(-secs * 1000);
    }
    q(".cv-jump").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-j]");
      if (!b) return;
      if (b.getAttribute("data-j") === "last-shot") lastShot();
      else backBy();
    });
    backInput.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); backBy(); } });
    backInput.addEventListener("change", function () { var v = Math.round(+backInput.value); if (v >= 1) try { localStorage.setItem(BACK_KEY, String(Math.min(3600, v))); } catch (e) {} });
    // drag along it: the picture follows; let go - it plays from there (if it was playing)
    (function () {
      var line = q(".cv-wline"), bubble = q(".cv-wbubble"), lastSeek = 0;
      function timeAt(e, w) { var r = line.getBoundingClientRect(); return w.s + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (w.e - w.s); }
      function showBubble(s, w, t) { bubble.hidden = false; bubble.textContent = agoText(s, t); bubble.style.left = Math.max(6, Math.min(94, (t - w.s) / (w.e - w.s) * 100)) + "%"; }
      line.addEventListener("pointerdown", function (e) {
        var s = wholeSession();
        if (!s) return;
        e.preventDefault();
        try { line.setPointerCapture(e.pointerId); } catch (err) {}
        var w = wholeWindow(s), t = timeAt(e, w);
        wdrag = { w: w, s: s, t: t, playing: !play || !video.paused };
        showBubble(s, w, t);
        renderWhole();
      });
      line.addEventListener("pointermove", function (e) {
        var s = wdrag ? wdrag.s : wholeSession();
        if (!s) return;
        var w = wdrag ? wdrag.w : wholeWindow(s), t = timeAt(e, w);
        showBubble(s, w, t);
        if (!wdrag) return;
        wdrag.t = t;
        renderWhole();
        if (Date.now() - lastSeek > 250) { lastSeek = Date.now(); seekTo(Math.min(t, sessionSpan(s).end - 1500), null, false); }
      });
      line.addEventListener("pointerleave", function () { if (!wdrag) bubble.hidden = true; });
      function done() {
        if (!wdrag) return;
        var d = wdrag;
        wdrag = null;
        bubble.hidden = true;
        seekTo(Math.max(sessionSpan(d.s).start, Math.min(d.t, sessionSpan(d.s).end - 1500)), null, d.playing);
        renderWhole();
      }
      line.addEventListener("pointerup", done);
      line.addEventListener("pointercancel", done);
    })();

    // ---- the cue being viewed: its timeline and marks ----
    function windowOf() {
      var s = sel.startedAt - CONTEXT_MS, e = (sel.endedAt || Date.now()) + CONTEXT_MS;
      var sess = sessions.filter(function (x) { return x.id === sel.session; })[0] || (locate(sel.startedAt) || {}).session;
      if (sess) { var sp = sessionSpan(sess); s = Math.max(s, sp.start); e = Math.min(e, sp.live ? Date.now() : sp.end); }
      return { s: s, e: Math.max(e, s + 1000) };
    }
    function pct(t, w) { return Math.max(0, Math.min(100, (t - w.s) / (w.e - w.s) * 100)); }
    function renderLine() {
      if (!sel) return;
      var w = windowOf(), line = q(".cv-line"), end = sel.endedAt || Date.now();
      q(".cv-span").style.left = pct(sel.startedAt, w) + "%";
      q(".cv-span").style.width = (pct(end, w) - pct(sel.startedAt, w)) + "%";
      q('.cv-handle[data-h="start"]').style.left = pct(sel.startedAt, w) + "%";
      q('.cv-handle[data-h="end"]').style.left = pct(end, w) + "%";
      q('.cv-handle[data-h="end"]').hidden = !sel.endedAt;
      var t = wallTime(), head = q(".cv-head");
      head.hidden = t === null || t < w.s || t > w.e;
      if (!head.hidden) head.style.left = pct(t, w) + "%";
      var sess = sessions.filter(function (x) { return x.id === sel.session; })[0];
      q(".cv-live").hidden = !(sess && !sess.endedAt);
      if (!line.dataset.ticks || line.dataset.ticks !== w.s + "-" + w.e) {
        line.dataset.ticks = w.s + "-" + w.e;
        line.querySelectorAll(".cv-tick").forEach(function (x) { x.remove(); });
        var step = (w.e - w.s) > 180000 ? 60000 : (w.e - w.s) > 60000 ? 15000 : 5000;
        for (var k = Math.ceil(w.s / step) * step; k <= w.e; k += step) {
          var tk = document.createElement("div");
          tk.className = "cv-tick";
          tk.style.left = pct(k, w) + "%";
          tk.textContent = clockOf(k).slice(0, 8);
          line.appendChild(tk);
        }
      }
      q(".cv-st").textContent = clockOf(sel.startedAt);
      q(".cv-et").textContent = sel.endedAt ? clockOf(sel.endedAt) + "  (" + len(sel.endedAt - sel.startedAt) + ")" : "still marking...";
      renderName();
    }
    function renderName() {
      var box = q(".cv-name");
      if (box.querySelector("input")) return;
      box.innerHTML = sel ? esc(sel.name || nameFor(sel)) + (dirty ? ' <span class="cv-dirty">· not saved</span>' : "") : "";
    }
    function setMark(which, t) {
      if (!sel) return;
      var w = windowOf();
      t = Math.round(Math.max(w.s, Math.min(w.e, t)));
      // (a 🎱 game mark is a moment: it moves whole, its name kept)
      if (sel.kind === "game") {
        sel.startedAt = sel.endedAt = sel.markedAt = t;
        sel.duration = 0;
        dirty = true;
        renderLine();
        renderButtons();
        return;
      }
      if (which === "start") sel.startedAt = Math.min(t, (sel.endedAt || Date.now()) - 1000);
      else sel.endedAt = Math.max(t, sel.startedAt + 1000);
      if (sel.endedAt) sel.duration = sel.endedAt - sel.startedAt;
      if (!sel.customName) sel.name = nameFor(sel);
      dirty = true;
      renderLine();
      renderButtons();
    }
    function renderButtons() {
      var has = !!sel, finished = has && !!sel.endedAt;
      root.querySelectorAll(".cv-edit button").forEach(function (b) { b.disabled = !has; });
      q('[data-a="save"]').disabled = !dirty;
      q('[data-a="revert"]').disabled = !dirty;
      // (a 🎱 game mark is a moment - no clip of it)
      q('[data-a="export"]').disabled = !finished || !cutOk || sel.kind === "game";
      q('[data-a="export"]').title = cutOk ? "Save, cut it out and download it" : noCutWhy();
      ["e-1", "e+1", "e-here"].forEach(function (a) { q('[data-a="' + a + '"]').disabled = !finished; });
    }
    function select(id, autoplay) {
      var c = cues.filter(function (x) { return x.id === id; })[0];
      if (!c) return;
      if (dirty && sel && sel.id !== id) { save().then(function () { select(id, autoplay); }).catch(function (e) { status("Couldn't save the changes: " + e.message); }); return; }
      saved = c;
      sel = JSON.parse(JSON.stringify(c));
      dirty = false;
      q(".cv-edit").hidden = false;
      // (picked in 🏁 After the game's list: 🎯 Review shots, where it plays, opened)
      if (window.PMCFold) window.PMCFold.open(q('.cv-sec[data-sec="review"]'), true);
      seekTo(sel.startedAt, sel.endedAt || null, autoplay !== false);
      renderLine();
      renderButtons();
      renderRows();
      status(sel.endedAt ? "" : "Still being marked - say \"finish\" or press F on the recording page.", "review");
    }
    function save() {
      if (!sel || !dirty) return Promise.resolve(sel);
      var patch = { startedAt: sel.startedAt, endedAt: sel.endedAt || null, duration: sel.duration || null, name: sel.name || nameFor(sel), customName: !!sel.customName };
      return api("/api/rec/cues/" + sel.id, patch, "PATCH").then(function (c) {
        Object.assign(saved, c);
        sel = JSON.parse(JSON.stringify(saved));
        dirty = false;
        status("Saved: " + sel.name);
        renderLine(); renderButtons(); renderRows();
        return sel;
      });
    }
    function exportClip() {
      if (!sel || !sel.endedAt) return;
      var btn = q('[data-a="export"]');
      btn.disabled = true;
      status("Cutting the clip...");
      return save().then(function () {
        return api("/api/rec/cues/" + sel.id + "/clip", {}, "POST");
      }).then(function (r) {
        saved.clip = sel.clip = r.file;
        downloadFrom("/api/rec/clips/" + encodeURIComponent(r.file), r.file);
        status("Exported: " + r.file + " - downloaded, and kept in " + r.folder);
        renderRows();
        return r;
      }).catch(function (e) { status("Couldn't export: " + e.message); })
        .then(function (r) { renderButtons(); return r; });
    }

    // the timeline: click to go there, drag a handle to move that mark
    (function () {
      var line = q(".cv-line"), drag = null;
      function timeAt(e) { var r = line.getBoundingClientRect(), w = windowOf(); return w.s + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (w.e - w.s); }
      line.addEventListener("pointerdown", function (e) {
        if (!sel) return;
        e.preventDefault();
        var h = e.target.closest(".cv-handle");
        line.setPointerCapture(e.pointerId);
        drag = h ? h.getAttribute("data-h") : "seek";
        if (drag === "seek") seekTo(timeAt(e), null, false);
      });
      line.addEventListener("pointermove", function (e) {
        if (!drag || !sel) return;
        if (drag === "seek") seekTo(timeAt(e), null, false);
        else { setMark(drag, timeAt(e)); seekTo(drag === "start" ? sel.startedAt : sel.endedAt, null, false); }
      });
      ["pointerup", "pointercancel"].forEach(function (t) { line.addEventListener(t, function () { drag = null; }); });
    })();

    root.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b || !root.contains(b)) return;
      var a = b.getAttribute("data-a");
      if (!a) return;
      var here = wallTime();
      if (a === "s-1") setMark("start", sel.startedAt - 1000);
      if (a === "s+1") setMark("start", sel.startedAt + 1000);
      if (a === "e-1") setMark("end", sel.endedAt - 1000);
      if (a === "e+1") setMark("end", sel.endedAt + 1000);
      if (a === "s-here" && here !== null) setMark("start", here);
      if (a === "e-here" && here !== null) setMark("end", here);
      if (a === "play") seekTo(sel.startedAt, sel.endedAt || null, true);
      if (a === "from-start") seekTo(sel.startedAt, null, false);
      if (a === "save") save().catch(function (err) { status("Couldn't save: " + err.message); });
      if (a === "revert") { sel = JSON.parse(JSON.stringify(saved)); dirty = false; renderLine(); renderButtons(); status("Back as it was."); }
      if (a === "export") exportClip();
      if (a === "rename") renameBox();
      if (a === "delete" && sel) deleteCue(sel.id);
      if (a === "new") newCueHere();
    });
    function renameBox() {
      var box = q(".cv-name"), input = document.createElement("input");
      input.value = sel.name || nameFor(sel);
      box.innerHTML = ""; box.appendChild(input); input.focus(); input.select();
      var done = function (keep) {
        if (!input.isConnected) return;
        var v = input.value.trim();
        box.innerHTML = "";
        if (keep && v && v !== sel.name) { sel.name = v; sel.customName = true; dirty = true; renderButtons(); }
        renderName();
      };
      input.addEventListener("keydown", function (k) { if (k.key === "Enter") done(true); if (k.key === "Escape") done(false); k.stopPropagation(); });
      input.addEventListener("blur", function () { done(true); });
    }
    // ---- deleting: a first click asks ("Delete?", 4 s), a second deletes ----
    function askSure(what, id) {
      if (sure && sure.what === what && sure.id === id && Date.now() < sure.until) { sure = null; return true; }
      sure = { what: what, id: id, until: Date.now() + 4000 };
      setTimeout(function () { if (sure && Date.now() >= sure.until) { sure = null; renderSure(); } }, 4100);
      renderSure();
      return false;
    }
    function renderSure() {
      root.querySelectorAll("button.cv-del").forEach(function (b) {
        var on = !!sure && b.getAttribute("data-del") === sure.what && b.getAttribute("data-id") === sure.id;
        b.classList.toggle("sure", on);
        var kind = b.getAttribute("data-del");
        if (!kind) return;
        b.textContent = on ? (sure.what === "session" ? "Delete this recording?" : sure.what === "folder" ? "Delete this folder?" : "Delete?") : (kind === "session" || kind === "folder" ? "🗑 Delete" : "🗑");
      });
      // (the checked cues' 🗑 asks too)
      var gdel = q(".cv-group-del");
      if (gdel) {
        var gon = !!sure && sure.what === "group";
        gdel.classList.toggle("sure", gon);
        var n = Object.keys(picked).length;
        gdel.textContent = gon ? "Delete " + n + " cue" + (n === 1 ? "" : "s") + "?" : "🗑 Delete";
      }
      var own = q('.cv-edit [data-a="delete"]'), mine = !!sure && sure.what === "cue" && !!sel && sure.id === sel.id;
      own.textContent = mine ? "Delete?" : "🗑";
      own.style.cssText = mine ? "background:#b3261e;border-color:#b3261e;color:#fff;font-weight:800" : "";
    }
    function deleteCue(id) {
      if (!askSure("cue", id)) return;
      api("/api/rec/cues/" + encodeURIComponent(id), undefined, "DELETE").then(function () {
        var c = cues.filter(function (x) { return x.id === id; })[0];
        cues = cues.filter(function (x) { return x.id !== id; });
        if (sel && sel.id === id) { sel = saved = null; dirty = false; q(".cv-edit").hidden = true; renderName(); }
        renderRows(); renderSessions();
        status("Deleted: " + (c ? c.name || nameFor(c) : "the cue"));
        if (opts.onDelete) opts.onDelete(id);
      }).catch(function (e) { status("Couldn't delete it: " + e.message); });
    }
    function deleteSession(id) {
      if (!askSure("session", id)) return;
      status(onWebsite() ? "Moving the recording to “Deleted recordings”..." : "Moving the recording to the Trash...", "after");
      api("/api/rec/sessions/" + encodeURIComponent(id), undefined, "DELETE").then(function (r) {
        if (play && play.session.id === id) { video.pause(); video.removeAttribute("src"); video.load(); play = null; }
        if (sel && sel.session === id) { sel = saved = null; dirty = false; q(".cv-edit").hidden = true; renderName(); }
        var withCues = r.cues ? " (with its " + r.cues + " cue" + (r.cues === 1 ? "" : "s") + ")" : "";
        status(r.local ? tr("rec.deletedWebsite", "Recording {{id}} is in “{{where}}”{{cues}} - in {{folder}}, to put back or empty there.", { id: id, where: "Deleted recordings", cues: withCues, folder: folder })
          : "Recording " + id + " is in the Trash" + withCues + " - the exported clips are kept.", "after");
        return refresh();
      }).catch(function (e) { status("Couldn't delete it: " + e.message, "after"); });
    }
    // a cue of your own: 20 s from the playhead (or the last 20 s recorded), then set it right
    function newCueHere() {
      var here = wallTime(), live = sessions.filter(function (s) { return sessionSpan(s).live; })[0];
      var start = here !== null ? here : live ? Date.now() - 20000 : null;
      if (start === null) { status(tr("rec.playFirst", "Play a recording first (click or drag its line), then ＋ Add a cue here.")); return; }
      var at = locate(start);
      if (!at) { status("That moment isn't in a recording."); return; }
      var end = Math.min(start + 20000, at.session.endedAt || Date.now());
      // (the game being played then: the last 🎱 game mark before it)
      var game = cues.filter(function (x) { return x.kind === "game" && x.startedAt <= start && (!x.session || x.session === at.session.id); }).sort(function (a, b) { return b.startedAt - a.startedAt; })[0] || {};
      var c = { startedAt: Math.round(start), markedAt: Math.round(start), endedAt: Math.round(end), duration: Math.round(end - start), player: "", matchup: game.matchup || "", gameType: game.gameType || "", gameLabel: game.gameLabel || "", position: game.position || "", source: "by hand", session: at.session.id };
      c.name = nameFor(c);
      api("/api/rec/cues", c).then(function (savedCue) {
        cues.unshift(savedCue);
        renderRows();
        renderWhole();
        select(savedCue.id, false);
        status(tr("rec.cueAdded", "＋ A cue at {{time}} - set its start and end (drag the yellow handles, or I / O), then 💾 Save.", { time: clockOf(c.startedAt).slice(0, 8) }));
      }).catch(function (err) { status("Couldn't add the cue: " + err.message); });
    }
    // 🏆 The scoreboard's games, from this browser's storage (the scoreboard runs on this computer,
    // beside the recording page): the open session's (state.gameHistory) and every player's saved
    // ones (js/big-store.js - the scoreboard's "playerStats"); and the players' Q-Scores (ratings)
    function scoreboardGames() {
      var history = [], ratings = null, statsKey = "poolMasterCounter.playerStats.v1";
      try { history = (JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "null") || {}).gameHistory || []; } catch (e) {}
      try { ratings = JSON.parse(localStorage.getItem("poolMasterCounter.ratings.v1") || "null"); } catch (e) {}
      var stats = Promise.resolve(null);
      if (window.PMCBigStore) {
        window.PMCBigStore.register("playerStats", statsKey);
        stats = window.PMCBigStore.load("playerStats", null).catch(function () { return null; });
      }
      return stats.then(function (ps) {
        if (!ps) try { ps = JSON.parse(localStorage.getItem(statsKey) || "null"); } catch (e) {}
        return { gameHistory: Array.isArray(history) ? history : [], playerStats: ps || {}, ratings: ratings && typeof ratings === "object" ? ratings : null };
      });
    }
    // a winning shot still named as before the race score and the time were in it: "winning shot
    // Bob vs Luc-8-Ball-1-0" - its score (position) last (" (2)" after it allowed)
    function oldWinName(c) {
      var base = String(c.name || "").replace(/ \(\d+\)$/, ""), score = String(c.position || "");
      return c.source === "winning shot" && base.indexOf("winning shot ") === 0 && !!score && base.slice(-(score.length + 1)) === "-" + score;
    }
    // 🏆 The winning shots' start and stop, kept on this device (2026-11-26, the user: "i want to be
    // able to control how long before I click on the winner score the winning cue will stop, say I
    // click at 4:05:00 and I set 5 seconds, it should make a clip from the start that is [x] seconds
    // before till [x] seconds before the click"): the start, s before the win was entered on the
    // scoreboard; the stop, s before it or after it (25 s before to 5 s after, as before) - or, ball
    // ("i need to be able to set either the last shot of set it by hand"): the last shot's ball
    // going in, when the camera saw it (2 s after - as long a clip; not seen: by hand); tail: how
    // long after it ("I want to be able to change the 2 into what I want" - 2026-11-28).
    var WIN_KEY = "pmc-win-clip", winOpts = { from: 25, to: 5, after: true, ball: true, tail: 2 };
    try { Object.assign(winOpts, JSON.parse(localStorage.getItem(WIN_KEY) || "{}")); } catch (e) {}
    function tidyWinOpts() {
      winOpts.from = clampNum(winOpts.from, 2, 600, 25);
      winOpts.after = winOpts.after !== false;
      winOpts.to = clampNum(winOpts.to, 0, winOpts.after ? 120 : winOpts.from - 1, 5);
      winOpts.ball = winOpts.ball !== false;
      winOpts.tail = clampNum(winOpts.tail, 0, 30, 2);
    }
    function winRule() { tidyWinOpts(); return { startMs: winOpts.from * 1000, stopMs: (winOpts.after ? -winOpts.to : winOpts.to) * 1000, ballIn: winOpts.ball, tailMs: winOpts.tail * 1000 }; }
    if (opts.sessions) {
      var renderWinOpts = function () {
        tidyWinOpts();
        q(".cv-win-from").value = winOpts.from;
        q(".cv-win-to").value = winOpts.to;
        q(".cv-win-when").value = winOpts.after ? "after" : "before";
        q(".cv-win-tail").value = winOpts.tail;
        q(".cv-win-shot").checked = winOpts.ball;
        q(".cv-win-hand").checked = !winOpts.ball;
      };
      q(".cv-win-opts").addEventListener("change", function () {
        winOpts = { from: q(".cv-win-from").value, to: q(".cv-win-to").value, after: q(".cv-win-when").value === "after", ball: q(".cv-win-shot").checked, tail: q(".cv-win-tail").value };
        renderWinOpts();
        try { localStorage.setItem(WIN_KEY, JSON.stringify(winOpts)); } catch (e) {}
      });
      renderWinOpts();
    }
    // 🔍 the ball that won each of `wins` (recording s), found in the recording itself (2026-11-28, the
    // user: "it seem that the app is not catching the shots. i need a post analysis of the shots when
    // building the videos, basically when the camera sees a cue on the table and a ball falling in the
    // pocket before the win" - POST /api/rec/:id/scan, server/shot-scan.js; the server keeps what it
    // found, one look per win), when the clips end after the last shot and ffmpeg is there
    // -> Promise of { a win's at: { shots, drops, cues, frames, tableFrames } }
    // (recording s's wins, from the scoreboard's games src - a win in a ⏸ pause, or before the first
    // file: not in the video)
    function sessionWins(s, src) {
      var sp = sessionSpan(s);
      return window.PMCLib.winningShots.between(src, sp.start, sp.end).filter(function (w) { var at = locate(w.at, s.id); return at && at.session.id === s.id; });
    }
    // (what was found worth going by: the table seen in most of the frames - not a green patch now and
    // then, someone in front of the camera all along)
    function tableSeen(r) { return !!r && r.tableFrames > 0 && r.tableFrames >= 0.4 * r.frames; }
    // (run: several recordings in one go - the wins looked at in the ones before (done), all of theirs
    // (n), when it began, which recording this is (rec): one bar for them all)
    function scanWins(s, wins, run) {
      var out = {}, began = Date.now();
      run = run || { done: 0, n: wins.length, began: began, rec: "" };
      if (!winRule().ballIn || !scanOk || !wins.length) return Promise.resolve(out);
      return wins.reduce(function (chain, w, k) {
        return chain.then(function () {
          return lookFor(s.id, w.at, k ? wins[k - 1].at : 0, run.done + k, run.n, run.began, w.gameType, run.rec).then(function (r) { out[w.at] = r; }).catch(function () {});
        });
      }, Promise.resolve()).then(function () {
        ga("shot_scan_run", { kind: "winning_shots", count: wins.length, duration_s: Math.round((Date.now() - began) / 1000) });
        return out;
      });
    }
    // 🏆 every game won during the checked recordings: a cue each (from the start to the stop chosen -
    // see winOpts - or as long a clip ending the seconds chosen after the ball that won it went in, as
    // the recording shows it - see scanWins), cut into the Clips folder - the ones already made kept,
    // not made twice; made with other numbers (and not moved by hand since): cut again with these.
    // Several recordings in one go, the oldest first (2026-12-21, the user: "i have 3 recordings of the
    // same day and I need to get all the winning shots for the whole day, i need checkboxes instead of
    // buttons for winning shots and the system should be able to get them all in one list in time/date
    // order so I can export them as one movie"): a box on each recording, one 🏆 Winning shots above
    // them; then the list is those days' winning shots in the order they were won, every one checked -
    // 🎞 One video the next click
    var winsBusy = false, sessPicked = {}; // (the recordings checked: id -> true)
    function winningShots(ids) {
      var W = window.PMCLib && window.PMCLib.winningShots;
      var list = sessions.filter(function (x) { return ids.indexOf(x.id) !== -1; }).sort(function (a, b) { return sessionSpan(a).start - sessionSpan(b).start; });
      if (!list.length || !W || winsBusy) return;
      var many = list.length > 1;
      winsBusy = true;
      renderSessGroup();
      status(many ? tr("rec.winLookingMany", "🏆 Looking for the games won during the {{n}} recordings...", { n: list.length }) : tr("rec.winLooking", "🏆 Looking for the games won during this recording..."), "after");
      // (then the list: those days' winning shots, all of them - checked, for 🎞 One video)
      var done = function (text, shown) {
        winsBusy = false;
        if (shown) { winsDays = list.map(function (s) { return poolDayOf(sessionSpan(s).start); }).filter(function (d, k, all) { return all.indexOf(d) === k; }); picked = {}; }
        status(text, "after");
        return refresh().then(function () {
          if (!shown) return;
          shownCues().forEach(function (c) { if (c.kind !== "game" && c.endedAt) picked[c.id] = true; });
          var n = Object.keys(picked).length;
          shareReady = null;
          renderRows(); renderGroup();
          if (n) status(text + " " + tr("rec.winChecked", "☑ All {{n}} checked, in the order they happened: 🎞 One video makes them one movie.", { n: n }), "after");
        });
      };
      // (the cues as saved - one moved by hand on the other page too)
      var cuesNow = api("/api/rec/cues").then(function (r) { cues = (r.cues || []).sort(function (a, b) { return (b.startedAt || 0) - (a.startedAt || 0); }); });
      Promise.all([scoreboardGames(), cuesNow]).then(function (got) {
        var src = got[0], run = { done: 0, n: 0, began: Date.now(), rec: "" }, out = [];
        list.forEach(function (s) { run.n += sessionWins(s, src).length; });
        return list.reduce(function (chain, s, k) {
          return chain.then(function () {
            run.rec = many ? tr("rec.scanRecording", "recording {{i}} of {{n}}", { i: k + 1, n: list.length }) : "";
            return winsOf(s, src, run).then(function (r) { out.push(r); run.done += r.wins; });
          });
        }, Promise.resolve()).then(function () {
          if (!many) return done(out[0].text, out[0].shown);
          // (several: what was done in them all, in one)
          var total = 0, renamed = 0, respanned = 0, where = folder + "/Clips", none = [];
          out.forEach(function (r, k) { total += r.total; renamed += r.renamed; respanned += r.respanned; if (r.where) where = r.where; if (!r.wins) none.push(list[k].id); });
          if (!total) return done(tr("rec.winNoneMany", "🏆 No game was won on this computer's scoreboard while these {{n}} recordings ran.", { n: list.length }));
          var text = cutOk ? tr("rec.winDoneMany", "🏆 {{n}} winning shots from {{r}} recordings - green in the list, and in {{folder}}.", { n: total, r: list.length, folder: where }) :
            onWebsite() ? tr("rec.winNoCutWebsite", "🏆 {{n}} winning shots added to the list (in green) - cutting them out as clips isn't on the website yet.", { n: total }) :
            tr("rec.winNoFfmpeg", "🏆 {{n}} winning shots added to the list (in green) - cutting the clips needs ffmpeg on the computer.", { n: total });
          if (respanned) text = tr("rec.winRespanned", "🏆 {{n}} winning shots cut again, with the new start and stop.", { n: respanned }) + " " + text;
          if (renamed) text = tr("rec.winRenamed", "🏆 {{n}} winning shots named again, with the race score and the time.", { n: renamed }) + " " + text;
          if (none.length) text += " " + tr("rec.winNoneIn", "No game was won while {{list}} ran.", { list: none.join(", ") });
          return done(text, true);
        });
      }).catch(function (err) { done(tr("rec.winFailed", "🏆 Couldn't make the winning shots: {{error}}", { error: err.message })); });
    }
    // (one recording's: its games' cues made, named again, cut again, cut out - said as for that one
    // alone -> Promise of { text, shown, wins: its games, total: its winning shots, renamed, respanned,
    // where: the clips' folder })
    function winsOf(s, src, run) {
      var W = window.PMCLib.winningShots, sp = sessionSpan(s), wins = sessionWins(s, src);
      var result = function (text, shown, more) { return Object.assign({ text: text, shown: !!shown, wins: wins.length, total: 0, renamed: 0, respanned: 0, where: "" }, more || {}); };
      if (!wins.length) return Promise.resolve(result(tr("rec.winNone", "🏆 No game was won on this computer's scoreboard while this recording ran.")));
      // (the camera's shots while it recorded: each clip ends 2 s after the ball that won it went in)
      var shotsOf = api("/api/rec/" + encodeURIComponent(s.id) + "/shots").then(function (r) { return r.shots || []; }).catch(function () { return []; });
      // (🔍 each one's ball, found in the recording)
      return Promise.all([shotsOf, scanWins(s, wins, run)]).then(function (got) {
        var shots = got[0], video = got[1];
        var mine = function () { return cues.filter(function (c) { return c.kind === "win" && c.session === s.id; }); };
        var theCue = function (w) { return mine().filter(function (c) { return Math.abs((c.winAt || 0) - w.at) < 2000; })[0]; };
        var fresh = wins.filter(function (w) { return !theCue(w); });
        // (one name each: the same score in another match of the same two gets " (2)")
        var taken = {};
        cues.forEach(function (c) { taken[c.name] = true; });
        var made = [];
        // ones made before their names had the race score and the time ("...-8-Ball-1-0") - or
        // with a score since put right ("...-1-0-<time>": a team race's, counted per pair since
        // 2026-11-26): named again, their clips with them - a name changed by hand stays
        var scoreFixed = function (c, w) {
          var base = String(c.name || "").replace(/ \(\d+\)$/, "");
          return !!c.position && c.position !== w.score && base === W.shotName(Object.assign({}, w, { score: c.position }));
        };
        var stale = wins.filter(function (w) { var c = theCue(w); return c && (oldWinName(c) || scoreFixed(c, w)) && c.name !== w.name; }), renamed = 0;
        // its clip's start and end: the numbers chosen (rule - null: the ones before 2026-11-26's
        // choices, 25 s before to 5 s after); its shot after the game before was won - not a shot
        // of that one's, the camera having missed this one's
        // (its ball: found in the recording - no ffmpeg, or no table to be seen in it: the camera's own
        // shots; r null: the camera's, as the ones before were made) - found in the recording: never
        // ending before the balls stopped rolling there (2026-12-05, the user: "in the last video, the
        // last shot got cut, again" - see W.clipSpan)
        var looked = function (w) { return tableSeen(video[w.at]) ? video[w.at] : null; };
        var rule = winRule(), spanOf = function (w, r) {
          var before = wins.filter(function (x) { return x.at < w.at; }).pop(), seen = r && looked(w);
          return W.clipSpan(w.at, sp.start, sp.end, seen ? seen.shots : shots, before ? before.at : null, r, seen || null);
        };
        var fromOf = function (w, span) { return span.ballInAt ? (looked(w) ? "video" : "camera") : null; };
        // ones made with other numbers (autoStart / autoEnd: as made; none: made before they were
        // kept, with the ones then), not moved by hand since: cut again with these
        var near = function (a, b) { return Math.abs(a - b) < 1000; };
        var respan = wins.filter(function (w) {
          var c = theCue(w);
          if (!c) return false;
          var made = typeof c.autoStart === "number" && typeof c.autoEnd === "number" ? { startedAt: c.autoStart, endedAt: c.autoEnd } : spanOf(w, null), want = spanOf(w, rule);
          return near(c.startedAt, made.startedAt) && near(c.endedAt, made.endedAt) && (Math.abs(c.startedAt - want.startedAt) >= 500 || Math.abs(c.endedAt - want.endedAt) >= 500);
        }), respanned = 0;
        var said = function (text) {
          if (respanned) text = tr("rec.winRespanned", "🏆 {{n}} winning shots cut again, with the new start and stop.", { n: respanned }) + " " + text;
          return renamed ? tr("rec.winRenamed", "🏆 {{n}} winning shots named again, with the race score and the time.", { n: renamed }) + " " + text : text;
        };
        return stale.reduce(function (chain, w) {
          return chain.then(function () {
            var c = theCue(w), name = w.name, n = 2;
            delete taken[c.name];
            while (taken[name]) name = w.name + " (" + n++ + ")";
            taken[name] = true;
            return api("/api/rec/cues/" + encodeURIComponent(c.id), { name: name, position: w.score, clipFollows: true }, "PATCH").then(function (saved) {
              cues[cues.indexOf(c)] = saved;
              renamed++;
            });
          });
        }, Promise.resolve()).then(function () { return respan.reduce(function (chain, w) {
          return chain.then(function () {
            var c = theCue(w), span = spanOf(w, rule);
            return api("/api/rec/cues/" + encodeURIComponent(c.id), { startedAt: span.startedAt, endedAt: span.endedAt, duration: span.endedAt - span.startedAt, ballInAt: span.ballInAt || null, ballFrom: fromOf(w, span), ballHow: span.how || null, autoStart: span.startedAt, autoEnd: span.endedAt, clip: null }, "PATCH").then(function (saved) {
              cues[cues.indexOf(c)] = saved;
              respanned++;
            });
          });
        }, Promise.resolve()); }).then(function () { return fresh.reduce(function (chain, w) {
          return chain.then(function () {
            var name = w.name, n = 2;
            while (taken[name]) name = w.name + " (" + n++ + ")";
            taken[name] = true;
            var span = spanOf(w, rule), who = [w.winners].concat(w.losers).map(function (names) { return names.join(" & "); });
            var c = { kind: "win", winAt: w.at, name: name, customName: true, startedAt: span.startedAt, markedAt: w.at, endedAt: span.endedAt, duration: span.endedAt - span.startedAt,
              player: w.winners.join("+"), opponent: w.losers.map(function (names) { return names.join("+"); }).join("+"), matchup: who.join(" v "), gameType: w.gameType, gameLabel: w.game, position: w.score, source: "winning shot", session: s.id, ballInAt: span.ballInAt || null,
              ballFrom: fromOf(w, span), ballHow: span.how || null, autoStart: span.startedAt, autoEnd: span.endedAt };
            return api("/api/rec/cues", c).then(function (savedCue) { cues.unshift(savedCue); made.push(savedCue); });
          });
        }, Promise.resolve()); }).then(function () {
          var todo = mine().filter(function (c) { return !c.clip; }), total = mine().length, where = folder + "/Clips";
          var end = function (text) { return result(said(text), true, { total: total, renamed: renamed, respanned: respanned, where: where }); };
          if (!todo.length) return end(made.length ? tr("rec.winDone", "🏆 {{n}} winning shots - green in the list, and in {{folder}}.", { n: total, folder: where }) : tr("rec.winAllWhere", "🏆 This recording's {{n}} winning shots are already in the list (in green), and in {{folder}}.", { n: total, folder: where }));
          if (!cutOk) return end(onWebsite() ? tr("rec.winNoCutWebsite", "🏆 {{n}} winning shots added to the list (in green) - cutting them out as clips isn't on the website yet.", { n: total }) : tr("rec.winNoFfmpeg", "🏆 {{n}} winning shots added to the list (in green) - cutting the clips needs ffmpeg on the computer.", { n: total }));
          var i = 0;
          return todo.reduce(function (chain, c) {
            return chain.then(function () {
              status(tr("rec.winCutting", "🏆 Cutting winning shot {{i}} of {{n}}...", { i: ++i, n: todo.length }) + (run.rec ? " · " + run.rec : ""), "after");
              return api("/api/rec/cues/" + encodeURIComponent(c.id) + "/clip", {}, "POST").then(function (r) { c.clip = r.file; if (r.folder) where = r.folder; renderRows(); });
            });
          }, Promise.resolve()).then(function () {
            return end(tr("rec.winDone", "🏆 {{n}} winning shots - green in the list, and in {{folder}}.", { n: total, folder: where }));
          });
        });
      });
    }
    // ⏪ N: a cue here; ← → 10 s back / on (Shift: a minute) while a recording plays - unless typing
    document.addEventListener("keydown", function (e) {
      if (!root.isConnected || !sessions.length || (e.target && /INPUT|SELECT|TEXTAREA|VIDEO/.test(e.target.tagName)) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (opts.keysWhen && !opts.keysWhen()) return;
      if (e.key === "n" || e.key === "N") { e.preventDefault(); newCueHere(); }
      else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && play) { e.preventDefault(); wholeStep((e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 60000 : 10000)); }
    });
    // I / O (start / end at the playhead) - unless typing
    document.addEventListener("keydown", function (e) {
      if (!sel || !root.isConnected || (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName))) return;
      if (opts.keysWhen && !opts.keysWhen()) return;
      var here = wallTime();
      if ((e.key === "i" || e.key === "I") && here !== null) { e.preventDefault(); setMark("start", here); }
      else if ((e.key === "o" || e.key === "O") && here !== null && sel.endedAt) { e.preventDefault(); setMark("end", here); }
    });

    // ---- the list ----
    // 🏆 After Winning shots, the list is that day's winning shots - every one, in the order
    // they were won (2026-11-16, the user: "i see 🏆 This recording's 31 winning shots are
    // already in the list ... I only get 5 that belong to the last race to. I need to be able to
    // get all the winning shots for the day" - the recording page's list shows its newest 12
    // cues only). winsDays: those pool days (5 a.m. to 5 a.m.) - the checked recordings' (2026-12-21, see
    // winningShots); ✕ Show every cue clears it. The day's
    // clicked cues with them, or on their own (2026-11-28, the user: "i also want to be able to select
    // both "winning shots" AND "clicked cues""): dayKinds - kept on this device.
    var winsDays = null, showAll = false, DAY_KEY = "pmc-day-kinds", dayKinds = { wins: true, clicked: false };
    try { Object.assign(dayKinds, JSON.parse(localStorage.getItem(DAY_KEY) || "{}")); } catch (e) {}
    // (a clicked cue: one marked - not a winning shot, not a game's mark)
    function clickedCue(c) { return c.kind !== "win" && c.kind !== "game"; }
    function poolDayOf(t) {
      var d = new Date(t);
      if (d.getHours() < 5) d.setDate(d.getDate() - 1);
      return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }
    function shownCues() {
      var text = (q(".cv-search").value || "").trim().toLowerCase();
      var list = cues.filter(function (c) { return !text || ((c.name || nameFor(c)) + " " + when(c.startedAt)).toLowerCase().indexOf(text) !== -1; });
      if (!winsDays) return list;
      return list.filter(function (c) { return ((dayKinds.wins && c.kind === "win") || (dayKinds.clicked && clickedCue(c))) && winsDays.indexOf(poolDayOf(c.winAt || c.startedAt)) !== -1; })
        .sort(function (a, b) { return (a.winAt || a.startedAt) - (b.winAt || b.startedAt); });
    }
    function renderFilter(list) {
      var bar = q(".cv-filter");
      bar.hidden = !winsDays;
      if (!winsDays) { bar.innerHTML = ""; return; }
      var dayText = winsDays.slice().sort().map(function (d) { return new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }); }).join(" + ");
      var wins = list.filter(function (c) { return c.kind === "win"; }).length, more = list.length - wins;
      var said = !dayKinds.clicked ? tr("rec.winDayShown", "🏆 {{day}}: the day's {{n}} winning shots, in the order they were won. ☑ All, then ⬇ Export, 📤 Share or 🎞 One video (all of them in one, with captions) takes them all.", { day: dayText, n: wins }) :
        !dayKinds.wins ? tr("rec.dayShownClicked", "⭐ {{day}}: the day's {{n}} clicked cues, in the order they happened. ☑ All, then ⬇ Export, 📤 Share or 🎞 One video (all of them in one, with captions) takes them all.", { day: dayText, n: more }) :
        tr("rec.dayShownBoth", "🏆 {{day}}: the day's {{n}} winning shots and {{m}} clicked cues, in the order they happened. ☑ All, then ⬇ Export, 📤 Share or 🎞 One video (all of them in one, with captions) takes them all.", { day: dayText, n: wins, m: more });
      bar.innerHTML = "<span>" + esc(said) + "</span>" +
        '<label><input type="checkbox" class="cv-day-wins"' + (dayKinds.wins ? " checked" : "") + "> " + esc(tr("rec.winButton", "🏆 Winning shots")) + "</label>" +
        '<label><input type="checkbox" class="cv-day-clicked"' + (dayKinds.clicked ? " checked" : "") + "> " + esc(tr("rec.dayClicked", "⭐ Clicked cues")) + "</label>" +
        '<button class="cv-filter-off">' + esc(tr("rec.winDayOff", "✕ Show every cue")) + "</button>";
    }
    // 🏆 why a winning shot's clip ends where it does (2026-12-18, the user: "When I click the win button,
    // that's when the video clip stops ... The video should stop when the ball falls into the pocket"):
    // under its name - so long after the ball in, the balls' stop, the table seen again; ✋ so long
    // after the win was entered (no shot found in the video) - moved by hand since: said so
    function endWhy(c) {
      if (c.kind !== "win" || !c.winAt || !c.endedAt) return null;
      var secs = function (ms) { return (Math.round(Math.abs(ms) / 100) / 10).toFixed(1); };
      var moved = typeof c.autoEnd === "number" && Math.abs(c.endedAt - c.autoEnd) >= 1000, how = c.ballHow || "pocket";
      var text = moved ? tr("rec.endMoved", "✋ its end moved by hand") :
        c.ballInAt ? (how === "still" ? tr("rec.dbgSwitchStill", "📷 {{s}} s after the balls stopped", { s: secs(c.endedAt - c.ballInAt) }) :
          how === "moving" ? tr("rec.dbgSwitchMoving", "📷 {{s}} s after the balls stopped moving", { s: secs(c.endedAt - c.ballInAt) }) :
          how === "unseen" ? tr("rec.dbgSwitchUnseen", "📷 {{s}} s after the table was seen again", { s: secs(c.endedAt - c.ballInAt) }) :
          tr("rec.dbgSwitchShot", "📷 {{s}} s after the ball in", { s: secs(c.endedAt - c.ballInAt) })) :
        c.endedAt <= c.winAt ? tr("rec.dbgSwitchHandBefore", "✋ {{s}} s before the win was clicked", { s: secs(c.endedAt - c.winAt) }) :
        tr("rec.dbgSwitchHandAfter", "✋ {{s}} s after the win was clicked", { s: secs(c.endedAt - c.winAt) });
      return { text: tr("rec.endsLead", "Ends") + " " + text, hand: !moved && !c.ballInAt };
    }
    function renderRows() {
      var list = shownCues();
      var rows = q(".cv-rows");
      renderFilter(list);
      if (!list.length) { rows.innerHTML = '<tr><td class="dim">' + (cues.length ? "No cue matches." : "No cues yet - ⭐ Mark during the recording (or say \"mark\").") + "</td></tr>"; return; }
      // (the recording page's short list: its newest 12 - and a way to all of them)
      var cap = winsDays || showAll || !opts.compact ? 1000 : 12;
      rows.innerHTML = list.slice(0, cap).map(function (c) {
        var game = c.kind === "game", why = endWhy(c);
        return '<tr data-id="' + esc(c.id) + '" class="' + (sel && sel.id === c.id ? "sel " : "") + (game ? "game " : "") + (c.kind === "win" ? "win " : "") + (c.endedAt ? "" : "open") + '"><td class="pk"><input type="checkbox" class="cv-pick" data-id="' + esc(c.id) + '"' + (picked[c.id] ? " checked" : "") + ' aria-label="Check this cue"></td><td class="n' + (why && why.hand ? " hand" : "") + '"' + (why ? ' data-why="' + esc(why.text) + '"' : "") + '>' + esc(c.name || nameFor(c) + (c.endedAt ? "" : " (still marking)")) + (c.keep ? ' <span class="kept" title="Kept for good">📌</span>' : "") + '</td><td class="dim" style="white-space:nowrap">' + esc(when(c.startedAt)) + '</td><td class="dim">' + (game ? "▶" : c.endedAt ? esc(len(c.endedAt - c.startedAt)) : "...") + "</td><td>" +
          (c.clip ? '<a class="cv-btn" href="/api/rec/clips/' + encodeURIComponent(c.clip) + '" download="' + esc(c.clip) + '" title="The exported clip">⬇</a>' : "") + "</td>" +
          '<td class="x"><button class="cv-del" data-del="cue" data-id="' + esc(c.id) + '" title="Delete this cue (the recording stays)">🗑</button></td></tr>';
      }).join("") + (list.length > cap ? '<tr class="more"><td colspan="6" class="dim">' + esc(tr("rec.listCut", "The newest {{shown}} of {{n}} cues.", { shown: cap, n: list.length })) + ' <button class="cv-more">' + esc(tr("rec.listAll", "Show all {{n}}", { n: list.length })) + "</button></td></tr>" : "");
      renderSure();
    }
    q(".cv-filter").addEventListener("click", function (e) {
      if (!e.target.closest("button.cv-filter-off")) return;
      winsDays = null;
      renderRows();
      renderGroup();
    });
    // (🏆 / ⭐: one of them at least - the checked ones the list no longer has, unchecked)
    q(".cv-filter").addEventListener("change", function (e) {
      var box = e.target.closest("input[type=checkbox]");
      if (!box) return;
      var wins = q(".cv-day-wins").checked, more = q(".cv-day-clicked").checked;
      if (!wins && !more) { if (box.classList.contains("cv-day-wins")) more = true; else wins = true; }
      dayKinds = { wins: wins, clicked: more };
      try { localStorage.setItem(DAY_KEY, JSON.stringify(dayKinds)); } catch (err) {}
      var still = {};
      shownCues().forEach(function (c) { still[c.id] = true; });
      Object.keys(picked).forEach(function (id) { if (!still[id]) delete picked[id]; });
      shareReady = null;
      renderRows();
      renderGroup();
    });
    q(".cv-rows").addEventListener("click", function (e) {
      if (e.target.closest("button.cv-more")) { showAll = true; renderRows(); return; }
      var del = e.target.closest("button.cv-del");
      if (del) { deleteCue(del.getAttribute("data-id")); return; }
      if (e.target.closest("a")) return;
      if (e.target.closest("td.pk")) return; // (the checkbox: its own)
      var tr = e.target.closest("tr[data-id]");
      if (tr) select(tr.getAttribute("data-id"));
    });
    q(".cv-search").addEventListener("input", renderRows);

    // ---- ☑ the checked cues, together: delete, export, save (keep forever), share, one video ----
    var picked = {}; // id -> true
    var shareReady = null; // the files made for 📤 Share - a second click shares them (from the click itself)
    function pickedCues() { return cues.filter(function (c) { return picked[c.id]; }); }
    function renderGroup() {
      var list = pickedCues(), clips = list.filter(function (c) { return c.kind !== "game" && c.endedAt; });
      q(".cv-picked").textContent = list.length ? list.length + " checked" : "none checked";
      root.querySelectorAll(".cv-group button").forEach(function (b) {
        var g = b.getAttribute("data-g");
        b.disabled = !list.length || (g !== "delete" && !clips.length) || ((g === "export" || g === "keep" || g === "share") && !cutOk) || (g === "one" && !reelOk) || (g === "one" && oneBusy);
      });
      var all = q(".cv-pick-all"), shown = shownCues();
      all.checked = !!shown.length && shown.every(function (c) { return picked[c.id]; });
      if (!shareReady) { var sb = q('.cv-group [data-g="share"]'); sb.textContent = "📤 Share"; sb.classList.remove("ready"); }
    }
    q(".cv-rows").addEventListener("change", function (e) {
      var box = e.target.closest("input.cv-pick");
      if (!box) return;
      if (box.checked) picked[box.getAttribute("data-id")] = true;
      else delete picked[box.getAttribute("data-id")];
      shareReady = null;
      renderGroup();
    });
    q(".cv-pick-all").addEventListener("change", function (e) {
      picked = {};
      // (the cues the list has: a search's, or the day's winning shots)
      if (e.target.checked) shownCues().forEach(function (c) { picked[c.id] = true; });
      shareReady = null;
      renderRows();
      renderGroup();
    });
    // each checked clip cut out (kept in Clips/ on the computer) -> [{ cue, file }]
    function cutPicked() {
      var list = pickedCues().filter(function (c) { return c.kind !== "game" && c.endedAt; }), out = [], i = 0;
      return new Promise(function (resolve, reject) {
        (function next() {
          if (i >= list.length) return resolve(out);
          var c = list[i++];
          status("Cutting " + i + " of " + list.length + "...", "after");
          (c.clip ? Promise.resolve({ file: c.clip }) : api("/api/rec/cues/" + encodeURIComponent(c.id) + "/clip", {}, "POST")).then(function (r) {
            c.clip = r.file;
            out.push({ cue: c, file: r.file });
            next();
          }, reject);
        })();
      });
    }
    function downloadClip(file) {
      downloadFrom("/api/rec/clips/" + encodeURIComponent(file), file);
    }
    // 🎞 One video: the checked clips joined into one, in the order they happened, each with its
    // caption - who plays who, the race score (a points game: its points), the game, the race to,
    // the time - nothing left to edit (2026-11-16, the user: "export all selected as one video,
    // merging all the selected clips into one, so i don't have to edit them. I also need to have a
    // caption, saying who is playing with who and the race to score. if it is a point game the
    // point score"). server/reel.js cuts and joins them (16:9, with the sound), kept in
    // Highlights and downloaded; the captions are drawn here (js/lib/score-bug.js).
    // After each winning shot, its score card (2026-11-26, the user: "in between every win, after
    // the most recent one, a quick fade in fade out of the score card, as a transition. this way we
    // can see the progress ... when there is a race-to win, the transition could even be the
    // winning window"): the video goes on under it a moment, darker, the card fading in - the old
    // score turning into the new ("I would like to see the score board change from old score to
    // new score with a visual effect when the score card show"), "Luc won!" on top - then
    // straight to the next clip, the card fading off it ("make sure that the transition from the
    // score card goes straight to the next clip") - 3 s; the race won: the race-won screen, 2 s more.
    // Its choices, kept on this device (2026-11-26, the user: "i need to be able to have it or not as
    // well as i want to decide if I have the caption also the length of the fadein fade out"): the
    // score cards on or off, the captions on or off, the card's fade (in, and off onto the next
    // clip - 0: none) and how long it stays (a race won: 2 s more); the Q-Scores on the card - the
    // winners' going up, the losers' down - or not ("I would like to see with a similar animation
    // the q-score of the winners going up"); 🐞 debug words on it or not (see debugFor); 🧊 a 3D scene of its
    // match before every winning shot, or not - off at first - and which view (see scenesFor).
    var oneBusy = false, RACE_WON_MORE = 2, ONE_KEY = "pmc-one-video";
    // (🎵 the table's own sound under the music: how loud - see server/reel.js addMusic)
    var TABLE_SOUND = { quiet: 0.3, full: 1, off: 0 };
    var oneOpts = { cards: true, captions: true, qscores: true, fade: 0.4, cardSecs: 3, debug: false, scenes3d: false, scenesView: "map" };
    try { Object.assign(oneOpts, JSON.parse(localStorage.getItem(ONE_KEY) || "{}")); } catch (e) {}
    function clampNum(v, lo, hi, dflt) { v = Number(v); return isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)) : dflt; }
    function tidyOneOpts() {
      oneOpts.cards = oneOpts.cards !== false;
      oneOpts.captions = oneOpts.captions !== false;
      oneOpts.qscores = oneOpts.qscores !== false;
      oneOpts.fade = clampNum(oneOpts.fade, 0, 2, 0.4);
      oneOpts.cardSecs = clampNum(oneOpts.cardSecs, 1, 10, 3);
      oneOpts.debug = oneOpts.debug === true;
      oneOpts.scenes3d = oneOpts.scenes3d === true;
      oneOpts.scenesView = oneOpts.scenesView === "braid" ? "braid" : "map";
      oneOpts.table = TABLE_SOUND[oneOpts.table] !== undefined ? oneOpts.table : "quiet";
    }
    function renderOneOpts() {
      tidyOneOpts();
      q(".cv-one-cards").checked = oneOpts.cards;
      q(".cv-one-captions").checked = oneOpts.captions;
      q(".cv-one-q").checked = oneOpts.qscores;
      q(".cv-one-fade").value = oneOpts.fade;
      q(".cv-one-secs").value = oneOpts.cardSecs;
      q(".cv-one-debug").checked = oneOpts.debug;
      q(".cv-one-3d").checked = oneOpts.scenes3d;
      q(".cv-one-3d-view").value = oneOpts.scenesView;
      q(".cv-one-3d-view").disabled = !oneOpts.scenes3d;
      // (the Q-Scores, the fade and the time: the cards')
      root.querySelectorAll(".cv-one-card-opt").forEach(function (l) {
        l.classList.toggle("off", !oneOpts.cards);
        l.querySelector("input").disabled = !oneOpts.cards;
      });
    }
    q(".cv-one-opts").addEventListener("change", function () {
      oneOpts = { cards: q(".cv-one-cards").checked, captions: q(".cv-one-captions").checked, qscores: q(".cv-one-q").checked, fade: q(".cv-one-fade").value, cardSecs: q(".cv-one-secs").value, debug: q(".cv-one-debug").checked,
        scenes3d: q(".cv-one-3d").checked, scenesView: q(".cv-one-3d-view").value, table: oneOpts.table };
      renderOneOpts();
      try { localStorage.setItem(ONE_KEY, JSON.stringify(oneOpts)); } catch (e) {}
    });
    renderOneOpts();

    // 🎵 One video's music (2026-12-21, the user: "also while making the final movie, I would like to be
    // able to add a sound track of my choice to the movie by uploading multiple files of music"): ＋ Add
    // music (several at once, or more later), the songs in the order they'll play - ↑ one earlier, ✕ one
    // out; the files kept on this device (IndexedDB "pmc-one-music") for the next video; the table's own
    // sound under them, quiet (or as loud, or off). Sent to the computer (or the website's folder page)
    // as 🎞 One video starts - see sendSongs
    var songs = []; // [{ id, name, type, blob, secs }]
    function songDb() {
      return new Promise(function (ok, no) {
        if (!window.indexedDB) return no(new Error("no IndexedDB"));
        var r = indexedDB.open("pmc-one-music", 1);
        r.onupgradeneeded = function () { r.result.createObjectStore("songs", { keyPath: "id" }); };
        r.onsuccess = function () { ok(r.result); };
        r.onerror = function () { no(r.error); };
      });
    }
    // (the list as it is now, in its order - kept or not, it's this page's)
    function keepSongs() {
      return songDb().then(function (db) {
        return new Promise(function (ok) {
          var t = db.transaction("songs", "readwrite"), st = t.objectStore("songs");
          st.clear();
          songs.forEach(function (x, k) { st.put({ id: x.id, name: x.name, type: x.type, blob: x.blob, secs: x.secs, order: k }); });
          t.oncomplete = t.onerror = t.onabort = function () { db.close(); ok(); };
        });
      }).catch(function () {});
    }
    function loadSongs() {
      return songDb().then(function (db) {
        return new Promise(function (ok) {
          var r = db.transaction("songs").objectStore("songs").getAll();
          r.onsuccess = function () { db.close(); ok((r.result || []).sort(function (a, b) { return a.order - b.order; })); };
          r.onerror = function () { db.close(); ok([]); };
        });
      }).catch(function () { return []; });
    }
    // (how long a song is - the browser reading it; 0: it can't play it)
    function songSecs(blob) {
      return new Promise(function (ok) {
        var a = document.createElement("audio"), u = URL.createObjectURL(blob), t = null;
        var end = function () { clearTimeout(t); a.removeAttribute("src"); URL.revokeObjectURL(u); ok(isFinite(a.duration) && a.duration > 0 ? a.duration : 0); };
        t = setTimeout(end, 10000);
        a.preload = "metadata";
        a.onloadedmetadata = end;
        a.onerror = end;
        a.src = u;
      });
    }
    function renderSongs() {
      var box = q(".cv-songs");
      box.innerHTML = songs.length ? songs.map(function (x, k) {
        return '<span class="cv-song" data-song="' + esc(x.id) + '" title="' + esc(x.name) + '"><b>' + (k + 1) + '</b><span class="nm">' + esc(x.name.replace(/\.[a-z0-9]{2,4}$/i, "")) + '</span><span class="dim">' + esc(len(x.secs * 1000)) + "</span>" +
          (k ? '<button data-song-up="' + esc(x.id) + '" title="' + esc(tr("rec.oneMusicUp", "Play it earlier")) + '" aria-label="' + esc(tr("rec.oneMusicUp", "Play it earlier")) + '">↑</button>' : "") +
          '<button data-song-out="' + esc(x.id) + '" title="' + esc(tr("rec.oneMusicOut", "Take this song out")) + '" aria-label="' + esc(tr("rec.oneMusicOut", "Take this song out")) + '">✕</button></span>';
      }).join("") : '<span class="dim">' + esc(tr("rec.oneMusicNone", "none - the table's own sound")) + "</span>";
      q(".cv-one-table").value = oneOpts.table;
      q(".cv-one-table").disabled = !songs.length;
      q(".cv-one-table-opt").classList.toggle("off", !songs.length);
    }
    q(".cv-music-file").addEventListener("change", function (e) {
      var files = Array.prototype.slice.call(e.target.files || []);
      e.target.value = "";
      if (!files.length) return;
      var bad = [];
      files.reduce(function (chain, f) {
        return chain.then(function () {
          return songSecs(f).then(function (secs) {
            if (!secs) { bad.push(f.name); return; }
            songs.push({ id: "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: f.name, type: f.type, blob: f, secs: secs });
          });
        });
      }, Promise.resolve()).then(function () {
        renderSongs();
        if (bad.length) status(tr("rec.oneMusicBad", "🎵 This browser can't play {{names}} - not added.", { names: bad.join(", ") }), "after");
        return keepSongs();
      });
    });
    q(".cv-one-music").addEventListener("click", function (e) {
      var up = e.target.closest("button[data-song-up]"), out = e.target.closest("button[data-song-out]");
      var at = function (id) { return songs.map(function (x) { return x.id; }).indexOf(id); };
      if (up) { var k = at(up.getAttribute("data-song-up")); if (k > 0) songs.splice(k - 1, 0, songs.splice(k, 1)[0]); }
      else if (out) { var j = at(out.getAttribute("data-song-out")); if (j !== -1) songs.splice(j, 1); }
      else return;
      renderSongs();
      keepSongs();
    });
    q(".cv-one-table").addEventListener("change", function (e) {
      oneOpts.table = e.target.value;
      tidyOneOpts();
      try { localStorage.setItem(ONE_KEY, JSON.stringify(oneOpts)); } catch (err) {}
    });
    renderSongs();
    loadSongs().then(function (kept) {
      if (!kept.length || songs.length) return;
      songs = kept.map(function (x) { return { id: x.id, name: x.name, type: x.type, blob: x.blob, secs: x.secs }; });
      renderSongs();
    });
    // (each song sent before the reel -> Promise of [{ id }], in their order)
    function sendSongs() {
      return songs.reduce(function (chain, x) {
        return chain.then(function (ids) {
          return recFetch("/api/rec/reel/music", { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Music-Name": encodeURIComponent(x.name) }, body: x.blob })
            .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return ids.concat([{ id: j.id }]); }); });
        });
      }, Promise.resolve([]));
    }
    function sidesText(sides) {
      var who = function (sd) { return sd.names.join(" & "); };
      if (sides.length === 2) return who(sides[0]) + "  " + sides[0].value + " – " + sides[1].value + "  " + who(sides[1]);
      return sides.map(function (sd) { return who(sd) + " " + sd.value; }).join(" · ");
    }
    function clockOf(at) { return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
    function raceToText(n) { return n > 1 ? tr("rec.capRaceTo", "Race to {{n}}", { n: n }) : ""; }
    // a winning shot's game, from the scoreboard's games (src) - or null
    function winOf(c, src) {
      if (c.kind !== "win" || !c.winAt) return null;
      return window.PMCLib.winningShots.between(src, c.winAt - 2000, c.winAt + 2000).sort(function (x, y) { return Math.abs(x.at - c.winAt) - Math.abs(y.at - c.winAt); })[0] || null;
    }
    // its score card (js/lib/score-bug.js cardParts) - the race won: the race-won screen's words;
    // each side's Q-Scores under it, when asked for (first names - whole where two share one)
    function cardFor(w) {
      var who = function (sd) { return sd.names.join(" & "); };
      var v = w.sides[0].value, first = function (n) { return String(n).trim().split(/\s+/)[0]; };
      var qsOf = function (sd) { return oneOpts.qscores ? sd.ratings || [] : []; }, all = [].concat.apply([], w.sides.map(qsOf));
      var qOf = function (sd) {
        return qsOf(sd).map(function (r) {
          var short = first(r.name), shared = all.some(function (o) { return o !== r && first(o.name) === short; });
          return { name: shared ? r.name : short, from: r.from, value: r.to };
        });
      };
      return {
        qLabel: tr("rec.cardQ", "Rating"),
        head: tr("rec.cardWon", "{{names}} won!", { names: who(w.sides[0]) }),
        title: [w.game, w.wonRace ? tr("milestone.raceToWins", "Race to {{target}} wins", { target: w.raceTo }) : raceToText(w.raceTo)].filter(Boolean).join(" · "),
        sides: w.sides.map(function (sd) { return { name: who(sd), value: sd.value, q: qOf(sd) }; }),
        // (a race: the winner's games before this one - a points game's points before aren't kept)
        from: !w.points && typeof v === "number" && v >= 1 ? v - 1 : null,
        foot: clockOf(w.at),
        won: w.wonRace ? {
          congrats: tr("milestone.congrats", "Congratulations!"),
          headline: tr("milestone.headline", "{{names}} won the tournament with {{count}} wins! (race-to {{target}})", { names: who(w.sides[0]), count: w.sides[0].value, target: w.raceTo })
        } : null
      };
    }
    // a cue's caption { top, bottom }, from the scoreboard's games (src)
    function captionFor(c, src, carded) {
      var W = window.PMCLib.winningShots, at = c.kind === "win" && c.winAt ? c.winAt : c.startedAt;
      var time = clockOf(at), raceTo = raceToText;
      // 🏆 a winning shot: the score once it was won - its score card after it (carded), the score
      // before it, the card rolling it on (2026-11-28, the user: "if the shot is winning the 3th
      // game against 0 the caption should show 2 - 0 if we also have the score board showing,
      // however if it not showing (not selected) it should show 3-0 as it is now"; a points game:
      // the points after - the ones before aren't kept, its card doesn't roll)
      var w = winOf(c, src);
      if (w) {
        var v = w.sides[0].value, sides = carded && !w.points && typeof v === "number" && v >= 1 ? [Object.assign({}, w.sides[0], { value: v - 1 })].concat(w.sides.slice(1)) : w.sides;
        return { top: sidesText(sides), bottom: [w.game, raceTo(w.raceTo), time].filter(Boolean).join(" · ") };
      }
      // ⭐ a clicked cue: "Best shot of the day" (2026-11-28, the user: "the clicked cues should have a
      // different caption, "Best shot of the day""), who shot it, the game and the time under it
      if (c.kind !== "win") {
        var shooter = c.player ? c.player.split(/\s*\+\s*/).join(" & ") : String(c.matchup || "").split(/-vs-| v /).filter(Boolean).join(" vs ");
        return { top: tr("rec.capBestShot", "⭐ Best shot of the day"), bottom: [shooter, c.gameLabel, time].filter(Boolean).join(" · ") };
      }
      // a winning shot its game can't be found for: who's on it, and the race as it stood then
      var who = c.player ? [c.player].concat(c.opponent ? [c.opponent] : []) : String(c.matchup || "").split(/-vs-| v /).filter(Boolean);
      var race = W.scoreAt(src, at), points = !race || race.unit === "points" || race.unit === "balls";
      var sides = who.map(function (side) {
        var names = side.split(/\s*[+&]\s*/).filter(Boolean);
        var wins = names.map(function (n) { return race && race.wins[n.replace(/\s+/g, " ").trim().toLowerCase()]; });
        return { names: names, value: wins.every(function (v) { return v === wins[0]; }) ? wins[0] || 0 : null };
      });
      var scored = !points && sides.length > 1 && sides.every(function (sd) { return sd.value !== null; });
      return {
        top: scored ? sidesText(sides) : who.join(" vs ") || tr("rec.capTable", "The table"),
        bottom: [c.gameLabel, scored ? raceTo(race.raceTo) : c.position, time].filter(Boolean).join(" · ")
      };
    }
    // 🐞 a clip's debug words (2026-11-28, the user: "i need to be able to debug the 'detect last shot
    // moment' so add a checkbox called debug and this should write on the video 1- shot detected 2-
    // win clicked 3- reason for switching video"): a label at each moment, as it happens - the shot
    // (the cue ball hit - Reversed 8-Ball: the 8), the ball in, the win clicked, the switch and why
    // (js/lib/score-bug.js markPng - server/reel.js lays them on - no ball seen going in after the last
    // hit: the balls stopped, the clip cut by that) - and a panel: which clip, its start
    // and end, a moment not in this piece of video (when it was), no shot found (why) - nothing said
    // before it happens ("i see a video where the shot is detected but not done yet as the player
    // takes longer to line up the shot": the panel said so from the start). seen: what was found in
    // the recording for it (see scanPicked - null: couldn't look); cardSecs: its score card's (0:
    // none); then: what comes after it - "card" | "next" | "end" -> { panel, marks [{ at, png }] }
    function debugFor(c, k, n, src, seen, cardSecs, then) {
      var W = window.PMCLib.winningShots, B = window.PMCLib.scoreBug, wide = Math.round(1920 * 0.46);
      var t = function (ms) { var d = new Date(ms); return d.getHours() + ":" + pad2(d.getMinutes()) + ":" + pad2(d.getSeconds()) + "." + Math.floor(d.getMilliseconds() / 100); };
      var secs = function (ms) { return (Math.round(Math.abs(ms) / 100) / 10).toFixed(1); };
      var segEnd = c.endedAt + cardSecs * 1000;
      var where = function (at) {
        return at < c.startedAt ? tr("rec.dbgBefore", "before this clip") : at > segEnd ? tr("rec.dbgAfterClip", "after this clip - not in the video") : at > c.endedAt ? tr("rec.dbgUnderCard", "under the score card") : "";
      };
      var lines = [{ text: tr("rec.dbgHead", "🐞 DEBUG · clip {{i}} of {{n}}", { i: k + 1, n: n }) + " · " + (c.name || "") },
        { text: tr("rec.dbgClip", "Clip {{from}} → {{to}} ({{secs}} s)", { from: t(c.startedAt), to: t(c.endedAt), secs: secs(c.endedAt - c.startedAt) }), color: "#d8d0c8" }];
      var marks = [], mark = function (at, text, bg, fg) { marks.push({ at: at, png: B.markPng(text, bg, fg, 64, wide) }); };
      // (a moment: its label as it happens - not in this piece of video: a line in the panel, when)
      var moment = function (at, label, line, bg, fg) {
        if (at >= c.startedAt && at <= segEnd) mark(at, label, bg, fg);
        else lines.push({ text: line + " - " + where(at), color: bg });
      };
      var why;
      if (c.kind === "win" && c.winAt) {
        // (the ball in: the moment kept with the cue when it was cut by it - else what the recording
        // showed, after the game before was won, as 🏆 Winning shots goes by it; its shot: the one it
        // went in with, the cue ball's hit - when seen)
        var s = sessions.filter(function (x) { return x.id === c.session; })[0], sp = s ? sessionSpan(s) : null;
        var before = s ? sessionWins(s, src).filter(function (w) { return w.at < c.winAt - 2000; }).pop() : null;
        var notBefore = before ? before.at : null, b = tableSeen(seen) ? W.shotEnd(c.winAt, seen.shots, notBefore, seen) : null;
        var inAt = c.ballInAt || (b ? b.at : null), camera = !!c.ballInAt && c.ballFrom === "camera";
        // (no ball seen going in after the last hit: the table still again; 2026-12-05, the user: "in the
        // last video, the last shot got cut, again" - balls still rolling after the ball in: when they
        // stopped; the table hidden after it, the balls moved: when it was seen again - the ball in
        // before then, ballAt, a moment of its own)
        var how = c.ballInAt ? c.ballHow || "pocket" : b ? b.how : null;
        var stopped = how === "still", rolling = how === "moving", unseen = how === "unseen";
        var ballAt = (rolling || unseen) && b && b.ballAt && b.ballAt < inAt ? b.ballAt : null, inKey = rolling || unseen ? ballAt : inAt;
        var shot = inAt && !camera && seen && seen.shots ? seen.shots.filter(function (sh) { return stopped ? Math.abs(sh.endedAt - inAt) < 50 : !!inKey && sh.pockets.some(function (p) { return Math.abs(p - inKey) < 50; }); })[0] : null;
        var hit = shot && shot.struckAt ? shot.struckAt : null, eight = c.gameType === "8ballreversed";
        if (hit) moment(hit, (eight ? tr("rec.dbgMarkHit8", "🎱 SHOT · 8 BALL HIT") : tr("rec.dbgMarkHit", "🎱 SHOT · CUE BALL HIT")) + " " + t(hit),
          eight ? tr("rec.dbgHitLine8", "🎱 Shot - the 8 ball hit: {{time}}", { time: t(hit) }) : tr("rec.dbgHitLine", "🎱 Shot - the cue ball hit: {{time}}", { time: t(hit) }), "#8ad0ff", "#04131d");
        if (inAt) {
          var more = (hit ? " · " + tr("rec.dbgAfterHit", "{{s}} s after the hit", { s: secs(inAt - hit) }) : "") + (camera ? " · " + tr("rec.dbgHowCamera", "the camera page's, as it watched") : "");
          var later = ballAt ? " · " + tr("rec.dbgAfterBallIn", "{{s}} s after the ball in", { s: secs(inAt - ballAt) }) : "";
          if (ballAt) moment(ballAt, tr("rec.dbgMarkBallIn", "📷 BALL IN") + " " + t(ballAt), tr("rec.dbgShot", "📷 Ball in: {{time}}", { time: t(ballAt) }), "#ffd23f", "#1a0a0a");
          if (stopped) moment(inAt, tr("rec.dbgMarkStill", "📷 BALLS STOPPED") + " " + t(inAt) + more, tr("rec.dbgStillLine", "📷 Balls stopped: {{time}} (no ball seen going in)", { time: t(inAt) }) + more, "#ffd23f", "#1a0a0a");
          else if (rolling) moment(inAt, tr("rec.dbgMarkMoving", "📷 BALLS STILL MOVING UNTIL") + " " + t(inAt) + later, tr("rec.dbgMovingLine", "📷 Balls still moving until {{time}}", { time: t(inAt) }) + later, "#ffd23f", "#1a0a0a");
          else if (unseen) moment(inAt, tr("rec.dbgMarkUnseen", "📷 TABLE HIDDEN UNTIL") + " " + t(inAt) + later, tr("rec.dbgUnseenLine", "📷 The table couldn't be seen until {{time}} - the balls had moved", { time: t(inAt) }) + later, "#ffd23f", "#1a0a0a");
          else moment(inAt, tr("rec.dbgMarkBallIn", "📷 BALL IN") + " " + t(inAt) + more, tr("rec.dbgShot", "📷 Ball in: {{time}}", { time: t(inAt) }) + more, "#ffd23f", "#1a0a0a");
        } else {
          var lastDrop = seen ? seen.drops.filter(function (d) { return d <= c.winAt && (!notBefore || d > notBefore); }).pop() : null;
          var whyNot = !seen ? tr("rec.dbgWhyNoData", "couldn't look at the video") :
            !tableSeen(seen) ? tr("rec.dbgVidNoTable", "the table wasn't found in the video (in {{pct}}% of the frames)", { pct: Math.round(100 * seen.tableFrames / Math.max(1, seen.frames)) }) :
            lastDrop ? tr("rec.dbgVidNoCue", "a ball went in at {{time}}, but no shot was seen before it - the cue ball not seen moving, no cue on the table", { time: t(lastDrop) }) :
            tr("rec.dbgVidNoDrop", "no ball seen going into a pocket from {{time}} to the win (the table found in {{pct}}% of the frames)", { time: t(seen.from), pct: Math.round(100 * seen.tableFrames / Math.max(1, seen.frames)) });
          lines.push({ text: tr("rec.dbgNoShot", "📷 No shot detected: {{why}}", { why: whyNot }), color: "#ff8a7a" });
        }
        var won = !inAt ? "" : " · " + (stopped || rolling ? tr("rec.dbgAfterStill", "{{s}} s after the balls stopped", { s: secs(c.winAt - inAt) }) : unseen ? tr("rec.dbgAfterUnseen", "{{s}} s after the table was seen again", { s: secs(c.winAt - inAt) }) : tr("rec.dbgAfterBallIn", "{{s}} s after the ball in", { s: secs(c.winAt - inAt) }));
        moment(c.winAt, tr("rec.dbgMarkWin", "🏆 WIN CLICKED") + " " + t(c.winAt) + won, tr("rec.dbgWin", "🏆 Win clicked: {{time}}", { time: t(c.winAt) }) + won, "#4fd18b", "#06200f");
        // (why it ends there: moved by hand since; the recording's end; so long after the ball in; so
        // long before / after the win - the shot not gone by)
        var moved = typeof c.autoEnd === "number" && Math.abs(c.endedAt - c.autoEnd) >= 1000, early = c.endedAt <= c.winAt;
        why = moved ? tr("rec.dbgSwitchMoved", "its end moved by hand (made: {{time}})", { time: t(c.autoEnd) }) :
          sp && Math.abs(c.endedAt - sp.end) < 300 ? tr("rec.dbgSwitchEnd", "the recording ends there") :
          c.ballInAt ? (stopped ? tr("rec.dbgSwitchStill", "📷 {{s}} s after the balls stopped", { s: secs(c.endedAt - c.ballInAt) }) :
            rolling ? tr("rec.dbgSwitchMoving", "📷 {{s}} s after the balls stopped moving", { s: secs(c.endedAt - c.ballInAt) }) :
            unseen ? tr("rec.dbgSwitchUnseen", "📷 {{s}} s after the table was seen again", { s: secs(c.endedAt - c.ballInAt) }) :
            tr("rec.dbgSwitchShot", "📷 {{s}} s after the ball in", { s: secs(c.endedAt - c.ballInAt) })) :
          (early ? tr("rec.dbgSwitchHandBefore", "✋ {{s}} s before the win was clicked", { s: secs(c.endedAt - c.winAt) }) : tr("rec.dbgSwitchHandAfter", "✋ {{s}} s after the win was clicked", { s: secs(c.endedAt - c.winAt) })) +
            (b ? " (" + tr("rec.dbgShotUnused", "📷 not used - cut by hand") + ")" : "");
      } else {
        why = tr("rec.dbgSwitchCue", "the cue's end, as marked");
      }
      var next = then === "card" ? tr("rec.dbgToCard", "→ the score card") : then === "next" ? tr("rec.dbgToNext", "→ the next clip") : tr("rec.dbgToEnd", "→ the end");
      // (the switch's label: at it, under the score card - no card: the second before it)
      mark(cardSecs ? c.endedAt : Math.max(c.startedAt, c.endedAt - 1000), tr("rec.dbgMarkSwitch", "⏭ SWITCH") + ": " + why + " " + next, "#ff6b5b", "#ffffff");
      return { panel: B.debugPng(lines, wide), marks: marks };
    }
    // 🔍 before 🎞 One video (2026-11-28, the user: "i need a post analysis of the shots when building
    // the videos"): each checked winning shot's ball found in the recording (see scanWins - the
    // server keeps what it found), its clip cut to it - when the clips end after the last shot, and
    // not one moved by hand; 🐞 debug: each one looked at, to say what was found
    // -> Promise of { a cue's id: what was found }
    function scanPicked(list, src) {
      var W = window.PMCLib.winningShots, rule = winRule(), found = {}, i = 0, began = Date.now();
      var appMade = function (c) { return typeof c.autoStart === "number" && typeof c.autoEnd === "number" && Math.abs(c.startedAt - c.autoStart) < 1000 && Math.abs(c.endedAt - c.autoEnd) < 1000; };
      var todo = !scanOk ? [] : list.filter(function (c) { return c.kind === "win" && c.winAt && c.session && ((rule.ballIn && appMade(c)) || oneOpts.debug); });
      return todo.reduce(function (chain, c) {
        return chain.then(function () {
          var s = sessions.filter(function (x) { return x.id === c.session; })[0];
          if (!s) return;
          var sp = sessionSpan(s), before = sessionWins(s, src).filter(function (w) { return w.at < c.winAt - 2000; }).pop();
          return lookFor(s.id, c.winAt, before ? before.at : 0, i++, todo.length, began, c.gameType).then(function (r) {
            found[c.id] = r;
            // (no table to be seen in it: as it was cut - by the camera's own shots)
            if (!rule.ballIn || !appMade(c) || !tableSeen(r)) return;
            var span = W.clipSpan(c.winAt, sp.start, sp.end, r.shots, before ? before.at : null, rule, r);
            if (Math.abs(span.startedAt - c.startedAt) < 500 && Math.abs(span.endedAt - c.endedAt) < 500 && (c.ballInAt || null) === (span.ballInAt || null) && (c.ballHow || null) === (span.how || null)) return;
            return api("/api/rec/cues/" + encodeURIComponent(c.id), { startedAt: span.startedAt, endedAt: span.endedAt, duration: span.endedAt - span.startedAt, ballInAt: span.ballInAt || null, ballFrom: span.ballInAt ? "video" : null,
              ballHow: span.how || null, autoStart: span.startedAt, autoEnd: span.endedAt, clip: null }, "PATCH").then(function (saved) { Object.assign(c, saved); });
          }).catch(function () {});
        });
      }, Promise.resolve()).then(function () {
        if (todo.length) ga("shot_scan_run", { kind: "one_video", count: todo.length, duration_s: Math.round((Date.now() - began) / 1000) });
        return found;
      });
    }
    // 🧊 3D scenes (2026-12-04, the user: "i would like to have the option to use the animation on the 3d
    // rendering of the games and insert the 3d representation in between the winning shots so the final
    // result would show the 3d timeline when players are matched, they start the play, then we see the
    // real winning shot, then the score card"): before every checked winning shot (asked whether every one
    // should have one, the user: "every one"), the scene of its game from ▶ Play (js/night-play.js scene -
    // 2026-12-05, game by game: "we need to see the players being matched, the game starts, then there is a
    // winner ... the animation should not show who wins before we see the winning shot"). Its players
    // changed since the scene before (or it's the first): the view zooming in on its match (as 🧊 The night
    // in 3D has it - js/lib/night-timeline.js: the same sides at the same game, one game after the other)
    // from the whole night, who plays held long enough to read - "Luc  v  Bob", or what changed since that
    // scene, "Bob sits, Bill is now playing Luc" - then "Game 2" with the score so far ("Luc 1 of 7 · Bob 0
    // of 7" in a race, "Luc 1 · Bob 0" else) and its play beginning. The same players as the scene before:
    // the close-up only, "Game 3", the score so far, its play - shorter. Never its winner - the real shot
    // and its score card say that. A clicked cue, or a win the night can't place, has none (and doesn't
    // count as the scene before). 🗺️ Map, or 🧵 The whole night (oneOpts.scenesView). The night: the win's
    // pool day (5 a.m. to 5 a.m.), built from this browser's games the way the app builds it, with the
    // players' Ratings. Each scene drawn frame by frame at 1920x1080 and encoded here - not played: a
    // hidden tab or a slow computer drops nothing (js/night-play.js film) - then sent to the computer on
    // its own (not in the reel's request, already big with the cards), which joins it in (server/reel.js).
    // -> Promise of { a cue's id: { id (the computer's name for it), secs } }
    function nightOf(day, src) {
      var L = window.PMCLib && window.PMCLib.nightTimeline, tournaments = [];
      if (!L || !L.addRatings) return null;
      // (a tournament's games are a match of their own, as on the scoreboard's)
      try { tournaments = JSON.parse(localStorage.getItem("poolMasterCounter.tournamentResults.v1") || "[]"); } catch (e) {}
      var night = L.build(day, { playerStats: src.playerStats, gameHistory: src.gameHistory, tournamentResults: Array.isArray(tournaments) ? tournaments : [] }, { locale: pageLang() });
      return night.matches.length ? L.addRatings(night, src.ratings || {}) : null;
    }
    // the match a win was won in, and which of its games (from 0) - or null
    function matchOf(night, at) {
      var best = null;
      night.matches.forEach(function (m, k) {
        (m.racks || []).forEach(function (rk, g) {
          var d = Math.abs(new Date(rk.endedAt).getTime() - at);
          if (d < 2000 && (!best || d < best.d)) best = { k: k, g: g, d: d };
        });
      });
      return best;
    }
    function scenesFor(list, src) {
      var nights = {}, todo = [], last = null;
      list.forEach(function (c) {
        if (c.kind !== "win" || !c.winAt) return;
        var day = poolDayOf(c.winAt);
        if (!(day in nights)) nights[day] = nightOf(day, src);
        var hit = nights[day] ? matchOf(nights[day], c.winAt) : null;
        if (!hit) return;
        // (prev: the match of the scene before - a clicked cue between them or not - that night's; -1: none)
        todo.push({ cue: c, day: day, night: nights[day], k: hit.k, g: hit.g, prev: last && last.day === day ? last.k : -1 });
        last = { day: day, k: hit.k };
      });
      if (!todo.length) return Promise.resolve({});
      // (how far: scene i (from 0), part of the way through it - drawn, then sent)
      var view = oneOpts.scenesView, out = {}, began = Date.now(), title = tr("rec.oneScenesTitle", "🧊 Drawing the 3D scenes..."), shown = "";
      var told = function (i, part) {
        var got = i + part, pct = Math.round(100 * got / todo.length), took = Date.now() - began;
        var left = got >= 0.3 && took > 4000 ? took * (todo.length - got) / got : null;
        var sub = tr("rec.oneSceneProgress", "Drawing 3D scene {{i}} of {{n}} · {{pct}}%", { i: Math.min(i + 1, todo.length), n: todo.length, pct: pct }) + (left !== null ? " · " + leftText(left) : "");
        if (sub !== shown) { shown = sub; showProgress(title, pct, sub); }
      };
      told(0, 0);
      return night3dScripts(view).then(function () {
        var NP = window.PMCNightPlay, V = view === "braid" ? window.PMCNightBraid : window.PMCNightMap;
        if (!NP || !NP.film || !V) throw new Error("the 3D views didn't load");
        // the view, out of sight (one a day - mounted again for another), lent for its picture; the
        // page's words (none for a word: the view's English)
        var host = document.createElement("div"), shownView = null, shownDay = null, fam = getComputedStyle(root).fontFamily || "sans-serif";
        var words = {
          t: function (k, v) { return window.CT ? window.CT(k, "", v) : ""; },
          clock: function (iso) { try { return new Date(iso).toLocaleTimeString(pageLang(), { hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; } }
        };
        host.style.display = "none";
        document.body.appendChild(host);
        var clean = function () { if (shownView) shownView.destroy(); host.remove(); };
        return todo.reduce(function (chain, s, i) {
          return chain.then(function () {
            if (shownDay !== s.day) { if (shownView) shownView.destroy(); shownView = V.mount(host, s.night, words); shownDay = s.day; }
            var sc = NP.scene(s.night, s.k, s.g, s.prev), v = shownView;
            return NP.film({
              width: 1920, height: 1080, fps: 30, secs: sc.secs,
              frame: function (ctx, t) { NP.drawFrame(ctx, s.night, sc.p(t), v.picture, { scale: 1920 / NP.VIDEO_W, fam: fam, words: words, scene: sc }); },
              onProgress: function (d, n) { told(i, 0.9 * d / n); }
            }).then(function (made) {
              return recFetch("/api/rec/reel/scene", { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Scene-Format": made.format }, body: made.blob })
                .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || r.status); return j; }); })
                .then(function (j) { out[s.cue.id] = { id: j.id, secs: made.secs }; told(i, 1); });
            });
          });
        }, Promise.resolve()).then(function () { clean(); return out; }, function (e) { clean(); throw e; });
      });
    }
    function oneVideo() {
      var list = pickedCues().filter(function (c) { return c.kind !== "game" && c.endedAt; });
      var W = window.PMCLib && window.PMCLib.winningShots, B = window.PMCLib && window.PMCLib.scoreBug;
      if (!list.length || !W || !B || oneBusy) return;
      oneBusy = true;
      renderGroup();
      // (how far it's got: asked every second - job, its name for the server)
      var job = "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), poll = null, making = "";
      var stopPoll = function () { if (poll) clearInterval(poll); poll = null; };
      var w = B.width("16:9", 1920), cw = B.cardWidth("16:9", 1920), src = null, seen = null, sceneErr = null, sentSongs = [];
      scoreboardGames().then(function (games) {
        src = games;
        return scanPicked(list, src);
      }).then(function (found) {
        seen = found;
        // (the clips as they are now - cut again to the ball found)
        list.sort(function (a, b) { return a.startedAt - b.startedAt; });
        // (🧊 each match's 3D scene drawn first, when asked for - see scenesFor; not drawn: the video all the same)
        return oneOpts.scenes3d ? scenesFor(list, src).catch(function (e) { sceneErr = e; return {}; }) : {};
      }).then(function (scenes) {
        var secs = list.reduce(function (t, c) { return t + (c.endedAt - c.startedAt) / 1000; }, 0);
        making = tr("rec.oneMaking", "🎞 Making one video of {{n}} clips ({{len}}) - a few minutes...", { n: list.length, len: len(secs * 1000) });
        showMaking(making, null);
        var first = W.stamp(list[0].startedAt), last = W.stamp(list[list.length - 1].startedAt);
        // (winning shots, clicked cues - best shots - or both)
        var wins = list.filter(function (c) { return c.kind === "win"; }).length;
        var name = (wins === list.length ? "Winning shots " : wins ? "Winning and best shots " : "Best shots ") + first.slice(0, 10) + " " + first.slice(11, 16) + "-" + last.slice(11, 16) + (oneOpts.debug ? " debug" : "");
        var body = { clips: list.map(function (c, k) {
          var clip = { from: c.startedAt, to: c.endedAt }, won = oneOpts.cards ? winOf(c, src) : null;
          if (oneOpts.captions) clip.bug = B.png(captionFor(c, src, !!won), w);
          if (won) {
            var parts = B.cardParts(cardFor(won), cw);
            clip.card = parts.card;
            if (parts.roll) clip.roll = parts.roll;
            if (parts.qroll && parts.qroll.length) clip.qroll = parts.qroll;
            clip.cardSecs = oneOpts.cardSecs + (won.wonRace ? RACE_WON_MORE : 0);
          }
          if (oneOpts.debug) clip.debug = debugFor(c, k, list.length, src, seen[c.id] || null, won ? clip.cardSecs : 0, won ? "card" : k === list.length - 1 ? "end" : "next");
          if (scenes[c.id]) clip.scene = scenes[c.id];
          return clip;
        }), aspect: "16:9", sound: true, name: name, fade: oneOpts.fade, job: job };
        // (🎵 its songs sent first - kept for it till it's made)
        sentSongs = songs.map(function (x) { return x.name.replace(/\.[a-z0-9]{2,4}$/i, ""); });
        return (songs.length ? sendSongs() : Promise.resolve([])).then(function (music) {
          if (music.length) { body.music = music; body.table = TABLE_SOUND[oneOpts.table]; }
          poll = setInterval(function () {
            api("/api/rec/reel/progress/" + job).then(function (p) { if (poll && !p.finished) showMaking(making, p); }).catch(function () {});
          }, 1000);
          return api("/api/rec/reel", body);
        });
      }).then(function (r) {
        stopPoll();
        oneBusy = false;
        renderGroup();
        ga("one_video_made", function () { return { count: typeof r.clips === "number" ? r.clips : 0, duration_s: Math.round(r.seconds || 0), kind: r.scenes ? "with_3d" : "clips", via: onWebsite() ? "website" : "computer" }; });
        downloadFrom("/api/rec/highlights/" + encodeURIComponent(r.file), r.file);
        status(tr("rec.oneDone", "🎞 One video: {{n}} clips, {{len}} - downloaded, and kept in {{folder}} ({{file}}).", { n: r.clips, len: len(r.seconds * 1000), folder: r.folder, file: r.file }) +
          (r.skipped && r.skipped.length ? " " + tr("rec.oneSkipped", "{{n}} left out - no recording covers them.", { n: r.skipped.length }) : "") +
          (r.scenes ? " " + tr("rec.oneScenesDone", "🧊 3D scenes: {{n}}.", { n: r.scenes }) : "") +
          (sceneErr ? " " + tr("rec.oneScenesFailed", "🧊 The 3D scenes couldn't be drawn ({{error}}) - made without them.", { error: sceneErr.message }) : "") +
          (r.songs ? " " + (r.songs >= sentSongs.length ? tr("rec.oneMusicDone", "🎵 With the music: {{names}}.", { names: sentSongs.join(", ") }) : tr("rec.oneMusicSome", "🎵 With the music: {{n}} of the {{m}} songs - the others couldn't be read.", { n: r.songs, m: sentSongs.length })) : "") +
          (r.musicError ? " " + tr("rec.oneMusicFailed", "🎵 The music couldn't be put under it ({{error}}) - made without it.", { error: r.musicError }) : ""), "after");
      }).catch(function (err) {
        stopPoll();
        oneBusy = false;
        renderGroup();
        status(tr("rec.oneFailed", "🎞 Couldn't make the video: {{error}}", { error: err.message }), "after");
      });
    }
    function downloadFrom(href, file) {
      // (on the website: the file from the folder, made here)
      (window.PMCRecStore ? window.PMCRecStore.src(href) : Promise.resolve(href)).then(function (u) {
        var a = document.createElement("a");
        a.href = u;
        a.download = file;
        document.body.appendChild(a); a.click(); a.remove();
      }).catch(function (e) { status("Couldn't download it: " + e.message, "after"); });
    }
    // (a clip's ⬇ in the list, on the website: the same, the link itself leads nowhere there)
    root.addEventListener("click", function (e) {
      var a = e.target.closest('a[href^="/api/rec/"][download]');
      if (!a || !onWebsite()) return;
      e.preventDefault();
      downloadFrom(a.getAttribute("href"), a.getAttribute("download"));
    });
    root.querySelector(".cv-group").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-g]");
      if (!b || b.disabled) return;
      var g = b.getAttribute("data-g");
      if (g === "one") return oneVideo();
      if (g === "delete") {
        if (!askSure("group", "picked")) return;
        var ids = Object.keys(picked);
        Promise.all(ids.map(function (id) { return api("/api/rec/cues/" + encodeURIComponent(id), undefined, "DELETE").catch(function () {}); })).then(function () {
          if (sel && picked[sel.id]) { sel = saved = null; dirty = false; q(".cv-edit").hidden = true; renderName(); }
          picked = {};
          status("Deleted " + ids.length + " cue" + (ids.length === 1 ? "" : "s") + ".", "after");
          return refresh();
        });
        return;
      }
      if (g === "export") {
        cutPicked().then(function (made) {
          // (one after the other - the browser may ask once to allow several downloads)
          made.forEach(function (m, k) { setTimeout(function () { downloadClip(m.file); }, k * 400); });
          status("Exported " + made.length + " clip" + (made.length === 1 ? "" : "s") + " - downloaded, and kept in Clips on the computer.", "after");
          renderRows();
        }).catch(function (err) { status("Couldn't export: " + err.message, "after"); });
        return;
      }
      if (g === "keep") {
        cutPicked().then(function (made) {
          return Promise.all(made.map(function (m) { return api("/api/rec/cues/" + encodeURIComponent(m.cue.id), { keep: true }, "PATCH"); })).then(function () {
            status("📌 Kept for good: " + made.length + " clip" + (made.length === 1 ? "" : "s") + " (in Clips) - not cleaned up, not deleted with their recording.", "after");
            return refresh();
          });
        }).catch(function (err) { status("Couldn't keep them: " + err.message, "after"); });
        return;
      }
      if (g === "share") {
        // a second click: the share menu, straight from the click
        if (shareReady) {
          var files = shareReady;
          shareReady = null;
          renderGroup();
          if (navigator.canShare && navigator.share && navigator.canShare({ files: files })) navigator.share({ files: files }).catch(function () {});
          else { files.forEach(function (f, k) { setTimeout(function () { downloadClip(f.name); }, k * 400); }); status("This browser can't share files - downloaded instead.", "after"); }
          return;
        }
        b.disabled = true;
        cutPicked().then(function (made) {
          return Promise.all(made.map(function (m) {
            return recFetch("/api/rec/clips/" + encodeURIComponent(m.file)).then(function (r) { return r.blob(); }).then(function (blob) { return new File([blob], m.file, { type: "video/mp4" }); });
          }));
        }).then(function (files) {
          shareReady = files;
          b.disabled = false;
          b.textContent = "📤 Share now (" + files.length + ")";
          b.classList.add("ready");
          status("Ready - 📤 Share now opens the share menu.", "after");
        }).catch(function (err) { b.disabled = false; status("Couldn't get them ready: " + err.message, "after"); });
      }
    });

    // ---- the recordings (cues.html): a timeline each, click to play from there ----
    function renderSessions() {
      if (!opts.sessions) return;
      var box = q(".cv-sess");
      if (!sessions.length) { box.innerHTML = "No recordings yet. They're saved in " + esc(folder); return; }
      box.innerHTML = sessions.map(function (s) {
        var sp = sessionSpan(s), total = sp.end - sp.start, n = (s.parts || []).length;
        var p = function (t) { return Math.max(0, Math.min(100, (t - sp.start) / total * 100)); };
        var marks = cues.filter(function (c) { return c.startedAt >= sp.start - 2000 && c.startedAt <= sp.end; }).map(function (c) {
          if (c.kind === "game") return '<div class="c g" title="' + esc(c.name || "Game") + '" style="left:' + p(c.startedAt) + '%"></div>';
          return '<div class="c' + (c.kind === "win" ? " w" : "") + '" title="' + esc(c.name || nameFor(c)) + '" style="left:' + p(c.startedAt) + "%;width:" + Math.max(0.3, p(c.endedAt || sp.end) - p(c.startedAt)) + '%"></div>';
        }).join("");
        return '<div class="cv-session' + (sessPicked[s.id] ? " picked" : "") + '"><div class="cv-session-head">' +
          '<label class="cv-sess-pick" title="' + esc(tr("rec.sessPickTitle", "Checked: its winning shots taken with the other checked recordings' - 🏆 Winning shots above the recordings")) + '"><input type="checkbox" class="cv-sess-box" data-id="' + esc(s.id) + '"' + (sessPicked[s.id] ? " checked" : "") + ' aria-label="' + esc(tr("rec.sessPickLabel", "Check this recording")) + '"></label><b>' + esc(s.id) + "</b> " + (sp.live ? '<span style="color:#ff4d4d">● recording</span> ' : sp.paused ? '<span style="color:var(--accent, #e8b923)">' + esc(tr("rec.pauseGap", "⏸ paused")) + "</span> " : "") + '<span class="dim">' + esc(len(total)) + " · " + n + " file" + (n === 1 ? "" : "s") + "</span>" +
          '<button class="cv-del" data-del="session" data-id="' + esc(s.id) + '"' + (sp.live || sp.paused ? ' disabled title="Stop the recording first"' : ' title="' + (onWebsite() ? "Move this recording to “Deleted recordings” in its folder, with its cues" : "Move this recording to the Trash, with its cues (exported clips are kept)") + '"') + ">🗑 Delete</button></div>" +
          '<div class="cv-tl" data-s="' + sp.start + '" data-e="' + sp.end + '">' + marks + '<div class="h" hidden></div></div></div>';
      }).join("");
      renderSure();
      renderSessionHeads();
      renderSessGroup();
    }
    // (🏆 above the recordings: how many are checked, All, the button - none checked, or busy: not yet)
    function renderSessGroup() {
      if (!opts.sessions) return;
      var n = sessions.filter(function (s) { return sessPicked[s.id]; }).length;
      q(".cv-sess-picked").textContent = n ? tr("rec.sessPicked", "Checked: {{n}} of {{all}}", { n: n, all: sessions.length }) : tr("rec.sessPickedNone", "Check the recordings to get their winning shots");
      q(".cv-sess-all").checked = !!sessions.length && n === sessions.length;
      q(".cv-sess-group .cv-wins").disabled = !n || winsBusy;
    }
    // ---- 📁 the daily cue folders: "Pool Master Cues 2026-10-29 Jo - Kim - Lee" ----
    var cueFolders = { days: [], folder: "", today: "" };
    function renderFolders() {
      if (!opts.sessions) return;
      var box = q(".cv-folders");
      q(".cv-folders-where").textContent = cueFolders.folder ? "in " + cueFolders.folder + " - each day made once it's over" : "";
      if (!cueFolders.days.length) { box.innerHTML = "No cues yet."; return; }
      box.innerHTML = cueFolders.days.map(function (d) {
        var count = d.cues + " cue" + (d.cues === 1 ? "" : "s");
        var state = d.exists ? d.files + " clip" + (d.files === 1 ? "" : "s") + " of " + count : d.deleted ? (onWebsite() ? "deleted (in “Deleted recordings”) - " : "deleted (in the Trash) - ") + count : (d.date === cueFolders.today ? "today - not made yet" : "not made yet") + " - " + count;
        return '<div class="cv-session cv-folder" data-date="' + esc(d.date) + '"><div class="cv-session-head"><b>' + esc(d.name) + '</b> <span class="dim">' + esc(state) + "</span>" +
          '<button class="cv-folder-make" data-date="' + esc(d.date) + '">' + (d.exists ? "↻ Bring up to date" : d.date === cueFolders.today ? "📁 Make today's folder now" : "📁 Make it") + "</button>" +
          (d.exists ? '<button class="cv-del" data-del="folder" data-id="' + esc(d.date) + '" title="' + (onWebsite() ? "Move this folder to “Deleted recordings”" : "Move this folder to the Trash") + '">🗑 Delete</button>' : "") + "</div></div>";
      }).join("");
      renderSure();
    }
    function refreshFolders() {
      if (!opts.sessions) return Promise.resolve();
      return api("/api/rec/cue-folders").then(function (r) { cueFolders = r; renderFolders(); }).catch(function () {});
    }
    root.addEventListener("click", function (e) {
      var make = e.target.closest("button.cv-folder-make");
      if (make) {
        make.disabled = true;
        status("Making the folder (cutting its clips)...", "after");
        api("/api/rec/cue-folders/" + make.getAttribute("data-date"), {}).then(function (r) {
          status("📁 " + r.name + " - " + r.files + " clip" + (r.files === 1 ? "" : "s") + " (" + r.folder + ")", "after");
          return refreshFolders();
        }).catch(function (err) { make.disabled = false; status("Couldn't make the folder: " + err.message, "after"); });
        return;
      }
      var del = e.target.closest('button.cv-del[data-del="folder"]');
      if (del) {
        var date = del.getAttribute("data-id");
        if (!askSure("folder", date)) return;
        api("/api/rec/cue-folders/" + date, undefined, "DELETE").then(function () { status(onWebsite() ? "The folder is in “Deleted recordings” - it won't be made again on its own." : "The folder is in the Trash - it won't be made again on its own.", "after"); return refreshFolders(); }).catch(function (err) { status("Couldn't delete it: " + err.message, "after"); });
      }
    });
    function renderSessionHeads() {
      if (!opts.sessions) return;
      var t = wallTime();
      root.querySelectorAll(".cv-tl").forEach(function (tl) {
        var h = tl.querySelector(".h"), s = +tl.getAttribute("data-s"), e = +tl.getAttribute("data-e");
        h.hidden = t === null || t < s || t > e;
        if (!h.hidden) h.style.left = ((t - s) / (e - s) * 100) + "%";
      });
    }
    root.addEventListener("click", function (e) {
      var del = e.target.closest('.cv-sess button.cv-del[data-del="session"]');
      if (del) { if (!del.disabled) deleteSession(del.getAttribute("data-id")); return; }
      var winsBtn = e.target.closest(".cv-sess-group button.cv-wins");
      if (winsBtn) { if (!winsBtn.disabled) winningShots(Object.keys(sessPicked)); return; }
      if (e.target.closest(".cv-sess-pick")) return; // (its box: its own - not a moment on its line)
      var tl = e.target.closest(".cv-tl");
      if (!tl) return;
      var r = tl.getBoundingClientRect(), s = +tl.getAttribute("data-s"), en = +tl.getAttribute("data-e");
      seekTo(s + (e.clientX - r.left) / r.width * (en - s), null, true);
    });

    // (☑ a recording, or All of them)
    if (opts.sessions) root.addEventListener("change", function (e) {
      var box = e.target.closest("input.cv-sess-box, input.cv-sess-all");
      if (!box) return;
      var ids = box.classList.contains("cv-sess-all") ? sessions.map(function (s) { return s.id; }) : [box.getAttribute("data-id")];
      ids.forEach(function (id) { if (box.checked) sessPicked[id] = true; else delete sessPicked[id]; });
      renderSessions();
    });

    function refresh() {
      return Promise.all([api("/api/rec/cues"), api("/api/rec/sessions")]).then(function (r) {
        cues = (r[0].cues || []).sort(function (a, b) { return (b.startedAt || 0) - (a.startedAt || 0); });
        ffmpeg = !!r[0].ffmpeg;
        cutOk = r[0].cut !== undefined ? !!r[0].cut : ffmpeg;
        scanOk = r[0].scan !== undefined ? !!r[0].scan : ffmpeg;
        reelOk = r[0].reel !== undefined ? !!r[0].reel : ffmpeg;
        sessions = r[1].sessions || [];
        folder = r[1].folder || "";
        var games = cues.filter(function (c) { return c.kind === "game"; }).length, wins = cues.filter(function (c) { return c.kind === "win"; }).length, own = cues.length - games - wins;
        q(".cv-info").innerHTML = esc(own + " cue" + (own === 1 ? "" : "s") + (games ? " · " + games + " game mark" + (games === 1 ? "" : "s") : "") + (wins ? " · " + tr("rec.winCount", "🏆 {{n}}", { n: wins }) : "") + (cutOk && reelOk ? "" : onWebsite() ? " · " + tr("rec.oneNotOnWebsite", "🎞 One video isn't on the website yet") : " · exporting needs ffmpeg on the computer")) +
          '<span class="cv-legend"><span class="lg" style="background:var(--accent, #e8b923)"></span>⭐ your cues<span class="lg" style="background:#3fa9f5"></span>🎱 a game starts<span class="lg" style="background:#4fd18b"></span>' + esc(tr("rec.winLegend", "🏆 winning shots")) + "</span>";
        // the cue being viewed: kept as edited; picked up again if it was still being marked
        if (sel) {
          var fresh = cues.filter(function (c) { return c.id === sel.id; })[0];
          if (fresh) { saved = fresh; if (!dirty) sel = JSON.parse(JSON.stringify(fresh)); }
        }
        // (checked cues that are gone: unchecked - and recordings)
        Object.keys(picked).forEach(function (id) { if (!cues.some(function (c) { return c.id === id; })) delete picked[id]; });
        Object.keys(sessPicked).forEach(function (id) { if (!sessions.some(function (x) { return x.id === id; })) delete sessPicked[id]; });
        renderRows(); renderSessions(); renderLine(); renderButtons(); renderGroup(); renderWhole();
        refreshFolders();
      }).catch(function (e) { q(".cv-info").textContent = onWebsite() ? e.message : "The computer's server isn't answering (" + e.message + ")"; });
    }
    refresh();
    refreshTimer = setInterval(refresh, POLL_MS);
    renderButtons();
    return {
      refresh: refresh,
      select: select,
      seekTo: seekTo,
      setMark: setMark,
      save: save,
      exportClip: exportClip,
      deleteCue: deleteCue,
      deleteSession: deleteSession,
      wallTime: wallTime,
      setRate: setRate,
      stepFrame: stepFrame,
      state: function () { return { sel: sel, dirty: dirty, cues: cues, sessions: sessions, play: play }; }
    };
  }

  window.PMCCueViewer = { mount: mount, nameFor: nameFor, whoOf: whoOf };
})();
