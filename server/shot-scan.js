// 🔍 The winning shot found in the recording itself (2026-11-28, the user: "it seem that the app is
// not catching the shots. i need a post analysis of the shots when building the videos, basically
// when the camera sees a cue on the table and a ball falling in the pocket before the win"): the
// seconds before a win was entered, looked at again from the recording's files - frame by frame
// (15 a second, small), ffmpeg decoding, the looking done here:
// - the cloth: its green, the biggest patch of it - its four edges (straight lines through where
//   it stops on each row and column, a player leaning over a rail not counted), so a spot on the
//   table is the same spot however the recording zoomed or moved (🎥 Follow the shooter);
// - on it: the balls (ball-sized, round-ish - a rolling one smeared a little), the cue (long and
//   thin), anything bigger (a hand, an arm, someone leaning over);
// - each ball followed from frame to frame; one that rolled up to a pocket and was gone - the
//   cloth (or the pocket's dark) where it was, not a hand or an arm over it - went in;
// - the shots: each time the cue ball (Reversed 8-Ball: the 8 - striker) is hit, a cue seen before
//   it - its balls in till the next hit, over when the table's still again (2026-11-28, the user:
//   "we need to make sure to wait for the ball to move to confirm that the shot is made. the ball
//   will always be the cue ball, except for the 8 ball reversed game", then "sometimes there are 2
//   hits before the win, i need to app to find the win click, then look back to the last shot"):
//   the last hit before the win is the winning shot - the clip ends after its ball in, or after
//   the table's still again; no hit seen: a ball in with a cue before it, not while the cue ball
//   still lies where it was (the player still lining it up);
// - 🎱 any ball rolling, anywhere on the table (2026-12-05, the user: "in the last video, the last
//   shot got cut, again" - 4 Dec, 8-Ball 2-0: the other player's shot from the far end, the 8 in 9 s
//   after the ball in near the camera the clip ended by; One Pocket 8-4: a shot from the far end
//   after 🎥 Follow the shooter reframed - no hit seen in that whole recording, the cue ball there
//   creamy in the afternoon light, never "white" then (see analyze); the far end's ball in missed:
//   the 8 lay a hand's width from the pocket - not seen rolling up to it - and ran into the pocket's
//   own dark, the table's far edge found two ways frame to frame): the times balls were seen
//   rolling, and the times the table couldn't be seen (the balls not where they lay after) - a clip
//   never ends before they stopped (js/lib/winning-shots.js settled).
// -> the shots as the camera page sends them (record.html's shots.json - js/lib/winning-shots.js
// ballIn reads either): [{ beganAt (the cue first seen), aimAt, struckAt (the cue ball hit, when
// seen), endedAt, shot: true, pockets [times a ball went in], source: "video" }] - and moved
// [[from, to] ms - balls rolling], hidden [[from, to] ms - the table not seen, the balls moved]
// Pure looking (analyze, track) for the tests; scanSpan runs ffmpeg over the recording's pieces.
"use strict";
var childProcess = require("child_process");

var W = 640, H = 360, FPS = 15;
var CUE_BEFORE_MS = 15000;   // a ball in counts with a cue seen this long before it
var GONE_FRAMES = 6;         // (0.4 s) not seen for this long: gone
var GATE = 0.12;             // a ball moves at most this far (of the table) from one frame to the next
var NEAR_POCKET = 0.09;      // gone this close to a pocket (of the table)
var ZONE = 0.07;             // each pocket's mouth: the cloth this close to it (of the table)
var BALL_UV = Math.PI * (1.125 / 54) * (1.125 / 104); // a ball, of the table (2.25 in on 54 x 104 in of cloth)
var POCKETS = [[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]];

var CELL = 16;               // the cloth's own colour, patch by patch (px)
var ON_CLOTH = 90;           // a pixel this unlike its patch of cloth (red + green + blue): something on it

// the cloth's green, loosely - in the sun (yellower, paler) or in the shade: hue 70-180°, a little colour
function isCloth(r, g, b) {
  if (g < r || g < b || g < 40) return false;
  var d = g - (r < b ? r : b);
  if (d <= 0 || d < 0.14 * g) return false;
  var k = (b - r) / d; // (the hue: 120° + 60° k)
  return k >= -0.84 && k <= 1;
}

// a straight line through points [x, y] (x = m*y + q when byY - an edge running up the picture -
// else y = m*x + q): the one most of them lie on (others: a player's arm over the rail, a pocket)
// -> { m, q, n (how many on it) } or null
function fitEdge(pts, rnd) {
  if (pts.length < 12) return null;
  var best = null;
  for (var k = 0; k < 160; k++) {
    var a = pts[Math.floor(rnd() * pts.length)], b = pts[Math.floor(rnd() * pts.length)];
    if (Math.abs(a[1] - b[1]) < 8) continue;
    var m = (a[0] - b[0]) / (a[1] - b[1]), q = a[0] - m * a[1], n = 0;
    for (var i = 0; i < pts.length; i++) if (Math.abs(pts[i][0] - (m * pts[i][1] + q)) <= 2) n++;
    if (!best || n > best.n) best = { m: m, q: q, n: n };
  }
  if (!best) return null;
  // (straightened through the ones on it)
  var sy = 0, sx = 0, syy = 0, sxy = 0, c = 0;
  pts.forEach(function (p) {
    if (Math.abs(p[0] - (best.m * p[1] + best.q)) > 2) return;
    sy += p[1]; sx += p[0]; syy += p[1] * p[1]; sxy += p[0] * p[1]; c++;
  });
  var den = c * syy - sy * sy;
  if (c >= 2 && Math.abs(den) > 1e-6) { best.m = (c * sxy - sx * sy) / den; best.q = (sx - best.m * sy) / c; }
  return best;
}

