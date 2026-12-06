// 🔍 The winning shot looked for on the website (js/shot-scan-worker.js: the browser's VideoDecoder,
// then js/lib/shot-scan.js - 2026-12-06, the user: "go" for step 3), against the Mac's own look
// (server/shot-scan.js: ffmpeg) on the same made-up recordings (tests/shot-scan-videos.js) - each laid
// out three ways: as the Mac leaves its parts ("faststart"), as a browser records ("fragmented"), and
// with the index at the end:
// - with a cue: the ball in at 5 s, the shot with it, the cue ball hit at 4 s - as the Mac found them
//   (to two frames);
// - no cue: still the ball in, still a shot; by hand: no ball in, no shot;
// - the far end: the balls rolling 5-7 s (🎱 moved) as the Mac saw them;
// - js/rec-store.js's POST /api/rec/:id/scan in record.html (a recording in this browser's own
//   storage, as if picked): the shot found, kept in scan.json (the Mac's key), asked again - no look;
//   GET .../scan/progress/:job finished; the version agrees with js/lib/shot-scan.js's.
// usage: node tests/probe_shot_scan_web.js
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const S = require("../server/shot-scan.js");
const V = require("./shot-scan-videos.js");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4522, BASE = "http://localhost:" + PORT + "/";
if (!V.FF) { console.log("SKIP no ffmpeg"); process.exit(0); }
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".mp4": "video/mp4", ".css": "text/css" };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-scan-web-"));
const T0 = V.T0;
const LAYOUTS = { faststart: "+faststart", fragmented: "frag_keyframe+empty_moov+default_base_moof", "index at the end": "" };
const macScan = (file, secs) => new Promise((ok) => S.scanPieces(V.FF, [{ file, from: 0, to: secs, at: T0 }], (err, found) => ok(err ? { err: err.message } : found)));
const rel = (t) => t == null ? null : Math.round(t - T0);
const sum = (f) => ({ drops: f.drops.map((d) => rel(d.at)), shots: f.shots.map((s) => ({ hit: rel(s.struckAt), pockets: (s.pockets || []).map(rel) })), hits: f.struck.map(rel), moved: f.moved.map((r) => r.map(rel)), cues: f.cueSeen.length, tableFrames: f.tableFrames, frames: f.frames });
const near = (a, b, ms) => a === null ? b === null : b !== null && Math.abs(a - b) <= ms;

