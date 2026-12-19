// Winner Stays for teams (2026-11-01 request: "more than 2 teams ... managed as if they were players:
// one standby team, two playing teams, when a team loses the standby team automatically replaces
// it"; teams "A-B-C-... as many as there are players divided by 2"), at 1180x820:
// - six playing 15 Ball Rotation (Luigi and Luc both 🏷️ "Goofy"; Mike away, an old team C), then
//   🎱 Game: Teams, 8-Ball - three teams of two in turn: A Luigi & Bob, B Luc & Cat, C Ann & Dan
//   (the 🏷️ team names don't pair anyone - Luigi and Luc apart); Mike: no team, still away;
// - three teams at a two-sided game: Winner Stays goes on by itself - A v B at the table, C
//   waiting ("Next up: Ann & Dan"), the banner says so, the board's switch shown and on;
// - A wins a rack: B out, C in ("Ann & Dan in, Luc & Cat out to wait a turn."), "🔥 Luigi & Bob:
//   1 in a row · Next up: Luc & Cat"; C wins: A out, B in; the standings keep all three teams;
// - ↩ Undo: back to A v C, Luc & Cat next;
// - 🎱 Game: 15 Ball Rotation (more can play it), Winner Stays off: all three teams at the table;
// - ten playing, Teams: five teams of two (A to E), two at the table, "Next up: … (then …)", the
//   team buttons A to F, "Team D" in the standings' names when nobody's on it… (labels for D on);
// - four playing, Teams: two teams (A B A B as before), no Winner Stays line;
// - three teams, Winner Stays, a race to 2: A wins - B out, C in, A on the hill; A wins again: the
//   race is won (one race for every team, not each pairing's);
// - a team on Standby (A and B at the table, C's two on Standby): the board's 🎱 Winner Stays switch
//   is there, off; ticked: "Next up: Cy & Di", and the team that loses is replaced by it by itself;
//   unticked: the two at the table play on, the third stands by;
// - Standby players with no team of their own (none, or an old letter of a team at the table): the
//   switch is there; ticked, they are the next team (C) and come in when a team loses; one on
//   Standby with teams of two: no switch;
// - no page errors.
// Its own file server on 4306.
// usage: node tests/probe_team_rotation.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4306, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function board(names, extra) {
  const players = names.map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 }));
  (extra || []).forEach((p) => players.push(p));
  return JSON.stringify({
    players, playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "15ballrotation", target: 61, unit: "points", mode: "individual", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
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
  let page = null;
  const open = async (state, contacts) => {
    if (page) await page.close();
    page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewport({ width: 1180, height: 820, hasTouch: true });
    await page.goto(BASE + "manifest.json");
    await page.evaluate((state, contacts) => {
      localStorage.clear();
      ["onboardingSeen", "boardTipsSeen", "homeScreenTipSeen", "migratedFromRepo"].forEach((k) => localStorage.setItem("poolMasterCounter." + k + ".v1", "1"));
      localStorage.setItem("poolMasterCounter.state.v2", state);
      if (contacts) localStorage.setItem("poolMasterCounter.contacts.v1", contacts);
    }, state, contacts || null);
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await page.waitForFunction(() => document.getElementById("app").classList.contains("focus-mode"), { timeout: 10000 });
    await sleep(700);
  };
  const st = () => page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")));
  const sheet = async (mode, gameType, winnerStays) => {
    // (clicked in the page: the win banner can sit over the top bar)
    await page.evaluate(() => document.getElementById("btn-board-game").click());
    await sleep(300);
    if (mode) await page.evaluate((mode) => document.querySelector('input[name="gs-mode"][value="' + mode + '"]').click(), mode);
    if (gameType) await page.select("#gs-game-type", gameType);
    if (winnerStays !== undefined) await page.evaluate((on) => { const c = document.getElementById("gs-winner-stays"); if (c.checked !== on) c.click(); }, winnerStays);
    await page.evaluate(() => document.getElementById("btn-game-sheet-apply").click());
    await sleep(900);
    // (another game or Teams with racks in the race asks "Start a new race (0–0) or keep the score?" since 2026-12-09 -
    // the signed-in night test, C3: the score kept, as before)
    if (await page.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return !!o && !o.classList.contains("hidden") && /Start a new race/.test(document.getElementById("confirm-modal-message").textContent); })) {
      await page.evaluate(() => document.getElementById("btn-confirm-modal-extra").click());
      await sleep(900);
    }
  };
  const look = () => page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2"));
    const teams = {};
    s.players.forEach((p) => { if (p.teamId) (teams[p.teamId] = teams[p.teamId] || []).push(p.name); });
    const line = document.getElementById("winner-stays-line"), bn = document.getElementById("win-banner"), sw = document.getElementById("board-winner-stays");
    return {
      teams, queue: s.currentGame.queueEnabled,
      cards: [...document.querySelectorAll("#scoreboard .team-card")].map((c) => c.getAttribute("data-team-id")),
      waiting: s.players.filter((p) => p.teamId && !p.playing).map((p) => p.name),
      line: line.classList.contains("hidden") ? "" : line.textContent,
      banner: bn.classList.contains("hidden") ? "" : bn.textContent,
      switchShown: !sw.classList.contains("hidden"), switchOn: document.getElementById("board-winner-stays-checkbox").checked,
      standings: [...document.querySelectorAll("#team-standings-list li")].map((li) => li.textContent.replace(/\s+/g, " ").trim()),
      header: (document.querySelector("#scoreboard .teams-header") || {}).textContent || ""
    };
  });
  // a team's rack - and what the win banner said (read at once: it closes by itself)
  const teamWin = async (id) => {
    await page.evaluate((id) => document.querySelector('#scoreboard .team-card[data-team-id="' + id + '"] .btn-ball.plus').click(), id);
    await sleep(700);
    const said = await page.evaluate(() => document.getElementById("win-banner").textContent);
    await page.keyboard.press("Enter").catch(() => {}); // (the balls-left row: closed)
    await sleep(400);
    return said;
  };

  // ---- six players, Luigi and Luc both "Goofy", Mike away with an old team C ----
  await open(board(["Luigi", "Luc", "Ann", "Bob", "Cat", "Dan"], [{ id: "mike", name: "Mike", playing: false, balls: 0, teamId: "C" }]), JSON.stringify({ Luigi: { clubTeam: "Goofy" }, Luc: { clubTeam: "Goofy" } }));
  await sheet("teams", "8ball");
  let a = await look();
  check("Teams with six: three teams of two in turn - A " + (a.teams.A || []).join(" & ") + ", B " + (a.teams.B || []).join(" & ") + ", C " + (a.teams.C || []).join(" & ") + " (Luigi and Luc, both 🏷️ Goofy, apart); Mike away: no team", (a.teams.A || []).join() === "Luigi,Bob" && (a.teams.B || []).join() === "Luc,Cat" && (a.teams.C || []).join() === "Ann,Dan" && !Object.values(a.teams).some((m) => m.indexOf("Mike") !== -1), a);
  check("...three teams at 8-Ball: Winner Stays on by itself - A v B (" + a.cards.join(" v ") + "), " + a.waiting.join(" & ") + " waiting, \"" + a.line + "\", the banner: \"" + a.banner.slice(0, 120) + "\", the board's switch shown and on", a.queue === true && a.cards.join() === "A,B" && a.waiting.join() === "Ann,Dan" && a.line === "Next up: Ann & Dan" && /Three teams or more: two at the table/.test(a.banner) && /Luigi & Bob v Luc & Cat, then Ann & Dan/.test(a.banner) && a.switchShown && a.switchOn, a);
  if (OUT) await page.screenshot({ path: path.join(OUT, "team_rotation_start.png") });

  const saidA = await teamWin("A");
  let b = await look();
  b.banner = saidA;
  check("A wins a rack: B out, C in (" + b.cards.join(" v ") + ") - \"" + (b.banner.match(/Ann & Dan in,[^.]*\./) || [""])[0] + "\", \"" + b.line + "\"", b.cards.join() === "A,C" && /Ann & Dan in, Luc & Cat out to wait a turn\./.test(b.banner) && b.line === "🔥 Luigi & Bob: 1 in a row · Next up: Luc & Cat" && b.waiting.join() === "Luc,Cat", b);
  if (OUT) await page.screenshot({ path: path.join(OUT, "team_rotation_swap.png") });
  await teamWin("C");
  let c = await look();
  check("C wins: A out, B in (" + c.cards.join(" v ") + "), \"" + c.line + "\"; the standings keep all three teams: " + c.standings.join(" | "), c.cards.join() === "B,C" && c.line === "🔥 Ann & Dan: 1 in a row · Next up: Luigi & Bob" && c.standings.length === 3 && c.standings.some((r) => /Luigi & Bob/.test(r)) && c.standings.some((r) => /Luc & Cat/.test(r)) && c.standings.some((r) => /Ann & Dan/.test(r)), c);

  await page.evaluate(() => document.getElementById("btn-board-undo").click());
  await sleep(900);
  let u = await look();
  check("↩ Undo: back to A v C (" + u.cards.join(" v ") + "), \"" + u.line + "\"", u.cards.join() === "A,C" && /Next up: Luc & Cat$/.test(u.line) && u.waiting.join() === "Luc,Cat", u);

  await sheet(null, "15ballrotation", false);
  let f = await look();
  // (A and C keep their places, B sits down after them - teams keep their seat since the review of 2026-12-09)
  check("🎱 Game: 15 Ball Rotation, Winner Stays off: all three teams at the table (" + f.cards.join(", ") + " - A and C where they sat), nobody waiting", f.queue === false && f.cards.join() === "A,C,B" && f.waiting.length === 0 && !f.line, f);

  // ---- ten players: five teams ----
  await open(board(["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "P9", "P10"]));
  await sheet("teams", "9ball");
  let t = await look();
  const letters = await page.evaluate(() => { const row = document.querySelector("#roster-list .team-toggle"); return row ? [...row.querySelectorAll("button")].map((x) => x.textContent) : []; });
  check("ten players, Teams: five teams of two (" + Object.keys(t.teams).sort().map((k) => k + " " + t.teams[k].join("&")).join(", ") + "), A v B, \"" + t.line + "\", team buttons " + letters.join(" "), Object.keys(t.teams).sort().join() === "A,B,C,D,E" && Object.values(t.teams).every((m) => m.length === 2) && (t.teams.A || []).join() === "P1,P6" && t.cards.join() === "A,B" && t.line === "Next up: P3 & P8 (then P4 & P9, P5 & P10)" && letters.join("") === "ABCDE", { t, letters });
  if (OUT) await page.screenshot({ path: path.join(OUT, "team_rotation_ten.png") });

  // ---- four players: two teams, as before ----
  await open(board(["Kim", "Jo", "Ann", "Bob"]));
  await sheet("teams", "8ball");
  let four = await look();
  const fourLetters = await page.evaluate(() => { const row = document.querySelector("#roster-list .team-toggle"); return row ? [...row.querySelectorAll("button")].map((x) => x.textContent) : []; });
  const fourColumns = await page.evaluate(() => getComputedStyle(document.getElementById("scoreboard")).gridTemplateColumns.split(" ").length);
  check("four players, Teams: two teams A B A B as before (Kim & Ann - Jo & Bob), no Winner Stays line", (four.teams.A || []).join() === "Kim,Ann" && (four.teams.B || []).join() === "Jo,Bob" && four.cards.join() === "A,B" && !four.line && !four.switchShown, four);
  check("...team buttons A B only, no C (" + fourLetters.join(" ") + "), the board in two halves (" + fourColumns + " columns)", fourLetters.join("") === "AB" && fourColumns === 2, { fourLetters, fourColumns });

  // ---- six players in two threes: still only A B ----
  const threes = JSON.parse(board(["Kim", "Jo", "Ann", "Bob", "Cat", "Dan"]));
  threes.currentGame.mode = "teams";
  threes.players.forEach((p, i) => { p.teamId = i % 2 ? "B" : "A"; });
  await open(JSON.stringify(threes));
  const six = await look();
  const sixLetters = await page.evaluate(() => [...document.querySelectorAll("#roster-list .team-toggle")].map((row) => [...row.querySelectorAll("button:not(.team-new)")].map((x) => x.textContent).join("")));
  const sixNew = await page.evaluate(() => [...document.querySelectorAll("#roster-list .team-toggle .team-new")].map((b) => b.textContent + " " + b.getAttribute("aria-label")));
  const sixColumns = await page.evaluate(() => getComputedStyle(document.getElementById("scoreboard")).gridTemplateColumns.split(" ").length);
  check("six players in two teams of three (A " + (six.teams.A || []).join(" & ") + ", B " + (six.teams.B || []).join(" & ") + "): team buttons " + sixLetters.join(" ") + " - no C, the board in two halves (" + sixColumns + " columns)", six.cards.join() === "A,B" && sixLetters.length === 6 && sixLetters.every((l) => l === "AB") && sixColumns === 2, { six, sixLetters, sixColumns });
  if (OUT) await page.screenshot({ path: path.join(OUT, "team_two_threes.png") });
  // ＋ starts the next team (2026-11-12: "i got 3 teams but don't see team c")
  check("...and ＋ after the letters on every row, to start a third team (\"" + sixNew[0] + "\")", sixNew.length === 6 && sixNew.every((t) => t === "＋ Start a new team: Team C"), sixNew);
  const firstName = await page.evaluate(() => { const row = document.querySelector("#roster-list li.roster-row"); row.querySelector(".team-toggle .team-new").click(); return row.textContent; });
  await sleep(500);
  const afterNew = await page.evaluate(() => ({
    teams: JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).players.map((p) => p.name + ":" + p.teamId),
    letters: [...document.querySelectorAll("#roster-list .team-toggle")].map((row) => [...row.querySelectorAll("button:not(.team-new)")].map((x) => x.textContent).join("")),
    plus: document.querySelectorAll("#roster-list .team-toggle .team-new").length
  }));
  check("...＋ tapped: that player on Team C (" + afterNew.teams.join(", ") + "), A B C on every row, no ＋ left (six: not enough for a 4th pair)", afterNew.teams.filter((t) => /:C$/.test(t)).length === 1 && afterNew.letters.length === 6 && afterNew.letters.every((l) => l === "ABC") && afterNew.plus === 0, { firstName, afterNew });

  // ---- three teams, Winner Stays, a race to 2: one race for every team (2026-11-15) ----
  await open(board(["Luigi", "Luc", "Ann", "Bob", "Cat", "Dan"]));
  await sheet("teams", "8ball");
  await page.evaluate(() => document.getElementById("btn-board-game").click());
  await sleep(300);
  await page.evaluate(() => { document.querySelector('input[name="gs-race"][value="race"]').click(); const i = document.getElementById("gs-race-to"); i.value = "2"; i.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.evaluate(() => document.getElementById("btn-game-sheet-apply").click());
  await sleep(900);
  const said1 = await teamWin("A");
  const r1 = Object.assign(await look(), { wins: (await st()).teamWins, ribbon: await page.evaluate(() => [...document.querySelectorAll("#scoreboard .team-card")].filter((c) => c.querySelector(".card-hill-ribbon")).map((c) => c.dataset.teamId).join()) });
  // (on the hill: a ribbon on the team's card since the review of 2026-12-09)
  check("race to 2, three teams: A wins a rack - B out, C in (" + r1.cards.join(" v ") + "), A 1, \"on the hill\" on A's card", r1.cards.join() === "A,C" && r1.wins.A === 1 && r1.ribbon === "A", { r1, said1 });
  await page.evaluate((id) => document.querySelector('#scoreboard .team-card[data-team-id="' + id + '"] .btn-ball.plus').click(), "A");
  await sleep(1200);
  const raceWon = await page.evaluate(() => document.getElementById("milestone-overlay").classList.contains("hidden") ? "" : document.getElementById("milestone-overlay").textContent.replace(/\s+/g, " ").trim().slice(0, 90));
  check("...A wins again: 2 of 2 - the race is won (\"" + raceWon + "\"), not left open", /Luigi & Bob/.test(raceWon), raceWon);

  // ---- a team on Standby (2026-11-29: "if a team lose it should be replaced by the standby team automatically
  // if the (should be there) checkbox is clicked"): A and B at the table, C's two on Standby - the board's
  // 🎱 Winner Stays switch is there, off; a rack with it off changes nobody; ticked: C is next, and the losing
  // team is replaced by it; unticked: the two at the table play on, the third stands by ----
  const sb = JSON.parse(board(["Kim", "Ann", "Jo", "Bob"], [{ id: "cy", name: "Cy", playing: false, balls: 0, teamId: "C" }, { id: "di", name: "Di", playing: false, balls: 0, teamId: "C" }]));
  sb.players.forEach((p, i) => { if (!p.teamId) p.teamId = i < 2 ? "A" : "B"; });
  Object.assign(sb.currentGame, { gameType: "8ball", target: 1, unit: "rack", mode: "teams" });
  await open(JSON.stringify(sb));
  const sb0 = await look();
  check("a team on Standby (A Kim & Ann, B Jo & Bob at the table, C Cy & Di on Standby): the board's 🎱 Winner Stays switch is there, off - A v B, nobody next", sb0.switchShown && !sb0.switchOn && sb0.cards.join() === "A,B" && !/Next up/.test(sb0.line), sb0);
  await teamWin("A");
  const sb1 = await look();
  check("...off: A wins a rack - still A v B, C on Standby", sb1.cards.join() === "A,B" && sb1.waiting.join() === "Cy,Di" && !sb1.queue, sb1);
  await page.evaluate(() => document.getElementById("board-winner-stays-checkbox").click());
  await sleep(700);
  const sb2 = await look();
  if (OUT) await page.screenshot({ path: path.join(OUT, "team_standby_next.png") });
  check("...the switch ticked: A v B play on, \"Next up: Cy & Di\"", sb2.queue === true && sb2.cards.join() === "A,B" && /Next up: Cy & Di/.test(sb2.line), sb2);
  const saidIn = await teamWin("A");
  const sb3 = await look();
  check("...A wins: B out, the Standby team in by itself (" + sb3.cards.join(" v ") + ", \"" + saidIn.replace(/\s+/g, " ").trim().slice(0, 70) + "\"), Jo & Bob next", sb3.cards.join() === "A,C" && sb3.waiting.join() === "Jo,Bob" && /Cy & Di in,/.test(saidIn) && /Next up: Jo & Bob/.test(sb3.line), { sb3, saidIn });
  await teamWin("C");
  const sb4 = await look();
  check("...C wins: A out, B back in (" + sb4.cards.join(" v ") + ")", sb4.cards.slice().sort().join() === "B,C" && sb4.waiting.join() === "Kim,Ann", sb4);
  await page.evaluate(() => document.getElementById("board-winner-stays-checkbox").click());
  await sleep(700);
  const sb5 = await look();
  check("...the switch unticked: the two at the table play on, the third stands by - and it stays off", sb5.queue === false && sb5.cards.slice().sort().join() === "B,C" && sb5.waiting.join() === "Kim,Ann" && !/Next up/.test(sb5.line) && sb5.switchShown && !sb5.switchOn, sb5);

  // ---- ...and Standby players with no team at all (a Standby player can't be given a letter in the Players
  // list - "playing in tablet and the checkbox is not there"): the switch is there; ticked, the two on Standby
  // are Team C, next up; five on the roster - one on Standby, not enough for a team: no switch ----
  const free = JSON.parse(board(["Kim", "Ann", "Jo", "Bob"], [{ id: "cy", name: "Cy", playing: false, balls: 0 }, { id: "di", name: "Di", playing: false, balls: 0, teamId: "A" }]));
  free.players.forEach((p, i) => { if (p.playing) p.teamId = i < 2 ? "A" : "B"; });
  Object.assign(free.currentGame, { gameType: "8ball", target: 1, unit: "rack", mode: "teams" });
  await open(JSON.stringify(free));
  const fr0 = await look();
  check("Standby players with no team of their own (Cy: none, Di: an old A): the board's 🎱 Winner Stays switch is there, off", fr0.switchShown && !fr0.switchOn && fr0.cards.join() === "A,B", fr0);
  await page.evaluate(() => document.getElementById("board-winner-stays-checkbox").click());
  await sleep(700);
  const fr1 = await look();
  check("...ticked: Cy & Di are Team C, \"Next up: Cy & Di\" - A (Kim & Ann) v B at the table as they were", fr1.queue === true && fr1.cards.join() === "A,B" && (fr1.teams.C || []).join() === "Cy,Di" && (fr1.teams.A || []).join() === "Kim,Ann" && /Next up: Cy & Di/.test(fr1.line), fr1);
  const saidFree = await teamWin("B");
  const fr2 = await look();
  check("...B wins: A out, Cy & Di in by themselves (" + fr2.cards.join(" v ") + ")", fr2.cards.slice().sort().join() === "B,C" && fr2.waiting.join() === "Kim,Ann" && /Cy & Di in,/.test(saidFree), { fr2, saidFree });
  const lone = JSON.parse(board(["Kim", "Ann", "Jo", "Bob"], [{ id: "cy", name: "Cy", playing: false, balls: 0 }]));
  lone.players.forEach((p, i) => { if (p.playing) p.teamId = i < 2 ? "A" : "B"; });
  Object.assign(lone.currentGame, { gameType: "8ball", target: 1, unit: "rack", mode: "teams" });
  await open(JSON.stringify(lone));
  const ln = await look();
  check("...one player on Standby with teams of two: not a team - no switch", !ln.switchShown && ln.cards.join() === "A,B", ln);

  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack)); process.exit(1); });