// homography of the unit square onto the quad [tl, tr, br, bl] -> 3x3 (row major), and back
function squareToQuad(p) {
  var x0 = p[0][0], y0 = p[0][1], x1 = p[1][0], y1 = p[1][1], x2 = p[2][0], y2 = p[2][1], x3 = p[3][0], y3 = p[3][1];
  var dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  var den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
function invert3(m) {
  var a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
  var A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
function apply(m, x, y) {
  var w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

// One frame (rgb, w x h): where the table is and what's on it
// -> { quad [tl, tr, br, bl] (px), toTable (px -> 0..1 across, 0..1 down), area (px²), balls [{ x, y,
//   u, v, area }], thin [{ x, y, u, v, len }] (long and thin: a cue - or a cushion's edge in the sun,
//   see shotsOf), big [{ x, y, area }] (hands, arms...), view (a Uint8Array: 1 cloth, 2 something on
//   it, 0 off the table) } - or null (no table found)
function analyze(rgb, w, h, rnd) {
  w = w || W; h = h || H; rnd = rnd || Math.random;
  var n = w * h, cloth = new Uint8Array(n), lab = new Int32Array(n), stack = new Int32Array(n), i, x, y;
  for (i = 0; i < n; i++) cloth[i] = isCloth(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) ? 1 : 0;
  // (the biggest patch of cloth: the table)
  var best = 0, bestN = 0, next = 1;
  for (i = 0; i < n; i++) {
    if (!cloth[i] || lab[i]) continue;
    var top = 0, cnt = 0;
    lab[i] = next; stack[top++] = i;
    while (top) {
      var p = stack[--top]; cnt++;
      var px = p % w;
      if (px > 0 && cloth[p - 1] && !lab[p - 1]) { lab[p - 1] = next; stack[top++] = p - 1; }
      if (px < w - 1 && cloth[p + 1] && !lab[p + 1]) { lab[p + 1] = next; stack[top++] = p + 1; }
      if (p >= w && cloth[p - w] && !lab[p - w]) { lab[p - w] = next; stack[top++] = p - w; }
      if (p < n - w && cloth[p + w] && !lab[p + w]) { lab[p + w] = next; stack[top++] = p + w; }
    }
    if (cnt > bestN) { bestN = cnt; best = next; }
    next++;
  }
  if (bestN < n * 0.06) return null;
  // its edges: where it starts and stops on each row and column (rows / columns at the picture's
  // edge left out - the table cut off there)
  var left = [], right = [], tops = [], bottoms = [];
  for (y = 0; y < h; y++) {
    var a = -1, b = -1;
    for (x = 0; x < w; x++) if (lab[y * w + x] === best) { if (a < 0) a = x; b = x; }
    if (a > 0) left.push([a, y]);
    if (b >= 0 && b < w - 1) right.push([b, y]);
  }
  for (x = 0; x < w; x++) {
    var c = -1, d = -1;
    for (y = 0; y < h; y++) if (lab[y * w + x] === best) { if (c < 0) c = y; d = y; }
    if (c > 0) tops.push([c, x]);
    if (d >= 0 && d < h - 1) bottoms.push([d, x]);
  }
  // (a whole side off the picture: the picture's edge is that side)
  var L = fitEdge(left, rnd) || { m: 0, q: 0, edge: true }, R = fitEdge(right, rnd) || { m: 0, q: w - 1, edge: true };
  var T = fitEdge(tops, rnd) || { m: 0, q: 0, edge: true }, B = fitEdge(bottoms, rnd) || { m: 0, q: h - 1, edge: true };
  // corners: x = Lm*y + Lq meets y = Tm*x + Tq
  var meet = function (v, hz) { var yy = (hz.m * v.q + hz.q) / (1 - hz.m * v.m); return [v.m * yy + v.q, yy]; };
  var quad = [meet(L, T), meet(R, T), meet(R, B), meet(L, B)];
  var area = 0;
  for (i = 0; i < 4; i++) { var q1 = quad[i], q2 = quad[(i + 1) % 4]; area += q1[0] * q2[1] - q2[0] * q1[1]; }
  area = Math.abs(area) / 2;
  if (!(area > n * 0.08) || !quad.every(function (q) { return isFinite(q[0]) && isFinite(q[1]); })) return null;
  // (each side along most of its length - not a line through a player standing in front of it)
  var along = function (e, len) { return e.edge || e.n >= 0.3 * len; };
  if (!along(L, quad[3][1] - quad[0][1]) || !along(R, quad[2][1] - quad[1][1]) || !along(T, quad[1][0] - quad[0][0]) || !along(B, quad[2][0] - quad[3][0])) return null;
  var toPx = squareToQuad(quad), toTable = invert3(toPx);
  // the cloth's own colour, patch by patch (the sun on some of it, shade on the rest) - a patch with
  // little cloth showing (someone over it): its neighbours'
  var cw = Math.ceil(w / CELL), ch = Math.ceil(h / CELL), cells = new Float32Array(cw * ch * 3), cnt2 = new Int32Array(cw * ch);
  for (i = 0; i < n; i++) {
    if (lab[i] !== best) continue;
    var cx = (i % w) / CELL | 0, cy = (i / w) / CELL | 0, ci = cy * cw + cx;
    cells[ci * 3] += rgb[i * 3]; cells[ci * 3 + 1] += rgb[i * 3 + 1]; cells[ci * 3 + 2] += rgb[i * 3 + 2]; cnt2[ci]++;
  }
  var known = new Uint8Array(cw * ch);
  for (i = 0; i < cw * ch; i++) if (cnt2[i] >= CELL * CELL * 0.15) { cells[i * 3] /= cnt2[i]; cells[i * 3 + 1] /= cnt2[i]; cells[i * 3 + 2] /= cnt2[i]; known[i] = 1; }
  for (var pass = 0; pass < 40; pass++) {
    var filled = 0;
    for (var cyy = 0; cyy < ch; cyy++) for (var cxx = 0; cxx < cw; cxx++) {
      var c0 = cyy * cw + cxx;
      if (known[c0]) continue;
      var sr = 0, sg = 0, sb = 0, sn = 0;
      [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (o) {
        var nx = cxx + o[0], ny = cyy + o[1];
        if (nx < 0 || ny < 0 || nx >= cw || ny >= ch || known[ny * cw + nx] !== 1) return;
        var nc = ny * cw + nx; sr += cells[nc * 3]; sg += cells[nc * 3 + 1]; sb += cells[nc * 3 + 2]; sn++;
      });
      if (sn) { cells[c0 * 3] = sr / sn; cells[c0 * 3 + 1] = sg / sn; cells[c0 * 3 + 2] = sb / sn; known[c0] = 2; filled++; }
    }
    for (i = 0; i < cw * ch; i++) if (known[i] === 2) known[i] = 1;
    if (!filled) break;
  }
  // what's on the cloth: inside the edges (a pixel in from them), unlike its patch of cloth
  var inside = function (xx, yy) { return xx > L.m * yy + L.q + 1 && xx < R.m * yy + R.q - 1 && yy > T.m * xx + T.q + 1 && yy < B.m * xx + B.q - 1; };
  var view = new Uint8Array(n);
  for (y = 0; y < h; y++) {
    var fy = Math.min(ch - 1.001, Math.max(0, y / CELL - 0.5)), y0c = fy | 0, ty = fy - y0c;
    for (x = 0; x < w; x++) {
      i = y * w + x;
      if (!inside(x, y)) continue;
      var fx = Math.min(cw - 1.001, Math.max(0, x / CELL - 0.5)), x0c = fx | 0, tx = fx - x0c, diff = 0;
      var a00 = (y0c * cw + x0c) * 3, a01 = a00 + 3, a10 = a00 + cw * 3, a11 = a10 + 3;
      for (var ch3 = 0; ch3 < 3; ch3++) {
        var bgc = (cells[a00 + ch3] * (1 - tx) + cells[a01 + ch3] * tx) * (1 - ty) + (cells[a10 + ch3] * (1 - tx) + cells[a11 + ch3] * tx) * ty;
        diff += Math.abs(rgb[i * 3 + ch3] - bgc);
      }
      view[i] = diff > ON_CLOTH ? 2 : 1;
    }
  }
  lab.fill(0);
  var size = Math.sqrt(area), ballMin = 0.00022 * area, ballMax = 0.0025 * area;
  var balls = [], big = [], thin = [], areaOf = [0], pix = new Int32Array(n), pc = 0;
  // (a cue's part of something: the longest run along it no thicker than a cue - an arm on it or not;
  // not one lying along a cushion - its shadow line in the sun) -> { x, y, u, v, len } or null
  var cuePart = function (from, to, mx, my, vxx, vyy, vxy, major) {
    var th = 0.5 * Math.atan2(2 * vxy, vxx - vyy), co = Math.cos(th), si = Math.sin(th), half = Math.ceil(major) + 2;
    var bins = new Int32Array(half + 1), maxW = 2 * Math.max(2, 0.02 * size);
    for (var k = from; k < to; k++) { var px = pix[k] % w, py = (pix[k] - px) / w, tt = (px - mx) * co + (py - my) * si; bins[Math.max(0, Math.min(half, Math.round((tt + major) / 2)))]++; }
    var bestRun = null, run = null, gap = 0;
    for (var bI = 0; bI <= half; bI++) {
      var cnt = bins[bI];
      if (cnt > 0 && cnt <= maxW) { if (!run) run = { a: bI, b: bI }; run.b = bI; gap = 0; }
      else if (run && cnt === 0 && gap < 1) gap++;
      else { if (run && (!bestRun || run.b - run.a > bestRun.b - bestRun.a)) bestRun = run; run = null; gap = 0; }
    }
    if (run && (!bestRun || run.b - run.a > bestRun.b - bestRun.a)) bestRun = run;
    if (!bestRun || (bestRun.b - bestRun.a + 1) * 2 < 0.12 * size) return null;
    var end = function (bI) { var tt = bI * 2 - major; return apply(toTable, mx + tt * co, my + tt * si); };
    var e1 = end(bestRun.a), e2 = end(bestRun.b), along = function (lo) { return (e1[0] < lo && e2[0] < lo) || (e1[0] > 1 - lo && e2[0] > 1 - lo) || (e1[1] < lo && e2[1] < lo) || (e1[1] > 1 - lo && e2[1] > 1 - lo); };
    if (along(0.07)) return null;
    var tc = (bestRun.a + bestRun.b) - major, cuv = apply(toTable, mx + tc * co, my + tc * si);
    return { x: mx + tc * co, y: my + tc * si, u: cuv[0], v: cuv[1], len: (bestRun.b - bestRun.a + 1) * 2 };
  };
  next = 1;
  for (i = 0; i < n; i++) {
    if (view[i] !== 2 || lab[i]) continue;
    var tp = 0, cn = 0, sx = 0, sy2 = 0, sxx = 0, syy = 0, sxy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, from = pc, whites = 0, darks = 0, id = next;
    lab[i] = next; stack[tp++] = i;
    while (tp) {
      var q = stack[--tp], qx = q % w, qy = (q - qx) / w;
      pix[pc++] = q;
      cn++; sx += qx; sy2 += qy; sxx += qx * qx; syy += qy * qy; sxy += qx * qy;
      var pr = rgb[q * 3], pg = rgb[q * 3 + 1], pb = rgb[q * 3 + 2], hi = Math.max(pr, pg, pb), lo = Math.min(pr, pg, pb);
      // (white: pale, little colour - the light's own a little: the cue ball creamy in the afternoon
      // sun, 4 Dec - about 250, 220, 175 - and never "white" when it had to be grey-white, 60 apart at
      // most; a yellow ball's blue far lower)
      if (lo >= 110 && hi - lo <= 0.42 * hi) whites++; else if (hi <= 70) darks++;
      if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
      if (qx > 0 && view[q - 1] === 2 && !lab[q - 1]) { lab[q - 1] = next; stack[tp++] = q - 1; }
      if (qx < w - 1 && view[q + 1] === 2 && !lab[q + 1]) { lab[q + 1] = next; stack[tp++] = q + 1; }
      if (q >= w && view[q - w] === 2 && !lab[q - w]) { lab[q - w] = next; stack[tp++] = q - w; }
      if (q < n - w && view[q + w] === 2 && !lab[q + w]) { lab[q + w] = next; stack[tp++] = q + w; }
    }
    next++;
    areaOf.push(cn);
    if (cn < ballMin * 0.5) continue;
    var mx = sx / cn, my = sy2 / cn, vxx = sxx / cn - mx * mx, vyy = syy / cn - my * my, vxy = sxy / cn - mx * my;
    var tr = vxx + vyy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - (vxx * vyy - vxy * vxy)));
    var major = 4 * Math.sqrt(Math.max(0, tr / 2 + disc)), minor = 4 * Math.sqrt(Math.max(0, tr / 2 - disc));
    var bw = x1 - x0 + 1, bh = y1 - y0 + 1, fill = cn / (bw * bh);
    var cueBit = major >= 0.18 * size ? cuePart(from, pc, mx, my, vxx, vyy, vxy, major) : null;
    if (cueBit) thin.push(cueBit);
    if (cueBit && cn <= ballMax * 1.6) continue;
    if (cn >= ballMin && cn <= ballMax * 1.6 && fill >= 0.45 && major <= 2.6 * Math.max(1, minor)) {
      var uv = apply(toTable, mx, my);
      // (its look: "white" - the cue ball, most of it white, not a striped one; "black" - the 8 - each
      // a ball's size there at least, not the white bit of a striped one, a chalk mark; ratio: its size
      // to a ball's there, through the table's own perspective)
      var du = apply(toTable, mx + 1, my), dv = apply(toTable, mx, my + 1);
      var ratio = cn * Math.abs((du[0] - uv[0]) * (dv[1] - uv[1]) - (du[1] - uv[1]) * (dv[0] - uv[0])) / BALL_UV, whole = ratio >= 1;
      balls.push({ x: mx, y: my, u: uv[0], v: uv[1], area: cn, ratio: ratio, tone: whole && whites >= 0.6 * cn ? "white" : whole && darks >= 0.55 * cn ? "black" : "colour" });
    } else if (cn > ballMax * 1.6) {
      big.push({ x: mx, y: my, area: cn, x0: x0, x1: x1, y0: y0, y1: y1, id: id });
    }
  }
  // (how much of the cloth something big hides - someone over the table, or standing in front of it)
  var covered = big.reduce(function (t, g) { return t + g.area; }, 0) / area;
  // each pocket's mouth: what's on the cloth there (in balls - a ball's size there, through the
  // table's own perspective - a ball run into the pocket's own dark with it), a hand there (far
  // bigger than a ball there), how dark it is (a pocket's there - the middle ones are on the long
  // sides, which ever pair those are)
  var zones = POCKETS.map(function (pk) {
    var c = apply(toPx, pk[0], pk[1]), cu = apply(toPx, pk[0] + 0.001, pk[1]), cv = apply(toPx, pk[0], pk[1] + 0.001);
    var ballPx = Math.abs((cu[0] - c[0]) * (cv[1] - c[1]) - (cu[1] - c[1]) * (cv[0] - c[0])) / 1e-6 * BALL_UV;
    var corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (o) { return apply(toPx, pk[0] + o[0] * ZONE, pk[1] + o[1] * ZONE); });
    var bx0 = Math.max(0, Math.floor(Math.min.apply(null, corners.map(function (p) { return p[0]; })))), bx1 = Math.min(w - 1, Math.ceil(Math.max.apply(null, corners.map(function (p) { return p[0]; }))));
    var by0 = Math.max(0, Math.floor(Math.min.apply(null, corners.map(function (p) { return p[1]; })))), by1 = Math.min(h - 1, Math.ceil(Math.max.apply(null, corners.map(function (p) { return p[1]; }))));
    var on = 0, bigPx = 0, dark = 0;
    for (var yy = by0; yy <= by1; yy++) for (var xx = bx0; xx <= bx1; xx++) {
      var j = yy * w + xx;
      if (!view[j]) continue;
      var uvz = apply(toTable, xx, yy);
      if (Math.hypot(uvz[0] - pk[0], uvz[1] - pk[1]) > ZONE) continue;
      if (rgb[j * 3] < 45 && rgb[j * 3 + 1] < 45 && rgb[j * 3 + 2] < 45) dark++;
      if (view[j] !== 2) continue;
      if (areaOf[lab[j]] > 6 * ballPx) bigPx++; else on++;
    }
    var unit = Math.max(1, ballPx);
    return { on: on / unit, big: bigPx > 0.5 * unit, dark: dark / unit };
  });
  return { quad: quad, toTable: toTable, toPx: toPx, area: area, balls: balls, thin: thin, big: big, covered: covered, zones: zones, view: view, lab: lab, w: w, h: h };
}

