// The board fits the screen (2026-12-01, the user: "the screen is spilling out of the viewport in the
// score and the show all pages, please make it responsive"). At phone, iPad and laptop sizes, on the
// board and on 🔍 Show all, with a recorded night's buttons (⏹ Stop the race, 🎤, ⭐ Cue, 🎯 Auto cue -
// in ⚙️ Quick settings, opened), the camera's icon on the cards and the rotation's timeline:
// - nothing past the screen's right edge (no sideways scroll), ⚙️ Quick settings' drop-down too;
// - the top bar one row - ⚙️ Quick settings and the line - at iPad and laptop widths (2026-12-04);
// - on the board, two players or a phone's two rows of cards fit the screen's height (no scroll);
// - on each card the name, score and + stay inside it, the name above the score;
// - a tall card (iPad landscape, 2 players) keeps its 130+ px +;
// - no page errors.
// - 🔠 --text=large / --text=larger: the same at A+ / A++ (the text size - js/app.js setTextSize).
// Its own file server on 4351.
// usage: node tests/probe_board_fit.js [screenshot dir] [--text=large|larger]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4351, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv.slice(2).filter((a) => !/^--/.test(a))[0];
const TEXT = (process.argv.slice(2).filter((a) => /^--text=/.test(a))[0] || "").slice(7);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function board(o) {
  const names = ["Bob Falche", "Luc Martin", "Christopher Montgomery", "Ann Marie-Louise"];
  const players = names.map((nm, i) => ({ id: "p" + i, name: nm, playing: i < o.n, balls: 0 }));
  return JSON.stringify({
    players, playerWins: { p0: 3, p1: 2 }, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 5,
    cameraInputEnabled: !!o.cam, sameDeviceCameraSetUp: !!o.cam,
    // (three or four: Straight Pool, everyone at the table - 8-Ball would seat two)
    currentGame: { gameType: o.n > 2 ? "straight" : "8ball", target: o.n > 2 ? 100 : 1, unit: o.n > 2 ? "point" : "rack", mode: "individual" }, raceToWinsTarget: 5,
    rotation: o.rot ? { enabled: true, order: [{ gameType: "8ball" }, { gameType: "9ball" }, { gameType: "10ball" }], every: 1 } : { enabled: false, order: [], every: 1 }
  });
}
const SIZES = [[390, 844], [768, 1024], [820, 1180], [1024, 768], [1180, 820], [1280, 600], [1440, 900]];
const CASES = [{ n: 2 }, { n: 2, acts: true, cam: true }, { n: 2, acts: true, cam: true, rot: true }, { n: 3, acts: true, cam: true }, { n: 4, acts: true }];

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
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [], sideways = [], tall = [], spilled = [], oneLine = [];
  let bigPlus = null;
  for (const c of CASES) for (const [w, h] of SIZES) for (const mode of ["board", "all"]) {
    const tag = c.n + "p" + (c.acts ? " +actions" : "") + (c.cam ? " +camera" : "") + (c.rot ? " +rotation" : "") + " " + w + "x" + h + " " + mode;
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(tag + ": " + e.message));
    await page.setViewport({ width: w, height: h, hasTouch: w < 1000, isMobile: w < 1000 });
    await page.goto(BASE + "manifest.json");
    await page.evaluate((state, text) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
      localStorage.setItem("poolMasterCounter.state.v2", state);
      if (text) localStorage.setItem("poolMasterCounter.textSize.v1", text);
    }, board(c), TEXT);
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.getElementById("app").classList.contains("focus-mode"), { timeout: 10000 });
    await sleep(500);
    if (mode === "all") { await page.click("#btn-quick-settings"); await page.click("#btn-board-show-all"); await sleep(300); }
    // (a recorded night: the server's cue buttons and the race's stop - shown as the app shows them, kept
    // shown - in ⚙️ Quick settings, open)
    if (c.acts) {
      await page.addStyleTag({ content: "#btn-board-stop-race.hidden, #voice-command-group.hidden, #recorder-cue-group.hidden { display: flex !important; }" });
      await page.evaluate(() => ["btn-board-stop-race", "voice-command-group", "recorder-cue-group"].forEach((id) => document.getElementById(id).classList.remove("hidden")));
      if (mode === "board") await page.click("#btn-quick-settings");
    }
    await page.evaluate(() => { const b = document.getElementById("win-banner"); if (b) b.classList.add("hidden"); });
    await sleep(400);
    const r = await page.evaluate(() => {
      const W = innerWidth, out = [], inCard = [];
      document.querySelectorAll("body *").forEach((el) => {
        const b = el.getBoundingClientRect();
        if (!b.width || el.offsetParent === null || el.closest(".hidden") || getComputedStyle(el).visibility === "hidden") return;
        if (b.right > W + 1 || b.left < -1) out.push((el.id ? "#" + el.id : el.tagName.toLowerCase() + "." + el.className.toString().split(" ")[0]) + " " + Math.round(b.left) + "-" + Math.round(b.right));
      });
      document.querySelectorAll("#scoreboard .player-panel").forEach((card) => {
        const cb = card.getBoundingClientRect();
        card.querySelectorAll(".player-name, .stat-block, .card-plus-zone").forEach((el) => {
          const b = el.getBoundingClientRect();
          if (b.height && (b.bottom > cb.bottom + 1 || b.top < cb.top - 1)) inCard.push(el.className.split(" ")[0] + " " + Math.round(b.bottom - cb.bottom) + " px out");
        });
        const name = card.querySelector(".player-name"), score = card.querySelector(".stat-value");
        if (name && score && name.getBoundingClientRect().bottom > score.getBoundingClientRect().top + 2) inCard.push("the name over the score");
      });
      const ids = ["btn-quick-settings", "board-status"];
      const tops = ids.map((id) => document.getElementById(id)).filter((e) => e && e.getClientRects().length).map((e) => e.getBoundingClientRect().top);
      const plus = [...document.querySelectorAll("#scoreboard .card-plus-zone .btn-ball.plus")].map((p) => p.getBoundingClientRect().height);
      return { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, ih: innerHeight, out: out.slice(0, 4), inCard: [...new Set(inCard)].slice(0, 3),
        bar: document.getElementById("board-topbar").className, barTops: Math.max(...tops) - Math.min(...tops), barH: Math.round(document.getElementById("board-topbar").getBoundingClientRect().height), plus: plus.length ? Math.min(...plus) : 0 };
    });
    if (r.sw > w || r.out.length) sideways.push(tag + " " + r.out.join(", "));
    if (mode === "board" && r.sh > r.ih + 1) tall.push(tag + " " + r.sh + "/" + r.ih);
    if (mode === "board" && r.inCard.length) spilled.push(tag + " " + r.inCard.join(", "));
    // (2026-12-04: every button in ⚙️ Quick settings - the bar is it and the line, one row)
    if (w >= 768 && (r.barH > 80 || r.barTops > 30)) oneLine.push(tag + " " + r.barH + "px");
    if (c.n === 2 && !c.acts && w === 1180 && mode === "board") bigPlus = r.plus;
    if (OUT) await page.screenshot({ path: path.join(OUT, "fit_" + tag.replace(/[ +]+/g, "_") + ".png") });
    await page.close();
  }
  check("nothing past the screen's right edge - board and Show all, every size, ⚙️ Quick settings open with a recorded night's buttons too", !sideways.length, sideways);
  check("the top bar one row - ⚙️ Quick settings and the line - at iPad/laptop widths", !oneLine.length, oneLine);
  check("on the board: the cards fit the screen's height (two players, a phone's two rows) - no scroll", !tall.length, tall);
  check("each card's name, score and + inside it, the name above the score", !spilled.length, spilled);
  check("a tall card (iPad landscape, 2 players) keeps its 130+ px +", bigPlus >= 130, bigPlus);
  check("no page errors", !errors.length, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
