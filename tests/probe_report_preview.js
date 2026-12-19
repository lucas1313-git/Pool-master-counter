// 👁 Publish Daily Report › Preview of the message (2026-12-09, the owner: "In the daily record section, I would like
// to be able to preview the message while I'll select compact table or detailed. Give me a little preview window on
// that section that appears. Actually, what will be the message depending on my selection"), js/app.js
// renderDayReportPreview: three racks played (Ann 2, Bob 1), the panel opened -
// - Table: 📋 Copy shows the grid (+----+ | Player | W | L |) in fixed-width letters; 📧 Email · 📱 Text · 📤 Share
//   shows the plain list ("Ann — 2W-1L"), as a message, with the note saying why;
// - Compact: its own short heading and the grid; the same plain list for Email / Text / Share;
// - Detailed: one message for all (PLAYERS TODAY, • Ann — 2 wins), no choice shown;
// - a note typed above is in the preview once saved; the format chosen is the one previewed after a reload;
// - a phone (390px): the window no wider than the panel; no page errors.
// Its own file server on 5241.   usage: node tests/probe_report_preview.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5241, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setBypassServiceWorker(true);
    await page.setViewport({ width: 1180, height: 900 });
    await page.goto(BASE + "manifest.json");
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({
        players: ["Ann", "Bob"].map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
        currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 }
      }));
      ["onboardingSeen", "boardTipsSeen", "migratedFromRepo"].forEach((k) => localStorage.setItem("poolMasterCounter." + k + ".v1", "1"));
      localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
    });
    const open = async () => {
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1200);
    };
    const showPanel = async () => {
      await page.evaluate(() => { if (document.getElementById("app").classList.contains("focus-mode")) document.getElementById("btn-board-show-all").click(); });
      await sleep(500);
      await page.evaluate(() => { if (document.getElementById("day-notes-panel").classList.contains("collapsed")) document.getElementById("btn-toggle-day-notes-panel").click(); });
      await sleep(600);
    };
    await open();
    for (const n of ["Ann", "Ann", "Bob"]) {
      await page.evaluate((n) => { const c = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((x) => x.querySelector(".player-name").textContent.includes(n)); c.querySelector(".card-plus-zone .btn-ball.plus").click(); }, n);
      await sleep(700);
      await page.evaluate(() => document.querySelectorAll("#milestone-overlay:not(.hidden) #btn-milestone-close").forEach((x) => x.click()));
    }
    await showPanel();
    const read = () => page.evaluate(() => {
      const pre = document.getElementById("day-report-preview-text"), box = document.getElementById("day-report-preview");
      return { shown: box.getClientRects().length > 0, tabs: document.getElementById("day-report-preview-tabs").getClientRects().length > 0, note: document.getElementById("day-report-preview-note").textContent,
        text: pre.textContent, message: pre.classList.contains("is-message"), mono: /mono|Menlo|Consolas/i.test(getComputedStyle(pre).fontFamily),
        copyOn: document.getElementById("btn-day-report-preview-copy").getAttribute("aria-pressed"), sendOn: document.getElementById("btn-day-report-preview-send").getAttribute("aria-pressed") };
    });
    const pick = async (fmt) => { await page.select("#day-report-format-select", fmt); await sleep(300); };
    const tab = async (which) => { await page.click("#btn-day-report-preview-" + which); await sleep(300); };

    await pick("table");
    let r = await read();
    check("Table: the preview shows under Report format - 📋 Copy's grid (| Player | W | L |, Ann 2-1) in fixed-width letters, both choices offered", r.shown && r.tabs && r.copyOn === "true" && r.mono && !r.message && /\| Player +\| W +\| L/.test(r.text) && /\| Ann +\| 2 +\| 1/.test(r.text) && /Copy Report copies/.test(r.note), r);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await (await page.$("#day-report-preview")).screenshot({ path: path.join(OUT, "report_preview_table.png") }); }
    await tab("send");
    r = await read();
    check("...📧 Email · 📱 Text · 📤 Share: the plain list (“Ann — 2W-1L”), no grid, as a message - the note says why", r.sendOn === "true" && r.message && /Ann — 2W-1L/.test(r.text) && !/\+--/.test(r.text) && /don't line up in a message/.test(r.note), r);
    await pick("compact");
    r = await read();
    const sendCompact = r.text;
    await tab("copy");
    r = await read();
    check("Compact: 📋 Copy's short heading (“— Day Report”) and the grid; Email / Text / Share the plain list", /^🎱 \d{4}-\d\d-\d\d — Day Report/.test(r.text) && /\| Ann +\| 2 +\| 1/.test(r.text) && /Ann — 2W-1L/.test(sendCompact), { copy: r.text.slice(0, 200), send: sendCompact.slice(0, 200) });
    await pick("detailed");
    r = await read();
    check("Detailed: one message for all (PLAYERS TODAY, “• Ann — 2 wins, 1 loss”), no choice shown", !r.tabs && r.message && /PLAYERS TODAY/.test(r.text) && /• Ann — 2 wins, 1 loss/.test(r.text) && /Copy, Email, Text and Share all send/.test(r.note), r);
    if (OUT) await (await page.$("#day-report-preview")).screenshot({ path: path.join(OUT, "report_preview_detailed.png") });
    await page.type("#day-notes-textarea", "Ann was on fire");
    await sleep(900);
    check("a note typed above is in the preview once saved", (await read()).text.includes("Ann was on fire"));
    await open();
    await showPanel();
    r = await read();
    check("after a reload: Detailed still chosen and previewed, the note in it", (await page.$eval("#day-report-format-select", (e) => e.value)) === "detailed" && /PLAYERS TODAY/.test(r.text) && r.text.includes("Ann was on fire"), r.text.slice(0, 200));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await sleep(500);
    await pick("table");
    const fit = await page.evaluate(() => { const b = document.getElementById("day-report-preview").getBoundingClientRect(), p = document.getElementById("day-notes-panel-body").getBoundingClientRect(); return { box: Math.round(b.width), panel: Math.round(p.width), sideways: document.documentElement.scrollWidth > innerWidth }; });
    check("a phone (390px): the window no wider than the panel, the page doesn't scroll sideways (the table scrolls inside it)", fit.box <= fit.panel + 1 && !fit.sideways, fit);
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
