// (since 2026-12-08 the app now runs here under the rules as they were - js/lib/rating.js rules.newcomerFloor set to 1:
// the app before had no 🛡 newcomer share)
// The rating rules moved out of js/app.js into js/lib/rating.js (2026-12-07, Clubs - so the accounts
// server rates a game exactly as the app does, docs/clubs-design.md "Ratings"): the same recorded
// history rated by the app as it was (the commit before js/lib/rating.js, from a copy - git archive)
// and by the app now, side by side - the saved ratings (localStorage, byte for byte) and the games
// marked rated must be the same after every step:
// - a club's history seeded into storage (the players' game logs, two leagues, a rating set by hand,
//   a reset): one on one at every weight (a rack, races to 3, 5, 9 and 15, Straight Pool to 75, 100
//   and 150, 38-point 9-Ball, One Pocket), free-for-alls (one beats two, one beats three), team
//   games, 🔁 Rotating Teams, an old team game from before team games were rated, a regular past
//   20 games among newcomers, APA 9-Ball and 8-Ball league matches;
//   A. the start's backfill (the old team game left unrated, the leagues not in it);
//   B. the recompute at the next start after "Add to what's here" (ratings set by hand kept);
//   C. 🔧 Recompute All Ratings (the games only);
//   D. live on the board: two racks one on one, a free-for-all (Straight Pool, three at the
//      table), a team rack, a Rotating Teams rack, then three racks, a restart, the keypad's "−"
//      takes the last one back (undo), and 🗑 deletes the first of them (a point out of the
//      middle - the later ones move with it);
//   E. 🔧 Recompute All Ratings again;
// - the edge cases (A, B, C): "bob" and "Bob" in the ratings store, "José" typed two ways, "Jo  Bob",
//   "ben" where "Ben" is known, a name twice in one free-for-all, games saved without a unit, 520
//   games between two players (past the 500-point history cap);
// - and in Node: js/lib/rating.js replay of the club's games (as the server will have them) gives
//   the old app's B exactly.
// With --write-fixture: that B, and the games as js/lib/rating.js takes them, written to
// accounts/test/fixtures/rating-replay.json - what tests/unit/rating.test.js, accounts/test/
// rating.test.ts (Node) and accounts/test/workers-rating.ts (the Workers runtime) replay.
// Its own file servers on 5050 (the app before) and 5051 (now).
// usage: node tests/probe_rating_lib.js [--old <commit>] [--write-fixture]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, execSync } = require("child_process");
const R = require("../js/lib/rating.js");
R.rules.newcomerFloor = 1; // (🛡 the rules as they were, as the app before had them - see the top)
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORTS = { before: 5050, now: 5051 };
const FIXTURE = path.join(REPO, "accounts", "test", "fixtures", "rating-replay.json");
const WRITE_FIXTURE = process.argv.indexOf("--write-fixture") !== -1;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RATINGS = "poolMasterCounter.ratings.v1", RATED = "poolMasterCounter.ratedGames.v1", STATS = "poolMasterCounter.playerStats.v1";
const STATE = "poolMasterCounter.state.v2", LEAGUES = "poolMasterCounter.leagues.v1", RULES = "poolMasterCounter.teamRatingRules.v1";
const RECOMPUTE = "poolMasterCounter.ratingsRecomputePending.v1";

// ---- the app before: the commit before js/lib/rating.js was added (or HEAD, while it isn't committed) ----
function beforeCommit() {
  const i = process.argv.indexOf("--old");
  if (i !== -1) return process.argv[i + 1];
  const added = execFileSync("git", ["log", "--diff-filter=A", "--format=%H", "--", "js/lib/rating.js"], { cwd: REPO, encoding: "utf8" }).trim().split("\n").filter(Boolean);
  return added.length ? added[added.length - 1] + "^" : "HEAD";
}
const BEFORE = beforeCommit();
const BEFORE_SHA = execFileSync("git", ["rev-parse", "--short", BEFORE], { cwd: REPO, encoding: "utf8" }).trim();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-rating-lib-"));
const BEFORE_DIR = path.join(TMP, "before");
fs.mkdirSync(BEFORE_DIR);
execSync("git archive --format=tar " + BEFORE_SHA + " | tar -x -C " + JSON.stringify(BEFORE_DIR), { cwd: REPO });

