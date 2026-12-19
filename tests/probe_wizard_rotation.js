// 🧙 The wizard's step 4 (the rotation) is a draft too (2026-12-10, finishing C3: "change nothing on the board until
// Start"), js/app.js wizardRotationKept / applyRotationIfDue / closeWizard:
// - a board playing 8-Ball; the wizard's step 4: rotation on, 9-Ball added - the board still plays 8-Ball;
// - Cancel: the board still 8-Ball, the rotation off again as it was;
// - again, then 🎱 Start: the game is the rotation's 9-Ball;
// - no page errors.
// Its own file server on 4798.   usage: node tests/probe_wizard_rotation.js
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4798, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ann and Bob at the table, 3 racks between them (Ann 2, Bob 1), the newest hoursAgo hours ago
function board(hoursAgo) {
  const games = [];
  for (let i = 0; i < 3; i++) {
    const w = i % 3 === 0 ? "Bob" : "Ann", l = w === "Ann" ? "Bob" : "Ann";
    games.push({ ts: new Date(Date.now() - hoursAgo * 3600000 - i * 600000).toISOString(), gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: [w], winnerIds: [w.toLowerCase()], opponentNames: [l], isTeam: false, summary: w + " won 8-Ball" });
  }
  return JSON.stringify({
    players: ["Ann", "Bob"].map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 })), playerWins: { ann: 2, bob: 1 }, teamWins: {}, teamMvpWins: {}, gameHistory: games, gamesPlayedCount: 3,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
  });
}

(async () => {
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const f = path.join(REPO, p === "/" || p === "/play" ? "index.html" : p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  try {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => { errors.push("a dialog: " + d.message()); d.dismiss().catch(() => {}); });
    await page.setBypassServiceWorker(true);
    await page.setViewport({ width: 1180, height: 820 });
    await page.goto(BASE + "manifest.json");
    await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, {
      [STATE]: board(0.2), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
      "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
    });
    await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
    await sleep(1200);
    const click = (id) => page.evaluate((id) => document.getElementById(id).click(), id);
    const live = () => page.evaluate(() => { const st = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "{}"); return { game: st.currentGame && st.currentGame.gameType, rotation: st.rotation && st.rotation.enabled, order: (st.rotation && st.rotation.order || []).map((e) => e.gameType) }; });
    async function toStep4() {
      await click("btn-open-wizard");
      await sleep(400);
      for (let i = 0; i < 3; i++) { await click("wizard-btn-next"); await sleep(250); }
    }
    async function rotateTo9Ball() {
      await page.evaluate(() => { const r = [...document.getElementsByName("wizard-rotation-enabled")].find((x) => x.value === "yes"); r.checked = true; r.dispatchEvent(new Event("change")); });
      await sleep(200);
      await page.evaluate(() => { const s = document.getElementById("wizard-rotation-add-type"); s.value = "9ball"; s.dispatchEvent(new Event("change")); });
      await click("wizard-btn-rotation-add");
      await sleep(300);
    }

    const before = await live();
    await toStep4();
    await rotateTo9Ball();
    const during = await live();
    check("step 4: rotation on, 9-Ball added - the board still plays " + during.game + " (it was " + before.game + ")", before.game === "8ball" && during.game === "8ball", { before, during });
    await click("wizard-btn-cancel");
    await sleep(400);
    const cancelled = await live();
    check("...Cancel: still 8-Ball, the rotation off again as it was", cancelled.game === "8ball" && !cancelled.rotation && cancelled.order.join() === before.order.join(), { before, cancelled });

    await toStep4();
    await rotateTo9Ball();
    // (on to the last step, then 🎱 Start)
    for (let i = 0; i < 3; i++) { const more = await page.evaluate(() => { const n = document.getElementById("wizard-btn-next"); return !!n && !n.classList.contains("hidden") && !!n.getClientRects().length; }); if (!more) break; await click("wizard-btn-next"); await sleep(250); }
    const started = await page.evaluate(() => { const b = document.getElementById("wizard-btn-start") || [...document.querySelectorAll("#wizard-overlay button")].find((x) => /Start Game/.test(x.textContent) && x.getClientRects().length); if (b) b.click(); return b ? b.id + " " + b.textContent.trim() : false; });
    await sleep(600);
    const after = await live();
    check("...again, then 🎱 Start: the game is the rotation's 9-Ball (" + after.game + "), saved with it", !!started && after.game === "9ball" && after.rotation === true, { started, after });
    await page.reload({ waitUntil: "networkidle2" });
    await sleep(1000);
    check("...and still 9-Ball after a reload", (await live()).game === "9ball", await live());

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
