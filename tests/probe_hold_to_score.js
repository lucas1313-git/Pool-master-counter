// ✋ Hold to score (2026-12-09, the owner: "In bar mode and in my phone I want a timeout of 1/2 second on clicking
// score so I don't pocket click"), js/app.js startScoreHold / rackTapBounced:
// - a phone (390x844, touch) on the usual board, 8-Ball: a quick tap on a card's + wins nothing and says "Hold for
//   half a second to score"; a finger kept down fills the card (.hold-arming) and at half a second the rack is in,
//   the finger still down - lifting it adds nothing; lifted at 0.3 s: nothing; slid away: nothing; the + from the
//   keyboard (Enter) still scores;
// - a points game on the phone keeps its quick taps;
// - 🍺 the bar board on the phone: a quick tap on a card: nothing; held on the card: its rack; held on the number: its rack;
// - a tablet-size screen with a mouse on the usual board: a click scores as before; on the bar board there too: a click
//   doesn't, the mouse held half a second does;
// - no page errors.
// Its own file server on 5233.   usage: node tests/probe_hold_to_score.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5233, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function board(game) {
  return JSON.stringify({
    players: ["Ann", "Bob"].map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: Object.assign({ gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, game || {}), raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 }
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
    const DESK = { width: 1180, height: 820 };
    // a device of its own with this board on it (bar: the 🍺 bar board kept from before)
    async function device(viewport, game, bar) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        [STATE]: board(game), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, bar ? { "poolMasterCounter.barMode.v1": "1" } : {}));
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1200);
      await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(500);
      return page;
    }
    const games = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).gameHistory.length, STATE);
    const points = (page, name) => page.evaluate((k, name) => (JSON.parse(localStorage.getItem(k)).players.find((p) => p.name === name) || {}).balls, STATE, name);
    const lastWinner = (page) => page.evaluate((k) => { const g = JSON.parse(localStorage.getItem(k)).gameHistory[0]; return g ? g.winnerNames.join() : ""; }, STATE);
    // the middle of what's asked for on a player's card: "plus", "number", or the card's lower part
    const spot = (page, name, what) => page.evaluate((name, what) => {
      const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => (c.querySelector(".player-name").textContent || "").indexOf(name) !== -1);
      const el = what === "plus" ? card.querySelector(".card-plus-zone .btn-ball.plus") : what === "number" ? card.querySelector(".stat-value") : card;
      const r = el.getBoundingClientRect();
      return what === "card" ? { x: r.left + r.width * 0.15, y: r.top + r.height * 0.9 } : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, name, what);
    const arming = (page) => page.evaluate(() => document.querySelectorAll("#scoreboard .player-panel.hold-arming").length);
    const toast = (page) => page.evaluate(() => [...document.querySelectorAll(".toast, #toast, .action-toast, [class*=toast]")].filter((t) => t.getClientRects().length).map((t) => t.textContent.trim()).join(" | "));
    const calm = async (page) => { await page.evaluate(() => document.querySelectorAll("#milestone-overlay:not(.hidden) #btn-milestone-close, #win-banner:not(.hidden) .win-banner-close").forEach((b) => b.click())); await sleep(700); };

    // ---- a phone, the usual board ----
    const ph = await device(PHONE);
    let at = await spot(ph, "Ann", "plus");
    await ph.touchscreen.tap(at.x, at.y);
    await sleep(500);
    let said = await toast(ph);
    check("a phone, 8-Ball: a quick tap on Ann's + wins nothing - “Hold for half a second to score”", (await games(ph)) === 0 && /Hold for half a second to score/.test(said), { games: await games(ph), said });
    await sleep(700);
    at = await spot(ph, "Ann", "plus");
    await ph.touchscreen.touchStart(at.x, at.y);
    await sleep(200);
    const filling = await arming(ph), early = await games(ph);
    await sleep(550);
    const held = await games(ph), stillFilling = await arming(ph);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await ph.screenshot({ path: path.join(OUT, "hold_phone.png") }); }
    await ph.touchscreen.touchEnd();
    await sleep(700);
    check("...the finger kept down: the card fills (nothing yet at 0.2 s), and at half a second Ann's rack is in - the finger still down", filling === 1 && early === 0 && held === 1 && stillFilling === 0 && (await lastWinner(ph)) === "Ann", { filling, early, held, stillFilling });
    check("...lifting the finger adds nothing", (await games(ph)) === 1, await games(ph));
    await calm(ph);
    at = await spot(ph, "Bob", "plus");
    await ph.touchscreen.touchStart(at.x, at.y);
    await sleep(300);
    await ph.touchscreen.touchEnd();
    await sleep(600);
    check("...lifted at 0.3 s: nothing", (await games(ph)) === 1 && (await arming(ph)) === 0, await games(ph));
    await ph.touchscreen.touchStart(at.x, at.y);
    await sleep(150);
    await ph.touchscreen.touchMove(at.x + 40, at.y + 10);
    await sleep(600);
    const slid = await games(ph);
    await ph.touchscreen.touchEnd();
    await sleep(500);
    check("...slid away while held: nothing", slid === 1 && (await games(ph)) === 1, { slid });
    await ph.evaluate(() => { const b = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Bob/.test(c.querySelector(".player-name").textContent)).querySelector(".card-plus-zone .btn-ball.plus"); b.focus(); });
    await ph.keyboard.press("Enter");
    await sleep(700);
    check("...the + from the keyboard (Enter) still scores: Bob's rack", (await games(ph)) === 2 && (await lastWinner(ph)) === "Bob", { games: await games(ph), last: await lastWinner(ph) });

    // ---- a points game on the phone: quick taps ----
    const pts = await device(PHONE, { gameType: "straight", target: 50, unit: "points" });
    at = await spot(pts, "Ann", "plus");
    await pts.touchscreen.tap(at.x, at.y);
    await sleep(250);
    await pts.touchscreen.tap(at.x, at.y);
    await sleep(500);
    check("a points game on the phone (Straight Pool): two quick taps on + are two points", (await points(pts, "Ann")) === 2, await points(pts, "Ann"));

    // ---- 🍺 the bar board on the phone ----
    const bar = await device(PHONE, null, true);
    check("(the 🍺 bar board is up)", await bar.evaluate(() => document.body.classList.contains("bar-mode")));
    at = await spot(bar, "Bob", "card");
    await bar.touchscreen.tap(at.x, at.y);
    await sleep(500);
    said = await toast(bar);
    check("🍺 the bar board: a quick tap on Bob's card wins nothing - “Hold for half a second to score”", (await games(bar)) === 0 && /Hold for half a second to score/.test(said), { games: await games(bar), said });
    await sleep(600);
    await bar.touchscreen.touchStart(at.x, at.y);
    await sleep(750);
    const barHeld = await games(bar);
    if (OUT) await bar.screenshot({ path: path.join(OUT, "hold_bar.png") });
    await bar.touchscreen.touchEnd();
    await sleep(700);
    check("...held half a second on the card: Bob's rack, once", barHeld === 1 && (await games(bar)) === 1 && (await lastWinner(bar)) === "Bob", { barHeld, games: await games(bar) });
    await calm(bar);
    at = await spot(bar, "Ann", "number");
    await bar.touchscreen.tap(at.x, at.y);
    await sleep(600);
    const numTap = await games(bar);
    await sleep(500);
    at = await spot(bar, "Ann", "number");
    await bar.touchscreen.touchStart(at.x, at.y);
    await sleep(750);
    await bar.touchscreen.touchEnd();
    await sleep(700);
    check("...Ann's number: a quick tap nothing, held: her rack", numTap === 1 && (await games(bar)) === 2 && (await lastWinner(bar)) === "Ann", { numTap, games: await games(bar), last: await lastWinner(bar) });

    // ---- a bigger screen with a mouse ----
    const desk = await device(DESK);
    at = await spot(desk, "Ann", "plus");
    await desk.mouse.click(at.x, at.y);
    await sleep(700);
    check("a tablet-size screen, the usual board: a click on + scores as before", (await games(desk)) === 1 && (await lastWinner(desk)) === "Ann", await games(desk));
    const deskBar = await device(DESK, null, true);
    at = await spot(deskBar, "Bob", "card");
    await deskBar.mouse.click(at.x, at.y);
    await sleep(600);
    const clicked = await games(deskBar);
    await sleep(600);
    await deskBar.mouse.move(at.x, at.y);
    await deskBar.mouse.down();
    await sleep(750);
    const mouseHeld = await games(deskBar);
    await deskBar.mouse.up();
    await sleep(700);
    check("...the 🍺 bar board there: a click on the card doesn't score, the mouse held half a second does - once", clicked === 0 && mouseHeld === 1 && (await games(deskBar)) === 1, { clicked, mouseHeld, games: await games(deskBar) });

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("the probe ran to its end", false, String(e && e.stack || e));
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