(async () => {
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p.startsWith("/videos/")) { const f = path.join(TMP, path.basename(p)); if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": "video/mp4" }); return fs.createReadStream(f).pipe(res); }
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>404</title>"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  try {
    const pg = await browser.newPage();
    pg.on("pageerror", (e) => errors.push(e.message));
    await pg.goto(BASE + "manifest.json");
    await pg.goto(BASE + "cues.html", { waitUntil: "domcontentloaded" });
    const webScan = (name, secs) => pg.evaluate(async (name, secs, T0) => {
      const blob = await (await fetch("/videos/" + name)).blob(), told = [];
      return new Promise((ok) => {
        const w = new Worker("js/shot-scan-worker.js");
        w.onmessage = (e) => { const m = e.data; if (m.type === "progress") told.push(m.done); else if (m.type === "done") { w.terminate(); ok({ found: m.found, told }); } else ok({ err: m.message }); };
        w.onerror = (e) => ok({ err: e.message });
        w.postMessage({ pieces: [{ blob, from: 0, to: secs, at: T0 }], striker: "white", until: T0 + secs * 1000 });
      });
    }, name, secs, T0);
    for (const [label, flags] of Object.entries(LAYOUTS)) {
      const tag = label.replace(/\W+/g, "-");
      const files = { cue: "cue-" + tag + ".mp4", noCue: "nocue-" + tag + ".mp4", hand: "hand-" + tag + ".mp4", far: "far-" + tag + ".mp4" };
      V.make(path.join(TMP, files.cue), true, false, flags);
      V.make(path.join(TMP, files.noCue), false, false, flags);
      V.make(path.join(TMP, files.hand), false, true, flags);
      V.makeFar(path.join(TMP, files.far), flags);
      const mac = sum(await macScan(path.join(TMP, files.cue), 8)), w = await webScan(files.cue, 8);
      if (w.err) { check(label + ": the website looked (" + w.err + ")", false); continue; }
      const web = sum(w.found);
      const s0 = web.shots[web.shots.length - 1] || {}, m0 = mac.shots[mac.shots.length - 1] || {};
      check(label + " - with a cue: the ball in at " + (web.drops[0] / 1000) + " s (the Mac: " + (mac.drops[0] / 1000) + " s), the shot with it, the cue ball hit at " + (s0.hit / 1000) + " s (the Mac: " + (m0.hit / 1000) + " s), the same " + web.frames + " frames",
        web.drops.length === 1 && near(web.drops[0], mac.drops[0], 140) && near(web.drops[0], 5000, 250) && web.shots.length === mac.shots.length && near(s0.hit, m0.hit, 140) && web.frames === mac.frames && web.cues > 0 && w.told.length >= 8 && w.told[w.told.length - 1] === 8, { web, mac, told: w.told });
      const wn = await webScan(files.noCue, 8), wh = await webScan(files.hand, 8);
      check(label + " - no cue: still the ball in, still a shot; by hand: no ball in, no shot", !wn.err && !wh.err && sum(wn.found).drops.length === 1 && sum(wn.found).shots.length === 1 && sum(wh.found).drops.length === 0 && sum(wh.found).shots.length === 0, { noCue: wn.err || sum(wn.found), hand: wh.err || sum(wh.found) });
      const macFar = sum(await macScan(path.join(TMP, files.far), 10)), wf = await webScan(files.far, 10), webFar = wf.err ? null : sum(wf.found);
      const rolls = (f) => f.moved.filter((r) => r[1] > 5000 && r[0] < 7000);
      check(label + " - the far end: the balls seen rolling 5-7 s (" + JSON.stringify(webFar && rolls(webFar)) + "), as the Mac saw (" + JSON.stringify(rolls(macFar)) + ")", webFar && rolls(webFar).length > 0 && rolls(macFar).length > 0 && near(rolls(webFar)[0][0], rolls(macFar)[0][0], 300), { webFar, macFar });
    }

    // ---- through js/rec-store.js, as 🏆 asks it: POST /api/rec/:id/scan ----
    const rec = await browser.newPage();
    rec.on("pageerror", (e) => errors.push("record: " + e.message));
    await rec.goto(BASE + "manifest.json");
    await rec.evaluate(() => localStorage.setItem("poolMasterCounter.recordingConsent.v1", "probe"));
    await rec.goto(BASE + "cues.html", { waitUntil: "domcontentloaded" });
    await new Promise((r) => setTimeout(r, 1000));
    const id = "2026-11-28 15h00";
    const r1 = await rec.evaluate(async (id, T0) => {
      const opfs = await navigator.storage.getDirectory();
      try { await opfs.removeEntry("ScanTest", { recursive: true }); } catch (e) {}
      const root = await (await opfs.getDirectoryHandle("ScanTest", { create: true })).getDirectoryHandle("Pool Master Counter", { create: true });
      const dir = await root.getDirectoryHandle(id, { create: true });
      const put = async (d, name, data) => { const w = await (await d.getFileHandle(name, { create: true })).createWritable(); await w.write(data); await w.close(); };
      await put(dir, "part-001.mp4", await (await fetch("/videos/cue-faststart.mp4")).blob());
      await put(dir, "session.json", JSON.stringify({ id, startedAt: T0, endedAt: T0 + 8000, mime: "video/mp4", ext: "mp4", parts: [{ n: 1, file: "part-001.mp4", startedAt: T0, endedAt: T0 + 8000, bytes: 1 }] }));
      await window.PMCRecStore._useDirectory(root, "ScanTest › Pool Master Counter");
      const ask = async () => { const t = Date.now(); const r = await window.PMCRecStore.fetch("/api/rec/" + encodeURIComponent(id) + "/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ at: T0 + 7000, notBefore: 0, job: "probe1", striker: "white" }) }); return { status: r.status, body: await r.json(), ms: Date.now() - t }; };
      const first = await ask(), again = await ask();
      const prog = await (await window.PMCRecStore.fetch("/api/rec/scan/progress/probe1")).json();
      const kept = JSON.parse(await (await (await dir.getFileHandle("scan.json")).getFile()).text());
      const cues = await (await window.PMCRecStore.fetch("/api/rec/cues")).json();
      return { first, again, prog, keys: Object.keys(kept), scanFlag: cues.scan };
    }, id, T0);
    const b1 = r1.first.body;
    check("POST /api/rec/:id/scan on the website: " + r1.first.status + ", the ball in at " + (b1.drops || []).map((d) => (d - T0) / 1000) + " s, a shot with it, " + r1.first.ms + " ms", r1.first.status === 200 && b1.drops.length === 1 && near(b1.drops[0] - T0, 5000, 250) && b1.shots.length === 1 && b1.source === "website", r1.first);
    check("...kept in scan.json under the Mac's key (" + r1.keys.join(", ") + "), asked again: the same, not looked at again (" + r1.again.ms + " ms); progress: finished", r1.keys.length === 1 && r1.keys[0] === S.SCAN_VERSION + "|" + (T0 + 7000) + "|0|white" && JSON.stringify(r1.again.body) === JSON.stringify(b1) && r1.again.ms < 1000 && r1.prog.finished === true, r1);
    check("the cues list is told 🔍 works here (scan: true)", r1.scanFlag === true, r1.scanFlag);
  } catch (e) {
    check("probe ran to the end", false, e.stack || e.message);
  }
  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