// (POCKETS: the pockets, in the table's own terms - the corners and the middles of the sides,
// either pair: which pair has them, see the tracker)
// the pocket a ball last seen at (u, v), going (vu, vv) a frame, was at or heading into - its
// distance from it in frames (0: there) -> { frames, pocket } or null
function pocketAhead(u, v, vu, vv) {
  var best = null;
  for (var k = 0; k <= 3; k++) {
    var pu = u + vu * k, pv = v + vv * k;
    POCKETS.forEach(function (p) { if (Math.hypot(pu - p[0], pv - p[1]) <= NEAR_POCKET && (!best || k < best.frames)) best = { frames: k, pocket: p }; });
    if (best) return best;
  }
  return null;
}
// what's at (u, v) in this frame: "cloth" (or the pocket's dark - nothing there), "covered" (a hand,
// an arm, something big), "ball"
function lookAt(f, u, v) {
  var p = apply(f.toPx, u, v), r = Math.max(2, Math.round(Math.sqrt(f.area) * 0.012)), cl = 0, other = 0;
  for (var dy = -r; dy <= r; dy++) for (var dx = -r; dx <= r; dx++) {
    var x = Math.round(p[0]) + dx, y = Math.round(p[1]) + dy;
    if (x < 0 || y < 0 || x >= f.w || y >= f.h) continue;
    var k = f.view[y * f.w + x];
    if (k === 2) other++; else cl++;
  }
  var near = f.big.some(function (b) { return p[0] >= b.x0 - r && p[0] <= b.x1 + r && p[1] >= b.y0 - r && p[1] <= b.y1 + r; });
  return near && other > 0 ? "covered" : other > cl ? "ball" : "cloth";
}

