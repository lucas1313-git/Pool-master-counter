// First launch in three taps (P16), from empty storage at 1180x820:
// - one screen: two names, game chips (8, 9, 10, Straight, One Pocket), a race stepper (5), Start -
//   and no email, phone or rating asked anywhere;
// - "Kim", "Jo", Start: a scorable 8-Ball race to 5 on the board in 1 tap (at most 3 allowed);
// - then two tips on the board, once - each beside what it points at (the +, ⚙️ Quick settings);
//   Got it, and a restart shows neither the first screen nor the tips again;
// - 9-Ball chip and the race stepper (+1): a 9-Ball race to 6;
// - nothing typed: "Player 1" v "Player 2";
// - under it: More setups opens the Setup Wizard, Restore a backup opens the restore;
// - the wizard is in ☰ Menu › More; a player's page offers 📇 Email & phone (the Contact Sheet, at
//   their row);
// - (the checks above on 🧩 Full; since 2026-12-09 a new device starts on 🌱 Basic:) the first screen says so
//   with ✨ Show everything, no More setups, no tips on the board; ✨ Show everything - Full, More setups back;
//   a device with players already keeps Full;
// - no page errors.
// Its own file server on 4269.
// usage: node tests/probe_first_launch.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = +process.env.PORT || 4269, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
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
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  let page = null, taps = 0;
  // (full: 🧩 Full picked already - the whole app's first launch; else a brand-new device, on 🌱 Basic)
  const open = async (basic) => {
    if (page) await page.close();
    page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewport({ width: 1180, height: 820, hasTouch: true });
    await page.goto(BASE + "manifest.json");
    await page.evaluate((basic) => { localStorage.clear(); if (!basic) localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full", off: [] })); }, !!basic);
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await sleep(1200);
    taps = 0;
  };
  const tap = async (sel) => { taps++; await page.click(sel); await sleep(400); };
  const shown = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); return !!(e && !e.classList.contains("hidden") && e.getClientRects().length); }, sel);
  const asked = () => page.evaluate(() => [...document.querySelectorAll('input[type="email"], input[type="tel"], #onboarding-rating-input, #new-player-rating')].filter((e) => e.getClientRects().length && e.offsetParent !== null).map((e) => e.id || e.type));

  // ---- the first screen ----
  await open();
  const first = await page.evaluate(() => ({
    shown: !document.getElementById("first-run-overlay").classList.contains("hidden"),
    oldWelcome: !document.getElementById("onboarding-overlay").classList.contains("hidden"),
    names: [document.getElementById("first-run-p1").placeholder, document.getElementById("first-run-p2").placeholder],
    games: [...document.querySelectorAll('input[name="first-run-game"]')].map((r) => r.closest("label").textContent.trim()),
    race: document.getElementById("first-run-race").value
  }));
  check("first launch: one screen - two names, the games (8, 9, 10, Straight, One Pocket), race 5 - not the old welcome", first.shown && !first.oldWelcome && first.names.join() === "Player 1,Player 2" && first.games.join() === "8-Ball,9-Ball,10-Ball,Straight Pool,One Pocket" && first.race === "5", first);
  check("...no email, phone or rating asked", (await asked()).length === 0, await asked());
  if (OUT) await page.screenshot({ path: path.join(OUT, "first_screen.png") });
  await page.type("#first-run-p1", "Kim");
  await page.type("#first-run-p2", "Jo");
  await tap("#btn-first-run-start");
  await sleep(500);
  const board = await page.evaluate(() => ({
    focus: document.getElementById("app").classList.contains("focus-mode") && !document.getElementById("app").classList.contains("hidden"),
    names: [...document.querySelectorAll("#scoreboard .player-name")].map((n) => n.textContent.replace(/\d.*$/, "").trim()),
    line: [...document.getElementById("board-status").childNodes].map(function f(n) { return n.nodeType === 3 ? n.textContent : n.tagName === "INPUT" ? n.value : [...n.childNodes].map(f).join(""); }).join(""),
    plus: [...document.querySelectorAll("#scoreboard .btn-ball.plus")].filter((b) => !b.disabled).length
  }));
  check("\"Kim\", \"Jo\", Start: a scorable 8-Ball race to 5 on the board in " + taps + " tap(s) - at most 3", taps <= 3 && board.focus && board.names.join() === "Kim,Jo" && /^8-Ball · Race to 5/.test(board.line) && board.plus === 2, { taps, board });
  // (one at a time since 2026-12-08: ✏️ the name, then +, then ⚙️ - Next, Next, Got it)
  const tipNow = () => page.evaluate(() => {
    const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
    const visible = [...document.querySelectorAll("#board-tips .board-tip")].filter((t) => !t.classList.contains("hidden")).map((t) => t.id);
    const plus = document.querySelector("#scoreboard .btn-ball.plus").getBoundingClientRect(), quick = document.getElementById("btn-quick-settings").getBoundingClientRect();
    const name = document.querySelector("#scoreboard .player-name-text").getBoundingClientRect();
    return { shown: !document.getElementById("board-tips").classList.contains("hidden"), visible, button: document.getElementById("btn-board-tips-ok").textContent,
      tip: visible.length ? box(visible[0]) : null, targets: { name: { b: name.bottom, l: name.left, r: name.right }, plus: { t: plus.top, l: plus.left, r: plus.right }, quick: { b: quick.bottom, l: quick.left, r: quick.right } } };
  });
  const near = (tip, x1, x2) => tip.r > x1 - 40 && tip.l < x2 + 40;
  const t1 = await tipNow();
  if (OUT) await page.screenshot({ path: path.join(OUT, "first_tips.png") });
  await page.click("#btn-board-tips-ok");
  await sleep(200);
  const t2 = await tipNow();
  await page.click("#btn-board-tips-ok");
  await sleep(200);
  const t3 = await tipNow();
  check("...then the tips one at a time: \"✏️ Tap a name to change it\" under the name (Next), \"Tap + to score\" just above a + (Next), \"⚙️ Undo, the game's settings and the menu are here\" under ⚙️ Quick settings (Got it)",
    t1.shown && t1.visible.join() === "board-tip-name" && t1.button === "Next" && t1.tip.t >= t1.targets.name.b && near(t1.tip, t1.targets.name.l, t1.targets.name.r) &&
    t2.visible.join() === "board-tip-plus" && t2.button === "Next" && t2.tip.b <= t2.targets.plus.t && t2.targets.plus.t - t2.tip.b < 40 && near(t2.tip, t2.targets.plus.l, t2.targets.plus.r) &&
    t3.visible.join() === "board-tip-quick" && t3.button === "Got it" && t3.tip.t >= t3.targets.quick.b && near(t3.tip, t3.targets.quick.l, t3.targets.quick.r), { t1, t2, t3 });
  await page.click("#btn-board-tips-ok");
  await sleep(300);
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await sleep(1200);
  const again = { first: await shown("#first-run-overlay"), tips: await shown("#board-tips"), names: await page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-name")].length) };
  check("...Got it - and a restart shows neither again (the board, Kim v Jo)", !again.first && !again.tips && again.names === 2, again);

  // ---- 9-Ball, race 6 ----
  await open();
  await page.type("#first-run-p1", "Ann");
  await page.type("#first-run-p2", "Bob");
  await tap('input[name="first-run-game"][value="9ball"]');
  await tap('.first-run-step[data-step="1"]');
  await tap("#btn-first-run-start");
  const nine = await page.evaluate(() => [...document.getElementById("board-status").childNodes].map(function f(n) { return n.nodeType === 3 ? n.textContent : n.tagName === "INPUT" ? n.value : [...n.childNodes].map(f).join(""); }).join(""));
  check("9-Ball chip, race stepper +1, Start (3 taps): a 9-Ball race to 6", taps === 3 && /^9-Ball · Race to 6/.test(nine), { taps, nine });

  // ---- nothing typed ----
  await open();
  await tap("#btn-first-run-start");
  const defaults = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).players.filter((p) => p.playing).map((p) => p.name));
  check("nothing typed, Start: \"Player 1\" v \"Player 2\"", defaults.join() === "Player 1,Player 2", defaults);

  // ---- under it ----
  await open();
  await page.click("#btn-first-run-more");
  await sleep(500);
  check("More setups: the Setup Wizard", await shown("#wizard-overlay"));
  await open();
  await page.click("#btn-first-run-restore");
  await sleep(600);
  check("Restore a backup: the restore opens", await shown("#bk-restore-overlay"));

  // ---- the wizard in the menu; contact details later ----
  await open();
  await page.click("#btn-first-run-start");
  await sleep(900);
  // (the tips one at a time: Next, Next, Got it)
  await page.evaluate(() => { const t = document.getElementById("btn-board-tips-ok"); for (let i = 0; i < 3 && !document.getElementById("board-tips").classList.contains("hidden"); i++) t.click(); });
  await sleep(200);
  await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
  await sleep(200);
  await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((b) => b.dataset.menuKey === "menu.wizard").click());
  await sleep(500);
  check("☰ Menu › Data & help › Game Setup Wizard", await shown("#wizard-overlay"));
  await page.evaluate(() => { document.getElementById("wizard-overlay").classList.add("hidden"); });
  await page.evaluate(() => document.querySelector("#scoreboard .player-name").click());
  await page.evaluate(() => { window.__openStats = true; });
  await page.evaluate(() => document.querySelector(".player-link-icon") && document.querySelector(".player-link-icon").click());
  await sleep(600);
  const onPage = await shown("#view-player-page");
  await page.evaluate(() => document.getElementById("btn-player-page-contact").click());
  await sleep(600);
  const contact = await page.evaluate(() => ({ sheet: !document.getElementById("view-contact-sheet-page").classList.contains("hidden"), row: [...document.querySelectorAll(".contact-sheet-row")].some((li) => li.dataset.name === "Player 1") }));
  check("a player's page: 📇 Email & phone opens the Contact Sheet at their row", onPage && contact.sheet && contact.row, { onPage, contact });

  // ---- 🌱 a brand-new device starts on Basic ----
  await open(true);
  const simple = await page.evaluate(() => ({
    preset: JSON.parse(localStorage.getItem("poolMasterCounter.features.v1") || "{}").preset,
    note: !document.getElementById("first-run-simple-note").classList.contains("hidden") && document.getElementById("first-run-simple-note").textContent,
    everything: document.getElementById("btn-first-run-everything").getClientRects().length > 0,
    more: document.getElementById("btn-first-run-more").getClientRects().length > 0
  }));
  check("a brand-new device: 🌱 Basic - the first screen says so, ✨ Show everything under Start, no More setups", simple.preset === "basic" && /starts simple/.test(simple.note || "") && simple.everything && !simple.more, simple);
  await page.type("#first-run-p1", "Kim");
  await page.type("#first-run-p2", "Jo");
  await page.click("#btn-first-run-start");
  await sleep(900);
  const basicBoard = await page.evaluate(() => ({ tips: !document.getElementById("board-tips").classList.contains("hidden"), names: [...document.querySelectorAll("#scoreboard .player-name-text")].map((n) => n.textContent) }));
  await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
  await sleep(300);
  const menuKeys = await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].map((b) => b.dataset.menuKey).filter(Boolean));
  check("...Start: the board (Kim v Jo), no tips; ☰ Menu has ✨ Show everything, 🌐 Language and 🔠 Text size", !basicBoard.tips && basicBoard.names.join() === "Kim,Jo" && menuKeys.indexOf("menu.showEverything") !== -1 && !!(await page.$("#menu-language-select")) && !!(await page.$("#board-menu-list .text-size-pick")), { basicBoard, menuKeys });
  await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((b) => b.dataset.menuKey === "menu.showEverything").click());
  await sleep(400);
  const full = await page.evaluate(() => ({ preset: JSON.parse(localStorage.getItem("poolMasterCounter.features.v1")).preset, leaderboard: document.getElementById("btn-open-leaderboard") && getComputedStyle(document.getElementById("btn-open-leaderboard")).display !== "none" }));
  check("...✨ Show everything: 🧩 Full", full.preset === "full", full);
  await open(true);
  await page.click("#btn-first-run-everything");
  await sleep(400);
  const fromFirst = await page.evaluate(() => ({ preset: JSON.parse(localStorage.getItem("poolMasterCounter.features.v1")).preset, more: document.getElementById("btn-first-run-more").getClientRects().length > 0, note: document.getElementById("first-run-simple-note").classList.contains("hidden") }));
  check("...or on the first screen: ✨ Show everything - Full, More setups back, the note gone", fromFirst.preset === "full" && fromFirst.more && fromFirst.note, fromFirst);
  // (a device in use - players, but never past the first screen: its own way, Full)
  if (page) await page.close();
  page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewport({ width: 1180, height: 820 });
  await page.goto(BASE + "manifest.json");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({ players: [{ id: "a", name: "Ann", playing: true, balls: 0 }, { id: "b", name: "Bob", playing: true, balls: 0 }], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } })); });
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await sleep(1200);
  const inUse = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.features.v1") || "null"));
  check("a device with players already: not switched to Basic", !inUse || inUse.preset === "full", inUse);

  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack)); process.exit(1); });
