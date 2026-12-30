// 🧩 Features (2026-12-06, the user: "a setting page that would remove features and keep only the bare
// minimum, players and score, and current session ... a bunch of checkboxes clickeable to add or remove
// functionnality ... a default basic and the actual setup"; Basic chosen with a usability test, "Gary,
// 62, hates computers"):
// - a device with nothing chosen is Full: no feature hidden, all 38 boxes ticked (☁️ Online database the
//   37th, 2026-12-06; 💰 Gambling the 38th, 2026-12-29), ☰ Menu as before (with 🧩 Features in Settings), ⚙️ Quick settings as before;
// - ☰ Menu › 🧩 Features opens its panel on the full page; 🌱 Basic hides the header's buttons, the
//   full page's panels (Players and Current Session too), 🔍 Show all, ⚙️ Quick settings' 📋 / 🎱 (and
//   gives it ▶️ New game, ✏️ Fix a score, 🌙 Tonight), ☰ Menu's items, the game sheet's and the Players
//   sheet's extra switches, the help sections - and keeps the board, ↩ Undo, 👥 Players with Winner
//   Stays, ✏️ Fix a score, 🌙 Tonight and 💾 Backup;
// - in Basic: two players added from 👥 Players, a rack scored with + (the win counted, no balls-left
//   question, no popup); a tap on the big number wins nothing; the race in the title can't be typed;
//   ✏️ Fix a score opens; a voice sentence refused ("Voice Control is hidden"); "/" and "*" open nothing;
//   a third player at 8-Ball - Winner Stays on by itself, its switch there; a hidden session switch that's
//   on (breaks & fouls, from the game sheet) shows - with "On in this session" in the panel - until it's off;
// - the choice survives a reload; one box (Tournaments) brings back only that feature - Custom - and
//   unticking it again is Basic; 🧰 Full brings everything back, the session untouched;
// - 🧩 Select App Features (2026-12-29: the panel's new name) from ⚙️ Quick settings in Basic; ⚙️ Quick settings › 🧰 Full
//   features in Basic: one tap back to Full, and the button gone;
// - no sideways scroll at 1368x738 and 390x844 (screenshots); no page errors.
// Its own file server on 4735.
// usage: node tests/probe_features.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = +process.env.PORT || 4735, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = "poolMasterCounter.features.v1";
const ALL = ["teams", "winnerStays", "rotation", "shotClock", "timedSession", "practice", "events", "ballsLeft", "fixScore", "raceTools", "gameSettings", "boardExtras",
  "standings", "recentGames", "ratings", "leaderboard", "historyGraphs", "stats", "gambling", "dayReport", "endNight", "night3d", "aiTake",
  "tournaments", "leagues", "challonge", "multiTables", "camera", "recording", "voiceControl", "audioScore",
  "contacts", "wizard", "backup", "onlineData", "fullPage", "looks", "tips"];
