// js/night-play.js
// ▶ Play, in 🧊 The night in 3D (2026-12-04, the user: "the 3 d animation is
// not really what we need ... what we need is the actual visualisations to be
// drawn progressively and animated"): 🗺️ Map (js/night-map.js) and 🧵 The
// whole night (js/night-braid.js) draw themselves in time order - each
// match's ball or block coming in, the players' paths running into it, its
// winners marked, the Ratings moving on the chips - at reading pace, the view
// zoomed in on the match on show (the same day: "the 3d animation is going
// too fast we need time to read who is playing").
// Game by game (2026-12-05, the user: "the 3d animation should show every
// game, not only when a player is switching. also it should show the game
// number ... in a rack game there is no need to show 0-0 we need to see 0 of
// 5 1 of 5 if it is a no race to, we just keep score of the single wins
// without showing the "of" part ... the animation should not show who wins
// before we see the winning shot", then: "we need to see the players being
// matched, the game starts, then there is a winner, the winning moment should
// be obvious, and we need to read "Luc Win!" then we need to read "Bob sits,
// Bill is now playing Luc" then the match, then the win and so on"). A match
// (the same sides at the same game, one game after the other -
// js/lib/night-timeline.js) is still a scene of its own - the view zooms in
// on it, and back out once it's over - and in it every game is a step:
// 1. who plays (MATCHED, 3 s), once for the pairing: "Luc  v  Bob" for the
//    night's first, then what changed - "Bob sits, Bill is now playing Luc"
//    (who sat down, who came in, whom they play; "Now playing: Bill v Ann"
//    when nobody stays). The same players again (another game, a new race):
//    straight on to its first game. With teams (TEAM_MATCHED, 9 s - the
//    user, 2026-12-05: "the arrows ... need to be drawn separately. the
//    winning team first, then the second team. we need this to go slower,
//    human brain is slow to interprete graphic signs that are new", then "so
//    we need the animation to go in steps, first team players meet in the
//    meeting node, first the winning team, then the new team. an animaiton
//    of the meeting node would be nice, then the nodes draw their arrow to
//    the play ball"): the rings change first, then one team at a time - the
//    one that stays on first (js/night-map.js) - its players' lines meeting
//    at its join ball, the ball popping in with a pulse, then drawing its
//    line to the game's ball, an arrow on its tip;
// 2. the game starts (START 2 s, a click): "Game 2" (counted in the match:
//    Luc v Bob twice at 9-Ball, Game 1 then Game 2) and the score so far - a
//    race's own count, "Luc 1 of 7 · Bob 0 of 7" (never "0 – 0"), or the
//    games each has won, "Luc 1 · Bob 0"; then a moment of its play (PLAY
//    1.2 s, a bar filling) - nobody has won yet;
// 3. its winner (WIN 2.5 s, two bells): a gold flash over the picture and
//    rays out from the card, "Luc wins!" big in gold ("Luc & Jo win!", "Luc
//    wins the race to 7!", "Luc wins 8–6!" - a game for points), their score
//    stepping up, the Ratings moving to what that game made them;
// then the next game ("Game 3"), or - the match over, its last game's winners
// its winners - the zoom back out and the next pairing: some 5.7 s a game at
// 1× (2× and 4× for a long race). What the two views share is here:
// - the time: a short start, a scene per match, a pause on the end; within a
//   scene the same moments for both (phase): the zoom in as the paths grow
//   and the match pops in, its players joining their sides, its games one by
//   one (tally: the score as they go, the winners of the last one), its
//   winners marked as its last game is won, a glow fading, the zoom back out;
// - the card over the close-up (card): the game ("9-Ball · Race to 7"), the
//   step's own words big (who plays, "Game 2", "Luc wins!"), the score in
//   words, the Ratings of who plays;
// - the night so far (standings: each player's Rating, games played and won,
//   game by game) and the caption under the picture ("Game 2 · 9-Ball · 9:41
//   PM · Luc v Bob" - that game's own time, when it was won - then "🏆 Luc
//   wins!");
// - the controls under it: ▶ / ⏸, a timeline to tap or drag (a tick per game,
//   as far apart as its step is long; ← → go from game to game), 1× 2× 4×,
//   🔊 / 🔇, 🎞️ Save as video;
// - soft sounds made on the spot (Web Audio, no files): a tock as a match
//   comes in (its pitch walking up a scale), a click as each of its games
//   starts, two bell notes for each game's winners (three for a race won), a
//   chord when the whole picture is there. Off until ▶ is tapped (a
//   browser's rule), then at the app's volume (☰ Menu › Sounds); 🔇 any time;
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
//     caption, exporting, progress, recorder, video, scenes, marks } (tests;
//     scenes: each match's { t, d: its five parts' lengths, end }; marks:
//     where ← → go - { t, k, g (-1: who plays), win (that game won, in s) }).
// PMCNightPlay.phase(p, k), .tally(match, q), .card(ctx, night, p, rect, o),
// .standings(night, p), .caption(night, p), .step(night, p), .game(night, k,
// g): what the views draw from.
// 🎞 One video's 3D scenes (js/cue-viewer.js - a view mounted out of sight,
// its picture() lent): .scene(night, k, game, prev) - a game's scene up to its
// play (who plays when they changed since the scene before - of match prev,
// -1: none - then the game starting), as p by the second; .drawFrame(ctx,
// night, p, picture, { scale, fam, words, scene }) - the video's frame, any
// size; .film({ width, height, fps, secs, frame(ctx, s, i), onProgress, jpeg
// }) - drawn frame by frame and encoded (H.264, else JPEG pictures) -> Promise
// of { blob, format, frames, secs }.
// Words: every one through T (keys nightPlay.*) - the app's when given, else
// the English below (the same keys as languages/english.json).
(function () {
  "use strict";

  var STR = {
    "nightPlay.play": "▶ Play",
    "nightPlay.pause": "⏸ Pause",
    "nightPlay.playAria": "Play the night, game by game",
    "nightPlay.hint": "▶ Play shows the night game by game, as it happened.",
    "nightPlay.timeline": "Timeline",
    "nightPlay.speedAria": "Speed",
    "nightPlay.soundOn": "Sound on",
    "nightPlay.soundOff": "Sound off",
    "nightPlay.caption": "Game {{n}} · {{game}} · {{time}} · {{versus}}",
    "nightPlay.versus": "{{a}} v {{b}}",
    "nightPlay.cardTitleRace": "{{game}} · Race to {{n}}",
    "nightPlay.gameNo": "Game {{n}}",
    "nightPlay.of": "{{n}} of {{race}}",
    "nightPlay.wins": "{{names}} wins!",
    "nightPlay.winsMany": "{{names}} win!",
    "nightPlay.winsRace": "{{names}} wins the race to {{n}}!",
    "nightPlay.winsRaceMany": "{{names}} win the race to {{n}}!",
    "nightPlay.winsPoints": "{{names}} wins {{score}}!",
    "nightPlay.winsPointsMany": "{{names}} win {{score}}!",
    "nightPlay.sits": "{{names}} sits",
    "nightPlay.sitsMany": "{{names}} sit",
    "nightPlay.nowPlays": "{{names}} is now playing {{others}}",
    "nightPlay.nowPlaysMany": "{{names}} are now playing {{others}}",
    "nightPlay.nowPlaying": "Now playing: {{versus}}",
    "nightPlay.change": "{{sits}}, {{plays}}",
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
  // starts): the view zooms in on the match (ZOOM_IN), who plays it is up (MATCHED - no time at all when
  // the same players played the match before), its games one after the other (each START, PLAY, then
  // WIN - all but the last), its last game's winners (WIN: the match's result comes with them), the view
  // zooms back out (ZOOM_OUT).
  var INTRO = 0.8, OUTRO = 1.6, ZOOM_IN = 1.2, MATCHED = 3, TEAM_MATCHED = 9, START = 2, PLAY = 1.2, WIN = 2.5, ZOOM_OUT = 1, ROUND = START + PLAY + WIN;
  var U = [0, 0.08, 0.2, 0.84, 0.95, 1], WIN_AT = U[3];
  function gamesOf(m) { return m.racks && m.racks.length ? m.racks.length : 1; }
  // (a match with a team in it - two players or more a side: its who plays is longer, the teams coming in one at a time)
  function teamed(m) { return m.sides.some(function (s) { return s.players.length > 1; }); }
  function matchedLen(m) { return teamed(m) ? TEAM_MATCHED : MATCHED; }
  // its games' part, in s: each game's start and play, the win of all but the last (that one's is part 3)
  function playLen(m) { var G = gamesOf(m); return G * (START + PLAY) + (G - 1) * WIN; }
  // where in its games' part (0 to 1) game i starts, its play begins, it is won (the last one: at 1)
  function startAt(m, i) { return i * ROUND / playLen(m); }
  function playAt(m, i) { return (i * ROUND + START) / playLen(m); }
  function tickAt(m, i) { return Math.min(1, (i * ROUND + START + PLAY) / playLen(m)); }
  // two matches' sides, the very same players on the very same sides (in any order)
  function sidesKey(sides) {
    return sides.filter(function (s) { return s.players.length; }).map(function (s) { return s.players.slice().sort().join("+"); }).sort().join(" v ");
  }
  function sameSides(a, b) { return sidesKey(a) === sidesKey(b); }
  // the same players as the match before (another game of theirs, a new race): who plays isn't said again
  function samePairing(night, k) { return k > 0 && sameSides(night.matches[k - 1].sides, night.matches[k].sides); }
  function timeline(night) {
    var ms = night && night.matches ? night.matches : [], n = ms.length, scenes = [], cues = [], marks = [], t = INTRO, k, i;
    for (k = 0; k < n; k++) {
      var sc = { t: t, d: [ZOOM_IN, samePairing(night, k) ? 0 : matchedLen(ms[k]), playLen(ms[k]), WIN, ZOOM_OUT], at: [] };
      for (i = 0; i < 5; i++) { sc.at.push(t); t += sc.d[i]; }
      sc.end = t;
      scenes.push(sc);
    }
    var end = t;
    // the time -> p, and back (piece by piece: each part of a scene at its own pace; a part of no time - who
    // plays, the same players again - passed over)
    function pOf(x) {
      if (!n) return 0;
      if (x < INTRO) return -1 + x / INTRO;
      if (x >= end) return n + 0.6 * (x - end) / OUTRO;
      for (k = 0; k < n - 1 && x >= scenes[k].end; k++);
      var s = scenes[k];
      for (i = 4; i > 0 && x < s.at[i]; i--);
      return k + U[i] + (U[i + 1] - U[i]) * (s.d[i] ? c01((x - s.at[i]) / s.d[i]) : 1);
    }
    function atP(q) {
      if (!n) return 0;
      if (q < 0) return INTRO * c01(q + 1);
      if (q >= n) return end + OUTRO * (q - n) / 0.6;
      var kk = Math.floor(q), u = q - kk, s = scenes[kk], j;
      for (j = 4; j > 0 && u < U[j]; j--);
      return s.at[j] + s.d[j] * (u - U[j]) / (U[j + 1] - U[j]);
    }
    function inPlay(kk, q) { return atP(kk + U[2] + (U[3] - U[2]) * q); }
    for (k = 0; k < n; k++) {
      // (where ← → go and the timeline's ticks are: who plays, then each game as it starts)
      if (scenes[k].d[1]) marks.push({ t: atP(k + U[1]), k: k, g: -1, win: null });
      cues.push({ t: atP(k + U[1] * 0.55), s: "appear", v: k });
      for (i = 0; i < gamesOf(ms[k]); i++) {
        var gi = gameInfo(night, k, i), won = inPlay(k, tickAt(ms[k], i));
        marks.push({ t: inPlay(k, startAt(ms[k], i)), k: k, g: i, win: won });
        cues.push({ t: inPlay(k, startAt(ms[k], i)) + 0.06, s: "game", v: i });
        cues.push({ t: won, s: gi.winner < 0 ? "level" : gi.wonRace ? "race" : "win", v: i });
      }
    }
    if (n) cues.push({ t: end + 0.15, s: "done", v: 0 });
    return { n: n, scenes: scenes, marks: marks, total: n ? end + OUTRO : 0, cues: cues, p: pOf, at: atP };
  }
  // 🎞 One video's 3D scene before game g of match k (js/cue-viewer.js - 2026-12-04, the user: "insert the
  // 3d representation in between the winning shots so the final result would show the 3d timeline when
  // players are matched, they start the play, then we see the real winning shot, then the score card";
  // then, asked whether every winning shot should have one: "every one"; 2026-12-05, every game a step of
  // its own and "the animation should not show who wins before we see the winning shot"): that game as ▶
  // plays it, up to its play - never its winner, no gold, no score stepping up, no Rating moving: the real
  // shot and its score card say who won. prev: the match the scene before it was of (-1: none - the
  // video's first, or another night's). Its players changed since (or nothing before): the view zooming in
  // on the match from the whole night (ZOOM_IN), who plays - "Luc  v  Bob", or what changed since that
  // scene, "Bob sits, Bill is now playing Luc" (MATCHED; TEAM_MATCHED with teams) - then "Game 2" and the
  // score so far (START) and a moment of its play (PLAY): 7.4 s (13.4 s with teams). The same players as the scene before (the next game, a game of theirs
  // at something else): no zoom, nothing said again - the close-up, "Game 3" and the score so far, its play:
  // 3.2 s. -> { secs, p(s) (the moment s seconds in, as p), again (the short one), k, g, prev, matched (who
  // plays shown), game (gameInfo: its number, the score so far...) }
  function scene(night, k, g, prev) {
    var m = night.matches[k], G = gamesOf(m);
    g = clamp(Math.floor(g) || 0, 0, G - 1);
    if (typeof prev === "boolean") prev = prev ? k : -1; // (an older caller: again, the same match)
    prev = typeof prev === "number" && prev >= 0 && prev < night.matches.length ? Math.floor(prev) : -1;
    var again = prev >= 0 && sameSides(night.matches[prev].sides, m.sides), ml = matchedLen(m), lead = again ? 0 : ZOOM_IN + ml;
    // (from the game's start to its play, then on to just before it's won - the bar not quite full)
    var q0 = startAt(m, g) + 1e-6, q1 = playAt(m, g), q2 = q1 + (tickAt(m, g) - q1) * 0.97;
    function p(s) {
      if (!again && s < ZOOM_IN) return k + Math.max(1e-4, U[1] * c01(s / ZOOM_IN));
      if (!again && s < lead) return k + U[1] + (U[2] - U[1]) * (s - ZOOM_IN) / ml;
      var x = s - lead, q = x < START ? q0 + (q1 - q0) * c01(x / START) : q1 + (q2 - q1) * c01((x - START) / PLAY);
      return k + U[2] + (U[3] - U[2]) * q;
    }
    return { secs: lead + START + PLAY, p: p, again: again, k: k, g: g, prev: prev, matched: !again, game: gameInfo(night, k, g) };
  }
  // (while a scene's frame is drawn - drawFrame - which match it is and which before it: who plays is said
  // from that one, not the match before it in the night)
  var inScene = null;
  // A scene's moments, each 0 to 1 (u: how far through the scene): zoom (in, held, back out), the paths
  // growing into the match (grow), it popping in (pop), its players joining their sides (join), the card
  // (fading in as the zoom ends, out as it goes back), its games (play: 0 to 1 through them), its winners
  // marked at WIN_AT - its last game won (win) - and a glow spreading and fading after (after). With teams,
  // through who plays: the rings changing to the new teams (ring), then each team coming in (ins: the
  // first one's, then the other's - its players' lines meeting, line, its join ball popping in, node, and
  // its line drawn to the game's ball, an arrow on its tip, arrow); who: how far through who plays.
  function part(u, i) { return c01((u - U[i]) / (U[i + 1] - U[i])); }
  function phase(p, k) {
    var u = c01(p - k), a = part(u, 0), b = part(u, 1), d = part(u, 3), e = part(u, 4);
    return { u: u, on: p > k, now: p > k && p < k + 1, zoom: u < U[4] ? ease(a) : 1 - ease(e),
      grow: ease(at(a, 0.05, 0.8)), pop: at(a, 0.5, 0.5), join: ease(at(b, 0, 0.22)), card: ease(at(a, 0.7, 0.3)) * (1 - ease(at(e, 0, 0.55))),
      play: part(u, 2), win: easeOut(at(d, 0, 0.14)), after: at(d, 0, 0.6), ring: at(b, 0, 0.18), who: b,
      ins: [0.18, 0.58].map(function (t0) { return { line: ease(at(b, t0, 0.14)), node: at(b, t0 + 0.14, 0.1), arrow: ease(at(b, t0 + 0.24, 0.13)) }; }) };
  }
  // The step of match k on show at phase P: who plays (kind "matched") or one of its games (kind "game", g
  // from 0, sub "start" | "play" | "win"), s: how far through it (0 to 1).
  function showsPairing(night, k) { return inScene && inScene.k === k ? inScene.matched : !samePairing(night, k); }
  function stepOf(night, k, P) {
    var m = night.matches[k], G = gamesOf(m), u = P.u;
    if (u < U[2]) return showsPairing(night, k) ? { kind: "matched", g: 0, sub: "", s: part(u, 1) } : { kind: "game", g: 0, sub: "start", s: 0 };
    if (u >= U[3]) return { kind: "game", g: G - 1, sub: "win", s: part(u, 3) };
    // (a hair over: a game's start, landed on exactly, is that game's - not the end of the one before)
    var x = P.play * playLen(m), g = Math.min(G - 1, Math.floor(x / ROUND + 1e-7)), r = Math.max(0, x - g * ROUND);
    if (r < START) return { kind: "game", g: g, sub: "start", s: r / START };
    if (r < START + PLAY || g === G - 1) return { kind: "game", g: g, sub: "play", s: c01((r - START) / PLAY) };
    return { kind: "game", g: g, sub: "win", s: c01((r - START - PLAY) / WIN) };
  }
  // A match's score as its games go by (q: 0 to 1 through them): each side's games won so far - a game
  // for points, the points of the last one won (as the views' plates have them at rest) - (score), how
  // many games are won (done, of games), who won the last one (last: a side, -1 before the first) and how
  // fresh it is (fresh: 1 as it's won, to 0 through its winners' moment).
  function tally(m, q) {
    var G = gamesOf(m), wins = m.sides.map(function () { return 0; }), done = 0, last = -1, i, w;
    for (i = 0; i < G && q >= tickAt(m, i); i++) {
      w = m.racks && m.racks[i] ? m.racks[i].winner : m.winner;
      if (typeof w === "number" && w >= 0 && w < wins.length) wins[w]++;
      done++; last = typeof w === "number" ? w : -1;
    }
    var score = wins.slice();
    if (m.sides.some(function (s) { return typeof s.points === "number"; })) {
      var rk = done && m.racks ? m.racks[done - 1] : null;
      score = m.sides.map(function (s, si) { return !done ? 0 : rk && rk.points ? rk.points[si] || 0 : done === G ? s.points || 0 : wins[si]; });
    }
    return { score: score, wins: wins, done: done, games: G, last: last, fresh: done ? 1 - c01((q - tickAt(m, done - 1)) * playLen(m) / (WIN * 0.7)) : 0 };
  }

  // ---- a game in numbers ----
  function nameKey(n) { return String(n || "").replace(/\s+/g, " ").trim().toLowerCase(); }
  function playerOf(night, id) {
    for (var i = 0; i < night.players.length; i++) if (night.players[i].id === id) return night.players[i];
    return null;
  }
  function nameOf(night, id) { var pl = playerOf(night, id); return pl ? pl.short || pl.name : String(id); }
  function namesOf(night, ids) { return ids.map(function (id) { return nameOf(night, id); }).join(" & "); }
  // A side's wins in the race just after a game, as the board counted them: the teams' own count, else its
  // players' (partners: when they agree) - null when the game can't say (as js/lib/winning-shots.js reads it)
  function raceCount(night, rk, side) {
    var names = side.players.map(function (id) { var pl = playerOf(night, id); return pl ? pl.name : String(id); }), hit = null;
    if (!names.length) return null;
    if (Array.isArray(rk.raceTeams)) {
      var key = names.map(nameKey).sort().join("+");
      rk.raceTeams.forEach(function (t) { if (t && Array.isArray(t.names) && typeof t.wins === "number" && t.names.map(nameKey).sort().join("+") === key) hit = t.wins; });
      if (hit !== null) return hit;
    }
    if (!rk.raceTally || typeof rk.raceTally !== "object") return null;
    var by = {};
    Object.keys(rk.raceTally).forEach(function (n) { by[nameKey(n)] = rk.raceTally[n]; });
    var vals = names.map(function (n) { return by[nameKey(n)]; });
    if (vals.some(function (x) { return typeof x !== "number"; })) return null;
    return vals.every(function (x) { return x === vals[0]; }) ? vals[0] : null;
  }
  // Game g of match k: its number (n - counted in the match, from 1), the race it's in (race: to how many,
  // 0: none), each side's score before it and once it's won (a race: the race's own count, which can have
  // begun before the games seen here - partners with another stint, Winner Stays' one race for everyone;
  // else the games won in the match), its winners (winner: a side, -1 none), its points (by side, null: not
  // for points), whether it won the race (wonRace) and when it was won (endedAt).
  function gameInfo(night, k, g) {
    var m = night.matches[k], G = gamesOf(m), rk = m.racks && m.racks[g] ? m.racks[g] : null, i;
    var w = rk ? rk.winner : m.winner;
    if (!(typeof w === "number" && w >= 0 && w < m.sides.length)) w = -1;
    var race = rk && rk.raceTarget > 1 ? rk.raceTarget : m.raceTo > 1 ? m.raceTo : 0;
    var before = m.sides.map(function () { return 0; });
    for (i = 0; i < g && m.racks && m.racks[i]; i++) { var wi = m.racks[i].winner; if (wi >= 0 && wi < before.length) before[wi]++; }
    var after = before.slice();
    if (w >= 0) after[w]++;
    if (race && rk) {
      var told = m.sides.map(function (s) { return s.players.length ? raceCount(night, rk, s) : 0; });
      if (told.every(function (x) { return x !== null; })) { after = told; before = told.map(function (x, si) { return si === w ? Math.max(0, x - 1) : x; }); }
    }
    var pts = rk && rk.points ? rk.points : G === 1 && m.sides.some(function (s) { return typeof s.points === "number"; }) ? m.sides.map(function (s) { return s.points || 0; }) : null;
    return { n: g + 1, g: g, race: race, before: before, after: after, winner: w, points: pts,
      wonRace: !!(race && w >= 0 && ((rk && rk.wonRace) || after[w] >= race)), endedAt: rk ? rk.endedAt : m.endedAt };
  }
  // A player's Rating just after game g of match m (that game's, else - its last game - the match's), or undefined
  function rackRating(m, g, id) {
    var rk = m.racks && m.racks[g], r = rk && rk.ratings ? rk.ratings[id] : undefined;
    if (typeof r !== "number" && g === gamesOf(m) - 1 && m.ratings) r = m.ratings[id];
    return typeof r === "number" ? r : undefined;
  }
  // ...and just before game g of match k: the last one known before it, else as the day began (null: none)
  function ratingBefore(night, k, g, id) {
    var kk, gg, r;
    for (kk = k; kk >= 0; kk--) {
      var m = night.matches[kk];
      if (kk < k && !m.sides.some(function (s) { return s.players.indexOf(id) !== -1; })) continue;
      for (gg = (kk === k ? g : gamesOf(m)) - 1; gg >= 0; gg--) { r = rackRating(m, gg, id); if (r !== undefined) return r; }
    }
    var pl = playerOf(night, id);
    return pl && typeof pl.ratingBefore === "number" ? pl.ratingBefore : null;
  }
  // how far a game's Rating move has counted (0 to 1): over the start of its winners' moment
  function moveAt(m, P, g) {
    var G = gamesOf(m);
    if (g === G - 1) return P.u >= U[3] ? ease(at(part(P.u, 3), 0, 0.4)) : 0;
    return ease(at((P.play - tickAt(m, g)) * playLen(m) / WIN, 0, 0.4));
  }

  // ---- the night so far ----
  // Each player's Rating, games played and won, game by game (a Rating counts up or down to what a game
  // made it, as its winners are up); who plays the match on show (now) and who won the game on show
  // (winner, while its winners are up). moved: what the last game won on show did to their Rating.
  function standings(night, p) {
    var of = {}, k = -1;
    (night.players || []).forEach(function (pl) {
      of[pl.id] = { rating: typeof pl.ratingBefore === "number" ? pl.ratingBefore : null, change: 0, played: 0, won: 0, now: false, winner: false, moved: 0 };
    });
    (night.matches || []).forEach(function (m, i) {
      var ph = phase(p, i);
      if (!ph.on) return;
      k = i;
      var tl = tally(m, ph.play), st = ph.now ? stepOf(night, i, ph) : null, gw = st && st.kind === "game" && st.sub === "win" ? (m.racks && m.racks[st.g] ? m.racks[st.g].winner : m.winner) : -1;
      m.sides.forEach(function (s, si) {
        s.players.forEach(function (id) {
          var o = of[id], g;
          if (!o) return;
          if (ph.now) { o.now = true; o.winner = gw === si; }
          o.played += tl.done;
          o.won += tl.wins[si];
          for (g = 0; g < tl.done; g++) {
            var after = rackRating(m, g, id);
            if (after === undefined) continue;
            var from = o.rating === null ? after : o.rating, tw = g === tl.done - 1 ? moveAt(m, ph, g) : 1;
            o.rating = from + (after - from) * tw;
            if (ph.now && g === tl.done - 1) o.moved = Math.round(after - from);
          }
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

  // ---- the words ----
  // (a sentence in pieces of their own colour: [{ s, col, br (where it may go onto a second line), pop }])
  function textOf(segs) { return segs.map(function (sg) { return sg.s; }).join(""); }
  function colourOf(night, id) { var pl = playerOf(night, id); return pl && /^#[0-9a-f]{6}$/i.test(pl.color || "") ? pl.color : INK; }
  function nameSegs(night, ids) {
    var out = [];
    ids.forEach(function (id, j) { if (j) out.push({ s: " & ", col: DIM }); out.push({ s: nameOf(night, id), col: colourOf(night, id) }); });
    return out;
  }
  // the language's "v", from its "{{a}} v {{b}}"
  function versusWord() {
    var vt = T("nightPlay.versus", { a: "\u0001", b: "\u0002" }), ia = vt.indexOf("\u0001"), ib = vt.indexOf("\u0002");
    return (ia >= 0 && ib >= 0 ? vt.slice(Math.min(ia, ib) + 1, Math.max(ia, ib)) : " v ").trim() || "v";
  }
  function versusSegs(night, sides, wide) {
    var v = versusWord(), out = [];
    sides.forEach(function (s, n) { if (n) out.push({ s: wide ? "  " + v + "  " : " " + v + " ", col: DIM }); out = out.concat(nameSegs(night, s.players)); });
    return out;
  }
  // a sentence of the language's (key) with pieces in it (vars: text or pieces); br: its words between the
  // first two pieces are where it may break onto two lines
  function sentence(key, vars, br) {
    var tpl = T(key), out = [], parts = tpl.split(/\{\{(\w+)\}\}/), placed = 0, i;
    for (i = 0; i < parts.length; i++) {
      if (i % 2) {
        var v = vars[parts[i]];
        if (Array.isArray(v)) out = out.concat(v); else if (v !== undefined) out.push({ s: String(v), col: INK }); else out.push({ s: "{{" + parts[i] + "}}", col: INK });
        placed++;
      } else if (parts[i]) out.push({ s: parts[i], col: INK, br: !!br && placed === 1 });
    }
    return out;
  }
  // who sat down and who came in since the match before (in a scene: since the scene before), or who plays:
  // "Luc  v  Bob" (the night's first, or the same players), "Bob sits, Bill is now playing Luc", "Jo sits,
  // Kim & Ann are now playing Bob & Luc", "Now playing: Bill v Ann" (nobody stays, partners changed...)
  function pairedBefore(night, k) {
    if (inScene && inScene.k === k) return inScene.prev >= 0 ? night.matches[inScene.prev].sides : null;
    return k > 0 ? night.matches[k - 1].sides : null;
  }
  function pairingSegs(night, k) {
    var m = night.matches[k], from = pairedBefore(night, k), live = m.sides.filter(function (s) { return s.players.length; });
    if (!from || sameSides(from, m.sides)) return versusSegs(night, live, true);
    var before = [].concat.apply([], from.map(function (s) { return s.players; })), here = [].concat.apply([], live.map(function (s) { return s.players; }));
    var ins = here.filter(function (id) { return before.indexOf(id) === -1; }), outs = before.filter(function (id) { return here.indexOf(id) === -1; });
    var sits = outs.length ? sentence(outs.length > 1 ? "nightPlay.sitsMany" : "nightPlay.sits", { names: nameSegs(night, outs) }) : null;
    var fresh = live.filter(function (s) { return s.players.some(function (id) { return ins.indexOf(id) !== -1; }); });
    var others = live.filter(function (s) { return fresh.indexOf(s) === -1; });
    if (fresh.length === 1 && others.length) {
      var plays = sentence(fresh[0].players.length > 1 ? "nightPlay.nowPlaysMany" : "nightPlay.nowPlays", { names: nameSegs(night, fresh[0].players),
        others: [].concat.apply([], others.map(function (s, n) { return (n ? [{ s: " & ", col: DIM }] : []).concat(nameSegs(night, s.players)); })) });
      return sits ? sentence("nightPlay.change", { sits: sits, plays: plays }, true) : plays;
    }
    var all = sentence("nightPlay.nowPlaying", { versus: versusSegs(night, live, false) });
    return sits ? sits.concat([{ s: " · ", col: DIM, br: true }], all) : all;
  }
  // "Luc wins!", "Luc & Jo win!", "Luc wins the race to 7!", "Luc wins 8–6!" (its points, the winners' first)
  function winsText(night, m, gi) {
    if (gi.winner < 0) return "";
    var ids = m.sides[gi.winner].players, many = ids.length > 1, who = namesOf(night, ids);
    if (gi.wonRace) return T(many ? "nightPlay.winsRaceMany" : "nightPlay.winsRace", { names: who, n: gi.race });
    if (gi.points) {
      var sc = [gi.winner].concat(m.sides.map(function (s, i) { return i; }).filter(function (i) { return i !== gi.winner && m.sides[i].players.length; })).map(function (i) { return gi.points[i]; }).join("–");
      return T(many ? "nightPlay.winsPointsMany" : "nightPlay.winsPoints", { names: who, score: sc });
    }
    return T(many ? "nightPlay.winsMany" : "nightPlay.wins", { names: who });
  }
  // the score in words, each side's after its names: "Luc 1 of 7  ·  Bob 0 of 7" (a race), "Luc 1  ·  Bob 0"
  // (pop: the side whose number just stepped up)
  function scoreSegs(night, k, vals, race, pop) {
    var out = [], m = night.matches[k];
    sideOrder(night, k).forEach(function (si) {
      var s = m.sides[si];
      if (!s.players.length) return;
      if (out.length) out.push({ s: "  ·  ", col: DIM });
      out = out.concat(nameSegs(night, s.players));
      out.push({ s: " " + (race ? T("nightPlay.of", { n: vals[si], race: race }) : String(vals[si])), col: INK, pop: si === pop });
    });
    return out;
  }
  // The order a match's sides are named in: the night's (its first game's winners first) - but the same players
  // as the match before (in a scene: as the scene before), in that one's order: their score doesn't swap round
  // between two matches of theirs
  var orderMemo = { night: null, of: {} };
  function sideOrder(night, k) {
    var m = night.matches[k], idx = m.sides.map(function (s, i) { return i; }), from = k - 1, own = inScene && inScene.k === k;
    if (own && inScene.prev >= 0 && inScene.prev !== k) from = inScene.prev;
    if (from < 0 || !sameSides(night.matches[from].sides, m.sides)) return idx;
    if (!own) {
      if (orderMemo.night !== night) orderMemo = { night: night, of: {} };
      if (orderMemo.of[k]) return orderMemo.of[k].slice();
    }
    var key = function (s) { return s.players.slice().sort().join("+"); }, before = sideOrder(night, from).map(function (i) { return key(night.matches[from].sides[i]); });
    idx.sort(function (a, b) { return before.indexOf(key(m.sides[a])) - before.indexOf(key(m.sides[b])); });
    if (!own) orderMemo.of[k] = idx.slice();
    return idx;
  }
  // the game's title: "9-Ball · Race to 7", "9-Ball"
  function titleOf(night, k) {
    var m = night.matches[k], race = gameInfo(night, k, 0).race;
    return race ? T("nightPlay.cardTitleRace", { game: m.game || "", n: race }) : m.game || "";
  }
  // The game on show in words, under the picture: "Game 2 · 9-Ball · 9:41 PM · Luc v Bob" (the time it was
  // won - who plays: its first game's), and as its winners are up "🏆 Luc wins!". null before the first match.
  function caption(night, p) {
    var N = night && night.matches ? night.matches.length : 0, k = -1, i;
    for (i = 0; i < N; i++) if (p > i) k = i;
    if (k < 0) return null;
    var m = night.matches[k], st = stepOf(night, k, phase(p, k)), gi = gameInfo(night, k, st.g);
    var sides = sideOrder(night, k).map(function (si) { return m.sides[si]; }).filter(function (s) { return s.players.length; }).map(function (s) { return namesOf(night, s.players); }), versus = sides[0] || "";
    for (i = 1; i < sides.length; i++) versus = T("nightPlay.versus", { a: versus, b: sides[i] });
    var won = st.sub === "win" ? winsText(night, m, gi) : "";
    return { k: k, g: st.g, text: T("nightPlay.caption", { n: gi.n, game: m.game || "", time: clockOf(gi.endedAt), versus: versus }), won: won ? "🏆 " + won : "" };
  }
  // where the night is at p: { k (the match on show, -1 none), kind, g, sub, s } (tests, the views)
  function stepAt(night, p) {
    var N = night && night.matches ? night.matches.length : 0, k = p === null ? -1 : Math.floor(p);
    if (!(k >= 0 && k < N && p > k)) return { k: -1 };
    var st = stepOf(night, k, phase(p, k));
    st.k = k;
    return st;
  }

  // ---- the card: the game on show, big over its close-up ----
  // Four lines, large - they're read from across the room: the game ("9-Ball · Race to 7"), the step's own
  // words big (who plays - "Luc  v  Bob", "Bob sits, Bill is now playing Luc" on two lines when it's long;
  // "Game 2" and, as they play, a bar filling under it; "Luc wins!" in gold, popping in with a flash over
  // the picture and rays out from the card), the score in words ("Luc 1 of 7  ·  Bob 0 of 7" - the winners'
  // number stepping up, lit), the Ratings of who plays (moving to the game's, "▲8", as its winners are up).
  // Laid out in the view's rectangle (rect { x, y, w, h }; o.right: room kept at its top right - buttons
  // there; o.bottom: at its bottom; o.fam: the font) - along its top, or down its right side when it's wide
  // (o.side: from how wide, as width / height; 2.1) - its size fixed for the whole match (nothing jumps as
  // the games go by). -> { k, g, step, alpha, box, area (the rest of rect: where the close-up goes),
  // title, headline, score, result, ratings (its words - tests), draw() }, or null while no match is on show.
  var needMemo = { night: null, of: {} };
  function card(c, night, p, rect, o) {
    o = o || {};
    var N = night && night.matches ? night.matches.length : 0, k = p === null ? -1 : Math.floor(p);
    if (!(k >= 0 && k < N && p > k)) return null;
    var m = night.matches[k], P = phase(p, k), fam = o.fam || "sans-serif", st = stepOf(night, k, P), G = gamesOf(m), gi = gameInfo(night, k, st.g);
    var win = st.kind === "game" && st.sub === "win" && gi.winner >= 0, title = titleOf(night, k);
    var head = st.kind === "matched" ? pairingSegs(night, k) : win ? [{ s: winsText(night, m, gi), col: GOLD }] : [{ s: T("nightPlay.gameNo", { n: gi.n }), col: INK }];
    var score = st.kind === "game" ? scoreSegs(night, k, win ? gi.after : gi.before, gi.race, win ? gi.winner : -1) : [];
    // who plays, and their Ratings: before the game, then counting to its own as its winners are up
    var ids = [].concat.apply([], sideOrder(night, k).map(function (si) { return m.sides[si].players; })), tw = win ? moveAt(m, P, st.g) : 0;
    var rated = ids.filter(function (id) { return ratingBefore(night, k, 0, id) !== null || rackRating(m, G - 1, id) !== undefined; });
    function ratesSegs(g, w, t) {
      var rt = T("nightPlay.ratings", { list: "\u0001" }), segs = [{ s: rt.split("\u0001")[0] || "", col: DIM }];
      rated.forEach(function (id, n) {
        var from = ratingBefore(night, k, g, id), to = w ? rackRating(m, g, id) : undefined;
        if (from === null) from = to !== undefined ? to : 0;
        var now = to === undefined ? from : from + (to - from) * t, ch = to === undefined ? null : Math.round(to - from);
        if (n) segs.push({ s: "  ·  ", col: DIM });
        segs.push({ s: nameOf(night, id) + " " + Math.round(now) + (w && ch !== null && t > 0 ? " " : ""), col: INK });
        if (w && ch !== null && t > 0) segs.push({ s: signed(ch), col: ch > 0 ? UP : ch < 0 ? DOWN : DIM });
      });
      if (rt.split("\u0001")[1]) segs.push({ s: rt.split("\u0001")[1], col: DIM });
      return segs;
    }
    var rates = rated.length ? ratesSegs(st.g, win, tw) : [];
    var F = 100;
    c.save(); // (the measuring leaves the canvas as it was)
    function font(k2, wgt) { return wgt + " " + Math.max(9, Math.round(F * k2)) + "px " + fam; }
    function widthOf(segs, f) { c.font = f; var w = 0; segs.forEach(function (sg) { w += c.measureText(sg.s).width; }); return w; }
    // (a sentence that may break: its two lines)
    function halves(segs) {
      var i, cut = -1;
      for (i = 0; i < segs.length; i++) if (segs[i].br) { cut = i; break; }
      if (cut < 0) return null;
      var a = segs.slice(0, cut + 1), b = segs.slice(cut + 1);
      a[a.length - 1] = { s: a[a.length - 1].s.replace(/\s+$/, ""), col: a[a.length - 1].col };
      if (a[a.length - 1].s.trim() === "·") a.pop(); // (a dot between the two: the line break says it)
      if (b.length) b[0] = { s: b[0].s.replace(/^\s+/, ""), col: b[0].col, pop: b[0].pop };
      return [a, b];
    }
    // the size: as large as the match's widest lines (at any moment of it) and the height allow - short names,
    // large words - and no larger than 46px (worked out once a match: every game's words measured)
    if (needMemo.night !== night) needMemo = { night: night, of: {} };
    var memoKey = k + "|" + fam + "|" + (inScene && inScene.k === k ? inScene.prev + "/" + inScene.matched : "") + "|" + T("nightPlay.gameNo", { n: 1 });
    var need = needMemo.of[memoKey];
    if (need === undefined) {
      var ws = [widthOf([{ s: title }], font(0.4, 600)), widthOf([{ s: T("nightPlay.gameNo", { n: G }) }], font(1, 800))], g2, info;
      if (showsPairing(night, k)) {
        var pseg = pairingSegs(night, k), hv = halves(pseg);
        ws.push(hv ? Math.max(widthOf(hv[0], font(0.6, 800)), widthOf(hv[1], font(0.6, 800))) : widthOf(pseg, font(1, 800)));
      }
      for (g2 = 0; g2 < G; g2++) {
        info = gameInfo(night, k, g2);
        ws.push(widthOf([{ s: winsText(night, m, info) }], font(1, 800)), widthOf(scoreSegs(night, k, info.after, info.race, -1), font(0.72, 800)));
        if (!g2) ws.push(widthOf(scoreSegs(night, k, info.before, info.race, -1), font(0.72, 800)));
      }
      if (rated.length) ws.push(widthOf(ratesSegs(G - 1, true, 1), font(0.46, 700)));
      need = needMemo.of[memoKey] = Math.max.apply(null, ws) / 100;
    }
    var side = rect.w / Math.max(1, rect.h) > (o.side || 2.1) && rect.w >= 640, availW = side ? Math.min(rect.w * 0.44, 600) : rect.w - 24 - (o.right || 0);
    var lines = 0.84 + 0.5 + 1.3 + 0.95 + (rated.length ? 0.62 : 0), roomH = side ? rect.h - 24 : rect.h * 0.46;
    F = Math.round(clamp(Math.min(availW / (need + 0.84), roomH / lines), 15, 46));
    var pad = Math.round(F * 0.42), hTitle = Math.round(F * 0.5), hHead = Math.round(F * 1.3), hScore = Math.round(F * 0.95), hRates = rated.length ? Math.round(F * 0.62) : 0;
    var h = pad * 2 + hTitle + hHead + hScore + hRates;
    var bw = Math.min(availW, Math.ceil(need * F) + pad * 2 + 8), box, area;
    c.restore();
    if (side) {
      box = { x: rect.x + rect.w - 12 - (availW + bw) / 2, y: rect.y + Math.max(8, (rect.h - h) / 2), w: bw, h: h };
      area = { x: rect.x, y: rect.y, w: box.x - rect.x - 12, h: rect.h - (o.bottom || 0) };
    } else {
      box = { x: rect.x + 12 + (availW - bw) / 2, y: rect.y + 10, w: bw, h: h };
      area = { x: rect.x, y: box.y + h + 6, w: rect.w, h: rect.h - h - 16 - (o.bottom || 0) };
    }
    // a line of pieces, centred at (cx, cy), made smaller when it's wider than maxW (fx: each piece drawn its own way)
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
    // (scaled about its middle: a word popping in)
    function popped(sc, cx, cy, draw) { c.save(); c.translate(cx, cy); c.scale(sc, sc); c.translate(-cx, -cy); draw(); c.restore(); }
    var headText = textOf(head);
    return {
      k: k, g: st.g, step: st.kind === "matched" ? "matched" : st.sub, alpha: P.card, box: box, area: area, F: F,
      title: title, headline: headText, score: textOf(score), result: win ? headText : "", ratings: textOf(rates),
      draw: function () {
        if (P.card <= 0.002) return;
        var cx = box.x + box.w / 2, y = box.y + pad, inner = box.w - pad * 2, a0 = c.globalAlpha, hy = box.y + pad + hTitle + hHead / 2;
        var e = win ? c01(st.s / 0.7) : 1, i;
        c.save();
        // the winning moment: a gold flash over the whole picture and rays out from the card, fading
        if (win && e < 1) {
          var R = Math.max(rect.w, rect.h), gl = c.createRadialGradient(cx, hy, 0, cx, hy, R);
          gl.addColorStop(0, "rgba(232,185,35,0.55)"); gl.addColorStop(0.45, "rgba(232,185,35,0.16)"); gl.addColorStop(1, "rgba(232,185,35,0)");
          c.globalAlpha = a0 * P.card * (1 - e);
          c.fillStyle = gl; c.fillRect(rect.x, rect.y, rect.w, rect.h);
          var r0 = Math.min(box.w, box.h) * 0.5, r1 = r0 + Math.max(box.w, box.h) * (0.25 + 0.55 * easeOut(e));
          c.strokeStyle = GOLD; c.lineCap = "round"; c.lineWidth = Math.max(2, F * 0.14 * (1 - e));
          for (i = 0; i < 18; i++) {
            var an = (i + 0.5) / 18 * Math.PI * 2, rr = r0 + (r1 - r0) * 0.45 * easeOut(e);
            c.beginPath(); c.moveTo(cx + Math.cos(an) * rr * 1.6, hy + Math.sin(an) * rr); c.lineTo(cx + Math.cos(an) * r1 * 1.6, hy + Math.sin(an) * r1); c.stroke();
          }
        }
        c.globalAlpha = a0 * P.card;
        rrect(c, box.x, box.y, box.w, box.h, Math.round(F * 0.4));
        if (win) { c.shadowColor = "rgba(232,185,35,0.8)"; c.shadowBlur = F * (0.25 + 0.6 * (1 - e)); }
        c.fillStyle = "rgba(13,4,4,0.88)"; c.fill();
        c.shadowColor = "transparent"; c.shadowBlur = 0;
        c.lineWidth = win ? 2 + 2 * (1 - e) : 1; c.strokeStyle = win ? GOLD : "rgba(232,185,35,0.4)"; c.stroke();
        line([{ s: title, col: DIM }], font(0.4, 600), cx, y + hTitle / 2, inner);
        y += hTitle;
        // the step's own words: who plays (on two lines when it doesn't fit on one), "Game 2" (popping in as
        // it starts; as they play, a bar filling under it), "Luc wins!" (popping in, large, in gold)
        if (st.kind === "matched") {
          var hv2 = halves(head);
          if (hv2 && widthOf(head, font(1, 800)) > inner) {
            line(hv2[0], font(0.6, 800), cx, y + hHead * 0.27, inner);
            line(hv2[1], font(0.6, 800), cx, y + hHead * 0.75, inner);
          } else line(head, font(1, 800), cx, y + hHead / 2, inner);
        } else if (win) {
          popped(1 + 0.45 * (1 - easeOut(st.s / 0.2)), cx, y + hHead / 2, function () { line(head, font(1, 800), cx, y + hHead / 2, inner); });
        } else {
          var hs = st.sub === "start" ? 1 + 0.14 * (1 - easeOut(st.s / 0.12)) : 1;
          popped(hs, cx, y + hHead * 0.44, function () { line(head, font(1, 800), cx, y + hHead * 0.44, inner); });
          if (st.sub === "play") {
            var bwid = Math.min(inner * 0.6, F * 6), bx = cx - bwid / 2, by = y + hHead * 0.9, bh = Math.max(3, Math.round(F * 0.12));
            rrect(c, bx, by - bh / 2, bwid, bh, bh / 2); c.fillStyle = "rgba(232,185,35,0.22)"; c.fill();
            if (st.s > 0) { rrect(c, bx, by - bh / 2, Math.max(bh, bwid * st.s), bh, bh / 2); c.fillStyle = GOLD; c.fill(); }
          }
        }
        y += hHead;
        // the score in words - the winners' number stepping up: gold, glowing a moment (grown only a little:
        // its neighbours stay clear of it)
        if (score.length) {
          var fr = win ? 1 - c01(st.s / 0.55) : 0;
          line(score, font(0.72, 800), cx, y + hScore / 2, inner, function (sg, x, cy2, sw) {
            if (sg.pop && win) {
              popped(1 + 0.08 * fr, x + sw / 2, cy2, function () {
                c.shadowColor = "rgba(232,185,35," + (0.9 * fr).toFixed(3) + ")"; c.shadowBlur = F * 0.5 * fr;
                c.fillStyle = GOLD; c.fillText(sg.s, x, cy2);
              });
            } else { c.fillStyle = sg.col; c.fillText(sg.s, x, cy2); }
          });
        }
        y += hScore;
        if (rates.length) line(rates, font(0.46, 700), cx, y + hRates / 2, inner);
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
    // one of its games starts: a soft click of balls (the break), a little higher each game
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
    // a game's winners: two bell notes going up - a race won: three
    win: function (ctx, out, nz, t0, v, notes) {
      (notes || [[659.25, 0], [987.77, 0.11]]).forEach(function (nt) {
        var t1 = t0 + nt[1], g = gainTo(ctx, out);
        env(g, t1, 0.006, 0.12, 0.6);
        osc(ctx, "triangle", nt[0], t1, 0.65, g);
        var g2 = gainTo(ctx, out);
        env(g2, t1, 0.004, 0.035, 0.32);
        osc(ctx, "sine", nt[0] * 2.01, t1, 0.36, g2);
      });
    },
    race: function (ctx, out, nz, t0, v) { SFX.win(ctx, out, nz, t0, v, [[659.25, 0], [830.61, 0.1], [987.77, 0.2], [1318.5, 0.32]]); },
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
  // The frame round the picture: the night and the game on show over it, everyone's Rating under it -
  // the chips of who plays it lit, the game's winners' in gold as they're up.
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
  // clock } - a mount's opts), scene (scene()'s: who plays said from the scene before it) }.
  function drawFrame(c, night, p, picture, o) {
    o = o || {};
    var s = o.scale > 0 ? o.scale : 1, fam = o.fam || "sans-serif";
    inScene = o.scene && typeof o.scene.k === "number" ? o.scene : null;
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
    try { frameWords(c, night, p, fam); } finally { inScene = null; }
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
    ".pmc-np-ticks{position:absolute;inset:0;pointer-events:none}.pmc-np-ticks i{position:absolute;top:13px;width:2px;height:18px;margin-left:-1px;border-radius:1px;background:var(--text-dim,#c9a2a2);opacity:.55}.pmc-np-ticks i.pmc-np-pair{top:8px;height:28px;width:3px;background:var(--accent,#e8b923);opacity:.8}",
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
      // (a tick as each game starts; a taller one, lit, where who plays is said)
      line.marks.forEach(function (mk) { el("i", mk.g < 0 ? "pmc-np-pair" : "", ticks).style.left = (100 * mk.t / line.total) + "%"; });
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
    // the step before / after now (← →): who plays, or a game as it starts - the end last
    function stepTo(dir) {
      if (!night || job) return;
      var marks = line.marks.map(function (mk) { return mk.t; }).concat([line.total]), k;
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
          scenes: line.scenes.map(function (sc) { return { t: sc.t, d: sc.d.slice(), end: sc.end }; }),
          marks: line.marks.map(function (mk) { return { t: mk.t, k: mk.k, g: mk.g, win: mk.win }; })
        };
      }
    };
  }

  window.PMCNightPlay = { mount: mount, phase: phase, tally: tally, card: card, standings: standings, caption: caption, step: stepAt, game: gameInfo, WIN_AT: WIN_AT, U: U, teamed: teamed,
    scene: scene, drawFrame: drawFrame, film: film, VIDEO_W: VIDEO_W, VIDEO_H: VIDEO_H };
})();
