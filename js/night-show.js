// js/night-show.js
// 🎬 Replay, in 🧊 The night in 3D (2026-12-04, the user: "right now it is
// not very fun. generate a way to animate this using sounds and the timeline
// of the events, as well as the player names. I need to be able to see
// clearly who is playing against whom ... then show the winner(s) then move
// to the next event ... I would like to be able to export it as an animation
// on demande"): the night played back like a show, match after match.
// - the intro: the day, and everyone who played popping in by name;
// - each match: who came in and who sat down (when anyone did); a face-off -
//   each side on a plate of its own colour, the names large, VS slammed
//   between them, the game and the race under it; the "fight" - round a
//   table, the break, then each rack a shot by the side that won it, the
//   ball into a pocket and the score ticking up rack by rack (a points game:
//   its points counted up); the winners - a spotlight, a crown, confetti,
//   the score and what the match did to their Rating; a wipe to the next;
// - the end: the night in a few honest numbers (most matches won, most
//   games won, the best streak, the best Rating gain, skunks, the hours).
// Sounds made on the spot (Web Audio, no files): a whoosh in, a slam for
// VS, the break, a clack and a pocket per rack, a crowd and a fanfare for
// the winners, a tick between events - off until ▶ is tapped (a browser's
// rule), then at the app's volume; 🔊 / 🔇 any time.
// ▶ / ⏸, ⏮ / ⏭ (the event before / after), 1× 2× 4×, a timeline with a mark
// per match; Space and ← / → do the same. 🎞️ Save as video plays it from
// the start into a file (the canvas and its sounds through a MediaRecorder:
// MP4 where the browser makes one - Safari - else WebM), handed to
// onSaveVideo. Everything drawn is a function of the time alone, so a jump
// or a pause shows the same picture as playing through - and the video is
// the show.
//
// The night comes from js/lib/night-timeline.js (PMCLib.nightTimeline.build),
// with the Ratings js/app.js adds (p.ratingBefore, p.rating, m.ratings[id]).
// PMCNightShow.mount(root, night, { t(key, vars), tp(key, n, vars),
//   clock(localIso), volume() (0-1, the app's sound volume),
//   onSaveVideo(blob, fileName) }) -> { setNight(night), refresh(), destroy(),
//   play(), pause(), toggle(), seek(seconds), next(), prev(), speed(1 | 2 | 4),
//   sound(on), saveVideo(), cancelVideo(), pictureDataUrl(), state() }
//   - nothing is drawn while root has no width (a folded panel); playing
//     stops there by itself. pause(): another view is shown - a video being
//     made goes on to its end.
//   - state(): { matches, players, total, t, playing, speed, sound, phase,
//     match, event, events, scenes, sides, winners, caption, exporting,
//     progress, recorder, video, width, height } (tests).
// Words: every one through T / TP (keys nightShow.*) - the app's when given,
// else the English below (the same keys as languages/english.json).
(function () {
  "use strict";

  var STR = {
    "nightShow.view": "🎬 Replay",
    "nightShow.empty": "No games that day.",
    "nightShow.aria": "The night replayed, match by match",
    "nightShow.playNight": "▶ Play the night",
    "nightShow.again": "↺ Watch again",
    "nightShow.play": "Play",
    "nightShow.pause": "Pause",
    "nightShow.prev": "Previous event",
    "nightShow.next": "Next event",
    "nightShow.speedAria": "Speed",
    "nightShow.soundOn": "Sound on",
    "nightShow.soundOff": "Sound off",
    "nightShow.timeline": "Timeline",
    "nightShow.hint": "Space: play or pause · ← →: previous or next event",
    "nightShow.saveVideo": "🎞️ Save as video",
    "nightShow.recording": "Recording the video… {{pct}}%",
    "nightShow.keepOnScreen": "Keep this page on screen until it's done.",
    "nightShow.cancel": "Cancel",
    "nightShow.cancelled": "Video cancelled.",
    "nightShow.videoReady": "Video ready: {{size}}",
    "nightShow.saveAgain": "📤 Save it again",
    "nightShow.noRecorder": "This browser can't record video. Try Chrome, Edge or a recent Safari.",
    "nightShow.videoFailed": "The video couldn't be made on this device.",
    "nightShow.videoSaved": "Video saved: {{file}}",
    "nightShow.eyebrow": "The night in replay",
    "nightShow.players": "{{n}} players",
    "nightShow.playersOne": "{{n}} player",
    "nightShow.matches": "{{n}} matches",
    "nightShow.matchesOne": "{{n}} match",
    "nightShow.games": "{{n}} games",
    "nightShow.gamesOne": "{{n}} game",
    "nightShow.more": "+{{n}} more",
    "nightShow.matchOf": "Match {{n}} of {{total}}",
    "nightShow.raceTo": "Race to {{n}}",
    "nightShow.vs": "VS",
    "nightShow.break": "Break!",
    "nightShow.wins": "{{names}} win!",
    "nightShow.winsOne": "{{names}} wins!",
    "nightShow.level": "Level - no winner",
    "nightShow.stoppedEarly": "Stopped early",
    "nightShow.skunk": "🦨 Skunk!",
    "nightShow.rating": "Rating {{rating}}",
    "nightShow.nextUp": "Next up",
    "nightShow.comesIn": "In: {{names}}",
    "nightShow.sitsDown": "Out: {{names}}",
    "nightShow.winnerStays": "🏆 Winner stays",
    "nightShow.partnersSwitched": "🔀 Partners switched",
    "nightShow.later": "☕ {{n}} min later",
    "nightShow.finaleTitle": "That's the night!",
    "nightShow.statMatches": "🏆 Most matches won",
    "nightShow.statGames": "🎱 Most games won",
    "nightShow.statStreak": "🔥 Best streak",
    "nightShow.streak": "{{n}} in a row",
    "nightShow.statRating": "📈 Best Rating gain",
    "nightShow.statSkunks": "🦨 Skunks",
    "nightShow.statHours": "⏱️ The night"
  };

  var words = null;
  function fill(s, vars) { return String(s).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; }); }
  function T(key, vars) { return words && words.t ? String(words.t(key, vars)) : fill(STR[key] || key, vars); }
  function TP(key, n, vars) { return words && words.tp ? String(words.tp(key, n, vars)) : fill(STR[n === 1 ? key + "One" : key] || STR[key] || key, vars); }
  function clockOf(iso) {
    if (iso && words && typeof words.clock === "function") { try { var own = words.clock(iso); if (own) return own; } catch (e) {} }
    var m = /T(\d\d):(\d\d)/.exec(iso || "");
    return m ? m[1] + ":" + m[2] : "";
  }

  // ---- numbers ----
  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, u) { return a + (b - a) * u; }
  function easeOut(u) { u = c01(u); return 1 - Math.pow(1 - u, 3); }
  function easeIn(u) { u = c01(u); return u * u * u; }
  function easeInOut(u) { u = c01(u); return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2; }
  function backOut(u) { u = c01(u); var k = 1.70158; return 1 + (k + 1) * Math.pow(u - 1, 3) + k * Math.pow(u - 1, 2); }
  function bounceOut(u) {
    u = c01(u);
    if (u < 1 / 2.75) return 7.5625 * u * u;
    if (u < 2 / 2.75) { u -= 1.5 / 2.75; return 7.5625 * u * u + 0.75; }
    if (u < 2.5 / 2.75) { u -= 2.25 / 2.75; return 7.5625 * u * u + 0.9375; }
    u -= 2.625 / 2.75; return 7.5625 * u * u + 0.984375;
  }
  // (the same "random" number for the same seed: a jump or a video shows what playing showed)
  function rnd(seed) { var x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  // (0 before a, 1 after a + d: a step of the scene's time)
  function win(lt, a, d) { return c01((lt - a) / d); }
  function mmss(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); }

  // ---- colours ----
  // the sides: blue, red, green, purple corners - white names read on each, on every theme
  var SIDES = ["#2f7de1", "#e0482b", "#14a37f", "#9b4fd6"];
  var GOLD = "#f5c242", GREEN = "#3fbf6b", RED = "#f0605d";
  var BALL = ["#f2c21c", "#2a62c9", "#d8322f", "#6a3fb5", "#f07a1a", "#1f8a4c", "#7a2230", "#16161a"];
  var GAME_BALL = { "8ball": 8, "8ballrotation": 8, "8ballpunishment": 8, "8ballreversed": 8, "9ball": 9, "9ball38": 9, "10ball": 10 };
  var CONFETTI = [GOLD, "#ffffff", "#5aa9ff", "#f0549f", "#45e0b5", "#ff8f45"];
  var probe = null;
  // any CSS colour -> [r, g, b] (the canvas says what it is)
  function rgbOf(css, fallback) {
    if (!probe) probe = document.createElement("canvas").getContext("2d");
    var s = String(css || "").trim();
    probe.fillStyle = "#010203";
    if (s) probe.fillStyle = s;
    var v = probe.fillStyle;
    if (!s || (v === "#010203" && s.toLowerCase() !== "#010203")) { probe.fillStyle = fallback; v = probe.fillStyle; }
    if (v.charAt(0) === "#") return [parseInt(v.substr(1, 2), 16), parseInt(v.substr(3, 2), 16), parseInt(v.substr(5, 2), 16)];
    var m = v.match(/[\d.]+/g) || [0, 0, 0];
    return [+m[0], +m[1], +m[2]];
  }
  function hexRgb(h) { h = h.replace("#", ""); return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)]; }
  function rgbs(c, a) { return a === undefined || a >= 1 ? "rgb(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + ")" : "rgba(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + "," + a + ")"; }
  function hexA(h, a) { return rgbs(hexRgb(h), a); }
  function mixRgb(a, b, u) { return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; }
  function lighten(h, u) { return rgbs(mixRgb(hexRgb(h), [255, 255, 255], u)); }
  function darken(h, u) { return rgbs(mixRgb(hexRgb(h), [0, 0, 0], u)); }
  function lum(c) { return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; }
  function inkOn(h) { return lum(hexRgb(h)) > 0.58 ? "#15110f" : "#ffffff"; } // (dark words on a light chip)

  // ---- drawing bits ----
  function rr(c, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r);
    c.closePath();
  }
  // words on the canvas: o = { weight, color, align, base, maxW, stroke, shadow, alpha, spacing, italic }; -> the size used
  function text(S, s, x, y, size, o) {
    var c = S.c;
    o = o || {};
    s = String(s);
    if (!s || size < 1 || (o.alpha !== undefined && o.alpha <= 0)) return size;
    c.save();
    if (o.alpha !== undefined) c.globalAlpha *= c01(o.alpha);
    if (o.spacing && "letterSpacing" in c) c.letterSpacing = Math.round(o.spacing) + "px";
    var font = function () { return (o.italic ? "italic " : "") + (o.weight || 800) + " " + Math.round(size) + "px " + S.fam; };
    c.font = font();
    if (o.maxW) {
      var w = c.measureText(s).width;
      if (w > o.maxW) { size = Math.max(6, size * o.maxW / w); c.font = font(); }
    }
    c.textAlign = o.align || "center";
    c.textBaseline = o.base || "middle";
    if (o.shadow) { c.shadowColor = "rgba(0,0,0,0.45)"; c.shadowBlur = size * 0.25; c.shadowOffsetY = size * 0.06; }
    if (o.stroke) { c.lineJoin = "round"; c.lineWidth = Math.max(2, size * 0.14); c.strokeStyle = o.stroke; c.strokeText(s, x, y); c.shadowColor = "transparent"; }
    c.fillStyle = o.color || rgbs(S.col.text);
    c.fillText(s, x, y);
    c.restore();
    return size;
  }
  function measure(S, s, size, weight) { S.c.font = (weight || 800) + " " + Math.round(size) + "px " + S.fam; return S.c.measureText(String(s)).width; }
  // a name on a chip of its colour: o = { align, maxW, alpha, ring }; -> its width
  function pill(S, s, x, y, size, bg, fg, o) {
    var c = S.c;
    o = o || {};
    if (o.alpha !== undefined && o.alpha <= 0) return 0;
    var w = measure(S, s, size, 800);
    if (o.maxW && w + size > o.maxW) { size = Math.max(6, size * (o.maxW - size * 0.9) / w); w = measure(S, s, size, 800); }
    var h = size * 1.5, pw = w + size * 1.1, x0 = o.align === "right" ? x - pw : o.align === "left" ? x : x - pw / 2;
    c.save();
    if (o.alpha !== undefined) c.globalAlpha *= c01(o.alpha);
    rr(c, x0, y - h / 2, pw, h, h / 2);
    c.fillStyle = bg;
    c.shadowColor = "rgba(0,0,0,0.35)"; c.shadowBlur = size * 0.4; c.shadowOffsetY = size * 0.1;
    c.fill();
    c.shadowColor = "transparent";
    if (o.ring) { c.lineWidth = Math.max(2, size * 0.16); c.strokeStyle = o.ring; c.stroke(); }
    c.restore();
    text(S, s, x0 + pw / 2, y + size * 0.04, size, { color: fg, alpha: o.alpha });
    return pw;
  }
  // a pool ball: 0 the cue ball, 1-7 solids, 8 the eight, 9-15 stripes
  function ball(S, x, y, r, num, alpha) {
    var c = S.c;
    if (r <= 0.5 || alpha <= 0) return;
    c.save();
    if (alpha !== undefined) c.globalAlpha *= alpha;
    var stripe = num > 8, col = num === 0 ? "#f4f1ea" : BALL[(stripe ? num - 9 : num - 1) % 8];
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = stripe ? "#f4f1ea" : col;
    c.fill();
    if (stripe) { c.save(); c.clip(); c.fillStyle = col; c.fillRect(x - r, y - r * 0.55, 2 * r, r * 1.1); c.restore(); }
    if (num > 0 && r > 5) {
      c.beginPath(); c.arc(x, y, r * 0.46, 0, Math.PI * 2); c.fillStyle = "#f8f6f0"; c.fill();
      c.fillStyle = "#15110f"; c.font = "800 " + Math.round(r * (num > 9 ? 0.5 : 0.62)) + "px " + S.fam; c.textAlign = "center"; c.textBaseline = "middle";
      c.fillText(String(num), x, y + r * 0.04);
    }
    var g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,0.6)"); g.addColorStop(0.35, "rgba(255,255,255,0)"); g.addColorStop(1, "rgba(0,0,0,0.38)");
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = g; c.fill();
    c.restore();
  }
  // a player: a head and shoulders in the side's colour, a band in their own, eyes on the
  // other side, a cue. o = { body, band, face (-1 left, 1 right, 0 front), lean, thrust (in r),
  // alpha, crown (0-1: dropping on), glow }
  function token(S, x, y, r, o) {
    var c = S.c, f = o.face || 0;
    if (r <= 1 || o.alpha <= 0) return;
    c.save();
    if (o.alpha !== undefined) c.globalAlpha *= c01(o.alpha);
    c.translate(x, y);
    // the floor's shadow, the glow of a winner
    if (o.glow) {
      var gl = c.createRadialGradient(0, 3.3 * r, 0, 0, 3.3 * r, 3 * r);
      gl.addColorStop(0, hexA(GOLD, 0.55 * o.glow)); gl.addColorStop(1, hexA(GOLD, 0));
      c.fillStyle = gl; c.beginPath(); c.ellipse(0, 3.3 * r, 3 * r, 0.9 * r, 0, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = "rgba(0,0,0,0.3)"; c.beginPath(); c.ellipse(0, 3.35 * r, 1.7 * r, 0.32 * r, 0, 0, Math.PI * 2); c.fill();
    c.rotate((o.lean || 0) * 0.22 * (f || 1));
    // the body, the sash in their own colour
    var g = c.createLinearGradient(0, 0.95 * r, 0, 3.3 * r);
    g.addColorStop(0, lighten(o.body, 0.2)); g.addColorStop(1, darken(o.body, 0.28));
    rr(c, -1.35 * r, 0.95 * r, 2.7 * r, 2.4 * r, 1.05 * r);
    c.fillStyle = g; c.fill();
    c.save(); c.clip();
    c.beginPath(); c.moveTo(-1.5 * r, 1.25 * r); c.lineTo(-1.5 * r, 1.75 * r); c.lineTo(1.5 * r, 3.0 * r); c.lineTo(1.5 * r, 2.5 * r); c.closePath();
    c.fillStyle = o.band; c.fill();
    c.restore();
    // the head
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2);
    c.fillStyle = lighten(o.body, 0.55); c.fill();
    c.save(); c.clip(); c.fillStyle = o.band; c.fillRect(-r, -0.62 * r, 2 * r, 0.3 * r); c.restore();
    c.lineWidth = Math.max(1, r * 0.06); c.strokeStyle = "rgba(0,0,0,0.25)"; c.stroke();
    // the eyes, on whoever they face
    var ex = f * 0.3 * r;
    [-1, 1].forEach(function (k) {
      c.beginPath(); c.ellipse(ex + k * 0.32 * r, 0.08 * r, 0.19 * r, 0.24 * r, 0, 0, Math.PI * 2); c.fillStyle = "#ffffff"; c.fill();
      c.beginPath(); c.arc(ex + k * 0.32 * r + f * 0.07 * r, 0.12 * r, 0.1 * r, 0, Math.PI * 2); c.fillStyle = "#15110f"; c.fill();
    });
    // the cue: held across, the tip toward the table - or upright, beside them
    var th = (o.thrust || 0) * r, bx, by, tx, ty;
    if (f) { bx = -f * 1.0 * r + f * th; by = 1.95 * r; tx = f * 3.7 * r + f * th; ty = 2.45 * r; }
    else { bx = 1.55 * r; by = 3.3 * r; tx = 1.25 * r; ty = -1.4 * r; }
    var dx = tx - bx, dy = ty - by, L = Math.sqrt(dx * dx + dy * dy) || 1, nx = -dy / L, ny = dx / L;
    c.beginPath();
    c.moveTo(bx + nx * 0.13 * r, by + ny * 0.13 * r); c.lineTo(tx + nx * 0.05 * r, ty + ny * 0.05 * r);
    c.lineTo(tx - nx * 0.05 * r, ty - ny * 0.05 * r); c.lineTo(bx - nx * 0.13 * r, by - ny * 0.13 * r); c.closePath();
    var cg = c.createLinearGradient(bx, by, tx, ty);
    cg.addColorStop(0, "#3a2010"); cg.addColorStop(0.35, "#8a5a2b"); cg.addColorStop(0.92, "#e8d2a8"); cg.addColorStop(0.93, "#ffffff"); cg.addColorStop(0.985, "#ffffff"); cg.addColorStop(0.99, "#2a62c9");
    c.fillStyle = cg; c.fill();
    // the hands
    c.fillStyle = lighten(o.body, 0.55);
    c.beginPath(); c.arc(bx + dx * 0.08, by + dy * 0.08, 0.22 * r, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(bx + dx * 0.48, by + dy * 0.48, 0.2 * r, 0, Math.PI * 2); c.fill();
    // the crown, dropping on
    if (o.crown > 0) {
      var cy = -0.82 * r - (1 - bounceOut(o.crown)) * 4 * r, cw = 0.85 * r, ch = 0.75 * r;
      c.globalAlpha *= c01(o.crown * 4);
      c.beginPath();
      c.moveTo(-cw, cy); c.lineTo(-cw * 1.08, cy - ch); c.lineTo(-cw * 0.5, cy - ch * 0.5); c.lineTo(0, cy - ch * 1.25);
      c.lineTo(cw * 0.5, cy - ch * 0.5); c.lineTo(cw * 1.08, cy - ch); c.lineTo(cw, cy); c.closePath();
      var crg = c.createLinearGradient(0, cy - ch * 1.25, 0, cy);
      crg.addColorStop(0, "#fff1b8"); crg.addColorStop(1, "#d99a10");
      c.fillStyle = crg; c.fill();
      c.lineWidth = Math.max(1, r * 0.06); c.strokeStyle = "#8a5d00"; c.stroke();
      [[-cw * 0.55, "#d8322f"], [0, "#2a62c9"], [cw * 0.55, "#1f8a4c"]].forEach(function (j) { c.beginPath(); c.arc(j[0], cy - ch * 0.22, r * 0.11, 0, Math.PI * 2); c.fillStyle = j[1]; c.fill(); });
    }
    c.restore();
  }
  // the table, top-down: tb = { x, y, hw, hh } (half sizes); the felt the theme's when it is dark enough
  function pocketsOf(tb) {
    var a = tb.hw, b = tb.hh;
    return a >= b ? [[-a, -b], [0, -b], [a, -b], [-a, b], [0, b], [a, b]] : [[-a, -b], [-a, 0], [-a, b], [a, -b], [a, 0], [a, b]];
  }
  function table(S, tb, alpha) {
    var c = S.c, rail = Math.min(tb.hw, tb.hh) * 0.17;
    if (alpha <= 0) return;
    c.save();
    c.globalAlpha *= c01(alpha);
    c.fillStyle = "rgba(0,0,0,0.35)";
    c.beginPath(); c.ellipse(tb.x, tb.y + tb.hh + rail * 1.6, tb.hw + rail * 2, rail * 1.3, 0, 0, Math.PI * 2); c.fill();
    rr(c, tb.x - tb.hw - rail, tb.y - tb.hh - rail, 2 * (tb.hw + rail), 2 * (tb.hh + rail), rail * 1.1);
    var wg = c.createLinearGradient(0, tb.y - tb.hh - rail, 0, tb.y + tb.hh + rail);
    wg.addColorStop(0, "#7a4a22"); wg.addColorStop(1, "#3e2210");
    c.fillStyle = wg; c.fill();
    rr(c, tb.x - tb.hw, tb.y - tb.hh, 2 * tb.hw, 2 * tb.hh, rail * 0.35);
    var fg = c.createRadialGradient(tb.x, tb.y, 0, tb.x, tb.y, Math.max(tb.hw, tb.hh) * 1.1);
    fg.addColorStop(0, rgbs(mixRgb(S.col.felt, [255, 255, 255], 0.14))); fg.addColorStop(1, rgbs(mixRgb(S.col.felt, [0, 0, 0], 0.25)));
    c.fillStyle = fg; c.fill();
    // the diamonds
    c.fillStyle = "rgba(255,240,210,0.7)";
    for (var k = 1; k < 8; k++) {
      if (k === 4) continue;
      var px = tb.x - tb.hw + (2 * tb.hw) * k / 8, py = tb.y - tb.hh + (2 * tb.hh) * k / 8;
      c.beginPath(); c.arc(px, tb.y - tb.hh - rail * 0.5, rail * 0.12, 0, Math.PI * 2); c.arc(px, tb.y + tb.hh + rail * 0.5, rail * 0.12, 0, Math.PI * 2); c.fill();
      if (k % 2 === 0) { c.beginPath(); c.arc(tb.x - tb.hw - rail * 0.5, py, rail * 0.12, 0, Math.PI * 2); c.arc(tb.x + tb.hw + rail * 0.5, py, rail * 0.12, 0, Math.PI * 2); c.fill(); }
    }
    pocketsOf(tb).forEach(function (p) { c.beginPath(); c.arc(tb.x + p[0], tb.y + p[1], rail * 0.78, 0, Math.PI * 2); c.fillStyle = "#0b0807"; c.fill(); });
    c.restore();
  }
  function burst(S, x, y, R, rot, scale, alpha) {
    var c = S.c;
    if (alpha <= 0) return;
    c.save();
    c.globalAlpha *= c01(alpha);
    c.translate(x, y); c.scale(scale, scale);
    c.save(); c.rotate(rot);
    c.beginPath();
    for (var i = 0; i < 24; i++) { var a = i * Math.PI / 12, d = i % 2 ? R * 0.74 : R; c.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
    c.closePath();
    c.fillStyle = rgbs(S.col.accent);
    c.shadowColor = "rgba(0,0,0,0.5)"; c.shadowBlur = R * 0.3;
    c.fill();
    c.shadowColor = "transparent";
    c.lineWidth = R * 0.07; c.strokeStyle = rgbs(mixRgb(S.col.accent, [0, 0, 0], 0.35)); c.stroke();
    c.restore();
    text(S, T("nightShow.vs"), 0, R * 0.04, R * 0.78, { weight: 900, italic: true, color: rgbs(S.col.onAccent), maxW: R * 1.3 });
    c.restore();
  }
  function confetti(S, lt, seed, count) {
    var c = S.c;
    if (lt <= 0) return;
    for (var i = 0; i < count; i++) {
      var s = seed * 997 + i * 13, tau = lt - rnd(s + 1) * 0.9;
      if (tau <= 0) continue;
      var y = -0.04 * S.h + (0.2 + rnd(s + 2) * 0.28) * S.h * tau + 0.03 * S.h * tau * tau;
      if (y > S.h * 1.05) continue;
      var x = rnd(s) * S.w + Math.sin(tau * (1.5 + rnd(s + 3) * 2.5) + rnd(s + 4) * 6.28) * (0.02 + rnd(s + 5) * 0.03) * S.w;
      var size = (0.5 + rnd(s + 6) * 0.8) * S.u, flip = Math.abs(Math.cos(tau * (3 + rnd(s + 7) * 5) + i));
      c.save();
      c.translate(x, y); c.rotate(tau * (rnd(s + 8) - 0.5) * 10);
      c.fillStyle = CONFETTI[Math.floor(rnd(s + 9) * CONFETTI.length)];
      c.fillRect(-size / 2, -size * 0.3 * flip, size, Math.max(1, size * 0.6 * flip));
      c.restore();
    }
  }
  function sparks(S, x, y, age, seed, r) {
    var c = S.c;
    if (age < 0 || age > 0.45) return;
    var p = age / 0.45;
    c.save();
    c.globalAlpha *= 1 - p;
    for (var i = 0; i < 14; i++) {
      var a = rnd(seed + i) * Math.PI * 2, d = easeOut(p) * (1.6 + rnd(seed + i + 50) * 1.8) * r;
      c.beginPath(); c.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, Math.max(0.5, (1 - p) * r * 0.24), 0, Math.PI * 2);
      c.fillStyle = i % 2 ? GOLD : "#ffffff"; c.fill();
    }
    c.restore();
  }
  function spotlight(S, x, y, rw, alpha) {
    var c = S.c, sc = S.col.dark ? [255, 246, 220] : S.col.accent;
    if (alpha <= 0) return;
    c.save();
    c.globalAlpha *= c01(alpha);
    var g = c.createLinearGradient(x, 0, x, y + rw * 0.3);
    g.addColorStop(0, rgbs(sc, 0)); g.addColorStop(0.2, rgbs(sc, S.col.dark ? 0.2 : 0.1)); g.addColorStop(1, rgbs(sc, S.col.dark ? 0.08 : 0.04));
    c.beginPath(); c.moveTo(x - rw * 0.16, 0); c.lineTo(x + rw * 0.16, 0); c.lineTo(x + rw, y + rw * 0.28); c.lineTo(x - rw, y + rw * 0.28); c.closePath();
    c.fillStyle = g; c.fill();
    var g2 = c.createRadialGradient(x, y + rw * 0.28, 0, x, y + rw * 0.28, rw);
    g2.addColorStop(0, rgbs(sc, S.col.dark ? 0.3 : 0.14)); g2.addColorStop(1, rgbs(sc, 0));
    c.fillStyle = g2; c.beginPath(); c.ellipse(x, y + rw * 0.28, rw, rw * 0.24, 0, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  // ---- the show: scenes in time, built from the night ----
  var WIPE = 0.45; // (half a wipe between two events, in show seconds)
  function buildShow(night) {
    if (!night || !night.matches || !night.matches.length) return null;
    var show = { night: night, scenes: [], events: [], cues: [], info: [], total: 0, byId: {}, stats: null }, t = 0;
    night.players.forEach(function (p) { show.byId[p.id] = p; });
    function scene(kind, dur, m) { var s = { kind: kind, start: t, dur: dur, m: m === undefined ? -1 : m }; show.scenes.push(s); t += dur; return s; }
    function cue(at, s, v) { show.cues.push({ t: at, s: s, v: v || 0 }); }
    function nameOf(id) { var p = show.byId[id]; return p ? p.short || p.name : id; }

    var shown = Math.min(night.players.length, 12);
    show.events.push({ t: 0, kind: "intro", m: -1 });
    var intro = scene("intro", 2.6 + 0.3 * shown + 1.4);
    cue(0.1, "whoosh"); cue(0.55, "slam");
    for (var i = 0; i < shown; i++) cue(intro.start + 1.4 + 0.3 * i, "pop", i);

    // (each player's Rating before a match: the day's start, then after their match before)
    var lastQ = {};
    night.players.forEach(function (p) { if (typeof p.ratingBefore === "number") lastQ[p.id] = p.ratingBefore; });
    var total = night.matches.length;
    night.matches.forEach(function (m, i) {
      var info = matchInfo(m, i, total, lastQ, nameOf);
      show.info.push(info);
      if (i > 0) { cue(t - WIPE, "whoosh"); cue(t, "tick"); }
      show.events.push({ t: t, kind: "match", m: i });
      if (info.changes) { var ch = scene("changes", 2.6, i); cue(ch.start + 0.3, "whoosh"); }
      var f = scene("faceoff", 3.0, i);
      cue(f.start + 0.08, "whoosh"); cue(f.start + 0.3, "whoosh"); cue(f.start + 0.85, "slam"); cue(f.start + 1.6, "tick");
      var R = info.strikes.length, fd = info.points ? 4.8 : clamp(1.3 + R * 1.2, 3.0, 10.5);
      var fs = scene("fight", fd, i);
      info.strikeStart = 0.95; info.sw = (fd - 1.3) / Math.max(1, R);
      cue(fs.start + 0.5, "break");
      info.strikes.forEach(function (st, j) {
        var s0 = fs.start + info.strikeStart + j * info.sw;
        cue(s0 + 0.33 * info.sw, "clack"); cue(s0 + 0.72 * info.sw, "pocket");
      });
      var w = scene("winner", 3.8, i);
      if (info.winner !== null) { cue(w.start + 0.12, "fanfare"); cue(w.start + 0.25, "cheer"); } else cue(w.start + 0.25, "level");
    });

    show.stats = nightStats(night, show, nameOf);
    cue(t - WIPE, "whoosh"); cue(t, "tick");
    show.events.push({ t: t, kind: "finale", m: -1 });
    var cards = show.stats.length, fin = scene("finale", 1.8 + 0.7 * cards + 3.4);
    cue(fin.start + 0.35, "slam");
    for (var k = 0; k < cards; k++) cue(fin.start + 1.3 + 0.7 * k, "pop", k + 3);
    cue(fin.start + 1.5 + 0.7 * cards, "cheer");
    show.total = t;
    show.cues.sort(function (a, b) { return a.t - b.t; });
    return show;
  }
  // a match as the show needs it: the sides (names, colour, the score they start from),
  // the shots (one per rack, by its winner - or a points game's points in a few shots),
  // what it did to the Ratings, who came in and who sat down before it
  function matchInfo(m, i, total, lastQ, nameOf) {
    var sides = m.sides.map(function (sd, s) {
      var names = sd.players.map(nameOf);
      // (one against one in a race played in stints: the race's own score, the board's)
      var base = sd.players.length === 1 && typeof sd.board === "number" && sd.board >= sd.score ? sd.board - sd.score : 0;
      return { ids: sd.players.slice(), names: names, label: names.join(" & "), color: SIDES[s % SIDES.length], base: base, score: sd.score || 0, points: typeof sd.points === "number" ? sd.points : null };
    });
    var points = m.racks.length === 1 && sides.every(function (sd) { return sd.points !== null; }) && sides.some(function (sd) { return sd.points > 0; });
    var strikes = [];
    if (points) {
      var sum = sides.reduce(function (a, sd) { return a + sd.points; }, 0), n = clamp(Math.round(sum / 8), 3, 10);
      var counts = sides.map(function (sd) { return sd.points > 0 ? Math.max(1, Math.round(n * sd.points / sum)) : 0; });
      n = counts.reduce(function (a, b) { return a + b; }, 0);
      var given = sides.map(function () { return 0; });
      for (var j = 0; j < n; j++) {
        var best = -1, need = -Infinity;
        counts.forEach(function (cn, s) { if (given[s] < cn) { var d = (j + 1) * cn / n - given[s]; if (d > need) { need = d; best = s; } } });
        given[best] += 1;
        strikes.push({ side: best });
      }
      // (the winner sinks the last ball)
      if (m.winner !== null && strikes[n - 1].side !== m.winner) {
        for (var k = n - 2; k >= 0; k--) if (strikes[k].side === m.winner) { var x = strikes[k]; strikes[k] = strikes[n - 1]; strikes[n - 1] = x; break; }
      }
      var seen = sides.map(function () { return 0; });
      strikes.forEach(function (st) {
        var sd = sides[st.side], cn = counts[st.side], q = seen[st.side];
        st.add = Math.round(sd.points * (q + 1) / cn) - Math.round(sd.points * q / cn);
        seen[st.side] += 1;
      });
    } else {
      strikes = m.racks.map(function (rk) { return { side: rk.winner >= 0 && rk.winner < sides.length ? rk.winner : 0, add: 1 }; });
    }
    // the balls sunk: solids then stripes - the game's own ball on the last rack of a match won
    var seq = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
    strikes.forEach(function (st, j) {
      st.ball = j === strikes.length - 1 && m.winner !== null && GAME_BALL[m.gameType] && !points ? GAME_BALL[m.gameType] : seq[(j + i * 3) % seq.length];
      st.seed = i * 101 + j * 7;
    });
    var ratings = {};
    sides.forEach(function (sd) {
      sd.ids.forEach(function (id) {
        if (!m.ratings || typeof m.ratings[id] !== "number") return;
        var before = lastQ[id];
        ratings[id] = { after: m.ratings[id], change: typeof before === "number" ? m.ratings[id] - before : null };
        lastQ[id] = m.ratings[id];
      });
    });
    var changes = null, c = m.changes;
    if (i > 0 && c && ((c["in"] || []).length || (c.out || []).length || c.partnersSwitched)) {
      changes = { inIds: c["in"] || [], outIds: c.out || [], stayed: c.stayed || [], winnerStayed: c.winnerStayed === true && (c.out || []).length > 0, partnersSwitched: !!c.partnersSwitched, gap: typeof c.gapMinutes === "number" && c.gapMinutes >= 15 ? c.gapMinutes : null };
    }
    return {
      n: m.n, total: total, sides: sides, winner: m.winner === null || m.winner === undefined ? null : m.winner, game: m.game || "", gameType: m.gameType, raceTo: m.raceTo || null,
      points: points, strikes: strikes, ratings: ratings, changes: changes, skunk: !!m.skunk, stoppedEarly: !!m.stoppedEarly,
      time: timeSpan(m), nameOf: nameOf
    };
  }
  // when a match was played: its start when it was timed, else its first rack's end - to its end
  function startOf(m) { return !m.startEstimated && m.startedAt ? m.startedAt : m.racks && m.racks.length ? m.racks[0].endedAt : m.endedAt; }
  function timeSpan(m) {
    var a = clockOf(startOf(m)), b = clockOf(m.endedAt);
    return a && a !== b ? a + " – " + b : b;
  }
  function finalScores(info) {
    return info.sides.map(function (sd) { return info.points ? sd.points : sd.base + sd.score; });
  }
  // the night in a few numbers - only what the saved games say
  function nightStats(night, show, nameOf) {
    var cards = [], matchWins = {}, streak = {}, bestStreak = {}, skunkers = [];
    night.matches.forEach(function (m, i) {
      var info = show.info[i];
      info.sides.forEach(function (sd, s) {
        sd.ids.forEach(function (id) {
          var won = info.winner === s;
          if (won) matchWins[id] = (matchWins[id] || 0) + 1;
          streak[id] = won ? (streak[id] || 0) + 1 : 0;
          bestStreak[id] = Math.max(bestStreak[id] || 0, streak[id]);
        });
      });
      if (info.skunk && info.winner !== null) info.sides[info.winner].ids.forEach(function (id) { if (skunkers.indexOf(id) === -1) skunkers.push(id); });
    });
    function top(map, min) {
      var best = -Infinity, ids = [];
      Object.keys(map).forEach(function (id) { if (map[id] > best) { best = map[id]; ids = [id]; } else if (map[id] === best) ids.push(id); });
      if (best < min) return null;
      return { names: ids.slice(0, 3).map(nameOf).join(", ") + (ids.length > 3 ? " …" : ""), value: best };
    }
    var mw = top(matchWins, 1);
    if (mw) cards.push({ label: T("nightShow.statMatches"), main: mw.names, value: String(mw.value) });
    var gw = {};
    night.players.forEach(function (p) { gw[p.id] = p.won || 0; });
    var g = top(gw, 1);
    if (g) cards.push({ label: T("nightShow.statGames"), main: g.names, value: String(g.value) });
    var st = top(bestStreak, 2);
    if (st) cards.push({ label: T("nightShow.statStreak"), main: st.names, value: T("nightShow.streak", { n: st.value }) });
    var gain = {};
    night.players.forEach(function (p) { if (typeof p.rating === "number" && typeof p.ratingBefore === "number") gain[p.id] = p.rating - p.ratingBefore; });
    var rg = top(gain, 1);
    if (rg) cards.push({ label: T("nightShow.statRating"), main: rg.names, value: "+" + rg.value });
    var sk = night.matches.filter(function (m) { return m.skunk; }).length;
    if (sk) cards.push({ label: T("nightShow.statSkunks"), main: skunkers.map(nameOf).join(", "), value: String(sk) });
    var first = night.matches[0], last = night.matches[night.matches.length - 1];
    var from = clockOf(startOf(first)), to = clockOf(last.endedAt);
    if (from && to) cards.push({ label: T("nightShow.statHours"), main: from === to ? to : from + " – " + to, value: "" });
    return cards.slice(0, 6);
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
  var SFX = {
    whoosh: function (ctx, out, nz, t0) {
      var g = gainTo(ctx, out), f = filterTo(ctx, "bandpass", 400, 1.3, g);
      f.frequency.setValueAtTime(350, t0); f.frequency.exponentialRampToValueAtTime(2600, t0 + 0.22); f.frequency.exponentialRampToValueAtTime(600, t0 + 0.55);
      env(g, t0, 0.18, 0.55, 0.4);
      hiss(ctx, nz, t0, 0.6, f);
    },
    slam: function (ctx, out, nz, t0) {
      var g = gainTo(ctx, out);
      env(g, t0, 0.005, 0.85, 0.5);
      osc(ctx, "sine", 150, t0, 0.55, g).frequency.exponentialRampToValueAtTime(42, t0 + 0.4);
      var g2 = gainTo(ctx, out), f = filterTo(ctx, "lowpass", 1200, 0.7, g2);
      env(g2, t0, 0.003, 0.45, 0.18);
      hiss(ctx, nz, t0, 0.22, f);
    },
    pop: function (ctx, out, nz, t0, v) {
      var g = gainTo(ctx, out), f0 = 520 * Math.pow(1.06, v % 12);
      env(g, t0, 0.005, 0.2, 0.14);
      osc(ctx, "triangle", f0, t0, 0.18, g).frequency.exponentialRampToValueAtTime(f0 * 2, t0 + 0.07);
    },
    clack: function (ctx, out, nz, t0) {
      var g = gainTo(ctx, out);
      env(g, t0, 0.001, 0.4, 0.07);
      osc(ctx, "sine", 2350, t0, 0.09, g); osc(ctx, "sine", 3720, t0, 0.06, g);
      var g2 = gainTo(ctx, out), f = filterTo(ctx, "highpass", 2200, 0.7, g2);
      env(g2, t0, 0.001, 0.3, 0.03);
      hiss(ctx, nz, t0, 0.05, f);
    },
    "break": function (ctx, out, nz, t0) {
      for (var i = 0; i < 7; i++) SFX.clack(ctx, out, nz, t0 + i * 0.03 + Math.random() * 0.03);
    },
    pocket: function (ctx, out, nz, t0) {
      var g = gainTo(ctx, out);
      env(g, t0, 0.004, 0.5, 0.25);
      osc(ctx, "sine", 190, t0, 0.3, g).frequency.exponentialRampToValueAtTime(70, t0 + 0.22);
      var g2 = gainTo(ctx, out);
      env(g2, t0 + 0.07, 0.004, 0.14, 0.35);
      osc(ctx, "triangle", 1318.5, t0 + 0.07, 0.4, g2); osc(ctx, "sine", 1975.5, t0 + 0.07, 0.3, g2);
    },
    cheer: function (ctx, out, nz, t0) {
      // the crowd: a roar, hands clapping, a few "woo"s
      var g = gainTo(ctx, out), f = filterTo(ctx, "bandpass", 1100, 0.5, g);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.26, t0 + 0.3); g.gain.setValueAtTime(0.26, t0 + 1.3); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.6);
      hiss(ctx, nz, t0, 2.7, f);
      for (var i = 0; i < 46; i++) {
        var at = t0 + 0.05 + Math.random() * 2.1, cg = gainTo(ctx, out), cf = filterTo(ctx, "bandpass", 1500 + Math.random() * 900, 1.2, cg);
        env(cg, at, 0.002, 0.08 + Math.random() * 0.2 * (1 - (at - t0) / 2.6), 0.035);
        hiss(ctx, nz, at, 0.05, cf);
      }
      for (var k = 0; k < 3; k++) {
        var wt = t0 + 0.15 + k * 0.22, wg = gainTo(ctx, out), wf = filterTo(ctx, "lowpass", 1400, 0.7, wg), f0 = 280 + Math.random() * 160;
        env(wg, wt, 0.08, 0.035, 0.6);
        var wo = osc(ctx, "sawtooth", f0, wt, 0.75, wf);
        wo.frequency.linearRampToValueAtTime(f0 * 1.7, wt + 0.35); wo.frequency.linearRampToValueAtTime(f0 * 1.3, wt + 0.7);
      }
    },
    fanfare: function (ctx, out, nz, t0) {
      [[523.25, 0, 0.13], [659.25, 0.14, 0.13], [783.99, 0.28, 0.13], [1046.5, 0.42, 0.8]].forEach(function (nt) {
        var at = t0 + nt[1], g = gainTo(ctx, out), f = filterTo(ctx, "lowpass", 1200, 1, g);
        f.frequency.setValueAtTime(1200, at); f.frequency.exponentialRampToValueAtTime(3800, at + 0.05); f.frequency.exponentialRampToValueAtTime(1800, at + nt[2]);
        g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.14, at + 0.02); g.gain.setValueAtTime(0.14, at + nt[2] * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, at + nt[2] + 0.14);
        [-7, 7].forEach(function (cents) { osc(ctx, "sawtooth", nt[0], at, nt[2] + 0.16, f).detune.value = cents; });
        var sg = gainTo(ctx, f); sg.gain.value = 0.35;
        osc(ctx, "square", nt[0] / 2, at, nt[2] + 0.16, sg);
      });
    },
    tick: function (ctx, out, nz, t0) {
      var g = gainTo(ctx, out);
      env(g, t0, 0.002, 0.12, 0.05);
      osc(ctx, "sine", 1650, t0, 0.07, g);
    },
    level: function (ctx, out, nz, t0) {
      [[440, 0], [349.2, 0.26]].forEach(function (nt) {
        var g = gainTo(ctx, out);
        env(g, t0 + nt[1], 0.01, 0.14, 0.3);
        osc(ctx, "triangle", nt[0], t0 + nt[1], 0.35, g);
      });
    }
  };
  // one AudioContext, made in a tap: everything into a limiter, then the speakers (🔊 / 🔇,
  // at the app's volume) and, while a video is made, the recording too (whatever 🔊 says)
  function makeSound(level) {
    var AC = window.AudioContext || window.webkitAudioContext;
    var ctx = null, bus = null, lim = null, speaker = null, rec = null, noise = null, muted = true;
    function ensure() {
      if (!AC) return null;
      if (!ctx) {
        try { ctx = new AC(); } catch (e) { AC = null; return null; }
        bus = ctx.createGain(); bus.gain.value = 0.8;
        lim = ctx.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 6;
        speaker = ctx.createGain();
        bus.connect(lim); lim.connect(speaker); speaker.connect(ctx.destination);
        var len = Math.floor(ctx.sampleRate * 2), data;
        noise = ctx.createBuffer(1, len, ctx.sampleRate);
        data = noise.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        apply();
      }
      if (ctx.state === "suspended" && ctx.resume) { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    function apply() { if (speaker) speaker.gain.value = muted ? 0 : level(); }
    return {
      ensure: ensure,
      mute: function (m) { muted = !!m; apply(); },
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
        if (!ctx || (muted && !rec) || !SFX[name]) return;
        try { SFX[name](ctx, bus, noise, ctx.currentTime + 0.01, v || 0); } catch (e) {}
      },
      close: function () { if (ctx && ctx.close) { try { ctx.close(); } catch (e) {} } ctx = null; },
      can: function () { return !!AC; }
    };
  }

  // ---- the frame: everything a function of the show's time ----
  function sceneAt(show, t) {
    var s = show.scenes;
    for (var i = s.length - 1; i >= 0; i--) if (t >= s[i].start) return s[i];
    return s[0];
  }
  function stageOf(c, w, h, col, fam) {
    var wide = w / h >= 1.15;
    return { c: c, w: w, h: h, wide: wide, u: wide ? Math.min(w / 100, h / 56.25) : Math.min(w / 62, h / 92), col: col, fam: fam };
  }
  // the players on a row in a box: heads in a row, names under the feet
  function membersIn(S, box, k, maxR, maxName) {
    var r = Math.min(box.h * 0.58 / 4.5, box.w * 0.92 / Math.max(1, k) / 3.6, maxR), list = [];
    var nameSize = Math.min(box.h * 0.17, maxName, r * 1.9);
    for (var j = 0; j < k; j++) {
      var y = box.y + box.h * 0.08 + r * 1.05;
      list.push({ x: box.x + box.w * (j + 0.5) / k, y: y, r: r, nameY: y + r * 3.4 + nameSize * 0.95, nameSize: nameSize, nameW: box.w * 0.94 / k });
    }
    return list;
  }
  function lerpPos(a, b, u) {
    return { x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), r: lerp(a.r, b.r, u), nameY: lerp(a.nameY, b.nameY, u), nameSize: lerp(a.nameSize, b.nameSize, u), nameW: lerp(a.nameW, b.nameW, u) };
  }
  // the face-off's plates: one per side, edge to edge, room for VS between
  function platesOf(S, n) {
    var out = [], gap = (S.wide ? 13 : 11) * S.u, i;
    if (S.wide) {
      var pw = (S.w - gap * (n - 1)) / n;
      for (i = 0; i < n; i++) out.push({ x: i * (pw + gap), y: S.h * 0.2, w: pw, h: S.h * 0.6 });
    } else {
      var ph = (S.h * 0.78 - gap * (n - 1)) / n;
      for (i = 0; i < n; i++) out.push({ x: 0, y: S.h * 0.11 + i * (ph + gap), w: S.w, h: ph });
    }
    return out;
  }
  function plateSkew(S) { return (S.wide ? 4 : 2.5) * S.u; }
  function faceoffPos(S, info) {
    var pl = platesOf(S, info.sides.length), sk = plateSkew(S);
    return info.sides.map(function (sd, s) {
      var p = pl[s];
      return membersIn(S, { x: p.x + sk * 1.4, y: p.y, w: p.w - sk * 2.8, h: p.h }, sd.ids.length, (S.wide ? 4.2 : 3.6) * S.u, (S.wide ? 7 : 5.6) * S.u);
    });
  }
  // the fight: the table in the middle, the sides on either end of it
  function fightLayout(S, info) {
    var n = info.sides.length, tb, boxes = [];
    if (S.wide) {
      var hw = Math.min(S.w * 0.2, S.h * 0.55);
      tb = { x: S.w * 0.5, y: S.h * 0.6, hw: hw, hh: hw * 0.52 };
      var left = [], right = [];
      for (var s = 0; s < n; s++) (s % 2 ? right : left).push(s);
      [[left, 0.015], [right, 0.715]].forEach(function (col) {
        col[0].forEach(function (side, k) {
          var hgt = S.h * 0.62 / col[0].length;
          boxes[side] = { x: S.w * col[1], y: S.h * 0.3 + k * hgt, w: S.w * 0.27, h: hgt };
        });
      });
    } else {
      var hh = Math.min(S.h * 0.17, S.w * 0.8);
      tb = { x: S.w * 0.5, y: S.h * 0.56, hw: hh * 0.52, hh: hh };
      var top = [], bottom = [];
      for (var q = 0; q < n; q++) (q % 2 ? bottom : top).push(q);
      [[top, 0.14], [bottom, 0.76]].forEach(function (row) {
        row[0].forEach(function (side, k) {
          var wid = S.w * 0.94 / row[0].length;
          boxes[side] = { x: S.w * 0.03 + k * wid, y: S.h * row[1], w: wid, h: S.h * 0.23 };
        });
      });
    }
    var pos = info.sides.map(function (sd, s) { return membersIn(S, boxes[s], sd.ids.length, (S.wide ? 3 : 2.6) * S.u, (S.wide ? 4 : 3.4) * S.u); });
    return { tb: tb, pos: pos };
  }
  // the winners: in the middle, big; the others small in the corners (a level match: all in a row)
  function winnerLayout(S, info) {
    var n = info.sides.length, w = info.winner, pos = [];
    if (w === null) {
      var box = S.wide ? { x: S.w * 0.08, y: S.h * 0.34, w: S.w * 0.84, h: S.h * 0.5 } : { x: S.w * 0.03, y: S.h * 0.3, w: S.w * 0.94, h: S.h * 0.42 };
      info.sides.forEach(function (sd, s) {
        var bw = box.w / n;
        pos[s] = membersIn(S, { x: box.x + s * bw, y: box.y, w: bw, h: box.h }, sd.ids.length, 3 * S.u, 4 * S.u);
      });
      return pos;
    }
    var big = S.wide ? { x: S.w * 0.22, y: S.h * 0.3, w: S.w * 0.56, h: S.h * 0.52 } : { x: S.w * 0.04, y: S.h * 0.26, w: S.w * 0.92, h: S.h * 0.42 };
    pos[w] = membersIn(S, big, info.sides[w].ids.length, (S.wide ? 4.6 : 4) * S.u, (S.wide ? 5.4 : 4.6) * S.u);
    var k = 0;
    info.sides.forEach(function (sd, s) {
      if (s === w) return;
      var corner = S.wide ? { x: k % 2 ? S.w * 0.79 : S.w * 0.01, y: S.h * (0.48 - 0.2 * Math.floor(k / 2)), w: S.w * 0.2, h: S.h * 0.34 }
        : { x: k % 2 ? S.w * 0.52 : S.w * 0.02, y: S.h * (0.72 - 0.12 * Math.floor(k / 2)), w: S.w * 0.46, h: S.h * 0.22 };
      pos[s] = membersIn(S, corner, sd.ids.length, 2.2 * S.u, 3 * S.u);
      k += 1;
    });
    return pos;
  }
  function eventLabel(show, e) {
    if (e.kind === "intro") return T("nightShow.eyebrow");
    if (e.kind === "finale") return T("nightShow.finaleTitle");
    var info = show.info[e.m];
    return T("nightShow.matchOf", { n: info.n, total: info.total });
  }
  function versusLine(info) { return info.sides.map(function (sd) { return sd.label; }).join(" " + T("nightShow.vs") + " "); }
  function gameLine(info) { return info.game + (info.raceTo ? " · " + T("nightShow.raceTo", { n: info.raceTo }) : ""); }
  function headline(info) {
    if (info.winner === null) return T("nightShow.level");
    var sd = info.sides[info.winner];
    return TP("nightShow.wins", sd.ids.length, { names: sd.label });
  }
  function scoreLine(info) {
    var f = finalScores(info);
    if (info.winner === null) return f.join(" – ");
    return [f[info.winner]].concat(f.filter(function (x, s) { return s !== info.winner; })).join(" – ");
  }
  function captionOf(show, sc) {
    var night = show.night;
    if (sc.kind === "intro") return night.title + " · " + night.players.map(function (p) { return p.short || p.name; }).join(", ");
    if (sc.kind === "finale") return T("nightShow.finaleTitle") + " " + show.stats.map(function (c) { return c.label + ": " + c.main + (c.value ? " (" + c.value + ")" : ""); }).join(" · ");
    var info = show.info[sc.m], head = T("nightShow.matchOf", { n: info.n, total: info.total });
    if (sc.kind === "changes") {
      var ch = info.changes, bits = [];
      if (ch.inIds.length) bits.push(T("nightShow.comesIn", { names: ch.inIds.map(info.nameOf).join(", ") }));
      if (ch.outIds.length) bits.push(T("nightShow.sitsDown", { names: ch.outIds.map(info.nameOf).join(", ") }));
      return T("nightShow.nextUp") + ", " + head + ": " + bits.join(" · ");
    }
    if (sc.kind === "winner") return headline(info) + " " + scoreLine(info);
    return head + ": " + versusLine(info) + " · " + gameLine(info);
  }

  function drawBackground(S, tt) {
    var c = S.c, col = S.col;
    var g = c.createRadialGradient(S.w * 0.5, S.h * 0.3, 0, S.w * 0.5, S.h * 0.3, Math.max(S.w, S.h) * 0.8);
    g.addColorStop(0, rgbs(col.glow)); g.addColorStop(1, rgbs(col.bg));
    c.fillStyle = g; c.fillRect(0, 0, S.w, S.h);
    // two slow beams from the floor
    for (var k = 0; k < 2; k++) {
      var x0 = k ? S.w * 0.86 : S.w * 0.14, ang = (k ? -1 : 1) * (0.22 + 0.16 * Math.sin(tt * 0.45 + k * 1.7)), xt = x0 + Math.tan(ang) * S.h;
      var bg = c.createLinearGradient(0, S.h, 0, 0);
      bg.addColorStop(0, rgbs(col.accent, col.dark ? 0.13 : 0.08)); bg.addColorStop(1, rgbs(col.accent, 0));
      c.beginPath(); c.moveTo(x0 - S.w * 0.015, S.h); c.lineTo(x0 + S.w * 0.015, S.h); c.lineTo(xt + S.w * 0.11, 0); c.lineTo(xt - S.w * 0.11, 0); c.closePath();
      c.fillStyle = bg; c.fill();
    }
    var v = c.createRadialGradient(S.w / 2, S.h / 2, Math.min(S.w, S.h) * 0.35, S.w / 2, S.h / 2, Math.max(S.w, S.h) * 0.75);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, col.dark ? "rgba(0,0,0,0.45)" : "rgba(0,0,0,0.08)");
    c.fillStyle = v; c.fillRect(0, 0, S.w, S.h);
  }
  function eyebrow(S, s, y, alpha) {
    text(S, String(s).toLocaleUpperCase(), S.w / 2, y, (S.wide ? 2.5 : 2.6) * S.u, { color: rgbs(S.col.accent), weight: 800, spacing: S.u * 0.35, alpha: alpha, maxW: S.w * 0.9 });
  }
  function drawIntro(S, show, lt) {
    var night = show.night, u = S.u, players = night.players, shown = Math.min(players.length, 12);
    eyebrow(S, T("nightShow.eyebrow"), S.h * 0.15, win(lt, 0.1, 0.4));
    var tp = easeOut(win(lt, 0.45, 0.45));
    text(S, night.title, S.w / 2, S.h * 0.26 + (1 - tp) * 4 * u, (S.wide ? 6 : 5.4) * u, { weight: 900, alpha: tp, maxW: S.w * 0.92, shadow: true });
    var facts = [TP("nightShow.players", players.length, { n: players.length }), TP("nightShow.matches", night.matches.length, { n: night.matches.length }), TP("nightShow.games", night.rackCount, { n: night.rackCount })].join(" · ");
    text(S, facts, S.w / 2, S.h * 0.355, (S.wide ? 2.8 : 2.9) * u, { color: rgbs(S.col.dim), weight: 700, alpha: win(lt, 1.0, 0.4), maxW: S.w * 0.92 });
    var perRow = S.wide ? (shown <= 6 ? shown : Math.ceil(shown / 2)) : Math.min(3, shown), rows = Math.ceil(shown / perRow);
    var top = S.h * (S.wide ? 0.43 : 0.42), rowH = (S.h * 0.95 - top) / rows;
    for (var i = 0; i < shown; i++) {
      var row = Math.floor(i / perRow), inRow = row === rows - 1 ? shown - row * perRow : perRow, k = i - row * perRow;
      var spot = membersIn(S, { x: S.w * 0.04 + (S.w * 0.92) * k / inRow, y: top + row * rowH, w: S.w * 0.92 / inRow, h: rowH }, 1, (S.wide ? 3.4 : 3.2) * u, (S.wide ? 3.6 : 3.4) * u)[0];
      var pop = backOut(win(lt, 1.4 + 0.3 * i, 0.4));
      if (pop <= 0) continue;
      var p = players[i];
      token(S, spot.x, spot.y + (1 - pop) * spot.r, spot.r * pop, { body: p.color, band: lighten(p.color, 0.6), face: 0, lean: Math.sin(lt * 2.4 + i) * 0.15 });
      pill(S, p.short || p.name, spot.x, spot.nameY, spot.nameSize, p.color, inkOn(p.color), { maxW: spot.nameW, alpha: c01(pop) });
    }
    if (players.length > shown) pill(S, T("nightShow.more", { n: players.length - shown }), S.w * 0.94, S.h * 0.95, 2.4 * u, rgbs(S.col.card), rgbs(S.col.text), { align: "right", alpha: win(lt, 1.4 + 0.3 * shown, 0.4) });
  }
  function badgeRow(S, list, y, alpha) {
    if (!list.length) return;
    var size = (S.wide ? 2.4 : 2.6) * S.u, gap = 1.5 * S.u, widths = list.map(function (s) { return measure(S, s, size, 800) + size * 1.1; });
    var sum = widths.reduce(function (a, b) { return a + b; }, 0) + gap * (list.length - 1);
    if (sum > S.w * 0.94) { size *= S.w * 0.94 / sum; widths = list.map(function (s) { return measure(S, s, size, 800) + size * 1.1; }); sum = S.w * 0.94; }
    var x = (S.w - sum) / 2;
    list.forEach(function (s, i) {
      pill(S, s, x, y, size, rgbs(S.col.card), rgbs(S.col.text), { align: "left", ring: rgbs(S.col.accent), alpha: alpha });
      x += widths[i] + gap;
    });
  }
  function drawChanges(S, show, info, lt) {
    var ch = info.changes, u = S.u, by = show.byId;
    eyebrow(S, T("nightShow.nextUp") + " · " + T("nightShow.matchOf", { n: info.n, total: info.total }), S.h * 0.1, win(lt, 0, 0.3));
    var badges = [];
    if (ch.winnerStayed) badges.push(T("nightShow.winnerStays"));
    if (ch.partnersSwitched) badges.push(T("nightShow.partnersSwitched"));
    if (ch.gap) badges.push(T("nightShow.later", { n: ch.gap }));
    badgeRow(S, badges, S.h * 0.2, win(lt, 0.15, 0.3));
    var row = [];
    ch.outIds.forEach(function (id) { row.push({ id: id, kind: "out" }); });
    ch.stayed.forEach(function (id) { row.push({ id: id, kind: "stay" }); });
    ch.inIds.forEach(function (id) { row.push({ id: id, kind: "in" }); });
    var box = S.wide ? { x: S.w * 0.05, y: S.h * 0.3, w: S.w * 0.9, h: S.h * 0.44 } : { x: S.w * 0.03, y: S.h * 0.28, w: S.w * 0.94, h: S.h * 0.38 };
    var spots = membersIn(S, box, row.length, (S.wide ? 3.4 : 3) * u, (S.wide ? 3.4 : 3.2) * u), ki = 0;
    row.forEach(function (it, j) {
      var p = by[it.id] || { color: "#888888", name: it.id }, sp = spots[j], x = sp.x, y = sp.y, r = sp.r, a = 1;
      if (it.kind === "in") { var pin = backOut(win(lt, 0.3 + 0.12 * ki, 0.6)); x = lerp(S.w + r * 3, sp.x, pin); ki += 1; }
      if (it.kind === "out") { var po = easeInOut(win(lt, 0.9, 0.8)); x = sp.x - po * S.w * 0.18; y = sp.y + po * S.h * 0.05; r = sp.r * (1 - 0.25 * po); a = 1 - 0.8 * po; }
      token(S, x, y, r, { body: p.color, band: lighten(p.color, 0.6), face: it.kind === "in" ? -1 : it.kind === "out" ? -1 : 0, lean: Math.sin(lt * 2.4 + j) * 0.12, alpha: a });
      pill(S, p.short || p.name, x, sp.nameY + (y - sp.y), sp.nameSize * (r / sp.r), p.color, inkOn(p.color), { maxW: sp.nameW, alpha: a });
    });
    var lines = [];
    if (ch.inIds.length) lines.push([T("nightShow.comesIn", { names: ch.inIds.map(info.nameOf).join(", ") }), GREEN, 0.5]);
    if (ch.outIds.length) lines.push([T("nightShow.sitsDown", { names: ch.outIds.map(info.nameOf).join(", ") }), rgbs(S.col.dim), 1.0]);
    lines.forEach(function (ln, k) { text(S, ln[0], S.w / 2, S.h * (0.84 + 0.075 * k), (S.wide ? 3.2 : 3.2) * u, { color: ln[1], weight: 800, alpha: win(lt, ln[2], 0.3), maxW: S.w * 0.92, stroke: S.col.dark ? "rgba(0,0,0,0.5)" : null }); });
  }
  function drawPlate(S, pl, dx, color, alpha) {
    var c = S.c, sk = plateSkew(S);
    if (alpha <= 0) return;
    c.save();
    c.globalAlpha *= c01(alpha);
    c.translate(dx, 0);
    c.beginPath();
    if (S.wide) { c.moveTo(pl.x + sk, pl.y); c.lineTo(pl.x + pl.w + sk, pl.y); c.lineTo(pl.x + pl.w - sk, pl.y + pl.h); c.lineTo(pl.x - sk, pl.y + pl.h); }
    else { c.moveTo(pl.x - 2, pl.y + sk); c.lineTo(pl.x + pl.w + 2, pl.y); c.lineTo(pl.x + pl.w + 2, pl.y + pl.h - sk); c.lineTo(pl.x - 2, pl.y + pl.h); }
    c.closePath();
    var g = c.createLinearGradient(0, pl.y, 0, pl.y + pl.h);
    g.addColorStop(0, lighten(color, 0.12)); g.addColorStop(1, darken(color, 0.38));
    c.shadowColor = "rgba(0,0,0,0.45)"; c.shadowBlur = S.u * 2;
    c.fillStyle = g; c.fill();
    c.shadowColor = "transparent";
    c.lineWidth = Math.max(2, S.u * 0.35); c.strokeStyle = "rgba(255,255,255,0.4)"; c.stroke();
    c.clip();
    c.fillStyle = "rgba(255,255,255,0.06)";
    for (var k = -2; k < 8; k++) {
      var x = pl.x + k * pl.w / 5;
      c.beginPath(); c.moveTo(x, pl.y + pl.h); c.lineTo(x + pl.w * 0.08, pl.y + pl.h); c.lineTo(x + pl.w * 0.08 + pl.h * 0.5, pl.y); c.lineTo(x + pl.h * 0.5, pl.y); c.closePath(); c.fill();
    }
    c.restore();
  }
  // where a plate is while it slides in (p 0 -> 1) from its own edge
  function plateShift(S, pl, s, p) {
    var from = s % 2 === 0 ? -1 : 1, sk = plateSkew(S) * 2;
    return (1 - p) * (from < 0 ? -(pl.x + pl.w + sk) : (S.w - pl.x + sk));
  }
  function faceOf(S, x) { return x < S.w / 2 - 1 ? 1 : x > S.w / 2 + 1 ? -1 : 0; }
  function drawFaceoffContent(S, info, lt, slide, fade) {
    var pl = platesOf(S, info.sides.length), pos = faceoffPos(S, info);
    info.sides.forEach(function (sd, s) {
      var dx = plateShift(S, pl[s], s, slide(s));
      drawPlate(S, pl[s], dx, sd.color, fade);
      pos[s].forEach(function (sp, j) {
        var x = sp.x + dx, f = S.wide ? faceOf(S, sp.x) : 0;
        token(S, x, sp.y + Math.sin(lt * 3 + j + s) * sp.r * 0.06, sp.r, { body: sd.color, band: colorOf(info, sd.ids[j]), face: f, lean: 0, alpha: fade });
        text(S, sd.names[j], x, sp.nameY, sp.nameSize, { color: "#ffffff", weight: 900, maxW: sp.nameW, shadow: true, alpha: fade });
      });
    });
    return pl;
  }
  function colorOf(info, id) { return info.colors && info.colors[id] ? info.colors[id] : "#ffffff"; }
  function drawFaceoff(S, show, info, lt) {
    var u = S.u, n = info.sides.length;
    text(S, T("nightShow.matchOf", { n: info.n, total: info.total }) + (info.time ? " · " + info.time : ""), S.w / 2, S.h * (S.wide ? 0.1 : 0.055), (S.wide ? 3 : 2.8) * u, { color: rgbs(S.col.dim), weight: 800, alpha: win(lt, 0, 0.3), maxW: S.w * 0.9 });
    var pl = drawFaceoffContent(S, info, lt, function (s) { return backOut(win(lt, 0.05 + 0.15 * s, 0.5)); }, 1);
    for (var s = 0; s < n - 1; s++) {
      var a = pl[s], b = pl[s + 1], x = S.wide ? (a.x + a.w + b.x) / 2 : S.w / 2, y = S.wide ? a.y + a.h / 2 : (a.y + a.h + b.y) / 2;
      var p = win(lt, 0.8 + 0.1 * s, 0.25);
      burst(S, x, y, (S.wide ? 7.5 : 6.4) * u, Math.sin(lt * 1.6) * 0.12 + lt * 0.15, 1 + 2.4 * (1 - easeOut(p)), win(lt, 0.8 + 0.1 * s, 0.08));
    }
    var gp = easeOut(win(lt, 1.6, 0.4));
    text(S, gameLine(info), S.w / 2, S.h * (S.wide ? 0.9 : 0.95) + (1 - gp) * 2 * u, (S.wide ? 3.8 : 3.2) * u, { color: rgbs(S.col.accent), weight: 900, alpha: gp, maxW: S.w * 0.92, stroke: S.col.dark ? "rgba(0,0,0,0.55)" : null });
  }
  // the score at the top: each side's names on its colour, the numbers big
  function drawScoreboard(S, info, shown, bump, alpha) {
    var u = S.u, n = info.sides.length, y = S.h * (S.wide ? 0.12 : 0.065);
    if (alpha <= 0) return;
    if (n === 2) {
      var sz = (S.wide ? 8 : 5.8) * u, gx = sz * 0.8, lab = (S.wide ? 3.2 : 2.6) * u, room = S.w / 2 - gx - sz * 0.75 - 2 * u;
      text(S, String(shown[0]), S.w / 2 - gx, y, sz * (1 + bump[0] * 0.5), { color: rgbs(S.col.text), weight: 900, alpha: alpha, stroke: S.col.dark ? "rgba(0,0,0,0.5)" : null });
      text(S, "–", S.w / 2, y, sz * 0.6, { color: rgbs(S.col.dim), alpha: alpha });
      text(S, String(shown[1]), S.w / 2 + gx, y, sz * (1 + bump[1] * 0.5), { color: rgbs(S.col.text), weight: 900, alpha: alpha, stroke: S.col.dark ? "rgba(0,0,0,0.5)" : null });
      pill(S, info.sides[0].label, S.w / 2 - gx - sz * 0.75, y, lab, info.sides[0].color, "#ffffff", { align: "right", maxW: room, alpha: alpha });
      pill(S, info.sides[1].label, S.w / 2 + gx + sz * 0.75, y, lab, info.sides[1].color, "#ffffff", { align: "left", maxW: room, alpha: alpha });
    } else {
      var size = (S.wide ? 3.4 : 2.6) * u, items = info.sides.map(function (sd, s) { return sd.label + "  " + shown[s]; }), gap = 1.5 * u;
      var widths = items.map(function (s) { return measure(S, s, size, 800) + size * 1.1; }), sum = widths.reduce(function (a, b) { return a + b; }, 0) + gap * (n - 1);
      if (sum > S.w * 0.94) { size *= S.w * 0.94 / sum; widths = items.map(function (s) { return measure(S, s, size, 800) + size * 1.1; }); sum = S.w * 0.94; }
      var x = (S.w - sum) / 2;
      items.forEach(function (s, k) { pill(S, s, x, y, size * (1 + bump[k] * 0.3), info.sides[k].color, "#ffffff", { align: "left", alpha: alpha }); x += widths[k] + gap; });
    }
    text(S, gameLine(info), S.w / 2, y + (S.wide ? 6.4 : 4.8) * u, (S.wide ? 2.5 : 2.3) * u, { color: rgbs(S.col.dim), weight: 700, alpha: alpha, maxW: S.w * 0.9 });
  }
  // the score so far, and the shot on now, at a time of the fight
  function fightNow(info, lt) {
    var shown = info.sides.map(function (sd) { return info.points ? 0 : sd.base; }), bump = info.sides.map(function () { return 0; }), active = null, hits = [];
    info.strikes.forEach(function (st, j) {
      var s0 = info.strikeStart + j * info.sw, q = (lt - s0) / info.sw, hitAt = s0 + 0.72 * info.sw;
      if (lt >= hitAt) { shown[st.side] += st.add; bump[st.side] = Math.max(bump[st.side], 1 - c01((lt - hitAt) / 0.35)); hits.push({ j: j, age: lt - hitAt, st: st }); }
      if (q >= 0 && q < 1) active = { j: j, q: q, st: st };
    });
    return { shown: shown, bump: bump, active: active, hits: hits };
  }
  function shotPath(info, F, st) {
    var tb = F.tb, side = F.pos[st.side], ax = 0, ay = 0;
    side.forEach(function (p) { ax += p.x; ay += p.y + p.r * 2; });
    ax /= side.length; ay /= side.length;
    var dx = ax - tb.x, dy = ay - tb.y, L = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= L; dy /= L;
    var reach = Math.min(Math.abs(dx) > 1e-6 ? tb.hw / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? tb.hh / Math.abs(dy) : Infinity);
    var cb = [tb.x + dx * reach * 0.62, tb.y + dy * reach * 0.62];
    var ob = [tb.x + (rnd(st.seed) - 0.5) * tb.hw * 0.5 - dx * Math.min(tb.hw, tb.hh) * 0.15, tb.y + (rnd(st.seed + 1) - 0.5) * tb.hh * 0.5 - dy * Math.min(tb.hw, tb.hh) * 0.15];
    var far = pocketsOf(tb).filter(function (p) { return p[0] * dx + p[1] * dy < -1e-6; });
    if (!far.length) far = pocketsOf(tb);
    var pk = far[Math.floor(rnd(st.seed + 2) * far.length) % far.length];
    var pocket = [tb.x + pk[0], tb.y + pk[1]], br = Math.min(tb.hw, tb.hh) * 0.085;
    var ux = pocket[0] - ob[0], uy = pocket[1] - ob[1], ul = Math.sqrt(ux * ux + uy * uy) || 1;
    return { cb: cb, ob: ob, pocket: pocket, contact: [ob[0] - ux / ul * br * 2, ob[1] - uy / ul * br * 2], br: br, dir: [dx, dy] };
  }
  function drawFightTable(S, info, F, lt, alpha) {
    var tb = F.tb, br = Math.min(tb.hw, tb.hh) * 0.085, long = tb.hw >= tb.hh;
    table(S, tb, alpha);
    // the rack, broken
    var bp = easeOut(win(lt, 0.5, 0.45)), fade = (1 - win(lt, 0.85, 0.3)) * alpha, nums = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5], b = 0;
    if (fade > 0) {
      for (var row = 0; row < 4; row++) {
        for (var k = 0; k <= row; k++) {
          var along = (row - 1.5) * 1.75 * br, cross = (k - row / 2) * 2.02 * br, x0 = tb.x + (long ? along : cross), y0 = tb.y + (long ? cross : along);
          var ang = rnd(info.n * 31 + b) * Math.PI * 2, dist = (0.35 + rnd(info.n * 31 + b + 17) * 0.5) * Math.min(tb.hw, tb.hh);
          var x = clamp(x0 + Math.cos(ang) * dist * bp, tb.x - tb.hw + br, tb.x + tb.hw - br), y = clamp(y0 + Math.sin(ang) * dist * bp, tb.y - tb.hh + br, tb.y + tb.hh - br);
          ball(S, x, y, br, nums[b], fade);
          b += 1;
        }
      }
      var cp = win(lt, 0.3, 0.2), start = long ? [tb.x - tb.hw * 0.7, tb.y] : [tb.x, tb.y - tb.hh * 0.7], apex = long ? [tb.x - 2.9 * br, tb.y] : [tb.x, tb.y - 2.9 * br];
      ball(S, lerp(start[0], apex[0], cp), lerp(start[1], apex[1], cp), br, 0, fade * win(lt, 0.15, 0.15));
    }
    return br;
  }
  function drawFight(S, show, info, lt, sc) {
    var u = S.u, F = fightLayout(S, info), fo = faceoffPos(S, info), rush = easeInOut(win(lt, 0, 0.65)), now = fightNow(info, lt);
    // the face-off's plates going back the way they came
    if (lt < 0.45) {
      var pl = platesOf(S, info.sides.length);
      info.sides.forEach(function (sd, s) { drawPlate(S, pl[s], plateShift(S, pl[s], s, 1 - easeIn(win(lt, 0, 0.4))), sd.color, 1 - win(lt, 0.1, 0.35)); });
    }
    var talpha = easeOut(win(lt, 0.1, 0.4));
    var br = drawFightTable(S, info, F, lt, talpha);
    // the shot on now: the cue ball to the ball, the ball to the pocket
    var a = now.active;
    if (a) {
      var P = shotPath(info, F, a.st), q = a.q;
      if (q < 0.72) {
        var obp = easeOut(win(q, 0.5, 0.22)), ox = lerp(P.ob[0], P.pocket[0], obp), oy = lerp(P.ob[1], P.pocket[1], obp);
        ball(S, ox, oy, P.br * (1 - 0.5 * win(q, 0.64, 0.08)), a.st.ball, win(q, 0, 0.12));
      }
      var cbp = win(q, 0.33, 0.17), cx = lerp(P.cb[0], P.contact[0], cbp), cy = lerp(P.cb[1], P.contact[1], cbp);
      if (q > 0.5) { var after = easeOut(win(q, 0.5, 0.3)); cx += (P.contact[0] - P.cb[0]) * 0.12 * after; cy += (P.contact[1] - P.cb[1]) * 0.12 * after; }
      ball(S, cx, cy, P.br, 0, win(q, 0, 0.12) * (1 - win(q, 0.85, 0.15)));
    }
    now.hits.forEach(function (h) { if (h.age < 0.5) { var P = shotPath(info, F, h.st); sparks(S, P.pocket[0], P.pocket[1], h.age, h.st.seed, P.br * 1.6); } });
    // the players: from their plates to their end of the table
    info.sides.forEach(function (sd, s) {
      F.pos[s].forEach(function (fp, j) {
        var sp = lerpPos(fo[s][j], fp, rush), lean = 0, thrust = 0, shake = 0, hop = 0;
        if (a && a.st.side === s) {
          var q = a.q;
          thrust = q < 0.3 ? -0.7 * easeOut(win(q, 0.05, 0.25)) : q < 0.36 ? lerp(-0.7, 1.3, win(q, 0.3, 0.06)) : 1.3 * (1 - easeOut(win(q, 0.36, 0.3)));
          lean = q < 0.3 ? -0.3 * win(q, 0.05, 0.25) : q < 0.5 ? lerp(-0.3, 1, win(q, 0.3, 0.06)) : 1 - win(q, 0.5, 0.3);
        }
        now.hits.forEach(function (h) {
          if (h.age > 0.6) return;
          if (h.st.side === s) hop = Math.max(hop, Math.sin(Math.PI * c01(h.age / 0.3)) * 0.45);
          else { shake = Math.sin(h.age * 45) * 0.25 * (1 - c01(h.age / 0.35)); lean = Math.min(lean, -0.6 * (1 - c01(h.age / 0.45))); }
        });
        var face = S.wide ? (sp.x < F.tb.x ? 1 : -1) : (s % 2 ? -1 : 1);
        var y = sp.y - hop * sp.r + Math.sin(lt * 3 + j + s) * sp.r * 0.05;
        token(S, sp.x + shake * sp.r, y, sp.r, { body: sd.color, band: colorOf(info, sd.ids[j]), face: face, lean: lean, thrust: thrust });
        text(S, sd.names[j], sp.x, sp.nameY, sp.nameSize, { color: "#ffffff", weight: 900, maxW: sp.nameW, shadow: true, alpha: 1 - win(lt, 0, 0.3) });
        pill(S, sd.names[j], sp.x, sp.nameY, sp.nameSize, sd.color, "#ffffff", { maxW: sp.nameW, alpha: win(lt, 0.2, 0.3) });
      });
    });
    drawScoreboard(S, info, now.shown, now.bump, win(lt, 0.3, 0.4));
    // "+1" over the scorer's number
    now.hits.forEach(function (h) {
      if (h.age > 0.8 || info.sides.length !== 2) return;
      var sz = (S.wide ? 8 : 5.8) * u, x = S.w / 2 + (h.st.side === 0 ? -1 : 1) * sz * 0.8, y = S.h * (S.wide ? 0.12 : 0.065) + sz * 0.7 - easeOut(h.age / 0.8) * 3 * u;
      text(S, "+" + h.st.add, x + (h.st.side === 0 ? -1 : 1) * sz * 0.9, y, 3.2 * u, { color: GREEN, weight: 900, alpha: 1 - c01(h.age / 0.8), stroke: "rgba(0,0,0,0.5)" });
    });
    // the break
    var kp = win(lt, 0.35, 0.3);
    if (lt > 0.35 && lt < 1.3) text(S, T("nightShow.break"), F.tb.x, F.tb.y - F.tb.hh - 3.5 * u, (S.wide ? 5 : 4.2) * u * backOut(kp), { color: rgbs(S.col.accent), weight: 900, italic: true, alpha: 1 - win(lt, 1.05, 0.25), stroke: "rgba(0,0,0,0.55)" });
    return br;
  }
  function drawWinner(S, show, info, lt) {
    var u = S.u, F = fightLayout(S, info), WL = winnerLayout(S, info), mv = easeInOut(win(lt, 0, 0.6)), w = info.winner, gold = S.col.dark ? GOLD : rgbs(S.col.accent);
    var final = finalScores(info);
    drawFightTable(S, info, F, 9, 1 - win(lt, 0, 0.45));
    drawScoreboard(S, info, final, info.sides.map(function () { return 0; }), 1 - win(lt, 0, 0.3));
    var center = null;
    if (w !== null) {
      var wp = WL[w], cx = 0;
      wp.forEach(function (p) { cx += p.x; });
      center = { x: cx / wp.length, y: wp[0].y };
      spotlight(S, center.x, center.y + wp[0].r * 3.4, Math.max(wp.length * wp[0].r * 2.6, 12 * u), win(lt, 0.15, 0.45));
    }
    // the others first (behind), then the winners
    var order = info.sides.map(function (sd, s) { return s; }).filter(function (s) { return s !== w; });
    if (w !== null) order.push(w);
    order.forEach(function (s) {
      var sd = info.sides[s], isW = s === w;
      F.pos[s].forEach(function (fp, j) {
        var sp = lerpPos(fp, WL[s][j], mv), a = isW || w === null ? 1 : lerp(1, 0.55, mv);
        var hop = isW ? Math.abs(Math.sin((lt - 0.8) * 5.5)) * 0.25 * win(lt, 0.8, 0.1) : 0;
        var face = isW ? 0 : faceOf(S, sp.x) || 1;
        token(S, sp.x, sp.y - hop * sp.r, sp.r, { body: sd.color, band: colorOf(info, sd.ids[j]), face: face, alpha: a, crown: isW ? win(lt, 0.35, 0.5) : 0, glow: isW ? win(lt, 0.3, 0.5) : 0, lean: isW ? 0 : -0.2 * mv });
        pill(S, sd.names[j], sp.x, sp.nameY, sp.nameSize, sd.color, "#ffffff", { maxW: sp.nameW, alpha: a, ring: isW ? gold : null });
        var r = info.ratings[sd.ids[j]];
        if (r) {
          var ra = win(lt, isW ? 0.9 : 1.2, 0.3) * a, size = sp.nameSize * (isW ? 0.62 : 0.7), y = sp.nameY + sp.nameSize * 1.35;
          var main = T("nightShow.rating", { rating: r.after }), ch = r.change === null ? "" : r.change > 0 ? " ▲" + r.change : r.change < 0 ? " ▼" + -r.change : " ±0";
          var mw = measure(S, main, size, 800), cw = ch ? measure(S, ch, size, 900) : 0, x0 = sp.x - (mw + cw) / 2;
          if (isW) text(S, main, x0, y, size, { align: "left", color: rgbs(S.col.text), weight: 800, alpha: ra });
          if (ch) text(S, ch, isW ? x0 + mw : sp.x, y, size, { align: isW ? "left" : "center", color: r.change > 0 ? GREEN : r.change < 0 ? RED : rgbs(S.col.dim), weight: 900, alpha: ra, stroke: S.col.dark ? "rgba(0,0,0,0.4)" : null });
        }
      });
    });
    var hp = backOut(win(lt, 0.25, 0.45));
    text(S, headline(info), S.w / 2, S.h * (S.wide ? 0.12 : 0.08), (S.wide ? 7 : 5.6) * u * Math.max(0.01, hp), { color: w === null ? rgbs(S.col.dim) : gold, weight: 900, alpha: c01(hp * 2), maxW: S.w * 0.92, stroke: S.col.dark ? "rgba(0,0,0,0.6)" : null, shadow: true });
    text(S, scoreLine(info), S.w / 2, S.h * (S.wide ? 0.235 : 0.165), (S.wide ? 4.6 : 4) * u, { color: rgbs(S.col.text), weight: 900, alpha: win(lt, 0.6, 0.3) });
    var badges = [];
    if (info.skunk) badges.push(T("nightShow.skunk"));
    if (info.stoppedEarly) badges.push(T("nightShow.stoppedEarly"));
    badgeRow(S, badges, S.h * 0.93, win(lt, 1.2, 0.3));
    if (w !== null) confetti(S, lt - 0.3, info.n, 120);
  }
  function drawFinale(S, show, lt) {
    var u = S.u, cards = show.stats, n = cards.length;
    var tp = backOut(win(lt, 0.3, 0.45));
    text(S, T("nightShow.finaleTitle"), S.w / 2, S.h * 0.12, (S.wide ? 6.4 : 5.4) * u * Math.max(0.01, tp), { color: S.col.dark ? GOLD : rgbs(S.col.accent), weight: 900, alpha: c01(tp * 2), maxW: S.w * 0.92, stroke: S.col.dark ? "rgba(0,0,0,0.6)" : null, shadow: true });
    eyebrow(S, show.night.title, S.h * 0.205, win(lt, 0.6, 0.4));
    var cols = S.wide && n > 3 ? 2 : 1, rows = Math.ceil(n / cols), top = S.h * 0.27, area = S.h * 0.69, gap = 1.6 * u;
    var cw = cols === 2 ? S.w * 0.43 : S.w * (S.wide ? 0.62 : 0.92), ch = Math.min(S.h * (show.night.players.length <= 8 ? 0.145 : 0.17), (area - gap * (rows - 1)) / Math.max(1, rows));
    // under the cards, room permitting: everyone, most games won first, with their games won – lost
    var bottom = top + rows * (ch + gap), players = show.night.players.slice().sort(function (a, b) { return (b.won - a.won) || (b.played - a.played); });
    if (players.length <= 8 && S.h * 0.9 - bottom > S.h * 0.18) {
      var spots = membersIn(S, { x: S.w * 0.04, y: bottom + gap * 0.5, w: S.w * 0.92, h: S.h * 0.89 - bottom - gap * 0.5 }, players.length, (S.wide ? 2.4 : 2) * u, (S.wide ? 2.6 : 2.4) * u);
      players.forEach(function (pl, i) {
        var sp = spots[i], pop = backOut(win(lt, 1.3 + 0.7 * n + 0.15 * i, 0.4));
        if (pop <= 0) return;
        token(S, sp.x, sp.y + (1 - pop) * sp.r, sp.r * pop, { body: pl.color, band: lighten(pl.color, 0.6), face: 0, crown: i === 0 && pl.won > 0 ? win(lt, 1.6 + 0.7 * n, 0.5) : 0 });
        pill(S, pl.short || pl.name, sp.x, sp.nameY, sp.nameSize, pl.color, inkOn(pl.color), { maxW: sp.nameW, alpha: c01(pop) });
        text(S, pl.won + " – " + (pl.played - pl.won), sp.x, sp.nameY + sp.nameSize * 1.45, sp.nameSize * 0.85, { color: rgbs(S.col.text), weight: 900, alpha: c01(pop) });
      });
    }
    cards.forEach(function (cd, k) {
      var col = k % cols, row = Math.floor(k / cols), p = easeOut(win(lt, 1.3 + 0.7 * k, 0.45));
      if (p <= 0) return;
      var x = cols === 2 ? S.w / 2 + (col ? gap / 2 : -gap / 2 - cw) : (S.w - cw) / 2, y = top + row * (ch + gap) + (1 - p) * 3 * u, c = S.c;
      c.save();
      c.globalAlpha *= p;
      rr(c, x, y, cw, ch, Math.min(ch * 0.25, 2 * u));
      c.fillStyle = rgbs(S.col.card, 0.92);
      c.shadowColor = "rgba(0,0,0,0.35)"; c.shadowBlur = 2 * u; c.shadowOffsetY = 0.4 * u;
      c.fill();
      c.shadowColor = "transparent";
      c.lineWidth = Math.max(2, 0.3 * u); c.strokeStyle = k === 0 ? rgbs(S.col.accent) : rgbs(S.col.dim, 0.35); c.stroke();
      c.restore();
      var pad = Math.min(ch * 0.18, 2 * u), vw = cd.value ? Math.min(cw * 0.36, measure(S, cd.value, ch * 0.36, 900) + pad) : 0;
      text(S, cd.label, x + pad, y + ch * 0.3, ch * 0.2, { align: "left", color: rgbs(S.col.dim), weight: 800, alpha: p, maxW: cw - 2 * pad });
      text(S, cd.main, x + pad, y + ch * 0.68, ch * 0.32, { align: "left", color: rgbs(S.col.text), weight: 900, alpha: p, maxW: cw - 2 * pad - vw });
      if (cd.value) text(S, cd.value, x + cw - pad, y + ch * 0.62, ch * 0.36, { align: "right", color: rgbs(S.col.accent), weight: 900, alpha: p, maxW: cw * 0.36 });
    });
    confetti(S, lt - 0.2, 999, 90);
  }
  function drawWipe(S, show, tt) {
    var c = S.c;
    for (var i = 1; i < show.events.length; i++) {
      var e = show.events[i], d = tt - e.t;
      if (Math.abs(d) >= WIPE) continue;
      var p = (d + WIPE) / (2 * WIPE), BW = 1.6 * S.w, SK = 0.2 * S.w, L = -SK + p * (S.w + BW + 2 * SK);
      c.save();
      c.beginPath(); c.moveTo(L - BW + SK, 0); c.lineTo(L + SK, 0); c.lineTo(L, S.h); c.lineTo(L - BW, S.h); c.closePath();
      c.fillStyle = rgbs(S.col.accent); c.fill();
      c.clip();
      c.fillStyle = rgbs(mixRgb(S.col.accent, [0, 0, 0], 0.25));
      c.beginPath(); c.moveTo(L - BW + SK, 0); c.lineTo(L - BW + SK + 1.2 * S.u, 0); c.lineTo(L - BW + 1.2 * S.u, S.h); c.lineTo(L - BW, S.h); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(L + SK - 1.2 * S.u, 0); c.lineTo(L + SK, 0); c.lineTo(L, S.h); c.lineTo(L - 1.2 * S.u, S.h); c.closePath(); c.fill();
      text(S, eventLabel(show, e).toLocaleUpperCase(), S.w / 2, S.h / 2, (S.wide ? 7 : 5.6) * S.u, { color: rgbs(S.col.onAccent), weight: 900, italic: true, maxW: S.w * 0.9, spacing: 0.3 * S.u });
      c.restore();
      return;
    }
  }
  function drawFooter(S, show, kind) {
    if (!S.wide) return; // (a phone's tall picture has no room for it; the video is always wide)
    var size = Math.max(9, 1.6 * S.u), y = S.h - size * 1.1;
    if (kind !== "intro" && kind !== "finale") text(S, show.night.title, size * 0.9, y, size, { align: "left", color: rgbs(S.col.dim), weight: 700, alpha: 0.7, maxW: S.w * 0.5 });
    text(S, "Pool Master Counter", S.w - size * 0.9, y, size, { align: "right", color: rgbs(S.col.dim), weight: 700, alpha: 0.7 });
  }
  function render(c, w, h, show, tt, col, fam) {
    var S = stageOf(c, w, h, col, fam);
    drawBackground(S, tt);
    if (!show) return null;
    var sc = sceneAt(show, tt), lt = tt - sc.start, info = sc.m >= 0 ? show.info[sc.m] : null;
    // the slam of VS shakes the picture a moment
    var shake = sc.kind === "faceoff" ? (1 - win(lt, 0.85, 0.3)) * (lt >= 0.85 ? 1 : 0) * 0.9 * S.u : 0;
    c.save();
    if (shake) c.translate(Math.sin(lt * 90) * shake, Math.cos(lt * 71) * shake * 0.6);
    if (sc.kind === "intro") drawIntro(S, show, lt);
    else if (sc.kind === "changes") drawChanges(S, show, info, lt);
    else if (sc.kind === "faceoff") drawFaceoff(S, show, info, lt);
    else if (sc.kind === "fight") drawFight(S, show, info, lt, sc);
    else if (sc.kind === "winner") drawWinner(S, show, info, lt);
    else drawFinale(S, show, lt);
    c.restore();
    drawFooter(S, show, sc.kind);
    drawWipe(S, show, tt);
    return sc;
  }

  function el(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
  function btn(cls, parent) { var b = el("button", "pmc-ns-btn" + (cls ? " " + cls : ""), parent); b.type = "button"; return b; }
  // the video's format: MP4 where the browser makes one (Safari), else WebM
  var TYPES = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  function videoType() {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    for (var i = 0; i < TYPES.length; i++) { try { if (MediaRecorder.isTypeSupported(TYPES[i])) return TYPES[i]; } catch (e) {} }
    return "";
  }
  var VIDEO_W = 1280, VIDEO_H = 720;

  function mount(root, night, opts) {
    opts = opts || {};
    var dead = false, show = null, nightNow = null, t = 0, playing = false, rate = 1, raf = 0, lastNow = 0;
    var W = 0, H = 0, dpr = 1, col = null, fam = "sans-serif", ro = null, lastW = 0;
    var soundOn = false, soundTouched = false, exporting = null, lastVideo = null, lastScene = null, pending = null, shownTime = "";
    function use() { words = opts; }
    function volume() { var v = typeof opts.volume === "function" ? Number(opts.volume()) : 0.8; return isFinite(v) ? c01(v) : 0.8; }
    // (🔊 tapped on while the app's sounds are off: a moderate level all the same)
    var sound = makeSound(function () { return (volume() || 0.6) * 0.9; });

    root.innerHTML = "";
    root.classList.add("pmc-ns");
    var empty = el("p", "pmc-ns-empty", root);
    var body = el("div", "pmc-ns-body", root);
    var stage = el("div", "pmc-ns-stage", body);
    stage.tabIndex = 0;
    stage.setAttribute("role", "img");
    var canvas = el("canvas", "", stage);
    var ctx = canvas.getContext("2d");
    var big = btn("pmc-ns-big", stage);
    var track = el("div", "pmc-ns-track", body);
    track.tabIndex = 0;
    track.setAttribute("role", "slider");
    track.setAttribute("aria-valuemin", "0");
    var fillEl = el("div", "pmc-ns-fill", track);
    var marks = el("div", "pmc-ns-marks", track);
    var knob = el("div", "pmc-ns-knob", track);
    var bar = el("div", "pmc-ns-bar", body);
    var prevB = btn("pmc-ns-prev", bar), playB = btn("pmc-ns-play", bar), nextB = btn("pmc-ns-next", bar);
    prevB.textContent = "⏮"; nextB.textContent = "⏭";
    var timeEl = el("span", "pmc-ns-time", bar);
    var speeds = el("span", "pmc-ns-speeds", bar);
    speeds.setAttribute("role", "group");
    var speedBtns = [1, 2, 4].map(function (n) {
      var b = btn("pmc-ns-speed", speeds);
      b.textContent = n + "×";
      b.addEventListener("click", function () { setSpeed(n); });
      return { n: n, b: b };
    });
    var soundB = btn("pmc-ns-sound", bar);
    var saveB = btn("pmc-ns-save", bar);
    var xbox = el("div", "pmc-ns-export", body);
    xbox.hidden = true;
    xbox.setAttribute("role", "status");
    var xprog = el("div", "pmc-ns-prog", xbox), xfill = el("i", "", xprog);
    var xmsg = el("span", "pmc-ns-msg", xbox);
    var xbtn = btn("pmc-ns-xbtn", xbox);
    var hint = el("p", "pmc-ns-hint", body);
    var live = el("p", "pmc-ns-live", body);
    live.setAttribute("aria-live", "polite");

    function readColors() {
      var cs = getComputedStyle(root);
      function v(name, fb) { return rgbOf(cs.getPropertyValue(name), fb); }
      col = { bg: v("--bg-panel", "#241010"), glow: v("--bg-glow", "#3a1212"), text: v("--text", "#f6efe9"), dim: v("--text-dim", "#c9a2a2"), accent: v("--accent", "#e8b923"), onAccent: v("--on-accent", "#241a00"), card: v("--bg-card", "#2e1414"), felt: v("--felt", "#5c0f14") };
      col.dark = lum(col.bg) < 0.45;
      // (a felt too light for white balls - a light theme's - is green, as a table's)
      if (lum(col.felt) > 0.3) col.felt = hexRgb("#1d6b45");
      fam = cs.fontFamily || "sans-serif";
    }
    function renderChrome() {
      use();
      empty.textContent = T("nightShow.empty");
      stage.setAttribute("aria-label", T("nightShow.aria"));
      track.setAttribute("aria-label", T("nightShow.timeline"));
      prevB.setAttribute("aria-label", T("nightShow.prev")); prevB.title = T("nightShow.prev");
      nextB.setAttribute("aria-label", T("nightShow.next")); nextB.title = T("nightShow.next");
      speeds.setAttribute("aria-label", T("nightShow.speedAria"));
      saveB.textContent = T("nightShow.saveVideo");
      hint.textContent = T("nightShow.hint");
      marks.innerHTML = "";
      if (show) {
        show.events.forEach(function (e) {
          var m = el("button", "pmc-ns-mark pmc-ns-mark-" + e.kind, marks);
          m.type = "button";
          m.style.left = (100 * e.t / show.total) + "%";
          var label = eventLabel(show, e) + (e.kind === "match" ? ": " + versusLine(show.info[e.m]) : "");
          m.setAttribute("aria-label", label); m.title = label;
          m.addEventListener("pointerdown", function (ev) { ev.stopPropagation(); });
          m.addEventListener("click", function (ev) { ev.stopPropagation(); seek(e.t); });
        });
      }
      updateUI(true);
    }
    function updateUI(force) {
      var total = show ? show.total : 0, pct = total ? 100 * t / total : 0;
      fillEl.style.width = pct + "%";
      knob.style.left = pct + "%";
      var tt = mmss(t) + " / " + mmss(total);
      if (force || tt !== shownTime) {
        shownTime = tt;
        timeEl.textContent = tt;
        track.setAttribute("aria-valuemax", String(Math.round(total)));
        track.setAttribute("aria-valuenow", String(Math.round(t)));
        track.setAttribute("aria-valuetext", tt);
      }
      var label = playing ? T("nightShow.pause") : T("nightShow.play");
      playB.textContent = playing ? "⏸" : "▶";
      playB.setAttribute("aria-label", label); playB.title = label;
      soundB.textContent = soundOn ? "🔊" : "🔇";
      var sl = soundOn ? T("nightShow.soundOn") : T("nightShow.soundOff");
      soundB.setAttribute("aria-label", sl); soundB.title = sl;
      soundB.setAttribute("aria-pressed", soundOn ? "true" : "false");
      speedBtns.forEach(function (s) { s.b.classList.toggle("pmc-ns-on", s.n === rate); s.b.setAttribute("aria-pressed", s.n === rate ? "true" : "false"); });
      var atEnd = show && t >= show.total - 0.01;
      big.hidden = !!(playing || exporting || !show || (t > 0 && !atEnd));
      big.textContent = atEnd ? T("nightShow.again") : T("nightShow.playNight");
      var busy = !!exporting;
      [prevB, playB, nextB, saveB].concat(speedBtns.map(function (s) { return s.b; })).forEach(function (b) { b.disabled = busy; });
      track.classList.toggle("pmc-ns-busy", busy);
      if (exporting) {
        var p = Math.round(100 * t / Math.max(0.001, total));
        xfill.style.width = p + "%";
        xmsg.textContent = T("nightShow.recording", { pct: p }) + " " + T("nightShow.keepOnScreen");
      }
    }
    function say(kind, message, button) {
      xbox.hidden = false;
      xbox.className = "pmc-ns-export pmc-ns-x-" + kind;
      xprog.hidden = kind !== "busy";
      xmsg.textContent = message;
      xbtn.hidden = !button;
      if (button) xbtn.textContent = button;
    }

    // ---- the canvas ----
    function size() {
      if (exporting) return true;
      var w = Math.floor(stage.clientWidth || root.clientWidth);
      if (!w) return false;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      var vh = window.innerHeight || 800;
      var h = w >= 640 ? Math.min(w * 9 / 16, vh * 0.78) : Math.min(w * 1.25, vh * 0.72);
      W = w; H = Math.round(Math.max(260, h));
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      canvas.style.height = H + "px";
      lastW = w;
      return true;
    }
    function draw() {
      if (dead) return;
      use();
      if (!col) readColors();
      var sc;
      if (exporting) { ctx.setTransform(1, 0, 0, 1, 0, 0); sc = render(ctx, VIDEO_W, VIDEO_H, show, t, col, fam); }
      else {
        if (!W && !size()) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sc = render(ctx, W, H, show, t, col, fam);
      }
      if (sc && sc !== lastScene) { lastScene = sc; live.textContent = captionOf(show, sc); }
      updateUI(false);
    }
    function kick() { if (!raf && !dead) { lastNow = 0; raf = requestAnimationFrame(frame); } }
    function fireCues(a, b) {
      if (!show || b <= a || b - a > 0.6) return;
      show.cues.forEach(function (q) { if (q.t > a && q.t <= b) sound.play(q.s, q.v); });
    }
    function frame(now) {
      raf = 0;
      if (dead) return;
      var dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
      lastNow = now;
      if (playing && show) {
        // (out of sight - a folded panel - it stops; a video being made goes on)
        if (!exporting && !(root.clientWidth > 0)) { playing = false; updateUI(false); return; }
        var t1 = Math.min(show.total, t + dt * rate);
        fireCues(t, t1);
        t = t1;
        if (t >= show.total) {
          if (exporting) { if (!exporting.endAt) exporting.endAt = now + 800; else if (now >= exporting.endAt) stopRecorder(false); }
          else playing = false;
        }
      }
      draw();
      if (playing) raf = requestAnimationFrame(frame);
    }

    // ---- playing ----
    function play() {
      if (!show || exporting) return;
      use();
      sound.ensure(); // (in the tap: a browser lets sound start only from one)
      if (!soundTouched) { soundOn = volume() > 0; sound.mute(!soundOn); }
      if (t >= show.total - 0.01) t = 0;
      playing = true;
      if (!root.contains(document.activeElement)) { try { stage.focus({ preventScroll: true }); } catch (e) {} }
      kick();
      updateUI(false);
    }
    function pause() {
      if (exporting) return;
      playing = false;
      draw();
    }
    function toggle() { if (playing) pause(); else play(); }
    function seek(x) {
      if (!show || exporting) return;
      t = clamp(+x || 0, 0, show.total);
      draw();
    }
    function eventIndex() {
      if (!show) return -1;
      var k = 0;
      show.events.forEach(function (e, i) { if (e.t <= t + 0.001) k = i; });
      return k;
    }
    function next() {
      if (!show || exporting) return;
      var e = show.events.filter(function (x) { return x.t > t + 0.05; })[0];
      seek(e ? e.t : show.total);
      sound.play("tick");
    }
    function prev() {
      if (!show || exporting) return;
      var k = eventIndex(), e = show.events[k];
      seek(t - e.t > 1.2 ? e.t : show.events[Math.max(0, k - 1)].t);
      sound.play("tick");
    }
    function setSpeed(n) {
      if (exporting) return;
      rate = n === 2 || n === 4 ? n : 1;
      updateUI(false);
    }
    function setSound(on) {
      soundTouched = true;
      soundOn = !!on;
      if (soundOn) sound.ensure();
      sound.mute(!soundOn);
      updateUI(false);
    }

    // ---- 🎞️ the video ----
    function recorderProblem() {
      if (typeof MediaRecorder === "undefined" || !canvas.captureStream) return "none";
      return "";
    }
    function saveVideo() {
      use();
      if (!show || exporting) return;
      if (recorderProblem()) { say("msg", T("nightShow.noRecorder")); return; }
      sound.ensure(); // (in the tap)
      // what's on screen is what's recorded: the canvas at the video's size, from the start
      W = 0;
      canvas.width = VIDEO_W; canvas.height = VIDEO_H;
      canvas.style.height = Math.round((stage.clientWidth || VIDEO_W) * VIDEO_H / VIDEO_W) + "px";
      var type = videoType(), stream = null, rec = null;
      try {
        stream = canvas.captureStream(30);
        var audio = sound.record();
        if (audio) audio.getAudioTracks().forEach(function (tr) { stream.addTrack(tr); });
        rec = type ? new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2500000 }) : new MediaRecorder(stream);
      } catch (e) {
        sound.unrecord();
        if (stream) stream.getTracks().forEach(function (tr) { tr.stop(); });
        size(); draw();
        say("msg", T("nightShow.videoFailed"));
        return;
      }
      var chunks = [], job = { rec: rec, stream: stream, type: type, cancelled: false, endAt: 0 };
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        var kind = (rec.mimeType || type || "video/webm").split(";")[0], blob = new Blob(chunks, { type: kind });
        finish(job, blob);
      };
      exporting = job;
      playing = false;
      t = 0;
      draw();
      say("busy", "", T("nightShow.cancel"));
      rec.start(500);
      playing = true;
      kick();
    }
    function stopRecorder(cancelled) {
      var job = exporting;
      if (!job || job.stopping) return;
      job.stopping = true;
      job.cancelled = !!cancelled;
      playing = false;
      try { job.rec.stop(); } catch (e) { finish(job, null); }
    }
    function finish(job, blob) {
      if (job.done) return;
      job.done = true;
      sound.unrecord();
      job.stream.getTracks().forEach(function (tr) { tr.stop(); });
      exporting = null;
      playing = false;
      W = 0;
      if (dead) return;
      size();
      if (pending) { var n = pending.night; pending = null; setNight(n); } else draw();
      if (job.cancelled) { say("msg", T("nightShow.cancelled")); return; }
      if (!blob || !blob.size) { say("msg", T("nightShow.videoFailed")); return; }
      var ext = /mp4/.test(blob.type) ? ".mp4" : ".webm";
      lastVideo = { blob: blob, name: "pool-master-counter-replay-" + (nightNow ? nightNow.day : "night") + ext };
      say("done", T("nightShow.videoReady", { size: (blob.size / 1048576).toFixed(1) + " MB" }), T("nightShow.saveAgain"));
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
      if (exporting) stopRecorder(true);
      else hand(); // (📤 again, from a tap: a share sheet opens from one)
    });

    // ---- taps, keys ----
    big.addEventListener("click", play);
    playB.addEventListener("click", toggle);
    prevB.addEventListener("click", prev);
    nextB.addEventListener("click", next);
    soundB.addEventListener("click", function () { setSound(!soundOn); });
    saveB.addEventListener("click", saveVideo);
    canvas.addEventListener("click", function () { if (!exporting) toggle(); });
    var dragging = false;
    function seekAt(e) {
      var r = track.getBoundingClientRect();
      if (show && r.width) seek(show.total * c01((e.clientX - r.left) / r.width));
    }
    function onTrackDown(e) {
      if (exporting || !show) return;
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
    function onKey(e) {
      var tag = e.target && e.target.tagName;
      if (e.key === " " || e.key === "Spacebar") {
        if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return; // (a button presses itself)
        e.preventDefault();
        if (!exporting) toggle();
      } else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
    }
    root.addEventListener("keydown", onKey);

    // (each player's own colour, for the band they wear: the same as on the map's chips)
    function rebuild() {
      var n = nightNow;
      show = n && n.matches && n.matches.length ? buildShow(n) : null;
      if (show) show.info.forEach(function (info) { info.colors = {}; n.players.forEach(function (p) { info.colors[p.id] = p.color; }); });
      lastScene = null;
    }
    function setNight(n) {
      if (exporting) { pending = { night: n }; return; } // (after the video)
      nightNow = n;
      use();
      rebuild();
      playing = false; t = 0;
      empty.hidden = !!show; body.hidden = !show;
      renderChrome();
      if (size()) draw();
    }
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(function () { if (!exporting && Math.floor(stage.clientWidth || root.clientWidth) !== lastW) { if (size()) draw(); } });
      ro.observe(root);
    }
    setNight(night);

    return {
      setNight: setNight,
      // (the theme or the language changed, or the panel opened: the same place in the show)
      refresh: function () {
        use();
        readColors();
        if (!exporting) { rebuild(); if (show) t = Math.min(t, show.total); }
        renderChrome();
        if (size()) draw();
      },
      destroy: function () {
        dead = true;
        if (raf) cancelAnimationFrame(raf);
        if (exporting) { exporting.cancelled = true; try { exporting.rec.stop(); } catch (e) {} }
        sound.close();
        if (ro) ro.disconnect();
        root.removeEventListener("keydown", onKey);
        root.innerHTML = "";
        root.classList.remove("pmc-ns");
      },
      play: play,
      pause: pause,
      toggle: toggle,
      seek: seek,
      next: next,
      prev: prev,
      speed: setSpeed,
      sound: setSound,
      saveVideo: saveVideo,
      cancelVideo: function () { stopRecorder(true); },
      pictureDataUrl: function () {
        if (!show) return "";
        var out = document.createElement("canvas");
        out.width = VIDEO_W; out.height = VIDEO_H;
        if (!col) readColors();
        render(out.getContext("2d"), VIDEO_W, VIDEO_H, show, t, col, fam);
        return out.toDataURL("image/png");
      },
      state: function () {
        var sc = show ? sceneAt(show, t) : null, info = sc && sc.m >= 0 ? show.info[sc.m] : null;
        return {
          matches: show ? show.info.length : 0, players: nightNow && nightNow.players ? nightNow.players.length : 0, total: show ? show.total : 0, t: t, playing: playing, speed: rate, sound: soundOn,
          phase: sc ? sc.kind : null, match: sc ? sc.m : -1, event: eventIndex(),
          events: show ? show.events.map(function (e) { return { t: e.t, kind: e.kind, m: e.m }; }) : [],
          scenes: show ? show.scenes.map(function (s) { return { kind: s.kind, start: s.start, dur: s.dur, m: s.m }; }) : [],
          sides: info ? info.sides.map(function (sd) { return sd.names.slice(); }) : [],
          winners: info && info.winner !== null ? info.sides[info.winner].names.slice() : [],
          caption: live.textContent, exporting: !!exporting, progress: exporting && show ? t / show.total : 0, recorder: !recorderProblem(),
          video: lastVideo ? { name: lastVideo.name, size: lastVideo.blob.size, type: lastVideo.blob.type } : null,
          width: exporting ? VIDEO_W : W, height: exporting ? VIDEO_H : H
        };
      }
    };
  }

  window.PMCNightShow = { mount: mount, build: buildShow };
})();
