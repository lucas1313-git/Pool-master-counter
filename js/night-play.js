// js/night-play.js
// ▶ Play, in 🧊 The night in 3D (2026-12-04, the user: "the 3 d animation is
// not really what we need ... what we need is the actual visualisations to be
// drawn progressively and animated"): 🗺️ Map (js/night-map.js) and 🧵 The
// whole night (js/night-braid.js) draw themselves match by match, in time
// order - each match's ball or block coming in, the players' paths running
// into it, its winners marked, the Ratings moving on the chips. Each match is
// a scene of its own, at reading pace (2026-12-04 again, the user: "the 3d
// animation is going too fast we need time to read who is playing ... I
// would like the actual game to be zoomed in, then they play, then we see
// the winners and continue to next"): the view zooms in on it, who plays it
// stays up big a while, its games go by with the score counting, its winners
// stay up in gold, then the view zooms back out and on to the next - some
// 9-10 s a match at 1× (2× and 4× for a long night). What the two share is
// here:
// - the time: a short start, a scene per match (as long as its games
//   need), a pause on the end; within a scene the same moments for both
//   (phase): the zoom in as the paths grow and the match pops in, its
//   players joining their sides, its games one by one (tally: the score as
//   they go), its winners marked, a glow fading, the zoom back out;
// - the card over the close-up (card): "Kim & Jo  v  Bob & Luc", the score
//   counting in the middle, then "🏆 Bob & Luc won 2–1" and their Ratings;
// - the night so far (standings: each player's Rating, games played and won,
//   game by game and as each match's result comes in) and the caption under
//   the picture ("Match 3 of 12 · 9:41 PM · Bob & Luc v Kim & Jo", then "🏆
//   Bob & Luc won 2–1");
// - the controls under it: ▶ / ⏸, a timeline to tap or drag (a tick per
//   match, as far apart as its scene is long; ← → go from match to match),
//   1× 2× 4×, 🔊 / 🔇, 🎞️ Save as video;
// - soft sounds made on the spot (Web Audio, no files): a tock as a match
//   comes in (its pitch walking up a scale), a click for each of its games,
//   two bell notes for its winners, a chord when the whole picture is there.
//   Off until ▶ is tapped (a browser's rule), then at the app's volume (☰
//   Menu › Sounds); 🔇 any time;
// - 🎞️ the video: the view drawn into a 1280x720 frame with the night, the
//   caption and everyone's Rating round it, played from the start into a
//   MediaRecorder with its sounds (MP4 where the browser makes one - Chrome,
//   Safari - else WebM) and handed to onSaveVideo.
// Everything drawn is a function of the time alone: a jump, a pause or the
// video shows what playing through shows. At rest - before ▶, and once it has
// played to the end - a view draws exactly its full static picture.
// (The sounds, the video's recorder and the controls came from the 🎬 Replay
// show this replaced.)
//
// PMCNightPlay.mount(host, { t(key, vars), tp(key, n, vars), clock(localIso),
//   volume() (0-1), night() (the night on show), stage (the view's picture:
//   hidden while a video is made), frame(p, onScreen) (draw p: the matches
//   drawn so far, or null - the full picture; onScreen false while a video is
//   made: only the words round it), picture(ctx, rect, p) (the view in a
//   rectangle of the video's frame), fileName(ext), onSaveVideo(blob, name),
//   afterVideo(), onPlay() (▶ tapped) }) -> { reset(), refresh(), play(),
//   pause(), toggle(), seek(seconds), timeAt(p), speed(1 | 2 | 4), sound(on),
//   saveVideo(), cancelVideo(), progress(), exporting(), state(), destroy() }
//   - p: match k's scene runs from p = k to p = k + 1 (below 0 the start,
//     above the match count the pause on the end); timeAt(p): when, in s.
//   - reset(): a new night - back at rest; pause(): another view is shown (a
//     video being made goes on to its end).
//   - state(): { t, total, p, rest, playing, speed, sound, audio, sounds,
//     caption, exporting, progress, recorder, video, scenes } (tests;
//     scenes: each match's { t, d: its five parts' lengths, end }).
// PMCNightPlay.phase(p, k), .tally(match, q), .card(ctx, night, p, rect, o),
// .standings(night, p), .caption(night, p): what the views draw from.
// 🎞 One video's 3D scenes (js/cue-viewer.js - a view mounted out of sight, its
// picture() lent): .scene(night, k, game, again) - match k's scene up to its play
// starting (again: the close-up only - a later game of it), as p by the second; .drawFrame(ctx, night, p, picture, { scale,
// fam, words }) - the video's frame, any size; .film({ width, height, fps,
// secs, frame(ctx, s, i), onProgress, jpeg }) - drawn frame by frame and encoded
// (H.264, else JPEG pictures) -> Promise of { blob, format, frames, secs }.
// Words: every one through T (keys nightPlay.*) - the app's when given, else
// the English below (the same keys as languages/english.json).
(function () {
  "use strict";

  var STR = {
    "nightPlay.play": "▶ Play",
    "nightPlay.pause": "⏸ Pause",
    "nightPlay.playAria": "Play the night, match by match",
    "nightPlay.hint": "▶ Play draws the night match by match, as it happened.",
    "nightPlay.timeline": "Timeline",
    "nightPlay.speedAria": "Speed",
    "nightPlay.soundOn": "Sound on",
    "nightPlay.soundOff": "Sound off",
    "nightPlay.caption": "Match {{n}} of {{total}} · {{time}} · {{versus}}",
    "nightPlay.versus": "{{a}} v {{b}}",
    "nightPlay.won": "🏆 {{names}} won",
    "nightPlay.wonScore": "🏆 {{names}} won {{score}}",
    "nightPlay.noWinner": "No winner",
    "nightPlay.cardTitle": "Match {{n}} of {{total}} · {{game}}",
    "nightPlay.ratings": "Rating: {{list}}",
    "nightPlay.saveVideo": "🎞️ Save as video",
    "nightPlay.recording": "Recording the video… {{pct}}%",
    "nightPlay.keepOnScreen": "Keep this page on screen until it's done.",
    "nightPlay.cancel": "Cancel",
    "nightPlay.cancelled": "Video cancelled.",
    "nightPlay.videoReady": "Video ready: {{size}}",
    "nightPlay.saveAgain": "📤 Save it again",
    "nightPlay.noRecorder": "This browser can't record video. Try Chrome, Edge or a recent Safari.",
    "nightPlay.videoFailed": "The video couldn't be made on this device.",
    "nightPlay.videoSaved": "Video saved: {{file}}"
  };
  var words = null;
  function fill(s, vars) { return String(s).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; }); }
  // (a page's own words that has no word for one - the Cues page's, js/cue-viewer.js: "" - the English here)
  function T(key, vars) { var s = words && words.t ? words.t(key, vars) : ""; return s ? String(s) : fill(STR[key] || key, vars); }
  function clockOf(iso) {
    if (iso && words && typeof words.clock === "function") { try { var own = words.clock(iso); if (own) return own; } catch (e) {} }
    var m = /T(\d\d):(\d\d)/.exec(iso || "");
    return m ? m[1] + ":" + m[2] : "";
  }

  // ---- numbers ----
  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function at(u, a, d) { return c01((u - a) / d); } // (0 before a, 1 after a + d)
  function ease(u) { u = c01(u); return u * u * (3 - 2 * u); }
  function easeOut(u) { u = c01(u); return 1 - Math.pow(1 - u, 3); }
  function mmss(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); }

  // ---- the time ----
  // A short start, then a scene per match, then a pause on the end. A scene runs from p = k to k + 1 in
  // five parts, each as long as it needs at 1× (whatever share of the scene it is - U says where each
  // starts): the view zooms in on the match (ZOOM_IN), who plays it is up (NAMES), its games go by
  // (GAME each, PLAY_MIN at least), its winners are up (WIN), the view zooms back out (ZOOM_OUT).
  var INTRO = 0.8, OUTRO = 1.6, ZOOM_IN = 1.2, NAMES = 2.5, GAME = 0.7, PLAY_MIN = 2, WIN = 2.5, ZOOM_OUT = 1;
  var U = [0, 0.13, 0.4, 0.63, 0.89, 1], WIN_AT = U[3];
  function gamesOf(m) { return m.racks && m.racks.length ? m.racks.length : 1; }
  // (one game played for points - Straight Pool's 50–32: the points count up to the end's)
  function byPoints(m) { return gamesOf(m) === 1 && m.sides.some(function (s) { return typeof s.points === "number"; }); }
  // where in "they play" (0 to 1) game i is over
  function tickAt(m, i) { return byPoints(m) ? 0.92 : (i + 0.5) / gamesOf(m); }
  function timeline(night) {
    var ms = night && night.matches ? night.matches : [], n = ms.length, scenes = [], cues = [], t = INTRO, k, i;
    for (k = 0; k < n; k++) {
      var sc = { t: t, d: [ZOOM_IN, NAMES, Math.max(PLAY_MIN, GAME * gamesOf(ms[k])), WIN, ZOOM_OUT], at: [] };
      for (i = 0; i < 5; i++) { sc.at.push(t); t += sc.d[i]; }
      sc.end = t;
      scenes.push(sc);
    }
    var end = t;
    // the time -> p, and back (piece by piece: each part of a scene at its own pace)
    function pOf(x) {
      if (!n) return 0;
      if (x < INTRO) return -1 + x / INTRO;
      if (x >= end) return n + 0.6 * (x - end) / OUTRO;
      for (k = 0; k < n - 1 && x >= scenes[k].end; k++);
      var s = scenes[k];
      for (i = 4; i > 0 && x < s.at[i]; i--);
      return k + U[i] + (U[i + 1] - U[i]) * c01((x - s.at[i]) / s.d[i]);
    }
    function atP(q) {
      if (!n) return 0;
      if (q < 0) return INTRO * c01(q + 1);
      if (q >= n) return end + OUTRO * (q - n) / 0.6;
      var kk = Math.floor(q), u = q - kk, s = scenes[kk], j;
      for (j = 4; j > 0 && u < U[j]; j--);
      return s.at[j] + s.d[j] * (u - U[j]) / (U[j + 1] - U[j]);
    }
    for (k = 0; k < n; k++) {
      cues.push({ t: atP(k + U[1] * 0.55), s: "appear", v: k });
      for (i = 0; i < gamesOf(ms[k]); i++) cues.push({ t: atP(k + U[2] + (U[3] - U[2]) * tickAt(ms[k], i)), s: "game", v: i });
      cues.push({ t: atP(k + WIN_AT), s: ms[k].winner === null ? "level" : "win", v: k });
    }
    if (n) cues.push({ t: end + 0.15, s: "done", v: 0 });
    return { n: n, scenes: scenes, total: n ? end + OUTRO : 0, cues: cues, p: pOf, at: atP };
  }
  // 🎞 One video's 3D scene of match k (2026-12-04, the user: "i would like to have the option to use the
  // animation on the 3d rendering of the games and insert the 3d representation in between the winning
  // shots so the final result would show the 3d timeline when players are matched, they start the play,
  // then we see the real winning shot, then the score card" - js/cue-viewer.js): its scene as ▶ plays it,
  // the start of it - the view zooming in on it from the whole night (ZOOM_IN), who plays it (NAMES) - then
  // a moment of its play (SCENE_PLAY), the score as game g (from 0) starts: 0–0 before its first, 1–1
  // before its third when the first two went one each (a game for points: 0–0). No winners: the real shot
  // and its score card come after it. Again (a later winning shot of the same match - 2026-12-04, the user,
  // asked whether every winning shot should have one: "every one"): no zoom from the whole night, no names
  // on their own - the close-up as it was left, the score so far held (SCENE_HOLD), then its play beginning.
  // -> { secs, p(s) (the moment s seconds in, as p), score (each side's, on the card then) }
  var SCENE_PLAY = 1, SCENE_HOLD = 1.5;
  function scene(night, k, g, again) {
    var m = night.matches[k], G = gamesOf(m), q0, q1;
    g = clamp(Math.floor(g) || 0, 0, G - 1);
    // (from game g-1's end - its flash over - to just before game g's: its score all along)
    if (byPoints(m)) { q0 = 0; q1 = 0.06; }
    else { q0 = g ? tickAt(m, g - 1) + 0.6 / G : 0; q1 = tickAt(m, g) - 0.05 / G; }
    // (from just after k: at k itself the match before is still the one on show, its result in the caption)
    var lead = again ? SCENE_HOLD : ZOOM_IN + NAMES;
    function p(s) {
      if (again) return k + U[2] + (U[3] - U[2]) * (q0 + (q1 - q0) * c01((s - lead) / SCENE_PLAY));
      if (s < ZOOM_IN) return k + Math.max(1e-4, U[1] * c01(s / ZOOM_IN));
      if (s < ZOOM_IN + NAMES) return k + U[1] + (U[2] - U[1]) * (s - ZOOM_IN) / NAMES;
      return k + U[2] + (U[3] - U[2]) * (q0 + (q1 - q0) * c01((s - lead) / SCENE_PLAY));
    }
    return { secs: lead + SCENE_PLAY, p: p, score: tally(m, q0).score };
  }
  // A scene's moments, each 0 to 1 (u: how far through the scene): zoom (in, held, back out), the paths
  // growing into the match (grow), it popping in (pop), its players joining their sides (join), the card
  // (fading in as the zoom ends, out as it goes back), its games (play: 0 to 1 through them), its winners
  // marked at WIN_AT (win) and a glow spreading and fading after (after).
  function part(u, i) { return c01((u - U[i]) / (U[i + 1] - U[i])); }
  function phase(p, k) {
    var u = c01(p - k), a = part(u, 0), b = part(u, 1), d = part(u, 3), e = part(u, 4);
    return { u: u, on: p > k, now: p > k && p < k + 1, zoom: u < U[4] ? ease(a) : 1 - ease(e),
      grow: ease(at(a, 0.05, 0.8)), pop: at(a, 0.5, 0.5), join: ease(at(b, 0, 0.22)), card: ease(at(a, 0.7, 0.3)) * (1 - ease(at(e, 0, 0.55))),
      play: part(u, 2), win: easeOut(at(d, 0, 0.14)), after: at(d, 0, 0.6) };
  }
  // A match's score as its games go by (q: 0 to 1 through them): each side's games won so far - or, one
  // game played for points, the points counting up to the end's (score) - how many games are over (done,
  // of games), who won the last one (last: a side, -1 before the first) and how fresh it is (fresh: 1 as
  // it ends, to 0).
  function tally(m, q) {
    var G = gamesOf(m), wins = m.sides.map(function () { return 0; }), done = 0, last = -1, i, w;
    for (i = 0; i < G && q >= tickAt(m, i); i++) {
      w = m.racks && m.racks[i] ? m.racks[i].winner : m.winner;
      if (typeof w === "number" && w >= 0 && w < wins.length) wins[w]++;
      done++; last = typeof w === "number" ? w : -1;
    }
    var e = ease(at(q, 0.08, 0.84)), score = byPoints(m) ? m.sides.map(function (s) { return Math.round((s.points || 0) * e); }) : wins.slice();
    return { score: score, wins: wins, done: done, games: G, last: last, fresh: done ? 1 - c01((q - tickAt(m, done - 1)) * G / 0.6) : 0 };
  }

  // ---- the night so far ----
  // Each player's Rating, games played and won, game by game and as the matches' results come in (a
  // Rating counts up or down to its new value just after the result); who plays the match on show (now)
  // and who won it. moved: what that match did to their Rating.
  function standings(night, p) {
    var of = {}, k = -1;
    (night.players || []).forEach(function (pl) {
      of[pl.id] = { rating: typeof pl.ratingBefore === "number" ? pl.ratingBefore : null, change: 0, played: 0, won: 0, now: false, winner: false, moved: 0 };
    });
    (night.matches || []).forEach(function (m, i) {
      var ph = phase(p, i);
      if (!ph.on) return;
      k = i;
      var done = ph.u >= WIN_AT, tw = ease(at(part(ph.u, 3), 0, 0.4)), tl = done ? null : tally(m, ph.play);
      m.sides.forEach(function (s, si) {
        s.players.forEach(function (id) {
          var o = of[id];
          if (!o) return;
          if (ph.now) { o.now = true; o.winner = done && m.winner === si; }
          // (the games as they go by)
          if (!done) { o.played += tl.done; o.won += tl.wins[si]; return; }
          o.played += gamesOf(m);
          o.won += s.score || 0;
          var after = m.ratings ? m.ratings[id] : undefined;
          if (typeof after !== "number") return;
          var from = o.rating === null ? after : o.rating;
          o.rating = from + (after - from) * tw;
          if (ph.now) o.moved = Math.round(after - from);
        });
      });
    });
    (night.players || []).forEach(function (pl) {
      var o = of[pl.id];
      if (o.rating === null) return;
      o.rating = Math.round(o.rating);
      o.change = typeof pl.ratingBefore === "number" ? o.rating - pl.ratingBefore : 0;
    });
    return { k: k, of: of };
  }
  // "2–1", "50–32", winner first - a single rack with no points is just a win: no score
  function scoreOf(m) {
    var order = m.sides.map(function (s, i) { return i; });
    if (m.winner !== null) order.sort(function (a, b) { return (b === m.winner) - (a === m.winner); });
    if (m.sides.some(function (s) { return typeof s.points === "number"; })) return order.map(function (i) { return m.sides[i].points; }).join("–");
    if (m.racks && m.racks.length > 1) return order.map(function (i) { return m.sides[i].score; }).join("–");
    return "";
  }
  function playerOf(night, id) {
    for (var i = 0; i < night.players.length; i++) if (night.players[i].id === id) return night.players[i];
    return null;
  }
  function nameOf(night, id) { var pl = playerOf(night, id); return pl ? pl.short || pl.name : String(id); }
  function namesOf(night, ids) { return ids.map(function (id) { return nameOf(night, id); }).join(" & "); }
  // "🏆 Bob & Luc won 2–1" (or "🏆 Ann won": one rack; "No winner")
  function wonText(night, m) {
    if (m.winner === null || !m.sides[m.winner]) return T("nightPlay.noWinner");
    var sc = scoreOf(m), who = namesOf(night, m.sides[m.winner].players);
    return sc ? T("nightPlay.wonScore", { names: who, score: sc }) : T("nightPlay.won", { names: who });
  }
  // The match on show in words: "Match 3 of 12 · 9:41 PM · Bob & Luc v Kim & Jo", and once its result
  // is in, "🏆 Bob & Luc won 2–1". null before the first match.
  function caption(night, p) {
    var N = night && night.matches ? night.matches.length : 0, k = -1, i;
    for (i = 0; i < N; i++) if (p > i) k = i;
    if (k < 0) return null;
    var m = night.matches[k];
    var sides = m.sides.filter(function (s) { return s.players.length; }).map(function (s) { return namesOf(night, s.players); }), versus = sides[0] || "";
    for (i = 1; i < sides.length; i++) versus = T("nightPlay.versus", { a: versus, b: sides[i] });
    var known = m.startedAt && !m.startEstimated, done = phase(p, k).u >= WIN_AT;
    return { k: k, text: T("nightPlay.caption", { n: m.n, total: N, time: clockOf(known ? m.startedAt : m.endedAt), versus: versus }), won: done ? wonText(night, m) : "" };
  }
  // What match k did to the Ratings of who played it: [{ id, name, rating (just after), change (null:
  // not known) }] (only who has one), its winners first.
  function ratingMoves(night, k) {
    var m = night.matches[k], out = [];
    m.sides.forEach(function (s, si) {
      s.players.forEach(function (id) {
        var after = m.ratings ? m.ratings[id] : undefined;
        if (typeof after !== "number") return;
        var pl = playerOf(night, id), before = pl && typeof pl.ratingBefore === "number" ? pl.ratingBefore : null, j;
        for (j = k - 1; j >= 0; j--) { var r = night.matches[j].ratings; if (r && typeof r[id] === "number") { before = r[id]; break; } }
        out.push({ id: id, name: nameOf(night, id), rating: Math.round(after), change: before === null ? null : Math.round(after - before), won: m.winner === si });
      });
    });
    return out.sort(function (a, b) { return b.won - a.won; });
  }

  // ---- the card: the match on show, big over its close-up ----
  // Who plays it - "Kim & Jo  v  Bob & Luc", each name in its player's colour - then, as they play, the
  // score counting game by game in the middle ("Kim & Jo  1 – 2  Bob & Luc"; three sides or more: under
  // the names), then its winners in gold, "🏆 Bob & Luc won 2–1" and what it did to their Ratings.
  // Large: it's read from across the room. Laid out in the view's rectangle (rect { x, y, w, h }; o.right:
  // room kept at its top right - buttons there; o.bottom: at its bottom; o.fam: the font) - along its
  // top, or down its right side when it's wide (o.side: from how wide, as width / height; 2.1) - its
  // height fixed for the whole scene (nothing jumps as lines come in). -> { k, alpha, box, area (the
  // rest of rect: where the close-up goes), draw() }, or null while no match is on show.
  function card(c, night, p, rect, o) {
    o = o || {};
    var N = night && night.matches ? night.matches.length : 0, k = p === null ? -1 : Math.floor(p);
    if (!(k >= 0 && k < N && p > k)) return null;
    var m = night.matches[k], P = phase(p, k), fam = o.fam || "sans-serif", tl = tally(m, P.play), result = P.u >= WIN_AT;
    var live = [];
    m.sides.forEach(function (s, si) { if (s.players.length) live.push(si); });
    var two = live.length === 2;
    // ("v": the language's own, from its "{{a}} v {{b}}")
    var vt = T("nightPlay.versus", { a: "\u0001", b: "\u0002" }), ia = vt.indexOf("\u0001"), ib = vt.indexOf("\u0002");
    var v = (ia >= 0 && ib >= 0 ? vt.slice(Math.min(ia, ib) + 1, Math.max(ia, ib)) : " v ").trim() || "v";
    function scoreStr(list, sep) { return list.map(function (si) { return tl.score[si]; }).join(sep); }
    var finalScore = m.sides.map(function (s, si) { return byPoints(m) ? s.points || 0 : s.score || 0; });
    var middle = P.u < U[2] ? v : scoreStr(live, " – "), widest = live.map(function (si) { return finalScore[si]; }).join(" – ");
    var moves = ratingMoves(night, k).filter(function (r) { return r.won; });
    var rt = T("nightPlay.ratings", { list: "\u0001" }), rpre = rt.split("\u0001")[0] || "", rpost = rt.split("\u0001")[1] || "";
    var title = T("nightPlay.cardTitle", { n: m.n, total: N, game: m.game || "" });
    var F = 100;
    c.save(); // (the measuring leaves the canvas as it was)
    function font(k2, wgt) { return wgt + " " + Math.max(10, Math.round(F * k2)) + "px " + fam; }
    // the names line, in pieces of their own colour: [{ s, col, side }]
    function namesLine(mid) {
      var segs = [];
      live.forEach(function (si, n) {
        if (n) segs.push({ s: "  " + (two ? mid : v) + "  ", col: INK, mid: two });
        m.sides[si].players.forEach(function (id, j) {
          var pl = playerOf(night, id), col = pl && /^#[0-9a-f]{6}$/i.test(pl.color || "") ? pl.color : INK;
          if (j) segs.push({ s: " & ", col: DIM, side: si });
          segs.push({ s: nameOf(night, id), col: col, side: si });
        });
      });
      return segs;
    }
    function widthOf(segs, f) { c.font = f; var w = 0; segs.forEach(function (sg) { w += c.measureText(sg.s).width; }); return w; }
    function ratesLine() {
      var segs = [{ s: rpre, col: DIM }];
      moves.forEach(function (r, n) {
        if (n) segs.push({ s: "  ·  ", col: DIM });
        segs.push({ s: r.name + " " + r.rating + (r.change === null ? "" : " "), col: INK });
        if (r.change !== null) segs.push({ s: signed(r.change), col: r.change > 0 ? UP : r.change < 0 ? DOWN : DIM });
      });
      if (rpost) segs.push({ s: rpost, col: DIM });
      return segs;
    }
    var won = wonText(night, m), segsNow = namesLine(middle);
    // the size: as large as its widest line (at any moment of the scene) and its height allow - short
    // names, large words - and no larger than 46px
    var need = Math.max(widthOf(namesLine(v), font(1, 800)), widthOf(namesLine(widest), font(1, 800)), widthOf([{ s: won }], font(0.6, 800)), widthOf([{ s: title }], font(0.4, 600)), moves.length ? widthOf(ratesLine(), font(0.46, 700)) : 0) / 100;
    var side = rect.w / Math.max(1, rect.h) > (o.side || 2.1) && rect.w >= 640, availW = side ? Math.min(rect.w * 0.44, 600) : rect.w - 24 - (o.right || 0);
    var lines = 0.84 + 0.5 + 1.25 + 0.82 + (moves.length ? 0.62 : 0), roomH = side ? rect.h - 24 : rect.h * 0.42;
    F = Math.round(clamp(Math.min(availW / (need + 0.84), roomH / lines), 15, 46));
    var pad = Math.round(F * 0.42), hTitle = Math.round(F * 0.5), hNames = Math.round(F * 1.25), hWon = Math.round(F * 0.82), hRates = moves.length ? Math.round(F * 0.62) : 0;
    var h = pad * 2 + hTitle + hNames + hWon + hRates;
    var bw = Math.min(availW, Math.ceil(need * F) + pad * 2 + 8), box, area;
    c.restore();
    if (side) {
      box = { x: rect.x + rect.w - 12 - (availW + bw) / 2, y: rect.y + Math.max(8, (rect.h - h) / 2), w: bw, h: h };
      area = { x: rect.x, y: rect.y, w: box.x - rect.x - 12, h: rect.h - (o.bottom || 0) };
    } else {
      box = { x: rect.x + 12 + (availW - bw) / 2, y: rect.y + 10, w: bw, h: h };
      area = { x: rect.x, y: box.y + h + 6, w: rect.w, h: rect.h - h - 16 - (o.bottom || 0) };
    }
    function line(segs, f, cx, cy, maxW, fx) {
      c.font = f;
      var w = widthOf(segs, f), size = 0;
      if (w > maxW) { size = parseFloat(/(\d+(\.\d+)?)px/.exec(f)[1]) * maxW / w; f = f.replace(/\d+(\.\d+)?px/, Math.max(9, Math.floor(size)) + "px"); c.font = f; w = widthOf(segs, f); }
      var x = cx - w / 2;
      c.textAlign = "left"; c.textBaseline = "middle";
      segs.forEach(function (sg) {
        var sw = c.measureText(sg.s).width;
        if (fx) fx(sg, x, cy, sw, f); else { c.fillStyle = sg.col; c.fillText(sg.s, x, cy); }
        x += sw;
      });
    }
    return {
      // (what it says: names line, its middle - "v" or the score - and the result line; tests)
      k: k, alpha: P.card, box: box, area: area, F: F, names: segsNow.map(function (sg) { return sg.s; }).join(""), result: result ? won : "",
      middle: two ? middle : live.length > 2 && P.u >= U[2] ? scoreStr(live, " – ") : "",
      draw: function () {
        if (P.card <= 0.002) return;
        var cx = box.x + box.w / 2, y = box.y + pad, inner = box.w - pad * 2, a0 = c.globalAlpha;
        c.save();
        c.globalAlpha = a0 * P.card;
        rrect(c, box.x, box.y, box.w, box.h, Math.round(F * 0.4));
        c.fillStyle = "rgba(13,4,4,0.86)"; c.fill();
        var gold = result && m.winner !== null;
        c.lineWidth = gold ? 1 + 1.5 * P.win : 1; c.strokeStyle = gold ? GOLD : "rgba(232,185,35,0.4)"; c.stroke();
        line([{ s: title, col: DIM }], font(0.4, 600), cx, y + hTitle / 2, inner);
        y += hTitle;
        // the names - the winners turning gold, the others dimmer, as the result comes in (no winner: as
        // they were); the score in the middle lit a moment as a game ends
        var gw = result && m.winner !== null ? P.win : 0;
        line(segsNow, font(1, 800), cx, y + hNames / 2, inner, function (sg, x, cy, sw, f) {
          c.save();
          if (sg.mid && P.u >= U[2]) {
            var fr = result ? 0 : tl.fresh, mid = x + sw / 2;
            c.translate(mid, cy); c.scale(1 + 0.18 * fr, 1 + 0.18 * fr); c.translate(-mid, -cy);
            c.fillStyle = fr > 0 ? mixHex(INK, GOLD, fr) : INK;
          } else if (sg.side !== undefined && gw > 0) {
            if (sg.side === m.winner) c.fillStyle = mixHex(sg.col, GOLD, gw);
            else { c.globalAlpha *= 1 - 0.45 * gw; c.fillStyle = sg.col; }
          } else c.fillStyle = sg.col;
          c.fillText(sg.s, x, cy);
          c.restore();
        });
        y += hNames;
        // three sides or more: the score under the names as they play; then the result
        if (result) {
          c.globalAlpha = a0 * P.card * P.win;
          line([{ s: won, col: m.winner === null ? INK : GOLD }], font(0.6, 800), cx, y + hWon / 2, inner);
          if (moves.length) line(ratesLine(), font(0.46, 700), cx, y + hWon + hRates / 2, inner);
        } else if (!two && live.length > 2 && P.u >= U[2]) line([{ s: scoreStr(live, " – "), col: INK }], font(0.6, 800), cx, y + hWon / 2, inner);
        c.restore();
      }
    };
  }
  // (#rrggbb to #rrggbb, u of the way)
  function mixHex(h1, h2, u) {
    var a = [1, 3, 5].map(function (i) { return parseInt(h1.substr(i, 2), 16); }), b = [1, 3, 5].map(function (i) { return parseInt(h2.substr(i, 2), 16); });
    return "#" + a.map(function (x, i) { var v = Math.round(x + (b[i] - x) * c01(u)); return (v < 16 ? "0" : "") + v.toString(16); }).join("");
  }

  // ---- sounds, made on the spot ----
  function env(g, t0, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
  function gainTo(ctx, out) { var g = ctx.createGain(); g.connect(out); return g; }
  function filterTo(ctx, type, f, q, out) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(out); return b; }
  function osc(ctx, type, f, t0, dur, out) { var o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); o.connect(out); o.start(t0); o.stop(t0 + dur + 0.05); return o; }
  function hiss(ctx, buf, t0, dur, out) { var s = ctx.createBufferSource(); s.buffer = buf; s.connect(out); s.start(t0, Math.random() * 1.2); s.stop(t0 + dur + 0.05); return s; }
  var SCALE = [0, 2, 4, 7, 9, 12, 14, 16]; // (a pentatonic walk, up and back)
  var SFX = {
    // a match comes in: a soft wooden tock, a step higher each match
    appear: function (ctx, out, nz, t0, v) {
      var f = 392 * Math.pow(2, SCALE[v % SCALE.length] / 12);
      var g = gainTo(ctx, out);
      env(g, t0, 0.004, 0.16, 0.24);
      osc(ctx, "sine", f, t0, 0.28, g);
      var g2 = gainTo(ctx, out);
      env(g2, t0, 0.002, 0.05, 0.08);
      osc(ctx, "triangle", f * 2, t0, 0.1, g2);
      var g3 = gainTo(ctx, out), bp = filterTo(ctx, "bandpass", 1900, 1.4, g3);
      env(g3, t0, 0.001, 0.07, 0.03);
      hiss(ctx, nz, t0, 0.05, bp);
    },
    // one of its games over: a soft click of balls, a little higher each game
    game: function (ctx, out, nz, t0, v) {
      var f = 1180 * Math.pow(2, (v % 6) / 12);
      var g = gainTo(ctx, out);
      env(g, t0, 0.002, 0.07, 0.07);
      osc(ctx, "triangle", f, t0, 0.09, g);
      var g2 = gainTo(ctx, out);
      env(g2, t0 + 0.035, 0.002, 0.04, 0.05);
      osc(ctx, "sine", f * 1.5, t0 + 0.035, 0.07, g2);
      var g3 = gainTo(ctx, out), bp = filterTo(ctx, "bandpass", 3200, 2, g3);
      env(g3, t0, 0.001, 0.05, 0.025);
      hiss(ctx, nz, t0, 0.04, bp);
    },
    // its winners: two bell notes going up
    win: function (ctx, out, nz, t0) {
      [[659.25, 0], [987.77, 0.11]].forEach(function (nt) {
        var t1 = t0 + nt[1], g = gainTo(ctx, out);
        env(g, t1, 0.006, 0.12, 0.6);
        osc(ctx, "triangle", nt[0], t1, 0.65, g);
        var g2 = gainTo(ctx, out);
        env(g2, t1, 0.004, 0.035, 0.32);
        osc(ctx, "sine", nt[0] * 2.01, t1, 0.36, g2);
      });
    },
    // no winner: one lower note
    level: function (ctx, out, nz, t0) {
      var g = gainTo(ctx, out);
      env(g, t0, 0.01, 0.1, 0.42);
      osc(ctx, "triangle", 440, t0, 0.46, g);
    },
    // the whole picture there: a soft chord, rolled up
    done: function (ctx, out, nz, t0) {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        var t1 = t0 + i * 0.07, g = gainTo(ctx, out);
        env(g, t1, 0.012, 0.07, 1.1);
        osc(ctx, "sine", f, t1, 1.15, g);
      });
    }
  };
  // One AudioContext for the page, made in a tap: everything into a limiter, then the speakers (🔊 /
  // 🔇, at the app's volume) and, while a video is made, the recording too (whatever 🔊 says).
  var soundsOnce = null;
  function sounds() {
    if (soundsOnce) return soundsOnce;
    var AC = window.AudioContext || window.webkitAudioContext;
    var ctx = null, bus = null, lim = null, speaker = null, rec = null, noise = null, on = false, count = 0;
    var level = function () { return 0.6; };
    function apply() { if (speaker) speaker.gain.value = on ? level() : 0; }
    function ensure() {
      if (!AC) return null;
      if (!ctx) {
        try { ctx = new AC(); } catch (e) { AC = null; return null; }
        bus = ctx.createGain(); bus.gain.value = 0.7;
        lim = ctx.createDynamicsCompressor(); lim.threshold.value = -16; lim.ratio.value = 6;
        speaker = ctx.createGain();
        bus.connect(lim); lim.connect(speaker); speaker.connect(ctx.destination);
        var len = Math.floor(ctx.sampleRate * 2), data, i;
        noise = ctx.createBuffer(1, len, ctx.sampleRate);
        data = noise.getChannelData(0);
        for (i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        apply();
      }
      if (ctx.state === "suspended" && ctx.resume) { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    soundsOnce = {
      ensure: ensure,
      level: function (fn) { level = fn; apply(); },
      speaker: function (o) { on = !!o; apply(); },
      record: function () {
        if (!ensure() || !ctx.createMediaStreamDestination) return null;
        var dest = ctx.createMediaStreamDestination();
        rec = ctx.createGain(); rec.gain.value = 0.9;
        lim.connect(rec); rec.connect(dest);
        return dest.stream;
      },
      unrecord: function () {
        if (!rec) return;
        try { lim.disconnect(rec); } catch (e) {}
        try { rec.disconnect(); } catch (e) {}
        rec = null;
      },
      play: function (name, v) {
        if (!ctx || (!on && !rec) || !SFX[name]) return;
        try { SFX[name](ctx, bus, noise, ctx.currentTime + 0.01, v || 0); count++; } catch (e) {}
      },
      state: function () { return ctx ? ctx.state : "none"; },
      count: function () { return count; }
    };
    return soundsOnce;
  }

  // ---- 🎞️ the video ----
  // its format: MP4 where the browser makes one (Chrome, Safari), else WebM
  var TYPES = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  function videoType() {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    for (var i = 0; i < TYPES.length; i++) { try { if (MediaRecorder.isTypeSupported(TYPES[i])) return TYPES[i]; } catch (e) {} }
    return "";
  }
  var VIDEO_W = 1280, VIDEO_H = 720, VIDEO_TOP = 100, VIDEO_BOTTOM = 86;
  var INK = "#f6efe9", DIM = "#c9a2a2", GOLD = "#e8b923", UP = "#5fd98a", DOWN = "#ff7a76";
  function rrect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r);
    c.closePath();
  }
  // words that fit: the size made smaller until they do
  function fitFont(c, s, size, weight, fam, maxW) {
    c.font = weight + " " + size + "px " + fam;
    var w = c.measureText(s).width;
    if (w > maxW) { size = Math.max(10, Math.floor(size * maxW / w)); c.font = weight + " " + size + "px " + fam; }
    return size;
  }
  // The frame round the picture: the night and the match on show over it, everyone's Rating under it -
  // the chips of who plays it lit, its winners' in gold as the result comes in.
  function frameWords(c, night, p, fam) {
    var W = VIDEO_W, H = VIDEO_H, q = p === null ? night.matches.length + 1 : p;
    var g = c.createLinearGradient(0, 0, 0, VIDEO_TOP + 6);
    g.addColorStop(0, "rgba(13,4,4,0.97)"); g.addColorStop(0.82, "rgba(13,4,4,0.88)"); g.addColorStop(1, "rgba(13,4,4,0)");
    c.fillStyle = g; c.fillRect(0, 0, W, VIDEO_TOP + 6);
    c.textBaseline = "middle"; c.textAlign = "right"; c.fillStyle = DIM; c.font = "600 15px " + fam;
    c.fillText("Pool Master Counter", W - 24, 30);
    var brandW = c.measureText("Pool Master Counter").width;
    c.textAlign = "left";
    fitFont(c, night.title || night.day || "", 20, 700, fam, W - 72 - brandW);
    c.fillStyle = DIM; c.fillText(night.title || night.day || "", 24, 30);
    var cp = caption(night, q);
    if (cp) {
      var room = W - 48, wonW = 0, size = 30;
      c.font = "800 " + size + "px " + fam;
      var textW = c.measureText(cp.text).width;
      if (cp.won) wonW = c.measureText("   " + cp.won).width;
      if (textW + wonW > room) { size = Math.max(14, Math.floor(size * room / (textW + wonW))); c.font = "800 " + size + "px " + fam; textW = c.measureText(cp.text).width; }
      c.fillStyle = INK; c.fillText(cp.text, 24, 70);
      if (cp.won) { c.fillStyle = GOLD; c.fillText("   " + cp.won, 24 + textW, 70); }
    }
    // the players
    var sd = standings(night, q), list = night.players.map(function (pl) { return { pl: pl, o: sd.of[pl.id] }; });
    var g2 = c.createLinearGradient(0, H - VIDEO_BOTTOM - 8, 0, H);
    g2.addColorStop(0, "rgba(13,4,4,0)"); g2.addColorStop(0.16, "rgba(13,4,4,0.9)"); g2.addColorStop(1, "rgba(13,4,4,0.97)");
    c.fillStyle = g2; c.fillRect(0, H - VIDEO_BOTTOM - 8, W, VIDEO_BOTTOM + 8);
    var k = 1, rows, h;
    // (as large as fits in two rows)
    for (; k > 0.55; k -= 0.05) {
      rows = chipRows(c, list, k, fam, W - 32);
      h = rows.length * 38 * k + (rows.length - 1) * 6;
      if (rows.length <= 2 && h <= VIDEO_BOTTOM - 10) break;
    }
    var y = H - VIDEO_BOTTOM / 2 - h / 2;
    rows.forEach(function (row) {
      var x = (W - row.w) / 2;
      row.chips.forEach(function (ch) { drawChip(c, ch, x, y, k, fam); x += ch.w + 8; });
      y += 38 * k + 6;
    });
  }
  function chipRows(c, list, k, fam, maxW) {
    var rows = [{ chips: [], w: 0 }];
    list.forEach(function (it) {
      var name = it.pl.short || it.pl.name, r = it.o.rating, w = 22 * k;
      c.font = "800 " + Math.round(17 * k) + "px " + fam; w += c.measureText(name).width;
      if (r !== null) {
        w += 10 * k + c.measureText(String(r)).width;
        c.font = "800 " + Math.round(13 * k) + "px " + fam; w += 6 * k + c.measureText(signed(it.o.change)).width;
      }
      w += 12 * k;
      var ch = { it: it, name: name, w: w }, row = rows[rows.length - 1];
      if (row.chips.length && row.w + 8 + w > maxW) { row = { chips: [], w: 0 }; rows.push(row); }
      row.w += (row.chips.length ? 8 : 0) + w;
      row.chips.push(ch);
    });
    return rows;
  }
  function signed(n) { return n > 0 ? "▲" + n : n < 0 ? "▼" + -n : "±0"; }
  function drawChip(c, ch, x, y, k, fam) {
    var o = ch.it.o, pl = ch.it.pl, h = 38 * k, col = /^#[0-9a-f]{6}$/i.test(pl.color || "") ? pl.color : "#5aa9ff";
    c.save();
    rrect(c, x, y, ch.w, h, 10 * k);
    c.fillStyle = o.now ? "rgba(74,34,30,0.96)" : "rgba(46,20,20,0.92)";
    if (o.winner) { c.shadowColor = "rgba(232,185,35,0.75)"; c.shadowBlur = 16 * k; }
    c.fill();
    c.shadowColor = "transparent";
    c.lineWidth = o.winner || o.now ? 2.5 : 1; c.strokeStyle = o.winner ? GOLD : o.now ? col : "#4a1e1e"; c.stroke();
    rrect(c, x + 8 * k, y + 8 * k, 6 * k, h - 16 * k, 3 * k); c.fillStyle = col; c.fill();
    c.textBaseline = "middle"; c.textAlign = "left";
    var tx = x + 22 * k, ty = y + h / 2 + 0.5;
    c.font = "800 " + Math.round(17 * k) + "px " + fam; c.fillStyle = INK; c.fillText(ch.name, tx, ty);
    tx += c.measureText(ch.name).width + 10 * k;
    if (o.rating !== null) {
      c.fillStyle = o.now && o.moved > 0 ? UP : o.now && o.moved < 0 ? DOWN : INK;
      c.fillText(String(o.rating), tx, ty);
      tx += c.measureText(String(o.rating)).width + 6 * k;
      c.font = "800 " + Math.round(13 * k) + "px " + fam;
      c.fillStyle = o.change > 0 ? UP : o.change < 0 ? DOWN : DIM;
      c.fillText(signed(o.change), tx, ty);
    }
    c.restore();
  }
  // A video's frame for p (null: the whole picture): the room, the view's picture in it (picture(ctx, rect,
  // p) - a view's own, see mount), the night and the match on show over it and everyone's Rating under it
  // (frameWords) - laid out at VIDEO_W x VIDEO_H, drawn o.scale times larger (1.5: a 1920x1080 frame, 🎞
  // One video's 3D scenes - js/cue-viewer.js). o: { scale (1), fam (the font), words (whose words: { t,
  // clock } - a mount's opts) }.
  function drawFrame(c, night, p, picture, o) {
    o = o || {};
    var s = o.scale > 0 ? o.scale : 1, fam = o.fam || "sans-serif";
    c.setTransform(s, 0, 0, s, 0, 0);
    var g = c.createRadialGradient(VIDEO_W / 2, VIDEO_H * 0.42, 0, VIDEO_W / 2, VIDEO_H * 0.42, VIDEO_W * 0.72);
    g.addColorStop(0, "#2a1010"); g.addColorStop(0.7, "#140707"); g.addColorStop(1, "#0d0404");
    c.fillStyle = g; c.fillRect(0, 0, VIDEO_W, VIDEO_H);
    var rect = { x: 16, y: VIDEO_TOP, w: VIDEO_W - 32, h: VIDEO_H - VIDEO_TOP - VIDEO_BOTTOM };
    c.save();
    c.beginPath(); c.rect(0, rect.y - 10, VIDEO_W, rect.h + 20); c.clip();
    // (a picture that fails doesn't stop the recording - it's reported after)
    try { if (picture) picture(c, rect, p); } catch (e) { setTimeout(function () { throw e; }, 0); }
    c.restore();
    c.setTransform(s, 0, 0, s, 0, 0);
    if (o.words) words = o.words;
    frameWords(c, night, p, fam);
  }

  // ---- 🎞 a film drawn frame by frame ----
  // A film made the way a film is: each frame drawn for its own moment (o.frame(ctx, seconds, i) into a
  // width x height canvas, fps a second, secs long) and encoded straight after - nothing played, nothing
  // timed, so a hidden tab or a slow computer drops no frame, it only takes longer (2026-12-04, 🎞 One
  // video's 3D scenes - js/cue-viewer.js; ▶'s own 🎞️ Save as video still records as it plays, with its
  // sounds). Encoded as H.264 (WebCodecs - Chrome, Edge, a recent Safari; the page on the computer itself:
  // the browser allows it only there or over https), else - or o.jpeg - as JPEG pictures one after the
  // other; either way a stream the computer's ffmpeg reads straight in (server/reel.js). Between frames a
  // breath - a message to itself, not a timer (a hidden tab's timers are slowed to one a second).
  // o.onProgress(done, total) after each frame.
  // -> Promise of { blob, format ("h264" | "mjpeg"), frames, secs }
  var H264 = ["avc1.640028", "avc1.4d0028", "avc1.42e028"]; // (High, Main, Baseline - level 4: 1920x1080 at 30)
  function breath() {
    return new Promise(function (resolve) {
      if (typeof MessageChannel === "undefined") { setTimeout(resolve, 0); return; }
      var ch = new MessageChannel();
      ch.port1.onmessage = function () { ch.port1.close(); resolve(); };
      ch.port2.postMessage(0);
    });
  }
  function h264Config(w, h, fps) {
    if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined" || !VideoEncoder.isConfigSupported) return Promise.resolve(null);
    var i = 0;
    function next() {
      if (i >= H264.length) return Promise.resolve(null);
      var cfg = { codec: H264[i++], width: w, height: h, bitrate: 10000000, framerate: fps, avc: { format: "annexb" } };
      return VideoEncoder.isConfigSupported(cfg).then(function (r) { return r && r.supported ? cfg : next(); }, next);
    }
    return next();
  }
  function film(o) {
    var w = o.width || 1920, h = o.height || 1080, fps = o.fps || 30, n = Math.max(1, Math.round((o.secs || 1) * fps));
    var canvas = document.createElement("canvas"), c;
    canvas.width = w; canvas.height = h;
    c = canvas.getContext("2d");
    function paint(i) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, w, h);
      o.frame(c, i / fps, i);
    }
    function told(i) { if (o.onProgress) { try { o.onProgress(i, n); } catch (e) {} } }
    function done(parts, type, format) { return { blob: new Blob(parts, { type: type }), format: format, frames: n, secs: n / fps }; }
    // H.264: Annex B (start codes, its settings again at every key frame - a stream ffmpeg reads as it is)
    function h264(cfg) {
      var parts = [], failed = null, wake = null, enc;
      function rouse() { if (wake) { var f = wake; wake = null; f(); } }
      enc = new VideoEncoder({
        output: function (chunk) { var b = new Uint8Array(chunk.byteLength); chunk.copyTo(b); parts.push(b); rouse(); },
        error: function (e) { failed = e || new Error("the video encoder stopped"); rouse(); }
      });
      enc.ondequeue = rouse;
      enc.configure(cfg);
      // (the encoder's queue kept short - the frames are big - and a breath after each frame: the page's
      // progress bar, its other work - the recording page's own, should it be recording)
      function room(i) {
        if (failed) return Promise.reject(failed);
        if (enc.encodeQueueSize > 3) return new Promise(function (resolve) { wake = resolve; }).then(function () { return room(i); });
        return breath();
      }
      function step(i) {
        if (failed) return Promise.reject(failed);
        if (i >= n) return enc.flush().then(function () { enc.close(); if (failed) throw failed; return done(parts, "video/h264", "h264"); });
        paint(i);
        var vf = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        try { enc.encode(vf, { keyFrame: i % (fps * 2) === 0 }); } finally { vf.close(); }
        told(i + 1);
        return room(i).then(function () { return step(i + 1); });
      }
      return step(0).catch(function (e) { try { enc.close(); } catch (x) {} throw e; });
    }
    function jpegs() {
      var parts = [];
      function step(i) {
        if (i >= n) return Promise.resolve(done(parts, "video/x-motion-jpeg", "mjpeg"));
        paint(i);
        return new Promise(function (resolve, reject) {
          canvas.toBlob(function (b) { if (b) resolve(b); else reject(new Error("the picture couldn't be made")); }, "image/jpeg", 0.9);
        }).then(function (b) { parts.push(b); told(i + 1); return step(i + 1); });
      }
      return step(0);
    }
    // (an encoder that gives up on the way - none on this computer after all: the pictures instead)
    return (o.jpeg ? Promise.resolve(null) : h264Config(w, h, fps)).then(function (cfg) { return cfg ? h264(cfg).catch(function () { return jpegs(); }) : jpegs(); });
  }

  // ---- the controls ----
  var STYLE_ID = "pmc-night-play-style";
  var CSS = [
    ".pmc-np{display:block;margin-top:8px;color:var(--text,#f6efe9)}",
    ".pmc-np-video{border-radius:var(--radius,14px);overflow:hidden;border:1px solid #4a1e1e;background:#140707;margin-bottom:8px}.pmc-np-video canvas{display:block;width:100%;height:auto}",
    ".pmc-np-video[hidden],.pmc-np-export[hidden],.pmc-np-export [hidden]{display:none}",
    ".pmc-np-cap{margin:0 0 8px;min-height:1.4em;font-weight:800;font-size:1.08rem;line-height:1.35;color:var(--text,#f6efe9);font-variant-numeric:tabular-nums}",
    ".pmc-np-cap span{display:inline-block;color:var(--accent,#e8b923)}.pmc-np-cap.pmc-np-rest{font-weight:600;font-size:.9rem;color:var(--text-dim,#c9a2a2)}",
    ".pmc-np-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}",
    ".pmc-np-btn{font:inherit;font-weight:800;min-height:44px;min-width:44px;padding:0 12px;border-radius:12px;border:1px solid var(--border,#4a1e1e);background:var(--bg-card,#2e1414);color:var(--text,#f6efe9);cursor:pointer;box-shadow:none;white-space:nowrap}",
    ".pmc-np-btn:disabled{opacity:.45;cursor:default}",
    ".pmc-np-play,.pmc-np-save{background:var(--accent,#e8b923);border-color:var(--accent,#e8b923);color:var(--on-accent,#241a00)}.pmc-np-play{min-width:112px}",
    ".pmc-np-track{position:relative;flex:1 1 160px;min-width:140px;height:44px;cursor:pointer;touch-action:none}",
    ".pmc-np-track::before{content:\"\";position:absolute;left:0;right:0;top:18px;height:8px;border-radius:4px;background:var(--bg-card,#2e1414);border:1px solid var(--border,#4a1e1e)}",
    ".pmc-np-ticks{position:absolute;inset:0;pointer-events:none}.pmc-np-ticks i{position:absolute;top:13px;width:2px;height:18px;margin-left:-1px;border-radius:1px;background:var(--text-dim,#c9a2a2);opacity:.55}",
    ".pmc-np-fill{position:absolute;left:0;top:18px;height:8px;border-radius:4px;background:var(--accent,#e8b923);pointer-events:none}",
    ".pmc-np-knob{position:absolute;top:12px;width:20px;height:20px;margin-left:-10px;border-radius:50%;background:var(--accent,#e8b923);border:3px solid var(--bg-panel,#241010);box-shadow:0 1px 6px rgba(0,0,0,.45);pointer-events:none}",
    ".pmc-np-busy{opacity:.6;pointer-events:none}",
    ".pmc-np-time{font-weight:800;font-variant-numeric:tabular-nums;color:var(--text-dim,#c9a2a2);min-width:84px;text-align:center}",
    ".pmc-np-speeds{display:inline-flex}.pmc-np-speed{border-radius:0;min-width:46px;margin-left:-1px}",
    ".pmc-np-speed:first-child{border-radius:12px 0 0 12px;margin-left:0}.pmc-np-speed:last-child{border-radius:0 12px 12px 0}",
    ".pmc-np-speed.pmc-np-on{background:var(--accent,#e8b923);border-color:var(--accent,#e8b923);color:var(--on-accent,#241a00)}",
    ".pmc-np-sound{font-size:1.15rem;padding:0 8px}",
    ".pmc-np-btn:focus-visible,.pmc-np-track:focus-visible{outline:3px solid var(--accent,#e8b923);outline-offset:2px}",
    ".pmc-np-export{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:10px;padding:10px 12px;border-radius:12px;border:1px solid var(--border,#4a1e1e);background:var(--bg-card,#2e1414)}",
    ".pmc-np-x-busy,.pmc-np-x-done{border-color:var(--accent,#e8b923)}",
    ".pmc-np-prog{flex:1 1 100%;height:10px;border-radius:5px;overflow:hidden;background:var(--bg-panel,#241010);border:1px solid var(--border,#4a1e1e)}.pmc-np-prog i{display:block;height:100%;width:0;background:var(--accent,#e8b923)}",
    ".pmc-np-msg{flex:1 1 220px;font-weight:700}",
    // (the chips of the views, while it plays: who plays the match on show, who just won it, a Rating going up or down)
    ".pmc-np-now{outline:2px solid var(--text,#f6efe9);outline-offset:1px}.pmc-np-won{outline:2px solid #e8b923;outline-offset:1px;box-shadow:0 0 14px rgba(232,185,35,.6)}",
    ".pmc-np-up{color:#3fbf6b}.pmc-np-down{color:#f0605d}",
    "@media (max-width:560px){.pmc-np-track{flex:1 1 100%;order:9}.pmc-np-save{flex:1 1 100%;order:10}}"
  ].join("\n");
  function el(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
  function btn(cls, parent) { var b = el("button", "pmc-np-btn" + (cls ? " " + cls : ""), parent); b.type = "button"; return b; }

  function mount(host, opts) {
    opts = opts || {};
    if (!document.getElementById(STYLE_ID)) {
      var style = document.createElement("style");
      style.id = STYLE_ID; style.textContent = CSS;
      document.head.appendChild(style);
    }
    var dead = false, night = null, line = timeline(null), t = 0, rest = true, playing = false, rate = 1, raf = 0, lastNow = 0;
    var soundOn = false, soundTouched = false, job = null, lastVideo = null, shownCap = null, shownTime = "", shownUi = "", dragging = false;
    var sfx = sounds();
    function use() { words = opts; }
    function volume() { var v = typeof opts.volume === "function" ? Number(opts.volume()) : 0.8; return isFinite(v) ? c01(v) : 0.8; }
    // (soft: under the app's own sounds; 🔊 tapped on while those are off - a moderate level all the same)
    function level() { return (volume() || 0.6) * 0.7; }

    host.innerHTML = "";
    host.classList.add("pmc-np");
    var vbox = el("div", "pmc-np-video", host);
    vbox.hidden = true;
    var vcanvas = el("canvas", "", vbox), vctx = null;
    var cap = el("p", "pmc-np-cap", host);
    cap.setAttribute("aria-live", "polite");
    var bar = el("div", "pmc-np-bar", host);
    var playB = btn("pmc-np-play", bar);
    var track = el("div", "pmc-np-track", bar);
    track.tabIndex = 0;
    track.setAttribute("role", "slider");
    track.setAttribute("aria-valuemin", "0");
    var ticks = el("div", "pmc-np-ticks", track), fillEl = el("div", "pmc-np-fill", track), knob = el("div", "pmc-np-knob", track);
    var timeEl = el("span", "pmc-np-time", bar);
    var speeds = el("span", "pmc-np-speeds", bar);
    speeds.setAttribute("role", "group");
    var speedBtns = [1, 2, 4].map(function (n) {
      var b = btn("pmc-np-speed", speeds);
      b.textContent = n + "×";
      b.addEventListener("click", function () { setSpeed(n); });
      return { n: n, b: b };
    });
    var soundB = btn("pmc-np-sound", bar);
    var saveB = btn("pmc-np-save", bar);
    var xbox = el("div", "pmc-np-export", host);
    xbox.hidden = true;
    xbox.setAttribute("role", "status");
    var xprog = el("div", "pmc-np-prog", xbox), xfill = el("i", "", xprog);
    var xmsg = el("span", "pmc-np-msg", xbox);
    var xbtn = btn("pmc-np-xbtn", xbox);

    function renderChrome() {
      use();
      track.setAttribute("aria-label", T("nightPlay.timeline"));
      speeds.setAttribute("aria-label", T("nightPlay.speedAria"));
      saveB.textContent = T("nightPlay.saveVideo");
      ticks.innerHTML = "";
      for (var k = 0; k < line.n; k++) el("i", "", ticks).style.left = (100 * line.at(k) / line.total) + "%";
      shownCap = null; shownTime = ""; shownUi = "";
      updateUI();
    }
    function updateUI() {
      var total = line.total, pct = total ? 100 * t / total : 0;
      fillEl.style.width = pct + "%";
      knob.style.left = pct + "%";
      var tt = mmss(t) + " / " + mmss(total);
      if (tt !== shownTime) {
        shownTime = tt;
        timeEl.textContent = tt;
        track.setAttribute("aria-valuemax", String(Math.round(total)));
        track.setAttribute("aria-valuenow", String(Math.round(t)));
        track.setAttribute("aria-valuetext", tt);
      }
      // (the buttons: only when something about them changed - this runs every frame)
      var busy = !!job, ui = [playing, soundOn, rate, busy, !!night].join();
      if (ui !== shownUi) {
        shownUi = ui;
        playB.textContent = playing ? T("nightPlay.pause") : T("nightPlay.play");
        playB.title = playing ? T("nightPlay.pause") : T("nightPlay.playAria");
        soundB.textContent = soundOn ? "🔊" : "🔇";
        var sl = soundOn ? T("nightPlay.soundOn") : T("nightPlay.soundOff");
        soundB.setAttribute("aria-label", sl); soundB.title = sl;
        soundB.setAttribute("aria-pressed", soundOn ? "true" : "false");
        speedBtns.forEach(function (s) { s.b.classList.toggle("pmc-np-on", s.n === rate); s.b.setAttribute("aria-pressed", s.n === rate ? "true" : "false"); });
        [playB, saveB].concat(speedBtns.map(function (s) { return s.b; })).forEach(function (b) { b.disabled = busy || !night; });
        track.classList.toggle("pmc-np-busy", busy);
      }
      // the caption: the match on show (its winners once the result is in), or what ▶ does
      var c = rest || !night ? null : caption(night, line.p(t)), key = rest ? "rest" : c ? c.text + "|" + c.won : "";
      if (key !== shownCap) {
        shownCap = key;
        cap.className = "pmc-np-cap" + (rest ? " pmc-np-rest" : "");
        cap.textContent = rest ? T("nightPlay.hint") : c ? c.text : "";
        if (c && c.won) { cap.appendChild(document.createTextNode(" · ")); el("span", "", cap).textContent = c.won; }
      }
      if (job) {
        var p = Math.round(100 * Math.min(1, t / Math.max(0.001, total)));
        xfill.style.width = p + "%";
        xmsg.textContent = T("nightPlay.recording", { pct: p }) + " " + T("nightPlay.keepOnScreen");
      }
    }
    function say(kind, message, button) {
      xbox.hidden = false;
      xbox.className = "pmc-np-export pmc-np-x-" + kind;
      xprog.hidden = kind !== "busy";
      xmsg.textContent = message;
      xbtn.hidden = !button;
      if (button) xbtn.textContent = button;
    }

    // ---- a frame: the view (or the video's), then the controls ----
    function progress() { return rest || !night ? null : line.p(t); }
    function render() {
      if (dead) return;
      use();
      var p = progress();
      if (job && vctx) drawVideoFrame(p);
      if (opts.frame) opts.frame(p, !job);
      use();
      updateUI();
    }
    function drawVideoFrame(p) {
      drawFrame(vctx, night, p, opts.picture, { fam: getComputedStyle(host).fontFamily || "sans-serif", words: opts });
    }
    function kick() { if (!raf && !dead) { lastNow = 0; raf = requestAnimationFrame(frame); } }
    function fireCues(a, b) {
      if (b <= a || b - a > 0.6) return; // (a jump plays nothing)
      line.cues.forEach(function (q) { if (q.t > a && q.t <= b) sfx.play(q.s, q.v); });
    }
    function frame(now) {
      raf = 0;
      if (dead) return;
      var dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
      lastNow = now;
      if (playing && night) {
        // (out of sight - a folded panel - it stops; a video being made goes on)
        if (!job && !(host.clientWidth > 0)) { playing = false; render(); return; }
        var t1 = Math.min(line.total, t + dt * rate);
        fireCues(t, t1);
        t = t1;
        if (t >= line.total) {
          rest = true;
          if (!job) playing = false;
          // (the video holds the whole picture a moment before it stops)
          else if (!job.endAt) job.endAt = now + 900;
          else if (now >= job.endAt) stopVideo(false);
        }
      }
      render();
      if (playing) raf = requestAnimationFrame(frame);
    }

    // ---- playing ----
    function play() {
      if (!night || job) return;
      use();
      sfx.ensure(); // (in the tap: a browser lets sound start only from one)
      if (!soundTouched) soundOn = volume() > 0;
      sfx.level(level); sfx.speaker(soundOn);
      if (rest) t = 0;
      rest = false;
      playing = true;
      if (opts.onPlay) opts.onPlay();
      kick();
      render();
    }
    function pause() {
      if (job || !playing) return;
      playing = false;
      render();
    }
    function toggle() { if (playing) pause(); else play(); }
    // (the end is the whole picture, at rest)
    function seek(x) {
      if (!night || job) return;
      t = clamp(+x || 0, 0, line.total);
      rest = t >= line.total;
      if (rest) playing = false;
      render();
    }
    function setSpeed(n) {
      if (job) return;
      rate = n === 2 || n === 4 ? n : 1;
      updateUI();
    }
    function setSound(on) {
      soundTouched = true;
      soundOn = !!on;
      if (soundOn) sfx.ensure();
      sfx.level(level); sfx.speaker(soundOn);
      updateUI();
    }
    // a match's scene before / after now (← →) - zoomed in, who plays it up - the end last
    function stepTo(dir) {
      if (!night || job) return;
      var marks = [], k;
      for (k = 0; k <= line.n; k++) marks.push(k < line.n ? line.at(k + U[1]) : line.total);
      if (dir > 0) { for (k = 0; k < marks.length; k++) if (marks[k] > t + 0.05) return seek(marks[k]); seek(line.total); }
      else { for (k = marks.length - 1; k >= 0; k--) if (marks[k] < t - 0.05) return seek(marks[k]); seek(0); }
    }

    // ---- 🎞️ the video ----
    function recorderMissing() { return typeof MediaRecorder === "undefined" || !vcanvas.captureStream; }
    function showStage(on) {
      if (opts.stage) opts.stage.style.display = on ? "" : "none";
      vbox.hidden = on;
    }
    function saveVideo() {
      use();
      if (!night || job) return;
      if (recorderMissing()) { say("msg", T("nightPlay.noRecorder")); return; }
      sfx.ensure(); // (in the tap)
      sfx.level(level); sfx.speaker(soundOn);
      // what's on screen is what's recorded: the frame in place of the view, from the start
      vcanvas.width = VIDEO_W; vcanvas.height = VIDEO_H;
      vctx = vcanvas.getContext("2d");
      showStage(false);
      playing = false; rest = false; t = 0;
      job = { cancelled: false, endAt: 0, audio: false, sounds: sfx.count() };
      render();
      var type = videoType(), stream = null, rec = null, audio = null;
      try {
        stream = vcanvas.captureStream(30);
        audio = sfx.record();
        if (audio) audio.getAudioTracks().forEach(function (tr) { stream.addTrack(tr); });
        rec = type ? new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4000000 }) : new MediaRecorder(stream);
      } catch (e) {
        sfx.unrecord();
        if (stream) stream.getTracks().forEach(function (tr) { tr.stop(); });
        job = null; rest = true; t = 0;
        showStage(true);
        render();
        say("msg", T("nightPlay.videoFailed"));
        return;
      }
      var chunks = [], mine = job;
      mine.rec = rec; mine.stream = stream; mine.audio = !!(audio && audio.getAudioTracks().length);
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () { finish(mine, new Blob(chunks, { type: (rec.mimeType || type || "video/webm").split(";")[0] })); };
      say("busy", "", T("nightPlay.cancel"));
      rec.start(500);
      playing = true;
      kick();
    }
    function stopVideo(cancelled) {
      var j = job;
      if (!j || j.stopping) return;
      j.stopping = true;
      j.cancelled = !!cancelled;
      playing = false;
      try { j.rec.stop(); } catch (e) { finish(j, null); }
    }
    function finish(j, blob) {
      if (j.done) return;
      j.done = true;
      sfx.unrecord();
      if (j.stream) j.stream.getTracks().forEach(function (tr) { tr.stop(); });
      job = null; playing = false; rest = true; t = line.total;
      if (dead) return;
      use();
      showStage(true);
      render();
      if (opts.afterVideo) opts.afterVideo();
      use();
      if (j.cancelled) { say("msg", T("nightPlay.cancelled")); return; }
      if (!blob || !blob.size) { say("msg", T("nightPlay.videoFailed")); return; }
      var ext = /mp4/.test(blob.type) ? ".mp4" : ".webm";
      lastVideo = { blob: blob, name: opts.fileName ? opts.fileName(ext) : "pool-master-counter-night" + ext, audio: j.audio, sounds: sfx.count() - j.sounds };
      say("done", T("nightPlay.videoReady", { size: (blob.size / 1048576).toFixed(1) + " MB" }), T("nightPlay.saveAgain"));
      hand();
    }
    function hand() {
      if (!lastVideo) return;
      if (opts.onSaveVideo) { opts.onSaveVideo(lastVideo.blob, lastVideo.name); return; }
      var a = document.createElement("a"), url = URL.createObjectURL(lastVideo.blob);
      a.href = url; a.download = lastVideo.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
    xbtn.addEventListener("click", function () {
      if (job) stopVideo(true);
      else hand(); // (📤 again, from a tap: a share sheet opens from one)
    });

    // ---- taps, keys ----
    playB.addEventListener("click", toggle);
    soundB.addEventListener("click", function () { setSound(!soundOn); });
    saveB.addEventListener("click", saveVideo);
    function seekAt(e) {
      var r = track.getBoundingClientRect();
      if (r.width) seek(line.total * c01((e.clientX - r.left) / r.width));
    }
    function onTrackDown(e) {
      if (job || !night) return;
      dragging = true;
      if (track.setPointerCapture) { try { track.setPointerCapture(e.pointerId); } catch (x) {} }
      seekAt(e);
    }
    function onTrackMove(e) { if (dragging) seekAt(e); }
    function onTrackUp() { dragging = false; }
    track.addEventListener("pointerdown", onTrackDown);
    track.addEventListener("pointermove", onTrackMove);
    track.addEventListener("pointerup", onTrackUp);
    track.addEventListener("pointercancel", onTrackUp);
    track.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") stepTo(1);
      else if (e.key === "ArrowLeft") stepTo(-1);
      else if (e.key === "Home") seek(0);
      else if (e.key === "End") seek(line.total);
      else if (e.key === " " || e.key === "Spacebar" || e.key === "Enter") toggle();
      else return;
      e.preventDefault();
    });

    // a new night: at rest, the whole picture
    function reset() {
      if (job) return;
      night = typeof opts.night === "function" ? opts.night() : null;
      if (night && !(night.matches && night.matches.length)) night = null;
      line = timeline(night);
      playing = false; rest = true; t = 0;
      renderChrome();
      render();
    }
    reset();

    return {
      reset: reset,
      refresh: function () { renderChrome(); render(); },
      play: play,
      pause: pause,
      toggle: toggle,
      seek: seek,
      timeAt: function (p) { return line.at(p); },
      speed: setSpeed,
      sound: setSound,
      saveVideo: saveVideo,
      cancelVideo: function () { stopVideo(true); },
      progress: progress,
      exporting: function () { return !!job; },
      destroy: function () {
        dead = true;
        if (raf) cancelAnimationFrame(raf);
        if (job) { job.cancelled = true; try { job.rec.stop(); } catch (e) {} }
        showStage(true);
        host.innerHTML = "";
        host.classList.remove("pmc-np");
      },
      state: function () {
        return {
          t: t, total: line.total, p: progress(), rest: rest, playing: playing, speed: rate, sound: soundOn, audio: sfx.state(), sounds: sfx.count(),
          caption: cap.textContent, exporting: !!job, progress: job ? t / Math.max(0.001, line.total) : 0, recorder: !recorderMissing(),
          video: lastVideo ? { name: lastVideo.name, size: lastVideo.blob.size, type: lastVideo.blob.type, audio: lastVideo.audio, sounds: lastVideo.sounds } : null,
          videoSize: job ? [vcanvas.width, vcanvas.height] : null,
          scenes: line.scenes.map(function (sc) { return { t: sc.t, d: sc.d.slice(), end: sc.end }; })
        };
      }
    };
  }

  window.PMCNightPlay = { mount: mount, phase: phase, tally: tally, card: card, standings: standings, caption: caption, WIN_AT: WIN_AT, U: U,
    scene: scene, drawFrame: drawFrame, film: film, VIDEO_W: VIDEO_W, VIDEO_H: VIDEO_H };
})();
