// ⌨️ Keyboard shortcuts (2026-12-28, the owner: "build for me a keyboard navigation using command-[key] or ctr=[key]
// ... a checkbox at the top menu to 'Show keyboard shorcuts' ... beside all titles you show the shorcut in smaller
// letters ... a printable help page ... i also need them for the tournament and league"): js/keys.js the list,
// js/app.js wireKeyboardShortcuts, shortcuts.html the printable page. Chrome for Testing on this Mac says
// navigator.platform "MacIntel", so the modifier is ⌃ Control; a second page says Win32 for the Alt path. Checks:
// - the board: ⌃P opens 👥 Players with the focus in the name box, again closes it; a name typed + Enter adds a
//   player as before; ⌃G does nothing with the name box focused (typing), opens 🎱 Current game settings once the
//   focus is out, ⌃P over it does nothing (one popup at a time), ⌃G closes it; ⌃M / ⌃Q / ⌃H / ⌃K open and close
//   ☰ Menu, ⚙️ Quick settings, ❓ Help (⌃K at the ⌨️ section); ⌃A opens Players on the Teams chip;
// - 🔍 Show all: ⌃C from the board shows the full page with 📋 Current Session open at the top and the focus on its
//   title, again folds it; ⌃R the same for 🔄 Games Rotations; ⌃2 unfolds / folds the 🎱 Play settings part, ⌃1 the
//   ☰ Menu part (and never picks player 1 on the number pad); ⌃S goes back to the board and out again;
// - ⌃W turns 🎱 Winner Stays on (the saved state, the banner), again off; ⌃Z does nothing with ↩ Undo disabled, takes a
//   rack back after plain 1 then + scored it (the number pad still scores);
// - the tournament page: ⌃T opens it; ⌃N steps the setup on and starts the tournament, then starts the first match
//   ready (one live match); ⌃R puts the focus on the live match's ＋; ⌃B goes to the full-screen bracket, Escape
//   leaves; ⌃P opens 💰 Payouts, again closes; ⌃M opens ⋯ More; ⌃S back to the board;
// - the league page: ⌃L opens it; ⌃F toggles its focus mode; ⌃A focuses the new member's name box; ⌃R the result
//   form's Player A; ⌃T opens 🧙 Setup Tonight, again closes; ⌃S back;
// - the badges: none by default; the box in ⚙️ Quick settings shows ⌃P on 👥 Players, ⌃2 on the 🎱 Play settings bar,
//   ⌃N on ☰ Menu › New game, aria-keyshortcuts "Control+P"; kept across a reload; off again when unticked; the Help
//   section's box is the same setting;
// - 🧩 Features: rotation and leagues hidden - no badge on 🔄 Games Rotations, ⌃R and ⌃L do nothing, the printable
//   page has no row for them;
// - a phone (390×844, touch): no box in ⚙️ Quick settings even with the setting on;
// - Windows (platform Win32): Alt+P opens Players, ⌃P does not, the badges read Alt+P;
// - an AZERTY keyboard (CDP: key "a" on KeyQ with ⌃): Players opens on Teams; key "&" on Digit1: the ☰ part folds;
// - a learned clicker on KeyP: ⌃P opens Players and starts no listening;
// - 📊 keyboard_shortcut sent with kind only (the id, a code word), once per shortcut run;
// - shortcuts.html: ?lang=french - html lang "fr", the French title, every group of the registry, each row's key
//   cap, the 🖨️ button calls window.print, a print stylesheet; English too; no page errors or missing translation
//   keys in any of the five languages;
// - no page errors, no "Missing translation key" on the board in the five languages.
// Its own file server on 5175.
// usage: node tests/probe_keyboard_shortcuts.js
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 5175, BASE = "http://localhost:" + PORT + "/";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const NAMES = ["Zed Quill", "Yara Flint", "Xavi Moss", "Wren Oakes"];