function serve(root, port) {
  const base = "http://localhost:" + port + "/";
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, base).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(root, p);
    if (!f.startsWith(root) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => site.listen(port, () => ok(site)));
}

// ---- the history ----
const T0 = Date.UTC(2026, 9, 1, 18, 0); // Oct 1, 6 p.m. UTC
const at = (day, minute) => new Date(T0 + day * 86400000 + minute * 60000).toISOString();
const game = (w, l, ts, extra) => Object.assign({ ts, gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: w, opponentNames: l, teammateNames: [], isTeam: false }, extra || {});
const NAMES = ["Ann", "Ben", "Cal", "Dee", "Eve", "Fay", "Gus", "Hal"];
const RACE = (n) => ({ target: n });
const NINE5 = { gameType: "9ball", gameLabel: "9-Ball", target: 5 };
const STRAIGHT = (n) => ({ gameType: "straight", gameLabel: "Straight Pool", target: n, unit: "points" });

function clubGames() {
  const g = [];
  // day 0: Ann a regular - 24 racks against Gus (Ann 2 of every 3)
  for (let i = 0; i < 24; i++) g.push(game(i % 3 === 2 ? ["Gus"] : ["Ann"], i % 3 === 2 ? ["Ann"] : ["Gus"], at(0, 10 + i)));
  // day 1: every weight
  g.push(game(["Ben"], ["Cal"], at(1, 0), NINE5));
  g.push(game(["Cal"], ["Dee"], at(1, 10), STRAIGHT(100)));
  g.push(game(["Dee"], ["Eve"], at(1, 20), { gameType: "9ball38", gameLabel: "38 Points 9-Ball", target: 38, unit: "points" }));
  g.push(game(["Eve"], ["Fay"], at(1, 30), { gameType: "onepocket", gameLabel: "One Pocket", target: 8, unit: "balls" }));
  g.push(game(["Fay"], ["Ann"], at(1, 40), { gameType: "10ball", gameLabel: "10-Ball", target: 3 }));
  g.push(game(["Ann"], ["Ben"], at(1, 50), RACE(9)));
  g.push(game(["Gus"], ["Hal"], at(1, 60), RACE(15)));
  g.push(game(["Hal"], ["Gus"], at(1, 70), STRAIGHT(150)));
  // free-for-alls
  g.push(game(["Ann"], ["Ben", "Cal"], at(1, 80)));
  g.push(game(["Dee"], ["Eve", "Fay", "Gus"], at(1, 90), RACE(3)));
  // team games, 🔁 Rotating Teams (one saved before teamRated was), an old team game (never rated at the time)
  g.push(game(["Ann", "Ben"], ["Cal", "Dee"], at(1, 100), { isTeam: true, teamRated: true }));
  g.push(game(["Eve", "Fay"], ["Gus", "Hal"], at(1, 110), { isTeam: true, teamRated: true, target: 3 }));
  g.push(game(["Ann", "Cal"], ["Ben", "Eve"], at(1, 120), { isTeam: true, teamRated: true, rotatingTeams: true }));
  g.push(game(["Gus", "Dee"], ["Hal", "Fay"], at(1, 130), Object.assign({ isTeam: true, rotatingTeams: true }, NINE5)));
  g.push(game(["Dee", "Eve"], ["Ann", "Fay"], at(1, 140), { isTeam: true }));
  // days 2-4: club nights, a fixed mix
  const kinds = [{}, RACE(3), NINE5, STRAIGHT(75)];
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < 48; i++) {
    const ts = at(2 + Math.floor(i / 16), i * 7);
    const a = NAMES[Math.floor(rnd() * 8)];
    let b = NAMES[Math.floor(rnd() * 8)];
    if (b === a) b = NAMES[(NAMES.indexOf(a) + 3) % 8];
    const kind = kinds[Math.floor(rnd() * kinds.length)];
    const others = NAMES.filter((n) => n !== a && n !== b);
    if (i % 12 === 5) g.push(game([a, others[0]], [b, others[1]], ts, Object.assign({ isTeam: true, teamRated: true, rotatingTeams: i % 24 === 17 }, kind)));
    else if (i % 12 === 9) g.push(game([a], [b, others[2]], ts, kind));
    else g.push(game([a], [b], ts, kind));
  }
  return g;
}
const match = (id, ts, a, b, w, sa, sb) => ({ id, ts, playerA: a, playerB: b, winner: w, scoreA: sa, scoreB: sb, leaguePointsA: w === a ? 2 : 0, leaguePointsB: w === b ? 2 : 0, season: 1, week: 1 });
const members = () => NAMES.map((name) => ({ name, skillLevel: 5, matchesPlayed: 0, matchesWon: 0, leaguePoints: 0 }));
const CLUB_LEAGUES = [
  { id: "lg-9", name: "Tuesday APA 9-Ball", format: "apa9ball", season: 1, week: 1, members: members(), teams: [], deletedMatchIds: [],
    matches: [match("lg9-1", at(2, 400), "Ann", "Ben", "Ann", 38, 22), match("lg9-2", at(3, 400), "Cal", "Dee", "Dee", 31, 44), match("lg9-3", at(4, 400), "Eve", "Hal", "Eve", 20, 3)] },
  { id: "lg-8", name: "Thursday 8-Ball", format: "apa8ball", season: 1, week: 1, members: members(), teams: [], deletedMatchIds: [],
    matches: [match("lg8-1", at(2, 410), "Fay", "Gus", "Gus", 2, 5), match("lg8-2", at(3, 410), "Ben", "Hal", "Ben", 4, 0), match("lg8-3", at(4, 410), "Gus", "Ann", "Ann", 1, 9)] }
];
// a rating set by hand (Hal, before his first game) and a reset (Eve, in the middle of her games)
const CLUB_RATINGS = {
  Hal: { name: "Hal", rating: 520, gamesPlayed: 0, history: [{ ts: at(0, 5), rating: 520, delta: 120 }] },
  Eve: { name: "Eve", rating: 400, gamesPlayed: 0, history: [{ ts: at(3, 2), rating: 400, delta: 0, reset: true }] }
};

