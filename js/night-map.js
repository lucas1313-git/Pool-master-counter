// js/night-map.js
// 🗺️ The map, in 🧊 The night in 3D: a night as a diagram in space, to turn
// and move around like a map - nothing plays, nothing walks.
// The white line is the table: a ball for every match, in order. Each
// match is a slice across it: round the match's ball, a ball for every
// player of the night (each their own direction from the table, all
// night) - solid for who plays that match, very faint for who doesn't.
// Who plays is joined to their side's node, and the sides to the match's
// ball; gold is the winning side (its node, its way into the ball, a ring
// round its players). From slice to slice a line takes every player to
// their next ball: solid while they play, fading out where they stop and
// in where they come back. So a match is its solid balls, and a player's
// night one line - there where it is solid.
// The Q-Scores (ratings), when the night comes with them (p.ratingBefore,
// p.rating, m.ratings[id] - js/app.js addNight3dRatings): on every chip the
// day's end and what the day did to it; by a name, the score just after
// that match and what the match did to it; in a match's words, the same.
// Two shapes: 🌀 spiral (the table's line winds round and up - compact, the
// whole night at a glance) and ➖ straight (the order of things, left to
// right; top to bottom in a narrow box).
// Drag: turn it. Two fingers, Shift-drag or right-drag: move it. Pinch,
// Ctrl-wheel, + / −: zoom. Double-tap: back as it was. Three ready views:
// 3D, from the side, and from above (spiral) or end-on (straight: looking
// down the table). Tap a player (a chip, a node): their path alone. Tap a
// ball: that match in words. The players' names in between show from near
// enough to read them.
// ▶ Play (js/night-play.js, 2026-12-04, the user: "what we need is the
// actual visualisations to be drawn progressively and animated"): the map
// grows match by match, in time order - the table's line and every player's
// line run on into the next slice, its balls pop in, the players join their
// sides, the winners turn gold with a ring spreading round the match's ball;
// the names of who plays it show, the ratings by them once the result is in,
// and the chips' ratings and games count along. Each match is a scene of its
// own (the same day: "we need time to read who is playing"): the camera
// glides in on its slice - turned to see it a little from the side, the rest
// of the night stepping back - with ▶'s card beside it, game by game
// (2026-12-05, "the 3d animation should show every game ... the winning
// moment should be obvious"): who plays (or who sat down and who came in),
// each game starting with the score so far, its winners - a gold ring and
// one in their colour going out from the ball, their balls glowing - then
// the match's winners and back out to the view as it was. Following and
// tapping work all the while; a drag, a pinch or a zoom while it plays takes
// the camera from where it is (▶ or a ready view gives it back); once it has
// played to the end it is the full map again. 🎞️ Save as video records
// that, the map at a film's size.
//
// The night comes from js/lib/night-timeline.js (PMCLib.nightTimeline.build).
// PMCNightMap.mount(root, night, { t(key, vars), tp(key, n, vars),
//   clock(localIso), onSavePicture(), onSaveVideo(blob, fileName), volume() })
//   -> { setNight(night), refresh(), destroy(), highlight(playerId | null),
//   view("3d" | "side" | "end"), shape("spiral" | "line"), spots(),
//   pictureDataUrl(), picture(ctx, rect, p), pause(), player(), state() }
//   - nothing is drawn while root has no width (a folded panel): refresh(),
//     or the width coming, draws it.
//   - pictureDataUrl(): what's on show now as a PNG data URL, made at once
//     (a share sheet opens only from inside the tap) - the whole map, even
//     while ▶ is halfway.
//   - picture(ctx, rect, p): the map at ▶'s moment p in a video frame's rectangle
//     (🎞 One video's 3D scenes draw with it - js/cue-viewer.js, out of sight).
//   - pause(): ▶ stops (another view is shown); player(): ▶'s controls
//     (js/night-play.js - tests).
//   - state(): { matches, players, nodes, highlight, selected, shape, view,
//     yaw, pitch, zoom, width, reveal, drawn, play, guide, shot, card, crown,
//     sitting, balls, filmed } (tests; drawn: the balls drawn just now; shot: ▶'s camera on
//     the match on show; card: what its card says; crown: the winners crowned
//     just now, { k, ids, a }, or null; sitting: who's going to sit just now,
//     { k, ids, s }, or null; balls: each match ball's
//     radius; filmed: video frames drawn, close up, with the card up).
// Words: every one through T / TP (keys nightMap.*) - the app's when given,
// else the English below (the same keys as languages/english.json).
(function () {
  "use strict";

  var STR = {
    "nightMap.empty": "No games that day.",
    "nightMap.aria": "A map of the night in 3D. Drag to turn it.",
    "nightMap.hint": "Drag: turn · two fingers or Shift-drag: move · pinch or + / −: zoom · double-tap: reset",
    "nightMap.view3d": "3D",
    "nightMap.viewSide": "Side",
    "nightMap.viewEnd": "End-on",
    "nightMap.viewTop": "From above",
    "nightMap.shapeAria": "The shape of the map",
    "nightMap.shapeSpiral": "🌀 Spiral",
    "nightMap.shapeLine": "➖ Straight",
    "nightMap.zoomIn": "Zoom in",
    "nightMap.zoomOut": "Zoom out",
    "nightMap.reset": "Reset the view",
    "nightMap.savePicture": "🖼️ Save as picture",
    "nightMap.chipStats": "{{played}} played · {{won}} won",
    "nightMap.qScore": "Q-Score",
    "nightMap.qScoreTitle": "Q-Score {{rating}} at the end of that day ({{change}} that day)",
    "nightMap.infoQ": "Q-Score: {{list}}",
    "nightMap.keyQ": "Numbers: the Q-Score, and what a match did to it",
    "nightMap.keyTrunk": "White line: the table, match after match",
    "nightMap.keyPlay": "Solid: playing that match",
    "nightMap.keyAside": "Faint: not playing it",
    "nightMap.keyGold": "Gold: the winning side",
    "nightMap.keyTeam": "Coloured ring, A or B: their team",
    "nightMap.keyTap": "Tap a player to follow them, a ball for its match.",
    "nightMap.matchNo": "Match {{n}}",
    "nightMap.versus": "{{a}} v {{b}}",
    "nightMap.wonBy": "Won by {{names}}",
    "nightMap.noWinner": "No winner",
    "nightMap.score": "Score {{score}}",
    "nightMap.endedAt": "Ended {{time}}",
    "nightMap.raceTo": "Race to {{n}}",
    "nightMap.tournament": "Tournament",
    "nightMap.stoppedEarly": "Stopped early",
    "nightMap.skunk": "🦨 Skunk",
    "nightMap.ballsLeft": "{{n}} balls left",
    "nightMap.ballsLeftOne": "{{n}} ball left",
    "nightMap.changeIn": "In: {{names}}",
    "nightMap.changeOut": "Out: {{names}}",
    "nightMap.partnersSwitched": "Partners switched",
    "nightMap.close": "Close"
  };
  var STYLE_ID = "pmc-night-map-style";
  var CSS = [
    ".pmc-nm{display:block;font:inherit;color:var(--text,#f6efe9)}",
    ".pmc-nm-top{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px}",
    ".pmc-nm-legend{display:flex;flex-wrap:wrap;gap:6px;flex:1 1 300px;min-width:0}",
    ".pmc-nm-chip{display:grid;grid-template-columns:auto auto auto;column-gap:8px;align-items:center;text-align:left;margin:0;font:inherit;color:var(--text,#f6efe9);background:var(--bg-card,#2e1414);border:1px solid var(--border,#4a1e1e);border-radius:12px;padding:5px 12px 5px 9px;min-height:44px;cursor:pointer;box-shadow:none}",
    ".pmc-nm-chip i{grid-row:1 / span 2;width:10px;height:30px;border-radius:5px;display:block}",
    ".pmc-nm-chip b{font-weight:800;line-height:1.15}.pmc-nm-chip small{color:var(--text-dim,#c9a2a2);font-size:.8rem;line-height:1.15;font-variant-numeric:tabular-nums}",
    ".pmc-nm-q{grid-column:3;grid-row:1 / span 2;display:grid;justify-items:end;margin-left:6px;padding-left:10px;border-left:1px solid var(--border,#4a1e1e);font-variant-numeric:tabular-nums;line-height:1.15}",
    ".pmc-nm-q em{font-style:normal;font-size:.68rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--text-dim,#c9a2a2)}.pmc-nm-q strong{font-weight:800;font-size:1.05rem}",
    ".pmc-nm-q span{font-size:.8rem;font-weight:800}.pmc-nm-q .pmc-nm-up{color:#3fbf6b}.pmc-nm-q .pmc-nm-down{color:#f0605d}.pmc-nm-q .pmc-nm-flat{color:var(--text-dim,#c9a2a2)}",
    ".pmc-nm-chip.pmc-nm-on{border-color:var(--accent,#e8b923);box-shadow:inset 0 0 0 1px var(--accent,#e8b923)}.pmc-nm-chip.pmc-nm-off{opacity:.5}",
    ".pmc-nm-btn{font:inherit;font-weight:800;min-height:44px;min-width:44px;padding:0 12px;border-radius:12px;border:1px solid var(--border,#4a1e1e);background:var(--bg-card,#2e1414);color:var(--text,#f6efe9);cursor:pointer;box-shadow:none}",
    ".pmc-nm-btn.pmc-nm-on{border-color:var(--accent,#e8b923);background:var(--accent,#e8b923);color:var(--on-accent,#241a00)}",
    ".pmc-nm-btn.pmc-nm-save{background:var(--accent,#e8b923);border-color:var(--accent,#e8b923);color:var(--on-accent,#241a00)}",
    ".pmc-nm-chip:focus-visible,.pmc-nm-btn:focus-visible,.pmc-nm-view:focus-visible{outline:2px solid var(--accent,#e8b923);outline-offset:2px}",
    ".pmc-nm-view{position:relative;border-radius:var(--radius,14px);overflow:hidden;border:1px solid #4a1e1e;background:radial-gradient(ellipse at 50% 35%,#2a1010 0%,#140707 70%,#0d0404 100%)}",
    ".pmc-nm-view canvas{display:block;width:100%;touch-action:none;cursor:grab}.pmc-nm-view.pmc-nm-drag canvas{cursor:grabbing}",
    ".pmc-nm-tools{position:absolute;right:8px;top:8px;display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;max-width:calc(100% - 16px)}",
    ".pmc-nm-shapes{position:absolute;right:8px;bottom:8px;display:flex;gap:6px}",
    ".pmc-nm-tools .pmc-nm-btn,.pmc-nm-shapes .pmc-nm-btn{background:rgba(20,7,7,.82);border-color:#5a2a2a;color:#f6efe9;min-height:40px;min-width:40px;padding:0 10px}",
    ".pmc-nm-tools .pmc-nm-btn.pmc-nm-on,.pmc-nm-shapes .pmc-nm-btn.pmc-nm-on{background:#e8b923;border-color:#e8b923;color:#241a00}",
    ".pmc-nm-hint{position:absolute;left:10px;bottom:8px;right:230px;font-size:.78rem;color:rgba(246,239,233,.5);pointer-events:none}",
    ".pmc-nm-narrow .pmc-nm-hint{right:10px;bottom:56px}.pmc-nm-narrow .pmc-nm-tools{top:auto;bottom:8px;right:auto;left:8px;justify-content:flex-start;max-width:calc(100% - 200px)}",
    ".pmc-nm-info{position:absolute;left:8px;top:8px;max-width:min(330px,calc(100% - 16px));background:rgba(20,7,7,.93);border:1px solid #e8b923;border-radius:12px;padding:10px 40px 10px 12px;color:#f6efe9;font-size:.92rem;line-height:1.35}",
    ".pmc-nm-info b{display:block;color:#e8b923}.pmc-nm-info div{margin-top:3px}.pmc-nm-info .dim{color:#c9a2a2}",
    ".pmc-nm-info button{position:absolute;right:4px;top:4px;width:36px;height:36px;border:0;background:none;color:#f6efe9;font-size:1.3rem;cursor:pointer;box-shadow:none;padding:0}",
    ".pmc-nm-key{display:flex;flex-wrap:wrap;gap:4px 18px;margin-top:8px;color:var(--text-dim,#c9a2a2);font-size:.85rem}",
    ".pmc-nm-key span{display:inline-flex;align-items:center;gap:6px}.pmc-nm-key i{display:inline-block;box-sizing:border-box;flex:none}",
    ".pmc-nm-k-line{width:24px;height:4px;border-radius:2px;background:var(--text,#f6efe9);opacity:.6}.pmc-nm-k-gold{width:24px;height:6px;border-radius:3px;background:#e8b923}",
    ".pmc-nm-k-ball{width:14px;height:14px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#bfe0ff,#5aa9ff 55%,#2b5c96)}",
    ".pmc-nm-k-q{font-style:normal;font-weight:800;font-size:.8rem;color:#3fbf6b}.pmc-nm-k-q::before{content:\"+4\"}.pmc-nm-k-faint{width:14px;height:14px;border-radius:50%;background:#5aa9ff;opacity:.25}",
    ".pmc-nm-k-team{width:14px;height:14px;border-radius:50%;background:#5aa9ff;border:3.5px solid #8a5cff}",
    ".pmc-nm-empty{color:var(--text-dim,#c9a2a2);padding:14px 0}"
  ].join("\n");

  var GOLD = "#e8b923", GREY = "#8f7f7f";
  // the space: a step along the table per match, the ring of seats, the sides' nodes between
  var DX = 150, INNER = 84, SIDE = 50, GHOST = 0.13; // (GHOST: how faint a player is in a match they don't play; SIDE: the join balls out far enough for an arrow at the game's ball - 2026-12-05)
  // the game's ball: [number or "", colour, striped]
  var BALLS = { "8ball": [8, "#16161a", 0], "8ballrotation": [8, "#16161a", 0], "8ballpunishment": [8, "#16161a", 0], "8ballreversed": [8, "#16161a", 0], "9ball": [9, "#f2c21c", 1], "9ball38": [9, "#f2c21c", 1], "10ball": [10, "#2a62c9", 1], "15ballrotation": [15, "#7a2230", 1], "straight": [14, "#1f8a4c", 1], "onepocket": [1, "#f2c21c", 0], "snooker": ["", "#c62828", 0] };

  var words = null;
  function fill(s, vars) { return String(s).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; }); }
  // (a page's own words that has no word for one - the Cues page's, js/cue-viewer.js: "" - the English here)
  function T(key, vars) { var s = words && words.t ? words.t(key, vars) : ""; return s ? String(s) : fill(STR[key] || key, vars); }
  function TP(key, n, vars) { return words && words.tp ? String(words.tp(key, n, vars)) : fill(STR[n === 1 ? key + "One" : key] || STR[key] || key, vars); }
  function clockOf(iso) {
    if (iso && words && typeof words.clock === "function") { try { var own = words.clock(iso); if (own) return own; } catch (e) {} }
    var m = /T(\d\d):(\d\d)/.exec(iso || "");
    return m ? m[1] + ":" + m[2] : "";
  }
  function signed(n) { return n > 0 ? "+" + n : n < 0 ? "−" + -n : "±0"; } // (a change, with its sign)
  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function backOut(u) { u = c01(u); return u <= 0 ? 0 : 1 + 2.2 * Math.pow(u - 1, 3) + 1.2 * Math.pow(u - 1, 2); } // (0 to 1, a little past it and back)
  function rgb(h) { h = h.replace("#", ""); return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)]; }
  function rgba(h, a) { var c = rgb(h); return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; }
  function mix(h1, h2, u) { var a = rgb(h1), b = rgb(h2); return "rgb(" + Math.round(a[0] + (b[0] - a[0]) * u) + "," + Math.round(a[1] + (b[1] - a[1]) * u) + "," + Math.round(a[2] + (b[2] - a[2]) * u) + ")"; }
  function mixHex(h1, h2, u) { var a = rgb(h1), b = rgb(h2); return "#" + [0, 1, 2].map(function (i) { var v = Math.round(a[i] + (b[i] - a[i]) * u); return (v < 16 ? "0" : "") + v.toString(16); }).join(""); } // (the same, as #rrggbb: ball() takes that)
  function el(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }

  // ---- 👥 the teams' colours ----
  // (2026-12-05, the user: "when there are teams each of the player in the same team should share around
  // their id circle a fat border the same color, so we can id the teams. so the id circle stays the same
  // size but the inner gets filled in part (about 60%) with the team circle. if the game has rotating
  // teams, the circle of the staying player should fade in and out into the color of the new formed team,
  // differeent from the team that just lost") Each team - two or more players on one side - a colour of
  // its own, worn as a ring round each of its players' own colour (TEAM_CORE: the player's colour left in
  // the middle, the team's the outer 60 % of the ball). A team keeps its colour all night; one just formed
  // never takes the colour of a team in the match before (the one that just lost among them - the change
  // shows), nor of the team it plays; of those left, the colour furthest from its players' own (a ring in
  // nearly their colour wouldn't show). No yellow: gold is the winners'. -> per match, per side: a colour,
  // or null (one player on that side)
  // (and, the same day: "in the team Players circles i want the team A or B in it, also dime out the inner
  // color so we can see better the team color" - the middle their colour darkened (TEAM_DIM), the team's
  // letter on it: its seat on the board as saved (js/lib/night-timeline.js side.team), else A, B... by side)
  var TEAM_COLS = ["#f5f1e8", "#ff3b30", "#8a5cff", "#00d0e0", "#c6f432", "#ff4fc3", "#2f6bff", "#ff8c1a"], TEAM_CORE = 0.63, TEAM_DIM = 0.6;
  function teamLetters(night) {
    return night.matches.map(function (m) { return m.sides.map(function (s, i) { return s.players.length > 1 ? s.team || String.fromCharCode(65 + i) : null; }); });
  }
  function teamColours(night, idx) {
    var known = {}, before = [];
    function keyOf(ids) { return ids.slice().sort().join("+"); }
    function far(c, ids) {
      var a = rgb(c);
      return Math.min.apply(null, ids.map(function (id) {
        var b = rgb(night.players[idx[id]].color);
        return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2));
      }));
    }
    return night.matches.map(function (m) {
      var mine = [];
      var cols = m.sides.map(function (s) {
        if (s.players.length < 2) return null;
        var key = keyOf(s.players), again = before.some(function (t) { return t.key === key; });
        var no = mine.concat(again ? [] : before.map(function (t) { return t.col; }));
        var col = known[key] && no.indexOf(known[key]) === -1 ? known[key] : null;
        if (!col) {
          var best = -1;
          TEAM_COLS.forEach(function (c) { var d = no.indexOf(c) === -1 ? far(c, s.players) : -1; if (d > best) { best = d; col = c; } });
        }
        known[key] = col;
        mine.push(col);
        return col;
      });
      before = [];
      m.sides.forEach(function (s, i) { if (cols[i]) before.push({ key: keyOf(s.players), col: cols[i] }); });
      return cols;
    });
  }

  // ---- the night as nodes and lines in space ----
  // Along the table's line: the matches, in order - each a slice across it. In every slice the match's
  // ball on the line and, round it, a ball for every player of the night (each their own direction from
  // the table, all night): solid for who plays that match - joined to their side's node, and the sides to
  // the match's ball - and very faint for who doesn't. From slice to slice a line takes every player to
  // their next ball: solid while they play, fading out as they stop and in as they come back.
  // Two shapes: "spiral" - the table's line winds up and round, a turn of some dozen matches (compact: the
  // whole night at a glance, to walk around), and "line" - straight (the order of things, left to right).
  function build(night, shape) {
    var players = night.players, n = players.length, N = night.matches.length;
    var seat = {}, idx = {};
    players.forEach(function (p, i) {
      var a = -Math.PI / 2 + 2 * Math.PI * i / Math.max(3, n); // (the first on top; two players: not on one line through the table)
      seat[p.id] = [-Math.sin(a), Math.cos(a)]; // (up, and across: outwards on a spiral)
      idx[p.id] = i;
    });
    // where the table's line is at match t (halves too), and the two ways across it there
    var perTurn = Math.max(9, Math.min(14, N + 1)), big = perTurn * DX / (2 * Math.PI), rise = N > perTurn ? 2 * INNER + 190 : 150;
    function frame(t) {
      if (shape !== "spiral") return { o: [(t - (N - 1) / 2) * DX, 0, 0], u: [0, 1, 0], v: [0, 0, 1] };
      var f = -Math.PI / 2 + 2 * Math.PI * t / perTurn; // (it starts at the front, and goes round to the right)
      return { o: [big * Math.cos(f), rise * (t / perTurn - N / perTurn / 2), big * Math.sin(f)], u: [0, 1, 0], v: [Math.cos(f), 0, Math.sin(f)] };
    }
    function off(t, a, b) { var f = frame(t); return [f.o[0] + f.u[0] * a + f.v[0] * b, f.o[1] + f.u[1] * a + f.v[1] * b, f.o[2] + f.u[2] * a + f.v[2] * b]; }
    var nodes = [], lines = [], shapes = [];
    function node(o) { o.i = nodes.length; nodes.push(o); return o; }
    // (a line: straight, in a few pieces - each is drawn at its own depth)
    function line(a, b, o) {
      var pts = [], steps = 5;
      for (var s = 0; s <= steps; s++) { var u = s / steps; pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]); }
      o.pts = pts;
      lines.push(o);
    }
    function along(a, b, from, to) { // (a line along the table's, at a, b across it)
      var pts = [];
      for (var t = from; t < to; t += 0.25) pts.push(off(t, a, b));
      pts.push(off(to, a, b));
      return pts;
    }
    var before = {}; // player -> their ball in the slice before: { p, played }
    // The Q-Scores (ratings) the night comes with: p.ratingBefore as the day began, p.rating as it ended,
    // m.ratings[id] just after match m (js/app.js addNight3dRatings). What a match did to a player's:
    // that, less what they had before it.
    var had = {}, change = [];
    players.forEach(function (p) { if (typeof p.ratingBefore === "number") had[p.id] = p.ratingBefore; });
    night.matches.forEach(function (m, k) {
      change[k] = {};
      Object.keys(m.ratings || {}).forEach(function (id) {
        var after = m.ratings[id];
        if (typeof after !== "number") return;
        change[k][id] = { after: after, delta: typeof had[id] === "number" ? after - had[id] : null };
        had[id] = after;
      });
    });
    for (var k = 0; k < N; k++) {
      var m = night.matches[k], sideOf = {};
      m.sides.forEach(function (s, si) { s.players.forEach(function (id) { sideOf[id] = si; }); });
      var ball = node({ kind: "match", m: m, k: k, p: off(k, 0, 0), r: 17 });
      // (▶'s close-up turns to see the slice: the table's way there)
      var fa = frame(k - 0.05).o, fb = frame(k + 0.05).o, tg = [fb[0] - fa[0], fb[1] - fa[1], fb[2] - fa[2]], tl = Math.sqrt(tg[0] * tg[0] + tg[1] * tg[1] + tg[2] * tg[2]) || 1;
      ball.tan = [tg[0] / tl, tg[1] / tl, tg[2] / tl];
      // each side's node: towards its players; two sides that would sit together are pushed apart
      var dirs = m.sides.map(function (s) {
        var y = 0, z = 0;
        s.players.forEach(function (id) { y += seat[id][0]; z += seat[id][1]; });
        var d = Math.sqrt(y * y + z * z);
        if (d < 0.2) { y = -seat[s.players[0]][1]; z = seat[s.players[0]][0]; d = 1; }
        return [y / d, z / d];
      });
      if (dirs.length === 2 && dirs[0][0] * dirs[1][0] + dirs[0][1] * dirs[1][1] > 0.6) {
        var qy = -dirs[0][1], qz = dirs[0][0];
        dirs[0] = [dirs[0][0] * 0.6 + qy * 0.8, dirs[0][1] * 0.6 + qz * 0.8];
        dirs[1] = [dirs[1][0] * 0.6 - qy * 0.8, dirs[1][1] * 0.6 - qz * 0.8];
      }
      var meet = m.sides.map(function (s, si) {
        var winner = m.winner === si;
        if (s.players.length < 2) return ball;
        var t = node({ kind: "side", m: m, k: k, side: si, p: off(k, dirs[si][0] * SIDE, dirs[si][1] * SIDE), r: 8, winner: winner, ids: s.players });
        (ball.joins = ball.joins || []).push(t);
        line(t.p, ball.p, { kind: "sideIn", k: k, side: si, ids: s.players, winner: winner, w: winner ? 7 : 4 });
        return t;
      });
      players.forEach(function (p) {
        var id = p.id, plays = sideOf[id] !== undefined, won = plays && m.winner === sideOf[id], from = before[id];
        var nd = node({ kind: "player", id: id, k: k, m: m, score: change[k][id] || null, ghost: !plays, p: off(k, seat[id][0] * INNER, seat[id][1] * INNER), r: 12, winner: won, first: k === 0, last: k === N - 1 });
        // from the slice before: solid while they play, fading where they stop or come back, faint while they don't
        if (from) line(from.p, nd.p, { kind: "path", k: k, ids: [id], a0: from.played ? 1 : GHOST, a1: plays ? 1 : GHOST, w: from.played && plays ? 3.6 : 3 });
        if (plays) line(nd.p, meet[sideOf[id]].p, { kind: "join", k: k, side: sideOf[id], ids: [id], winner: won, w: 3.6 });
        before[id] = { p: nd.p, played: plays };
      });
    }
    lines.push({ kind: "table", ids: [], w: 2.4, pts: along(0, 0, -0.6, N - 0.4) });
    // a spiral stands on a floor: three faint circles under it - they turn with it, and say which way is up
    if (shape === "spiral") {
      var low = Infinity;
      nodes.forEach(function (nd) { low = Math.min(low, nd.p[1]); });
      [big - INNER - 40, big, big + INNER + 40].forEach(function (rad) {
        var ring = [];
        for (var a = 0; a <= 72; a++) ring.push([Math.cos(a / 72 * 2 * Math.PI) * rad, low - 60, Math.sin(a / 72 * 2 * Math.PI) * rad]);
        shapes.push({ kind: "floor", pts: ring });
      });
    }
    // all of it about its own middle (the view turns about it)
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], size = 0;
    nodes.forEach(function (nd) { for (var c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], nd.p[c]); hi[c] = Math.max(hi[c], nd.p[c]); } });
    function centre(q) { for (var c = 0; c < 3; c++) q[c] -= (lo[c] + hi[c]) / 2; }
    var seen = [];
    function all(pts) { pts.forEach(function (q) { if (seen.indexOf(q) === -1) { seen.push(q); centre(q); } }); }
    nodes.forEach(function (nd) { all([nd.p]); });
    lines.forEach(function (ln) { all(ln.pts); });
    shapes.forEach(function (sh) { all(sh.pts); });
    nodes.forEach(function (nd) { size = Math.max(size, Math.sqrt(nd.p[0] * nd.p[0] + nd.p[1] * nd.p[1] + nd.p[2] * nd.p[2])); });
    // each match's slice as ▶ frames it: its ball first, its sides, who plays it
    var slices = [];
    nodes.forEach(function (nd) { if (nd.kind !== "player" || !nd.ghost) (slices[nd.k] = slices[nd.k] || []).push(nd); });
    return { night: night, change: change, shape: shape === "spiral" ? "spiral" : "line", nodes: nodes, lines: lines, shapes: shapes, idx: idx, size: size + 40, slices: slices, teams: teamColours(night, idx), letters: teamLetters(night) };
  }

  // the ready views, as [turn, tilt]: for the table running left to right (a wide box), and top to bottom (a narrow one)
  var VIEWS = { "3d": [0.5, 0.34], side: [0, 0], end: [Math.PI / 2 - 0.0001, 0] };
  var VIEWS_TALL = { "3d": [0.6, 0.3], side: [0, 0], end: [0, -Math.PI / 2 + 0.0001] };
  var VIEWS_SPIRAL = { "3d": [0.3, 0.72], side: [0, 0.1], end: [0, Math.PI / 2 - 0.0001] }; // ("end": from above)

  function mount(root, night, opts) {
    opts = opts || {};
    if (!document.getElementById(STYLE_ID)) {
      var style = document.createElement("style");
      style.id = STYLE_ID; style.textContent = CSS;
      document.head.appendChild(style);
    }
    var model = null, hi = null, sel = null, dead = false, ro = null, lastW = 0, chips = [], viewBtns = {};
    var cam = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0, name: "3d" };
    var W = 0, H = 0, dpr = 1, hits = [], tall = false, shape = opts.shape === "spiral" ? "spiral" : "line", nightNow = null, shapeBtns = {};
    // ▶ Play: the matches drawn so far (js/night-play.js), null for the whole map; where the picture
    // goes (offX, offY: the video's frame) and whether it is drawn on what's there (bare)
    var reveal = null, player = null, pendingNight = null, drawn = 0, offX = 0, offY = 0, bare = false;
    // ...the camera on the match on show (shot: as drawn now; guide: ▶ moves it - off once the camera is
    // taken by hand, on again with ▶ or a ready view; filming: a video's frame, always guided), what's on
    // its card and how big each match's ball is drawn (tests)
    var shot = null, guide = true, filming = false, shownCard = null, shownShot = null, shownCrown = null, shownSit = null, ballR = [], filmed = { frames: 0, close: 0, cards: 0 };
    // (a straight table in a narrow box stands up: time runs down, the turn is about the table)
    function stands() { return tall && shape === "line"; }
    function views() { return shape === "spiral" ? VIEWS_SPIRAL : tall ? VIEWS_TALL : VIEWS; }
    function use() { words = opts; }

    root.innerHTML = "";
    root.classList.add("pmc-nm");
    var empty = el("div", "pmc-nm-empty", root);
    var body = el("div", "", root);
    var top = el("div", "pmc-nm-top", body);
    var legend = el("div", "pmc-nm-legend", top);
    var save = el("button", "pmc-nm-btn pmc-nm-save", top);
    save.type = "button";
    var view = el("div", "pmc-nm-view", body);
    view.tabIndex = 0;
    var canvas = el("canvas", "", view);
    var ctx = canvas.getContext("2d");
    var tools = el("div", "pmc-nm-tools", view);
    ["3d", "side", "end"].forEach(function (name) {
      var b = el("button", "pmc-nm-btn", tools);
      b.type = "button";
      b.addEventListener("click", function () { setView(name); });
      viewBtns[name] = b;
    });
    var zoomOut = el("button", "pmc-nm-btn", tools), zoomIn = el("button", "pmc-nm-btn", tools), reset = el("button", "pmc-nm-btn", tools);
    zoomOut.type = zoomIn.type = reset.type = "button";
    zoomOut.textContent = "−"; zoomIn.textContent = "+"; reset.textContent = "⟲";
    zoomOut.addEventListener("click", function () { zoomBy(1 / 1.3); });
    zoomIn.addEventListener("click", function () { zoomBy(1.3); });
    reset.addEventListener("click", function () { setView("3d"); });
    var shapes = el("div", "pmc-nm-shapes", view);
    ["spiral", "line"].forEach(function (name) {
      var b = el("button", "pmc-nm-btn", shapes);
      b.type = "button";
      b.addEventListener("click", function () { setShape(name); });
      shapeBtns[name] = b;
    });
    var hint = el("div", "pmc-nm-hint", view);
    var info = el("div", "pmc-nm-info", view);
    info.hidden = true;
    var playBox = el("div", "", body);
    var key = el("div", "pmc-nm-key", body);

    // ---- the camera: turned about the middle, a little perspective, fitted to the box ----
    // (▶ draws through its own camera while a match is on show: shot)
    function project(p) { return projectWith(shot || cam, p); }
    function projectWith(c, p) {
      var cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
      var up = stands(), px = up ? p[1] : p[0], py = up ? -p[0] : p[1];
      var x = px * cy + p[2] * sy, z = -px * sy + p[2] * cy;
      var y = py * cp + z * sp, d = -py * sp + z * cp; // (tilt > 0: seen from above)
      var far = model.size * 2.6 + 500, s = far / (far + d);
      return [W / 2 + c.panX + x * s * c.zoom, H / 2 + c.panY - y * s * c.zoom, d, s * c.zoom];
    }
    function fit() {
      cam.zoom = 1; cam.panX = 0; cam.panY = 0;
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      model.nodes.forEach(function (nd) {
        var q = projectWith(cam, nd.p);
        minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); minY = Math.min(minY, q[1]); maxY = Math.max(maxY, q[1]);
      });
      var padX = tall ? 34 : Math.min(84, W * 0.1), padY = tall ? 56 : 54;
      var z = Math.min((W - 2 * padX) / Math.max(1, maxX - minX), (H - 2 * padY) / Math.max(1, maxY - minY));
      cam.zoom = Math.max(0.05, z);
      cam.panX = -((minX + maxX) / 2 - W / 2) * cam.zoom;
      cam.panY = -((minY + maxY) / 2 - H / 2) * cam.zoom + 6;
    }
    function setView(name) {
      var v = views()[name] || views()["3d"];
      cam.name = name;
      cam.yaw = v[0]; cam.pitch = v[1];
      guide = true; // (▶ guides the camera again, from this view)
      renderViewButtons();
      if (model && W) fit();
      draw();
    }
    function zoomBy(f, cx, cy) {
      if (!model) return;
      takeOver();
      var z = Math.max(0.05, Math.min(12, cam.zoom * f)), k = z / cam.zoom;
      // (about the pointer, or the middle: what's under it stays under it)
      var ox = (cx === undefined ? W / 2 : cx) - W / 2, oy = (cy === undefined ? H / 2 : cy) - H / 2;
      cam.panX = ox - (ox - cam.panX) * k; cam.panY = oy - (oy - cam.panY) * k;
      cam.zoom = z;
      draw();
    }

    // ---- ▶ the camera on the match on show ----
    // While a match is on show (js/night-play.js's zoom: in, held, back out) the picture goes from the view
    // as it is to a close-up of the match's slice and back: turned to see the slice a little from the side
    // (SLANT from the table's way - its players round it spread out, the lines coming in beside it), from
    // whichever side is the nearer turn from the view as it is (a short turn, never a spin), its ball, its
    // sides and who plays it filling the room the card leaves - the rest of the night stepping back. Worked
    // out from reveal alone (a jump, a pause and the video show the same); cam itself is left as it is.
    var SLANT = 0.84, CLOSE_PITCH = 0.42, CLOSE_MAX = 3;
    function near(a, ref) { return a + 2 * Math.PI * Math.round((ref - a) / (2 * Math.PI)); } // (the same turn, the nearer way round)
    function closeUp(k, area) {
      var list = model.slices[k], T = list[0].tan, P = stands() ? [T[1], -T[0], T[2]] : T;
      var a = P[0], b = P[1], c = P[2], h = Math.sqrt(a * a + c * c), cosS = Math.cos(SLANT), yaw = cam.yaw, pitch = CLOSE_PITCH;
      // the view's way D = (-sin yaw cos pitch, -sin pitch, cos yaw cos pitch) at SLANT from the table's way
      // P there, one way or the other (D.P = +-cos SLANT) - the nearest of those turns
      [cosS, -cosS].forEach(function (want, i) {
        if (h < 0.3) {
          // (the table standing up: tilted to it, not turned)
          var pt = Math.asin(Math.max(-1, Math.min(1, -want / (b || 1))));
          if (!i || Math.abs(pt - cam.pitch) < Math.abs(pitch - cam.pitch)) pitch = pt;
          return;
        }
        // D.P = cos pitch (c cos yaw - a sin yaw) - b sin pitch = h cos pitch cos(yaw + beta) - b sin pitch
        var beta = Math.atan2(a, c), d = Math.acos(Math.max(-1, Math.min(1, (want + b * Math.sin(CLOSE_PITCH)) / (h * Math.cos(CLOSE_PITCH)))));
        [-beta + d, -beta - d].forEach(function (y, j) {
          y = near(y, cam.yaw);
          if ((!i && !j) || Math.abs(y - cam.yaw) < Math.abs(yaw - cam.yaw)) yaw = y;
        });
      });
      if (h < 0.3) yaw = cam.yaw;
      var view = { yaw: yaw, pitch: pitch, zoom: 1, panX: 0, panY: 0 }, F = [0, 0, 0];
      list.forEach(function (nd) { F[0] += nd.p[0] / list.length; F[1] += nd.p[1] / list.length; F[2] += nd.p[2] / list.length; });
      var qF = projectWith(view, F), x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1b = -Infinity;
      list.forEach(function (nd) {
        var q = projectWith(view, nd.p);
        x0 = Math.min(x0, q[0] - qF[0]); x1 = Math.max(x1, q[0] - qF[0]); y0 = Math.min(y0, q[1] - qF[1]); y1b = Math.max(y1b, q[1] - qF[1]);
      });
      // (room for the balls themselves - 12 a player's - the names over them and the match's number under it)
      var z = Math.min((area.w - 110) / (Math.max(120, x1 - x0) + 24), (area.h - 66) / (Math.max(90, y1b - y0) + 24), CLOSE_MAX);
      z = Math.max(z, cam.zoom);
      return { yaw: yaw, pitch: pitch, zoom: z, F: F, at: [area.x + area.w / 2 - z * (x0 + x1) / 2, area.y + (area.h + 14) / 2 - z * (y0 + y1b) / 2] };
    }
    // the camera now: from cam (w 0) to the close-up of match k (w 1) - turned, tilted and zoomed along,
    // the slice's middle gliding from where it was to where the close-up has it
    function shotAt(area) {
      if (reveal === null || !window.PMCNightPlay || !(guide || filming)) return null;
      var k = Math.floor(reveal);
      if (!(k >= 0 && k < model.night.matches.length)) return null;
      var w = window.PMCNightPlay.phase(reveal, k).zoom;
      if (w <= 0) return null;
      var cl = closeUp(k, area), from = projectWith(cam, cl.F);
      var g = { yaw: cam.yaw + (cl.yaw - cam.yaw) * w, pitch: cam.pitch + (cl.pitch - cam.pitch) * w, zoom: cam.zoom * Math.pow(cl.zoom / cam.zoom, w), panX: 0, panY: 0, name: cam.name, k: k, w: w };
      var q = projectWith(g, cl.F);
      g.panX = from[0] + (cl.at[0] - from[0]) * w - q[0];
      g.panY = from[1] + (cl.at[1] - from[1]) * w - q[1];
      return g;
    }
    // ▶'s card for the match on show, laid out in the box (the buttons over the picture kept clear; on its
    // right from a box half again as wide as high: a slice close up is taller than wide)
    function cardAt(fam) {
      if (reveal === null || !window.PMCNightPlay || !window.PMCNightPlay.card) return null;
      return window.PMCNightPlay.card(ctx, model.night, reveal, { x: 0, y: 0, w: W, h: H }, { fam: fam, side: 1.4, right: filming || tall ? 0 : tools.offsetWidth + 10, bottom: filming ? 0 : tall ? Math.max(60, tools.offsetHeight + 16) : 20 });
    }
    // The camera turned, moved or zoomed by hand while ▶ guides it: from where it is now, it's yours (until
    // ▶ is tapped again or a ready view picked)
    function takeOver() {
      if (reveal === null || !guide) return;
      var cd = cardAt(getComputedStyle(root).fontFamily || "sans-serif"), g = cd ? shotAt(cd.area) : null;
      guide = false;
      if (!g) return;
      cam.yaw = g.yaw; cam.pitch = g.pitch; cam.zoom = g.zoom; cam.panX = g.panX; cam.panY = g.panY;
      if (cam.name) { cam.name = ""; renderViewButtons(); }
    }

    // ---- drawing: everything far to near ----
    function dimmed(ids) { return hi !== null && ids.indexOf(hi) === -1; }
    function colourOf(id) { return model.night.players[model.idx[id]].color; }
    // 👥 a player's team ring in match k (see teamColours) -> { col, a } or null: their team's colour - as
    // ▶ says who plays a match where they're on a new team (rotating teams), the team before fading out of
    // it and the new one in (none before: just fading in)
    function sideOf(m, id) { for (var s = 0; s < m.sides.length; s++) if (m.sides[s].players.indexOf(id) !== -1) return s; return -1; }
    function teamRing(k, id, P) {
      var s = sideOf(model.night.matches[k], id), now = s === -1 ? null : model.teams[k][s], U = window.PMCNightPlay ? window.PMCNightPlay.U : null;
      var ps = k > 0 ? sideOf(model.night.matches[k - 1], id) : -1, was = ps === -1 ? null : model.teams[k - 1][ps];
      var nowL = s === -1 ? null : model.letters[k][s], wasL = ps === -1 ? null : model.letters[k - 1][ps];
      if (!P || !P.now || !U || P.u >= U[2] || was === now) return now ? { col: now, a: 1, letter: nowL } : null;
      var b = P.ring; // (the first moments of who plays - js/night-play.js: the teams then come in one at a time)
      if (b < 0.5) return was ? { col: was, a: 1 - 2 * b, letter: wasL } : null;
      return now ? { col: now, a: 2 * b - 1, letter: nowL } : null;
    }
    // (a team's way in: an arrow at the game's ball, its point on the ball's edge, in the team's colour -
    // drawn with the ball, over it (the same day: "I need to see arrows at the game ball"); as long as the
    // way in leaves room for it. b: the ball, rb its size; q: the join ball, r its size; t (▶): 0 to 1 as
    // the join ball draws its line to the game's ball - the arrow on the line's tip, out of the join ball
    // and up to the game ball's edge)
    function arrowIn(b, rb, q, r, col, a, t) {
      var dx = q[0] - b[0], dy = q[1] - b[1], d = Math.sqrt(dx * dx + dy * dy), len = Math.min(Math.max(9, rb * 0.65), d - rb - r - 3);
      if (!(len >= 5)) return;
      var go = Math.max(rb + 2, d * (1 - t));
      var ux = dx / d, uy = dy / d, tx = b[0] + ux * go, ty = b[1] + uy * go, bx = tx + ux * len, by = ty + uy * len, w = len * 0.6;
      ctx.globalAlpha = a * c01((d - go - r * 0.5) / len); ctx.beginPath();
      ctx.moveTo(tx, ty); ctx.lineTo(bx - uy * w, by + ux * w); ctx.lineTo(bx + uy * w, by - ux * w); ctx.closePath();
      ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(0,0,0,0.6)"; ctx.stroke(); ctx.globalAlpha = 1;
    }
    // (▶, a match with teams - js/night-play.js: side si's way in, { line, node, arrow } (each 0 to 1), one
    // team after the other (the user, 2026-12-05: "they need to be drawn separately. the winning team
    // first, then the second team", then "first the winning team, then the new team"): first the team
    // that stays on - the one with the game before's winners in it - then the new one (the winners split
    // up, as with rotating teams, or nobody stayed: the side named first); null - not ▶, or nobody plays
    // in a team: with the rest of the match, as join says)
    function firstIn(k) {
      var ms = model.night.matches, pm = k > 0 ? ms[k - 1] : null, won = [], held = [];
      var w = !pm ? null : pm.racks && pm.racks.length ? pm.racks[pm.racks.length - 1].winner : pm.winner;
      if (typeof w === "number" && pm.sides[w]) won = pm.sides[w].players;
      ms[k].sides.forEach(function (s, si) { if (s.players.some(function (id) { return won.indexOf(id) !== -1; })) held.push(si); });
      return held.length === 1 ? held[0] : 0;
    }
    function inOf(ph, k, si) {
      if (!ph || !ph[k].ins || !window.PMCNightPlay.teamed(model.night.matches[k])) return null;
      return ph[k].ins[si === firstIn(k) ? 0 : 1];
    }
    // (▶: the winners crowned - 2026-12-05, the user: "i would like a little crown on the head of the
    // winners in the animation" - as the card says they've won: each game's winners through its winning
    // moment, the crown dropping on, then off as the next game starts; the match's last game's winners on
    // through the zoom back out, fading with it. -> { k, ids, s (popping on: 0 to 1, a little past), a } or null)
    function crownOf(ph) {
      var NP = window.PMCNightPlay, st = NP.step(model.night, reveal);
      if (st.k < 0 || st.kind !== "game" || st.sub !== "win") return null;
      var w = NP.game(model.night, st.k, st.g).winner, P = ph[st.k], last = P.u >= NP.U[3];
      if (w < 0) return null;
      return { k: st.k, ids: model.night.matches[st.k].sides[w].players, s: backOut(c01(st.s / 0.16)), a: last ? (P.u >= NP.U[4] ? P.zoom : 1) : 1 - c01((st.s - 0.86) / 0.14) };
    }
    // (▶: who sits match k out after playing the one before - "Bob sits": the one before's players not in it)
    function satOut(k) {
      var ms = model.night.matches, on = [], out = [];
      if (!k) return out;
      ms[k].sides.forEach(function (s) { on = on.concat(s.players); });
      ms[k - 1].sides.forEach(function (s) { s.players.forEach(function (id) { if (on.indexOf(id) === -1) out.push(id); }); });
      return out;
    }
    // (...going to sit: as who plays is said - the user, the same day: "I would like to see the loser who goes
    // to standby shrink and pop out" - their ball swelling a little, shrinking, then popping - a ring and sparks
    // of their colour going out - and their faint ball fading in after. q: the ball, r: its size, s: 0 to 1
    // through it, ga: how clear the faint ball is, b: how clear the rest is)
    function sitOut(q, r, col, s, ga, b) {
      if (s < 0.7) {
        var k = s < 0.12 ? 1 + 0.12 * Math.sin(s / 0.12 * Math.PI / 2) : 1.12 - 0.92 * Math.pow(c01((s - 0.12) / 0.58), 1.6);
        ball(q[0], q[1], r * k, col, b);
      } else {
        var e = c01((s - 0.7) / 0.3), i, an, d;
        ctx.globalAlpha = b * (1 - e); ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, r * 0.28 * (1 - e));
        ctx.beginPath(); ctx.arc(q[0], q[1], r * (0.25 + 1.5 * e), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = col;
        for (i = 0; i < 8; i++) {
          an = i * Math.PI / 4 + 0.4; d = r * (0.35 + 2.1 * e);
          ctx.beginPath(); ctx.arc(q[0] + Math.cos(an) * d, q[1] + Math.sin(an) * d, Math.max(1, r * 0.17 * (1 - e)), 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      if (s > 0.8) ball(q[0], q[1], r * 0.8, col, ga * c01((s - 0.8) / 0.2));
    }
    // (a little gold crown on a ball's head - x, y: the ball, r: its size; s: dropping on (0 to 1, a little
    // past), a: how clear)
    function crownOn(x, y, r, s, a) {
      var w = r * 1.15 * s, h = r * 0.78 * s, by = y - r * 0.8 - (1 - c01(s)) * r * 0.9, pts = [[-0.5, 0], [-0.5, -0.78], [-0.24, -0.38], [0, -1], [0.24, -0.38], [0.5, -0.78], [0.5, 0]];
      if (!(w > 1) || !(a > 0)) return;
      ctx.globalAlpha = a; ctx.beginPath();
      pts.forEach(function (pt, i) { var px = x + pt[0] * w, py = by + pt[1] * h; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      ctx.closePath(); ctx.fillStyle = GOLD; ctx.fill();
      ctx.lineJoin = "round"; ctx.lineWidth = Math.max(1, r * 0.09); ctx.strokeStyle = "#6b4a00"; ctx.stroke(); ctx.lineJoin = "miter";
      ctx.fillStyle = "#fff4b8";
      [[-0.5, -0.78], [0, -1], [0.5, -0.78]].forEach(function (pt) { ctx.beginPath(); ctx.arc(x + pt[0] * w, by + pt[1] * h, Math.max(1.2, w * 0.08), 0, Math.PI * 2); ctx.fill(); });
      ctx.globalAlpha = 1;
    }
    function draw() {
      if (dead || !model || !W) return;
      use();
      // (every draw from the canvas's own defaults - none left over from the one before: the whole map
      // after ▶ is the very same as before it)
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, offX, offY);
      if (!bare) ctx.clearRect(0, 0, W, H);
      var items = [], range = model.size, fam = getComputedStyle(root).fontFamily || "sans-serif";
      // ▶ Play: each match's moments (js/night-play.js) - what of it is drawn yet - and how far the
      // table's line has come (head: in matches, the line starting at -0.6)
      var N = model.night.matches.length, head = -1;
      var ph = reveal === null || !window.PMCNightPlay ? null : model.night.matches.map(function (m, k) { return window.PMCNightPlay.phase(reveal, k); });
      if (ph) {
        ph.forEach(function (P, k) { if (P.on) head = k - 1 + P.grow; });
        if (reveal > N) head = N - 1 + 0.6 * c01((reveal - N) / 0.5);
      }
      // ▶: the match on show close up (through shot - cam is left as it is), its card over it
      var cd = ph ? cardAt(fam) : null, standNow = ph ? window.PMCNightPlay.standings(model.night, reveal) : null;
      shot = cd ? shotAt(cd.area) : null;
      var closeK = shot ? shot.k : -1, closeW = shot ? shot.w : 0;
      shownCard = cd ? { k: cd.k, g: cd.g, step: cd.step, alpha: cd.alpha, title: cd.title, headline: cd.headline, score: cd.score, result: cd.result, ratings: cd.ratings, box: cd.box } : null;
      var crown = ph ? crownOf(ph) : null;
      shownCrown = crown ? { k: crown.k, ids: crown.ids.slice(), a: crown.a } : null;
      // (▶: who sits the match on show out, through the first 1.5 s or so of who plays - sitOut)
      shownSit = null;
      if (ph) ph.forEach(function (P, k) {
        if (!P.now || P.u >= window.PMCNightPlay.U[2]) return;
        var out = satOut(k), s = c01(P.who / (window.PMCNightPlay.teamed(model.night.matches[k]) ? 0.17 : 0.5));
        if (out.length && s < 1) shownSit = { k: k, ids: out, s: s };
      });
      ballR = [];
      // (the match close up isn't in the fog; the rest of the night steps back a little: back)
      var back = 1 - 0.8 * closeW;
      function fog(d, k) { var f = Math.max(0.3, Math.min(1, 1 - (d + range * 0.25) / (range * 2.4))); return !closeW ? f : k === closeK ? f + (1 - f) * closeW : f * back; }
      model.shapes.forEach(function (sh) {
        var pr = sh.pts.map(project), d = 0;
        pr.forEach(function (q) { d += q[2]; });
        items.push({ d: d / pr.length + 4000, shape: sh, pr: pr });
      });
      model.lines.forEach(function (ln) {
        // (▶: a line still growing is drawn up to where it has come)
        var f = 1;
        if (ph) {
          // (👥 a team's lines: its players' meeting at its join ball, then the join ball's to the game - a
          // player alone on their side: straight in, as the team's players meet)
          var io = ln.kind === "join" || ln.kind === "sideIn" ? inOf(ph, ln.k, ln.side) : null;
          f = ln.kind === "table" ? (head + 0.6) / N : ln.kind === "path" ? ph[ln.k].grow : !io ? ph[ln.k].join : ln.kind === "sideIn" ? io.arrow : io.line;
          if (f <= 0) return;
        }
        var pr = ln.pts.map(project), n = pr.length - 1, upto = f * n;
        for (var s = 0; s < n && s < upto; s++) {
          var b = pr[s + 1];
          if (upto < s + 1) b = partWay(pr[s], b, upto - s);
          items.push({ d: (pr[s][2] + b[2]) / 2, a: pr[s], b: b, ln: ln, u: (s + 0.5) / n });
        }
      });
      drawn = 0;
      model.nodes.forEach(function (nd) {
        // (▶: a ball pops in - not there yet, a little past its size, then its size)
        var sc = ph ? backOut(ph[nd.k].pop) : 1, io = ph && nd.kind === "side" ? inOf(ph, nd.k, nd.side) : null;
        if (io) sc = backOut(io.node); // (👥 a team's join ball: popping in as its players' lines meet there)
        if (sc <= 0) { nd.q = null; return; }
        var q = project(nd.p);
        nd.q = q; nd.sc = sc; drawn++;
        items.push({ d: q[2] - 1, nd: nd, sc: sc });
      });
      items.sort(function (a, b) { return b.d - a.d; });
      hits = [];
      var labels = [];
      items.forEach(function (it) {
        if (it.shape) {
          ctx.beginPath();
          it.pr.forEach(function (q, i) { if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); });
          ctx.strokeStyle = "rgba(232,185,35,0.1)"; ctx.lineWidth = 1.2;
          if (closeW) { ctx.globalAlpha = back; ctx.stroke(); ctx.globalAlpha = 1; } else ctx.stroke();
          return;
        }
        if (it.ln) {
          var ln = it.ln, f = fog(it.d, ln.k), sc = (it.a[3] + it.b[3]) / 2, col, alpha = 1, lw = ln.w, under = 0;
          if (ln.kind === "table") { col = "#f6efe9"; alpha = 0.34; }
          else if (ln.kind === "sideIn") {
            // 👥 a team's way in: its colour (2026-12-05, the user: "the lines should have the color of the
            // team") - the winners' wider, edged in gold, as the result comes in (▶) - gold: the winners still
            col = model.teams[ln.k][ln.side] || GREY; alpha = 1;
            if (ln.winner) { under = ph ? ph[ln.k].win : 1; lw = 4 + 3 * under; }
          }
          else if (ln.kind === "join" && model.teams[ln.k][ln.side]) { col = model.teams[ln.k][ln.side]; alpha = 1; } // (👥 a team player's way to their team's join ball: the team's colour too)
          else if (ln.kind === "path") { col = colourOf(ln.ids[0]); alpha = ln.a0 + (ln.a1 - ln.a0) * it.u; if (hi === ln.ids[0]) alpha = Math.max(alpha, 0.4); } // (followed: their faint stretches a little clearer)
          else { col = colourOf(ln.ids[0]); alpha = 1; }
          if (ln.ids.length && dimmed(ln.ids)) { alpha *= 0.1; }
          else if (hi !== null && !ln.ids.length) alpha *= 0.5;
          ctx.lineCap = alpha < 0.5 || under > 0 ? "butt" : "round"; // (faint pieces end to end, or gold-edged ones: round ends would show as beads)
          if (under > 0) { // (the gold edge under it)
            ctx.beginPath(); ctx.moveTo(it.a[0], it.a[1]); ctx.lineTo(it.b[0], it.b[1]);
            ctx.globalAlpha = under * alpha * f; ctx.strokeStyle = GOLD; ctx.lineWidth = Math.max(1.6, (lw + 3.5) * sc); ctx.stroke();
          }
          ctx.beginPath(); ctx.moveTo(it.a[0], it.a[1]); ctx.lineTo(it.b[0], it.b[1]);
          ctx.globalAlpha = alpha * f;
          ctx.strokeStyle = col; ctx.lineWidth = Math.max(0.8, lw * sc);
          ctx.stroke();
          ctx.globalAlpha = 1;
          return;
        }
        var nd = it.nd, q = nd.q, r = Math.max(2.5, nd.r * q[3]) * it.sc, fg = fog(q[2], nd.k), a = 1;
        // (▶: this match's moments - the gold of its winners comes with the result)
        var P = ph ? ph[nd.k] : null, gold = P ? P.win : 1;
        if (nd.kind === "player") {
          var pl = model.night.players[model.idx[nd.id]], col = colourOf(nd.id), ends = nd.first || nd.last, now = !!(P && P.now && !nd.ghost);
          // in a match they don't play: very faint (a little clearer when followed)
          if (nd.ghost) a = hi === nd.id ? 0.4 : GHOST;
          if (dimmed([nd.id])) a *= 0.13;
          var sit = shownSit && nd.ghost && nd.k === shownSit.k && shownSit.ids.indexOf(nd.id) !== -1 ? shownSit.s : 1; // (▶: going to sit)
          // (▶: the winners of the match on show glow a moment as the result comes in - and, game by game
          // (2026-12-05, "the winning moment should be obvious"), each game's winners as it's won)
          var lit = now && nd.winner && P.after > 0 && P.after < 1 ? 1 - P.after : 0;
          if (now && !lit && P.play > 0 && P.play < 1) {
            var tg = window.PMCNightPlay.tally(model.night.matches[nd.k], P.play), ws0 = tg.last >= 0 ? model.night.matches[nd.k].sides[tg.last] : null;
            if (ws0 && tg.fresh > 0 && ws0.players.indexOf(nd.id) !== -1) lit = tg.fresh;
          }
          if (lit > 0) {
            var gr = r * (1.7 + 1.6 * (1 - lit)), glow = ctx.createRadialGradient(q[0], q[1], r * 0.5, q[0], q[1], gr);
            glow.addColorStop(0, rgba(GOLD, 0.7 * lit * a * fg)); glow.addColorStop(1, rgba(GOLD, 0));
            ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(q[0], q[1], gr, 0, Math.PI * 2); ctx.fill();
          }
          // a ball of their colour - a gold ring: won this one
          if (nd.winner && gold > 0) { ctx.globalAlpha = a * fg * gold; ctx.beginPath(); ctx.arc(q[0], q[1], r + Math.max(1.5, 2.6 * q[3]), 0, Math.PI * 2); ctx.fillStyle = GOLD; ctx.fill(); ctx.globalAlpha = 1; }
          if (sit < 1) sitOut(q, r, col, sit, a, (dimmed([nd.id]) ? 0.13 : 1) * fg);
          else ball(q[0], q[1], nd.ghost ? r * 0.8 : r, col, nd.ghost ? a : a * fg);
          // (👥 on a team: its colour round theirs)
          var ring = nd.ghost ? null : teamRing(nd.k, nd.id, P);
          if (ring && ring.a > 0) {
            ball(q[0], q[1], r, ring.col, a * fg * ring.a);
            ball(q[0], q[1], r * TEAM_CORE, mixHex(col, "#000000", TEAM_DIM * ring.a), a * fg);
            if (ring.letter && r >= 7) {
              ctx.globalAlpha = a * fg * ring.a; ctx.fillStyle = "#ffffff"; ctx.font = "900 " + Math.round(r * 0.95) + "px " + fam; ctx.textAlign = "center"; ctx.textBaseline = "middle";
              ctx.fillText(ring.letter, q[0], q[1] + r * 0.05); ctx.globalAlpha = 1;
            }
          }
          // (▶: crowned - the winners of the game on show)
          var cr = now && crown && crown.k === nd.k && crown.ids.indexOf(nd.id) !== -1 ? crown : null;
          if (cr) crownOn(q[0], q[1], r, cr.s, a * fg * cr.a);
          hits.push({ x: q[0], y: q[1], r: Math.max(16, r + 6), player: nd.id });
          // the name over it: in the first and the last slice (faint with the ball); in between for who plays, when followed or from near enough to read it
          // (▶: and for who plays the match on show, whatever the distance)
          // ...and their rating beside it: just after the match and what it did to it ("Luc 491 +3") for who played it;
          // for who didn't, in the first slice and the last, as the day began and as it ended
          if (ends || now || sit < 0.7 || (!nd.ghost && (hi === nd.id || r >= 12.5))) {
            var extra = "", extraCol = "#f6efe9", extra2 = "", extra2Col = "";
            if (nd.score && !nd.ghost && P && P.win < 0.5) {
              // (▶, the result not in yet: the rating they came in with - the match on show: as its games have
              // made it so far, as on the chips and the card)
              var so = now && standNow ? standNow.of[nd.id] : null;
              if (so && so.rating !== null) extra = String(so.rating);
              else if (nd.score.delta !== null) extra = String(nd.score.after - nd.score.delta);
            } else if (nd.score && !nd.ghost) {
              // who played it: the rating just after, and what the match did to it
              extra = String(nd.score.after);
              if (nd.score.delta !== null) { extra2 = signed(nd.score.delta); extra2Col = nd.score.delta > 0 ? "#5fd98a" : nd.score.delta < 0 ? "#ff7a76" : "#c9a2a2"; }
            } else if (ends) {
              // who didn't, in the first slice and the last: as the day began, as it ended
              var at = nd.first ? pl.ratingBefore : pl.rating;
              if (typeof at === "number") extra = String(at);
            }
            labels.push({ x: q[0], y: q[1] - r - 4 - (cr ? r * 0.62 * c01(cr.s) * cr.a : 0), text: pl.short || pl.name, extra: extra, extraCol: extraCol, extra2: extra2, extra2Col: extra2Col, col: col, a: (sit < 1 ? Math.max(1 - c01((sit - 0.45) / 0.25), ends ? 0.45 : 0) : nd.ghost ? Math.max(0.45, a) * (dimmed([nd.id]) ? 0.3 : 1) : a) * (P ? c01(P.pop * 2) : 1) * (nd.k === closeK ? 1 : back), d: q[2], bold: true, rank: now || sit < 0.7 ? 0.5 : nd.ghost ? 2.5 : ends ? 1 : hi === nd.id ? 1 : 3, big: (now || sit < 0.7) && nd.k === closeK });
          }
        } else if (nd.kind === "side") {
          // 👥 a team's join ball (the same day: "the little gray rounds that represent team joins should be the
          // color of the team and have an arrow pointing toward the game ball"): its team's colour - a gold ring
          // round it as the team wins - and an arrow to the game's ball
          if (hi !== null && nd.ids.indexOf(hi) === -1) a = 0.15;
          var tc = model.teams[nd.k][nd.side] || GREY;
          if (nd.winner && gold > 0) { ctx.globalAlpha = a * fg * gold; ctx.beginPath(); ctx.arc(q[0], q[1], r + Math.max(1.5, 2.6 * q[3]), 0, Math.PI * 2); ctx.fillStyle = GOLD; ctx.fill(); ctx.globalAlpha = 1; }
          ball(q[0], q[1], r, tc, a * fg);
          // (▶: as its players meet there, a ring of its colour going out from it)
          var sio = inOf(ph, nd.k, nd.side), pu = sio ? sio.node : 0;
          if (pu > 0 && pu < 1) {
            var r0 = Math.max(2.5, nd.r * q[3]);
            ctx.globalAlpha = a * fg * (1 - pu); ctx.beginPath(); ctx.arc(q[0], q[1], r0 * (1.3 + 2.6 * pu), 0, Math.PI * 2);
            ctx.strokeStyle = tc; ctx.lineWidth = Math.max(1.5, 4 * q[3] * (1 - pu)); ctx.stroke(); ctx.globalAlpha = 1;
          }
        } else {
          var m = nd.m, mine = hi === null || m.sides.some(function (s) { return s.players.indexOf(hi) !== -1; });
          a = mine ? 1 : 0.2;
          var b = BALLS[m.gameType] || ["", "#f4efe6", 0];
          if (m.winner !== null && gold > 0) { // (a gold ring: it has a winner)
            ctx.globalAlpha = a * fg * gold; ctx.beginPath(); ctx.arc(q[0], q[1], r + Math.max(2, 3.5 * q[3]), 0, Math.PI * 2); ctx.strokeStyle = GOLD; ctx.lineWidth = Math.max(1.5, 2.5 * q[3]); ctx.stroke(); ctx.globalAlpha = 1;
          }
          poolBall(q[0], q[1], r, b, a * fg);
          ballR[nd.k] = r;
          // (👥 each team's way in: its arrow at the ball - faint, as its line, when another player is followed;
          // ▶: once its lines are in, travelling up to the ball)
          (nd.joins || []).forEach(function (j) {
            var jo = inOf(ph, nd.k, j.side), t = jo ? jo.arrow : 1;
            if (j.q && t > 0) arrowIn(q, r, j.q, Math.max(2.5, j.r * j.q[3]) * j.sc, model.teams[nd.k][j.side] || GREY, fg * (hi !== null && j.ids.indexOf(hi) === -1 ? 0.15 : 1), t);
          });
          if (P && P.now && P.play > 0 && P.play < 1) {
            // (▶, as they play: as each game is won, a gold ring going out from the ball and one in its winners'
            // colour after it)
            var tl = window.PMCNightPlay.tally(m, P.play), ws = tl.last >= 0 ? m.sides[tl.last] : null;
            if (tl.fresh > 0) {
              ctx.globalAlpha = 0.95 * tl.fresh * a;
              ctx.beginPath(); ctx.arc(q[0], q[1], r + (6 + 40 * (1 - tl.fresh)) * Math.max(0.6, q[3]), 0, Math.PI * 2);
              ctx.strokeStyle = GOLD; ctx.lineWidth = Math.max(2.5, 6 * tl.fresh * q[3]); ctx.stroke();
              ctx.beginPath(); ctx.arc(q[0], q[1], r + (4 + 22 * (1 - tl.fresh)) * Math.max(0.6, q[3]), 0, Math.PI * 2);
              ctx.strokeStyle = ws && ws.players.length ? colourOf(ws.players[0]) : "#ffffff"; ctx.lineWidth = Math.max(2, 3.5 * tl.fresh * q[3]); ctx.stroke();
              ctx.globalAlpha = 1;
            }
          }
          if (P && P.now) {
            // (▶: the match on show - a light round it as it comes in, then a gold ring spreading out with its result)
            var e = P.after;
            ctx.globalAlpha = (e > 0 ? 0.9 * (1 - e) : 0.5 * c01(P.pop * 2)) * a;
            ctx.beginPath(); ctx.arc(q[0], q[1], r + (e > 0 ? 6 + 30 * e : 6) * Math.max(0.6, q[3]), 0, Math.PI * 2);
            ctx.strokeStyle = e > 0 ? GOLD : "#ffffff"; ctx.lineWidth = e > 0 ? 1 + 3 * (1 - e) : 1.5; ctx.stroke();
            ctx.globalAlpha = 1;
          }
          if (sel === nd.k) { ctx.beginPath(); ctx.arc(q[0], q[1], r + Math.max(5, 8 * q[3]), 0, Math.PI * 2); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.stroke(); }
          hits.push({ x: q[0], y: q[1], r: Math.max(18, r + 6), match: nd.k });
          var sc2 = P && P.win < 0.5 ? "" : scoreText(m);
          labels.push({ x: q[0], y: q[1] + r + 6, text: String(m.n) + (sc2 ? "  " + sc2 : ""), col: sc2 ? GOLD : "#f6efe9", a: a * (nd.k === closeK ? 1 : back), d: q[2], bold: !!sc2, top: true, small: !sc2, rank: P && P.now ? (nd.k === closeK ? 0.6 : 0.5) : 2, big: nd.k === closeK });
        }
      });
      // names and numbers on top: the players' names at the ends and the followed player's first,
      // the matches', the rest - the near ones first; one that would sit on another is left out (zoom in: there's room)
      labels.sort(function (a, b) { return a.rank - b.rank || a.d - b.d; });
      var taken = [];
      labels.forEach(function (lb) {
        var size = Math.round((lb.small ? 11 : 13) * (lb.big ? 1 + 0.55 * closeW : 1)); // (▶: larger close up)
        ctx.font = (lb.bold ? "800 " : "600 ") + size + "px " + fam;
        var wt = ctx.measureText(lb.text).width, we = lb.extra ? ctx.measureText(lb.extra).width + 5 : 0, we2 = lb.extra2 ? ctx.measureText(lb.extra2).width + 5 : 0, w = wt + we + we2 + 10, h = size + 6;
        var x = lb.x - w / 2, y = lb.top ? lb.y : lb.y - h;
        if (taken.some(function (t) { return x < t[0] + t[2] && x + w > t[0] && y < t[1] + t[3] && y + h > t[1]; })) return;
        taken.push([x, y, w, h]);
        ctx.globalAlpha = lb.a * 0.82; ctx.fillStyle = "#140707";
        roundRect(x, y, w, h, 6); ctx.fill();
        ctx.globalAlpha = lb.a; ctx.fillStyle = lb.col; ctx.textBaseline = "middle"; ctx.textAlign = "left";
        ctx.fillText(lb.text, x + 5, y + h / 2 + 0.5);
        if (lb.extra) { ctx.fillStyle = lb.extraCol; ctx.fillText(lb.extra, x + 5 + wt + 5, y + h / 2 + 0.5); }
        if (lb.extra2) { ctx.fillStyle = lb.extra2Col; ctx.fillText(lb.extra2, x + 5 + wt + we + 5, y + h / 2 + 0.5); }
        ctx.globalAlpha = 1;
      });
      shownShot = shot ? { k: shot.k, w: shot.w, zoom: shot.zoom, yaw: shot.yaw, pitch: shot.pitch } : null;
      shot = null;
      if (cd) cd.draw();
      ctx.restore();
    }
    // (a point part way along a projected piece of line)
    function partWay(a, b, w) { return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w, a[3] + (b[3] - a[3]) * w]; }
    function roundRect(x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
    }
    function ball(x, y, r, col, a) {
      var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      g.addColorStop(0, mix(col, "#ffffff", 0.55)); g.addColorStop(0.55, col); g.addColorStop(1, mix(col, "#000000", 0.45));
      ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = "rgba(0,0,0,0.55)"; ctx.stroke(); ctx.globalAlpha = 1;
    }
    function poolBall(x, y, r, b, a) {
      ball(x, y, r, b[2] ? "#f4efe6" : b[1], a);
      ctx.globalAlpha = a;
      if (b[2]) { // (a stripe)
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, Math.max(0, r - 0.5), 0, Math.PI * 2); ctx.clip(); // (a ball only just popping in: no less than nothing)
        ctx.fillStyle = b[1]; ctx.fillRect(x - r, y - r * 0.48, r * 2, r * 0.96); ctx.restore();
      }
      if (b[0] !== "" && r >= 8) {
        ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, Math.PI * 2); ctx.fillStyle = "#f8f4ec"; ctx.fill();
        ctx.fillStyle = "#111"; ctx.font = "800 " + Math.round(r * (b[0] > 9 ? 0.6 : 0.72)) + "px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(b[0]), x, y + 0.5);
      }
      ctx.globalAlpha = 1;
    }
    // "2–0", "8–6" - a single rack with no points is just a win: no score
    function scoreText(m) {
      var order = m.sides.map(function (s, i) { return i; });
      if (m.winner !== null) order.sort(function (a, b) { return (b === m.winner) - (a === m.winner); });
      if (m.sides.some(function (s) { return typeof s.points === "number"; })) return order.map(function (i) { return m.sides[i].points; }).join("–");
      if (m.racks && m.racks.length > 1) return order.map(function (i) { return m.sides[i].score; }).join("–");
      return "";
    }

    // ---- a match in words ----
    function namesOf(ids) { return ids.map(function (id) { var p = model.night.players[model.idx[id]]; return p.short || p.name; }).join(" & "); }
    function showInfo(k) {
      sel = k;
      var m = model.night.matches[k];
      use();
      info.innerHTML = "";
      var close = el("button", "", info);
      close.type = "button"; close.textContent = "×"; close.setAttribute("aria-label", T("nightMap.close"));
      close.addEventListener("click", function () { sel = null; info.hidden = true; draw(); });
      el("b", "", info).textContent = T("nightMap.matchNo", { n: m.n }) + " · " + m.game;
      var vs = m.sides.map(function (s) { return namesOf(s.players); });
      el("div", "", info).textContent = vs.length === 2 ? T("nightMap.versus", { a: vs[0], b: vs[1] }) : vs.join(" · ");
      el("div", "", info).textContent = m.winner === null ? T("nightMap.noWinner") : T("nightMap.wonBy", { names: namesOf(m.sides[m.winner].players) });
      var sc = scoreText(m), extra = [];
      if (sc) extra.push(T("nightMap.score", { score: sc }));
      if (m.raceTo) extra.push(T("nightMap.raceTo", { n: m.raceTo }));
      if (m.skunk) extra.push(T("nightMap.skunk"));
      if (typeof m.ballsLeft === "number") extra.push(TP("nightMap.ballsLeft", m.ballsLeft, { n: m.ballsLeft }));
      if (m.stoppedEarly) extra.push(T("nightMap.stoppedEarly"));
      if (m.tournament) extra.push(T("nightMap.tournament"));
      if (extra.length) el("div", "", info).textContent = extra.join(" · ");
      var mq = model.change[k] || {}, qlist = [];
      m.sides.forEach(function (s) { s.players.forEach(function (id) { if (mq[id]) qlist.push(namesOf([id]) + " " + mq[id].after + (mq[id].delta !== null ? " (" + signed(mq[id].delta) + ")" : "")); }); });
      if (qlist.length) el("div", "", info).textContent = T("nightMap.infoQ", { list: qlist.join(" · ") });
      var ch = [];
      if (m.changes) {
        if (m.changes["in"].length) ch.push(T("nightMap.changeIn", { names: namesOf(m.changes["in"]) }));
        if (m.changes.out.length) ch.push(T("nightMap.changeOut", { names: namesOf(m.changes.out) }));
        if (m.changes.partnersSwitched) ch.push(T("nightMap.partnersSwitched"));
      }
      if (ch.length) el("div", "dim", info).textContent = ch.join(" · ");
      el("div", "dim", info).textContent = T("nightMap.endedAt", { time: clockOf(m.endedAt) });
      info.hidden = false;
      draw();
    }

    // ---- the page around the picture ----
    function renderChrome() {
      use();
      view.setAttribute("aria-label", T("nightMap.aria"));
      save.textContent = T("nightMap.savePicture");
      viewBtns["3d"].textContent = T("nightMap.view3d"); viewBtns.side.textContent = T("nightMap.viewSide"); viewBtns.end.textContent = T(shape === "spiral" ? "nightMap.viewTop" : "nightMap.viewEnd");
      shapeBtns.spiral.textContent = T("nightMap.shapeSpiral"); shapeBtns.line.textContent = T("nightMap.shapeLine");
      shapes.setAttribute("role", "group"); shapes.setAttribute("aria-label", T("nightMap.shapeAria"));
      Object.keys(shapeBtns).forEach(function (n) { shapeBtns[n].className = "pmc-nm-btn" + (shape === n ? " pmc-nm-on" : ""); shapeBtns[n].setAttribute("aria-pressed", shape === n ? "true" : "false"); });
      Object.keys(viewBtns).forEach(function (n) { viewBtns[n].className = "pmc-nm-btn" + (cam.name === n ? " pmc-nm-on" : ""); });
      zoomIn.setAttribute("aria-label", T("nightMap.zoomIn")); zoomOut.setAttribute("aria-label", T("nightMap.zoomOut")); reset.setAttribute("aria-label", T("nightMap.reset"));
      hint.textContent = T("nightMap.hint");
      empty.textContent = T("nightMap.empty");
      legend.innerHTML = ""; chips = [];
      if (model) model.night.players.forEach(function (p) {
        var b = el("button", "pmc-nm-chip", legend);
        b.type = "button";
        el("i", "", b).style.background = p.color;
        el("b", "", b).textContent = p.name;
        var c = { id: p.id, el: b, stats: el("small", "", b), rating: null, change: null };
        c.stats.textContent = T("nightMap.chipStats", { played: p.played, won: p.won });
        if (typeof p.rating === "number") {
          // their rating as the day ended, and what the day did to it
          var q = el("span", "pmc-nm-q", b), ch = typeof p.ratingBefore === "number" ? p.rating - p.ratingBefore : 0;
          el("em", "", q).textContent = T("nightMap.qScore");
          c.rating = el("strong", "", q);
          c.rating.textContent = p.rating;
          c.change = el("span", ch > 0 ? "pmc-nm-up" : ch < 0 ? "pmc-nm-down" : "pmc-nm-flat", q);
          c.change.textContent = changeText(ch);
          q.title = T("nightMap.qScoreTitle", { rating: p.rating, change: signed(ch) });
        }
        b.addEventListener("click", function () { highlight(hi === p.id ? null : p.id); });
        chips.push(c);
      });
      paintChips();
      if (reveal !== null) playChips(reveal);
      key.innerHTML = "";
      [["line", "nightMap.keyTrunk"], ["ball", "nightMap.keyPlay"], ["faint", "nightMap.keyAside"], ["gold", "nightMap.keyGold"], ["team", "nightMap.keyTeam"], ["q", "nightMap.keyQ"]].forEach(function (k) {
        if (k[0] === "q" && !(model && model.night.players.some(function (p) { return typeof p.rating === "number"; }))) return;
        if (k[0] === "team" && !(model && model.teams.some(function (cols) { return cols.some(Boolean); }))) return; // (👥 only on a night with teams)
        var s = el("span", "", key);
        el("i", "pmc-nm-k-" + k[0], s);
        s.appendChild(document.createTextNode(T(k[1])));
      });
      el("span", "", key).textContent = T("nightMap.keyTap");
    }
    function paintChips() {
      chips.forEach(function (c) { c.el.classList.toggle("pmc-nm-on", hi === c.id); c.el.classList.toggle("pmc-nm-off", hi !== null && hi !== c.id); c.el.setAttribute("aria-pressed", hi === c.id ? "true" : "false"); });
    }
    function changeText(ch) { return (ch > 0 ? "▲ " : ch < 0 ? "▼ " : "") + signed(ch).replace(/^[+−]/, ch ? "" : "±"); }
    // ▶ Play: the chips as the night so far has them (js/night-play.js standings) - the rating counting to
    // its new value as a result comes in, the games played and won; who plays the match on show lit, its
    // winners in gold. null: as the day ended.
    function playChips(p) {
      if (!model) return;
      var sd = p === null || !window.PMCNightPlay ? null : window.PMCNightPlay.standings(model.night, p);
      use();
      chips.forEach(function (c) {
        var pl = model.night.players[model.idx[c.id]], o = sd ? sd.of[c.id] : null;
        var stats = T("nightMap.chipStats", { played: o ? o.played : pl.played, won: o ? o.won : pl.won });
        if (c.stats.textContent !== stats) c.stats.textContent = stats;
        if (c.rating) {
          var r = o && o.rating !== null ? o.rating : pl.rating, ch = o && o.rating !== null ? o.change : typeof pl.ratingBefore === "number" ? pl.rating - pl.ratingBefore : 0;
          if (c.rating.textContent !== String(r)) c.rating.textContent = r;
          var cls = ch > 0 ? "pmc-nm-up" : ch < 0 ? "pmc-nm-down" : "pmc-nm-flat";
          if (c.change.className !== cls) c.change.className = cls;
          if (c.change.textContent !== changeText(ch)) c.change.textContent = changeText(ch);
          c.rating.classList.toggle("pmc-np-up", !!(o && o.now && o.moved > 0));
          c.rating.classList.toggle("pmc-np-down", !!(o && o.now && o.moved < 0));
        }
        c.el.classList.toggle("pmc-np-now", !!(o && o.now && !o.winner));
        c.el.classList.toggle("pmc-np-won", !!(o && o.winner));
      });
    }
    function highlight(id) {
      hi = id && model && model.idx[id] !== undefined ? id : null;
      paintChips();
      draw();
    }
    function size() {
      var w = Math.floor(root.clientWidth);
      if (!w) return false;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      var was = tall;
      tall = w < 620;
      view.classList.toggle("pmc-nm-narrow", tall);
      W = w; H = tall ? Math.round(Math.max(420, Math.min(760, (window.innerHeight || 700) * 0.74))) : Math.round(Math.max(380, Math.min(700, w * 0.6)));
      if (was !== tall && cam.name) { var v = views()[cam.name]; cam.yaw = v[0]; cam.pitch = v[1]; }
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      canvas.style.height = H + "px";
      return true;
    }
    function layout(refit) {
      if (dead) return;
      var has = !!model;
      empty.hidden = has; body.hidden = !has;
      if (!has) return;
      var w = Math.floor(root.clientWidth);
      if (!w) return; // (a folded panel: later)
      var changed = w !== lastW, wasTall = tall;
      lastW = w;
      size();
      if (wasTall !== tall) refit = true;
      if (refit || changed) fit();
      draw();
    }
    // a new night: ▶ back at rest - the whole map (one that comes while a video is made: after it)
    function setNight(n) {
      if (player && player.exporting()) { pendingNight = { n: n }; return; }
      reveal = null;
      load(n);
      if (player) player.reset();
    }
    function load(n) {
      nightNow = n;
      model = n && n.matches && n.matches.length ? build(n, shape) : null;
      hi = null; sel = null; info.hidden = true;
      var v = views()[cam.name || "3d"];
      cam.name = cam.name || "3d"; cam.yaw = v[0]; cam.pitch = v[1];
      renderChrome();
      layout(true);
    }
    // the other shape: the same night, the same player followed (▶ where it was)
    function setShape(name) {
      name = name === "line" ? "line" : "spiral";
      if (name === shape) return;
      var keep = hi, keepSel = sel;
      shape = name; cam.name = "3d";
      load(nightNow);
      if (keep) highlight(keep);
      if (keepSel !== null && model) showInfo(keepSel);
    }

    // ---- turning, moving, zooming, tapping ----
    var ptrs = {}, gesture = null, lastTap = 0;
    function local(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    function onDown(e) {
      if (!model) return;
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
      ptrs[e.pointerId] = local(e);
      var ids = Object.keys(ptrs);
      if (ids.length === 1) gesture = { mode: e.shiftKey || e.button === 2 ? "pan" : "turn", start: ptrs[e.pointerId], last: ptrs[e.pointerId], moved: 0 };
      else if (ids.length === 2) {
        var a = ptrs[ids[0]], b = ptrs[ids[1]];
        gesture = { mode: "pinch", dist: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], moved: 99 };
      }
      view.classList.add("pmc-nm-drag");
    }
    function onMove(e) {
      if (!gesture || !ptrs[e.pointerId]) return;
      var p = local(e);
      ptrs[e.pointerId] = p;
      if (gesture.mode === "pinch") {
        var ids = Object.keys(ptrs);
        if (ids.length < 2) return;
        var a = ptrs[ids[0]], b = ptrs[ids[1]], dist = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        takeOver();
        cam.panX += mid[0] - gesture.mid[0]; cam.panY += mid[1] - gesture.mid[1];
        if (gesture.dist > 0) zoomBy(dist / gesture.dist, mid[0], mid[1]); else draw();
        gesture.dist = dist; gesture.mid = mid;
        return;
      }
      var dx = p[0] - gesture.last[0], dy = p[1] - gesture.last[1];
      gesture.moved += Math.abs(dx) + Math.abs(dy);
      gesture.last = p;
      if (gesture.moved < 5) return;
      takeOver();
      if (gesture.mode === "pan") { cam.panX += dx; cam.panY += dy; }
      else {
        cam.yaw -= dx * 0.008; // (the near side goes with the finger)
        cam.pitch = Math.max(-Math.PI / 2 + 0.001, Math.min(Math.PI / 2 - 0.001, cam.pitch + dy * 0.008));
        if (cam.name) { cam.name = ""; renderViewButtons(); }
      }
      draw();
    }
    function renderViewButtons() { Object.keys(viewBtns).forEach(function (n) { viewBtns[n].className = "pmc-nm-btn" + (cam.name === n ? " pmc-nm-on" : ""); }); }
    function onUp(e) {
      var p = ptrs[e.pointerId];
      delete ptrs[e.pointerId];
      if (!gesture) return;
      var tap = gesture.mode !== "pinch" && gesture.moved < 5 && p;
      if (!Object.keys(ptrs).length) { gesture = null; view.classList.remove("pmc-nm-drag"); }
      else if (gesture.mode === "pinch") { var id = Object.keys(ptrs)[0]; gesture = { mode: "turn", start: ptrs[id], last: ptrs[id], moved: 99 }; }
      if (!tap) return;
      var now = Date.now();
      if (now - lastTap < 320) { lastTap = 0; setView("3d"); return; } // (double-tap: back as it was)
      lastTap = now;
      // the nearest thing under the finger: a ball first, then a player
      var best = null;
      hits.forEach(function (h) {
        var d = Math.hypot(h.x - p[0], h.y - p[1]);
        if (d <= h.r && (!best || d < best.d)) best = { d: d, h: h };
      });
      if (!best) return;
      if (best.h.match !== undefined) showInfo(best.h.match);
      else highlight(hi === best.h.player ? null : best.h.player);
    }
    function onWheel(e) {
      if (!model || !(e.ctrlKey || e.metaKey)) return; // (a plain wheel scrolls the page)
      e.preventDefault();
      var p = local(e);
      zoomBy(Math.exp(-e.deltaY * 0.01), p[0], p[1]);
    }
    function onKey(e) {
      var done = true;
      if (/^Arrow/.test(e.key)) takeOver();
      if (e.key === "+" || e.key === "=") zoomBy(1.3);
      else if (e.key === "-") zoomBy(1 / 1.3);
      else if (e.key === "ArrowLeft") { cam.yaw += 0.12; cam.name = ""; renderViewButtons(); draw(); }
      else if (e.key === "ArrowRight") { cam.yaw -= 0.12; cam.name = ""; renderViewButtons(); draw(); }
      else if (e.key === "ArrowUp") { cam.pitch = Math.min(Math.PI / 2 - 0.001, cam.pitch + 0.12); cam.name = ""; renderViewButtons(); draw(); }
      else if (e.key === "ArrowDown") { cam.pitch = Math.max(-Math.PI / 2 + 0.001, cam.pitch - 0.12); cam.name = ""; renderViewButtons(); draw(); }
      else if (e.key === "0") setView("3d");
      else done = false;
      if (done) e.preventDefault();
    }
    function noMenu(e) { e.preventDefault(); }
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", noMenu);
    view.addEventListener("keydown", onKey);
    save.addEventListener("click", function () {
      if (opts.onSavePicture) { opts.onSavePicture(); return; }
      var a = document.createElement("a");
      a.href = pictureDataUrl(); a.download = "night-map.png";
      document.body.appendChild(a); a.click(); a.remove();
    });

    // the picture: what's on show, with the day over it - the whole map, even with ▶ halfway
    function pictureDataUrl() {
      if (!model || !W) return "";
      var was = reveal;
      reveal = null;
      draw();
      var out = document.createElement("canvas"), head = 54;
      out.width = canvas.width; out.height = canvas.height + Math.round(head * dpr);
      var c = out.getContext("2d");
      c.fillStyle = "#140707"; c.fillRect(0, 0, out.width, out.height);
      c.drawImage(canvas, 0, Math.round(head * dpr));
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = "#f6efe9"; c.font = "800 22px " + (getComputedStyle(root).fontFamily || "sans-serif"); c.textBaseline = "middle";
      c.fillText(model.night.title || model.night.day || "", 16, head / 2 + 2);
      c.fillStyle = "#c9a2a2"; c.font = "600 13px " + (getComputedStyle(root).fontFamily || "sans-serif"); c.textAlign = "right";
      c.fillText("Pool Master Counter", W - 16, head / 2 + 2);
      var url = out.toDataURL("image/png");
      reveal = was;
      if (was !== null) draw();
      return url;
    }

    // 🎞️ The map in a video's frame (js/night-play.js draws the words round it): as it is turned now (a
    // ready view as it lies in a wide box), fitted to the frame and a little larger than on screen - a
    // film is watched from further off - each match close up with its card as ▶ has it. Drawn with the
    // same draw(), its box and camera lent for it. Drawn in c as it is scaled and moved (🎞 One video's 3D
    // scenes draw the frame at 1920x1080, 1.5 times ▶'s - js/cue-viewer.js): draw() sets its own transform.
    var VIDEO_SCALE = 1.25;
    function videoPicture(c, rect, p) {
      if (!model) return;
      var keep = { ctx: ctx, W: W, H: H, dpr: dpr, tall: tall, cam: cam, hits: hits, reveal: reveal, shownCard: shownCard, shownShot: shownShot, shownCrown: shownCrown, shownSit: shownSit, ballR: ballR };
      var v = cam.name ? (shape === "spiral" ? VIEWS_SPIRAL : VIEWS)[cam.name] : null;
      var m = c.getTransform ? c.getTransform() : null, s = m && m.a > 0 ? m.a : 1;
      ctx = c; W = rect.w / VIDEO_SCALE; H = rect.h / VIDEO_SCALE; dpr = VIDEO_SCALE * s; tall = false;
      offX = (m ? m.e : 0) + rect.x * s; offY = (m ? m.f : 0) + rect.y * s; bare = true; reveal = p; filming = true;
      cam = { yaw: v ? v[0] : keep.cam.yaw, pitch: v ? v[1] : keep.cam.pitch, zoom: 1, panX: 0, panY: 0, name: keep.cam.name };
      try { fit(); draw(); } finally {
        filmed.frames++;
        if (shownShot && shownShot.w > 0.95) filmed.close++;
        if (shownCard && shownCard.alpha > 0.95) filmed.cards++;
        ctx = keep.ctx; W = keep.W; H = keep.H; dpr = keep.dpr; tall = keep.tall; cam = keep.cam; hits = keep.hits; reveal = keep.reveal;
        shownCard = keep.shownCard; shownShot = keep.shownShot; shownCrown = keep.shownCrown; shownSit = keep.shownSit; ballR = keep.ballR;
        offX = 0; offY = 0; bare = false; filming = false;
      }
    }

    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(function () { if (Math.floor(root.clientWidth) !== lastW) layout(false); });
      ro.observe(root);
    }
    // ▶ Play, under the picture (js/night-play.js)
    if (window.PMCNightPlay) {
      player = window.PMCNightPlay.mount(playBox, {
        t: opts.t, tp: opts.tp, clock: opts.clock, volume: opts.volume, onSaveVideo: opts.onSaveVideo,
        night: function () { return model ? model.night : null; },
        stage: view,
        frame: function (p, onScreen) {
          reveal = p;
          if (p === null) guide = true; // (at rest: ▶ guides the camera next time)
          playChips(p);
          if (onScreen) draw();
        },
        onPlay: function () { guide = true; },
        picture: videoPicture,
        fileName: function (ext) { return "pool-master-counter-night-" + (nightNow && nightNow.day ? nightNow.day : "day") + "-map" + ext; },
        afterVideo: function () { if (pendingNight) { var n = pendingNight.n; pendingNight = null; setNight(n); } }
      });
    }
    setNight(night);

    return {
      setNight: setNight,
      refresh: function () { renderChrome(); layout(false); if (player) player.refresh(); },
      destroy: function () {
        dead = true;
        if (player) player.destroy();
        if (ro) ro.disconnect();
        canvas.removeEventListener("pointerdown", onDown); canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp); canvas.removeEventListener("pointercancel", onUp);
        canvas.removeEventListener("wheel", onWheel); canvas.removeEventListener("contextmenu", noMenu);
        view.removeEventListener("keydown", onKey);
        root.innerHTML = ""; root.classList.remove("pmc-nm");
      },
      highlight: highlight,
      view: setView,
      shape: setShape,
      spots: function () { return hits.map(function (h) { return { x: h.x, y: h.y, match: h.match, player: h.player }; }); }, // (what can be tapped, in the box - tests)
      pictureDataUrl: pictureDataUrl,
      picture: videoPicture,
      pause: function () { if (player) player.pause(); },
      player: function () { return player; },
      state: function () {
        return { matches: model ? model.night.matches.length : 0, players: model ? model.night.players.length : 0, nodes: model ? model.nodes.length : 0, highlight: hi, selected: sel, shape: shape, view: cam.name, yaw: cam.yaw, pitch: cam.pitch, zoom: cam.zoom, width: W,
          reveal: reveal, drawn: drawn, play: player ? player.state() : null, guide: guide, shot: shownShot, card: shownCard, crown: shownCrown, sitting: shownSit, balls: ballR.slice(), filmed: { frames: filmed.frames, close: filmed.close, cards: filmed.cards }, teams: model ? model.teams : null, letters: model ? model.letters : null };
      }
    };
  }

  window.PMCNightMap = { mount: mount };
})();