// The frames one after the other (track.add(frame analysis, ms)), then track.done()
// -> { drops [{ at, u, v, pocket }], cues [{ at, u, v }], hits [{ at, tone, clean }] (the cue ball - or
//   the 8 - hit; clean: no hand near it), pickups [{ at, tone, u, v }] (picked up by hand - a hand over it,
//   then its spot bare), moving [ms something on the table rolled], lying [{ at, u, v,
//   tone }] (where the white and black balls were seen), frames, tableFrames }
// the table's corner angles (degrees) - the same however the recording zooms or moves
function anglesOf(q) {
  return q.map(function (c, i) {
    var a = q[(i + 3) % 4], b = q[(i + 1) % 4];
    var d = Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]);
    return Math.abs(((d * 180 / Math.PI) + 540) % 360 - 180);
  });
}
// (the middle value of a list of numbers)
function median(xs) {
  var s = xs.slice().sort(function (a, b) { return a - b; }), k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}
// [[from, to] ms] in any order -> in order, the ones gap ms apart or less run together
function joinRanges(list, gap) {
  var out = [];
  list.slice().sort(function (a, b) { return a[0] - b[0]; }).forEach(function (r) {
    var l = out[out.length - 1];
    if (l && r[0] - l[1] <= gap) l[1] = Math.max(l[1], r[1]); else out.push([r[0], r[1]]);
  });
  return out;
}
// 🎱 Balls rolling - any ball, anywhere on the table, the far end's small ones too (2026-12-05, the
// user: "in the last video, the last shot got cut, again" - 4 Dec: the 8 knocked in at the far end
// by the other player 9 s after a ball in near the camera; a shot at the far end after 🎥 Follow the
// shooter reframed - neither a hit seen nor its ball in, the clip ended after the earlier ball in):
// a ball's own steps from one frame to the next, the same way three times at least, a ball's width or
// more all told - in the picture AND on the table: the recording moving (🎥 Follow the shooter) moves
// every ball in the picture alike, not on the table; the table's outline found a little differently
// from one frame to the next moves every ball on the table, not in the picture - each step less what
// most balls did that frame; one jumping back and forth (run together with its shadow, the pocket's
// dark next to it) isn't going anywhere. Not a pocket's own dark, not a bit of a hand or an arm (one
// by something big - a hand, an arm, the cue in it).
var STEP_PX = 0.005, STEP_UV = 0.004, RUN_STEPS = 3, RUN_PX = 0.03, RUN_UV = 0.02;
var HIDDEN = 0.35, HIDDEN_MS = 600;   // more of the cloth than this under something big; a stretch this long not seen: can't say
// the balls (each frame's [{ u, v }], a few frames each) before and after something: the same ones in
// the same spots - each seen in most of the frames on one side there on the other (a ball's width or
// so, the table's outline found a little differently); too few frames, or no balls: can't say (false)
function sameSpots(before, after) {
  if (before.length < 3 || after.length < 3) return false;
  var near = function (a, list) { return list.some(function (b) { return Math.hypot(a.u - b.u, a.v - b.v) <= 0.03; }); };
  var steady = function (frames) {
    var out = [];
    frames.forEach(function (list) {
      list.forEach(function (s) {
        if (near(s, out)) return;
        if (frames.filter(function (l) { return l.some(function (o) { return Math.hypot(o.u - s.u, o.v - s.v) <= 0.02; }); }).length >= Math.ceil(frames.length * 0.6)) out.push(s);
      });
    });
    return out;
  };
  var all = function (frames) { return [].concat.apply([], frames); };
  var a = steady(before), b = steady(after);
  if (!a.length && !b.length) return false;
  return a.every(function (s) { return near(s, all(after)); }) && b.every(function (s) { return near(s, all(before)); });
}
function tracker() {
  var tracks = [], drops = [], cues = [], hits = [], pickups = [], watching = [], moving = [], lying = [], frames = 0, tableFrames = 0, nextId = 1, shapes = [];
  var moved = [], hidden = [], recent = [], gap = null;
  // (a stretch the table couldn't be seen, over: kept - unless the balls lie just where they lay before
  // it, every one of them: nothing rolled then - someone walked past)
  function shut() {
    if (gap.to - gap.from >= HIDDEN_MS && !sameSpots(gap.before, gap.after)) hidden.push([gap.from, gap.to]);
    gap = null;
  }
  var mouths = POCKETS.map(function () { return { seen: [], last: 0, dark: 0, hands: [] }; });
  // (a table outlined unlike most of the last 3 s's - someone standing in front of it: not looked at)
  function sameTable(f) {
    var a = anglesOf(f.quad), like = function (x, y) { return x.every(function (v, k) { return Math.abs(v - y[k]) <= 12; }); };
    shapes.push(a);
    if (shapes.length > 45) shapes.shift();
    if (shapes.length < 8) return true;
    var most = null, mostN = -1;
    shapes.forEach(function (s) { var c = shapes.filter(function (o) { return like(s, o); }).length; if (c > mostN) { mostN = c; most = s; } });
    return like(a, most);
  }
  // (🎱 balls rolling - see STEP_PX: this frame's steps, less what most balls did; a ball's run of
  // steps the same way, a ball's width all told: rolling, from the run's start)
  function rolled(f, at, steps) {
    var size = Math.sqrt(f.area), mx = 0, my = 0, mu = 0, mv = 0, bigIds = {};
    if (steps.length >= 3) {
      mx = median(steps.map(function (s) { return s.dx; })); my = median(steps.map(function (s) { return s.dy; }));
      mu = median(steps.map(function (s) { return s.du; })); mv = median(steps.map(function (s) { return s.dv; }));
    }
    f.big.forEach(function (g) { bigIds[g.id] = true; });
    // (by something big: a pixel of it within a ball and a half of it)
    var byBig = function (b) {
      var r = Math.ceil(1.5 * Math.sqrt(b.area)), cx = Math.round(b.x), cy = Math.round(b.y);
      for (var y = Math.max(0, cy - r); y <= Math.min(f.h - 1, cy + r); y++) for (var x = Math.max(0, cx - r); x <= Math.min(f.w - 1, cx + r); x++) if (bigIds[f.lab[y * f.w + x]]) return true;
      return false;
    };
    steps.forEach(function (s) {
      var t = s.t, b = s.b, px = s.dx - mx, py = s.dy - my, pu = s.du - mu, pv = s.dv - mv, len = Math.hypot(px, py);
      var going = len >= STEP_PX * size && Math.hypot(pu, pv) >= STEP_UV && b.ratio >= 0.3 && b.ratio <= 5 &&
        !POCKETS.some(function (pk) { return Math.hypot(b.u - pk[0], b.v - pk[1]) <= ZONE; }) && !byBig(b);
      if (!going) { t.run = null; return; }
      var run = t.run;
      if (!run || run.last !== s.from || (px * run.px + py * run.py) < 0.5 * len * Math.hypot(run.px, run.py)) run = t.run = { n: 0, first: s.from, nx: 0, ny: 0, nu: 0, nv: 0 };
      run.n++; run.last = at; run.px = px; run.py = py; run.nx += px; run.ny += py; run.nu += pu; run.nv += pv;
      if (run.n >= RUN_STEPS && Math.hypot(run.nx, run.ny) >= RUN_PX * size && Math.hypot(run.nu, run.nv) >= RUN_UV) moved.push([run.first, at]);
    });
  }
  function close(t) {
    // went in: last seen at a pocket or rolling into one (in by when it would have got there), having
    // rolled, the cloth (not a hand) where it was after
    // (rolled: came nearer the pocket over its last second and a half - not a pocket's own dark
    // seen on and off; a ball seen three times at least)
    var path = t.path, last = path[path.length - 1], first = path.filter(function (p) { return p.at >= last.at - 1500; })[0] || path[0];
    var ahead = pocketAhead(last.u, last.v, t.vu, t.vv);
    if (!ahead || path.length < 3) return;
    var off = function (p) { return Math.hypot(p.u - ahead.pocket[0], p.v - ahead.pocket[1]); };
    if (off(first) - off(last) >= 0.03 && t.covered <= 1 && t.clothAfter >= 2) drops.push({ at: last.at + Math.round((ahead.frames + 0.5) * 1000 / FPS), u: last.u, v: last.v, pocket: ahead.pocket.join(","), id: t.id });
  }
  return {
    add: function (f, at) {
      frames++;
      // (the table not found, or not as it's been - someone in front of it - or most of the cloth under
      // something big: what the balls did then, not seen)
      var table = !!f && sameTable(f), dark = !table || f.covered >= HIDDEN;
      var spots = table ? f.balls.filter(function (b) { return !POCKETS.some(function (pk) { return Math.hypot(b.u - pk[0], b.v - pk[1]) <= ZONE; }); }) : null;
      if (dark) {
        if (!gap) gap = { from: at, to: at, before: recent.slice(), after: [] };
        else { gap.to = at; gap.after = []; }
      } else {
        if (gap && gap.after.push(spots) >= 5) shut();
        recent.push(spots);
        if (recent.length > 5) recent.shift();
      }
      if (!table) return;
      tableFrames++;
      f.thin.forEach(function (c) { cues.push({ at: at, u: c.u, v: c.v }); });
      f.balls.forEach(function (b) { if (b.tone !== "colour") lying.push({ at: at, u: b.u, v: b.v, tone: b.tone }); });
      // (each ball still here: the one nearest to where it was going - the nearest pairs first; any of
      // them rolling: the table not still)
      var pairs = [], taken = {}, got = {}, rolling = false, steps = [];
      tracks.forEach(function (t, ti) {
        var last = t.path[t.path.length - 1], dt = Math.min(GONE_FRAMES, t.missed + 1);
        var pu = last.u + t.vu * dt, pv = last.v + t.vv * dt, gate = GATE * Math.min(2, dt);
        f.balls.forEach(function (b, bi) { var d = Math.hypot(b.u - pu, b.v - pv); if (d < gate) pairs.push({ d: d, ti: ti, bi: bi, dt: dt }); });
      });
      pairs.sort(function (a, b) { return a.d - b.d; }).forEach(function (pr) {
        if (got[pr.ti] || taken[pr.bi]) return;
        got[pr.ti] = true; taken[pr.bi] = true;
        var t = tracks[pr.ti], last = t.path[t.path.length - 1], b = f.balls[pr.bi];
        b.track = t;
        t.vu = (b.u - last.u) / pr.dt; t.vv = (b.v - last.v) / pr.dt;
        // (its step since the frame before - or the one before that - in the picture and on the table)
        if (pr.dt <= 2 && last.x !== undefined) steps.push({ t: t, b: b, from: last.at, dx: (b.x - last.x) / pr.dt, dy: (b.y - last.y) / pr.dt, du: t.vu, dv: t.vv });
        t.path.push({ at: at, u: b.u, v: b.v, x: b.x, y: b.y });
        if (t.path.length > 60) t.path.shift();
        t.missed = 0; t.covered = 0; t.clothAfter = 0;
        t.tones[b.tone] = (t.tones[b.tone] || 0) + 1;
        // (a pocket's own dark seen on and off isn't something rolling)
        if (Math.hypot(t.vu, t.vv) >= 0.008 && !POCKETS.some(function (pk) { return Math.hypot(b.u - pk[0], b.v - pk[1]) <= ZONE; })) rolling = true;
      });
      tracks.forEach(function (t, ti) {
        if (got[ti]) return;
        var last = t.path[t.path.length - 1];
        t.missed++;
        var seen = lookAt(f, last.u, last.v);
        if (seen === "covered") t.covered++;
        else if (seen === "cloth") t.clothAfter++;
      });
      var free = f.balls.filter(function (b, bi) { return !taken[bi]; });
      tracks = tracks.filter(function (t) { if (t.missed < GONE_FRAMES) return true; close(t); return false; });
      if (rolling) moving.push(at);
      free.forEach(function (b) { var tones = {}; tones[b.tone] = 1; b.track = { id: nextId++, path: [{ at: at, u: b.u, v: b.v, x: b.x, y: b.y }], vu: 0, vv: 0, missed: 0, covered: 0, clothAfter: 0, tones: tones }; tracks.push(b.track); });
      rolled(f, at, steps);
      // (the cue ball - or the 8 - hit: lying still, then gone from where it lay - the spot bare cloth
      // for a third of a second, the ball not seen there again. While the spot's still taken - the
      // cue's tip on it as the player lines it up, run together with it; an arm over it - it's still
      // there: the hit, when it's bare at last - the last moment something was on it)
      tracks.forEach(function (t) {
        var tone = Object.keys(t.tones).sort(function (x, y) { return t.tones[y] - t.tones[x]; })[0];
        if (tone !== "white" && tone !== "black") return;
        var last = t.path[t.path.length - 1], old = null;
        for (var j = t.path.length - 1; j >= 0; j--) if (t.path[j].at <= at - 500) { old = t.path[j]; break; }
        if (!t.missed && old && Math.hypot(last.u - old.u, last.v - old.v) <= 0.008) { t.rest = { u: last.u, v: last.v, at: at }; return; }
        if (t.rest && (t.missed || Math.hypot(last.u - t.rest.u, last.v - t.rest.v) > 0.03)) {
          var bp = apply(f.toPx, t.rest.u, t.rest.v), r = Math.sqrt(f.area) * 0.06;
          watching.push({ u: t.rest.u, v: t.rest.v, tone: tone, since: at, taken: t.rest.at, bare: 0, look: "ball",
            clean: !f.big.some(function (g) { return bp[0] >= g.x0 - r && bp[0] <= g.x1 + r && bp[1] >= g.y0 - r && bp[1] <= g.y1 + r; }) });
          t.rest = null;
        }
      });
      watching = watching.filter(function (w) {
        // (there again - out from under the cue's tip: lying there still, as it was)
        var back = f.balls.filter(function (b) { return b.tone === w.tone && Math.hypot(b.u - w.u, b.v - w.v) <= 0.025; })[0];
        if (back) { if (back.track) back.track.rest = { u: back.u, v: back.v, at: at }; return false; }
        // (a hand over it last, then bare: picked up, not hit)
        var look = lookAt(f, w.u, w.v);
        if (look === "cloth") w.bare++; else { w.bare = 0; w.taken = at; w.look = look; }
        if (w.bare >= 5) { (w.look !== "covered" ? hits : pickups).push({ at: w.taken, tone: w.tone, clean: w.clean, u: w.u, v: w.v }); return false; }
        return at - w.since < 30000;
      });
      // (each pocket's mouth: a ball's worth gone from it - and not rolled back out onto the cloth, no
      // hand there (two frames - one: the balls meeting, run together): in. The 3 frames before against the 5 from then; a middle pocket only on the
      // pair of sides that's darker there - where the pockets are)
      f.zones.forEach(function (z, k) {
        var m = mouths[k], pk = POCKETS[k];
        m.dark += z.dark;
        // (just outside it, come out of it - its track in it a moment ago: not one arriving, not one
        // seen for the first time - the cue ball, after hitting a ball on the lip in)
        var ring = f.balls.filter(function (b) {
          var d = Math.hypot(b.u - pk[0], b.v - pk[1]);
          if (d <= ZONE || d > ZONE + 0.1) return false;
          var path = b.track ? b.track.path : [], was = path.length > 2 ? path[Math.max(0, path.length - 6)] : null;
          return !!was && Math.hypot(was.u - pk[0], was.v - pk[1]) <= ZONE;
        }).length;
        m.seen.push({ at: at, on: z.on, big: z.big, ring: ring });
        if (m.seen.length > 9) m.seen.shift();
        // (a hand there for a while just before - one going away over the rail, a bit of it left on
        // the cloth: not a ball)
        if (z.big) m.hands.push(at);
        while (m.hands.length && m.hands[0] < at - 2500) m.hands.shift();
        if (m.seen.length < 9) return;
        var before = m.seen.slice(0, 3), after = m.seen.slice(3);
        var was = before.reduce(function (t, x) { return t + x.on; }, 0) / 3, now = Math.max.apply(null, after.map(function (x) { return x.on; }));
        var hand = m.seen.filter(function (x) { return x.big; }).length >= 2, out = Math.max.apply(null, after.map(function (x) { return x.ring; })) > Math.max.apply(null, before.map(function (x) { return x.ring; }));
        var lately = m.hands.filter(function (t) { return t >= after[0].at - 1500 && t < after[0].at; }).length >= 3;
        if (was - now >= 0.6 && was - now <= 3.5 && !hand && !lately && !out && after[0].at - m.last > 1000) {
          m.last = after[0].at;
          drops.push({ at: after[0].at, u: pk[0], v: pk[1], pocket: pk.join(","), mouth: k });
        }
      });
    },
    done: function () {
      tracks.forEach(function (t) { if (t.missed >= 2) close(t); });
      tracks = [];
      // (the middle pockets: on the pair of sides darker there)
      var across = mouths[4].dark + mouths[5].dark, along = mouths[6].dark + mouths[7].dark, none = across > along ? ["0,0.5", "1,0.5"] : ["0.5,0", "0.5,1"];
      // (🎱 the balls rolling, as runs of time; the table not to be seen - HIDDEN_MS or longer - the
      // balls not seen again after it: as if they rolled till then)
      if (gap) shut();
      return { drops: drops.filter(function (d) { return none.indexOf(d.pocket) === -1; }), cues: cues, hits: hits, pickups: pickups, moving: moving, lying: lying, frames: frames, tableFrames: tableFrames,
        moved: joinRanges(moved, 250), hidden: hidden };
    }
  };
}

