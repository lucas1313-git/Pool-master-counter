// 🏆 The Leaderboard never opens by itself over a night being played (2026-12-09, the signed-in night test: on a new
// tablet it opened over the first race, and again right after the Club was picked), js/app.js maybeAutoShowLeaderboard:
// - 12 games played tonight, the Leaderboard last shown long ago: the app opens on the board, not the Leaderboard;
// - the same 12 games last night (none tonight): it opens on the Leaderboard at launch, as before;
// - a list of names with their ratings reads "Ann 400, Bob 400" - the comma against the number, no gap before it;
// - no page errors.
// Its own file server on 4796.   usage: node tests/probe_leaderboard_autoshow.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4796, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ann and Bob, 12 games between them, the newest hoursAgo hours ago
function board(hoursAgo) {
  const games = [];
  for (let i = 0; i < 12; i++) {
    const w = i % 3 === 0 ? "Bob" : "Ann", l = w === "Ann" ? "Bob" : "Ann";
    games.push({ ts: new Date(Date.now() - hoursAgo * 3600000 - i * 600000).toISOString(), gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: [w], winnerIds: [w.toLowerCase()], opponentNames: [l], isTeam: false, summary: w + " won 8-Ball" });
  }
  return JSON.stringify({
    players: ["Ann", "Bob"].map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 })), playerWins: { ann: 8, bob: 4 }, teamWins: {}, teamMvpWins: {}, gameHistory: games, gamesPlayedCount: 12,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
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
    async function device(state) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport({ width: 1280, height: 860 });
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, {
        [STATE]: state, "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": "0"
      });
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1500);
      return page;
    }
    const lbOpen = (page) => page.evaluate(() => { const v = document.getElementById("view-leaderboard-page"); return !!v && !v.classList.contains("hidden") && !!v.getClientRects().length; });

    // a night going on: the board, not the Leaderboard
    let pg = await device(board(0.2));
    const tonight = await lbOpen(pg);
    if (OUT) await pg.screenshot({ path: path.join(OUT, "lb-01-tonight.png") });
    check("12 games tonight, the Leaderboard last shown long ago: the app opens on the board (" + (tonight ? "Leaderboard" : "board") + ")", !tonight, tonight);
    await pg.browserContext().close();

    // last night's games only: the Leaderboard at launch, as before
    pg = await device(board(30));
    const lastNight = await lbOpen(pg);
    check("...the same games last night, none tonight: it opens on the Leaderboard at launch, as before", lastNight, lastNight);
    await pg.browserContext().close();

    // the comma against the rating in a list of names
    pg = await device(board(30));
    const gap = await pg.evaluate(() => {
      const row = document.createElement("div");
      row.className = "milestone-card";
      row.innerHTML = '<span class="value value-list">Ann<span class="rating-badge">400</span>, Bob<span class="rating-badge">400</span></span>';
      document.body.appendChild(row);
      const b = row.querySelector(".rating-badge");
      const r = getComputedStyle(b).marginRight;
      row.remove();
      return r;
    });
    check("“Ann 400, Bob 400”: no gap between the rating and the comma (margin-right " + gap + ")", gap === "0px", gap);
    await pg.browserContext().close();

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
