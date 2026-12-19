// "The camera has moved" only when it did (the owner, 2026-12-12: "The camera is not moving, it is
// probably the tracking function that follows players and change the zoom and the pan ... it
// generates multiple alerts that I cannot handle while I play").
// The scoreboard with this device's camera (a fake camera: a still table picture), the recording
// page in another tab with 🎥 Follow the shooter on. Checks:
// - two minutes of the picture changed by the app every few seconds - the camera page's zoom slider
//   (looks taken while it's dragged and right after each change, the camera reopened for more pixels
//   past 1x), the camera mounted upside down, the scoreboard's Capture Settings zoom - while the
//   recording page's Follow the shooter glides its crop in and out: never "moved", not one strike,
//   nothing on the board; the looks compare the camera's own picture (before the app's zoom and
//   turn) with the one kept after calibrating, and that one is never replaced;
// - no look in the first seconds after the camera (re)opens (its exposure settling);
// - a real shift (as a knock would): "moved" after two looks; ONE quiet line on the board (a
//   status, not an alert; taps go through it but for its OK), saying what to do if the camera
//   didn't move (its own auto-framing) and if it did;
// - the picture shifting back and forth four times under the same calibration: the line doesn't
//   come back (it went when the picture came back), the camera's log says it once;
// - calibrated again: armed again - one line; OK hides it; shifted back and forth again: not again;
//   after a reload of the scoreboard: still not again (once per calibration, kept);
// - no page errors.
// usage: node tests/probe_camera_moved.js http://localhost:6040/ [screenshot dir]
//   (the worktree's server: HOME=tests/tmphome PORT=6040 node server/server.js - ports 6040-6059)
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const [BASE, OUT] = process.argv.slice(2);
const MINUTES = Number(process.env.MOVED_MINUTES) || 2;
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the table: 100 x 50 in at 5 px per inch from (70, 55) in a 640 x 360 picture, a floor with edges round it
const W = 640, H = 360, PX = 5, X0 = 70, Y0 = 55, R = 6;
const at = (xin, yin) => [X0 + xin * PX, Y0 + yin * PX];
const BALLS = [[at(20, 25), [236, 234, 222]], [at(60, 15), [205, 32, 30]], [at(75, 35), [240, 200, 40]], [at(30, 30), [20, 20, 20]]];
function px(x, y) {
  if (x < X0 || x > X0 + 100 * PX || y < Y0 || y > Y0 + 50 * PX) return (Math.floor(x / 40) + Math.floor(y / 37)) % 2 ? [52, 40, 32] : [38, 30, 26];
  for (const [c, col] of BALLS) if ((x - c[0]) ** 2 + (y - c[1]) ** 2 <= R * R) return col;
  const l = 0.55 + 0.45 * Math.exp(-(((x - 320) ** 2) / (2 * 200 * 200) + ((y - 180) ** 2) / (2 * 120 * 120)));
  return [34 * l, 128 * l, 66 * l];
}
function stillY4m(file) {
  const Y = Buffer.alloc(W * H), U = Buffer.alloc(W * H / 4), V = Buffer.alloc(W * H / 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = px(x, y); Y[y * W + x] = Math.round(0.299 * r + 0.587 * g + 0.114 * b); }
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) {
    const [r, g, b] = px(x * 2 + 0.5, y * 2 + 0.5);
    U[y * (W / 2) + x] = Math.max(0, Math.min(255, Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * b)));
    V[y * (W / 2) + x] = Math.max(0, Math.min(255, Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * b)));
  }
  fs.writeFileSync(file, Buffer.concat([Buffer.from("YUV4MPEG2 W" + W + " H" + H + " F30:1 Ip A1:1 C420jpeg\nFRAME\n"), Y, U, V]));
}