const BASIC_ON = ["winnerStays", "fixScore", "endNight", "backup"];
const WANT_OFF = ALL.filter((id) => BASIC_ON.indexOf(id) === -1).sort();
// 🏆 Only tournament / 🏅 Only league (2026-12-06, the owner: "a "only tournament" "only league" button")
const ONLY_ON = { tournament: ["tournaments", "fixScore", "backup"], league: ["leagues", "fixScore", "backup"] };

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
  const overlaysUp = () => page.evaluate(() => [...document.querySelectorAll('[id$="-overlay"]')].filter((o) => !o.classList.contains("hidden")).map((o) => o.id));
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
    inUse: [...document.querySelectorAll("#features-groups .feature-in-use")].filter((n) => n.getClientRects().length).map((n) => n.closest("[data-feature-row]").dataset.featureRow),
    summary: document.getElementById("features-panel-summary").textContent
  }));
  const saved = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), KEY);
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")));
  const backToBoard = async () => { await page.evaluate(() => document.getElementById("btn-back-to-board").click()); await sleep(1300); }; // (the one-second change to the board, over)
  const openFeatures = async () => {
    await page.evaluate(() => document.getElementById("btn-board-menu").click());
    await sleep(200);
    await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((r) => r.dataset.menuKey === "menu.features").click());
    await sleep(600);
  };

  // ---- nothing chosen: Full, as always ----
  check("nothing chosen: Full - no feature hidden, nothing saved", (await offClasses()).length === 0 && (await saved()) === null, await offClasses());
  const fullMenu = await menuKeys();
  check("☰ Menu has everything, and 🧩 Features in Settings - 🎤 Voice Control no longer (2026-12-07; 🛠 Manage sessions, where there are accounts)", ["menu.newGame", "menu.players", "menu.tournament", "menu.league", "menu.challonge", "menu.standings", "menu.stats", "menu.dayReport", "menu.endNight", "menu.camera", "menu.recording", "menu.highlights", "menu.features", "menu.audioScore", "menu.sounds", "menu-theme-select", "menu-language-select", "menu.backup", "menu.multiTables", "menu.wizard", "menu.help", "menu.allSettings"].every((k) => fullMenu.indexOf(k) !== -1) && fullMenu.indexOf("menu.voiceControl") === -1, fullMenu);
  const fullQuick = await quickItems();
  // (🍺 Bar mode since 2026-12-09; ⏹ Stop the race only while a race has games in it)
  check("⚙️ Quick settings as before (☰ Menu, ↩ Undo, 👥 Players, 🍺 Bar mode, 🧩 Select App Features, 📋 Current Session, 🎱 Current game settings) - not Basic's own buttons, no 🧰 Full features (nothing hidden)", JSON.stringify(fullQuick.filter((id) => id !== "btn-voice-hold" && id !== "btn-board-stop-race" && id !== "kb-badges-row")) === '["btn-board-menu","btn-board-undo","btn-board-players","btn-board-bar-mode","btn-board-app-features","btn-board-session","btn-board-game"]', fullQuick);

  // ---- ☰ Menu › 🧩 Features: the panel ----
  await openFeatures();
  const opened = await page.evaluate(() => {
    const p = document.getElementById("features-panel"), r = p.getBoundingClientRect();
    return { fullPage: !document.getElementById("app").classList.contains("focus-mode"), expanded: !p.classList.contains("collapsed"), inView: r.top < innerHeight && r.bottom > 0, menuClosed: document.getElementById("board-menu-overlay").classList.contains("hidden") };
  });
  check("☰ Menu › 🧩 Features: the full page, the panel open and in view", opened.fullPage && opened.expanded && opened.inView && opened.menuClosed, opened);
  const fullPanel = await panelState();
  check("the panel: " + ALL.length + " boxes with feature- ids, all ticked, Full picked, no Custom", fullPanel.boxes.length === ALL.length && fullPanel.boxes.every((id) => /^feature-[a-zA-Z0-9]+$/.test(id)) && fullPanel.ticked.length === ALL.length && fullPanel.preset === "full" && !fullPanel.custom, fullPanel);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_full_1368.png") });

  // ---- 🌱 Basic ----
  const stateBefore = JSON.stringify(await st());
  await page.click('label[for="features-preset-basic"]');
  await sleep(500);
  const basicOff = await offClasses();
  check("Basic: saved, and everything hidden but Winner Stays, Fix a score, End night and Backup", JSON.stringify(basicOff) === JSON.stringify(WANT_OFF) && (await saved()).preset === "basic", { basicOff, saved: await saved() });
  const basicPanel = await panelState();
  check("...the panel: Basic picked, only those four ticked", basicPanel.preset === "basic" && JSON.stringify(basicPanel.ticked.sort()) === JSON.stringify(BASIC_ON.slice().sort()) && /Basic/.test(basicPanel.summary), basicPanel);
  check("...nothing in the session changed by it", JSON.stringify(await st()) === stateBefore);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_panel_1368.png") });
  const header = await page.evaluate(() => ({
    buttons: [...document.querySelectorAll(".app-header button")].filter((b) => b.getClientRects().length).map((b) => b.id).filter((id) => id !== "btn-back-to-board" && id !== "btn-zone-menu"), // (☰ Menu: the part's own bar)
    selects: [...document.querySelectorAll(".app-header select")].filter((b) => b.getClientRects().length).length,
    noEmptyBox: [...document.querySelectorAll(".header-nav-group")].every((g) => !g.getClientRects().length || [...g.children].some((c) => c.getClientRects().length))
  }));
  check("Basic, the header: ▶️ New game and ❓ Help only - no theme / language, no empty bordered box", JSON.stringify(header.buttons) === '["btn-quick-game","btn-open-help"]' && header.selects === 0 && header.noEmptyBox, header);
  const panels = ["features-panel", "backup-panel", "players-panel", "game-setup-panel", "standings-panel", "history-panel", "rotation-panel", "visual-scoring-panel", "day-notes-panel", "report-archive-panel", "night-3d-panel", "challonge-panel"];
  const panelsShown = await shown(panels);
  check("Basic, the full page (reached only through 🧩 Features or 💾 Backup): 🧩 Features and Backup - not Players, Current Session or any other panel", JSON.stringify(panelsShown) === '["features-panel","backup-panel"]', panelsShown);
  const helpGone = await page.evaluate(() => ["help-section-tournament", "help-section-league", "help-section-camera", "help-section-wizard", "help-section-all-players", "help-section-player-page"].filter((id) => getComputedStyle(document.getElementById(id)).display !== "none"));
  check("Basic, help: no Tournament, League, Camera, Wizard or stats sections", helpGone.length === 0, helpGone);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_fullpage_1368.png"), fullPage: true });
  await backToBoard();

  check("Basic, the board: no 🔍 Show all", (await shown(["btn-board-show-all"])).length === 0);
  const basicMenu = await menuKeys();
  // (since 2026-12-09 ✨ Show everything while something's hidden, and 🌐 Language and 🔠 Text size always)
  check("Basic, ☰ Menu: New game, End night, ✨ Show everything, Features, 🌐 Language, 🔠 Text size, Backup, Help", JSON.stringify(basicMenu) === JSON.stringify(["menu.newGame", "menu.endNight", "menu.showEverything", "menu.features", "menu-language-select", "menu.textSize", "menu.backup", "menu.help"]), basicMenu);
  const basicQuick = await quickItems();
  check("Basic, ⚙️ Quick settings: ☰ Menu, ↩ Undo, ✏️ Fix a score, ▶️ New game, 🌙 Tonight, 👥 Players, 🍺 Bar mode, 🧰 Full features, 🧩 Select App Features - no 📋 / 🎱 / 🎤", JSON.stringify(basicQuick.filter((id) => id !== "btn-board-stop-race" && id !== "kb-badges-row")) === '["btn-board-menu","btn-board-undo","btn-board-fix-score","btn-board-new-game","btn-board-end-night","btn-board-players","btn-board-bar-mode","btn-board-full-features","btn-board-app-features"]', basicQuick);
  // 🧩 Select App Features from ⚙️ Quick settings, in Basic: the panel, named so (2026-12-29, the owner: "the section
  // called "features" should be called "Select App Features"")
  await page.click("#btn-quick-settings"); await sleep(150);
  await page.click("#btn-board-app-features"); await sleep(900);
  const fromQuick = await page.evaluate(() => { const p = document.getElementById("features-panel"); const r = p.getBoundingClientRect(); return { open: !p.classList.contains("collapsed"), onScreen: r.top < innerHeight && r.bottom > 0, heading: p.querySelector("h2").textContent.trim(), preset: JSON.parse(localStorage.getItem("poolMasterCounter.features.v1")).preset }; });
  check("Basic, ⚙️ Quick settings › 🧩 Select App Features: the panel, open and on screen, titled “🧩 Select App Features”; still Basic", fromQuick.open && fromQuick.onScreen && fromQuick.heading === "🧩 Select App Features" && fromQuick.preset === "basic", fromQuick);
  await backToBoard();
  // (the game sheet has no button in Basic - opened from code, its extras are gone)
  await page.evaluate(() => document.getElementById("btn-board-game").click()); await sleep(300);
  const sheet = await page.evaluate(() => {
    const vis = (el) => !!el && el.getClientRects().length > 0;
    const q = (sel) => document.querySelector(sel);
    return { game: vis(q("#gs-game-type")), target: vis(q("#gs-target")), race: vis(q("#gs-race-to")), winnerStays: vis(q("#gs-winner-stays")),
      gone: { rotation: vis(q('input[name="gs-rotation"]')), teams: vis(q('input[name="gs-mode"]')), timed: vis(q("#gs-timed")), shot: vis(q("#gs-shot-clock")), events: vis(q("#gs-track-events")), practice: vis(q("#gs-practice")) } };
  });
  check("Basic, 🎱 Current game settings (from code): game, target, race, Winner Stays - no rotation, teams, timer, shot clock, breaks, practice", sheet.game && sheet.target && sheet.race && sheet.winnerStays && Object.values(sheet.gone).every((v) => !v), sheet);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_game_sheet_1368.png") });
  await page.evaluate(() => document.getElementById("btn-game-sheet-cancel").click()); await sleep(200);

  // ---- Basic at the table: two players, a rack ----
  await page.click("#btn-quick-settings"); await sleep(120);
  await page.click("#btn-board-players"); await sleep(300);
  const sheetBits = await page.evaluate(() => ({ modes: !!document.querySelector('input[name="players-sheet-mode"]').getClientRects().length, ws: !!document.getElementById("players-sheet-winner-stays").getClientRects().length, more: !!document.getElementById("btn-players-sheet-more").getClientRects().length }));
  check("Basic, 👥 Players: Winner Stays there - no Individual / Teams, no More player controls…", !sheetBits.modes && sheetBits.ws && !sheetBits.more, sheetBits);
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
  const board = await page.evaluate(() => ({
    titleInput: !!document.querySelector("#board-status .title-number-input"), title: document.getElementById("board-status").textContent,
    badges: [...document.querySelectorAll(".keypad-number-badge, .card-swap-btn")].filter((b) => b.getClientRects().length).length
  }));
  check("Basic, the board: the race in the title just a number (not typed), no number-pad badges or ⇄", !board.titleInput && /5/.test(board.title) && board.badges === 0, board);
  const tapNumber = (name) => page.evaluate((name) => { const card = [...document.querySelectorAll("#scoreboard .player-panel")].find((c) => (c.querySelector(".player-name") || {}).textContent.indexOf(name) !== -1); const v = card && card.querySelector(".stat-value"); if (v) v.click(); return !!v; }, name);
  check("a tap on Jo's big number", await tapNumber("Jo"));
  await sleep(400);
  check("...wins Jo nothing (Board extras hidden)", (await st()).gameHistory.length === 0);
  const tapPlus = (name) => page.evaluate((name) => { const b = [...document.querySelectorAll("#scoreboard .btn-ball.plus")].find((x) => (x.getAttribute("aria-label") || "").endsWith(" " + name)); if (b) b.click(); return !!b; }, name);
  check("a + on Kim's card", await tapPlus("Kim"));
  await sleep(600);
  const afterRack = await st();
  const kim = afterRack.players.find((p) => p.name === "Kim");
  check("...the rack is Kim's: 1 win, on record", afterRack.playerWins[kim.id] === 1 && afterRack.gameHistory.length === 1, { wins: afterRack.playerWins, games: afterRack.gameHistory.length });
  // (🔄 Change winner in the toast's More since 2026-12-09)
  const banner = await page.evaluate(() => { const more = document.getElementById("btn-win-banner-more"); if (more) more.click(); return { undo: !!document.getElementById("btn-win-banner-undo"), change: !!document.getElementById("btn-win-banner-change"), balls: !!document.getElementById("btn-win-banner-balls"), ballsRow: !!document.querySelector("#win-banner .win-banner-balls-row") }; });
  check("...the win banner: ↩ Undo and 🔄 Change winner - no balls-left question", banner.undo && banner.change && !banner.balls && !banner.ballsRow, banner);
  check("...no popup over the board", (await overlaysUp()).length === 0, await overlaysUp());
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_board_1368.png") });
  await page.evaluate(() => { const b = document.getElementById("win-banner"); if (b) b.classList.add("hidden"); });
  await page.click("#btn-quick-settings"); await sleep(120);
  await page.click("#btn-board-fix-score"); await sleep(300);
  check("⚙️ › ✏️ Fix a score opens its sheet", (await overlaysUp()).indexOf("fix-score-overlay") !== -1, await overlaysUp());
  await page.evaluate(() => document.getElementById("btn-fix-score-done").click()); await sleep(200);
  // a voice sentence: refused while Voice Control is hidden
  const voice = await page.evaluate(() => window.PMCVoice ? window.PMCVoice.handleText("Jo wins") : null);
  check("Basic: a voice sentence is refused - \"Voice Control is hidden\" - and does nothing", voice && voice.result && voice.result.ok === false && /Voice Control is hidden/.test(voice.result.text) && (await st()).gameHistory.length === 1, voice);
  await page.keyboard.press("/"); await page.keyboard.press("*"); await sleep(150);
  check("...and \"/\" or \"*\" opens nothing", (await overlaysUp()).length === 0, await overlaysUp());

  // ---- Winner Stays: a third player at 8-Ball ----
  await page.click("#btn-quick-settings"); await sleep(120);
  await page.click("#btn-board-players"); await sleep(300);
  await page.type("#players-sheet-add-name", "Ann"); await page.keyboard.press("Enter"); await sleep(250);
  await page.evaluate(() => { const li = [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].find((x) => /Ann/.test(x.textContent)); if (li && !li.classList.contains("is-playing")) li.querySelector(".btn-playing").click(); });
  await sleep(400);
  await page.evaluate(() => { const c = document.getElementById("btn-players-sheet-done"); if (c.getClientRects().length) c.click(); document.querySelectorAll('[id$="-overlay"]').forEach((o) => { if (o.id !== "same-device-camera-overlay") o.classList.add("hidden"); }); });
  await sleep(300);
  const ws = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).currentGame.queueEnabled);
  const wsQuick = await quickItems();
  check("a third player at 8-Ball: Winner Stays goes on by itself, its switch in ⚙️ Quick settings", ws === true && wsQuick.indexOf("board-winner-stays") !== -1, { ws, wsQuick });

  // ---- a hidden session switch that's on shows until it's off: breaks & fouls ----
  const setEvents = async (on) => {
    await page.evaluate(() => document.getElementById("btn-board-game").click()); await sleep(250);
    await page.evaluate((on) => { document.getElementById("gs-track-events").checked = on; document.getElementById("btn-game-sheet-apply").click(); }, on);
    await sleep(400);
  };
  await setEvents(true);
  await openFeatures();
  const eventsOn = { off: (await offClasses()).indexOf("events") !== -1, panel: await panelState() };
  check("breaks & fouls switched on (from the game sheet): shown while on, \"On in this session\" by its box", !eventsOn.off && eventsOn.panel.inUse.indexOf("events") !== -1 && eventsOn.panel.ticked.indexOf("events") === -1, eventsOn);
  await backToBoard();
  await setEvents(false);
  check("...switched off: hidden again", (await offClasses()).indexOf("events") !== -1);

  // ---- a reload keeps it ----
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await boot();
  const reloaded = await offClasses();
  check("a reload: still Basic", JSON.stringify(reloaded) === JSON.stringify(WANT_OFF) && (await panelState()).preset === "basic", reloaded);

  // ---- one box: Tournaments ----
  await openFeatures();
  await page.click("#feature-tournaments");
  await sleep(400);
  const oneOn = { off: await offClasses(), panel: await panelState(), saved: await saved(), shown: await shown(["btn-open-tournament", "btn-open-league", "header-group-events"]) };
  const nOff = WANT_OFF.length - 1;
  check("one box (🏆 Tournaments): only it comes back - Custom, saved as such", JSON.stringify(oneOn.off) === JSON.stringify(WANT_OFF.filter((id) => id !== "tournaments")) && oneOn.panel.preset === "custom" && oneOn.panel.custom && oneOn.saved.preset === "custom" && oneOn.saved.off.indexOf("tournaments") === -1 && oneOn.saved.off.length === nOff && JSON.stringify(oneOn.shown) === '["btn-open-tournament","header-group-events"]' && oneOn.panel.summary.indexOf(String(nOff)) !== -1, oneOn);
  if (OUT) await page.screenshot({ path: path.join(OUT, "features_custom_1368.png") });
  await backToBoard();
  const customMenu = await menuKeys();
  check("...☰ Menu has 🏆 Tournament again (not League)", customMenu.indexOf("menu.tournament") !== -1 && customMenu.indexOf("menu.league") === -1, customMenu);
  await openFeatures();
  await page.click("#feature-tournaments");
  await sleep(300);
  check("...unticked again: Basic", (await panelState()).preset === "basic" && (await saved()).preset === "basic");

  // ---- 🧰 Full: everything back, the session untouched ----
  const before = JSON.stringify(await st());
  await page.click('label[for="features-preset-full"]');
  await sleep(500);
  const back = { off: await offClasses(), panel: await panelState(), saved: await saved() };
  check("🧰 Full: nothing hidden, every box ticked, saved", back.off.length === 0 && back.panel.ticked.length === ALL.length && back.panel.preset === "full" && back.saved.preset === "full", back);
  const fullAgainShown = await shown(["btn-open-tournament", "btn-open-league", "btn-open-leaderboard", "btn-open-camera-wizard-header", "btn-open-recorder", "players-panel", "game-setup-panel", "rotation-panel", "day-notes-panel", "night-3d-panel", "challonge-panel"]);
  check("...the header's buttons and the panels are back", fullAgainShown.length === 11, fullAgainShown);
  check("...the session as it was (players, wins, games)", JSON.stringify(await st()) === before);
  await backToBoard();
  const menuAgain = await menuKeys();
  // (with a race under way now: ⏹ Stop the race and ✏️ Fix a score too)
  check("...☰ Menu as at first (and, a race under way now, ⏹ Stop the race / ✏️ Fix a score)", fullMenu.every((k) => menuAgain.indexOf(k) !== -1) && menuAgain.indexOf("menu.fixScore") !== -1, { fullMenu, menuAgain });
  const quickAgain = await quickItems();
  check("...⚙️ Quick settings as at first (Winner Stays with three on the roster, ⏹ with a race on), not Basic's own buttons", fullQuick.every((id) => quickAgain.indexOf(id) !== -1) && ["btn-board-fix-score", "btn-board-new-game", "btn-board-end-night"].every((id) => quickAgain.indexOf(id) === -1), { fullQuick, quickAgain });
  const fullBoard = await page.evaluate(() => ({ titleInput: !!document.querySelector("#board-status .title-number-input"), showAll: !!document.getElementById("btn-board-show-all").getClientRects().length }));
  check("...the race typed in the title and 🔍 Show all again", fullBoard.titleInput && fullBoard.showAll, fullBoard);
  const voiceBack = await page.evaluate(() => window.PMCVoice ? window.PMCVoice.handleText("Kim plus one") : null);
  check("...a voice sentence isn't refused for being hidden any more", voiceBack && !/hidden/.test((voiceBack.result || {}).text || ""), voiceBack && voiceBack.result);

  // ---- 🏆 Only tournament, 🏅 Only league ----
  for (const [preset, words, mine, other] of [["tournament", /Only tournament/, "menu.tournament", "menu.league"], ["league", /Only league/, "menu.league", "menu.tournament"]]) {
    await openFeatures();
    await page.click('label[for="features-preset-' + preset + '"]');
    await sleep(500);
    // (what's saved hidden - on the screen, a session switch that's on, Winner Stays here, stays till it's turned off)
    const off = ((await saved()).off || []).slice().sort(), panel = await panelState();
    const wantOff = ALL.filter((id) => ONLY_ON[preset].indexOf(id) === -1).sort();
    check("Only " + preset + ": saved, everything hidden but " + ONLY_ON[preset].join(", ") + "; the panel says so", JSON.stringify(off) === JSON.stringify(wantOff) && (await saved()).preset === preset && panel.preset === preset && JSON.stringify(panel.ticked.sort()) === JSON.stringify(ONLY_ON[preset].slice().sort()) && words.test(panel.summary) && !panel.custom, { off, panel, saved: await saved() });
    await backToBoard();
    const menu = await menuKeys();
    check("...☰ Menu: " + mine + " there, not " + other + " - and New game, Features, Backup", menu.includes(mine) && !menu.includes(other) && ["menu.newGame", "menu.features", "menu.backup"].every((k) => menu.includes(k)) && !menu.includes("menu.challonge"), menu);
    await page.reload({ waitUntil: "networkidle2" });
    await boot();
    const reloaded = await offClasses();
    check("...kept after a reload (on the screen too, but for Winner Stays, on in this session)", JSON.stringify(reloaded) === JSON.stringify(wantOff.filter((id) => id !== "winnerStays")) && (await saved()).preset === preset, reloaded);
    await openFeatures();
    await page.click("#feature-fixScore"); await sleep(300);
    const unticked = await panelState();
    await page.click("#feature-fixScore"); await sleep(300);
    const ticked = await panelState();
    check("...a box changed: Custom - ticked back: Only " + preset + " again", unticked.preset === "custom" && unticked.custom && ticked.preset === preset, { unticked: unticked.preset, ticked: ticked.preset });
    await backToBoard();
  }
  await openFeatures();
  await page.click('label[for="features-preset-full"]'); await sleep(400);
  check("...🧰 Full: every feature back", (await offClasses()).length === 0 && (await saved()).preset === "full");
  await backToBoard();

  // ---- the 1368x738 window and phone width: no sideways scroll ----
  await openFeatures();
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
      await page.evaluate(() => { const t = document.getElementById("page-toast"); if (t) t.classList.add("hidden"); });
      if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_board_390.png") });
      await page.click("#btn-quick-settings"); await sleep(150);
      if (OUT) await page.screenshot({ path: path.join(OUT, "features_basic_quick_390.png") });
      await page.keyboard.press("Escape");
    }
  }

  // 🧰 Full features from ⚙️ Quick settings (2026-12-29, the owner: "when I choose basic, it is difficult to return to
  // feature menu I need this full features should be a button of the basic features or custom features menu"): Basic,
  // one tap - everything back, and the button gone (nothing hidden)
  await page.setViewport({ width: 1368, height: 738 });
  await page.evaluate(() => { localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "basic", off: [] })); });
  await page.reload({ waitUntil: "networkidle2" }); await sleep(1200);
  await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
  await sleep(600);
  await page.click("#btn-quick-settings"); await sleep(150);
  const fullBtn = await page.evaluate(() => { const b = document.getElementById("btn-board-full-features"); return b && b.getClientRects().length ? b.textContent.trim() : null; });
  check("Basic, ⚙️ Quick settings: “🧰 Full features” is there", fullBtn === "🧰Full features", fullBtn);
  if (fullBtn) await page.click("#btn-board-full-features");
  await sleep(500);
  const afterFull = await page.evaluate(() => ({ preset: JSON.parse(localStorage.getItem("poolMasterCounter.features.v1")).preset, quickOpen: !document.getElementById("quick-settings-panel").classList.contains("hidden") }));
  const afterQuick = await quickItems();
  check("...one tap: 🧰 Full saved, ⚙️ closed; opened again: no 🧰 (nothing hidden), 🧩 Select App Features still there", afterFull.preset === "full" && !afterFull.quickOpen && afterQuick.indexOf("btn-board-full-features") === -1 && afterQuick.indexOf("btn-board-app-features") !== -1, { afterFull, afterQuick });
  const menuNow = await menuKeys();
  check("...☰ Menu: no 🧰 Full features either (it's there only while something is hidden)", menuNow.indexOf("menu.showEverything") === -1, menuNow);

  check("no page errors", errors.length === 0, errors);
  console.log(fails ? "FEATURES_FAIL (" + fails + ")" : "FEATURES_OK");
  await browser.close();
  site.close();
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