function edgeGames() {
  const g = [];
  for (let i = 0; i < 520; i++) g.push(game(i % 5 < 3 ? ["Kim"] : ["Lou"], i % 5 < 3 ? ["Lou"] : ["Kim"], at(10 + Math.floor(i / 100), i % 100)));
  const nfd = "José", nfc = "José";
  g.push(game([nfd], ["Ana"], at(20, 0)), game(["Ana"], [nfc], at(20, 5)), game([nfc], ["Ana"], at(20, 10)));
  g.push(game(["Jo  Bob"], ["Ana"], at(20, 15)), game(["Jo Bob"], ["ben"], at(20, 20)), game(["Ben"], ["Jo Bob"], at(20, 25)));
  g.push(game(["Kim"], ["Lou", "lou"], at(20, 30))); // (a name twice in one free-for-all)
  const noUnit = (x) => { delete x.unit; return x; };
  g.push(noUnit(game(["Ana"], ["Ben"], at(20, 35), { gameType: "9ball", gameLabel: "9-Ball", target: 3 })));
  g.push(noUnit(game(["Ben"], ["Ana"], at(20, 40), { gameType: "straight", gameLabel: "Straight Pool", target: 100 })));
  g.push(noUnit(game(["Ana"], ["Kim"], at(20, 45), { gameType: "10ball", gameLabel: "10-Ball", target: 1 })));
  g.push(game(["bob"], ["Ana"], at(20, 50)));
  return g;
}
const EDGE_RATINGS = {
  bob: { name: "bob", rating: 430, gamesPlayed: 5, history: [{ ts: at(5, 0), rating: 430, delta: 30, fromGame: true }] },
  Bob: { name: "Bob", rating: 415, gamesPlayed: 25, history: [{ ts: at(5, 10), rating: 415, delta: -15, fromGame: true }] },
  zed: { name: "zed", rating: 377, gamesPlayed: 2, history: [{ ts: at(5, 20), rating: 377, delta: -23 }] }
};

