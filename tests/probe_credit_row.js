// A team card's "Who potted the winning ball - tap to change" and its names: on one line, or not shown (2026-12-20,
// the owner, of an iPad where the words took the first line with one name and the other names broke under them:
// "Note the bad alignment on the names of who has potted the last game, try your best to put them in one line when
// the screen is wide, if there is no room, just don't show that section by example on a phone").
// Teams of three and of two, on the full page (🔍 Show all) and on the board:
// - a wide screen: the words and every name side by side, on one line, inside the card;
// - the owner's iPad: the same wherever the row shows - smaller if that is what it takes - and never a name under
//   another; three names with no room for the words beside them: the names alone; no room for that: not shown;
// - a phone: no room - not shown, and nothing wider than the screen.
//   node tests/probe_credit_row.js [folder for screenshots]
const http = require("http");
const fs = require("fs");
const puppeteer = require("puppeteer-core");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5249, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const P = (id, name, team) => ({ id: id, name: name, playing: true, balls: 0, teamId: team });
const STATE = JSON.stringify({
  players: [P("p1", "Camron", "A"), P("p2", "Scoot", "A"), P("p3", "LoRee Kenagy", "A"), P("p4", "Bob Falche", "B"), P("p5", "Luc Martin", "B")],
  playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
  currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "teams", queueEnabled: false }, raceToWinsTarget: 7, rotation: { enabled: false, order: [], every: 1 }
});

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
    async function device(w, h) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport({ width: w, height: h, hasTouch: true, isMobile: w < 600, deviceScaleFactor: 2 });
      await page.goto(BASE + "manifest.json");
      await page.evaluate((state) => {
        localStorage.clear();
        const items = { "poolMasterCounter.state.v2": state, "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
          "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000) };
        Object.keys(items).forEach((k) => localStorage.setItem(k, items[k]));
      }, STATE);
      await page.goto(BASE + "play");
      await page.waitForSelector("#scoreboard .team-card");
      await sleep(900);
      return page;
    }
    // each team card's row: shown or not; when shown, where its words and names sit
    const rows = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .team-card")].map((card) => {
      const row = card.querySelector(".team-credit-row"), label = row.querySelector(".team-credit-label"), chips = [...row.querySelectorAll(".team-credit-chip")];
      const shown = row.getClientRects().length > 0, c = card.getBoundingClientRect(), r = row.getBoundingClientRect();
      const tops = chips.map((ch) => Math.round(ch.getBoundingClientRect().top)), mids = chips.map((ch) => { const b = ch.getBoundingClientRect(); return b.top + b.height / 2; });
      const lb = label.getBoundingClientRect(), line = parseFloat(getComputedStyle(label).lineHeight);
      return { team: card.dataset.teamId, names: chips.map((ch) => ch.childNodes[0].textContent || ch.textContent), shown, tight: row.classList.contains("is-tight"), bare: row.classList.contains("is-bare"), aria: row.getAttribute("aria-label"), crowded: row.classList.contains("is-crowded"),
        oneLine: shown && new Set(tops).size === 1, labelBeside: shown && lb.width > 0 && chips.length > 0 && lb.right <= chips[0].getBoundingClientRect().left + 1 && Math.abs(lb.top + lb.height / 2 - mids[0]) < 3,
        labelLines: shown ? Math.round(lb.height / line) : 0, inside: !shown || (Math.min(lb.width ? lb.left : r.left, r.left) >= c.left - 0.5 && Math.max(...chips.map((ch) => ch.getBoundingClientRect().right)) <= c.right + 0.5),
        chipH: shown ? Math.round(chips[0].getBoundingClientRect().height) : 0, chipFont: shown ? parseFloat(getComputedStyle(chips[0]).fontSize) : 0, labelFont: shown ? parseFloat(getComputedStyle(label).fontSize) : 0,
        cardW: Math.round(c.width), cardRight: Math.round(c.right), page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth };
    }));
    const good = (r) => r.oneLine && (r.bare ? r.tight && r.labelLines === 0 : r.labelBeside && r.labelLines <= (r.tight ? 3 : 2) && r.labelFont >= 14) && r.inside && r.chipH >= 36 && r.chipFont >= 14 && /^Who potted/.test(r.aria);
    const showAll = async (page) => { await page.evaluate(() => document.getElementById("btn-board-show-all").click()); await sleep(1700); };
    const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name) }); };

    // ---- a wide screen ----
    const wide = await device(1600, 1000);
    let b = await rows(wide);
    await shot(wide, "credit_wide_board.png");
    check("a wide screen, the board: both teams' rows shown - the words, then every name, on one line inside the card", b.length === 2 && b.every((r) => r.shown && good(r)), b);
    await showAll(wide);
    let f = await rows(wide);
    await shot(wide, "credit_wide_full.png");
    check("...the full page (🔍 Show all): the same", f.length === 2 && f.every((r) => r.shown && good(r)), f);
    check("...the three names of Team A side by side: Camron, Scoot, LoRee Kenagy", f[0].names.join("|") === "Camron|Scoot|LoRee Kenagy" && f[0].oneLine, f[0]);

    // ---- the owner's iPad (1000 x 750 in the screenshot) ----
    const pad = await device(1000, 750);
    b = await rows(pad);
    await shot(pad, "credit_ipad_board.png");
    check("the owner's iPad, the board: a row shows on one line (smaller if need be) or not at all - never a name under another, nothing past the card", b.every((r) => (r.shown ? good(r) : r.crowded) && r.inside), b);
    await showAll(pad);
    await pad.evaluate(() => document.getElementById("scoreboard").scrollIntoView({ block: "center", behavior: "instant" }));
    await sleep(200);
    f = await rows(pad);
    await shot(pad, "credit_ipad_full.png");
    check("...the full page: the same", f.every((r) => (r.shown ? good(r) : r.crowded) && r.inside), f);
    check("...Bob Falche & Luc Martin's row - two names - has the room for the words too, and shows them", f[1].shown && !f[1].bare && good(f[1]), f[1]);
    check("...Camron, Scoot & LoRee Kenagy's - three names - shows them side by side, small, without the words rather than not at all", f[0].shown && f[0].bare && good(f[0]), f[0]);

    // ---- a phone ----
    const phone = await device(390, 844);
    b = await rows(phone);
    await shot(phone, "credit_phone_board.png");
    check("a phone, the board: no room for the words and the names on one line - the rows aren't shown, nothing wider than the screen", b.every((r) => !r.shown && r.crowded && r.page <= r.screen), b);
    await showAll(phone);
    f = await rows(phone);
    check("...the full page: not shown either", f.every((r) => !r.shown && r.crowded && r.page <= r.screen), f);
    // (turned on its side there is more room: decided again)
    await phone.setViewport({ width: 844, height: 390, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await sleep(600);
    f = await rows(phone);
    check("...the phone on its side: decided again for the new width - on one line or not shown", f.every((r) => (r.shown ? good(r) : r.crowded) && r.inside), f);

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("crashed: " + (e && e.stack || e), false);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
