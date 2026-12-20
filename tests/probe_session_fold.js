// 🔍 A new session starts with the full page folded (2026-12-20, the owner: "in the main page, the swipe sections should
// be closed by default at the beginning of a session. a session starts after a 2 hours no activity in the score
// board"), js/app.js maybeFoldPageForSession. The page's clock is moved on by the probe (Date.now + a shift kept in
// localStorage, the same over a reload) - 2 hours aren't waited:
// - a device that never scored: 🔍 Show all comes with ☰ Menu, 🎱 Play settings and 🏁 After the game folded;
// - a session going on (a rack a moment ago), the parts kept open: they stay open;
// - a rack scored, then 1 h 59 with nothing: still open (Players open, Backup's "more" open);
// - 2 h 01 with nothing: 🔍 Show all comes folded - the three parts, the Players panel, Backup's <details> closed;
//   the score cards aren't touched;
// - once a pause: 🎱 Play settings unfolded after it stays unfolded - back to the board and 🔍 Show all again, and over
//   a reload;
// - never under a hand: a new pause (2 h 05 after a rack) with a touch on the full page a moment ago - the screen
//   coming back folds nothing; 2 hours on with no touch, it folds;
// - a panel asked for by name after a pause (👥 Players › More) opens, its part with it - the others folded;
// - no page errors.
// Its own file server on 5251.   usage: node tests/probe_session_fold.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = +process.env.PORT || 5251, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIN = 60 * 1000, HOUR = 60 * MIN;
const STATE = JSON.stringify({
  players: ["Luc", "Bob", "Ann"].map((n, i) => ({ id: "p" + i, name: n, playing: i < 2, balls: 0, teamId: null })),
  playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
  currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
});
const OPEN = JSON.stringify({ menu: false, settings: false, post: false });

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
    async function device(extra) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("dialog", (d) => { errors.push("a dialog: " + d.message()); d.dismiss().catch(() => {}); });
      await page.setBypassServiceWorker(true);
      // (the page's clock: the real one, moved on by probe.shiftMs - read at each call, kept over a reload)
      await page.evaluateOnNewDocument(() => {
        const real = Date.now.bind(Date);
        Date.now = () => real() + (Number(localStorage.getItem("probe.shiftMs")) || 0);
      });
      await page.setViewport({ width: 1024, height: 1366, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
      await page.goto(BASE + "manifest.json");
      await page.evaluate((state, extra) => {
        localStorage.clear();
        const items = Object.assign({ "poolMasterCounter.state.v2": state, "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1",
          "poolMasterCounter.migratedFromRepo.v1": "1", "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }),
          "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000 * 30) }, extra || {});
        Object.keys(items).forEach((k) => localStorage.setItem(k, items[k]));
      }, STATE, extra);
      await page.goto(BASE + "play");
      await page.waitForSelector("#btn-zone-settings");
      await page.waitForFunction(() => document.getElementById("app").classList.contains("focus-mode"), { timeout: 10000 });
      await sleep(400);
      return page;
    }
    const shift = (page, ms) => page.evaluate((ms) => localStorage.setItem("probe.shiftMs", String(ms)), ms);
    const showAll = async (page) => { await page.evaluate(() => document.getElementById("btn-board-show-all").click()); await sleep(1900); };
    const toBoard = async (page) => { await page.evaluate(() => document.getElementById("btn-back-to-board").click()); await sleep(1900); };
    const look = (page) => page.evaluate(() => {
      const app = document.getElementById("app"), z = {};
      ["menu", "settings", "post"].forEach((k) => { z[k] = { folded: app.classList.contains("zone-" + k + "-folded"), open: document.getElementById("btn-zone-" + k).getAttribute("aria-expanded") }; });
      const players = document.getElementById("players-panel");
      return { focus: app.classList.contains("focus-mode"), z, playersOpen: !players.classList.contains("collapsed"),
        playersAria: document.getElementById("btn-toggle-players-panel").getAttribute("aria-expanded"), bkMore: document.getElementById("bk-more").open,
        cards: document.querySelectorAll("#scoreboard > *").length, cardsShown: document.getElementById("scoreboard").getClientRects().length > 0,
        foldedAt: Number(localStorage.getItem("poolMasterCounter.pageSessionFold.v1")) || 0, last: Number(localStorage.getItem("poolMasterCounter.lastBoardEvent.v1")) || 0 };
    });
    const allFolded = (v) => ["menu", "settings", "post"].every((k) => v.z[k].folded && v.z[k].open === "false");
    const allOpen = (v) => ["menu", "settings", "post"].every((k) => !v.z[k].folded && v.z[k].open === "true");
    const rack = async (page) => {
      // (Luc's + on his card: a rack won - the board's event)
      await page.evaluate(() => { const b = document.querySelector("#scoreboard .player-card .btn-ball.plus, #scoreboard .btn-ball.plus"); b.click(); });
      await sleep(900);
    };

    // ---- a device that never scored ----
    let page = await device();
    await showAll(page);
    let v = await look(page);
    if (OUT) await page.screenshot({ path: path.join(OUT, "fold_fresh.png") });
    check("a device that never scored: 🔍 Show all comes with ☰ Menu, 🎱 Play settings and 🏁 After the game folded", !v.focus && allFolded(v) && v.foldedAt > 0, v);
    await page.browserContext().close();

    // ---- a session going on, then a pause ----
    page = await device({ "poolMasterCounter.lastBoardEvent.v1": String(Date.now()), "poolMasterCounter.pageZones.v1": OPEN });
    await showAll(page);
    v = await look(page);
    check("a session going on (a rack a moment ago), the parts kept open: they stay open", !v.focus && allOpen(v) && !v.foldedAt, v);
    // a rack, then things opened on the full page
    await rack(page);
    const t0 = (await look(page)).last;
    await page.evaluate(() => {
      if (document.getElementById("players-panel").classList.contains("collapsed")) document.getElementById("btn-toggle-players-panel").click();
      if (document.getElementById("backup-panel").classList.contains("collapsed")) document.getElementById("btn-toggle-backup-panel").click();
      document.getElementById("bk-more").open = true;
    });
    v = await look(page);
    check("a rack scored on the full page is the board's event; Players and Backup's \"more\" opened", t0 > Date.now() - MIN && v.playersOpen && v.bkMore, { t0, v });
    await toBoard(page);
    await shift(page, HOUR + 59 * MIN);
    await showAll(page);
    v = await look(page);
    check("1 h 59 with nothing: 🔍 Show all is as it was left - the parts, Players and Backup's \"more\" open", !v.focus && allOpen(v) && v.playersOpen && v.bkMore && !v.foldedAt, v);
    await toBoard(page);
    await shift(page, 2 * HOUR + MIN);
    await showAll(page);
    v = await look(page);
    if (OUT) await page.screenshot({ path: path.join(OUT, "fold_after_pause.png") });
    check("2 h 01 with nothing: 🔍 Show all comes folded - the three parts, the Players panel (its bar says so), Backup's <details> closed",
      !v.focus && allFolded(v) && !v.playersOpen && v.playersAria === "false" && !v.bkMore && v.foldedAt > t0, v);
    check("...and the score cards are there as ever", v.cardsShown && v.cards >= 2, v);

    // ---- once a pause ----
    await page.evaluate(() => document.getElementById("btn-zone-settings").click());
    await sleep(500);
    await toBoard(page);
    await showAll(page);
    v = await look(page);
    check("once a pause: 🎱 Play settings unfolded after it stays unfolded - back to the board and 🔍 Show all again", !v.z.settings.folded && v.z.menu.folded && v.z.post.folded, v);
    await page.reload();
    await page.waitForSelector("#btn-zone-settings");
    await sleep(600);
    await showAll(page);
    v = await look(page);
    check("...and over a reload", !v.focus && !v.z.settings.folded && v.z.menu.folded && v.z.post.folded, v);

    // ---- never under a hand ----
    await rack(page); // (a rack at 2 h 01: a new session)
    await page.evaluate(() => { document.getElementById("btn-zone-post").click(); });
    await sleep(500);
    await shift(page, 4 * HOUR + 6 * MIN); // (2 h 05 after that rack)
    // (a touch on the full page a moment ago, and the screen coming back)
    await page.evaluate(() => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await sleep(300);
    v = await look(page);
    check("never under a hand: 2 h 05 after a rack, a touch on the full page a moment ago - the screen coming back folds nothing", !v.focus && !v.z.settings.folded && !v.z.post.folded, v);
    await shift(page, 6 * HOUR + 10 * MIN); // (2 h 04 after that touch)
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await sleep(300);
    v = await look(page);
    check("...2 hours on with no touch: the screen coming back folds it all", !v.focus && allFolded(v), v);

    // ---- a panel asked for by name after a pause ----
    await toBoard(page);
    await rack(page); // (a rack at 6 h 10)
    await shift(page, 8 * HOUR + 20 * MIN);
    await page.evaluate(() => document.getElementById("btn-players-sheet-more").click()); // (👥 Players › More)
    await sleep(1200);
    v = await look(page);
    if (OUT) await page.screenshot({ path: path.join(OUT, "fold_players_asked.png") });
    check("a panel asked for by name after a pause (👥 Players › More): it opens, 🎱 Play settings with it - ☰ Menu and 🏁 After the game folded",
      !v.focus && v.playersOpen && !v.z.settings.folded && v.z.menu.folded && v.z.post.folded, v);
    await page.browserContext().close();
  } catch (e) {
    console.log("FAIL the probe threw: " + (e && e.stack || e));
    fails++;
  }
  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})();