// the players' saved game logs for these games (each player's copy, as typed - the app merges case variants)
function logsFor(games) {
  const out = {};
  const put = (name, g, won) => {
    const date = g.ts.slice(0, 10);
    if (!out[name]) out[name] = { name, sessions: [] };
    let s = out[name].sessions.find((x) => x.date === date);
    if (!s) { s = { date, wins: 0, gamesWon: [], opponents: [], games: [], wonTournament: false }; out[name].sessions.push(s); }
    s.games.push(Object.assign({}, g, { result: won ? "won" : "lost" }));
    if (won) { s.wins++; s.gamesWon.push(g.gameLabel); }
  };
  games.forEach((g) => { g.winnerNames.forEach((n) => put(n, g, true)); g.opponentNames.forEach((n) => put(n, g, false)); });
  return out;
}
const boardState = (players, extra) => Object.assign({ players: players.map((p, i) => ({ id: "p" + i, name: p[0], playing: true, balls: 0, teamId: p[1] || null })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
  currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } }, extra || {});
const teamsGame = { currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "teams" } };

// every ISO time in a saved value that isn't one of the history's own: the live games' - named by
// their order (L1, L2...), the same steps on both apps giving the same order
function normalized(raw, seededTs) {
  const live = Array.from(new Set((raw.match(/"\d{4}-\d\d-\d\dT[\d:.]+Z"/g) || []).map((s) => s.slice(1, -1)).filter((t) => !seededTs.has(t)))).sort();
  const name = {};
  live.forEach((t, i) => { name[t] = "L" + (i + 1); });
  return raw.replace(/"(\d{4}-\d\d-\d\dT[\d:.]+Z)"/g, (all, t) => (name[t] ? '"' + name[t] + '"' : all));
}

