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
// - a ball in counts when a cue was seen on the table in the 15 s before it (a shot - not
//   someone racking, or taking a ball out by hand).
// -> the shots as the camera page sends them (record.html's shots.json - js/lib/winning-shots.js
// ballIn reads either): [{ beganAt (the cue first seen), aimAt, endedAt, shot: true, pockets
// [times a ball went in], source: "video" }]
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
    var tp = 0, cn = 0, sx = 0, sy2 = 0, sxx = 0, syy = 0, sxy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, from = pc;
    lab[i] = next; stack[tp++] = i;
    while (tp) {
      var q = stack[--tp], qx = q % w, qy = (q - qx) / w;
      pix[pc++] = q;
      cn++; sx += qx; sy2 += qy; sxx += qx * qx; syy += qy * qy; sxy += qx * qy;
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
      balls.push({ x: mx, y: my, u: uv[0], v: uv[1], area: cn });
    } else if (cn > ballMax * 1.6) {
      big.push({ x: mx, y: my, area: cn, x0: x0, x1: x1, y0: y0, y1: y1 });
    }
  }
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
  return { quad: quad, toTable: toTable, toPx: toPx, area: area, balls: balls, thin: thin, big: big, zones: zones, view: view, lab: lab, w: w, h: h };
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
// -> { drops [{ at, u, v }], cues [ms a cue was seen], frames, tableFrames }
// the table's corner angles (degrees) - the same however the recording zooms or moves
function anglesOf(q) {
  return q.map(function (c, i) {
    var a = q[(i + 3) % 4], b = q[(i + 1) % 4];
    var d = Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]);
    return Math.abs(((d * 180 / Math.PI) + 540) % 360 - 180);
  });
}
function tracker() {
  var tracks = [], drops = [], cues = [], starts = [], frames = 0, tableFrames = 0, nextId = 1, shapes = [];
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
      if (!f || !sameTable(f)) return;
      tableFrames++;
      f.thin.forEach(function (c) { cues.push({ at: at, u: c.u, v: c.v }); });
      // (each ball still here: the one nearest to where it was going - the nearest pairs first)
      var pairs = [], taken = {}, got = {};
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
        t.path.push({ at: at, u: b.u, v: b.v });
        if (t.path.length > 60) t.path.shift();
        t.missed = 0; t.covered = 0; t.clothAfter = 0;
        // (set rolling - still for half a second, then off - with no hand on it: hit by the cue ball, or
        // the cue)
        var back = function (ms) { for (var j = t.path.length - 1; j >= 0; j--) if (t.path[j].at <= at - ms) return t.path[j]; return null; };
        var p2 = back(200), p7 = back(700), bp = apply(f.toPx, b.u, b.v), r = Math.sqrt(f.area) * 0.06;
        if (p2 && p7 && Math.hypot(b.u - p2.u, b.v - p2.v) >= 0.02 && Math.hypot(p2.u - p7.u, p2.v - p7.v) <= 0.008 &&
          !f.big.some(function (g) { return bp[0] >= g.x0 - r && bp[0] <= g.x1 + r && bp[1] >= g.y0 - r && bp[1] <= g.y1 + r; })) starts.push(at);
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
      free.forEach(function (b) { b.track = { id: nextId++, path: [{ at: at, u: b.u, v: b.v }], vu: 0, vv: 0, missed: 0, covered: 0, clothAfter: 0 }; tracks.push(b.track); });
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
      return { drops: drops.filter(function (d) { return none.indexOf(d.pocket) === -1; }), cues: cues, starts: starts, frames: frames, tableFrames: tableFrames };
    }
  };
}

// the shots: each ball in with a cue seen in the 15 s before it - one shot per run of the cue (seen
// again within 3 s), its balls in with it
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
function shotsOf(found) {
  var shots = [], cues = cueTimes(found);
  // (one ball: in at one pocket twice within a second)
  var drops = [];
  found.drops.slice().sort(function (a, b) { return a.at - b.at; }).forEach(function (d) {
    if (!drops.some(function (o) { return o.pocket === d.pocket && d.at - o.at < 1000; })) drops.push(d);
  });
  drops.forEach(function (d) {
    var seen = cues.filter(function (t) { return t <= d.at && t >= d.at - CUE_BEFORE_MS; });
    // (no cue seen: a ball set rolling with no hand on it, in the 10 s before)
    var set = (found.starts || []).filter(function (t) { return t <= d.at && t >= d.at - 10000; });
    if (!seen.length && !set.length) return;
    var lastCue = seen.length ? seen[seen.length - 1] : set[0], began = lastCue;
    for (var i = cues.indexOf(lastCue); i > 0 && cues[i] - cues[i - 1] <= 3000; i--) began = cues[i - 1];
    var shot = shots.filter(function (s) { return s.aimAt === began; })[0];
    if (!shot) { shot = { beganAt: began, aimAt: began, endedAt: d.at, shot: true, pockets: [], source: "video" }; shots.push(shot); }
    shot.pockets.push(d.at);
    shot.endedAt = Math.max(shot.endedAt, d.at + 1000);
  });
  return shots;
}

// The recording's pieces [{ file, from, to (s in it), at (wall-clock ms of its start) }], one
// after the other, looked at frame by frame -> cb(err, { shots, drops, cues, frames, tableFrames })
// (onProgress: how far it's got - { done, total } seconds of video, every second's worth)
function scanPieces(ffmpeg, pieces, cb, onProgress) {
  var track = tracker(), k = 0, rnd = seeded(7), seen = 0;
  var total = pieces.reduce(function (t, pc) { return t + Math.max(0, pc.to - pc.from); }, 0);
  var last = -1, told = function () {
    var done = Math.min(total, seen / FPS);
    if (typeof onProgress !== "function" || done <= last) return;
    last = done;
    try { onProgress({ done: done, total: total }); } catch (e) {}
  };
  (function next() {
    if (k === pieces.length) { seen = total * FPS; told(); var found = track.done(); found.shots = shotsOf(found); found.cueSeen = cueTimes(found); return cb(null, found); }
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

module.exports = { analyze: analyze, tracker: tracker, shotsOf: shotsOf, cueTimes: cueTimes, scanPieces: scanPieces, isCloth: isCloth, seeded: seeded, W: W, H: H, FPS: FPS };
