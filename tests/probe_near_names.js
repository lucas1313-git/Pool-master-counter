// 🔤 "Did you mean Big Ed?" when a name is typed over a card and in 👋 Welcome New Player too (2026-12-10, finishing A8 -
// the add boxes asked since 2026-12-09), js/app.js commitBoardName / advanceOnboarding → askNearName:
// - Ann and Bob at the table, "Big Ed" on Standby: "BigEd" typed over Bob's card asks "Did you mean Big Ed?" - Use: Big Ed
//   sits in for Bob, nobody new; "Big-Ed" over a card then a tap beside the question: the card as it was;
// - 👋 Welcome New Player, "Big-Ed": asked - "No, add “Big-Ed”" adds them as typed;
// - no page errors.
// Its own file server on 4800.   usage: node tests/probe_near_names.js
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4800, BASE = "http://localhost:" + PORT + "/";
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
    const st = JSON.parse(board(0.2));
    st.players.push({ id: "biged", name: "Big Ed", playing: false, balls: 0 });
    await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, {
      [STATE]: JSON.stringify(st), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
      "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
    });
    await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
    await sleep(1200);
    const look = () => page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "{}");
      return { cards: [...document.querySelectorAll("#scoreboard .player-panel.card-v2 .player-name-text")].map((n) => n.textContent.trim()), roster: (s.players || []).map((p) => p.name + (p.playing ? "*" : "")).sort() };
    });
    const question = () => page.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? { text: document.getElementById("confirm-modal-message").textContent, ok: document.getElementById("btn-confirm-modal-ok").textContent, extra: document.getElementById("btn-confirm-modal-extra").textContent } : null; });
    async function typeOverCard(i, text) {
      const handles = await page.$$("#scoreboard .player-panel.card-v2 .player-name-text");
      await handles[i].click();
      await sleep(300);
      await page.keyboard.type(text);
      await page.keyboard.press("Enter");
      await sleep(500);
    }

    const before = await look();
    await typeOverCard(1, "BigEd");
    const q1 = await question();
    check("“BigEd” typed over " + before.cards[1] + "'s card: “" + (q1 && q1.text) + "” [" + (q1 && q1.ok) + "] [" + (q1 && q1.extra) + "]", !!q1 && /Did you mean Big Ed\?/.test(q1.text) && /Big Ed/.test(q1.ok), q1);
    await page.click("#btn-confirm-modal-ok");
    await sleep(600);
    let b = await look();
    check("...Use Big Ed: Big Ed sits in (" + b.cards.join(", ") + ") - nobody new, no “BigEd” (" + b.roster.join(", ") + ")", b.cards.includes("Big Ed") && !b.roster.some((n) => /^BigEd/.test(n)) && b.roster.length === 3, b);

    // a tap beside the question: the card as it was
    const now = await look();
    await typeOverCard(0, "Big-Ed");
    const q2 = await question();
    await page.mouse.click(5, 5);
    await sleep(500);
    b = await look();
    check("“Big-Ed” over a card asked too (" + !!q2 + "); a tap beside: the card as it was (" + b.cards.join(", ") + ")", !!q2 && b.cards.join() === now.cards.join() && b.roster.length === 3, { q2, b, now });

    // 👋 Welcome New Player
    await page.evaluate(() => { location.hash = "#welcome"; });
    await sleep(600);
    await page.click("#btn-onboarding-go");
    await sleep(400);
    await page.type("#onboarding-name-input", "Big-Ed");
    await page.click("#btn-onboarding-go");
    await sleep(500);
    const q3 = await question();
    check("👋 Welcome New Player, “Big-Ed”: “" + (q3 && q3.text) + "”", !!q3 && /Did you mean Big Ed\?/.test(q3.text), q3);
    await page.click("#btn-confirm-modal-extra");
    await sleep(800);
    b = await look();
    check("...“No, add “Big-Ed””: added as typed (" + b.roster.join(", ") + ")", b.roster.some((n) => /^Big-Ed/.test(n)), b);

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