(async () => {
  console.log("the app before: " + BEFORE + " (" + BEFORE_SHA + "), js/lib/rating.js " + (fs.existsSync(path.join(BEFORE_DIR, "js/lib/rating.js")) ? "PRESENT - not the app before!" : "absent"));
  check("the app before has no js/lib/rating.js (its own rating code in js/app.js)", !fs.existsSync(path.join(BEFORE_DIR, "js/lib/rating.js")) && /function applyPairwiseRatingResult/.test(fs.readFileSync(path.join(BEFORE_DIR, "js/app.js"), "utf8")));
  check("the app now loads js/lib/rating.js before js/app.js", (() => { const html = fs.readFileSync(path.join(REPO, "index.html"), "utf8"); const a = html.indexOf('src="js/lib/rating.js'), b = html.indexOf('src="js/app.js'); return a !== -1 && a < b; })());
  const servers = [await serve(BEFORE_DIR, PORTS.before), await serve(REPO, PORTS.now)];
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 860 } });

  const club = clubGames();
  const clubTs = new Set(club.map((g) => g.ts).concat(CLUB_LEAGUES.flatMap((l) => l.matches.map((m) => m.ts)), Object.values(CLUB_RATINGS).flatMap((r) => r.history.map((h) => h.ts))));
  const edge = edgeGames();
  const edgeTs = new Set(edge.map((g) => g.ts).concat(Object.values(EDGE_RATINGS).flatMap((r) => r.history.map((h) => h.ts))));

  async function run(which) {
    const BASE = "http://localhost:" + PORTS[which] + "/";
    const errors = [];
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.dismiss());
    // (🛡 the app now, under the rules as they were: the app before js/lib/rating.js had no newcomer share - since
    // 2026-12-08 a regular moves by a share of a game against a newcomer. The rules' one knob set as the library
    // registers, before the app's first rating - everything else must still be the same, byte for byte)
    if (which === "now") await page.evaluateOnNewDocument(() => {
      const lib = {};
      Object.defineProperty(lib, "rating", { configurable: true, enumerable: true, get() { return this.__rating; }, set(r) { if (r && r.rules) r.rules.newcomerFloor = 1; Object.defineProperty(this, "__rating", { value: r, writable: true, configurable: true }); } });
      window.PMCLib = lib;
    });
    const saved = () => page.evaluate((k1, k2) => ({ ratings: localStorage.getItem(k1), rated: localStorage.getItem(k2) }), RATINGS, RATED);
    const boot = async () => { await page.goto(BASE, { waitUntil: "networkidle2" }); await sleep(900); };
    // A fresh app holding these stores
    const fresh = async (stores) => {
      await page.goto(BASE + "manifest.json");
      await page.evaluate((stores) => {
        localStorage.clear();
        localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
        Object.keys(stores).forEach((k) => localStorage.setItem(k, JSON.stringify(stores[k])));
      }, stores);
      await boot();
    };
    // the same app, another board (the ratings and game logs kept)
    const board = async (state) => {
      await page.goto(BASE + "manifest.json");
      await page.evaluate((k, s) => localStorage.setItem(k, JSON.stringify(s)), STATE, state);
      await boot();
    };
    const recomputeAtStart = async () => {
      await page.evaluate((k) => localStorage.setItem(k, "1"), RECOMPUTE);
      await page.reload({ waitUntil: "networkidle2" });
      await sleep(900);
    };
    const confirm = async () => { await page.waitForSelector("#confirm-modal-overlay:not(.hidden)", { timeout: 5000 }); await page.click("#btn-confirm-modal-ok"); await sleep(400); };
    const recomputeButton = async () => {
      await page.evaluate(() => document.getElementById("btn-recompute-all-ratings").click());
      await sleep(300);
      await confirm();
      await confirm();
      await sleep(500);
    };
    const plus = async (name) => {
      await page.evaluate((name) => [...document.querySelectorAll("#scoreboard button.btn-ball.plus")].find((x) => x.getAttribute("aria-label").endsWith(" for " + name)).click(), name);
      await sleep(700);
    };
    const teamPlus = async (team) => {
      await page.evaluate((team) => document.querySelector('#scoreboard .team-card[data-team-id="' + team + '"] .btn-ball.plus').click(), team);
      await sleep(800);
    };
    const out = {};

    // ---- the club ----
    await fresh({ [STATS]: logsFor(club), [LEAGUES]: CLUB_LEAGUES, [RATINGS]: CLUB_RATINGS, [RULES]: 1 });
    out.clubA = await saved();
    await recomputeAtStart();
    out.clubB = await saved();
    await recomputeButton();
    out.clubC = await saved();
    // D: live
    await board(boardState([["Ann"], ["Ben"]]));
    await plus("Ann");
    await plus("Ben");
    // (a free-for-all: Straight Pool with three Playing - everyone at the table, Cal on 2 of 3)
    const ffa = boardState([["Ann"], ["Ben"], ["Cal"]], { currentGame: { gameType: "straight", target: 3, unit: "points", mode: "individual" } });
    ffa.players[2].balls = 2;
    await board(ffa);
    await plus("Cal");
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(300);
    await board(boardState([["Ann", "A"], ["Cal", "B"], ["Ben", "A"], ["Dee", "B"]], teamsGame));
    await teamPlus("A");
    await board(boardState([["Eve", "A"], ["Gus", "B"], ["Fay", "A"], ["Hal", "B"]], Object.assign({ rotatingTeamsEnabled: true }, teamsGame)));
    await teamPlus("B");
    await board(boardState([["Ann"], ["Ben"]]));
    await plus("Ann");
    await plus("Ben");
    await plus("Ann");
    const threeRacks = await saved();
    await page.reload({ waitUntil: "networkidle2" }); // (↩ Undo's snapshots gone: "−" takes the game back from the ratings' history)
    await sleep(900);
    // (a rack game's card has no "−": the keypad's - number 1 picks Ann, "−" takes her last win back)
    await page.keyboard.press("1");
    await sleep(300);
    await page.keyboard.press("-");
    await sleep(300);
    await confirm();
    const undone = await saved();
    await page.evaluate(() => { if (document.getElementById("app").classList.contains("focus-mode")) document.getElementById("btn-toggle-focus").click(); });
    await sleep(400);
    await page.evaluate(() => { const p = document.getElementById("history-panel"); if (p && p.classList.contains("collapsed")) p.querySelector(".panel-toggle").click(); });
    await sleep(300);
    const historyRows = await page.evaluate(() => document.querySelectorAll("#history-list li").length);
    await page.evaluate(() => document.querySelectorAll("#history-list li")[1].querySelector(".history-delete").click());
    await sleep(300);
    await confirm();
    out.clubD = await saved();
    out.liveSteps = { threeRacks, undone, historyRows };
    await recomputeButton();
    out.clubE = await saved();

    // ---- the edge cases ----
    await fresh({ [STATS]: logsFor(edge), [RATINGS]: EDGE_RATINGS, [RULES]: 1 });
    out.edgeA = await saved();
    await recomputeAtStart();
    out.edgeB = await saved();
    await recomputeButton();
    out.edgeC = await saved();

    out.errors = errors;
    await page.close();
    return out;
  }

  const before = await run("before");
  const now = await run("now");

  // ---- the same, step by step ----
  const steps = [
    ["clubA", "the club, A - the start's backfill", clubTs],
    ["clubB", "the club, B - the recompute at the next start (ratings set by hand kept)", clubTs],
    ["clubC", "the club, C - 🔧 Recompute All Ratings", clubTs],
    ["clubD", "the club, D - live: one on one, a free-for-all, a team rack, Rotating Teams, an undo and a delete", clubTs],
    ["clubE", "the club, E - 🔧 Recompute All Ratings after the live games", clubTs],
    ["edgeA", "the edge cases, A - backfill (case variants merged, 520 games, no unit)", edgeTs],
    ["edgeB", "the edge cases, B - the recompute at the next start", edgeTs],
    ["edgeC", "the edge cases, C - 🔧 Recompute All Ratings", edgeTs]
  ];
  const brief = (raw) => { const r = JSON.parse(raw || "{}"); return Object.keys(r).map((k) => k + " " + r[k].rating + "/" + r[k].gamesPlayed).join(", "); };
  steps.forEach(([key, label, seeded]) => {
    const a = before[key], b = now[key];
    const sameRatings = normalized(a.ratings || "", seeded) === normalized(b.ratings || "", seeded);
    const sameRated = normalized(a.rated || "", seeded) === normalized(b.rated || "", seeded);
    const players = Object.keys(JSON.parse(b.ratings || "{}")).length;
    check(label + ": the same saved ratings, byte for byte (" + players + " players, " + (b.ratings || "").length + " bytes), the same games marked rated",
      sameRatings && sameRated && players > 0, { sameRatings, sameRated, before: brief(a.ratings), now: brief(b.ratings) });
  });
  console.log("      the club after E: " + brief(now.clubE.ratings));
  // the steps really moved things (not the same because nothing happened)
  const dist = (raw) => { const r = JSON.parse(raw); return Object.keys(r).map((k) => r[k].rating).join(); };
  check("...each step changed the ratings (A -> B -> C -> D -> E all different)", new Set(["clubA", "clubB", "clubC", "clubD", "clubE"].map((k) => dist(now[k].ratings))).size === 5);
  const liveTs = (raw) => (raw.match(/"\d{4}-\d\d-\d\dT[\d:.]+Z"/g) || []).filter((s) => !clubTs.has(s.slice(1, -1))).length;
  check("...D: the undo took a game's points out (" + liveTs(now.liveSteps.threeRacks.ratings) + " -> " + liveTs(now.liveSteps.undone.ratings) + " live points), the delete one more (" + liveTs(now.clubD.ratings) + "), " + now.liveSteps.historyRows + " games left in Recent Games before it",
    liveTs(now.liveSteps.undone.ratings) === liveTs(now.liveSteps.threeRacks.ratings) - 2 && liveTs(now.clubD.ratings) === liveTs(now.liveSteps.undone.ratings) - 2 && now.liveSteps.historyRows === 2,
    { three: liveTs(now.liveSteps.threeRacks.ratings), undone: liveTs(now.liveSteps.undone.ratings), deleted: liveTs(now.clubD.ratings), rows: now.liveSteps.historyRows });
  check("...the same in the app before (the undo and the delete)", normalized(before.liveSteps.undone.ratings, clubTs) === normalized(now.liveSteps.undone.ratings, clubTs));
  const edgeKeys = Object.keys(JSON.parse(now.edgeA.ratings));
  check("...the edge cases: one Bob, one José, one Jo Bob, Zed capitalised (" + edgeKeys.join(", ") + ")",
    edgeKeys.filter((k) => /^bob$/i.test(k)).length === 1 && edgeKeys.filter((k) => k.normalize("NFC").toLowerCase() === "josé").length === 1 && edgeKeys.indexOf("Zed") !== -1 && edgeKeys.filter((k) => /^jo\s+bob$/i.test(k)).length === 1, edgeKeys);
  const kim = JSON.parse(now.edgeC.ratings).Kim;
  check("...520 games: Kim's history keeps the last 500 points, " + kim.gamesPlayed + " games played", kim.history.length === 500 && kim.gamesPlayed === 522, { len: kim.history.length, games: kim.gamesPlayed });

  // ---- the server's way: js/lib/rating.js replay of the club's games (as the server will have them) ----
  const manualOf = (raw) => {
    const r = JSON.parse(raw);
    const list = [];
    Object.keys(r).forEach((key) => (r[key].history || []).forEach((h) => { if (!h.fromGame && h.ts && typeof h.rating === "number") list.push({ ts: h.ts, manual: true, name: key, rating: h.rating, reset: !!h.reset }); }));
    return list;
  };
  const events = club.map((g) => ({ ts: g.ts, winners: g.winnerNames, losers: g.opponentNames, team: !!g.isTeam, rotating: !!g.rotatingTeams, weight: R.gameWeight(g.gameType, g.target, g.unit), gameType: g.gameType, target: g.target, unit: g.unit }))
    .concat(CLUB_LEAGUES.flatMap((l) => l.matches.map((m) => ({ ts: m.ts, winners: [m.winner], losers: [m.winner === m.playerA ? m.playerB : m.playerA], team: false, rotating: false, weight: R.leagueMatchWeight(l, m), league: l.format, scoreA: m.scoreA, scoreB: m.scoreB }))))
    .concat(manualOf(before.clubA.ratings));
  const replayed = R.replay(events.slice().reverse()); // (any order: replay puts them in time order)
  check("Node: js/lib/rating.js replay of the club's " + events.length + " games and ratings set by hand = the app before's B, byte for byte",
    JSON.stringify(replayed.ratings) === before.clubB.ratings && JSON.stringify(Object.keys(replayed.rated)) === before.clubB.rated, { replayed: brief(JSON.stringify(replayed.ratings)), before: brief(before.clubB.ratings) });
  const gamesOnly = R.replay(events.filter((e) => !e.manual));
  check("Node: ...and of the games alone = the app before's C (🔧 Recompute All Ratings)", JSON.stringify(gamesOnly.ratings) === before.clubC.ratings, { replayed: brief(JSON.stringify(gamesOnly.ratings)), before: brief(before.clubC.ratings) });

  if (WRITE_FIXTURE) {
    const fixture = {
      about: "A club's games (one on one at every weight, free-for-alls, team games, Rotating Teams, an old team game, APA league matches) and two ratings set by hand, as js/lib/rating.js replay takes them - and the ratings js/app.js made from them before the rules moved to js/lib/rating.js (its recompute at start, ratings set by hand kept). Written by tests/probe_rating_lib.js --write-fixture.",
      app: "js/app.js at " + BEFORE_SHA,
      events,
      expected: { ratings: JSON.parse(before.clubB.ratings), rated: JSON.parse(before.clubB.rated) }
    };
    const lines = ["{",
      '  "about": ' + JSON.stringify(fixture.about) + ",",
      '  "app": ' + JSON.stringify(fixture.app) + ",",
      '  "events": [', fixture.events.map((e) => "    " + JSON.stringify(e)).join(",\n"), "  ],",
      '  "expected": {', '    "ratings": {', Object.keys(fixture.expected.ratings).map((k) => "      " + JSON.stringify(k) + ": " + JSON.stringify(fixture.expected.ratings[k])).join(",\n"), "    },",
      '    "rated": ' + JSON.stringify(fixture.expected.rated), "  }", "}", ""];
    fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
    fs.writeFileSync(FIXTURE, lines.join("\n"));
    check("fixture written: " + path.relative(REPO, FIXTURE) + " (" + events.length + " events, " + Object.keys(fixture.expected.ratings).length + " players)", JSON.stringify(JSON.parse(fs.readFileSync(FIXTURE, "utf8")).expected.ratings) === before.clubB.ratings);
  } else if (fs.existsSync(FIXTURE)) {
    const f = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
    check("the fixture (" + path.relative(REPO, FIXTURE) + ") still holds the app before's B for these games", JSON.stringify(f.expected.ratings) === before.clubB.ratings && JSON.stringify(f.events) === JSON.stringify(events));
  }

  check("no page errors (the app before)", before.errors.length === 0, before.errors);
  check("no page errors (now)", now.errors.length === 0, now.errors);
  await browser.close();
  servers.forEach((s) => s.close());
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); fs.rmSync(TMP, { recursive: true, force: true }); process.exit(1); });
