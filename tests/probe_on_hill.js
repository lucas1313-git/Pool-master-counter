// ⛰️🔥 "On the hill" - a ribbon on the card since the review of 2026-12-09, approved by the owner ("On the hill as
// a ribbon on the player's card, never as a stacked popup"; the popup, back by request on 2026-11-19, had opened under
// the rack's banner: "only 'up. 👀' showed"), at 1180x900:
// - a race to 3, Kim and Jo: Kim's first rack - no ribbon; his second (on the hill) - "🔥 On the hill" on his card
//   alone, no popup at all (not at 150 ms, not later), the banner not saying it again;
// - Jo on the hill too: both cards have it; a real tap on Kim's + scores - he wins the race (its screen);
// - the keypad: on the hill, "1" then "+" score - Kim wins the race;
// - ↩ Undo of the rack that put him there: the ribbon gone;
// - Celebrations Off: the same ribbon, no popup;
// - no page errors.
// Its own file server on 4327.
// usage: node tests/probe_on_hill.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = process.env.PMC_SITE || path.join(__dirname, "..");
const PORT = 4327, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2] || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 900 } });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const fresh = async (celebrations) => {
      await page.goto(BASE + "manifest.json");
      await page.evaluate((celebrations) => {
        localStorage.clear();
        ["onboardingSeen", "boardTipsSeen", "homeScreenTipSeen", "migratedFromRepo"].forEach((k) => localStorage.setItem("poolMasterCounter." + k + ".v1", "1"));
        localStorage.setItem("poolMasterCounter.celebrations.v1", celebrations);
        localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({ players: ["Kim", "Jo"].map((n, i) => ({ id: "p" + i, name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 3, rotation: { enabled: false, order: [], every: 1 } }));
      }, celebrations);
      await page.goto(BASE, { waitUntil: "networkidle2" });
      await sleep(1700); // (a finger's next rack waits 1.5 s - js/app.js RACK_COOLDOWN_MS)
    };
    const plus = (name) => page.evaluate((name) => {
      const b = [...document.querySelectorAll("#scoreboard .btn-ball.plus")].find((x) => x.getAttribute("aria-label").endsWith(" for " + name));
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, name);
    // a real tap (pointer events and all) on someone's +
    const tap = async (name) => {
      const p = await plus(name);
      await page.mouse.click(p.x, p.y);
    };
    const popup = () => page.evaluate(() => ({ up: !document.getElementById("onhill-overlay").classList.contains("hidden"), banner: (document.getElementById("win-banner") || {}).textContent || "",
      ribbons: [...document.querySelectorAll("#scoreboard .player-panel")].filter((c) => c.querySelector(".card-hill-ribbon")).map((c) => (c.querySelector(".player-name-text") || c.querySelector(".player-name")).textContent.trim() + ":" + c.querySelector(".card-hill-ribbon").textContent).join() }));

    // ---- Kim's first rack: nothing; his second: on the hill ----
    await fresh("on");
    await tap("Kim");
    await sleep(1700); // (a finger's next rack waits 1.5 s - js/app.js RACK_COOLDOWN_MS)
    const first = await popup();
    await tap("Kim");
    await sleep(150);
    const early = await popup();
    await sleep(1800);
    const hill = await popup();
    if (OUT) await page.screenshot({ path: path.join(OUT, "on_hill.png") });
    check("Kim's first rack: no ribbon; his second: \"🔥 On the hill\" on his card alone - no popup at 150 ms nor after, the banner not saying it",
      !first.ribbons && !first.up && !early.up && !hill.up && hill.ribbons === "Kim:🔥 On the hill" && !/on the hill/i.test(hill.banner), { first, early, hill });

    // ---- Jo on the hill too; a real tap on Kim's + ----
    await tap("Jo");
    await sleep(1700); // (a finger's next rack waits 1.5 s - js/app.js RACK_COOLDOWN_MS)
    await tap("Jo");
    await sleep(1700);
    const joHill = await popup();
    await tap("Kim");
    await sleep(1500);
    const milestone = await page.evaluate(() => ({ up: !document.getElementById("milestone-overlay").classList.contains("hidden"), head: document.getElementById("milestone-headline").textContent }));
    check("Jo on the hill too: both cards have the ribbon, no popup; a real tap on Kim's +: he wins the race (" + milestone.head + ")",
      joHill.ribbons === "Kim:🔥 On the hill,Jo:🔥 On the hill" && !joHill.up && milestone.up && /Kim/.test(milestone.head), { joHill, milestone });

    // ---- the keypad: "1" then "+" score ----
    await fresh("on");
    await tap("Kim");
    await sleep(1700); // (a finger's next rack waits 1.5 s - js/app.js RACK_COOLDOWN_MS)
    await tap("Kim");
    await sleep(1000);
    const kHill = await popup();
    await page.keyboard.press("1");
    await sleep(150);
    await page.keyboard.press("+");
    await sleep(1500);
    const kAfter = await page.evaluate(() => ({ up: !document.getElementById("onhill-overlay").classList.contains("hidden"), milestone: !document.getElementById("milestone-overlay").classList.contains("hidden"), head: document.getElementById("milestone-headline").textContent }));
    check("the keypad, Kim on the hill: \"1\" then \"+\" score - Kim wins the race (" + kAfter.head + ")", kHill.ribbons === "Kim:🔥 On the hill" && !kAfter.up && kAfter.milestone && /Kim/.test(kAfter.head), { kHill, kAfter });

    // ---- ↩ Undo: the ribbon goes with the rack ----
    await fresh("on");
    await tap("Jo");
    await sleep(1700); // (a finger's next rack waits 1.5 s - js/app.js RACK_COOLDOWN_MS)
    await tap("Jo");
    await sleep(1000);
    const wHill = await popup();
    await page.evaluate(() => document.getElementById("btn-win-banner-undo").click());
    await sleep(400);
    check("↩ Undo of Jo's second rack: his ribbon gone with it", wHill.ribbons === "Jo:🔥 On the hill" && !(await popup()).ribbons, { wHill, after: await popup() });

    // ---- Celebrations Off: the same ribbon ----
    await fresh("off");
    await tap("Kim");
    await sleep(1700); // (a finger's next rack waits 1.5 s - js/app.js RACK_COOLDOWN_MS)
    await tap("Kim");
    await sleep(1300);
    const off = await popup();
    check("Celebrations Off: the same ribbon, no popup", !off.up && off.ribbons === "Kim:🔥 On the hill", off);
  } finally {
    check("no page errors", errors.length === 0, errors);
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack)); process.exit(1); });