// the times a cue was seen on the table
function cueTimes(found) {
  // (a "cue" in the same spot a third of the time - the sun along a cushion, a line on the cloth: not
  // one; a cue seen several times in a frame: once)
  var grid = {}, cell = function (c) { return Math.round(c.u / 0.04) + "," + Math.round(c.v / 0.04); };
  found.cues.forEach(function (c) { grid[cell(c)] = (grid[cell(c)] || 0) + 1; });
  var near = function (c) { var n = 0, a = Math.round(c.u / 0.04), b = Math.round(c.v / 0.04); for (var i = -1; i <= 1; i++) for (var j = -1; j <= 1; j++) n += grid[(a + i) + "," + (b + j)] || 0; return n; };
  var cues = found.cues.filter(function (c) { return near(c) < found.tableFrames / 3; }).map(function (c) { return c.at; })
    .filter(function (t, k, all) { return k === 0 || t !== all[k - 1]; });
  return cues;
}
// the striker's hits (the cue ball - "white"; Reversed 8-Ball: the 8 - "black"), each with the cue seen
// on the table in the 2.5 s before it (or, its spot gone bare, no hand near it: a cue the camera
// missed): its spot gone bare (see the tracker) - a hand over it last, the cue there: the bridge
// hand, a hit; no cue: picked up - with it seen rolling away, or the table rolling, just after; or a
// run of it seen rolling, frame after frame further on, after a second of not - not within 3 s of it
// picked up (rolled back up the table by hand after the game); one within a second and a half of
// another: the same -> [ms]
function hitsOf(found, striker) {
  var tone = striker || "white", cues = cueTimes(found), moving = found.moving || [];
  var pts = (found.lying || []).filter(function (p) { return p.tone === tone; }), cand = [];
  var cueNear = function (t) { return cues.some(function (c) { return c >= t - 2500 && c <= t + 700; }); };
  var picked = (found.pickups || []).filter(function (p) { return p.tone === tone && !cueNear(p.at); });
  (found.hits || []).concat((found.pickups || []).map(function (p) { return Object.assign({ pickup: true }, p); })).forEach(function (h) {
    if (h.tone !== tone) return;
    var near = cueNear(h.at);
    if (h.pickup && !near) return;
    var away = pts.some(function (p) { return p.at > h.at && p.at <= h.at + 1500 && Math.hypot(p.u - h.u, p.v - h.v) >= 0.03; });
    if ((away || moving.some(function (t) { return t > h.at && t <= h.at + 1000; })) && (near || (h.clean && !h.pickup))) cand.push(h.at);
  });
  // (its runs of rolling: a step on each frame or two, three at least)
  var run = null, last = -Infinity, done = function () {
    if (run && run.n >= 3 && run.start - last > 1000 && cueNear(run.start) && !picked.some(function (p) { return run.start >= p.at - 500 && run.start <= p.at + 3000; })) cand.push(run.start);
  };
  stepsOf(pts).forEach(function (st) {
    if (!run || st.from - run.end > 300) { done(); if (run) last = run.end; run = { start: st.from, end: st.to, n: 0 }; }
    run.end = st.to; run.n++;
  });
  done();
  var hits = [];
  cand.sort(function (x, y) { return x - y; }).forEach(function (t) { if (!hits.length || t - hits[hits.length - 1] > 1500) hits.push(t); });
  return hits;
}
// the striker lying in one spot from 5 s before t to a second after (seen there in each part of it):
// not hit yet - the player still lining it up (2026-11-28, the user: "we need to make sure to wait for
// the ball to move to confirm that the shot is made ... i see a video where the shot is detected but
// not done yet as the player takes longer to line up the shot"); not seen well enough to say: false.
// (something white there nearly all along - a chalk mark, the spot: not the cue ball)
function stillLying(found, striker, t) {
  var tone = striker || "white", all = (found.lying || []).filter(function (p) { return p.tone === tone; });
  var pts = all.filter(function (p) { return p.at >= t - 5000 && p.at <= t + 1200; });
  var parts = [[t - 5000, t - 3000], [t - 3000, t - 300], [t + 200, t + 1200]];
  var fixed = function (c) { return all.filter(function (p) { return Math.hypot(p.u - c.u, p.v - c.v) <= 0.015; }).length >= 0.7 * found.tableFrames; };
  return pts.filter(function (p) { return p.at < t - 3000; }).some(function (c) {
    if (fixed(c)) return false;
    return parts.every(function (pt) { return pts.filter(function (p) { return p.at >= pt[0] && p.at <= pt[1] && Math.hypot(p.u - c.u, p.v - c.v) <= 0.015; }).length >= 2; });
  });
}
// a ball's steps: each sighting from the one just before it (a frame or two before), a little further
// on - not one jump (something else seen there) -> [{ from, to }] (ms)
function stepsOf(pts) {
  var steps = [];
  for (var i = 1, j = 0; i < pts.length; i++) {
    if (pts[i].at === pts[i - 1].at) continue;
    j = i - 1;
    while (j > 0 && pts[j - 1].at === pts[j].at) j--;
    var d = Math.hypot(pts[i].u - pts[j].u, pts[i].v - pts[j].v);
    if (pts[i].at - pts[j].at <= 140 && d >= 0.008 && d <= 0.15) steps.push({ from: pts[j].at, to: pts[i].at, u: pts[j].u, v: pts[j].v });
  }
  return steps;
}
// the striker seen rolling in the 6 s before t: frame after frame a little further on (a few times) -
// when it was first -> ms or null
function rolledBefore(found, striker, t) {
  var tone = striker || "white", pts = (found.lying || []).filter(function (p) { return p.tone === tone && p.at >= t - 6000 && p.at <= t + 300; });
  var steps = stepsOf(pts);
  return steps.length >= 4 ? steps[0].from : null;
}
// the shots (2026-11-28, the user: "sometimes there are 2 hits before the win, i need to app to find
// the win click, then look back to the last shot so the score board appears only on the last cue hit
// before the win"): from each hit of the striker (see hitsOf) - its balls in till the next hit, over
// when nothing on the table has rolled for a second (no rolling seen: 2 s after; until - the win
// entered - at the latest); so the last hit before the win is the shot the clip ends after, a ball
// seen going in after it or not. A ball in no hit seen goes with (before the first, or more than 20 s
// after one): each with a cue seen in the 15 s before it, or the striker seen rolling in the 6 s before (see rolledBefore) - not while the
// striker still lay where it was (see stillLying) - one shot per run of the cue (seen again within
// 3 s), its balls in with it.
// -> [{ beganAt, aimAt (the hit - none seen: when it was first seen rolling, or the cue last seen),
//   struckAt (or null), endedAt, shot: true, pockets, source: "video" }]
function shotsOf(found, striker, until) {
  var shots = [], cues = cueTimes(found), hits = hitsOf(found, striker), moving = found.moving || [], end = until > 0 ? until : Infinity;
  // (one ball: in at one pocket twice within a second; none after the win was entered)
  var drops = [];
  found.drops.slice().sort(function (a, b) { return a.at - b.at; }).forEach(function (d) {
    if (d.at <= end && !drops.some(function (o) { return o.pocket === d.pocket && d.at - o.at < 1000; })) drops.push(d);
  });
  var runOf = function (t) { var began = t; for (var i = cues.indexOf(t); i > 0 && cues[i] - cues[i - 1] <= 3000; i--) began = cues[i - 1]; return began; };
  // (the balls in no hit seen goes with - before the first, or more than 20 s after one: its own)
  var after = function (d) { return hits.some(function (hit, k) { return d.at > hit && d.at < (k + 1 < hits.length ? Math.min(hits[k + 1], hit + 20000) : hit + 20000); }); };
  drops.filter(function (d) { return !after(d); }).forEach(function (d) {
    if (stillLying(found, striker, d.at)) return;
    var seen = cues.filter(function (t) { return t <= d.at && t >= d.at - CUE_BEFORE_MS; }), rolled = rolledBefore(found, striker, d.at);
    if (!seen.length && rolled === null) return;
    // (its hit not seen: when it was seen rolling - else the last moment the cue was seen before it)
    var began = seen.length ? runOf(seen[seen.length - 1]) : rolled;
    var shot = shots.filter(function (sh) { return sh.beganAt === began; })[0];
    if (!shot) { shot = { beganAt: began, aimAt: rolled !== null ? rolled : seen[seen.length - 1], struckAt: rolled, endedAt: d.at, shot: true, pockets: [], source: "video" }; shots.push(shot); }
    shot.pockets.push(d.at);
    shot.endedAt = Math.min(end, Math.max(shot.endedAt, d.at + 1000));
  });
  hits.forEach(function (hit, k) {
    var next = Math.min(k + 1 < hits.length ? hits[k + 1] : Infinity, hit + 20000);
    // (all still: the first second with nothing rolling, after it)
    var roll = moving.filter(function (t) { return t > hit && t < next; }), still = roll.length ? roll[roll.length - 1] + 100 : hit + 2000;
    for (var i = 0, from = hit; i < roll.length; i++) {
      if (roll[i] - from >= 1000 && from > hit + 300) { still = from + 100; break; }
      from = roll[i];
    }
    var seen = cues.filter(function (t) { return t <= hit && t >= hit - CUE_BEFORE_MS; });
    shots.push({ beganAt: seen.length ? Math.min(runOf(seen[seen.length - 1]), hit) : hit, aimAt: hit, struckAt: hit, endedAt: Math.min(still, next, end), shot: true,
      pockets: drops.filter(function (d) { return d.at > hit && d.at < next; }).map(function (d) { return d.at; }), source: "video" });
  });
  return shots;
}

