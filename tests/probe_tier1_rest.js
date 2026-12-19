// The rest of the review's Tier 1 (2026-12-09): the first window closes with Escape or a tap beside it; the wizard's
// Standby seats the player (with Winner Stays and two at the table, the one seated last is first in line, said) and
// its summary says Winner Stays; a Winner Stays race won lists everyone who played by wins ("Cy 3 · Ann 1 · Bob 0 ·
// Dee 0"), "🏁 The race" (never "Tournament goal"), and no toast over the trophy - js/app.js closeFirstRun /
// wizardSeat / renderWizardSummary / raceFinalScore / showToast:
// Its own file server on 4795.   usage: node tests/probe_tier1_rest.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4795, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// four for Winner Stays, Ann and Bob at the table, Cy then Dee in line
function board(race) {
  return JSON.stringify({
    players: ["Ann", "Bob", "Cy", "Dee"].map((n, i) => ({ id: n.toLowerCase(), name: n, playing: i < 2, teamId: "A", balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    queue: ["cy", "dee"],
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: true }, raceToWinsTarget: race || 1, rotation: { enabled: false, order: [], every: 1 }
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
    async function device(viewport, items) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, items);
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1300);
      return page;
    }
    const USED = { "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1", "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000) };
    const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };
    const firstRunOpen = (page) => page.evaluate(() => !document.getElementById("first-run-overlay").classList.contains("hidden"));

    // 1. the first window
    let pg = await device({ width: 820, height: 1180, isMobile: true, hasTouch: true }, { "poolMasterCounter.migratedFromRepo.v1": "1" });
    const opened = await firstRunOpen(pg);
    await pg.keyboard.press("Escape");
    await sleep(400);
    check("a new device: the first window is up (" + opened + "); Escape closes it", opened && !(await firstRunOpen(pg)), { opened, now: await firstRunOpen(pg) });
    await pg.browserContext().close();
    pg = await device({ width: 820, height: 1180, isMobile: true, hasTouch: true }, { "poolMasterCounter.migratedFromRepo.v1": "1" });
    await pg.touchscreen.tap(10, 10);
    await sleep(400);
    check("...a tap beside it closes it too", !(await firstRunOpen(pg)), await firstRunOpen(pg));
    await pg.browserContext().close();

    // 2. the wizard: Standby seats, the summary says Winner Stays
    pg = await device({ width: 820, height: 1180, isMobile: true, hasTouch: true }, Object.assign({ [STATE]: board(1) }, USED));
    await pg.evaluate(() => document.getElementById("btn-open-wizard").click());
    await sleep(500);
    // (to the step with the Standby / Playing list)
    for (let i = 0; i < 5; i++) {
      const on3 = await pg.evaluate(() => !document.getElementById("wizard-step-3").classList.contains("hidden"));
      if (on3) break;
      await pg.evaluate(() => document.getElementById("wizard-btn-next").click());
      await sleep(350);
    }
    const rows = () => pg.evaluate(() => [...document.querySelectorAll("#wizard-step-3 .roster-row")].map((r) => r.querySelector(".roster-name").textContent.trim().replace(/\s+\d+$/, "") + ":" + r.querySelector(".btn-playing").textContent.trim()));
    const before = await rows();
    const size = await pg.evaluate(() => { const b = document.querySelector("#wizard-step-3 .btn-playing"); const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    await pg.evaluate(() => [...document.querySelectorAll("#wizard-step-3 .roster-row")].find((r) => /Cy/.test(r.querySelector(".roster-name").textContent)).querySelector(".btn-playing").click());
    await sleep(500);
    const after = await rows();
    const said = await pg.evaluate(() => (document.getElementById("page-toast") || {}).textContent || "");
    // (since 2026-12-09's signed-in night test - C3 - step 3 is a draft: the board changes at 🎱 Start Game; the
    // summary below says Bob is next - see probe_table_ui)
    const q = await pg.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); return s.players.filter((p) => p.playing).map((p) => p.name); }, STATE);
    await shot(pg, "t1-01-wizard-seat");
    check("the wizard (Winner Stays, Ann and Bob seated): Cy's Standby tapped - Cy plays, Bob first in line, “" + said.trim() + "” - " + after.join(", ") + " (the board, till Start: " + q.join(", ") + ")",
      after.some((r) => /^Cy.*:Playing$/.test(r)) && after.some((r) => /^Bob.*:Standby$/.test(r)) && q.join(",") === "Ann,Bob" && /Cy plays; Bob is first in line/.test(said), { before, after, q, said });
    check("...its buttons a finger's size: " + size.join("x"), size[0] >= 100 && size[1] >= 44, size);
    for (let i = 0; i < 5; i++) {
      const on5 = await pg.evaluate(() => !document.getElementById("wizard-step-5").classList.contains("hidden"));
      if (on5) break;
      await pg.evaluate(() => document.getElementById("wizard-btn-next").click());
      await sleep(350);
    }
    const summary = await pg.evaluate(() => document.getElementById("wizard-summary").innerText.replace(/\s+/g, " "));
    check("...the summary says Winner Stays: “" + summary.slice(0, 160) + "”", /Winner Stays\s*On - next up: Bob/.test(summary), summary);
    await pg.browserContext().close();

    // 3. a Winner Stays race to 3 won: everyone who played, by wins
    pg = await device({ width: 1440, height: 900 }, Object.assign({ [STATE]: board(3) }, USED));
    await pg.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
    await sleep(400);
    const win = async (name) => {
      const at = await pg.evaluate((name) => {
        const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => c.querySelector(".player-name").textContent.indexOf(name) !== -1);
        if (!card) return null;
        const r = card.querySelector(".card-plus-zone .btn-ball.plus").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, name);
      if (!at) return false;
      await pg.mouse.click(at.x, at.y);
      await sleep(1800); // (one rack at a time: 1.5 s)
      await pg.evaluate(() => { const x = document.querySelector("#win-banner .win-banner-close"); if (x) x.click(); });
      return true;
    };
    // Ann beats Bob; Cy beats Ann; Cy beats Dee; Cy beats Bob - the race to 3 is Cy's
    const order = [];
    for (const name of ["Ann", "Cy", "Cy", "Cy"]) order.push(name + ":" + (await win(name)));
    await sleep(900);
    const trophy = await pg.evaluate(() => ({
      open: !document.getElementById("milestone-overlay").classList.contains("hidden"),
      score: document.getElementById("milestone-score").textContent.trim(),
      details: document.getElementById("milestone-details").textContent.replace(/\s+/g, " "),
      toast: [document.getElementById("page-toast"), document.getElementById("win-toast")].filter((t) => t && !t.classList.contains("hidden") && t.getClientRects().length).map((t) => t.textContent)
    }));
    await shot(pg, "t1-02-race-won");
    check("a Winner Stays race to 3 won by Cy (" + order.join(" ") + "): “" + trophy.score + "” - everyone who played, by wins", trophy.open && trophy.score === "Cy 3 · Ann 1 · Bob 0 · Dee 0", trophy);
    check("...“🏁 The race”, never “Tournament goal”; no toast over the trophy", /🏁 The race/.test(trophy.details) && !/Tournament goal/.test(trophy.details) && trophy.toast.length === 0, trophy);
    await pg.browserContext().close();

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
