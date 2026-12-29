// 📲 A QR code drawn here, in the browser (2026-12-29, the owner: "when i clik host a game in the website, it should give
// me a scannable starting point for anyone wanting to join the game in the website"). The link carries the Club's
// invite code, so it never goes to a QR web service - and the website has no /api/qr.png (that's the Mac server's).
// Byte mode, versions 1-10 (up to 213 characters at level M), the mask chosen by the standard's four penalty rules,
// exactly as the `qrcode` package the local server uses does it (tests/test_qr.js compares the two, module by module).
// Written for this app; no third-party code.
//
//   PMCQr.encode(text, level)  → { size, modules }   modules[row][col] true = dark; level "L" | "M" | "Q" | "H" (M)
//   PMCQr.draw(canvas, text, px, level)              the code on a canvas, `px` pixels a side, a 4-module quiet zone
//   PMCQr.svg(text, level)                           the same as an SVG string
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PMCQr = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- the tables (ISO/IEC 18004), versions 1-10 ----
  // [ec codewords per block, blocks of group 1, data codewords each, blocks of group 2, data codewords each]
  var BLOCKS = {
    L: [[7, 1, 19, 0, 0], [10, 1, 34, 0, 0], [15, 1, 55, 0, 0], [20, 1, 80, 0, 0], [26, 1, 108, 0, 0], [18, 2, 68, 0, 0], [20, 2, 78, 0, 0], [24, 2, 97, 0, 0], [30, 2, 116, 0, 0], [18, 2, 68, 2, 69]],
    M: [[10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0], [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]],
    Q: [[13, 1, 13, 0, 0], [22, 1, 22, 0, 0], [18, 2, 17, 0, 0], [26, 2, 24, 0, 0], [18, 2, 15, 2, 16], [24, 4, 19, 0, 0], [18, 2, 14, 4, 15], [22, 4, 18, 2, 19], [20, 4, 16, 4, 17], [24, 6, 19, 2, 20]],
    H: [[17, 1, 9, 0, 0], [28, 1, 16, 0, 0], [22, 2, 13, 0, 0], [16, 4, 9, 0, 0], [22, 2, 11, 2, 12], [28, 4, 15, 0, 0], [26, 4, 13, 1, 14], [26, 4, 14, 2, 15], [24, 4, 12, 4, 13], [28, 6, 15, 2, 16]]
  };
  // the centres of the alignment patterns, per version
  var ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  // the bits left over once the codewords are placed (versions 2-6 have 7)
  var REMAINDER = [0, 7, 7, 7, 7, 7, 0, 0, 0, 0];
  var LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };
  var MAX_VERSION = 10;

  // ---- GF(256), the Reed-Solomon field (primitive polynomial 0x11D) ----
  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1, i;
    for (i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  function mul(a, b) { return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]; }
  // the generator polynomial of `n` error-correction codewords
  function generator(n) {
    var g = [1], i, j, next;
    for (i = 0; i < n; i++) {
      next = new Array(g.length + 1);
      for (j = 0; j <= g.length; j++) next[j] = 0;
      for (j = 0; j < g.length; j++) {
        next[j] ^= g[j];
        next[j + 1] ^= mul(g[j], EXP[i]);
      }
      g = next;
    }
    return g;
  }
  function ecCodewords(data, n) {
    var g = generator(n), rest = data.slice().concat(new Array(n).fill(0)), i, j, lead;
    for (i = 0; i < data.length; i++) {
      lead = rest[i];
      if (lead === 0) continue;
      for (j = 0; j < g.length; j++) rest[i + j] ^= mul(g[j], lead);
    }
    return rest.slice(data.length);
  }

  // ---- the data: UTF-8 bytes, byte mode ----
  function utf8(text) {
    var out = [], i, c;
    text = String(text);
    for (i = 0; i < text.length; i++) {
      c = text.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < text.length) {
        c = 0x10000 + ((c - 0xD800) << 10) + (text.charCodeAt(++i) - 0xDC00);
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }
  function dataCapacity(spec) { return spec[1] * spec[2] + spec[3] * spec[4]; }
  // the smallest version whose data codewords hold the bytes (mode 4 bits, count 8 or 16 bits)
  function pickVersion(bytes, level) {
    var v, spec, countBits, needBits;
    for (v = 1; v <= MAX_VERSION; v++) {
      spec = BLOCKS[level][v - 1];
      countBits = v < 10 ? 8 : 16;
      needBits = 4 + countBits + bytes.length * 8;
      if (needBits <= dataCapacity(spec) * 8) return v;
    }
    return 0;
  }
  function dataCodewords(bytes, version, level) {
    var spec = BLOCKS[level][version - 1], cap = dataCapacity(spec), bits = [], i, pads, k;
    var put = function (value, n) { for (var b = n - 1; b >= 0; b--) bits.push((value >> b) & 1); };
    put(4, 4);
    put(bytes.length, version < 10 ? 8 : 16);
    for (i = 0; i < bytes.length; i++) put(bytes[i], 8);
    // the terminator (up to 4 zeros), then to a whole byte
    for (i = 0; i < 4 && bits.length < cap * 8; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    var words = [];
    for (i = 0; i < bits.length; i += 8) {
      k = 0;
      for (pads = 0; pads < 8; pads++) k = (k << 1) | bits[i + pads];
      words.push(k);
    }
    // the pad codewords, 0xEC and 0x11 by turns
    for (i = 0; words.length < cap; i++) words.push(i % 2 ? 0x11 : 0xEC);
    return words;
  }
  // the blocks' data and error-correction codewords, interleaved as the standard places them
  function finalCodewords(words, version, level) {
    var spec = BLOCKS[level][version - 1], ecLen = spec[0], blocks = [], offset = 0, i, j, g, longest = 0;
    for (g = 1; g <= 3; g += 2) {
      for (i = 0; i < spec[g]; i++) {
        var block = words.slice(offset, offset + spec[g + 1]);
        offset += spec[g + 1];
        blocks.push({ data: block, ec: ecCodewords(block, ecLen) });
        if (block.length > longest) longest = block.length;
      }
    }
    var out = [];
    for (i = 0; i < longest; i++) for (j = 0; j < blocks.length; j++) if (i < blocks[j].data.length) out.push(blocks[j].data[i]);
    for (i = 0; i < ecLen; i++) for (j = 0; j < blocks.length; j++) out.push(blocks[j].ec[i]);
    return out;
  }

  // ---- the matrix ----
  function Matrix(size) {
    this.size = size;
    this.dark = new Uint8Array(size * size);
    this.fixed = new Uint8Array(size * size); // (function patterns and format areas: never masked)
  }
  Matrix.prototype.get = function (r, c) { return this.dark[r * this.size + c]; };
  Matrix.prototype.set = function (r, c, on, fixed) {
    this.dark[r * this.size + c] = on ? 1 : 0;
    if (fixed) this.fixed[r * this.size + c] = 1;
  };
  Matrix.prototype.isFixed = function (r, c) { return this.fixed[r * this.size + c] === 1; };

  function placeFinder(m, row, col) {
    var r, c, on;
    for (r = -1; r <= 7; r++) {
      if (row + r < 0 || row + r >= m.size) continue;
      for (c = -1; c <= 7; c++) {
        if (col + c < 0 || col + c >= m.size) continue;
        on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
        m.set(row + r, col + c, on, true);
      }
    }
  }
  function placeAlignment(m, row, col) {
    var r, c, on;
    for (r = -2; r <= 2; r++) for (c = -2; c <= 2; c++) {
      on = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      m.set(row + r, col + c, on, true);
    }
  }
  function placePatterns(m, version) {
    var size = m.size, i, j, centres = ALIGN[version - 1], last = centres.length - 1;
    placeFinder(m, 0, 0);
    placeFinder(m, 0, size - 7);
    placeFinder(m, size - 7, 0);
    // timing
    for (i = 8; i < size - 8; i++) {
      m.set(6, i, i % 2 === 0, true);
      m.set(i, 6, i % 2 === 0, true);
    }
    // alignment (none over a finder)
    for (i = 0; i < centres.length; i++) for (j = 0; j < centres.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      placeAlignment(m, centres[i], centres[j]);
    }
    // the format areas held for later (fixed, so the data flows around them), then the dark module
    for (i = 0; i < 9; i++) { if (i !== 6) { m.set(8, i, false, true); m.set(i, 8, false, true); } }
    for (i = size - 8; i < size; i++) { m.set(8, i, false, true); m.set(i, 8, false, true); }
    m.set(size - 8, 8, true, true);
    if (version >= 7) {
      for (i = 0; i < 6; i++) for (j = 0; j < 3; j++) {
        m.set(i, size - 11 + j, false, true);
        m.set(size - 11 + j, i, false, true);
      }
    }
  }
  // BCH check bits: `value` shifted up `shift` bits, then the remainder of its division by `poly` (the format's
  // 15-bit code: 5 data bits, poly 0x537; the version's 18-bit code: 6 data bits, poly 0x1F25)
  function bch(value, poly, shift, bits) {
    var rem = value << shift, i;
    for (i = bits - 1; i >= shift; i--) if (rem & (1 << i)) rem ^= poly << (i - shift);
    return (value << shift) | rem;
  }
  function placeFormat(m, level, mask) {
    var size = m.size, data = (LEVEL_BITS[level] << 3) | mask, bits = bch(data, 0x537, 10, 15) ^ 0x5412, i, on;
    for (i = 0; i < 15; i++) {
      on = ((bits >> i) & 1) === 1;
      // around the top-left finder
      if (i < 6) m.set(i, 8, on, true);
      else if (i < 8) m.set(i + 1, 8, on, true);
      else m.set(8, i === 8 ? 7 : 14 - i, on, true); // (bits 8-14 along row 8, the timing column skipped)
      // the other two copies
      if (i < 8) m.set(8, size - 1 - i, on, true);
      else m.set(size - 15 + i, 8, on, true);
    }
  }
  function placeVersion(m, version) {
    if (version < 7) return;
    var size = m.size, bits = bch(version, 0x1F25, 12, 18), i, on;
    for (i = 0; i < 18; i++) {
      on = ((bits >> i) & 1) === 1;
      m.set(Math.floor(i / 3), size - 11 + (i % 3), on, true);
      m.set(size - 11 + (i % 3), Math.floor(i / 3), on, true);
    }
  }
  // the codewords zigzag up and down in two-column strips from the bottom right, skipping the timing column
  function placeData(m, codewords) {
    var size = m.size, bit = 0, total = codewords.length * 8, col, row, up = true, c, r, on, i;
    for (col = size - 1; col > 0; col -= 2) {
      if (col === 6) col = 5;
      for (i = 0; i < size; i++) {
        row = up ? size - 1 - i : i;
        for (c = 0; c < 2; c++) {
          r = row;
          var cc = col - c;
          if (m.isFixed(r, cc)) continue;
          on = bit < total ? ((codewords[bit >> 3] >> (7 - (bit & 7))) & 1) === 1 : false;
          m.set(r, cc, on, false);
          bit++;
        }
      }
      up = !up;
    }
  }
  function maskAt(mask, i, j) {
    switch (mask) {
      case 0: return (i + j) % 2 === 0;
      case 1: return i % 2 === 0;
      case 2: return j % 3 === 0;
      case 3: return (i + j) % 3 === 0;
      case 4: return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0;
      case 5: return (i * j) % 2 + (i * j) % 3 === 0;
      case 6: return ((i * j) % 2 + (i * j) % 3) % 2 === 0;
      default: return ((i * j) % 3 + (i + j) % 2) % 2 === 0;
    }
  }
  function applyMask(m, mask) {
    var size = m.size, r, c;
    for (r = 0; r < size; r++) for (c = 0; c < size; c++) if (!m.isFixed(r, c) && maskAt(mask, r, c)) m.dark[r * size + c] ^= 1;
  }
  // the standard's four penalties, as the `qrcode` package counts them
  function penalty(m) {
    var size = m.size, points = 0, r, c, module, dark = 0, bitsRow, bitsCol, sum;
    // N1: runs of 5 or more alike in a row or a column
    for (r = 0; r < size; r++) {
      var runR = 0, runC = 0, lastR = null, lastC = null;
      for (c = 0; c < size; c++) {
        module = m.get(r, c);
        if (module === lastR) runR++; else { if (runR >= 5) points += 3 + (runR - 5); lastR = module; runR = 1; }
        module = m.get(c, r);
        if (module === lastC) runC++; else { if (runC >= 5) points += 3 + (runC - 5); lastC = module; runC = 1; }
      }
      if (runR >= 5) points += 3 + (runR - 5);
      if (runC >= 5) points += 3 + (runC - 5);
    }
    // N2: 2×2 blocks of one colour
    for (r = 0; r < size - 1; r++) for (c = 0; c < size - 1; c++) {
      sum = m.get(r, c) + m.get(r, c + 1) + m.get(r + 1, c) + m.get(r + 1, c + 1);
      if (sum === 0 || sum === 4) points += 3;
    }
    // N3: the finder-like pattern 1011101 with 4 light modules before or after it
    for (r = 0; r < size; r++) {
      bitsRow = bitsCol = 0;
      for (c = 0; c < size; c++) {
        bitsRow = ((bitsRow << 1) & 0x7FF) | m.get(r, c);
        if (c >= 10 && (bitsRow === 0x5D0 || bitsRow === 0x05D)) points += 40;
        bitsCol = ((bitsCol << 1) & 0x7FF) | m.get(c, r);
        if (c >= 10 && (bitsCol === 0x5D0 || bitsCol === 0x05D)) points += 40;
      }
    }
    // N4: the share of dark modules, away from 50% in steps of 5%
    for (r = 0; r < size * size; r++) dark += m.dark[r];
    points += Math.abs(Math.ceil((dark * 100 / (size * size)) / 5) - 10) * 10;
    return points;
  }

  function encode(text, level, forceMask) {
    level = level && BLOCKS[level] ? level : "M";
    var bytes = utf8(text), version = pickVersion(bytes, level);
    if (!version) throw new Error("PMCQr: too long for a version " + MAX_VERSION + " code at level " + level + " (" + bytes.length + " bytes)");
    var words = finalCodewords(dataCodewords(bytes, version, level), version, level);
    var size = 17 + 4 * version, m = new Matrix(size), mask, best = -1, bestScore = Infinity, score;
    placePatterns(m, version);
    placeVersion(m, version);
    placeData(m, words);
    if (typeof forceMask === "number" && forceMask >= 0 && forceMask <= 7) best = forceMask;
    else {
      for (mask = 0; mask < 8; mask++) {
        placeFormat(m, level, mask);
        applyMask(m, mask);
        score = penalty(m);
        applyMask(m, mask);
        if (score < bestScore) { bestScore = score; best = mask; }
      }
    }
    placeFormat(m, level, best);
    applyMask(m, best);
    var modules = [], r, c, row;
    for (r = 0; r < size; r++) {
      row = [];
      for (c = 0; c < size; c++) row.push(m.get(r, c) === 1);
      modules.push(row);
    }
    return { size: size, version: version, level: level, mask: best, modules: modules };
  }

  var QUIET = 4;
  function draw(canvas, text, px, level) {
    var code = encode(text, level), cells = code.size + QUIET * 2, scale = Math.max(1, Math.floor(px / cells)), side = cells * scale, ctx, r, c;
    canvas.width = side;
    canvas.height = side;
    ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, side, side);
    ctx.fillStyle = "#000";
    for (r = 0; r < code.size; r++) for (c = 0; c < code.size; c++) if (code.modules[r][c]) ctx.fillRect((c + QUIET) * scale, (r + QUIET) * scale, scale, scale);
    return code;
  }
  function svg(text, level) {
    var code = encode(text, level), cells = code.size + QUIET * 2, path = "", r, c;
    for (r = 0; r < code.size; r++) for (c = 0; c < code.size; c++) if (code.modules[r][c]) path += "M" + (c + QUIET) + " " + (r + QUIET) + "h1v1h-1z";
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + cells + " " + cells + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + path + '" fill="#000"/></svg>';
  }

  return { encode: encode, draw: draw, svg: svg, MAX_VERSION: MAX_VERSION };
});
