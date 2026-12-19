// 🔙 An address for every place, and the browser's Back / Forward (2026-12-06, the user: "also add a url
// tag for all the different sections of the app, so we can use the back button to go where we were
// before using browser history"):
// - a new visit has no # and its entry is the board's; the address bar's path and query never change
//   (the app served at a sub-path, /sub/index.html?table=2);
// - board → 🏆 Leaderboard (#leaderboard) → a player (#player/Luc): Back = the Leaderboard, Back again =
//   the board; Forward and Forward again come back; the page's own ← walks the same history (no entry
//   left behind: the board is entry 0 again);
// - ⚙️ Quick settings (#quick-settings) → ☰ Menu (#menu, the same step) → 📊 Stats (#menu/stats) →
//   ‹ Menu → Back closes it; × closes it with no entry left; Forward opens it again; Escape;
//   ☰ Menu › Stats › Leaderboard: Back goes to the board, not into the menu;
// - 👥 Players (#players) closed by Back; 🔍 Show all (#settings) → ☰ Menu › 🧩 Features
//   (#settings/features) → Back = #settings → Back = the board; 🎱 Back to the board leaves nothing behind;
// - addresses opened: #leaderboard (Back: the board, a reload stays there and Back still goes to the
//   board), #player/José Luis, #settings/features, #menu/stats, #players; an unknown #, a player nobody
//   knows and a page switched off in 🧩 Features open the board, the # gone; an address typed in;
// - 📊 usage tracking only ever gets a screen's name ("player", never whose page);
// - no page errors.
// Its own file server on 4771.
// usage: node tests/probe_back_button.js
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4771, BASE = "http://localhost:" + PORT + "/";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = ["Luc", "Kim", "José Luis"];

