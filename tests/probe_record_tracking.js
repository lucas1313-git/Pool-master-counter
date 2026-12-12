// 🎬 A recording switches the camera's tracking on (2026-12-03, the user: "when I start making video
// of the game, automatically enable player tracking cue tracking and ball tracking so the video will
// capture the player position when they play and also capture the last shot before the win").
// The recording page (record.html) says "recording" over the "pmc-recorder" BroadcastChannel - here
// a second page in the same browser says it instead:
// - no camera set up: "Recording without a camera ..." and nothing switched on;
// - this device's camera (same-device), everything off: 📷 Camera tracking (it was "Camera player
//   recognition" until 2026-12-10), 🎱 Ball tracking and 🎯 Cue stick detection ticked, the camera's
//   own settings on, the camera page starts with its Ball tracking and Cue stick detection boxes
//   ticked, "Recording: camera tracking ...";
// - ball tracking and cue detection unticked during the recording, then ⏸ pause and resume (the same
//   recording): they stay off;
// - a new recording: on again - the running camera told;
// - a separate phone: not heard from yet - its cue and ball settings sent once it says what it's
//   using (and only once); already on - nothing sent; cue off - only that one; the 🎱 box unticked
//   here - sent to the phone too;
// - no page errors.
// Its own file server on 4354 (or PORT).
// usage: node tests/probe_record_tracking.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = +process.env.PORT || 4354, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".bin": "application/octet-stream" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function board(camera) {
  return JSON.stringify(Object.assign({
    players: [{ id: "pa", name: "Alice", playing: true, balls: 0 }, { id: "pb", name: "Bob", playing: true, balls: 0 }], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [],
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 },
    cameraInputEnabled: false, cameraBallTrackingEnabled: false
  }, camera));
}

