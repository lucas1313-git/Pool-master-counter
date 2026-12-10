// ▶ Continue or 🆕 New game (2026-12-09, the review: Kayla opened "🍺 Play in a bar" from the front page again mid-night
// and her 2–0 went back to 0–0, twice), js/app.js runStartIntent / boardGameGoing / keepOrChangeModal - on a phone:
// - nothing played on the board: ?start=bar starts the bar board at once, nothing asked (as before);
// - a game today (Ana 2–0 Bob): ?start=bar asks "A game is on the board: Ana 2–0 Bob." - ▶ Continue first; Continue
//   keeps it on the bar board (2–0, the games kept); Escape keeps it too; 🆕 New game starts a new one (0–0);
// - ?start=8ball from the bar board, Continue: the usual board, the game kept;
// - last week's game left alone: closed by itself at the start (🌙 8 hours with nothing played - 2026-12-09); one from an
//   earlier night still being played (a score an hour ago): "A game from <date> is still on the board" - 🆕 New game
//   first, a tap beside the popup keeps it;
// - the popup's OK is "OK" again for the next question (the − card's "Take back…");
// - ⚙️ Quick settings › 🍺 Bar mode: the bar board, the game kept;
// - no page errors.
// Its own file server on 4791.   usage: node tests/probe_front_continue.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4791, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ana and Bob at the table, Ana 2 racks up (minutesAgo: when the last one was won); none: nothing played yet
function board(minutesAgo) {
  const played = minutesAgo !== undefined;
  const g = (m) => ({ ts: new Date(Date.now() - m * 60000).toISOString(), gameType: "8ball", winnerNames: ["Ana"], winnerIds: ["ana"], opponentNames: ["Bob"], isTeam: false, unit: "rack" });
  return JSON.stringify({
    players: [{ id: "ana", name: "Ana", playing: true, balls: 0 }, { id: "bob", name: "Bob", playing: true, balls: 0 }],
    playerWins: played ? { ana: 2 } : {}, teamWins: {}, teamMvpWins: {}, gameHistory: played ? [g(minutesAgo), g(minutesAgo + 12)] : [], gamesPlayedCount: played ? 2 : 0,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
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
    // a device of its own with this board on it, opened at `query` (bar: the 🍺 bar board kept from before)
    async function device(game, query, bar, extra) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport(PHONE);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        [STATE]: game, "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, bar ? { "poolMasterCounter.barMode.v1": "1" } : {}, extra || {}));
      await page.goto(BASE + "index.html" + (query || ""), { waitUntil: "networkidle2" });
      await sleep(1300);
      return page;
    }
    const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };
    // (by name: the app gives the players ids of its own as it loads them)
    const saved = (page) => page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k));
      const wins = (n) => s.playerWins[(s.players.find((p) => p.name === n) || {}).id] || 0;
      return { games: s.gameHistory.length, ana: wins("Ana"), bob: wins("Bob") };
    }, STATE);
    const popup = (page) => page.evaluate(() => {
      const o = document.getElementById("confirm-modal-overlay");
      const vis = (id) => { const b = document.getElementById(id); return b && !b.classList.contains("hidden") ? b.textContent.trim() : null; };
      return { open: !o.classList.contains("hidden"), text: document.getElementById("confirm-modal-message").textContent, ok: vis("btn-confirm-modal-ok"), extra: vis("btn-confirm-modal-extra"), cancel: vis("btn-confirm-modal-cancel") };
    });
    const bar = (page) => page.evaluate(() => document.body.classList.contains("bar-mode"));
    const cardsSay = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].map((c) => c.querySelector(".player-name").textContent.trim().replace(/\s+/g, " ").slice(0, 12)));

    // 1. nothing played: straight in
    let ph = await device(board(), "?start=bar");
    let p = await popup(ph);
    check("nothing on the board: ?start=bar starts the bar board, nothing asked", !p.open && (await bar(ph)), p);
    await ph.browserContext().close();

    // 2. a game today: asked, ▶ Continue first
    ph = await device(board(20), "?start=bar");
    p = await popup(ph);
    await shot(ph, "fc-01-asked-today");
    check("a game today: “A game is on the board: Ana 2–0 Bob.”, ▶ Continue then 🆕 New game, no Cancel", p.open && /A game is on the board: Ana 2–0 Bob\./.test(p.text) && p.ok === "▶ Continue" && p.extra === "🆕 New game" && p.cancel === null, p);
    check("...nothing changed while asked", JSON.stringify(await saved(ph)) === JSON.stringify({ games: 2, ana: 2, bob: 0 }), await saved(ph));
    await ph.click("#btn-confirm-modal-ok");
    await sleep(600);
    check("▶ Continue: the bar board, still 2–0, both games kept", (await bar(ph)) && JSON.stringify(await saved(ph)) === JSON.stringify({ games: 2, ana: 2, bob: 0 }) && !(await popup(ph)).open, { bar: await bar(ph), saved: await saved(ph) });
    await shot(ph, "fc-02-continued-bar");
    // the next question's OK is OK again: the − on Ana's card asks "Take back…"
    const minus = await ph.$("#scoreboard .bar-minus:not([disabled]), #scoreboard .card-win-minus:not([disabled])");
    if (minus) {
      await minus.click();
      await sleep(400);
      p = await popup(ph);
      check("...the next popup (− Take back…) has OK and Cancel again", p.open && p.ok === "OK" && p.cancel === "Cancel" && p.extra === null, p);
      await ph.click("#btn-confirm-modal-cancel");
      await sleep(300);
    } else check("...the bar board's − is there to take a rack back", false, await cardsSay(ph));
    await ph.browserContext().close();

    // 3. Escape keeps
    ph = await device(board(20), "?start=bar");
    await ph.keyboard.press("Escape");
    await sleep(600);
    check("Escape: kept - still 2–0, on the bar board", (await bar(ph)) && (await saved(ph)).ana === 2 && !(await popup(ph)).open, { bar: await bar(ph), saved: await saved(ph) });
    await ph.browserContext().close();

    // 4. 🆕 New game
    ph = await device(board(20), "?start=bar");
    await ph.click("#btn-confirm-modal-extra");
    await sleep(900);
    const fresh = await saved(ph);
    check("🆕 New game: a new game on the bar board - 0–0, the board's history cleared (filed into the players' stats)", (await bar(ph)) && fresh.games === 0 && fresh.ana === 0, fresh);
    await ph.browserContext().close();

    // 5. Play 8-Ball from the bar board, Continue: the usual board, kept
    ph = await device(board(5), "?start=8ball", true);
    p = await popup(ph);
    check("?start=8ball on the bar board with a game: asked", p.open && /Ana 2–0 Bob/.test(p.text), p);
    await ph.keyboard.press("Enter");
    await sleep(700);
    check("Enter = ▶ Continue: the usual board, still 2–0", !(await bar(ph)) && (await saved(ph)).ana === 2, { bar: await bar(ph), saved: await saved(ph) });
    await shot(ph, "fc-03-continued-usual");

    // 6. ⚙️ Quick settings › 🍺 Bar mode
    await ph.click("#btn-quick-settings");
    await sleep(300);
    const qs = await ph.evaluate(() => { const b = document.getElementById("btn-board-bar-mode"); return b && b.getClientRects().length ? b.textContent.trim() : null; });
    await shot(ph, "fc-04-quick-settings");
    check("⚙️ Quick settings has 🍺 Bar mode", qs === "🍺Bar mode", qs);
    await ph.click("#btn-board-bar-mode");
    await sleep(700);
    check("...tapped: the bar board, the game kept (2–0), the panel closed", (await bar(ph)) && (await saved(ph)).ana === 2 && (await ph.evaluate(() => document.getElementById("quick-settings-panel").classList.contains("hidden"))), { bar: await bar(ph), saved: await saved(ph) });
    await ph.browserContext().close();

    // 7. last week's game, left alone for a week: closed by itself at the start (🌙 the owner, 2026-12-09: "If I don't use
    // the app for 8 hours, no event, consider the day done") - nothing asked, 0–0
    ph = await device(board(7 * 24 * 60), "?start=8ball");
    p = await popup(ph);
    check("last week's game, nothing played for 8 hours: closed by itself - 0–0, nothing asked", !p.open && (await saved(ph)).ana === 0 && (await saved(ph)).games === 0, { p, saved: await saved(ph) });
    await ph.browserContext().close();
    // 8. a game from an earlier night still being played (a score changed on this device an hour ago): New game first, a
    // tap beside keeps
    const recent = { "poolMasterCounter.lastBoardEvent.v1": String(Date.now() - 60 * 60 * 1000) };
    ph = await device(board(7 * 24 * 60), "?start=8ball", false, recent);
    p = await popup(ph);
    await shot(ph, "fc-05-asked-old");
    check("last week's game: “A game from <date> is still on the board: Ana 2–0 Bob.”, 🆕 New game first", p.open && /A game from .+ is still on the board: Ana 2–0 Bob\./.test(p.text) && p.ok === "🆕 New game" && p.extra === "▶ Continue", p);
    await ph.mouse.click(10, 10);
    await sleep(600);
    check("...a tap beside the popup keeps it (2–0)", !(await popup(ph)).open && (await saved(ph)).ana === 2, await saved(ph));
    await ph.browserContext().close();
    ph = await device(board(7 * 24 * 60), "?start=8ball", false, recent);
    await ph.keyboard.press("Escape");
    await sleep(600);
    check("...Escape keeps it too", (await saved(ph)).ana === 2, await saved(ph));
    await ph.click("#btn-confirm-modal-ok").catch(() => {});
    await ph.browserContext().close();
    ph = await device(board(7 * 24 * 60), "?start=8ball", false, recent);
    await ph.click("#btn-confirm-modal-ok");
    await sleep(900);
    check("...its 🆕 New game: 0–0", (await saved(ph)).ana === 0 && (await saved(ph)).games === 0, await saved(ph));
    await ph.browserContext().close();

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