// a player's address: "#player/<code>" - the app's navPlayerCode (FNV-1a of the cleaned, lower-case name), never the name
const PCODE = (name) => { const key = name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase(); let h = 2166136261; for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return "#player/p" + h.toString(36); };
(async () => {
  if (/:(4173|4174)\//.test(BASE)) { console.log("FAIL never the real server"); process.exit(1); }
  const site = http.createServer((req, res) => {
    // (the app at a sub-path too: /sub/... is the repo, as the website's /play is)
    let p = decodeURIComponent(new URL(req.url, BASE).pathname).replace(/^\/sub\//, "/");
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewport({ width: 1280, height: 820 });
  // 📊 every screen name usage tracking is given, from the first one, on every visit
  const allScreens = [];
  await page.exposeFunction("__toldScreen", (name) => { allScreens.push(name); });
  await page.evaluateOnNewDocument(() => {
    window.__screens = [];
    let real;
    Object.defineProperty(window, "PMCAnalytics", {
      configurable: true,
      get() { return real; },
      set(v) {
        real = v;
        const screen = v.screen;
        v.screen = function (name) { window.__screens.push(String(name)); window.__toldScreen(String(name)); return screen.apply(this, arguments); };
      }
    });
  });
  await page.goto(BASE + "manifest.json");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
    localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
    localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
    localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({
      players: [{ id: "l", name: "Luc", playing: true, balls: 0 }, { id: "k", name: "Kim", playing: true, balls: 0 }, { id: "j", name: "José Luis", playing: false, balls: 0 }],
      playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
      currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 15, rotation: { enabled: false, order: [], every: 1 }
    }));
  });
  const boot = async (url) => {
    await page.goto(url, { waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.getElementById("app").classList.contains("focus-mode") || document.getElementById("app").classList.contains("hidden") || !document.getElementById("app").classList.contains("focus-mode"), { timeout: 10000 });
    await sleep(900);
  };
  const now = () => page.evaluate(() => {
    const app = document.getElementById("app");
    return {
      hash: location.hash, where: location.pathname + location.search, idx: history.state && history.state.idx, place: history.state && history.state.place,
      board: !app.classList.contains("hidden") && app.classList.contains("focus-mode"), full: !app.classList.contains("hidden") && !app.classList.contains("focus-mode"),
      pages: [...document.querySelectorAll('[id^="view-"][id$="-page"]')].filter((v) => !v.classList.contains("hidden")).map((v) => v.id.replace(/^view-|-page$/g, "")),
      sheets: [...document.querySelectorAll('[id$="-overlay"]')].filter((o) => !o.classList.contains("hidden")).map((o) => o.id.replace(/-overlay$/, "")),
      quick: !document.getElementById("quick-settings-panel").classList.contains("hidden"),
      menuTitle: document.getElementById("board-menu-title").textContent.trim(),
      player: document.getElementById("player-page-name").textContent,
      features: !document.getElementById("features-panel").classList.contains("collapsed")
    };
  });
  const click = async (sel) => { await page.evaluate((sel) => document.querySelector(sel).click(), sel); await sleep(350); };
  const menuPick = async (key) => { await page.evaluate((key) => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((b) => b.dataset.menuKey === key).click(), key); await sleep(400); };
  const back = async () => { await page.evaluate(() => history.back()); await sleep(450); };
  const forward = async () => { await page.evaluate(() => history.forward()); await sleep(450); };

  // ---- a new visit ----
  await boot(BASE);
  let s = await now();
  check("a new visit: no #, entry 0 the board's (" + JSON.stringify({ hash: s.hash, idx: s.idx, place: s.place }) + ")", s.hash === "" && s.idx === 0 && s.place === "" && s.board && !s.pages.length, s);
  // (games for the Leaderboard: Luc 1, Kim 9)
  const plus = async (name) => { await page.evaluate((name) => [...document.querySelectorAll("#scoreboard .btn-ball.plus")].find((b) => new RegExp("\\b" + name + "\\b").test(b.getAttribute("aria-label"))).click(), name); await sleep(650); };
  await plus("Luc");
  for (let i = 0; i < 9; i++) await plus("Kim");
  await page.evaluate(() => { const x = document.querySelector("#win-banner .win-banner-close"); if (x) x.click(); });
  await sleep(400);
  s = await now();
  check("scoring on the board writes nothing in the history (" + JSON.stringify({ hash: s.hash, idx: s.idx }) + ")", s.hash === "" && s.idx === 0 && s.board, s);

  // ---- board → Leaderboard → a player → Back → Back → Forward → Forward ----
  const len0 = await page.evaluate(() => history.length);
  await click("#btn-open-leaderboard");
  s = await now();
  check("🏆 Leaderboard: #leaderboard, a new entry (1)", s.hash === "#leaderboard" && s.idx === 1 && s.pages.join() === "leaderboard" && (await page.evaluate(() => history.length)) === len0 + 1, s);
  await page.evaluate(() => [...document.querySelectorAll("#leaderboard-list .leaderboard-name-btn")].find((b) => /Luc/.test(b.textContent)).click());
  await sleep(400);
  s = await now();
  check("a player from the Leaderboard: #player/<code> (never the name), entry 2", s.hash === PCODE("Luc") && s.idx === 2 && s.pages.join() === "player" && /Luc/.test(s.player), s);
  await back();
  s = await now();
  check("Back: the Leaderboard (#leaderboard, entry 1)", s.hash === "#leaderboard" && s.idx === 1 && s.pages.join() === "leaderboard", s);
  await back();
  s = await now();
  check("Back again: the board (no #, entry 0)", s.hash === "" && s.idx === 0 && s.board && !s.pages.length, s);
  await forward();
  s = await now();
  check("Forward: the Leaderboard", s.hash === "#leaderboard" && s.pages.join() === "leaderboard", s);
  await forward();
  s = await now();
  check("Forward again: Luc's page", s.hash === PCODE("Luc") && s.pages.join() === "player" && /Luc/.test(s.player), s);
  // the page's own ←: the same history
  await click("#btn-player-page-back");
  await sleep(150);
  s = await now();
  check("the player page's ←: the Leaderboard, entry 1 (the browser's Back)", s.hash === "#leaderboard" && s.idx === 1 && s.pages.join() === "leaderboard", s);
  // (the switcher: another player is another step)
  await page.evaluate(() => [...document.querySelectorAll("#leaderboard-list .leaderboard-name-btn")].find((b) => /Kim/.test(b.textContent)).click());
  await sleep(400);
  await page.select("#player-page-switcher", "Luc");
  await sleep(400);
  s = await now();
  check("Kim's page, then Luc's from the switcher: Luc's code, entry 3", s.hash === PCODE("Luc") && s.idx === 3 && /Luc/.test(s.player), s);
  await back();
  s = await now();
  check("Back: Kim's page", s.hash === PCODE("Kim") && s.idx === 2 && /Kim/.test(s.player), s);
  await click("#btn-player-page-back");
  await sleep(150);
  await click("#btn-leaderboard-back");
  await sleep(150);
  s = await now();
  check("← and ← again: the board, entry 0 - nothing left behind", s.hash === "" && s.idx === 0 && s.board && !s.pages.length, s);

  // ---- ⚙️ Quick settings → ☰ Menu → 📊 Stats → ‹ Menu → Back ----
  await click("#btn-quick-settings");
  s = await now();
  check("⚙️ Quick settings: #quick-settings, entry 1", s.hash === "#quick-settings" && s.idx === 1 && s.quick, s);
  await click("#btn-board-menu");
  s = await now();
  check("☰ Menu from it: #menu, still entry 1 (the drop-down closed)", s.hash === "#menu" && s.idx === 1 && s.sheets.join() === "board-menu" && !s.quick, s);
  await menuPick("menu.stats");
  s = await now();
  check("📊 Stats: #menu/stats, entry 2", s.hash === "#menu/stats" && s.idx === 2 && /Stats/.test(s.menuTitle), s);
  await click("#btn-board-menu-back");
  s = await now();
  check("‹ Menu: #menu, entry 1", s.hash === "#menu" && s.idx === 1 && s.sheets.join() === "board-menu" && s.menuTitle === "Menu", s);
  await back();
  s = await now();
  check("Back: the menu closed, the board (entry 0)", s.hash === "" && s.idx === 0 && !s.sheets.length && s.board, s);
  // × and Forward
  await click("#btn-quick-settings");
  await click("#btn-board-menu");
  await click("#btn-board-menu-close");
  s = await now();
  check("☰ Menu closed with ×: the board, entry 0 - no entry left behind", s.hash === "" && s.idx === 0 && !s.sheets.length, s);
  await forward();
  s = await now();
  check("Forward: ☰ Menu open again (#menu)", s.hash === "#menu" && s.sheets.join() === "board-menu", s);
  await page.keyboard.press("Escape");
  await sleep(450);
  s = await now();
  check("Escape: closed, entry 0", s.hash === "" && s.idx === 0 && !s.sheets.length, s);
  // ☰ Menu › Stats › Leaderboard: Back = the board
  await click("#btn-quick-settings");
  await click("#btn-board-menu");
  await menuPick("menu.stats");
  await menuPick("menu.leaderboard");
  await sleep(300);
  s = await now();
  check("☰ Menu › Stats › Leaderboard: #leaderboard at entry 1 (the menu's entries gone)", s.hash === "#leaderboard" && s.idx === 1 && s.pages.join() === "leaderboard" && !s.sheets.length, s);
  await back();
  s = await now();
  check("Back: the board, not the menu", s.hash === "" && s.idx === 0 && s.board && !s.sheets.length, s);

  // ---- 👥 Players closed by Back ----
  await click("#btn-quick-settings");
  await click("#btn-board-players");
  await sleep(200);
  s = await now();
  check("👥 Players: #players, entry 1", s.hash === "#players" && s.idx === 1 && s.sheets.join() === "players-sheet", s);
  await back();
  s = await now();
  check("Back closes 👥 Players", s.hash === "" && s.idx === 0 && !s.sheets.length && s.board, s);

  // ---- 🔍 Show all → 🧩 Features → Back → Back; 🎱 Back to the board ----
  await click("#btn-board-show-all");
  s = await now();
  check("🔍 Show all: #settings, entry 1", s.hash === "#settings" && s.idx === 1 && s.full, s);
  await click("#btn-quick-settings");
  await click("#btn-board-menu");
  await menuPick("menu.features");
  await sleep(400);
  s = await now();
  check("☰ Menu › 🧩 Features: #settings/features, entry 2, the panel open", s.hash === "#settings/features" && s.idx === 2 && s.full && s.features && !s.sheets.length, s);
  await back();
  s = await now();
  check("Back: #settings (the full page), entry 1", s.hash === "#settings" && s.idx === 1 && s.full, s);
  await back();
  s = await now();
  check("Back: the board", s.hash === "" && s.idx === 0 && s.board, s);
  await forward();
  await forward();
  s = await now();
  check("Forward, Forward: #settings/features again", s.hash === "#settings/features" && s.idx === 2 && s.full && s.features, s);
  await click("#btn-back-to-board");
  await sleep(300);
  s = await now();
  check("🎱 Back to the board: the board, entry 0 - nothing left behind", s.hash === "" && s.idx === 0 && s.board, s);
  // (the panel folded again by its own toggle: back to #settings)
  await click("#btn-board-show-all");
  await click("#btn-quick-settings");
  await click("#btn-board-menu");
  await menuPick("menu.features");
  await sleep(300);
  await click("#btn-toggle-features-panel");
  s = await now();
  check("🧩 Features folded by its toggle: #settings (entry 1)", s.hash === "#settings" && s.idx === 1 && s.full && !s.features, s);
  await click("#btn-back-to-board");

  // ---- the scroll: where it was left, and no jump after a closed sheet's step back ----
  await click("#btn-board-show-all");
  await page.evaluate(() => window.scrollTo(0, 700));
  await sleep(200);
  const y0 = await page.evaluate(() => window.pageYOffset);
  await click("#btn-open-leaderboard");
  const yLb = await page.evaluate(() => window.pageYOffset);
  await back();
  let y = await page.evaluate(() => window.pageYOffset);
  check("the full page scrolled down (" + y0 + "), 🏆 Leaderboard (at " + yLb + "), Back: the full page at " + y, y0 > 300 && yLb === 0 && Math.abs(y - y0) < 5 && (await now()).full, { y0, yLb, y });
  await click("#btn-quick-settings");
  await click("#btn-board-menu");
  await menuPick("menu.backup");
  await sleep(1200);
  const panelTop = await page.evaluate(() => document.getElementById("backup-panel").getBoundingClientRect().top);
  s = await now();
  check("☰ Menu › 💾 Backup from there: #settings/backup, the panel at the top of the screen (" + Math.round(panelTop) + "px) - no jump back", s.hash === "#settings/backup" && Math.abs(panelTop) < 80, { panelTop, s });
  await click("#btn-back-to-board");

  // ---- the History page's ← (to the Leaderboard) ----
  await click("#btn-open-leaderboard");
  await click("#btn-leaderboard-history");
  s = await now();
  check("📈 History from the Leaderboard: #history, entry 2", s.hash === "#history" && s.idx === 2 && s.pages.join() === "history", s);
  await click("#btn-history-back");
  await sleep(150);
  s = await now();
  check("its ←: the Leaderboard, entry 1", s.hash === "#leaderboard" && s.idx === 1 && s.pages.join() === "leaderboard", s);
  await back();

  // ---- a sheet over a page, a sheet over a sheet ----
  await click("#btn-open-leaderboard");
  await click("#btn-leaderboard-history");
  await click("#btn-history-back");
  await sleep(150);
  await page.evaluate(() => [...document.querySelectorAll("#leaderboard-list .leaderboard-name-btn")].find((b) => /Luc/.test(b.textContent)).click());
  await sleep(350);
  await click("#btn-open-help-player-page");
  s = await now();
  check("❓ Help on Luc's page: #help, entry 3, the page under it", s.hash === "#help" && s.idx === 3 && s.sheets.join() === "help" && s.pages.join() === "player", s);
  await back();
  s = await now();
  check("Back: Help closed, Luc's page", s.hash === PCODE("Luc") && s.idx === 2 && !s.sheets.length && s.pages.join() === "player", s);
  await click("#btn-player-page-back");
  await sleep(100);
  await click("#btn-leaderboard-back");
  await sleep(100);
  await click("#btn-open-wizard");
  await click("#btn-open-help-wizard");
  s = await now();
  check("🧙 the wizard, then ❓ Help over it: #help, entry 2", s.hash === "#help" && s.idx === 2 && s.sheets.sort().join() === "help,wizard", s);
  await click("#btn-help-close");
  s = await now();
  check("Help's ×: the wizard (#wizard, entry 1)", s.hash === "#wizard" && s.idx === 1 && s.sheets.join() === "wizard", s);
  await back();
  s = await now();
  check("Back closes the wizard: the board", s.hash === "" && s.idx === 0 && !s.sheets.length && s.board, s);
  await click("#btn-quick-game");
  s = await now();
  check("▶️ New game: #new-game", s.hash === "#new-game" && s.sheets.join() === "quick-game", s);
  await back();
  s = await now();
  check("Back closes it", s.hash === "" && s.idx === 0 && !s.sheets.length, s);

  // ---- an address typed in ----
  await page.evaluate(() => { location.hash = "#leaderboard"; });
  await sleep(500);
  s = await now();
  check("#leaderboard typed in: the Leaderboard, entry 1", s.hash === "#leaderboard" && s.idx === 1 && s.pages.join() === "leaderboard", s);
  await back();
  s = await now();
  check("...Back: the board", s.hash === "" && s.idx === 0 && s.board && !s.pages.length, s);

  // ---- addresses opened ----
  const visit = async (hash, path) => {
    await page.goto(BASE + "manifest.json");
    await boot(BASE + (path || "") + hash);
    return now();
  };
  s = await visit("#leaderboard");
  check("#leaderboard opened: the Leaderboard, entry 1 over the board's", s.hash === "#leaderboard" && s.idx === 1 && s.pages.join() === "leaderboard", s);
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(900);
  s = await now();
  check("reloaded: still the Leaderboard, entry 1", s.hash === "#leaderboard" && s.idx === 1 && s.pages.join() === "leaderboard", s);
  await back();
  s = await now();
  check("Back: the board", s.hash === "" && s.idx === 0 && s.board && !s.pages.length, s);
  await forward();
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(900);
  await click("#btn-leaderboard-back");
  await sleep(150);
  s = await now();
  check("reloaded, then the page's ←: the board, entry 0", s.hash === "" && s.idx === 0 && s.board, s);

  s = await visit("#player/" + encodeURIComponent("José Luis"));
  check("#player/José%20Luis (a name - an older link) opened: José Luis's page, the address his code", s.pages.join() === "player" && /José Luis/.test(s.player) && s.idx === 1 && s.hash === PCODE("José Luis"), s);
  s = await visit("#player/jos%C3%A9%20luis");
  check("...in lower case: his page all the same, the address his code", s.pages.join() === "player" && /José Luis/.test(s.player) && s.hash === PCODE("José Luis"), s);
  s = await visit(PCODE("José Luis"));
  check("...his code itself: his page", s.pages.join() === "player" && /José Luis/.test(s.player) && s.hash === PCODE("José Luis"), s);
  s = await visit("#settings/features");
  check("#settings/features opened: the full page, 🧩 Features open", s.full && s.features && s.hash === "#settings/features" && s.idx === 1, s);
  await back();
  s = await now();
  check("...Back: the board", s.board && s.hash === "" && s.idx === 0, s);
  s = await visit("#menu/stats");
  check("#menu/stats opened: ☰ Menu on 📊 Stats", s.sheets.join() === "board-menu" && /Stats/.test(s.menuTitle) && s.hash === "#menu/stats", s);
  await back();
  s = await now();
  check("...Back: the board, the menu closed", s.board && !s.sheets.length && s.idx === 0, s);
  s = await visit("#players");
  check("#players opened: 👥 Players", s.sheets.join() === "players-sheet" && s.idx === 1, s);
  s = await visit("#Leaderboard");
  check("#Leaderboard (capitals): the Leaderboard, #leaderboard", s.pages.join() === "leaderboard" && s.hash === "#leaderboard", s);
  s = await visit("#nowhere/at-all");
  check("an unknown #: the board, the # gone", s.board && !s.pages.length && !s.sheets.length && s.hash === "" && s.idx === 0, s);
  s = await visit("#player/Nobody");
  check("a player nobody knows: the board, the # gone", s.board && !s.pages.length && s.hash === "" && s.idx === 0, s);
  s = await visit("#player/%E0%A4%A");
  check("a broken name: the board", s.board && !s.pages.length && s.hash === "" && s.idx === 0, s);
  s = await visit("#settings/no-such-panel");
  check("#settings/no-such-panel: the board", s.board && s.hash === "" && s.idx === 0, s);
  // the app at another address: only the # changes
  s = await visit("#leaderboard", "sub/index.html?table=2");
  check("at /sub/index.html?table=2: the Leaderboard, path and query kept (" + s.where + s.hash + ")", s.pages.join() === "leaderboard" && s.where === "/sub/index.html?table=2" && s.hash === "#leaderboard", s);
  await back();
  s = await now();
  check("...Back: the board at /sub/index.html?table=2, no #", s.board && s.where === "/sub/index.html?table=2" && s.hash === "" && s.idx === 0, s);
  await click("#btn-quick-settings");
  s = await now();
  check("...⚙️ there: /sub/index.html?table=2#quick-settings", s.where + s.hash === "/sub/index.html?table=2#quick-settings", s);

  // ---- 🧩 a page switched off doesn't open ----
  await page.evaluate(() => localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "custom", off: ["leaderboard", "stats"] })));
  s = await visit("#leaderboard");
  check("🏆 Leaderboard switched off: #leaderboard opens the board", s.board && !s.pages.length && s.hash === "" && s.idx === 0, s);
  s = await visit("#player/Luc");
  check("📊 player pages switched off: #player/Luc opens the board", s.board && !s.pages.length && s.hash === "", s);
  s = await visit("#settings/features");
  check("...while 🧩 Features always opens", s.full && s.features && s.hash === "#settings/features", s);
  await page.evaluate(() => localStorage.removeItem("poolMasterCounter.features.v1"));

  // ---- 📊 usage tracking: names only ----
  await sleep(200);
  const screens = allScreens.slice();
  const seen = [...new Set(screens)];
  const leaks = screens.filter((n) => NAMES.some((name) => n.toLowerCase().indexOf(name.toLowerCase().split(" ")[0]) !== -1) || !/^[a-z0-9-]+$/.test(n));
  check("📊 usage tracking's screens: " + seen.join(", ") + " - never a name", ["player", "leaderboard", "history", "menu", "menu-stats", "quick-settings", "players", "settings", "settings-features", "help", "wizard", "new-game", "main"].every((n) => seen.indexOf(n) !== -1) && leaks.length === 0, { leaks, seen });
  // (and on the last visit: screens counted since this document loaded)
  s = await visit("#player/Luc");
  const lastScreens = await page.evaluate(() => window.__screens);
  check("#player/Luc opened: usage tracking hears \"player\" (" + lastScreens.join(", ") + ")", lastScreens.indexOf("player") !== -1 && !lastScreens.some((n) => /luc/i.test(n)), lastScreens);

  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "ALL PASS");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
