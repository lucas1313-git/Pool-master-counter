// Team play (2026-12-04, the user: "add to team too. also when we are playing team straight pool, or
// any point based game, the voice should annonce the team names or the team name if there is one,
// not the selected player in the team. also make sure both players are granted the points, or the
// longest run but this longest run should be different than a single player longest run and should
// be recorded in the team results in the Leaderboard. in the current session panel, i would like to
// be able to see and choose team vs individual, also add the following checkbox: winner stays on,
// team rotation"):
// - Current Session: Individual / Teams, 🎱 Winner Stays and 🔁 Rotating Teams - the same switches as
//   the Players section's (Rotating Teams off and greyed in Individual);
// - team Straight Pool, Bob & Luc v Kim & Jo (🏷️ Sharks): the voice says "Bob and Luc" / "Sharks",
//   never one player; a teammate picked says their name alone; the team's run goes on whoever pots, its
//   badge on the team's card, kept as the pair's team run - not in Bob's or Luc's own records nor
//   the night's best run; the other team scoring ends it; Leaderboard › Teams lists it;
// - ✏️ Fix a score in Teams: a row per team (at the table, then waiting), − takes back that pair's
//   last win (asked first), + "Who did Ann & Eve beat?" puts a team game on record (rated), a rack
//   that would win the race refused; nobody changes seats;
// - no page errors.
// Its own file server on 4355.
// usage: node tests/probe_team_play.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4355, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// (ids the app keeps as they are - see migratePlayerIdsToDateFormat)
const ID = { bob: "2026-12-04-1-bob", luc: "2026-12-04-2-luc", kim: "2026-12-04-3-kim", jo: "2026-12-04-4-jo", ann: "2026-12-04-5-ann", eve: "2026-12-04-6-eve" };
const pair = (a, b) => [ID[a], ID[b]].sort().join("|");
const player = (key, name, teamId, playing) => ({ id: ID[key], name: name, playing: playing, balls: 0, teamId: teamId });

