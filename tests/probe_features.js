// 🧩 Features (2026-12-06, the user: "a setting page that would remove features and keep only the bare
// minimum, players and score, and current session ... a bunch of checkboxes clickeable to add or remove
// functionnality ... a default basic and the actual setup"):
// - a device with nothing chosen is Full: no feature hidden, all 29 boxes ticked, ☰ Menu as before (with
//   🧩 Features in Settings);
// - ☰ Menu › 🧩 Features opens its panel on the full page; 🌱 Basic hides the header's buttons, the panels,
//   ⚙️ Quick settings' and ☰ Menu's items, the game sheet's and the Players sheet's switches, the help
//   sections - and keeps Players, the score and Current Session (+ Standings, Recent games, Backup);
// - in Basic: two players added from 👥 Players, a rack scored with + (the win counted, nothing else
//   popping up); a voice sentence refused ("Voice Control is hidden"); a session switch the app turns on
//   by itself (Winner Stays, a third player at 8-Ball) shows until it's off;
// - the choice survives a reload; one box (Tournaments) brings back only that feature - Custom - and
//   unticking it again is Basic; 🧰 Full brings everything back, the scores untouched;
// - no sideways scroll at 1368x738 and 390x844 (screenshots); no page errors.
// Its own file server on 4735.
// usage: node tests/probe_features.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4735, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = "poolMasterCounter.features.v1";
const ALL = ["teams", "winnerStays", "rotation", "shotClock", "timedSession", "practice", "events", "raceTools", "standings", "recentGames", "ratings",
  "leaderboard", "historyGraphs", "stats", "dayReport", "endNight", "night3d", "aiTake", "tournaments", "leagues", "challonge", "multiTables",
  "camera", "recording", "voiceControl", "audioScore", "contacts", "wizard", "backup"];
