// The board's own controls (2026-12-04, the user: "a popup that I could trigger straight from the
// focused score board where I could manage players ... and a button to go straight to the player
// section ... go straight to the "Current session" ... the button "Game" should be a called "Current
// game settings" ... the number in the Race to should be editable ... 8-Ball (0 of 5 games) the
// number of the "5 games" should be editable ... replace with a microphone icon, smaller button ...
// in the team mode ... clicking 1 would select team 1 Luc, clicking 1 and 1 again would go to team 1
// bob ... wait 1/4 second before annoncing anything ... I want to be able to change this delay"):
// - the top bar (later the same day, the user: "all the buttons at the top should be under one drop
//   down menu called quick settings"): ⚙️ Quick settings, 🔍 Show all beside it (2026-12-05: "beside the
//   menu in the scoreboard I want a show all button") and the line; its drop-down 🎤 Voice Control first
//   ("at the top of the drop down menu and it should not be a primary button"), ☰ Menu, ↩ Undo, 👥
//   Players, 📋 Current Session, 🎱 Current game settings, 🎱 Winner Stays; Escape or a tap elsewhere
//   closes it; no Miss / Safety / Foul row on the board;
// - "Race to [5]" typed in the top bar - in the line's own font and colour - is the race; the
//   rotation's "(0 of [5] games)" typed on the board is its every;
// - 📋 Current Session opens that panel; 👥 Players: everyone, Playing / Standby, Individual /
//   Teams, team letters, Winner Stays, someone new added, 👥 More player controls… to the section;
// - Teams, the number pad: 1 = team 1's first player, 1 again the next, round; 2 = team 2; each
//   player of a team wears its number; said a quarter second after - a team switch the whole
//   sentence and the player, the same team the player alone, quick presses only the last;
// - 🔊 Audio Score's ⏱ wait changes that;
// - no page errors.
// Its own file server on 4357.
// usage: node tests/probe_board_players.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4357, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ID = { bob: "2026-12-04-1-bob", luc: "2026-12-04-2-luc", kim: "2026-12-04-3-kim", jo: "2026-12-04-4-jo", ann: "2026-12-04-5-ann" };
const player = (key, name, teamId, playing) => ({ id: ID[key], name: name, playing: playing, balls: 0, teamId: teamId });
// 8-Ball, race to 5, rotating with 9-Ball every 5 games; Kim v Jo, Ann waiting
function rackBoard() {
  return JSON.stringify({
    players: [player("kim", "Kim", null, true), player("jo", "Jo", null, true), player("ann", "Ann", null, false)],
    queue: [ID.ann], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: true }, raceToWinsTarget: 5,
    rotation: { enabled: true, order: [{ gameType: "8ball", target: 1, unit: "rack" }, { gameType: "9ball", target: 1, unit: "rack" }], every: 5 }
  });
}
function teamPoints() {
  return JSON.stringify({
    players: [player("bob", "Bob", "A", true), player("luc", "Luc", "A", true), player("kim", "Kim", "B", true), player("jo", "Jo", "B", true)],
    queue: [], playerWins: {}, teamWins: { A: 0, B: 0 }, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "straight", target: 50, unit: "points", mode: "teams", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
  });
}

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
  await page.setViewport({ width: 1280, height: 860 });
  await page.evaluateOnNewDocument(() => {
    window.__said = [];
    if (window.speechSynthesis) window.speechSynthesis.speak = function (u) { window.__said.push(u.text); };
  });
  const open = async (state, extra) => {
    await page.goto(BASE + "manifest.json");
    await page.evaluate((state, extra) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
      localStorage.setItem("poolMasterCounter.state.v2", state);
      Object.keys(extra || {}).forEach((k) => localStorage.setItem(k, extra[k]));
    }, state, extra);
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.getElementById("app").classList.contains("focus-mode"), { timeout: 10000 });
    await sleep(500);
    await page.evaluate(() => { const b = document.getElementById("win-banner"); if (b) b.classList.add("hidden"); });
  };
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")));

  // ---- the top bar: ⚙️ Quick settings and the line, every button in its drop-down ----
  await open(rackBoard());
  const shown = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length).map((b) => b.id || b.className), sel);
  const barButtons = await shown("#board-topbar button, #board-topbar label");
  const panel = () => page.evaluate(() => { const p = document.getElementById("quick-settings-panel"); return { open: !!p.getClientRects().length, expanded: document.getElementById("btn-quick-settings").getAttribute("aria-expanded"), items: [...p.querySelectorAll("button, label")].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim().replace(/\s+/g, " ")) }; });
  const closed = await panel();
  check("the top bar: ⚙️ Quick settings and 🔍 Show all beside it (and the line), its drop-down closed", JSON.stringify(barButtons) === '["btn-quick-settings","btn-board-show-all"]' && /Quick settings/.test(await page.evaluate(() => document.getElementById("btn-quick-settings").textContent)) && !closed.open && closed.expanded === "false", { barButtons, closed });
  await page.click("#btn-quick-settings");
  const opened = await panel();
  check("...opened: (🎤 Voice Control first, where speech is understood) ☰ Menu, ↩ Undo, 👥 Players, 🍺 Bar mode, 🧩 Select App Features, 📋 Current Session, 🎱 Current game settings, 🎱 Winner Stays, ⌨️ Show keyboard shortcuts", opened.open && opened.expanded === "true" && opened.items.join("|").replace(/^🎤 Voice Control\|/, "").replace(/\|⏹ Stop the race$/, "") === "☰Menu|↩ Undo|👥Players|🍺Bar mode|🧩Select App Features|📋Current Session|🎱Current game settings|🎱 Winner Stays - the loser goes to the back of the line|⌨️ Show keyboard shortcuts", opened);
  const mic = await page.evaluate(() => document.getElementById("btn-voice-hold").textContent.trim());
  check("...🎤 says \"🎤 Voice Control\" there (shown where speech is understood)", mic === "🎤 Voice Control", mic);
  if (OUT) await page.screenshot({ path: path.join(OUT, "board_quick_settings.png") });
  await page.keyboard.press("Escape"); await sleep(150);
  const afterEsc = await panel();
  await page.click("#btn-quick-settings"); await page.mouse.click(700, 500); await sleep(150);
  const afterOutside = await panel();
  check("...Escape closes it, a tap elsewhere too", !afterEsc.open && !afterOutside.open && afterOutside.expanded === "false", { afterEsc, afterOutside });
  // (the board as the user plays it: breaks, fouls & innings tracked - its row of buttons not on the board)
  await open(rackBoard().replace('"queueEnabled":true}', '"queueEnabled":true,"trackEvents":true}'));
  const events = await page.evaluate(() => ({ tracked: JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).currentGame.trackEvents, rendered: !document.getElementById("event-bar").classList.contains("hidden"), shown: !!document.getElementById("event-bar").getClientRects().length }));
  check("breaks, fouls & innings tracked: no Miss / Safety / Foul row at the bottom of the board", events.tracked === true && events.rendered && !events.shown, events);
  if (OUT) await page.screenshot({ path: path.join(OUT, "board_topbar.png") });

  // ---- "Race to [5]" in the top bar ----
  const race = await page.evaluate(() => {
    const input = document.querySelector("#board-status .title-number-input"), line = document.getElementById("board-status");
    if (!input) return null;
    const a = getComputedStyle(input), b = getComputedStyle(line), part = input.parentNode;
    return { value: input.value, around: part.textContent, font: [a.fontSize, a.fontWeight, a.color], line: [b.fontSize, b.fontWeight, b.color], bg: a.backgroundColor, w: Math.round(input.getBoundingClientRect().width) };
  });
  check("the top bar's \"Race to 5\": the 5 a box, in the line's own size, weight and colour", race && race.value === "5" && /Race to/.test(race.around) && JSON.stringify(race.font) === JSON.stringify(race.line) && race.w < 60, race);
  await page.click("#board-status .title-number-input");
  await sleep(150); // (a tap selects the number - typing replaces it)
  await page.keyboard.type("7");
  await page.keyboard.press("Enter");
  await sleep(500);
  let s = await st();
  check("...7 typed (Enter): the race is to 7 - Current Session's box too, the line says 7", s.raceToWinsTarget === 7 && (await page.evaluate(() => document.getElementById("race-to-wins").value)) === "7" && (await page.evaluate(() => document.querySelector("#board-status .title-number-input").value)) === "7", { race: s.raceToWinsTarget });

  // ---- the rotation's "(0 of [5] games)" on the board ----
  const rot = await page.evaluate(() => {
    const input = document.querySelector("#rotation-position-text .title-number-input"), line = document.getElementById("rotation-position-text");
    if (!input) return null;
    const a = getComputedStyle(input), b = getComputedStyle(line);
    return { shown: !!input.offsetParent, value: input.value, text: line.textContent, font: [a.fontSize, a.fontWeight, a.color], line: [b.fontSize, b.fontWeight, b.color], bg: a.backgroundColor, raceBg: getComputedStyle(document.querySelector("#board-status .title-number-input")).backgroundColor };
  });
  check("the rotation's \"(0 of 5 games)\" on the board: the 5 a box, the sentence's size and colour, the same box as the race's",
    rot && rot.shown && rot.value === "5" && /\(0 of\s*games\)/.test(rot.text) && JSON.stringify(rot.font) === JSON.stringify(rot.line) && rot.bg === rot.raceBg, rot);
  await page.click("#rotation-position-text .title-number-input");
  await sleep(150);
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  await sleep(500);
  s = await st();
  check("...3 typed: the game changes every 3", s.rotation.every === 3 && (await page.evaluate(() => document.querySelector("#rotation-position-text .title-number-input").value)) === "3", s.rotation);
  if (OUT) await page.screenshot({ path: path.join(OUT, "board_numbers.png") });

  // ---- 📋 Current Session ----
  await page.click("#btn-quick-settings"); await page.click("#btn-board-session");
  await sleep(700);
  const sess = await page.evaluate(() => {
    const p = document.getElementById("game-setup-panel"), r = p.getBoundingClientRect();
    return { focus: document.getElementById("app").classList.contains("focus-mode"), open: !p.classList.contains("collapsed"), top: Math.round(r.top), h: innerHeight };
  });
  check("📋 Current Session: that panel, open, on screen", !sess.focus && sess.open && sess.top >= -5 && sess.top < sess.h / 2, sess);
  await page.click("#btn-back-to-board");
  await sleep(1300); // (the one-second change to the board, over: it takes no tap till then)

  // ---- 👥 Players ----
  await page.click("#btn-quick-settings"); await page.click("#btn-board-players");
  await sleep(300);
  const rows = () => page.evaluate(() => [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].map((li) => ({
    name: li.querySelector(".players-sheet-name").firstChild.textContent, where: (li.querySelector(".players-sheet-where") || {}).textContent || "", playing: li.querySelector(".btn-playing").textContent, letters: [...li.querySelectorAll(".team-toggle button")].map((b) => b.textContent + (b.classList.contains("is-selected") ? "*" : "")).join("")
  })));
  let r = await rows();
  check("👥 Players: Kim, Jo playing, then Ann #1 in line; Winner Stays ticked, Individual",
    JSON.stringify(r.map((x) => [x.name, x.playing, x.where])) === JSON.stringify([["Kim", "Playing", ""], ["Jo", "Playing", ""], ["Ann", "Standby", "#1 in line"]]) &&
    (await page.evaluate(() => document.getElementById("players-sheet-winner-stays").checked && [...document.getElementsByName("players-sheet-mode")].find((x) => x.checked).value === "individual")), r);
  if (OUT) await page.screenshot({ path: path.join(OUT, "board_players_sheet.png") });
  await page.evaluate(() => [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].find((li) => li.dataset.playerId && li.textContent.indexOf("Jo") === 0).querySelector(".btn-playing").click());
  await sleep(400);
  s = await st();
  r = await rows();
  check("...Jo to Standby: Ann comes in (Winner Stays), Jo waits - the sheet says so", !s.players.find((p) => p.name === "Jo").playing && s.players.find((p) => p.name === "Ann").playing && r.find((x) => x.name === "Jo").playing === "Standby", { r, players: s.players.map((p) => p.name + ":" + p.playing) });
  await page.type("#players-sheet-add-name", "Zed");
  await page.click("#players-sheet-add-form button[type=submit]");
  await sleep(400);
  r = await rows();
  check("...Zed added - waiting, #2 in line, his button what it does (⬆ Next up)", r.some((x) => x.name === "Zed" && x.playing === "⬆ Next up" && x.where === "#2 in line") && (await st()).players.some((p) => p.name === "Zed"), r);
  // 🏠 Gone home (2026-12-08, the UX test: "Standby" read as "out" and sent Lou to the front of the line): out of the
  // line, still on the roster; ↩ Back - at the end of the line
  const rowBtn = (name, cls) => page.evaluate((name, cls) => { const li = [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].find((x) => x.querySelector(".players-sheet-name").firstChild.textContent === name); li.querySelector(cls).click(); }, name, cls);
  await rowBtn("Jo", ".btn-gone-home");
  await sleep(400);
  r = await rows();
  s = await st();
  const nextUp = await page.evaluate(() => document.getElementById("board-status").textContent);
  // (out of the live sheet unless searched since 2026-12-09 - the signed-in night test, C8: "🏠 1 gone home - type their
  // name to find them"; typed, Jo is there with ↩ Back - see probe_table_ui)
  const goneNote = await page.evaluate(() => (document.querySelector("#players-sheet-list .players-sheet-gone-note") || {}).textContent || "");
  check("...🏠 Gone home on Jo: out of the line (Zed #1 now) and out of the sheet (“" + goneNote + "”), still on the roster - " + JSON.stringify(r.map((x) => [x.name, x.where, x.playing])),
    !r.some((x) => x.name === "Jo") && /1 gone home/.test(goneNote) && r.find((x) => x.name === "Zed").where === "#1 in line" && s.players.some((p) => p.name === "Jo" && p.away) && !/Jo/.test(nextUp.replace(/Next up:.*?Zed/, "")), { r, nextUp, goneNote });
  await page.type("#players-sheet-add-name", "Jo");
  await sleep(300);
  r = await rows();
  check("...“Jo” typed in the box: Jo there - 🏠 gone home, ↩ Back", r.find((x) => x.name === "Jo") && r.find((x) => x.name === "Jo").where === "🏠 gone home" && r.find((x) => x.name === "Jo").playing === "↩ Back", r);
  await rowBtn("Jo", ".btn-playing");
  await sleep(400);
  r = await rows();
  check("...↩ Back: Jo at the end of the line again (#2)", r.find((x) => x.name === "Jo").where === "#2 in line" && !(await st()).players.find((p) => p.name === "Jo").away, r);
  await page.evaluate(() => [...document.getElementsByName("players-sheet-mode")].find((x) => x.value === "teams").click());
  await sleep(500);
  s = await st();
  r = await rows();
  check("...Teams: the session in Teams, each player at the table with the team letters", s.currentGame.mode === "teams" && r.filter((x) => x.playing === "Playing").every((x) => /A|B/.test(x.letters)), { mode: s.currentGame.mode, r });
  const someone = r.find((x) => x.playing === "Playing");
  const otherLetter = /A\*/.test(someone.letters) ? "B" : "A";
  await page.evaluate((name, letter) => [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].find((li) => li.querySelector(".players-sheet-name").firstChild.textContent === name).querySelectorAll(".team-toggle button").forEach((b) => { if (b.textContent === letter) b.click(); }), someone.name, otherLetter);
  await sleep(400);
  s = await st();
  check("...a letter tapped: " + someone.name + " on team " + otherLetter, s.players.find((p) => p.name === someone.name).teamId === otherLetter, s.players.map((p) => p.name + ":" + p.teamId));
  await page.click("#btn-players-sheet-more");
  await sleep(700);
  const more = await page.evaluate(() => ({ sheet: document.getElementById("players-sheet-overlay").classList.contains("hidden"), focus: document.getElementById("app").classList.contains("focus-mode"), open: !document.getElementById("players-panel").classList.contains("collapsed") }));
  check("...👥 More player controls…: the Players section, open (the sheet closed)", more.sheet && !more.focus && more.open, more);

  // ---- Teams: the number pad goes round each team's players ----
  await open(teamPoints(), { "poolMasterCounter.keypadSpeechEnabled.v1": "1" });
  const badges = await page.evaluate(() => [...document.querySelectorAll("#scoreboard .team-credit-chip")].map((c) => c.textContent));
  check("each player wears their team's number: Bob 1, Luc 1, Kim 2, Jo 2", badges.join() === "Bob1,Luc1,Kim2,Jo2", badges);
  const teamsTop = await page.evaluate(() => ({ header: document.querySelectorAll(".teams-header").length, first: document.getElementById("scoreboard").firstElementChild.className }));
  check("...no \"Bob & Luc 0 – 0 Kim & Jo\" line over the cards (.teams-header): the cards first", teamsTop.header === 0 && /team-card/.test(teamsTop.first), teamsTop);
  const picked = () => page.evaluate(() => { const c = document.querySelector('#scoreboard .team-credit-chip[aria-pressed="true"]'); return c ? c.textContent.replace(/\d+$/, "") : null; });
  const heard = () => page.evaluate(() => window.__said.splice(0));
  await heard();
  await page.keyboard.press("1");
  await sleep(100);
  const early = await page.evaluate(() => window.__said.length);
  await sleep(600);
  let words = await heard();
  check("1: Bob picked - nothing said for a quarter second, then \"Bob and Luc Playing, 0 points\", \"Bob\"", (await picked()) === "Bob" && early === 0 && JSON.stringify(words) === JSON.stringify(["Bob and Luc Playing, 0 points", "Bob"]), { picked: await picked(), early, words });
  await page.keyboard.press("1");
  await sleep(700);
  words = await heard();
  check("1 again: Luc - \"Luc\" alone (the same team)", (await picked()) === "Luc" && JSON.stringify(words) === JSON.stringify(["Luc"]), { picked: await picked(), words });
  for (let i = 0; i < 3; i++) { await page.keyboard.press("1"); await sleep(60); }
  await sleep(700);
  words = await heard();
  check("1-1-1 quickly: round to Bob, Luc, Bob - only the last said: \"Bob\"", (await picked()) === "Bob" && JSON.stringify(words) === JSON.stringify(["Bob"]), { picked: await picked(), words });
  await page.keyboard.press("2");
  await sleep(700);
  words = await heard();
  check("2: Kim - a team switch: the whole sentence, then \"Kim\"", (await picked()) === "Kim" && JSON.stringify(words) === JSON.stringify(["Bob and Luc, total 0 points", "Kim and Jo Playing, 0 points", "Kim"]), { picked: await picked(), words });
  await page.keyboard.press("2");
  await sleep(60);
  await page.keyboard.press("1");
  await sleep(700);
  words = await heard();
  check("2 then 1 quickly: Jo, then Bob - only Bob, the whole sentence (from Kim's team)", (await picked()) === "Bob" && JSON.stringify(words) === JSON.stringify(["Kim and Jo, total 0 points", "Bob and Luc Playing, 0 points", "Bob"]), { picked: await picked(), words });

  // ---- 🔊 Audio Score: ⏱ the wait ----
  await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
  await sleep(300);
  await page.evaluate(() => document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.audioScore"]').click());
  await sleep(300);
  const delayBox = await page.evaluate(() => { const i = document.getElementById("keypad-speech-delay"); return i && i.offsetParent ? i.value : null; });
  check("🔊 Audio Score: ⏱ Wait before speaking - 0.25 seconds", delayBox === "0.25", delayBox);
  await page.evaluate(() => { const i = document.getElementById("keypad-speech-delay"); i.value = "1"; i.dispatchEvent(new Event("change", { bubbles: true })); });
  await sleep(200);
  check("...1 typed: kept", (await page.evaluate(() => localStorage.getItem("poolMasterCounter.keypadSpeechDelay.v1"))) === "1");
  if (OUT) await page.screenshot({ path: path.join(OUT, "board_audio_score.png") });
  await page.click("#btn-board-menu-close");
  await sleep(300);
  await heard();
  await page.keyboard.press("1");
  await sleep(600);
  const notYet = (await heard()).length;
  await sleep(900);
  words = await heard();
  check("...then 1: nothing at 0.6 s, \"Luc\" by 1.5 s", notYet === 0 && JSON.stringify(words) === JSON.stringify(["Luc"]), { notYet, words });

  check("no page errors", !errors.length, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
