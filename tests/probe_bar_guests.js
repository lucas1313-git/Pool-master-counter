// 🕐 Tonight's guests on the 🍺 bar board (2026-12-09, the owner: "when I add a new player, they should be added
// temporarly until I play or someone already in the club played them 3 times. the temporary state would delete
// players when the session is over"), js/app.js barGuests / barGuestsCheck - on a phone (390x844, touch), No Club:
// - a name new here typed on a card (Zed): a guest - "🕐 Guest · 0/3 games" on the card, kept in barGuests.v1; a name the device knows
//   (Ann, Bob) never is;
// - each game against a regular counts: "🕐 Guest · 1/3 games", "… 2/3 games"; the third: "Zed has played 3 games against regulars…", the tag
//   and the guest gone, Zed staying a player;
// - a guest from an earlier night (Yan, not at the table): at the next start gone to the Graveyard, said ("Tonight's
//   guests are gone: Yan…"); one still at the table (Xi) stays a guest until they sit down;
// - the usual board shows no tag; no page errors.
// Its own file server on 5234.   usage: node tests/probe_bar_guests.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5234, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));


const GUESTS = "poolMasterCounter.barGuests.v1", GRAVE = "poolMasterCounter.graveyardPlayers.v1";
function board(players, history) {
  return JSON.stringify({
    players: players.map((p) => Object.assign({ id: p.name.toLowerCase(), balls: 0 }, p)), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: history || [], gamesPlayedCount: (history || []).length,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 }
  });
}
// a finished game, as the app keeps it (the newest first in the history)
function game(winner, loser, minutesAgo) {
  return { ts: new Date(Date.now() - minutesAgo * 60000).toISOString(), gameType: "8ball", winnerNames: [winner], opponentNames: [loser], isTeam: false };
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
    async function device(items) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport(PHONE);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000), "poolMasterCounter.barMode.v1": "1"
      }, items));
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1200);
      return page;
    }
    const guests = (page) => page.evaluate((k) => Object.keys(JSON.parse(localStorage.getItem(k) || "{}")), GUESTS);
    const tags = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].map((c) => (c.querySelector(".player-name-text") || c.querySelector(".player-name")).textContent.trim() + ":" + ((c.querySelector(".bar-guest-tag") || {}).textContent || "")));
    const toast = (page) => page.evaluate(() => [...document.querySelectorAll(".toast, #toast, .action-toast, [class*=toast]")].filter((t) => t.getClientRects().length).map((t) => t.textContent.trim()).join(" | "));
    const calm = async (page) => { await page.evaluate(() => document.querySelectorAll("#milestone-overlay:not(.hidden) #btn-milestone-close, #win-banner:not(.hidden) .win-banner-close, #confirm-modal-overlay:not(.hidden) #btn-confirm-modal-cancel").forEach((b) => b.click())); await sleep(500); };
    async function holdPlus(page, name) {
      const at = await page.evaluate((name) => {
        const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => c.querySelector(".player-name").textContent.indexOf(name) !== -1);
        const r = card.querySelector(".card-plus-zone .btn-ball.plus").getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, name);
      await page.touchscreen.touchStart(at.x, at.y);
      await sleep(750);
      await page.touchscreen.touchEnd();
      await sleep(900);
      await calm(page);
    }

    // ---- a new name on the bar board: a guest of the night ----
    const ph = await device({ "poolMasterCounter.state.v2": board([{ name: "Ann", playing: true }, { name: "Bob", playing: true }], [game("Ann", "Bob", 90)]) });
    check("(the 🍺 bar board, Ann v Bob - both played before: regulars)", await ph.evaluate(() => document.body.classList.contains("bar-mode")));
    check("...no guest yet, no tag", (await guests(ph)).length === 0 && (await tags(ph)).join() === "Ann:,Bob:", await tags(ph));
    await ph.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Bob/.test(c.querySelector(".player-name").textContent)).querySelector(".player-name-text").click());
    await sleep(300);
    await ph.keyboard.type("Zed");
    await ph.keyboard.press("Enter");
    // (Bob has games: asked since 2026-12-09 - ⇄ Zed sits in first, a name nothing like Bob's; Enter takes it)
    await sleep(500);
    const asked = await ph.evaluate(() => ({ open: !document.getElementById("confirm-modal-overlay").classList.contains("hidden"), ok: document.getElementById("btn-confirm-modal-ok").textContent }));
    check("(“Zed” over Bob, who has games: asked, “⇄ Zed sits in” first)", asked.open && asked.ok === "⇄ Zed sits in", asked);
    await ph.keyboard.press("Enter");
    await sleep(800);
    check("🕐 “Zed” typed over Bob (a name new here): a guest - “🕐 Guest · 0/3 games” on his card, in barGuests", (await guests(ph)).join() === "zed" && (await tags(ph)).join() === "Ann:,Zed:🕐 Guest · 0/3 games", { guests: await guests(ph), tags: await tags(ph) });
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await ph.screenshot({ path: path.join(OUT, "bar_guest.png") }); }
    await holdPlus(ph, "Ann");
    check("...a game against Ann (a regular): “🕐 Guest · 1/3 games”", (await tags(ph)).join() === "Ann:,Zed:🕐 Guest · 1/3 games", await tags(ph));
    await holdPlus(ph, "Zed");
    check("...won by Zed, still against a regular: “🕐 Guest · 2/3 games”", (await tags(ph)).join() === "Ann:,Zed:🕐 Guest · 2/3 games", await tags(ph));
    await holdPlus(ph, "Ann");
    await sleep(300);
    const said = await toast(ph);
    check("...the third: “Zed has played 3 games against regulars: on the Club's list now.” - no guest, no tag, Zed still on the board",
      /Zed has played 3 games against regulars/.test(said) && (await guests(ph)).length === 0 && (await tags(ph)).join() === "Ann:,Zed:", { said, guests: await guests(ph), tags: await tags(ph) });
    await ph.evaluate(() => document.getElementById("btn-bar-exit").click());
    await sleep(500);
    check("the usual board: no guest tag shown", await ph.evaluate(() => [...document.querySelectorAll(".bar-guest-tag")].filter((t) => t.getClientRects().length).length === 0));

    // ---- the night over: a guest not at the table, gone; one at the table, kept until they sit down ----
    const lastNight = new Date(Date.now() - 2 * 86400000).toISOString();
    const old = await device({
      "poolMasterCounter.state.v2": board([{ name: "Ann", playing: true }, { name: "Xi", playing: true }, { name: "Yan", playing: false }], [game("Ann", "Yan", 2 * 1440 + 30), game("Ann", "Bob", 3 * 1440)]),
      [GUESTS]: JSON.stringify({ yan: { name: "Yan", day: "2026-12-01", at: lastNight }, xi: { name: "Xi", day: "2026-12-01", at: lastNight } })
    });
    await sleep(400);
    const oldSaid = await toast(old);
    const after = await old.evaluate((g, gr, st) => ({ guests: Object.keys(JSON.parse(localStorage.getItem(g) || "{}")), grave: Object.keys(JSON.parse(localStorage.getItem(gr) || "{}")), players: JSON.parse(localStorage.getItem(st)).players.map((p) => p.name) }), GUESTS, GRAVE, "poolMasterCounter.state.v2");
    check("🌙 the next start: last night's guest Yan (not at the table) gone - to the Graveyard, off the players, said “Tonight's guests are gone: Yan…”",
      /Tonight's guests are gone: Yan/.test(oldSaid) && after.grave.includes("Yan") && !after.players.includes("Yan"), { oldSaid, after });
    check("...Xi, still at the table, stays a guest until he sits down", after.guests.join() === "xi" && after.players.includes("Xi"), after);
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