(async () => {
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 820 } });
  const errors = [], warnings = [];
  const watch = (page) => {
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (/Missing translation key/.test(m.text())) warnings.push(m.text()); });
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
  };
  try {
    const page = await browser.newPage();
    watch(page);
    page.setDefaultNavigationTimeout(60000);
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      if (/googletagmanager\.com|google-analytics\.com/.test(r.url())) r.respond({ status: 200, contentType: "text/javascript", body: "" });
      else if (/\/sw\.js/.test(r.url())) r.respond({ status: 404, body: "" }); // (no service worker under the reloads)
      else r.continue();
    });
    const $ = (sel) => page.evaluate((s) => !!document.querySelector(s), sel);
    const shown = (sel) => page.evaluate((s) => { const el = document.querySelector(s); return !!el && !el.closest(".hidden") && el.getClientRects().length > 0; }, sel);
    const activeId = () => page.evaluate(() => document.activeElement && document.activeElement.id);
    const chord = async (key, mod) => { await page.keyboard.down(mod || "Control"); await page.keyboard.press(key); await page.keyboard.up(mod || "Control"); await sleep(350); };
    const state = () => page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "{}"));
    const sent = () => page.evaluate(() => (window.PMCAnalytics ? JSON.parse(JSON.stringify(window.PMCAnalytics.sent)) : []));
    // (a board with four players seated, 8-Ball by the rack, a race to 5; full features; the analytics id so the
    // events are kept - PMCAnalytics.sent - though Google's scripts are answered empty)
    const seed = (extra, keep) => page.evaluate((names, extra, keep) => {
      localStorage.clear();
      ["onboardingSeen.v1", "boardTipsSeen.v1", "homeScreenTipSeen.v1", "migratedFromRepo.v1"].forEach((k) => localStorage.setItem("poolMasterCounter." + k, "1"));
      localStorage.setItem("poolMasterCounter.analyticsId.v1", "GTM-TEST123");
      localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full" }));
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify(Object.assign({ players: names.map((n, i) => ({ id: "2026-12-28-17000000" + i + "-kb" + i, name: n, playing: i < 2, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
        currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } }, extra || {})));
      Object.keys(keep || {}).forEach((k) => localStorage.setItem(k, keep[k]));
    }, NAMES, extra || null, keep || null);
    const open = async (file) => { await page.goto(BASE + (file || "index.html"), { waitUntil: "networkidle2" }); await sleep(900); };
    // (a plain load and a pause: networkidle2 doesn't settle once the board has run a while; a moment first, and
    // once more if the board's own address change - a sheet just closed - aborted the load)
    const reload = async () => {
      await sleep(400);
      try { await page.goto(BASE + "index.html", { waitUntil: "load" }); } catch (e) { await sleep(400); await page.goto(BASE + "index.html", { waitUntil: "load" }); }
      await sleep(1400);
    };

    await page.goto(BASE + "manifest.json");
    await seed();
    await open();
    const mod = await page.evaluate(() => window.PMCKeys && window.PMCKeys.mod());
    check("js/keys.js is loaded and this Mac's modifier is ⌃ Control", mod === "ctrl", mod);

    // ---- 👥 Players: ⌃P, the name box, a name added, again closes ----
    await chord("KeyP");
    check("⌃P opens 👥 Players with the focus in the name box", (await shown("#players-sheet-overlay")) && (await activeId()) === "players-sheet-add-name", await activeId());
    await page.keyboard.type("Vida Thorn");
    await page.keyboard.press("Enter");
    await sleep(500);
    const roster = (await state()).players.map((p) => p.name);
    check("...a name typed and Enter adds the player, as before", roster.indexOf("Vida Thorn") !== -1, roster);
    // (R1: a chord in a box does nothing)
    await page.evaluate(() => document.getElementById("players-sheet-add-name").focus());
    await chord("KeyG");
    check("⌃G with the focus in the name box: nothing (shortcuts rest while typing)", !(await shown("#game-sheet-overlay")) && (await shown("#players-sheet-overlay")));
    await chord("KeyP");
    check("⌃P again closes 👥 Players - from its name box too", !(await shown("#players-sheet-overlay")));
    // ---- 🎱 Current game settings and one popup at a time ----
    await chord("KeyG");
    check("⌃G opens 🎱 Current game settings", await shown("#game-sheet-overlay"));
    await chord("KeyP");
    check("...⌃P over it does nothing (the popup first)", (await shown("#game-sheet-overlay")) && !(await shown("#players-sheet-overlay")));
    await chord("KeyG");
    check("...⌃G closes it", !(await shown("#game-sheet-overlay")));
    // ---- ☰ Menu, ⚙️ Quick settings, ❓ Help, ⌨️ ----
    await chord("KeyM");
    check("⌃M opens ☰ Menu", await shown("#board-menu-overlay"));
    await chord("KeyM");
    check("...⌃M closes it", !(await shown("#board-menu-overlay")));
    await chord("KeyQ");
    const quickFocus = await page.evaluate(() => ({ open: !document.getElementById("quick-settings-panel").classList.contains("hidden"), inside: !!document.activeElement.closest("#quick-settings-panel") }));
    check("⌃Q opens ⚙️ Quick settings with the focus inside", quickFocus.open && quickFocus.inside, quickFocus);
    await chord("KeyQ");
    check("...⌃Q closes it", await page.evaluate(() => document.getElementById("quick-settings-panel").classList.contains("hidden")));
    await chord("KeyH");
    check("⌃H opens ❓ Help", await shown("#help-overlay"));
    await chord("KeyH");
    check("...⌃H closes it", !(await shown("#help-overlay")));
    await chord("KeyK");
    const keysSection = await page.evaluate(() => {
      const card = document.querySelector("#help-overlay .help-card"), sec = document.getElementById("help-section-keys"), header = document.querySelector("#help-overlay .help-header");
      const rows = [...document.querySelectorAll("#help-keys-list .help-keys-group li")].map((li) => li.textContent.trim());
      return { open: !document.getElementById("help-overlay").classList.contains("hidden"), at: Math.abs(card.scrollTop - (sec.offsetTop - header.offsetHeight - 8)) < 4, rows: rows.length, first: rows[0],
        intro: document.getElementById("help-keys-intro").textContent, href: document.getElementById("btn-help-keys-print").getAttribute("href"), active: document.querySelector(".help-nav-link.is-active").getAttribute("href") };
    });
    check("⌃K opens Help at ⌨️ Keyboard shortcuts: " + keysSection.rows + " rows (\"" + keysSection.first + "\"), the intro says ⌃, 🖨️ links shortcuts.html?lang=english&mod=ctrl",
      keysSection.open && keysSection.at && keysSection.rows >= 40 && /^⌃H Help$/.test(keysSection.first) && /⌃/.test(keysSection.intro) && keysSection.href === "shortcuts.html?lang=english&mod=ctrl" && keysSection.active === "#help-section-keys", keysSection);
    await chord("KeyK");
    check("...⌃K closes it", !(await shown("#help-overlay")));
    // ---- the teams ----
    await chord("KeyA");
    const teamsFocus = await page.evaluate(() => ({ open: !document.getElementById("players-sheet-overlay").classList.contains("hidden"), chip: document.activeElement === document.querySelector('input[name="players-sheet-mode"][value="teams"]') }));
    check("⌃A opens 👥 Players with the focus on the Teams chip", teamsFocus.open && teamsFocus.chip, teamsFocus);
    await chord("KeyA");
    check("...⌃A closes it", !(await shown("#players-sheet-overlay")));

    // ---- 📋 Current Session, 🔄 Games Rotations, the parts, ⌃S ----
    await chord("KeyC");
    await sleep(500);
    const session = await page.evaluate(() => { const p = document.getElementById("game-setup-panel"); return { focus: !document.getElementById("app").classList.contains("focus-mode"), open: !p.classList.contains("collapsed"), top: Math.round(p.getBoundingClientRect().top), active: document.activeElement.id }; });
    check("⌃C from the board: the full page, 📋 Current Session open at the top, the focus on its title", session.focus && session.open && Math.abs(session.top) < 80 && session.active === "btn-toggle-game-setup-panel", session);
    await chord("KeyC");
    check("...⌃C again folds it", await page.evaluate(() => document.getElementById("game-setup-panel").classList.contains("collapsed")));
    await chord("KeyR");
    await sleep(500);
    // (near the foot of the page: it can't always reach the top - its title in view, the focus on it)
    const rotation = await page.evaluate(() => { const p = document.getElementById("rotation-panel"), r = document.getElementById("btn-toggle-rotation-panel").getBoundingClientRect(); return { open: !p.classList.contains("collapsed"), inView: r.top >= 0 && r.bottom <= innerHeight, active: document.activeElement.id }; });
    check("⌃R opens 🔄 Games Rotations, its title on the screen", rotation.open && rotation.inView && rotation.active === "btn-toggle-rotation-panel", rotation);
    await chord("KeyR");
    check("...⌃R again folds it", await page.evaluate(() => document.getElementById("rotation-panel").classList.contains("collapsed")));
    await chord("Digit2");
    await sleep(400);
    const zone2 = await page.evaluate(() => ({ folded: document.getElementById("app").classList.contains("zone-settings-folded"), active: document.activeElement.id, selected: document.querySelectorAll(".is-keypad-selected").length }));
    check("⌃2 folds the 🎱 Play settings part (it was open), the focus on its bar", zone2.folded && zone2.active === "btn-zone-settings", zone2);
    await chord("Digit2");
    check("...⌃2 again unfolds it", !(await page.evaluate(() => document.getElementById("app").classList.contains("zone-settings-folded"))));
    // (a new session starts with the parts folded - ⌃C unfolded 🎱 Play settings; the ☰ part is as it was)
    const menu0 = await page.evaluate(() => document.getElementById("app").classList.contains("zone-menu-folded"));
    await chord("Digit1");
    const zone1 = await page.evaluate(() => ({ folded: document.getElementById("app").classList.contains("zone-menu-folded"), selected: document.querySelectorAll(".is-keypad-selected").length, active: document.activeElement.id }));
    check("⌃1 folds / unfolds the ☰ Menu part and picks no player on the number pad", zone1.folded !== menu0 && zone1.selected === 0 && zone1.active === "btn-zone-menu", { menu0, zone1 });
    await chord("Digit1");
    await chord("KeyS");
    await sleep(700);
    check("⌃S on the full page: back to the board", await page.evaluate(() => document.getElementById("app").classList.contains("focus-mode")));
    await chord("KeyS");
    await sleep(700);
    check("...⌃S on the board: 🔍 Show all", !(await page.evaluate(() => document.getElementById("app").classList.contains("focus-mode"))));
    await chord("KeyS");
    await sleep(700);

    // ---- 🎱 Winner Stays, ↩ Undo and the number pad ----
    await chord("KeyW");
    await sleep(300);
    const ws1 = await page.evaluate(() => ({ on: JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).currentGame.queueEnabled, banner: document.getElementById("win-banner") ? document.getElementById("win-banner").textContent : document.body.textContent }));
    check("⌃W turns 🎱 Winner Stays on and the banner says so", ws1.on === true && /Winner Stays is on/.test(ws1.banner), ws1.on);
    await chord("KeyW");
    await sleep(300);
    check("...⌃W again turns it off", (await state()).currentGame.queueEnabled === false);
    const undoBefore = await page.evaluate(() => document.getElementById("btn-board-undo").disabled);
    await chord("KeyZ");
    check("⌃Z with ↩ Undo disabled: nothing", undoBefore && (await state()).gameHistory.length === 0);
    await page.keyboard.press("1"); await sleep(250);
    await page.keyboard.press("NumpadAdd"); await sleep(800);
    const scored = (await state()).gameHistory.length;
    await page.keyboard.press("Escape"); await sleep(200);
    await chord("KeyZ");
    await sleep(500);
    check("plain 1 then + still scores a rack (" + scored + " game); ⌃Z takes it back", scored === 1 && (await state()).gameHistory.length === 0, await state());
    // (every event carries the page's own words - page, screen, page_location... - besides its own)
    const COMMON = ["page", "screen", "page_location", "page_referrer", "page_title"];
    const kbEvents = (await sent()).filter((x) => x.event === "keyboard_shortcut");
    const own = (x) => Object.keys(x.params).filter((k) => COMMON.indexOf(k) === -1).join();
    check("📊 keyboard_shortcut sent for each run, with kind only: " + kbEvents.map((x) => x.params.kind).join(", "),
      kbEvents.length >= 20 && kbEvents.every((x) => own(x) === "kind" && /^[a-z0-9_]+$/.test(x.params.kind)) && kbEvents.some((x) => x.params.kind === "zone_settings") && kbEvents.some((x) => x.params.kind === "winner_stays"), kbEvents.map(own));

    // ---- the badges ----
    const chips0 = await page.evaluate(() => [...document.querySelectorAll(".kb-chip")].filter((c) => c.getClientRects().length).length);
    check("badges: none shown by default", chips0 === 0, chips0);
    await page.evaluate(() => document.getElementById("btn-quick-settings").click());
    await sleep(200);
    await page.evaluate(() => document.getElementById("kb-badges-checkbox").click());
    await sleep(300);
    const chips1 = await page.evaluate(() => {
      const t = (s) => { const c = document.querySelector(s); return c ? c.textContent : null; };
      return { players: t("#btn-board-players .kb-chip"), zone: t("#btn-zone-settings .kb-chip"), aria: document.getElementById("btn-board-players").getAttribute("aria-keyshortcuts"), stored: localStorage.getItem("poolMasterCounter.keyBadges.v1"),
        shown: document.querySelector("#btn-board-players .kb-chip").getClientRects().length > 0, undo: !!document.querySelector("#btn-board-undo .kb-chip"), box: document.getElementById("kb-badges-row").getClientRects().length > 0 };
    });
    check("⚙️ Quick settings › ⌨️ Show keyboard shortcuts: ⌃P on 👥 Players (shown), ⌃2 on the 🎱 Play settings bar, aria-keyshortcuts Control+P, kept; none on the disabled ↩ Undo",
      chips1.players === "⌃P" && chips1.zone === "⌃2" && chips1.aria === "Control+P" && chips1.stored === "1" && chips1.shown && !chips1.undo && chips1.box, chips1);
    await page.evaluate(() => document.getElementById("btn-board-menu").click());
    await sleep(300);
    const menuChip = await page.evaluate(() => { const c = document.querySelector('#board-menu-list [data-menu-key="menu.newGame"] .kb-chip'); return c ? { text: c.textContent, shown: c.getClientRects().length > 0 } : null; });
    check("...☰ Menu › ▶️ New game carries ⌃N", menuChip && menuChip.text === "⌃N" && menuChip.shown, menuChip);
    await page.keyboard.press("Escape");
    await reload();
    await sleep(900);
    const chips2 = await page.evaluate(() => ({ on: document.documentElement.classList.contains("kb-badges"), box: document.getElementById("kb-badges-checkbox").checked, players: (document.querySelector("#btn-board-players .kb-chip") || {}).textContent }));
    check("...a reload keeps them", chips2.on && chips2.box && chips2.players === "⌃P", chips2);
    await chord("KeyH");
    const helpBox = await page.evaluate(() => document.getElementById("kb-badges-checkbox-help").checked);
    await page.evaluate(() => document.getElementById("kb-badges-checkbox-help").click());
    await sleep(300);
    const chips3 = await page.evaluate(() => ({ on: document.documentElement.classList.contains("kb-badges"), box: document.getElementById("kb-badges-checkbox").checked, chips: document.querySelectorAll(".kb-chip:not(.kb-chip-list)").length, stored: localStorage.getItem("poolMasterCounter.keyBadges.v1") }));
    check("...Help's own box is the same setting: ticked there, unticking it takes every badge away", helpBox && !chips3.on && !chips3.box && chips3.chips === 0 && chips3.stored === "0", chips3);
    await chord("KeyH");

    // ---- 🏆 the tournament page ----
    await chord("KeyT");
    await sleep(500);
    check("⌃T opens the 🏆 Tournament page", await shown("#view-tournament-page"));
    // (the setup's steps one ⌃N at a time, until Start shows)
    let steps = 0;
    while (steps < 5 && !(await shown("#btn-tournament-start"))) { await chord("KeyN"); await sleep(300); steps++; }
    const startShown = await shown("#btn-tournament-start");
    check("⌃N while setting up: the next step, " + steps + " steps to Start", startShown && steps >= 1, { steps, startShown });
    await chord("KeyN");
    await sleep(1000);
    const T0 = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.tournament.v1") || "null"));
    check("...⌃N on the last step: Start - a tournament with " + (T0 ? T0.players.length : 0) + " players", !!T0 && T0.players.length >= 2 && T0.activeMatches.length === 0, T0 && Object.keys(T0));
    await chord("KeyN");
    await sleep(1000);
    const T1 = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.tournament.v1") || "null"));
    check("...⌃N: the first match ready starts (one live match)", !!T1 && T1.activeMatches.length === 1, T1 && T1.activeMatches);
    await chord("KeyR");
    await sleep(400);
    const plusFocus = await page.evaluate(() => { const a = document.activeElement; return { plus: !!a && a.classList.contains("plus") && !!a.closest("#tournament-current-match-panel"), cls: a && a.className }; });
    check("⌃R: the focus on the live match's ＋", plusFocus.plus, plusFocus);
    await page.evaluate(() => document.activeElement.blur());
    await chord("KeyB");
    await sleep(400);
    check("⌃B: the full-screen bracket", (await page.evaluate(() => document.body.getAttribute("data-tournament-tv"))) === "bracket");
    await page.keyboard.press("Escape");
    await sleep(400);
    check("...Escape leaves it", (await page.evaluate(() => document.body.getAttribute("data-tournament-tv"))) === null);
    await chord("KeyP");
    check("⌃P on the tournament page opens 💰 Payouts", await shown("#payouts-overlay"));
    await chord("KeyP");
    check("...⌃P again closes it", !(await shown("#payouts-overlay")));
    await chord("KeyM");
    await sleep(300);
    const more = await shown("#btn-tournament-menu-abandon");
    check("⌃M on the tournament page opens ⋯ More (Abandon in it)", more);
    await page.keyboard.press("Escape");
    await sleep(300);
    await page.evaluate(() => document.getElementById("btn-quick-settings"));
    const tBadges = await page.evaluate(() => { localStorage.setItem("poolMasterCounter.keyBadges.v1", "1"); return true; });
    await reload();
    await sleep(900);
    await page.evaluate(() => document.getElementById("btn-open-tournament").click());
    await sleep(600);
    const tChips = await page.evaluate(() => ({ late: (document.querySelector("#btn-tournament-late-player .kb-chip") || {}).textContent, more: (document.querySelector("#btn-tournament-more .kb-chip") || {}).textContent, back: (document.querySelector("#btn-tournament-back .kb-chip") || {}).textContent, players: !!document.querySelector("#btn-board-players .kb-chip") }));
    check("...the tournament page's badges: ⌃L on ➕ Late player, ⌃M on ⋯ More, ⌃S on ‹ Back - the board's ⌃P kept for its return", tChips.late === "⌃L" && tChips.more === "⌃M" && tChips.back === "⌃S" && tChips.players && tBadges, tChips);
    await chord("KeyS");
    await sleep(600);
    check("⌃S on the tournament page: back to the board", (await shown("#app")) && !(await shown("#view-tournament-page")));

    // ---- 🏅 the league page ----
    await page.evaluate(() => {
      const now = Date.now();
      const league = { id: "lg1", name: "Tuesday", isOrganizer: true, format: "apa8ball", handicapSystem: "apa", useHandicap: false, handicapBaseGames: 3,
        members: [{ name: "Ann", skillLevel: 4, leaguePoints: 0, matchesPlayed: 0, matchesWon: 0 }, { name: "Ben", skillLevel: 4, leaguePoints: 0, matchesPlayed: 0, matchesWon: 0 }],
        matches: [], activeMatches: [], sessionGameCounts: {}, tableCount: 1, teams: [] };
      localStorage.setItem("poolMasterCounter.leagues.v1", JSON.stringify([league]));
      localStorage.removeItem("poolMasterCounter.tournament.v1");
    });
    await reload();
    await sleep(900);
    await chord("KeyL");
    await sleep(500);
    check("⌃L opens the 🏅 League page", await shown("#view-league-page"));
    const focus0 = await page.evaluate(() => document.getElementById("view-league-page").classList.contains("league-focus-mode"));
    await chord("KeyF");
    const focus1 = await page.evaluate(() => document.getElementById("view-league-page").classList.contains("league-focus-mode"));
    await chord("KeyF");
    const focus2 = await page.evaluate(() => document.getElementById("view-league-page").classList.contains("league-focus-mode"));
    check("⌃F toggles the league's focus mode", focus0 !== focus1 && focus0 === focus2, [focus0, focus1, focus2]);
    if (focus2) await chord("KeyF");
    await chord("KeyA");
    const memberFocus = await page.evaluate(() => !!document.activeElement.closest("#league-add-member-wrap"));
    check("⌃A: the focus in the new member's name box", memberFocus);
    await page.evaluate(() => document.activeElement.blur());
    await chord("KeyR");
    check("⌃R: the focus on the result form's Player A", (await activeId()) === "league-result-a", await activeId());
    await page.evaluate(() => document.activeElement.blur());
    await chord("KeyN");
    await sleep(600);
    const live = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.leagues.v1"))[0].activeMatches.length);
    check("⌃N starts the first table's match (one live match)", live === 1, live);
    await chord("KeyL");
    const livePlus = await page.evaluate(() => { const a = document.activeElement; return !!a && a.classList.contains("plus") && !!a.closest("#league-current-match-panel"); });
    check("⌃L on the league page: the focus on the live match's ＋", livePlus);
    await page.evaluate(() => document.activeElement.blur());
    await chord("KeyT");
    check("⌃T opens 🧙 Setup Tonight", await shown("#league-wizard-overlay"));
    await chord("KeyT");
    check("...⌃T again closes it", !(await shown("#league-wizard-overlay")));
    const lChips = await page.evaluate(() => ({ wizard: (document.querySelector("#btn-open-league-wizard .kb-chip") || {}).textContent, result: (document.querySelector('[data-kb="lResult"] .kb-chip') || {}).textContent, start: document.querySelector("#league-tables-grid .kb-chip") ? "yes" : "no" }));
    check("...the league page's badges: ⌃T on 🧙 Setup Tonight, ⌃R on ➕ Enter a result, none on a Start that can't start (the match is live)", lChips.wizard === "⌃T" && lChips.result === "⌃R" && lChips.start === "no", lChips);
    await chord("KeyS");
    await sleep(600);
    check("⌃S on the league page: back to the board", (await shown("#app")) && !(await shown("#view-league-page")));

    // ---- 🧩 hidden features: no badge, no shortcut, no row on the page ----
    await page.evaluate(() => localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "custom", off: ["rotation", "leagues"] })));
    await reload();
    await sleep(900);
    await chord("KeyS");
    await sleep(700);
    const hidden = await page.evaluate(() => ({ chip: !!document.querySelector("#btn-toggle-rotation-panel .kb-chip"), rotation: document.getElementById("rotation-panel").classList.contains("collapsed"), league: document.getElementById("view-league-page").classList.contains("hidden") }));
    await chord("KeyR");
    await chord("KeyL");
    await sleep(400);
    const hidden2 = await page.evaluate(() => ({ rotation: document.getElementById("rotation-panel").classList.contains("collapsed"), league: document.getElementById("view-league-page").classList.contains("hidden"), href: document.getElementById("btn-help-keys-print").getAttribute("href") }));
    await chord("KeyH"); await chord("KeyH");
    const href = await page.evaluate(() => document.getElementById("btn-help-keys-print").getAttribute("href"));
    check("🧩 rotation and leagues hidden: no badge on 🔄 Games Rotations, ⌃R and ⌃L do nothing, 🖨️ links the page with off=rotation,leagues",
      !hidden.chip && hidden.rotation && hidden2.rotation && hidden.league && hidden2.league && /off=rotation%2Cleagues/.test(href), { hidden, hidden2, href });
    await chord("KeyS");

    // ---- a learned clicker on P ----
    await page.evaluate(() => { localStorage.setItem("poolMasterCounter.voiceClickerKey.v1", "KeyP"); localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full" })); });
    await reload();
    await sleep(900);
    await chord("KeyP");
    const clicker = await page.evaluate(() => ({ players: !document.getElementById("players-sheet-overlay").classList.contains("hidden"), listening: !!(window.PMCVoice && window.PMCVoice.isListening()) }));
    check("a clicker learned on P: ⌃P opens 👥 Players and starts no listening", clicker.players && !clicker.listening, clicker);
    await chord("KeyP");
    await page.evaluate(() => localStorage.removeItem("poolMasterCounter.voiceClickerKey.v1"));

    // ---- an AZERTY keyboard: the letter on the keycap counts, the digit's physical key ----
    const cdp = await page.target().createCDPSession();
    const azerty = async (key, code, vk) => {
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", modifiers: 2, key: key, code: code, windowsVirtualKeyCode: vk });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers: 2, key: key, code: code, windowsVirtualKeyCode: vk });
      await sleep(400);
    };
    await azerty("a", "KeyQ", 65);
    const az1 = await page.evaluate(() => ({ open: !document.getElementById("players-sheet-overlay").classList.contains("hidden"), chip: document.activeElement === document.querySelector('input[name="players-sheet-mode"][value="teams"]') }));
    check("AZERTY: ⌃ + the key labelled A (KeyQ) opens Players on the Teams chip", az1.open && az1.chip, az1);
    await azerty("a", "KeyQ", 65);
    await chord("KeyS");
    await sleep(700);
    const menuFolded0 = await page.evaluate(() => document.getElementById("app").classList.contains("zone-menu-folded"));
    await azerty("&", "Digit1", 49);
    const menuFolded1 = await page.evaluate(() => document.getElementById("app").classList.contains("zone-menu-folded"));
    check("AZERTY: ⌃ + the 1 key (\"&\" without Shift) folds the ☰ Menu part", menuFolded0 !== menuFolded1, [menuFolded0, menuFolded1]);
    await azerty("&", "Digit1", 49);
    await chord("KeyS");

    // ---- the five languages on the board: no missing key, the Help section ----
    for (const lang of ["french", "spanish", "tagalog", "cantonese"]) {
      await page.evaluate((l) => localStorage.setItem("poolMasterCounter.language.v1", l), lang);
      await reload();
      await sleep(900);
      await chord("KeyK");
      const rows = await page.evaluate(() => document.querySelectorAll("#help-keys-list .help-keys-group li").length);
      await chord("KeyK");
      check(lang + ": ⌃K opens the ⌨️ section with " + rows + " rows", rows >= 40, rows);
    }
    await page.evaluate(() => localStorage.setItem("poolMasterCounter.language.v1", "english"));

    // ---- a phone: no box, even with the setting on ----
    await page.evaluate(() => localStorage.setItem("poolMasterCounter.keyBadges.v1", "1"));
    await page.emulate({ viewport: { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
    await reload();
    await sleep(900);
    await page.evaluate(() => document.getElementById("btn-quick-settings").click());
    await sleep(300);
    const phone = await page.evaluate(() => ({ box: document.getElementById("kb-badges-row").getClientRects().length, chips: [...document.querySelectorAll(".kb-chip")].filter((c) => c.getClientRects().length).length, on: document.documentElement.classList.contains("kb-badges") }));
    check("a phone: no ⌨️ box in ⚙️ Quick settings and no badge, the setting on all the same", phone.box === 0 && phone.chips === 0 && phone.on, phone);
    await page.close();

    // ---- Windows: Alt is the modifier ----
    const win = await browser.newPage();
    watch(win);
    await win.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, "platform", { get: () => "Win32" });
      Object.defineProperty(navigator, "userAgentData", { get: () => undefined });
      Object.defineProperty(navigator, "maxTouchPoints", { get: () => 0 });
    });
    await win.goto(BASE + "manifest.json");
    await win.evaluate((names) => {
      localStorage.clear();
      ["onboardingSeen.v1", "boardTipsSeen.v1", "homeScreenTipSeen.v1", "migratedFromRepo.v1"].forEach((k) => localStorage.setItem("poolMasterCounter." + k, "1"));
      localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full" }));
      localStorage.setItem("poolMasterCounter.keyBadges.v1", "1");
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({ players: names.map((n, i) => ({ id: "2026-12-28-17000000" + i + "-kb" + i, name: n, playing: i < 2, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
        currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } }));
    }, NAMES);
    await win.goto(BASE + "index.html", { waitUntil: "networkidle2" });
    await sleep(900);
    const winMod = await win.evaluate(() => ({ mod: window.PMCKeys.mod(), chip: (document.querySelector("#btn-board-players .kb-chip") || {}).textContent, aria: document.getElementById("btn-board-players").getAttribute("aria-keyshortcuts"), href: (document.getElementById("btn-help-keys-print") || {}).getAttribute && document.getElementById("btn-help-keys-print").getAttribute("href") }));
    await win.keyboard.down("Control"); await win.keyboard.press("KeyP"); await win.keyboard.up("Control"); await sleep(350);
    const ctrlOnWin = await win.evaluate(() => !document.getElementById("players-sheet-overlay").classList.contains("hidden"));
    await win.keyboard.down("Alt"); await win.keyboard.press("KeyP"); await win.keyboard.up("Alt"); await sleep(350);
    const altOnWin = await win.evaluate(() => !document.getElementById("players-sheet-overlay").classList.contains("hidden"));
    check("Windows (Win32): the modifier is Alt - the badge reads Alt+P (aria Alt+P), ⌃P does nothing, Alt+P opens 👥 Players", winMod.mod === "alt" && winMod.chip === "Alt+P" && winMod.aria === "Alt+P" && !ctrlOnWin && altOnWin, { winMod, ctrlOnWin, altOnWin });
    await win.keyboard.down("Alt"); await win.keyboard.press("KeyP"); await win.keyboard.up("Alt"); await sleep(200);
    // (Alt+Shift - the input language toggle on Windows - is never ours)
    await win.keyboard.down("Alt"); await win.keyboard.down("Shift"); await win.keyboard.press("KeyP"); await win.keyboard.up("Shift"); await win.keyboard.up("Alt"); await sleep(300);
    check("...Alt+Shift+P (the input-language toggle) is not a shortcut", !(await win.evaluate(() => !document.getElementById("players-sheet-overlay").classList.contains("hidden"))));
    await win.close();

    // ---- shortcuts.html ----
    const sheet = await browser.newPage();
    watch(sheet);
    await sheet.evaluateOnNewDocument(() => { window.__printed = 0; window.print = function () { window.__printed++; }; });
    const pageInfo = async (query) => {
      await sheet.goto(BASE + "shortcuts.html" + query, { waitUntil: "networkidle2" });
      await sheet.waitForFunction(() => window.shortcutsReady === true, { timeout: 5000 });
      return sheet.evaluate(() => {
        const groups = [...document.querySelectorAll("section.group")].map((s) => ({ id: s.getAttribute("data-group"), title: s.querySelector("h2").textContent, rows: [...s.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td.key .kb-chip").textContent + " " + tr.querySelector("td:last-child").textContent.trim()) }));
        const printCss = [...document.styleSheets].some((ss) => { try { return [...ss.cssRules].some((r) => r.media && /print/.test(r.media.mediaText)); } catch (e) { return false; } });
        return { lang: document.documentElement.lang, title: document.title, h1: document.querySelector("h1").textContent, legend: document.getElementById("legend").textContent, groups, printCss, mirror: document.getElementById("kb-badges-mirror").checked };
      });
    };
    const fr = await pageInfo("?lang=french&mod=ctrl");
    const frRows = fr.groups.reduce((n, g) => n + g.rows.length, 0);
    check("shortcuts.html?lang=french: lang fr, the French title, " + fr.groups.length + " groups / " + frRows + " rows, every one with a key cap, the legend names ⌃, a print stylesheet",
      fr.lang === "fr" && /Raccourcis clavier/.test(fr.title) && /Raccourcis clavier/.test(fr.h1) && fr.groups.length === 10 && frRows >= 55 && fr.groups.every((g) => g.rows.every((r) => /^(⌃|\S)/.test(r))) && /⌃/.test(fr.legend) && /contrôle/.test(fr.legend) && fr.printCss && !/Firefox/.test(fr.legend), fr);
    const frIds = fr.groups.map((g) => g.id);
    check("...the groups in order: everywhere, the board, players, the full page, other screens, tournament, league, the number pad, recording, cues",
      frIds.join() === "kb.grpEverywhere,kb.grpBoard,kb.grpPlayers,kb.grpPage,kb.grpPages,kb.grpTournament,kb.grpLeague,kb.grpPlain,kb.grpRecord,kb.grpCues", frIds);
    await sheet.click("#btn-print");
    check("...🖨️ Print calls window.print", (await sheet.evaluate(() => window.__printed)) === 1);
    const en = await pageInfo("?lang=english&mod=alt&off=rotation,leagues,recording");
    const enRows = en.groups.flatMap((g) => g.rows);
    check("shortcuts.html in English with Alt and rotation, leagues and recording hidden: Alt+P rows, no Games Rotations, no League group, no recording or cues group, the Firefox line",
      en.lang === "en" && enRows.some((r) => /^Alt\+P Players/.test(r)) && !enRows.some((r) => /Games Rotations/.test(r)) && !en.groups.some((g) => /grpLeague|grpRecord|grpCues/.test(g.id)) && /Firefox/.test(en.legend) && en.groups.some((g) => g.id === "kb.grpTournament"), { ids: en.groups.map((g) => g.id), rows: enRows.slice(0, 12) });
    for (const lang of ["spanish", "tagalog", "cantonese"]) {
      const info = await pageInfo("?lang=" + lang);
      check("shortcuts.html?lang=" + lang + ": " + info.groups.length + " groups, no English group title left", info.groups.length === 10 && !info.groups.some((g) => /^(Everywhere|The board|Tournament|League)$/.test(g.title) && lang !== "tagalog"), info.groups.map((g) => g.title));
    }
    await sheet.close();
  } finally {
    check("no page errors", errors.length === 0, errors);
    check("no missing translation key", warnings.length === 0, warnings);
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
