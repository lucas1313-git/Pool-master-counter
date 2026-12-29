// 📲 The QR code drawn in the browser (js/lib/qr.js - 2026-12-29, the owner: "a scannable starting point for anyone
// wanting to join the game in the website"), checked without a browser against the `qrcode` package the Mac server's
// /api/qr.png uses (server/node_modules/qrcode, MIT): for texts from 1 to 200 characters - a host link among them -
// at every level, the version picked is the same, every one of the 8 masks gives the same modules, and the mask
// chosen by the penalty rules is the same; too long says so; the SVG and the canvas drawing hold the same modules.
// usage: node tests/test_qr.js   (needs server/node_modules - `cd server && npm ci` once)
const path = require("path");
const REPO = path.join(__dirname, "..");
const PMCQr = require(path.join(REPO, "js", "lib", "qr.js"));
const QRCode = require(path.join(REPO, "server", "node_modules", "qrcode", "lib", "core", "qrcode.js"));
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 800) : "")); if (!ok) fails++; }

function theirs(text, level, mask) {
  const opts = { errorCorrectionLevel: level };
  if (mask !== undefined) opts.maskPattern = mask;
  const q = QRCode.create([{ data: text, mode: "byte" }], opts);
  const size = q.modules.size, rows = [];
  for (let r = 0; r < size; r++) { const row = []; for (let c = 0; c < size; c++) row.push(q.modules.get(r, c) === 1); rows.push(row); }
  return { size, version: q.version, mask: q.maskPattern, modules: rows };
}
const same = (a, b) => a.size === b.size && a.modules.every((row, r) => row.every((v, c) => v === b.modules[r][c]));

const SAMPLES = [
  "A",
  "pool",
  "https://poolmastercounter.com/play#host=abcDEF123_-xyzQRSTUVWX45.7K2QDM9XWTH4FZB0PAJC",
  "http://localhost:5960/index.html#host=k9Jd0q-_ZZtt77aa11bb22cc.ABCDEFGHJKMNPQRSTVWX",
  "Café résumé – 球會 🎱",
  "x".repeat(100),
  "0123456789".repeat(15),
  "y".repeat(200)
];
const LEVELS = ["L", "M", "Q", "H"];

let compared = 0, versionsSeen = new Set();
SAMPLES.forEach((text) => {
  LEVELS.forEach((level) => {
    let mine;
    try { mine = PMCQr.encode(text, level); } catch (e) { mine = null; }
    let ref;
    try { ref = theirs(text, level); } catch (e) { ref = null; }
    const label = JSON.stringify(text.length > 30 ? text.slice(0, 27) + "…" : text) + " @" + level;
    if (!ref || ref.version > PMCQr.MAX_VERSION) {
      check(label + ": too long for version " + PMCQr.MAX_VERSION + " - said so", mine === null, mine && { version: mine.version });
      return;
    }
    if (!mine) { check(label + ": encoded", false, "threw"); return; }
    versionsSeen.add(mine.version);
    check(label + ": version " + ref.version + " picked as the package does", mine.version === ref.version, { mine: mine.version, theirs: ref.version });
    let allMasks = true;
    for (let mask = 0; mask < 8; mask++) {
      const a = PMCQr.encode(text, level, mask), b = theirs(text, level, mask);
      if (!same(a, b)) { allMasks = false; check(label + " mask " + mask + ": the same modules", false, { size: a.size, theirs: b.size }); }
      compared++;
    }
    if (allMasks) check(label + ": all 8 masks give the package's modules", true);
    check(label + ": the mask picked by the penalty rules is the package's (" + ref.mask + ")", mine.mask === ref.mask && same(mine, ref), { mine: mine.mask, theirs: ref.mask });
  });
});
check("versions 1 to 10 all met along the way (" + [...versionsSeen].sort((a, b) => a - b).join(" ") + ") - " + compared + " matrices compared", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].every((v) => versionsSeen.has(v)));

// the SVG: one square per dark module, a 4-module quiet zone
const code = PMCQr.encode(SAMPLES[2], "M");
const svg = PMCQr.svg(SAMPLES[2], "M");
const squares = (svg.match(/h1v1h-1z/g) || []).length, dark = code.modules.flat().filter(Boolean).length;
check("the SVG has one square per dark module (" + dark + ") in a " + (code.size + 8) + "-module box", squares === dark && svg.indexOf('viewBox="0 0 ' + (code.size + 8) + " " + (code.size + 8) + '"') !== -1, { squares, dark });

// the canvas drawing: a fake 2d context records the squares
const filled = [];
const canvas = { getContext: () => ({ fillRect: (x, y, w, h) => filled.push([x, y, w, h]), set fillStyle(v) { filled.push(v); } }) };
const drawn = PMCQr.draw(canvas, SAMPLES[2], 260, "M");
const cells = drawn.size + 8, scale = Math.floor(260 / cells);
const rects = filled.filter((f) => Array.isArray(f));
check("the canvas is " + cells + " cells of " + scale + "px (" + canvas.width + "px), one rect per dark module after the white background", canvas.width === cells * scale && rects.length === dark + 1 && rects.slice(1).every((f) => f[2] === scale && f[3] === scale && f[0] >= 4 * scale && f[1] >= 4 * scale), { width: canvas.width, rects: rects.length });

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
