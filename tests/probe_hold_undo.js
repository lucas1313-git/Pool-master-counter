// ✋ Hold on every touch screen, ⏳ one rack at a time, ↩ kept (2026-12-09, the review: a tablet on the rail scored on
// a brush; two holds a tenth of a second apart scored two racks; Undo died on every reload and after −), js/app.js
// holdToScoreOn / rackCoolingDown / saveUndoSoon / takeBackSnapshot:
// - a touch tablet (820x1180), the usual board: a quick tap on + scores nothing ("Hold for half a second"), a hold does;
// - two holds a tenth of a second apart: one rack, "One rack at a time"; another hold after the pause: the next rack;
// - ⚙️ 🎱 Current game settings › ✋ Hold to score off (this device): a quick tap scores again; on again: held;
// - a desktop with a mouse (1440x900): a click on + scores at once, as before;
// - a phone: a rack held in, the page reloaded - ↩ Undo still there, and it takes the rack back;
// - the − on a card (asked, OK): the rack taken back - and ↩ puts it back ("… - back on the board");
// - no page errors.
// Its own file server on 4794.   usage: node tests/probe_hold_undo.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4794, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function board() {
  return JSON.stringify({
    players: ["Ann", "Bob"].map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 }
  });
}

(async () => {
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const f = path.join(REPO, p === "/" ? "index.html" : p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  try {
    const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    const TABLET = { width: 820, height: 1180, isMobile: true, hasTouch: true };
    const DESK = { width: 1440, height: 900 };
    async function device(viewport) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, {
        [STATE]: board(), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      });
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1200);
      await toBoard(page);
      return page;
    }
    async function toBoard(page) {
      await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(400);
    }
    const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };
    const games = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).gameHistory.length, STATE);
    const toast = (page) => page.evaluate(() => (document.getElementById("page-toast") || {}).textContent || "");
    const calm = (page) => page.evaluate(() => { const x = document.querySelector("#win-banner .win-banner-close"); if (x) x.click(); });
    const plusAt = (page, name) => page.evaluate((name) => {
      const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => c.querySelector(".player-name").textContent.indexOf(name) !== -1);
      const r = card.querySelector(".card-plus-zone .btn-ball.plus").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, name);
    async function hold(page, name, ms) {
      const at = await plusAt(page, name);
      await page.touchscreen.touchStart(at.x, at.y);
      await sleep(ms || 700);
      await page.touchscreen.touchEnd();
    }
    async function tap(page, name) {
      const at = await plusAt(page, name);
      await page.touchscreen.tap(at.x, at.y);
    }
    const undoOn = (page) => page.evaluate(() => !document.getElementById("btn-board-undo").disabled);

    // 1. a touch tablet: held, not tapped
    const tab = await device(TABLET);
    await tap(tab, "Ann");
    await sleep(500);
    check("a touch tablet: a quick tap on Ann's + scores nothing - “" + (await toast(tab)).trim() + "”", (await games(tab)) === 0 && /Hold for half a second/.test(await toast(tab)), { games: await games(tab), toast: await toast(tab) });
    await sleep(1600);
    await hold(tab, "Ann");
    await sleep(500);
    check("...held: Ann's rack", (await games(tab)) === 1, await games(tab));
    await calm(tab);
    await sleep(1700);

    // 2. one rack at a time
    await hold(tab, "Bob", 650);
    await sleep(100);
    await hold(tab, "Bob", 650);
    await sleep(300);
    const said = await toast(tab);
    await shot(tab, "hu-01-cooldown");
    check("two holds a tenth of a second apart: one rack (" + (await games(tab)) + " in all), “" + said.trim() + "”", (await games(tab)) === 2 && /One rack at a time/.test(said), { games: await games(tab), said });
    await calm(tab);
    await sleep(1700);
    await hold(tab, "Bob");
    await sleep(500);
    check("...a hold after the pause: the next rack", (await games(tab)) === 3, await games(tab));
    await calm(tab);

    // 3. the setting
    await tab.evaluate(() => document.getElementById("btn-board-game").click());
    await sleep(400);
    const box = await tab.evaluate(() => { const c = document.getElementById("gs-hold-to-score"); return { shown: !!c.getClientRects().length, checked: c.checked, label: c.parentNode.textContent.trim() }; });
    check("🎱 Current game settings: “" + box.label + "”, on", box.shown && box.checked && /Hold to score/.test(box.label), box);
    await tab.evaluate(() => { document.getElementById("gs-hold-to-score").click(); document.getElementById("btn-game-sheet-apply").click(); });
    await sleep(600);
    await shot(tab, "hu-02-hold-off");
    const kept = await tab.evaluate(() => localStorage.getItem("poolMasterCounter.holdToScore.v1"));
    await calm(tab);
    await sleep(1700);
    const before = await games(tab);
    await tap(tab, "Ann");
    await sleep(500);
    check("...off (kept on this device: " + kept + "): a quick tap scores again", kept === "0" && (await games(tab)) === before + 1, { kept, before, after: await games(tab) });
    await tab.evaluate(() => { document.getElementById("btn-board-game").click(); });
    await sleep(300);
    await tab.evaluate(() => { document.getElementById("gs-hold-to-score").click(); document.getElementById("btn-game-sheet-apply").click(); });
    await sleep(600);
    await calm(tab);
    await sleep(1700);
    const n2 = await games(tab);
    await tap(tab, "Ann");
    await sleep(400);
    check("...on again: a quick tap scores nothing", (await games(tab)) === n2 && (await tab.evaluate(() => localStorage.getItem("poolMasterCounter.holdToScore.v1"))) === null, await games(tab));
    await tab.browserContext().close();

    // 4. a desktop mouse: as before
    const desk = await device(DESK);
    const at = await plusAt(desk, "Ann");
    await desk.mouse.click(at.x, at.y);
    await sleep(500);
    check("a desktop with a mouse: a click on + scores at once", (await games(desk)) === 1, await games(desk));
    await desk.browserContext().close();

    // 5. ↩ through a reload
    const ph = await device(PHONE);
    await hold(ph, "Ann");
    await sleep(600);
    await calm(ph);
    check("a phone: Ann's rack held in, ↩ Undo on", (await games(ph)) === 1 && (await undoOn(ph)), { games: await games(ph) });
    await ph.reload({ waitUntil: "networkidle2" });
    await sleep(1200);
    await toBoard(ph);
    const afterReload = await undoOn(ph);
    check("...the page reloaded: ↩ Undo still on", afterReload, afterReload);
    await ph.evaluate(() => document.getElementById("btn-board-undo").click());
    await sleep(600);
    check("...↩: the rack taken back (0 games)", (await games(ph)) === 0, await games(ph));

    // 6. − then ↩
    await sleep(1600);
    await hold(ph, "Bob");
    await sleep(600);
    await calm(ph);
    await sleep(400);
    await ph.evaluate(() => {
      const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Bob/.test(c.querySelector(".player-name").textContent));
      card.querySelector(".card-win-minus").click();
    });
    await sleep(400);
    await ph.click("#btn-confirm-modal-ok");
    await sleep(600);
    check("the − on Bob's card, OK: the rack taken back - ↩ Undo on", (await games(ph)) === 0 && (await undoOn(ph)), { games: await games(ph), undo: await undoOn(ph) });
    await ph.evaluate(() => document.getElementById("btn-board-undo").click());
    await sleep(500);
    const banner = await ph.evaluate(() => (document.getElementById("win-banner") || {}).textContent || "");
    await shot(ph, "hu-03-back-on-board");
    const wins = await ph.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); const bob = s.players.find((p) => p.name === "Bob"); return s.playerWins[bob.id] || 0; }, STATE);
    check("...↩: Bob's rack back (1 game, Bob 1) - “" + banner.trim().slice(0, 60) + "”", (await games(ph)) === 1 && wins === 1 && /Bob won 8-Ball - back on the board/.test(banner), { games: await games(ph), wins, banner });
    await ph.browserContext().close();

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
