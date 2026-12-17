// 🌙 A night that closes itself (2026-12-09, the owner: "I was at a bar today and got stuck with the scores of yesterday,
// could not find the "close the night" button in the bar. If I don't use the app for 8 hours, no event, consider the day
// done please"), js/app.js maybeCloseIdleNight / closeNightOnBoard:
// - the board's last rack 9 hours ago: the app opens at 0–0 with the same two players, "Last night is closed…" said, the
//   3 racks filed in Ann's and Bob's stats;
// - the last rack 2 hours ago: the board as it was (2–1);
// - the 🍺 bar board has 🌙 in its strip: End night, its "🌙 Finish the night - scores back to 0–0" in the sheet's foot
//   (in sight, full width - Done only closes the sheet), asked once - then 0–0 there too, and no button on a 0–0 board;
// - wins on the board with no game behind them: Finish the night puts them back to 0–0, and so do 8 hours;
// - no page errors.
// Its own file server on 4797.   usage: node tests/probe_night_idle.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4797, BASE = "http://localhost:" + PORT + "/";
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
    async function device(state, extra) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("dialog", (d) => { errors.push("a dialog: " + d.message()); d.dismiss().catch(() => {}); });
      await page.setBypassServiceWorker(true);
      await page.setViewport({ width: 1180, height: 820 });
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        [STATE]: state, "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, extra || {}));
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1500);
      return page;
    }
    const look = (page) => page.evaluate(() => window.PMCBigStore.load("playerStats", null).then((all) => {
      const st = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "{}");
      // (the games filed in Ann's and Bob's stats - the store the app keeps them in, as probe_front_page reads it)
      const n = (name) => { const e = all && all[name]; return e ? e.sessions.reduce((t, x) => t + (x.games || []).length, 0) : 0; };
      return { wins: Object.values(st.playerWins || {}).sort(), history: (st.gameHistory || []).length, players: (st.players || []).filter((p) => p.playing).map((p) => p.name),
        toast: (document.getElementById("page-toast") || {}).textContent || "", filed: Math.min(n("Ann"), n("Bob")) };
    }));

    // 9 hours since the last rack: closed
    let pg = await device(board(9));
    let b = await look(pg);
    if (OUT) await pg.screenshot({ path: path.join(OUT, "night-idle-closed.png") });
    check("last rack 9 hours ago: 0–0, the same two at the table (" + b.players.join(", ") + "), “" + b.toast.trim() + "”",
      b.wins.every((n) => !n) && b.history === 0 && b.players.join() === "Ann,Bob" && /Last night is closed/.test(b.toast), b);
    check("...its 3 racks filed in Ann's and Bob's stats (" + b.filed + " each)", b.filed === 3, b);
    await pg.browserContext().close();

    // 2 hours: as it was
    pg = await device(board(2));
    b = await look(pg);
    check("last rack 2 hours ago: the board as it was (Ann 2 · Bob 1)", b.wins.join() === "1,2" && b.history === 3 && !/Last night is closed/.test(b.toast), b);

    // the bar board's 🌙: End night, Close the night
    await pg.evaluate(() => { localStorage.setItem("poolMasterCounter.barMode.v1", "1"); });
    await pg.reload({ waitUntil: "networkidle2" });
    await sleep(1200);
    const moon = await pg.evaluate(() => { const x = document.getElementById("btn-bar-end-night"); return !!x && document.body.classList.contains("bar-mode") && !!x.getClientRects().length; });
    check("🍺 the bar board: 🌙 in its strip", moon, moon);
    await pg.click("#btn-bar-end-night");
    await sleep(500);
    // (2026-12-17, the owner: "I just say, finish the night, and the score got stuck there" - the one button for it is in
    // the sheet's foot, in sight without scrolling; Done only closes the sheet)
    const finishBtn = () => pg.evaluate(() => {
      const x = document.getElementById("btn-end-night-finish"), sheet = document.querySelector("#end-night-overlay .end-night-sheet").getBoundingClientRect(), r = x.getBoundingClientRect();
      return { text: x.textContent, shown: !x.classList.contains("hidden") && r.height > 0, inSight: r.top >= sheet.top && r.bottom <= Math.min(sheet.bottom, innerHeight), wide: r.width > sheet.width * 0.8,
        inBody: !!document.querySelector("#end-night-body .btn-primary") };
    });
    let fin = await finishBtn();
    check("...🌙: End night, with “" + fin.text + "” in its foot - full width, in sight, the only close there is", fin.shown && fin.inSight && fin.wide && !fin.inBody && /^🌙 Finish the night - scores back to 0–0$/.test(fin.text), fin);
    if (OUT) await pg.screenshot({ path: path.join(OUT, "night-finish-bar.png") });
    await pg.click("#btn-end-night-done");
    await sleep(300);
    b = await look(pg);
    check("...Done only closes the sheet: the board as it was", b.wins.join() === "1,2" && b.history === 3, b);
    await pg.click("#btn-bar-end-night");
    await sleep(500);
    await pg.click("#btn-end-night-finish");
    await sleep(300);
    const asked = await pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? o.querySelector(".confirm-modal-message").textContent : null; });
    check("...asked once: “" + asked + "”", /Close tonight\?/.test(asked || ""), asked);
    await pg.click("#btn-confirm-modal-ok");
    await sleep(500);
    b = await look(pg);
    const sheetGone = await pg.evaluate(() => document.getElementById("end-night-overlay").classList.contains("hidden"));
    check("...yes: 0–0, the night's racks filed, the sheet closed, “" + b.toast.trim() + "”", b.wins.every((n) => !n) && b.history === 0 && b.filed === 3 && /Night closed/.test(b.toast) && sheetGone, b);
    await pg.click("#btn-bar-end-night");
    await sleep(500);
    fin = await finishBtn();
    check("...a board at 0–0: nothing to finish, no button", !fin.shown, fin);
    await pg.browserContext().close();

    // wins still on the board with no game behind them (a score set by hand, a history emptied elsewhere): finished too
    const stuck = JSON.parse(board(30));
    stuck.gameHistory = [];
    pg = await device(JSON.stringify(stuck), { "poolMasterCounter.lastBoardEvent.v1": String(Date.now() - 3600000) });
    b = await look(pg);
    check("yesterday's 2–1 with no game in the history: still on the board", b.wins.join() === "1,2" && b.history === 0, b);
    await pg.evaluate(() => document.getElementById("btn-board-end-night").click());
    await sleep(500);
    fin = await finishBtn();
    check("...🌙 End night offers “Finish the night” for it", fin.shown && fin.inSight, fin);
    if (OUT) await pg.screenshot({ path: path.join(OUT, "night-finish-stuck.png") });
    await pg.click("#btn-end-night-finish");
    await sleep(300);
    await pg.click("#btn-confirm-modal-ok");
    await sleep(500);
    b = await look(pg);
    check("...yes: the board at 0–0, the same two at the table (" + b.players.join(", ") + ")", b.wins.every((n) => !n) && b.players.join() === "Ann,Bob", b);
    await pg.browserContext().close();

    // ...and after 8 hours it closes by itself, like any night
    pg = await device(JSON.stringify(stuck), { "poolMasterCounter.lastBoardEvent.v1": String(Date.now() - 9 * 3600000) });
    b = await look(pg);
    check("the same board, its last score 9 hours ago: 0–0 by itself, “" + b.toast.trim() + "”", b.wins.every((n) => !n) && /Last night is closed/.test(b.toast), b);
    await pg.browserContext().close();

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