(async () => {
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({
    executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 820 },
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"]
  });
  const errors = [];
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  // (the recording page's stand-in: same origin, its own BroadcastChannel)
  const rec = await browser.newPage();
  await rec.goto(BASE + "manifest.json");
  await rec.evaluate(() => { window.__ch = new BroadcastChannel("pmc-recorder"); });
  const say = (since, recording, paused) => rec.evaluate((since, recording, paused) => window.__ch.postMessage({ type: "status", recording, paused: !!paused, since, cueOpen: false, watching: false, at: Date.now() }), since, recording, paused);

  const open = async (camera, cameraSettings) => {
    await page.goto(BASE + "manifest.json");
    await page.evaluate((state, cameraSettings) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.homeScreenTipSeen.v1", "1");
      localStorage.setItem("pmc-camera-wizard-done", "1");
      localStorage.setItem("poolMasterCounter.state.v2", state);
      if (cameraSettings) localStorage.setItem("pmc-camera-settings", JSON.stringify(cameraSettings));
    }, board(camera), cameraSettings);
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await sleep(800);
  };
  const toast = () => page.evaluate(() => ["win-toast", "page-toast"].map((id) => document.getElementById(id)).filter((t) => t && !t.classList.contains("hidden") && t.textContent.trim()).map((t) => t.textContent.trim()).join(" | "));
  const board$ = () => page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "{}");
    const cam = JSON.parse(localStorage.getItem("pmc-camera-settings") || "{}");
    const box = (id) => document.getElementById(id).checked;
    return { recognition: s.cameraInputEnabled, balls: s.cameraBallTrackingEnabled, boxRecognition: box("camera-input-checkbox"), boxBalls: box("camera-ball-tracking-checkbox"), boxCue: box("capture-cue-detection"),
      camCue: cam.cueDetectionEnabled, camBalls: cam.ballTrackingEnabled, iframe: document.getElementById("same-device-camera-iframe").getAttribute("src") || "" };
  });
  const camBoxes = () => page.evaluate(() => {
    const f = document.getElementById("same-device-camera-iframe");
    try { const d = f.contentDocument; return { balls: d.getElementById("ballTrackingToggle").checked, cue: d.getElementById("cueDetectionToggle").checked }; } catch (e) { return null; }
  });
  const cameraUp = () => page.waitForFunction(() => { const f = document.getElementById("same-device-camera-iframe"); try { return f && f.contentWindow.PMCCueDebug && f.contentDocument.getElementById("ballTrackingToggle"); } catch (e) { return false; } }, { timeout: 90000, polling: 250 });

  try {
    // ---- no camera set up ----
    await open({});
    await say(1000, true);
    await sleep(600);
    let t = await toast(), b = await board$();
    check("no camera set up: \"" + t.slice(0, 70) + "...\", nothing switched on", /Recording without a camera/.test(t) && !b.recognition && !b.balls && !b.iframe, { t, b });

    // ---- this device's camera, everything off ----
    await open({ cameraWizardCompleted: true, sameDeviceCameraSetUp: true }, { cueDetectionEnabled: false, ballTrackingEnabled: false, walkingPathsEnabled: true });
    b = await board$();
    check("before: camera tracking, ball tracking, cue detection off; the camera not started", !b.recognition && !b.balls && !b.boxCue && !b.camBalls && !b.iframe, b);
    await say(2000, true);
    await sleep(600);
    t = await toast(); b = await board$();
    if (OUT) await page.screenshot({ path: path.join(OUT, "record_tracking_toast.png") });
    check("a recording starts: 📷 camera tracking, 🎱 ball tracking, 🎯 cue detection ticked; the camera's own settings on; \"" + t.slice(0, 60) + "...\"",
      b.recognition && b.balls && b.boxRecognition && b.boxBalls && b.boxCue && b.camCue === true && b.camBalls === true && /camera tracking, cue detection and ball tracking/.test(t), { b, t });
    check("the camera page starts (" + b.iframe + ")", /camera\.html/.test(b.iframe), b);
    await cameraUp();
    await sleep(1500);
    let cb = await camBoxes();
    check("the camera page's own Ball tracking and Cue stick detection boxes ticked", cb && cb.balls && cb.cue, cb);

    // ---- unticked during it, ⏸ pause and resume: they stay off ----
    await say(2000, true); // (the page says so every second)
    await page.evaluate(() => {
      const panel = (id) => { const el = document.getElementById(id); el.click(); };
      panel("camera-ball-tracking-checkbox");
      panel("capture-cue-detection");
    });
    await sleep(1200);
    b = await board$(); cb = await camBoxes();
    check("unticked during the recording: off here and on the camera", !b.balls && !b.boxBalls && !b.boxCue && cb && !cb.balls && !cb.cue, { b, cb });
    await say(2000, false, true);
    await sleep(400);
    await say(2000, true);
    await sleep(1200);
    b = await board$(); cb = await camBoxes();
    check("⏸ paused and resumed (the same recording): they stay off", !b.balls && !b.boxBalls && !b.boxCue && cb && !cb.balls && !cb.cue, { b, cb });

    // ---- a new recording ----
    await say(2000, false);
    await sleep(300);
    await say(3000, true);
    await sleep(1500);
    b = await board$(); cb = await camBoxes();
    check("a new recording: on again - here and on the running camera", b.balls && b.boxBalls && b.boxCue && b.recognition && cb && cb.balls && cb.cue, { b, cb });

    // ---- a separate phone ----
    await open({ cameraWizardCompleted: true, sameDeviceCameraSetUp: false });
    await page.evaluate(() => { window.__patches = []; window.PMCCameraBridge.onCaptureSettingsChange((p) => window.__patches.push(p)); });
    const phoneSays = (values) => page.evaluate((v) => window.PMCCameraBridge.reportCameraSettings(Object.assign({ walkingPathsEnabled: true }, v), true), values);
    const patches = () => page.evaluate(() => window.__patches.slice());
    await say(4000, true);
    await sleep(600);
    b = await board$();
    let ps = await patches();
    check("phone not heard from: camera tracking and ball tracking ticked here, nothing sent yet", b.recognition && b.balls && ps.length === 0, { b, ps });
    await phoneSays({ cueDetectionEnabled: false, ballTrackingEnabled: false });
    await phoneSays({ cueDetectionEnabled: false, ballTrackingEnabled: false });
    ps = await patches();
    check("once the phone says what it's using: cue and ball tracking sent - once", ps.length === 1 && ps[0].cueDetectionEnabled === true && ps[0].ballTrackingEnabled === true, ps);

    await phoneSays({ cueDetectionEnabled: true, ballTrackingEnabled: true });
    await say(5000, true);
    await sleep(400);
    await phoneSays({ cueDetectionEnabled: true, ballTrackingEnabled: true });
    ps = await patches();
    check("a new recording, the phone's already on: nothing sent", ps.length === 1, ps);

    await phoneSays({ cueDetectionEnabled: false, ballTrackingEnabled: true });
    await say(6000, true);
    await sleep(400);
    await phoneSays({ cueDetectionEnabled: false, ballTrackingEnabled: true });
    ps = await patches();
    check("a new recording, the phone's cue detection off: only that sent", ps.length === 2 && JSON.stringify(ps[1]) === JSON.stringify({ cueDetectionEnabled: true }), ps);

    await page.evaluate(() => document.getElementById("camera-ball-tracking-checkbox").click());
    await sleep(300);
    ps = await patches();
    check("the 🎱 Ball tracking box unticked here: sent to the phone too", ps.length === 3 && ps[2].ballTrackingEnabled === false, ps);

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("ran to the end", false, String(e && e.stack || e));
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