function individualBoard() {
  return JSON.stringify({
    players: [player("bob", "Bob", null, true), player("luc", "Luc", null, true), player("kim", "Kim", null, true), player("jo", "Jo", null, true)],
    queue: [], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "straight", target: 50, unit: "points", mode: "individual", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
  });
}
function straightPoolTeams() {
  return JSON.stringify({
    players: [player("bob", "Bob", "A", true), player("luc", "Luc", "A", true), player("kim", "Kim", "B", true), player("jo", "Jo", "B", true)],
    queue: [], playerWins: {}, teamWins: { A: 0, B: 0 }, comboWins: {}, teamSlotCombo: { A: pair("bob", "luc"), B: pair("kim", "jo") }, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "straight", target: 50, unit: "points", mode: "teams", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
  });
}
// 8-Ball, race to 5, three teams with Winner Stays: Bob & Luc 4, Kim & Jo 1 at the table, Ann & Eve 1 waiting
function threeTeams() {
  const now = Date.now();
  const g = (min, w, wt, l) => ({ ts: new Date(now - min * 60000).toISOString(), raceId: "race-1", gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack",
    winnerNames: w.map((k) => k[0].toUpperCase() + k.slice(1)), winnerIds: w.map((k) => ID[k]), opponentNames: l.map((k) => k[0].toUpperCase() + k.slice(1)),
    isTeam: true, teamRated: true, teamId: wt, teamComboKey: pair(w[0], w[1]), summary: "won 8-Ball", scores: null });
  const history = [g(5, ["bob", "luc"], "A", ["kim", "jo"]), g(10, ["bob", "luc"], "A", ["ann", "eve"]), g(15, ["kim", "jo"], "B", ["bob", "luc"]), g(20, ["bob", "luc"], "A", ["kim", "jo"]),
    g(25, ["ann", "eve"], "C", ["bob", "luc"]), g(30, ["bob", "luc"], "A", ["ann", "eve"])];
  return JSON.stringify({
    players: [player("bob", "Bob", "A", true), player("luc", "Luc", "A", true), player("kim", "Kim", "B", true), player("jo", "Jo", "B", true), player("ann", "Ann", "C", false), player("eve", "Eve", "C", false)],
    queue: [], playerWins: { [ID.bob]: 4, [ID.luc]: 4, [ID.kim]: 1, [ID.jo]: 1, [ID.ann]: 1, [ID.eve]: 1 },
    teamWins: { A: 4, B: 1 }, comboWins: { [pair("bob", "luc")]: 4, [pair("kim", "jo")]: 1, [pair("ann", "eve")]: 1 }, teamSlotCombo: { A: pair("bob", "luc"), B: pair("kim", "jo"), C: "" },
    teamQueue: ["C"], teamBenched: { C: [ID.ann, ID.eve] }, teamMvpWins: {}, gameHistory: history, gamesPlayedCount: history.length,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "teams", queueEnabled: true }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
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
  await page.setViewport({ width: 1180, height: 820, hasTouch: true });
  // (what the voice says: speechSynthesis.speak, caught)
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
  const stored = (key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), key);

  // ---- Current Session: Individual / Teams, Winner Stays, Rotating Teams ----
  await open(individualBoard());
  const session = () => page.evaluate(() => ({
    mode: ([...document.getElementsByName("session-game-mode")].find((r) => r.checked) || {}).value,
    players: ([...document.getElementsByName("game-mode")].find((r) => r.checked) || {}).value,
    ws: document.getElementById("session-winner-stays-checkbox").checked,
    rot: document.getElementById("session-rotating-teams-checkbox").checked,
    rotOff: document.getElementById("session-rotating-teams-checkbox").disabled,
    note: !document.getElementById("session-rotating-teams-note").classList.contains("hidden"),
    inPanel: document.getElementById("game-setup-panel").contains(document.getElementById("session-winner-stays-checkbox"))
  }));
  let ss = await session();
  check("Current Session: Individual picked, 🎱 Winner Stays off, 🔁 Rotating Teams off and greyed (\"For Teams\")", ss.inPanel && ss.mode === "individual" && !ss.ws && !ss.rot && ss.rotOff && ss.note, ss);
  await page.evaluate(() => [...document.getElementsByName("session-game-mode")].find((r) => r.value === "teams").click());
  await sleep(400);
  ss = await session();
  let s = await st();
  check("...Teams: the session in Teams, the Players section's switch too; 🔁 Rotating Teams can be ticked", s.currentGame.mode === "teams" && ss.mode === "teams" && ss.players === "teams" && !ss.rotOff && !ss.note, { mode: s.currentGame.mode, ss });
  await page.evaluate(() => document.getElementById("session-rotating-teams-checkbox").click());
  await sleep(300);
  s = await st();
  check("...🔁 Rotating Teams ticked: on (the Players section's box too)", s.rotatingTeamsEnabled === true && (await page.evaluate(() => document.getElementById("rotating-teams-checkbox").checked)), s.rotatingTeamsEnabled);
  await page.evaluate(() => document.getElementById("session-winner-stays-checkbox").click());
  await sleep(300);
  s = await st();
  check("...🎱 Winner Stays ticked: on", s.currentGame.queueEnabled === true && (await session()).ws, s.currentGame.queueEnabled);
  await page.evaluate(() => [...document.getElementsByName("session-game-mode")].find((r) => r.value === "individual").click());
  await sleep(400);
  ss = await session();
  check("...back to Individual: Rotating Teams greyed again", (await st()).currentGame.mode === "individual" && ss.rotOff && ss.note, ss);
  if (OUT) {
    await page.evaluate(() => { document.getElementById("app").classList.remove("focus-mode"); document.getElementById("game-setup-panel").classList.remove("collapsed"); document.getElementById("session-players-subsection").scrollIntoView(); });
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, "team_session_panel.png") });
  }

  // ---- team Straight Pool: the voice says the team ----
  const contacts = JSON.stringify({ Kim: { clubTeam: "Sharks" }, Jo: { clubTeam: "Sharks" } });
  await open(straightPoolTeams(), { "poolMasterCounter.keypadSpeechEnabled.v1": "1", "poolMasterCounter.contacts.v1": contacts });
  const said = async () => { await sleep(1200); return page.evaluate(() => window.__said.splice(0)); };
  const teamPlus = (id) => page.evaluate((id) => document.querySelector('#scoreboard .team-card[data-team-id="' + id + '"] .btn-ball.plus').click(), id);
  const chip = (name) => page.evaluate((name) => [...document.querySelectorAll("#scoreboard .team-credit-chip")].find((c) => c.textContent.replace(/\d+$/, "") === name).click(), name);
  const badge = (id) => page.evaluate((id) => { const b = document.querySelector('#scoreboard .team-card[data-team-id="' + id + '"] .run-streak-badge'); return b ? b.textContent : null; }, id);
  await said();
  for (let i = 0; i < 3; i++) { await teamPlus("A"); await sleep(150); }
  let words = await said();
  check("team + three times: \"Bob and Luc plus 1 point\" and \"Bob and Luc takes the lead\" - no one player named alone",
    words.filter((w) => w === "Bob and Luc plus 1 point").length === 3 && words.includes("Bob and Luc takes the lead") && !words.some((w) => /^(Bob|Luc) /.test(w) && !/^Bob and Luc/.test(w)), words);
  check("...the team's run on its card: 🔥 3 in a row", (await badge("A")) === "🔥 3 in a row", await badge("A"));
  let runs = await stored("poolMasterCounter.runRecords.v1"), best = await stored("poolMasterCounter.playerBestRuns.v1");
  check("...kept as Bob & Luc's team run (3) - not Bob's or Luc's own, not the night's best run",
    runs && runs.teamBest && runs.teamBest["bob|luc"] && runs.teamBest["bob|luc"].value === 3 && JSON.stringify(runs.teamBest["bob|luc"].names) === '["Bob","Luc"]' && !runs.allTimeBest && !runs.dailyBest && !(best && (best.Bob || best.Luc)), { runs, best });
  await chip("Luc");
  words = await said();
  check("Luc picked: \"Bob and Luc Playing, 3 points, Leader\" - the team's total - then \"Luc\"", JSON.stringify(words) === JSON.stringify(["Bob and Luc Playing, 3 points, Leader", "Luc"]), words);
  await teamPlus("A");
  words = await said();
  runs = await stored("poolMasterCounter.runRecords.v1");
  check("...the team's + (on the team already): \"plus 1 point\"; the run goes on - 4, whoever potted", JSON.stringify(words) === JSON.stringify(["plus 1 point"]) && (await badge("A")) === "🔥 4 in a row" && runs.teamBest["bob|luc"].value === 4, { words, badge: await badge("A"), runs: runs.teamBest });
  await chip("Kim");
  words = await said();
  check("Kim picked: \"Bob and Luc, total 4 points\", then \"Sharks Playing, 0 points\" (🏷️ their team name), then \"Kim\"", JSON.stringify(words) === JSON.stringify(["Bob and Luc, total 4 points", "Sharks Playing, 0 points", "Kim"]), words);
  await chip("Jo");
  words = await said();
  check("...Jo, Kim's teammate, picked: just \"Jo\" (2026-12-04)", JSON.stringify(words) === JSON.stringify(["Jo"]), words);
  await teamPlus("B");
  words = await said();
  runs = await stored("poolMasterCounter.runRecords.v1");
  check("Sharks score: \"plus 1 point\"; Bob & Luc's run over (their record stays 4), the Sharks' run 1", JSON.stringify(words) === JSON.stringify(["plus 1 point"]) && (await badge("A")) === null && (await badge("B")) === "🔥 1 in a row" && runs.teamBest["bob|luc"].value === 4, { words, a: await badge("A"), b: await badge("B") });
  const s2 = await st();
  check("...the team's points: Bob & Luc 4 between them, the Sharks 1", s2.players.filter((p) => p.teamId === "A").reduce((t, p) => t + p.balls, 0) === 4 && s2.players.filter((p) => p.teamId === "B").reduce((t, p) => t + p.balls, 0) === 1, s2.players);
  if (OUT) await page.screenshot({ path: path.join(OUT, "team_straight_pool.png") });

  // ---- Leaderboard › Teams: the team runs ----
  await page.evaluate(() => document.getElementById("btn-open-leaderboard").click());
  await sleep(500);
  await page.evaluate(() => document.getElementById("leaderboard-view-teams").click());
  await sleep(500);
  const lb = await page.evaluate(() => ({ shown: !document.getElementById("leaderboard-team-runs").classList.contains("hidden"), lines: [...document.querySelectorAll("#leaderboard-team-runs-list li")].map((li) => li.textContent) }));
  check("Leaderboard › Teams: 🎯 Best team runs - Bob & Luc, 4 in a row (Straight Pool)", lb.shown && /^Bob & Luc — 4 in a row \(Straight Pool, \d{4}-\d{2}-\d{2}\)$/.test(lb.lines[0] || ""), lb);
  if (OUT) await page.screenshot({ path: path.join(OUT, "team_leaderboard_runs.png") });
  await page.evaluate(() => document.getElementById("leaderboard-view-players") && document.getElementById("leaderboard-view-players").click());
  await sleep(300);
  check("...not on the Players view", await page.evaluate(() => document.getElementById("leaderboard-team-runs").classList.contains("hidden")));

  // ---- ✏️ Fix a score, Teams ----
  await open(threeTeams());
  const seats = () => page.evaluate(() => [...document.querySelectorAll("#scoreboard .team-card .team-card-name")].map((n) => n.textContent).join(",") + " | " + document.getElementById("winner-stays-line").textContent.trim());
  const seats0 = await seats();
  await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
  await sleep(300);
  const inMenu = await page.evaluate(() => !!document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.fixScore"]'));
  check("Teams: ☰ Menu has ✏️ Fix a score", inMenu);
  if (inMenu) await page.evaluate(() => document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.fixScore"]').click());
  await sleep(300);
  const rows = () => page.evaluate(() => [...document.querySelectorAll("#fix-score-list .fix-score-row")].map((li) => ({
    name: li.querySelector(".fix-score-name").firstChild.textContent, where: li.querySelector(".fix-score-where").textContent, value: li.querySelector(".fix-score-value").textContent, team: li.dataset.teamId
  })));
  const step = (name, which) => page.evaluate((name, which) => {
    [...document.querySelectorAll("#fix-score-list .fix-score-row")].find((r) => r.querySelector(".fix-score-name").firstChild.textContent === name).querySelector(".fix-score-" + which).click();
  }, name, which);
  const modalText = () => page.evaluate(() => document.getElementById("confirm-modal-overlay").classList.contains("hidden") ? "" : document.getElementById("confirm-modal-message").textContent);
  let r = await rows();
  check("...a row per team: Bob & Luc 4 / 5, Kim & Jo 1 / 5 at the table, Ann & Eve 1 / 5 waiting",
    JSON.stringify(r.map((x) => [x.name, x.where, x.value, x.team])) === JSON.stringify([["Bob & Luc", "at the table", "4 / 5", "A"], ["Kim & Jo", "at the table", "1 / 5", "B"], ["Ann & Eve", "waiting", "1 / 5", "C"]]), r);
  if (OUT) await page.screenshot({ path: path.join(OUT, "team_fix_score.png") });
  const before = await st();
  const annGame = before.gameHistory.find((g) => g.teamId === "C");
  await step("Ann & Eve", "minus");
  await sleep(300);
  const ask = await modalText();
  check("Ann & Eve −: asked first - their win over Bob & Luc, 1 to 0", /Ann & Eve's win over Bob & Luc/.test(ask) && /from 1 to 0/.test(ask), ask);
  await page.click("#btn-confirm-modal-ok");
  await sleep(500);
  s = await st();
  r = await rows();
  check("...Ann & Eve 0 / 5, that game gone, Ann's and Eve's wins 0, Bob & Luc still 4",
    r[2].value === "0 / 5" && !s.gameHistory.some((g) => g.ts === annGame.ts) && !s.playerWins[ID.ann] && !s.playerWins[ID.eve] && !s.comboWins[pair("ann", "eve")] && r[0].value === "4 / 5", { r, wins: s.playerWins, combo: s.comboWins });
  const rt0 = await stored("poolMasterCounter.ratings.v1") || {};
  await step("Ann & Eve", "plus");
  await sleep(300);
  const chooser = await page.evaluate(() => {
    const o = document.getElementById("tournament-chooser-overlay");
    return o ? { title: o.querySelector(".confirm-modal-message").textContent, names: [...o.querySelectorAll(".tournament-chooser-btn")].map((b) => b.textContent) } : null;
  });
  check("Ann & Eve +: \"Who did Ann & Eve beat?\" - Bob & Luc, Kim & Jo", chooser && chooser.title === "Who did Ann & Eve beat?" && chooser.names.join() === "Bob & Luc,Kim & Jo", chooser);
  await page.evaluate(() => [...document.querySelectorAll("#tournament-chooser-overlay .tournament-chooser-btn")].find((b) => b.textContent === "Kim & Jo").click());
  await sleep(500);
  s = await st();
  r = await rows();
  const added = s.gameHistory[0], rt = await stored("poolMasterCounter.ratings.v1") || {};
  check("...Ann & Eve 1 / 5: a team game Ann & Eve over Kim & Jo on record, put in afterwards, their pair's win",
    r[2].value === "1 / 5" && added.isTeam && added.teamId === "C" && added.winnerNames.join() === "Ann,Eve" && added.opponentNames.join() === "Kim,Jo" && added.fixedAfter === true && added.teamComboKey === pair("ann", "eve") && s.comboWins[pair("ann", "eve")] === 1 && s.playerWins[ID.ann] === 1 && s.playerWins[ID.eve] === 1, { row: r[2], added, combo: s.comboWins });
  const rating = (x, n) => (x[n] ? x[n].rating : 400);
  check("...rated the team way: Ann and Eve up, Kim and Jo down", rating(rt, "Ann") > rating(rt0, "Ann") && rating(rt, "Eve") > rating(rt0, "Eve") && rating(rt, "Kim") < rating(rt0, "Kim") && rating(rt, "Jo") < rating(rt0, "Jo"), { ann: [rating(rt0, "Ann"), rating(rt, "Ann")], kim: [rating(rt0, "Kim"), rating(rt, "Kim")] });
  const n = s.gameHistory.length;
  await step("Bob & Luc", "plus");
  await sleep(300);
  const hill = await modalText();
  check("Bob & Luc + (4 of 5): that would win the race - said, nothing added", /would win Bob & Luc the race/.test(hill), hill);
  await page.click("#btn-confirm-modal-ok");
  await sleep(300);
  check("...and nothing added", (await st()).gameHistory.length === n);
  await page.click("#btn-fix-score-done");
  await sleep(300);
  check("...nobody changes seats", (await seats()) === seats0, [seats0, await seats()]);

  // ---- ☰ › 🎤 Voice Control: the sentences ----
  await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
  await sleep(300);
  await page.evaluate(() => document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.voiceControl"]').click());
  await sleep(300);
  await page.evaluate(() => document.getElementById("btn-menu-voice-sentences").click());
  await sleep(400);
  const sheet = await page.evaluate(() => ({ open: !document.getElementById("voice-sheet-overlay").classList.contains("hidden"), title: document.querySelector("#voice-sheet-overlay [data-i18n='voice.sheetTitle']").textContent, menuShut: document.getElementById("board-menu-overlay").classList.contains("hidden") }));
  check("☰ › 🎤 Voice Control › 🎤 Every sentence it knows: the \"🎤 Voice Control\" sheet opens", sheet.open && sheet.title === "🎤 Voice Control" && sheet.menuShut, sheet);

  check("no page errors", !errors.length, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