(async () => {
  if (!BASE) { console.error("usage: node tests/probe_camera_moved.js <base url> [screenshot dir]"); process.exit(2); }
  const dir = path.join(__dirname, "tmphome");
  fs.mkdirSync(dir, { recursive: true });
  const y4m = path.join(dir, "moved-still.y4m");
  stillY4m(y4m);
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1280, height: 900 },
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + y4m, "--autoplay-policy=no-user-gesture-required"] });
  const errors = [];
  try {
    // ---- the scoreboard, this device's camera ----
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push("board: " + e.message));
    await page.goto(BASE + "manifest.json");
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.homeScreenTipSeen.v1", "1");
      localStorage.setItem("pmc-camera-wizard-done", "1");
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({ players: [{ id: "pa", name: "Kim", playing: true, balls: 0 }, { id: "pb", name: "Jo", playing: true, balls: 0 }], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], currentGame: { gameType: "straight", target: 100, unit: "points", mode: "individual" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } }));
    });
    const openBoard = async () => {
      await page.goto(BASE, { waitUntil: "networkidle2" });
      await sleep(600);
      // every time the line appears (hidden -> shown), counted on the board itself
      await page.evaluate(() => {
        const b = document.getElementById("camera-trouble-banner");
        window.__lines = [];
        let shown = !b.classList.contains("hidden");
        new MutationObserver(() => {
          const now = !b.classList.contains("hidden");
          if (now && !shown) window.__lines.push({ text: b.textContent, moved: b.classList.contains("camera-moved"), role: b.getAttribute("role") });
          shown = now;
        }).observe(b, { attributes: true, attributeFilter: ["class"] });
      });
    };
    await openBoard();
    await page.evaluate(() => { const f = document.getElementById("btn-toggle-focus"); if (f && document.getElementById("app").classList.contains("focus-mode")) f.click(); });
    await page.evaluate(() => document.getElementById("btn-open-camera-wizard-header").click());
    await sleep(500);
    await page.evaluate(() => document.getElementById("camera-wizard-path-same-device").click());
    await sleep(300);
    await page.evaluate(() => document.getElementById("btn-camera-wizard-start-same-device").click());
    const camFrame = async () => {
      await page.waitForFunction(() => { const f = document.getElementById("same-device-camera-iframe"); try { return f && f.contentWindow.PMCCueDebug && f.contentDocument.getElementById("video").videoWidth > 0; } catch (e) { return false; } }, { timeout: 90000, polling: 200 });
      const c = await (await page.$("#same-device-camera-iframe")).contentFrame();
      return c;
    };
    let cam = await camFrame();
    const calibrate = async () => {
      await cam.evaluate(() => { document.getElementById("tabCalibrate").click(); const size = document.getElementById("tableSizeSelect"); size.value = "9"; size.dispatchEvent(new Event("change")); document.getElementById("showManualCalibrationBtn").click(); const s = document.getElementById("firstEdgeSelect"); s.value = "length"; s.dispatchEvent(new Event("change")); document.getElementById("startCalibrationBtn").click(); });
      await cam.evaluate(() => document.getElementById("overlay").scrollIntoView({ block: "center" }));
      await sleep(300);
      for (const [cx, cy] of [[X0, Y0], [X0 + 100 * PX, Y0], [X0 + 100 * PX, Y0 + 50 * PX], [X0, Y0 + 50 * PX]]) {
        await cam.evaluate((u, v) => {
          const ov = document.getElementById("overlay"), vid = document.getElementById("video"), r = ov.getBoundingClientRect();
          const sx = vid.videoWidth / 640, sy = vid.videoHeight / 360; // (the fake picture's pixels -> the video's)
          const scale = Math.max(ov.width / vid.videoWidth, ov.height / vid.videoHeight), ox = (ov.width - vid.videoWidth * scale) / 2, oy = (ov.height - vid.videoHeight * scale) / 2;
          ov.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.left + (u * sx * scale + ox) * r.width / ov.width, clientY: r.top + (v * sy * scale + oy) * r.height / ov.height }));
        }, cx, cy);
        await sleep(150);
      }
      await sleep(800);
      return cam.evaluate(() => JSON.parse(localStorage.getItem("pmc-camera-calibration") || "null"));
    };
    const cal1 = await calibrate();
    const look = () => cam.evaluate(() => window.PMCCueDebug.checkMoved());
    // (the first look after the camera opened may still be settling: wait it out)
    let first = await look();
    for (let i = 0; i < 30 && (first.settling || !first.kept); i++) { await sleep(500); first = await look(); }
    check("calibrated; the first quiet look keeps the camera's own picture (" + first.space + ")", !!cal1 && first.kept && first.space === "camera" && !first.moved, { cal1: !!cal1, first });
    const keptRef = first.ref;

    // ---- the recording page, 🎥 Follow the shooter on ----
    const rec = await browser.newPage();
    rec.on("pageerror", (e) => errors.push("record: " + e.message));
    await rec.goto(BASE + "manifest.json");
    await rec.evaluate(() => localStorage.setItem("pmc-recorder-settings", JSON.stringify({ sound: false, zoom: 2, cx: 0.5, cy: 0.5, follow: true })));
    await rec.goto(BASE + "record.html", { waitUntil: "domcontentloaded" });
    for (let i = 0; i < 60; i++) { if (await rec.evaluate(() => document.getElementById("out").videoWidth > 0)) break; await sleep(250); }
    const label = await rec.evaluate(() => document.getElementById("raw").srcObject.getVideoTracks()[0].label);
    const framing = (aiming) => page.evaluate((m) => { window.__rch = window.__rch || new BroadcastChannel("pmc-recorder"); window.__rch.postMessage(Object.assign({ at: Date.now() }, m)); },
      { type: "framing", table: [0.3, 0.32, 0.7, 0.68], shooter: aiming ? (Math.random() < 0.5 ? [0.05, 0.5, 0.15, 0.8] : [0.82, 0.2, 0.95, 0.6]) : null, aiming, camera: label, aspect: W / H });
    let followStop = false, followSeen = new Set(), sizes = new Set();
    const followLoop = (async () => {
      let k = 0;
      while (!followStop) {
        await framing(Math.floor(k / 8) % 2 === 0).catch(() => {});
        const f = await rec.evaluate(() => window.PMCRecorder.state().follow).catch(() => null);
        if (f) { followSeen.add(f.why); if (f.live) sizes.add(f.live.s.toFixed(2)); }
        k++;
        await sleep(500);
      }
    })();

    // ---- minutes of the app changing the picture ----
    const camZoomDrag = (from, to) => cam.evaluate(async (from, to) => {
      const z = document.getElementById("zoomInput"), looks = [], st = (to - from) / 6;
      for (let i = 0; i <= 6; i++) {
        z.value = (from + st * i).toFixed(1);
        z.dispatchEvent(new Event("input"));
        looks.push(window.PMCCueDebug.checkMoved()); // (right as the picture changes)
        await new Promise((r) => setTimeout(r, 90));
      }
      z.dispatchEvent(new Event("change"));
      looks.push(window.PMCCueDebug.checkMoved());
      return looks;
    }, from, to);
    const camFlip = (on) => cam.evaluate((on) => { const t = document.getElementById("flip180Toggle"); t.checked = on; t.dispatchEvent(new Event("change")); return [window.PMCCueDebug.checkMoved()]; }, on);
    const boardZoom = async (z) => {
      await page.evaluate((z) => { const el = document.getElementById("capture-zoom"); el.value = String(z); el.dispatchEvent(new Event("input")); el.dispatchEvent(new Event("change")); }, z);
      return [await look()];
    };
    // (the camera reopened - for more pixels past 1x, or back to fewer: its first seconds waited out, looking all along -
    // first until it has reopened, a moment after the change)
    const settle = async () => {
      const got = [];
      for (let i = 0; i < 15; i++) { const g = await look(); got.push(g); if (g.settling) break; await sleep(200); }
      for (let i = 0; i < 40; i++) { const g = await look(); got.push(g); if (!g.settling) break; await sleep(500); }
      return got;
    };
    const steps = [
      async () => (await camZoomDrag(1, 1.8)).concat(await settle()),
      () => camFlip(true),
      () => boardZoom(2.4),
      () => camZoomDrag(2.4, 1.3),
      () => camZoomDrag(1.3, 2.9),
      () => camFlip(false),
      () => boardZoom(1.6),
      async () => (await boardZoom(1)).concat(await settle()),
      () => camFlip(true), // (turned at 1x: the same stream, through the canvas)
      () => camFlip(false)
    ];
    const all = [], t0 = Date.now();
    let rounds = 0;
    while (Date.now() - t0 < MINUTES * 60000) {
      const got = await steps[rounds % steps.length]();
      await sleep(120);
      got.push(await look());
      await sleep(700 + (rounds % 3) * 500);
      got.push(await look());
      for (const g of got) all.push(g);
      rounds++;
    }
    followStop = true;
    await followLoop;
    const bad = all.filter((g) => g.moved || g.strikes);
    if (process.env.MOVED_DEBUG) { const h = {}; for (const g of all) { const k = g.view.zoom + (g.view.flip ? "F" : "") + ":" + g.look; h[k] = (h[k] || 0) + 1; } console.log(JSON.stringify(h)); }
    const compared = all.filter((g) => g.look === "compared");
    const settlingSeen = all.filter((g) => g.settling).length;
    const zoomedLooks = compared.filter((g) => g.view.zoom > 1.05), turnedLooks = compared.filter((g) => g.view.flip), zooms = new Set(zoomedLooks.map((g) => g.view.zoom));
    const views = await cam.evaluate(() => ({ zoom: document.getElementById("zoomInput").value, ref: window.PMCCueDebug.checkMoved().ref }));
    const lines0 = await page.evaluate(() => window.__lines.slice());
    const log0 = await cam.evaluate(() => document.getElementById("recognizeLog").textContent);
    check(MINUTES + " min, " + rounds + " zoom / turn changes (camera page, scoreboard), " + all.length + " looks (" + compared.length + " compared: " + zoomedLooks.length + " zoomed, at " + zooms.size + " zooms, " + turnedLooks.length + " turned): never moved, not one strike",
      compared.length >= 60 && zoomedLooks.length >= 30 && zooms.size >= 4 && turnedLooks.length >= 10 && bad.length === 0, { bad: bad.slice(0, 4), n: all.length, compared: compared.length, zoomed: zoomedLooks.length, zooms: [...zooms], turned: turnedLooks.length });
    check("...the recording page followed the shooter all along (its crop at " + sizes.size + " sizes: " + [...followSeen].join(", ") + ")", followSeen.has("shooter") && sizes.size >= 3, { followSeen: [...followSeen], sizes: [...sizes] });
    check("...nothing on the board, nothing in the camera's log", lines0.length === 0 && !/moved|match/i.test(log0), { lines0, log: log0.slice(0, 600) });
    check("...the kept picture never replaced (the camera's own, the zoom and turn don't touch it)", views.ref === keptRef, { keptRef, now: views.ref });
    check("...looks while the camera reopened (more pixels past 1x) wait for it to settle (" + settlingSeen + ")", settlingSeen > 0, settlingSeen);

    // ---- a real shift ----
    await cam.evaluate(() => { const z = document.getElementById("zoomInput"); z.value = "1"; z.dispatchEvent(new Event("input")); z.dispatchEvent(new Event("change")); });
    await sleep(500);
    for (let i = 0; i < 40 && (await look()).settling; i++) await sleep(500);
    await cam.evaluate(() => window.PMCCueDebug.setViewOffset({ dx: 3, dy: 0 }));
    const s1 = await look();
    const s2 = await look();
    await sleep(500);
    let lines = await page.evaluate(() => window.__lines.slice());
    const line = await page.evaluate(() => { const b = document.getElementById("camera-trouble-banner"), r = b.getBoundingClientRect(), ok = b.querySelector("button");
      return { shown: !b.classList.contains("hidden"), text: b.textContent, role: b.getAttribute("role"), quiet: b.classList.contains("camera-moved"), events: getComputedStyle(b).pointerEvents, okEvents: ok ? getComputedStyle(ok).pointerEvents : null, h: Math.round(r.height), fs: parseFloat(getComputedStyle(b).fontSize) }; });
    if (OUT) await page.screenshot({ path: path.join(OUT, "camera_moved_line.png") });
    check("a real shift: moved after two looks (" + s1.strikes + ", then moved)", !s1.moved && s2.moved, { s1, s2 });
    check("...one quiet line on the board: \"" + line.text.trim() + "\"", lines.length === 1 && line.shown && line.quiet && line.role === "status" && line.events === "none" && line.okEvents === "auto" && line.fs <= 17 && /auto-framing/.test(line.text) && /Table tab/.test(line.text), { lines, line });
    // back and forth, four times, under the same calibration
    const flaps = [];
    for (let k = 0; k < 4; k++) {
      await cam.evaluate(() => window.PMCCueDebug.setViewOffset(null));
      const b = await look();
      await sleep(300);
      const hiddenBack = await page.evaluate(() => document.getElementById("camera-trouble-banner").classList.contains("hidden"));
      await cam.evaluate(() => window.PMCCueDebug.setViewOffset({ dx: -3, dy: 2 }));
      await look();
      const m = await look();
      await sleep(300);
      flaps.push({ back: !b.moved, hiddenBack, moved: m.moved });
    }
    lines = await page.evaluate(() => window.__lines.slice());
    const log1 = await cam.evaluate(() => document.getElementById("recognizeLog").textContent);
    const said = (log1.match(/no longer matches/g) || []).length;
    check("...the picture back and forth 4 times: the line went when it came back and didn't come again (" + lines.length + " line), the camera's log said it once (" + said + ")",
      flaps.every((f) => f.back && f.hiddenBack && f.moved) && lines.length === 1 && said === 1, { flaps, lines, said });

    // ---- calibrated again: armed again ----
    await cam.evaluate(() => window.PMCCueDebug.setViewOffset(null));
    const cal2 = await calibrate();
    let k2 = await look();
    for (let i = 0; i < 10 && !k2.kept; i++) { await sleep(300); k2 = await look(); }
    await cam.evaluate(() => window.PMCCueDebug.setViewOffset({ dx: 0, dy: 3 }));
    await look();
    const m2 = await look();
    await sleep(400);
    lines = await page.evaluate(() => window.__lines.slice());
    check("calibrated again, then shifted: the line once more (a new calibration)", !!cal2 && cal2.at !== cal1.at && m2.moved && lines.length === 2, { cal1: cal1 && cal1.at, cal2: cal2 && cal2.at, m2, lines });
    await page.evaluate(() => document.querySelector("#camera-trouble-banner button").click());
    await sleep(200);
    const okHidden = await page.evaluate(() => document.getElementById("camera-trouble-banner").classList.contains("hidden"));
    for (let k = 0; k < 2; k++) {
      await cam.evaluate(() => window.PMCCueDebug.setViewOffset(null)); await look();
      await cam.evaluate(() => window.PMCCueDebug.setViewOffset({ dx: 3, dy: 3 })); await look(); await look();
    }
    await sleep(300);
    lines = await page.evaluate(() => window.__lines.slice());
    check("...OK hides it; shifted back and forth again: not again", okHidden && lines.length === 2, { okHidden, lines });
    // the scoreboard reloaded, the camera still shifted: still not again
    await openBoard();
    cam = await camFrame();
    await cam.evaluate(() => window.PMCCueDebug.setViewOffset({ dx: 3, dy: 3 }));
    for (let i = 0; i < 40 && (await look()).settling; i++) await sleep(500);
    await look();
    const m3 = await look();
    await sleep(500);
    lines = await page.evaluate(() => window.__lines.slice());
    const stillHidden = await page.evaluate(() => document.getElementById("camera-trouble-banner").classList.contains("hidden"));
    check("...the scoreboard reloaded, the camera still shifted: not again (once per calibration, kept)", m3.moved && lines.length === 0 && stillHidden, { m3, lines, stillHidden });
  } finally {
    await browser.close();
  }
  check("no page errors", errors.length === 0, errors);
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
