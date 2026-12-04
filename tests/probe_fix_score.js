// ✏️ Fix a score (2026-12-03, the user: "i need to be able to adjust the score of a standby player
// sometimes we make mistake and we need to correct it"). Kim v Jo at the table, Ann and Bob waiting
// (Winner Stays), 8-Ball race to 5 - Kim 4, Jo 1, Ann 1 (over Kim), Bob 0:
// - ☰ Menu has ✏️ Fix a score; the sheet lists Kim, Jo (at the table), then Ann, Bob (waiting) with
//   their race scores; Bob's − is off (nothing to take back);
// - Bob +: "Who did Bob beat?" - Kim, Jo, Ann; Ann: Bob 1 / 5, a game Bob over Ann on record (put in
//   afterwards), rated (Bob up, Ann down by the same); nobody changes seats, the line stays Ann, Bob;
// - Bob −: asked first, naming Ann; Bob 0 again, that game and its rating change gone;
// - Ann −: her win over Kim taken back - Ann 0, the game gone;
// - Kim + (on the hill): that would win the race - said, and nothing added;
// - ⇄ on Kim's card: the bench has ✏️ Fix a score, which opens the sheet;
// - a reload keeps it all; Teams: ✏️ Fix a score in the menu too (by team - probe_team_play);
// - no page errors.
// Its own file server on 4353.
// usage: node tests/probe_fix_score.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4353, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function board(mode) {
  const now = Date.now();
  const g = (min, w, wid, l) => ({ ts: new Date(now - min * 60000).toISOString(), raceId: "race-1", gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: [w], winnerIds: [wid], opponentNames: [l], isTeam: false, summary: w + " won 8-Ball", scores: null });
  // (newest first, as the app keeps them)
  const history = [g(5, "Kim", "k", "Jo"), g(12, "Kim", "k", "Jo"), g(20, "Jo", "j", "Kim"), g(28, "Kim", "k", "Ann"), g(36, "Ann", "a", "Kim"), g(44, "Kim", "k", "Bob")];
  return JSON.stringify({
    players: [{ id: "k", name: "Kim", playing: true, balls: 0 }, { id: "j", name: "Jo", playing: true, balls: 0 }, { id: "a", name: "Ann", playing: false, balls: 0 }, { id: "b", name: "Bob", playing: false, balls: 0 }],
    queue: ["a", "b"], playerWins: { k: 4, j: 1, a: 1 }, teamWins: {}, teamMvpWins: {}, gameHistory: history, gamesPlayedCount: history.length,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: mode || "individual", queueEnabled: true }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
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
  const open = async (state) => {
    await page.goto(BASE + "manifest.json");
    await page.evaluate((state) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
      localStorage.setItem("poolMasterCounter.state.v2", state);
    }, state);
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.getElementById("app").classList.contains("focus-mode"), { timeout: 10000 });
    await sleep(500);
    await page.evaluate(() => { const b = document.getElementById("win-banner"); if (b) b.classList.add("hidden"); });
  };
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")));
  const ratings = () => page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.ratings.v1") || "{}"));
  const rating = (r, name) => (r[name] ? r[name].rating : 400);
  // (the app gives the players ids of its own when it loads - by name)
  const wins = (s, name) => s.playerWins[(s.players.find((p) => p.name === name) || {}).id] || 0;
  const rows = () => page.evaluate(() => [...document.querySelectorAll("#fix-score-list .fix-score-row")].map((li) => ({
    name: li.querySelector(".fix-score-name").firstChild.textContent, where: li.querySelector(".fix-score-where").textContent,
    value: li.querySelector(".fix-score-value").textContent, minusOff: li.querySelector(".fix-score-minus").disabled
  })));
  const step = (name, which) => page.evaluate((name, which) => {
    const li = [...document.querySelectorAll("#fix-score-list .fix-score-row")].find((r) => r.querySelector(".fix-score-name").firstChild.textContent === name);
    li.querySelector(".fix-score-" + which).click();
  }, name, which);
  const modalText = () => page.evaluate(() => document.getElementById("confirm-modal-overlay").classList.contains("hidden") ? "" : document.getElementById("confirm-modal-message").textContent);
  // (who's at the table, then the Winner Stays line - the board's own order)
  const seats = () => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel .player-name")].map((n) => n.childNodes[0].textContent.trim()).join(",") + " | " + document.getElementById("winner-stays-line").textContent.trim());

  // ---- ☰ Menu › ✏️ Fix a score ----
  await open(board());
  await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
  await sleep(300);
  const inMenu = await page.evaluate(() => !!document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.fixScore"]'));
  check("☰ Menu has ✏️ Fix a score", inMenu);
  await page.evaluate(() => document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.fixScore"]').click());
  await sleep(300);
  let r = await rows();
  check("the sheet: Kim 4 / 5, Jo 1 / 5 at the table, then Ann 1 / 5, Bob 0 / 5 waiting; Bob's − off",
    JSON.stringify(r.map((x) => [x.name, x.where, x.value])) === JSON.stringify([["Kim", "at the table", "4 / 5"], ["Jo", "at the table", "1 / 5"], ["Ann", "waiting", "1 / 5"], ["Bob", "waiting", "0 / 5"]]) && r[3].minusOff && !r[2].minusOff, r);
  if (OUT) await page.screenshot({ path: path.join(OUT, "fix_score_sheet.png") });
  const before = await st(), rt0 = await ratings(), seats0 = await seats();

  // ---- Bob +, over Ann ----
  await step("Bob", "plus");
  await sleep(300);
  const chooser = await page.evaluate(() => {
    const o = document.getElementById("tournament-chooser-overlay");
    return o ? { title: o.querySelector(".confirm-modal-message").textContent, names: [...o.querySelectorAll(".tournament-chooser-btn")].map((b) => b.textContent) } : null;
  });
  check("Bob +: \"Who did Bob beat?\" - Kim, Jo, Ann", chooser && chooser.title === "Who did Bob beat?" && chooser.names.join() === "Kim,Jo,Ann", chooser);
  await page.evaluate(() => [...document.querySelectorAll("#tournament-chooser-overlay .tournament-chooser-btn")].find((b) => b.textContent === "Ann").click());
  await sleep(500);
  let s = await st(), rt = await ratings();
  r = await rows();
  const added = s.gameHistory[0];
  check("...Bob 1 / 5 on the sheet, his wins 1", r[3].value === "1 / 5" && wins(s, "Bob") === 1, { row: r[3], wins: s.playerWins });
  check("...a game Bob over Ann on record, put in afterwards", added && added.winnerNames.join() === "Bob" && added.opponentNames.join() === "Ann" && added.fixedAfter === true && s.gameHistory.length === before.gameHistory.length + 1, added);
  const up = rating(rt, "Bob") - rating(rt0, "Bob"), down = rating(rt0, "Ann") - rating(rt, "Ann");
  check("...rated: Bob up, Ann down by the same", up > 0 && up === down, { up, down });
  const seats1 = await seats();
  check("...nobody changes seats: Kim v Jo, Ann then Bob next", seats1 === seats0 && /^Kim,Jo \| .*Ann.*Bob/.test(seats1), [seats0, seats1]);

  // ---- Bob −: asked first, naming Ann ----
  await step("Bob", "minus");
  await sleep(300);
  const ask = await modalText();
  check("Bob −: asked first - his win over Ann, 1 to 0", /Bob's win over Ann/.test(ask) && /from 1 to 0/.test(ask), ask);
  await page.click("#btn-confirm-modal-ok");
  await sleep(500);
  s = await st(); rt = await ratings();
  r = await rows();
  check("...Bob 0 / 5 again, that game gone, both ratings back as they were", r[3].value === "0 / 5" && !wins(s, "Bob") && !s.gameHistory.some((g) => g.ts === added.ts) && rating(rt, "Bob") === rating(rt0, "Bob") && rating(rt, "Ann") === rating(rt0, "Ann"), { row: r[3], wins: s.playerWins, bob: [rating(rt0, "Bob"), rating(rt, "Bob")], ann: [rating(rt0, "Ann"), rating(rt, "Ann")] });

  // ---- Ann −: her win over Kim ----
  const annGame = before.gameHistory.find((g) => g.winnerNames[0] === "Ann");
  await step("Ann", "minus");
  await sleep(300);
  check("Ann −: asked about her win over Kim", /Ann's win over Kim/.test(await modalText()), await modalText());
  await page.click("#btn-confirm-modal-ok");
  await sleep(500);
  s = await st();
  r = await rows();
  check("...Ann 0 / 5, the game gone, Kim still 4", r[2].value === "0 / 5" && !wins(s, "Ann") && !s.gameHistory.some((g) => g.ts === annGame.ts) && wins(s, "Kim") === 4, { row: r[2], wins: s.playerWins });
  check("...still nobody changes seats", (await seats()) === seats0, await seats());

  // ---- Kim + on the hill ----
  const n = s.gameHistory.length;
  await step("Kim", "plus");
  await sleep(300);
  const hill = await modalText();
  check("Kim + (4 of a race to 5): that would win the race - said", /would win Kim the race/.test(hill), hill);
  await page.click("#btn-confirm-modal-ok");
  await sleep(300);
  s = await st();
  check("...and nothing added", s.gameHistory.length === n && wins(s, "Kim") === 4, { n: s.gameHistory.length, wins: s.playerWins });
  await page.click("#btn-fix-score-done");
  await sleep(300);

  // ---- ⇄ on Kim's card: the bench's ✏️ Fix a score ----
  await page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel")].find((c) => /Kim/.test(c.querySelector(".player-name").textContent)).querySelector(".card-swap-btn").click());
  await sleep(300);
  const benchBtn = await page.evaluate(() => { const b = document.getElementById("btn-bench-fix-score"); return b && b.offsetParent !== null; });
  check("⇄ on Kim's card: the bench has ✏️ Fix a score", benchBtn);
  await page.click("#btn-bench-fix-score");
  await sleep(300);
  const opened = await page.evaluate(() => !document.getElementById("fix-score-overlay").classList.contains("hidden") && document.getElementById("bench-sheet-overlay").classList.contains("hidden"));
  check("...it opens the sheet (the bench closed)", opened);

  // ---- a reload keeps it ----
  await page.reload({ waitUntil: "networkidle2" });
  await sleep(600);
  s = await st();
  check("a reload keeps it: Kim 4, Jo 1, Ann 0, Bob 0", wins(s, "Kim") === 4 && wins(s, "Jo") === 1 && !wins(s, "Ann") && !wins(s, "Bob"), s.playerWins);

  // ---- Teams: offered too (2026-12-04) - by team, see probe_team_play ----
  await open(board("teams"));
  await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
  await sleep(300);
  const teamsMenu = await page.evaluate(() => !!document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.fixScore"]'));
  check("Teams: ✏️ Fix a score in the menu too", teamsMenu);

  check("no page errors", !errors.length, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
