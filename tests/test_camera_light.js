// A lighter camera (P27), no browser:
// - capture is capped at 1080p: zoomed in to 3x it asks for 1920 x 1080, not 4K (camera.html's
//   own tierOf / resolutionFor); not zoomed, 1280 x 720;
// - the camera page's defaults: Labs off (the room map, depth and room tags - DINOv2's only use now);
//   no player recognition left - no Simple mode, appearance models (OSNet, DINOv2 as one) or matching
//   settings (2026-12-10);
// - the public build carries no OSNet (gone) and no camera/dino.js (DINOv2's weights stay, for the
//   room tags);
// - the About pages (all five languages) say what the camera uses, OSNet no more.
// usage: node tests/test_camera_light.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const REPO = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(REPO, "camera.html"), "utf8");
const src = html.split("\n");
function extract(name) {
  const re = new RegExp("^  function " + name + "\\(");
  const start = src.findIndex((l) => re.test(l));
  if (start < 0) return "function " + name + "() { throw new Error('" + name + " missing'); }";
  if (/\}\s*$/.test(src[start]) && (src[start].match(/\{/g) || []).length === (src[start].match(/\}/g) || []).length) return src[start];
  let end = start;
  while (src[end] !== "  }") end++;
  return src.slice(start, end + 1).join("\n");
}
const F = new Function(["tierOf", "resolutionFor"].map(extract).join("\n") + "\nreturn { tierOf, resolutionFor };")();
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }

const at3 = F.resolutionFor({ zoom: 3 }), at1 = F.resolutionFor({ zoom: 1 }), at2 = F.resolutionFor({ zoom: 2 });
check("capture capped at 1080p: 3x zoom asks for 1920 x 1080 (2x too), no zoom 1280 x 720", at3.width.ideal === 1920 && at3.height.ideal === 1080 && at2.width.ideal === 1920 && at1.width.ideal === 1280, { at1, at2, at3 });

const defaults = html.slice(html.indexOf("  var settings = {"), html.indexOf("  function loadStoredSettings"));
check("the camera page's defaults: Labs off; no Simple mode, appearance model or match setting left", /labsEnabled: false/.test(defaults) && !/simpleMode|useDino|useOsnet|matchThreshold|recognitionMethod|roomCutout|debounceSec|consecutiveFrames/.test(defaults), defaults.slice(0, 400));
check("...nor anything loading OSNet or camera/dino.js", !/osnet|camera\/dino\.js|PMCDino/i.test(html.replace(/useOsnet\/useDino/g, "")));

// (the public build needs esbuild - installer/node_modules; CI doesn't install it)
if (!fs.existsSync(path.join(REPO, "installer", "node_modules", "esbuild"))) {
  console.log("SKIP the paid / free build checks (no esbuild: cd installer && npm install)");
} else {
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-build-"));
const built = spawnSync(process.execPath, [path.join(REPO, "tests", "publicbuild", "build-public.js"), REPO, path.join(tmp, "out")], { encoding: "utf8" });
const has = (rel) => fs.existsSync(path.join(tmp, "out", rel));
check("the public build: no OSNet, no camera/dino.js - the pose model, DINOv2's weights (room tags) and their licence notes there", built.status === 0 && !has("camera/models/osnet") && !has("camera/osnet.js") && !has("camera/dino.js") &&
  has("camera/models/movenet-multipose-lightning/model.json") && has("camera/models/dinov2/dino.bin") && has("camera/models/dinov2/README.md") && has("camera/segment.js"), built.stderr);
fs.rmSync(tmp, { recursive: true, force: true });
}

const about = ["about.html", "about.fr.html", "about.es.html", "about.tl.html", "about.zh-yue.html"].map((f) => fs.readFileSync(path.join(REPO, f), "utf8"));
check("the About pages (5 languages) say what the camera uses - MoveNet, DINOv2, Depth Anything V2 - and no more OSNet", about.every((a) => /id="model-licences"[^>]*>[^<]*MoveNet[^<]*DINOv2[^<]*Depth Anything V2/.test(a) && !/OSNet|Market-1501/.test(a)));

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