// The recording's pieces [{ file, from, to (s in it), at (wall-clock ms of its start) }], one
// after the other, looked at frame by frame -> cb(err, { shots, drops, cues, moved, hidden, frames, tableFrames })
// (onProgress: how far it's got - { done, total } seconds of video, every second's worth; striker:
// "white" - the cue ball - or "black" - Reversed 8-Ball's 8; until: the win entered - a shot over by
// then at the latest)
function scanPieces(ffmpeg, pieces, cb, onProgress, striker, until) {
  var track = tracker(), k = 0, rnd = seeded(7), seen = 0;
  var total = pieces.reduce(function (t, pc) { return t + Math.max(0, pc.to - pc.from); }, 0);
  var last = -1, told = function () {
    var done = Math.min(total, seen / FPS);
    if (typeof onProgress !== "function" || done <= last) return;
    last = done;
    try { onProgress({ done: done, total: total }); } catch (e) {}
  };
  (function next() {
    if (k === pieces.length) { seen = total * FPS; told(); var found = track.done(); found.shots = shotsOf(found, striker, until); found.struck = hitsOf(found, striker); found.cueSeen = cueTimes(found); return cb(null, found); }
    var pc = pieces[k++], frameBytes = W * H * 3, buf = Buffer.alloc(0), idx = 0;
    var args = ["-hide_banner", "-loglevel", "error", "-ss", pc.from.toFixed(3), "-i", pc.file, "-t", (pc.to - pc.from).toFixed(3), "-an",
      "-vf", "fps=" + FPS + ",scale=" + W + ":" + H, "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1"];
    var child = childProcess.spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] }), err = "";
    child.stdout.on("data", function (chunk) {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      while (buf.length >= frameBytes) {
        var frame = buf.subarray(0, frameBytes);
        buf = buf.subarray(frameBytes);
        track.add(analyze(frame, W, H, rnd), Math.round(pc.at + pc.from * 1000 + (idx++ * 1000) / FPS));
        if (++seen % FPS === 0) told();
      }
    });
    child.stderr.on("data", function (d) { err += d; });
    child.on("error", function (e) { cb(e); });
    child.on("close", function (code) { if (code) return cb(new Error("ffmpeg: " + (err.trim().split("\n").pop() || code))); next(); });
  })();
}
// (the same edges every time for the same frames)
function seeded(s) { return function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }

module.exports = { analyze: analyze, tracker: tracker, shotsOf: shotsOf, hitsOf: hitsOf, stillLying: stillLying, rolledBefore: rolledBefore, cueTimes: cueTimes, sameSpots: sameSpots, scanPieces: scanPieces, isCloth: isCloth, seeded: seeded, W: W, H: H, FPS: FPS };