const BASIC_ON = ["standings", "recentGames", "backup"];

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
  const errors = [];
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewport({ width: 1368, height: 738 });
  await page.evaluateOnNewDocument(() => {
    window.__said = [];
    if (window.speechSynthesis) window.speechSynthesis.speak = function (u) { window.__said.push(u.text); };
  });
  const boot = async () => {
    await page.waitForFunction(() => document.getElementById("app").classList.contains("focus-mode"), { timeout: 10000 });
    await sleep(500);
  };
  await page.goto(BASE + "manifest.json");
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
    localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
    localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
  });
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await boot();

  const offClasses = () => page.evaluate(() => [...document.documentElement.classList].filter((c) => c.indexOf("feature-off-") === 0).map((c) => c.slice(12)).sort());
  const shown = (ids) => page.evaluate((ids) => ids.filter((id) => { const el = document.getElementById(id); return el && el.getClientRects().length > 0; }), ids);
  const hiddenIds = (ids) => page.evaluate((ids) => ids.filter((id) => { const el = document.getElementById(id); return el && !el.getClientRects().length; }), ids);
  const menuKeys = async () => {
    await page.evaluate(() => document.getElementById("btn-board-menu").click());
    await sleep(200);
    const keys = await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].map((r) => r.dataset.menuKey || (r.querySelector("select") || {}).id));
    await page.evaluate(() => document.getElementById("btn-board-menu-close").click());
    await sleep(150);
    return keys;
  };
  const quickItems = async () => {
    await page.click("#btn-quick-settings");
    await sleep(150);
    const items = await page.evaluate(() => [...document.querySelectorAll("#quick-settings-panel button, #quick-settings-panel label")].filter((b) => b.getClientRects().length).map((b) => b.id || b.className));
    await page.keyboard.press("Escape");
    await sleep(100);
    return items;
  };
  const panelState = () => page.evaluate(() => ({
    preset: ([...document.getElementsByName("features-preset")].find((r) => r.checked) || {}).value || null,
    custom: !document.getElementById("features-preset-custom-option").classList.contains("hidden"),
    ticked: [...document.querySelectorAll('#features-groups input[type="checkbox"]')].filter((c) => c.checked).map((c) => c.id.slice(8)),
    boxes: [...document.querySelectorAll('#features-groups input[type="checkbox"]')].map((c) => c.id),
    summary: document.getElementById("features-panel-summary").textContent
  }));
  const saved = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), KEY);
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")));
  const backToBoard = async () => { await page.evaluate(() => document.getElementById("btn-back-to-board").click()); await sleep(300); };

  // ---- nothing chosen: Full, as always ----
  check("nothing chosen: Full - no feature hidden, nothing saved", (await offClasses()).length === 0 && (await saved()) === null, await offClasses());
  const fullMenu = await menuKeys();
  check("☰ Menu has everything, and 🧩 Features in Settings", ["menu.newGame", "menu.players", "menu.tournament", "menu.league", "menu.challonge", "menu.standings", "menu.stats", "menu.dayReport", "menu.endNight", "menu.camera", "menu.recording", "menu.highlights", "menu.features", "menu.audioScore", "menu.voiceControl", "menu.sounds", "menu.backup", "menu.multiTables", "menu.wizard", "menu.help", "menu.allSettings"].every((k) => fullMenu.indexOf(k) !== -1), fullMenu);
  const fullQuick = await quickItems();

  // ---- ☰ Menu › 🧩 Features: the panel ----
  await page.evaluate(() => document.getElementById("btn-board-menu").click());
  await sleep(200);
  await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((r) => r.dataset.menuKey === "menu.features").click());
  await sleep(700);
  const opened = await page.evaluate(() => {
    const p = document.getElementById("features-panel"), r = p.getBoundingClientRect();
    return { fullPage: !document.getElementById("app").classList.contains("focus-mode"), expanded: !p.classList.contains("collapsed"), inView: r.top < innerHeight && r.bottom > 0, menuClosed: document.getElementById("board-menu-overlay").classList.contains("hidden") };
  });
  check("☰ Menu › 🧩 Features: the full page, the panel open and in view", opened.fullPage && opened.expanded && opened.inView && opened.menuClosed, opened);
  const fullPanel = await panelState();
  check("the panel: 29 boxes with feature- ids, all ticked, Full picked, no Custom", fullPanel.boxes.length === 29 && fullPanel.boxes.every((id) => /^feature-[a-zA-Z0-9]+$/.test(id)) && fullPanel.ticked.length === 29 && fullPanel.preset === "full" && !fullPanel.custom, fullPanel);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_full_1368.png") });

  // ---- 🌱 Basic ----
  const stateBefore = JSON.stringify(await st());
  await page.click('label[for="features-preset-basic"]');
  await sleep(500);
  const basicOff = await offClasses();
  const wantOff = ALL.filter((id) => BASIC_ON.indexOf(id) === -1).sort();
  check("Basic: saved, and every feature but Standings, Recent games and Backup hidden", JSON.stringify(basicOff) === JSON.stringify(wantOff) && (await saved()).preset === "basic", { basicOff, saved: await saved() });
  const basicPanel = await panelState();
  check("...the panel: Basic picked, only those three ticked", basicPanel.preset === "basic" && JSON.stringify(basicPanel.ticked.sort()) === JSON.stringify(BASIC_ON.slice().sort()) && /Basic/.test(basicPanel.summary), basicPanel);
  check("...nothing in the session changed by it", JSON.stringify(await st()) === stateBefore);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_panel_1368.png") });
  const header = await page.evaluate(() => [...document.querySelectorAll(".app-header button")].filter((b) => b.getClientRects().length).map((b) => b.id));
  check("Basic, the header: ▶️ New game, ❓ Help (and 🎱 Back to the board) - no empty bordered box", JSON.stringify(header.filter((id) => id !== "btn-back-to-board")) === '["btn-quick-game","btn-open-help"]' &&
    (await page.evaluate(() => [...document.querySelectorAll(".header-nav-group")].every((g) => !g.getClientRects().length || [...g.children].some((c) => c.getClientRects().length)))), header);
  const panels = ["players-panel", "game-setup-panel", "standings-panel", "history-panel", "backup-panel", "features-panel", "rotation-panel", "visual-scoring-panel", "day-notes-panel", "report-archive-panel", "night-3d-panel", "challonge-panel"];
  const panelsShown = await shown(panels);
  check("Basic, the full page: Players, Current Session, Standings, Recent games, Backup, 🧩 Features - not rotations, camera, reports, 3D, Challonge", JSON.stringify(panelsShown) === JSON.stringify(["players-panel", "game-setup-panel", "standings-panel", "history-panel", "backup-panel", "features-panel"]), panelsShown);
  await page.evaluate(() => { const p = document.getElementById("game-setup-panel"); if (p.classList.contains("collapsed")) document.getElementById("btn-toggle-game-setup-panel").click(); const q = document.getElementById("players-panel"); if (q.classList.contains("collapsed")) document.getElementById("btn-toggle-players-panel").click(); });
  await sleep(200);
  const session = await page.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0;
    return {
      race: vis(document.getElementById("race-to-wins")), game: vis(document.getElementById("game-type")),
      hidden: ["game-setup-rotation-enabled", "timed-tournament-enabled-checkbox", "fair-race-enabled-checkbox", "shot-counter-enabled-checkbox", "no-stats-checkbox", "session-winner-stays-checkbox", "queue-mode-checkbox", "new-player-rating", "btn-open-all-players"].filter((id) => vis(document.getElementById(id))),
      playersSub: vis(document.getElementById("session-players-subsection")), addName: vis(document.getElementById("new-player-name"))
    };
  });
  check("Basic, Current Session: the race and the game - no rotation, timer, rating balance, shot clock, practice, Winner Stays, empty Players box; Players: name, no rating, no All players", session.race && session.game && session.addName && session.hidden.length === 0 && !session.playersSub, session);
  const helpGone = await page.evaluate(() => ["help-section-tournament", "help-section-league", "help-section-camera", "help-section-wizard", "help-section-all-players", "help-section-player-page"].filter((id) => getComputedStyle(document.getElementById(id)).display !== "none"));
  check("Basic, help: no Tournament, League, Camera, Wizard or stats sections", helpGone.length === 0, helpGone);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_fullpage_1368.png"), fullPage: true });
  await backToBoard();

  const basicMenu = await menuKeys();
  check("Basic, ☰ Menu: New game, Players, Standings, Stats (Standings, Recent games), Features, Sounds, Theme, Language, Backup, Help, See all", JSON.stringify(basicMenu) === JSON.stringify(["menu.newGame", "menu.players", "menu.standings", "menu.stats", "menu.features", "menu.sounds", "menu-theme-select", "menu-language-select", "menu.backup", "menu.help", "menu.allSettings"]), basicMenu);
  const basicQuick = await quickItems();
  check("Basic, ⚙️ Quick settings: ☰ Menu, ↩ Undo, 👥 Players, 📋 Current Session, 🎱 Current game settings", JSON.stringify(basicQuick) === '["btn-board-menu","btn-board-undo","btn-board-players","btn-board-session","btn-board-game"]', basicQuick);
  await page.click("#btn-quick-settings"); await sleep(120);
  await page.click("#btn-board-game"); await sleep(300);
  const sheet = await page.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0;
    const q = (sel) => document.querySelector(sel);
    return { game: vis(q("#gs-game-type")), target: vis(q("#gs-target")), race: vis(q("#gs-race-to")),
      gone: { rotation: vis(q('input[name="gs-rotation"]')), teams: vis(q('input[name="gs-mode"]')), winnerStays: vis(q("#gs-winner-stays")), timed: vis(q("#gs-timed")), shot: vis(q("#gs-shot-clock")), events: vis(q("#gs-track-events")), practice: vis(q("#gs-practice")) } };
  });
  check("Basic, 🎱 Current game settings: game, target, race - no rotation, teams, Winner Stays, timer, shot clock, breaks, practice", sheet.game && sheet.target && sheet.race && Object.values(sheet.gone).every((v) => !v), sheet);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_game_sheet_1368.png") });
  await page.evaluate(() => document.getElementById("btn-game-sheet-cancel").click()); await sleep(200);

  // ---- Basic at the table: two players, a rack ----
  await page.click("#btn-quick-settings"); await sleep(120);
  await page.click("#btn-board-players"); await sleep(300);
  check("Basic, 👥 Players: no Individual / Teams, no Winner Stays", (await page.evaluate(() => !document.querySelector('input[name="players-sheet-mode"]').getClientRects().length && !document.getElementById("players-sheet-winner-stays").getClientRects().length)));
  for (const name of ["Kim", "Jo"]) {
    await page.type("#players-sheet-add-name", name);
    await page.keyboard.press("Enter");
    await sleep(250);
  }
  await page.evaluate(() => [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].forEach((li) => { if (!li.classList.contains("is-playing")) li.querySelector(".btn-playing").click(); }));
  await sleep(250);
  await page.evaluate(() => document.getElementById("btn-players-sheet-done").click()); await sleep(400);
  const roster = (await st()).players.map((p) => p.name + (p.playing ? "*" : ""));
  check("two players added from 👥 Players, both playing", JSON.stringify(roster) === '["Kim*","Jo*"]', roster);
  const tapPlus = (name) => page.evaluate((name) => { const b = [...document.querySelectorAll("#scoreboard .btn-ball.plus")].find((x) => (x.getAttribute("aria-label") || "").endsWith(" " + name)); if (b) b.click(); return !!b; }, name);
  check("a + on Kim's card", await tapPlus("Kim"));
  await sleep(600);
  const afterRack = await st();
  const kim = afterRack.players.find((p) => p.name === "Kim");
  check("...the rack is Kim's: 1 win, in Recent games' history", afterRack.playerWins[kim.id] === 1 && afterRack.gameHistory.length === 1, { wins: afterRack.playerWins, games: afterRack.gameHistory.length });
  const popups = await page.evaluate(() => [...document.querySelectorAll('[id$="-overlay"]')].filter((o) => !o.classList.contains("hidden")).map((o) => o.id));
  check("...no popup over the board (only the win banner)", popups.length === 0, popups);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_board_1368.png") });
  await page.evaluate(() => { const b = document.getElementById("win-banner"); if (b) b.classList.add("hidden"); });
  // a voice sentence: refused while Voice Control is hidden
  const voice = await page.evaluate(() => window.PMCVoice ? window.PMCVoice.handleText("Jo wins") : null);
  const afterVoice = await st();
  check("Basic: a voice sentence is refused - \"Voice Control is hidden\" - and does nothing", voice && voice.result && voice.result.ok === false && /Voice Control is hidden/.test(voice.result.text) && afterVoice.gameHistory.length === 1, voice);
  // "/" and "*": not a recording's cue
  await page.keyboard.press("/"); await page.keyboard.press("*"); await sleep(150);
  check("...and \"/\" or \"*\" opens nothing", (await page.evaluate(() => [...document.querySelectorAll('[id$="-overlay"]')].filter((o) => !o.classList.contains("hidden")).length)) === 0);

  // ---- a session switch the app turns on by itself shows until it's off ----
  await page.click("#btn-quick-settings"); await sleep(120);
  await page.click("#btn-board-players"); await sleep(300);
  await page.type("#players-sheet-add-name", "Ann"); await page.keyboard.press("Enter"); await sleep(250);
  await page.evaluate(() => { const li = [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].find((x) => /Ann/.test(x.textContent)); if (li && !li.classList.contains("is-playing")) li.querySelector(".btn-playing").click(); });
  await sleep(400);
  await page.evaluate(() => { const c = document.getElementById("btn-players-sheet-done"); if (c.getClientRects().length) c.click(); document.querySelectorAll('[id$="-overlay"]').forEach((o) => { if (o.id !== "same-device-camera-overlay") o.classList.add("hidden"); }); });
  await sleep(300);
  const ws = await page.evaluate(() => ({ on: JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).currentGame.queueEnabled, hiddenClass: document.documentElement.classList.contains("feature-off-winnerStays") }));
  const wsQuick = await quickItems();
  check("a third player at 8-Ball: Winner Stays goes on by itself and shows (its switch in ⚙️ Quick settings) while it's on", ws.on === true && !ws.hiddenClass && wsQuick.indexOf("board-winner-stays") !== -1, { ws, wsQuick });
  await page.click("#btn-quick-settings"); await sleep(120);
  await page.click("#board-winner-stays-checkbox"); await sleep(400);
  await page.keyboard.press("Escape"); await sleep(100);
  const wsOff = await page.evaluate(() => ({ on: JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).currentGame.queueEnabled, hiddenClass: document.documentElement.classList.contains("feature-off-winnerStays") }));
  check("...switched off there: hidden again", wsOff.on === false && wsOff.hiddenClass, wsOff);

  // ---- a reload keeps it ----
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await boot();
  const reloaded = await offClasses();
  check("a reload: still Basic", JSON.stringify(reloaded) === JSON.stringify(wantOff) && (await panelState()).preset === "basic", reloaded);

  // ---- one box: Tournaments ----
  await page.evaluate(() => document.getElementById("btn-board-show-all").click()); await sleep(300);
  await page.evaluate(() => { const p = document.getElementById("features-panel"); if (p.classList.contains("collapsed")) document.getElementById("btn-toggle-features-panel").click(); p.scrollIntoView(); });
  await sleep(200);
  await page.click("#feature-tournaments");
  await sleep(400);
  const oneOn = { off: await offClasses(), panel: await panelState(), saved: await saved(), shown: await shown(["btn-open-tournament", "btn-open-league", "header-group-events"]) };
  check("one box (🏆 Tournaments): only it comes back - Custom, saved as such", JSON.stringify(oneOn.off) === JSON.stringify(wantOff.filter((id) => id !== "tournaments")) && oneOn.panel.preset === "custom" && oneOn.panel.custom && oneOn.saved.preset === "custom" && oneOn.saved.off.indexOf("tournaments") === -1 && oneOn.saved.off.length === wantOff.length - 1 && JSON.stringify(oneOn.shown) === '["btn-open-tournament","header-group-events"]' && /25/.test(oneOn.panel.summary), oneOn);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_custom_1368.png") });
  await backToBoard();
  const customMenu = await menuKeys();
  check("...☰ Menu has 🏆 Tournament again (not League)", customMenu.indexOf("menu.tournament") !== -1 && customMenu.indexOf("menu.league") === -1, customMenu);
  await page.evaluate(() => document.getElementById("btn-board-show-all").click()); await sleep(300);
  await page.evaluate(() => document.getElementById("features-panel").scrollIntoView());
  await page.click("#feature-tournaments");
  await sleep(300);
  check("...unticked again: Basic", (await panelState()).preset === "basic" && (await saved()).preset === "basic");

  // ---- 🧰 Full: everything back, the scores untouched ----
  const before = JSON.stringify(await st());
  await page.click('label[for="features-preset-full"]');
  await sleep(500);
  const back = { off: await offClasses(), panel: await panelState(), saved: await saved() };
  check("🧰 Full: nothing hidden, every box ticked, saved", back.off.length === 0 && back.panel.ticked.length === 29 && back.panel.preset === "full" && back.saved.preset === "full", back);
  const fullAgainShown = await shown(["btn-open-tournament", "btn-open-league", "btn-open-leaderboard", "btn-open-camera-wizard-header", "btn-open-recorder", "rotation-panel", "day-notes-panel", "night-3d-panel", "challonge-panel"]);
  check("...the header's buttons and the panels are back", fullAgainShown.length === 9, fullAgainShown);
  check("...the session as it was (players, wins, games)", JSON.stringify(await st()) === before);
  await backToBoard();
  const menuAgain = await menuKeys();
  // (with a race under way now: ⏹ Stop the race and ✏️ Fix a score too)
  check("...☰ Menu as at first (and, a race under way now, ⏹ Stop the race / ✏️ Fix a score)", fullMenu.every((k) => menuAgain.indexOf(k) !== -1) && menuAgain.indexOf("menu.fixScore") !== -1, { fullMenu, menuAgain });
  const quickAgain = await quickItems();
  check("...⚙️ Quick settings as at first (Winner Stays now with three on the roster)", fullQuick.every((id) => quickAgain.indexOf(id) !== -1), { fullQuick, quickAgain });
  const voiceBack = await page.evaluate(() => window.PMCVoice ? window.PMCVoice.handleText("Kim plus one") : null);
  check("...a voice sentence isn't refused for being hidden any more", voiceBack && !/hidden/.test((voiceBack.result || {}).text || ""), voiceBack && voiceBack.result);

  // ---- phone width and the 1368x738 window: no sideways scroll ----
  await page.click('#btn-board-show-all').catch(() => {});
  await page.evaluate(() => document.getElementById("btn-board-show-all").click()); await sleep(300);
  await page.evaluate(() => document.getElementById("features-panel").scrollIntoView());
  await page.click('label[for="features-preset-basic"]'); await sleep(400);
  for (const [w, h] of [[1368, 738], [390, 844]]) {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: w === 390 ? 2 : 1 });
    await sleep(400);
    await page.evaluate(() => document.getElementById("features-panel").scrollIntoView());
    await sleep(150);
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth, rowsInside: [...document.querySelectorAll(".feature-row")].every((r) => r.getBoundingClientRect().right <= innerWidth + 1) }));
    check(w + "x" + h + ": no sideways scroll, every box inside the screen", m.doc <= m.win && m.rowsInside, m);
    if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_panel_" + w + ".png") });
    if (w === 390) {
      await backToBoard();
      if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_board_390.png") });
      await page.click("#btn-quick-settings"); await sleep(150);
      if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_quick_390.png") });
      await page.keyboard.press("Escape");
    }
  }

  check("no page errors", errors.length === 0, errors);
  console.log(fails ? "FEATURES_FAIL (" + fails + ")" : "FEATURES_OK");
  await browser.close();
  site.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
