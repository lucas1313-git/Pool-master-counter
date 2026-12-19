// At the table (2026-12-09, the signed-in night test - C1 part 4, C3, C5, C6, C7, C8 parts 2-6), js/app.js +
// css/style.css (+ js/pairing.js, js/voice.js, js/spaces-client.js):
// - 🧙 the wizard's step 3 is a draft: a board at Ann 2–0 Bob (Winner Stays, Cy in line), step 3's taps change nothing
//   on the board and the list keeps its order (Dee sits in for Bob - "first in line", said); the summary says the race
//   starts over; 🎱 Start Game: Ann and Dee at the table, 0–0, the old games filed away, Bob first in line; the next
//   rack a race of its own - two races in the Day Report's 🏁 Races on this day;
// - 🎱 Current game settings: another game while the race has racks asks "Start a new race (0–0) or keep the
//   score?" - Keep: 9-Ball at 1–0; 🆕 New race: 10-Ball at 0–0; Teams asks too;
// - ▶️ New game: the game chips (8/9/10-Ball, Straight Pool, One Pocket) with the last game played picked (9-Ball);
//   names full width, four suggestions at most, under Player 1 and over nothing (Player 2 pushed down); ▶️ Start
//   above Cancel; "Bob" typed first sits on card ①; the same group tonight keeps Winner Stays and its line, but Dee,
//   gone home, stays home; last week's board: no line carried over; Straight Pool from its chip: to 100 points;
// - ⏹ Stop the race at 1–1: "No winner" picked first; "Most games won" picked anyway: "⏹ Stopped 1–1: no winner", no
//   trophy, 0–0, one line in the Day Report ("Stopped 1–1: no winner (race to 5)"); a team race won: "Denis & Raf win …" (not "wins");
// - − on a card with no win just after a Winner Stays rack: "Nothing to take back for Cy - ↩ Undo the last rack?" -
//   Ann and Bob back at the table, Cy first in line, 0–0; the same with the page reloaded and ↩'s snapshots gone;
// - ✏️ Fix a score at 390 px: no word broken ("Marc-André", "Jean-Christophe Tremblay"), Zoe under "🏠 Gone home",
//   not "waiting";
// - names on the cards at 390x844 and 1366x768: "Big Ed", "Marc-André", "Jean-Christophe Tremblay" whole - never
//   clipped, at most two lines, no word broken; "Marc-André & Mia" the same; Teams at 390x844: both + on the screen,
//   no scrolling;
// - 👥 Players: Zoe (🏠 gone home) out of the list - "🏠 1 gone home - type their name to find them" - and back in it
//   when "zo" is typed; the top bar on one row at 820 px and at A++ with a Club, 👤 and one more small label;
// - the tour's Next above the + buttons, never on one; "🕐 Guest · 0/3 games"; the team chips' "Who potted the
//   winning ball - tap to change";
// - the website (a public host name): none of the computer's server addresses asked for (/api/pair/status,
//   /voice/events, /api/drive/status, /api/backup/drive-accounts); localhost: still asked;
// - with the real accounts backend (a Club "Le Bar du Coin"): ▶️ New game suggests its active roster only (not a
//   player taken off it, not another Club's); a player added on /manage › Add players lands on the board's list gone
//   home - not in the line, not in the live 👥 Players sheet; the top bar's Club picker says "🏛 Le Bar du Coin";
// - no page errors.
// Ports: its own file server on 5962 (TABLE_UI_PORT), the backend on 5963 (TABLE_UI_BACKEND_PORT) - this probe's
// range is 5960-5979, never 4173/4174.   usage: node tests/probe_table_ui.js [screenshot dir] [--no-backend]
// (the backend part needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const http = require("http");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.TABLE_UI_PORT) || 5962, BASE = "http://localhost:" + PORT + "/";
const SITE = "http://pmc-site.test:" + PORT + "/"; // (a public-looking host name, mapped to this machine)
const BPORT = Number(process.env.TABLE_UI_BACKEND_PORT) || 5963, ORIGIN = "http://localhost:" + BPORT, API = ORIGIN + "/api/account";
const OUT = process.argv.slice(2).filter((a) => !/^--/.test(a))[0];
const NO_BACKEND = process.argv.indexOf("--no-backend") !== -1;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2", UNDO = "poolMasterCounter.undo.v1";
const PASSWORD = "a long pass phrase 4 tests";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, step) {
  const end = Date.now() + (ms || 10000);
  let v;
  while (Date.now() < end) {
    try { v = await fn(); } catch (e) { v = null; }
    if (v) return v;
    await sleep(step || 250);
  }
  return v;
}
function portFree(p) {
  return new Promise((ok) => {
    const s = net.createServer();
    s.once("error", () => ok(false));
    s.listen(p, "127.0.0.1", () => s.close(() => ok(true)));
  });
}

// ---- boards ----
const minutesAgo = (m) => new Date(Date.now() - m * 60000).toISOString();
const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();
// a player's id, in the app's own format (another is given a new one on load): "2026-01-01-1-ann" for "Ann"
const pid = (n) => "2026-01-01-1-" + String(n).toLowerCase().replace(/[^a-z]/g, "");
// wins by name or lower-case name -> by id
const keyed = (wins) => { const out = {}; Object.keys(wins || {}).forEach((n) => { out[pid(n)] = wins[n]; }); return out; };
// a rack: `w` beat `l` (lower-case names), in race `race` with its score after it
function rack(ts, w, l, race, tally, extra) {
  const cap = (n) => n.charAt(0).toUpperCase() + n.slice(1);
  return Object.assign({ ts, raceId: race, gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: [cap(w)], winnerIds: [pid(w)], opponentNames: [cap(l)], isTeam: false,
    raceTarget: 5, raceTally: tally, summary: cap(w) + " won 8-Ball" }, extra || {});
}
// players by name ("Ann", ...): seated - the first two unless `seated` says; away: gone home
function board(names, o) {
  o = o || {};
  const players = names.map((n, i) => ({ id: pid(n), name: n, playing: o.seated ? o.seated.indexOf(n) !== -1 : i < 2, balls: 0,
    teamId: o.teams ? o.teams[i] : null, away: (o.away || []).indexOf(n) !== -1 ? true : undefined }));
  return JSON.stringify({
    players, playerWins: keyed(o.wins), teamWins: o.teamWins || {}, teamMvpWins: {}, gameHistory: o.history || [], gamesPlayedCount: (o.history || []).length,
    queue: (o.queue || []).map(pid), currentGame: Object.assign({ gameType: "8ball", target: 1, unit: "rack", mode: o.teams ? "teams" : "individual", queueEnabled: !!o.winnerStays }, o.game || {}),
    raceToWinsTarget: o.race || 5, rotation: { enabled: false, order: [], every: 1 }
  });
}

// ---- the backend (the Club part) ----
let server = null, serverLog = "";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-table-ui-"));
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted", EMAIL_PROVIDER: "log" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(BPORT), "--db", path.join(TMP, "accounts.sqlite"), "--static", REPO], { cwd: ACCOUNTS, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", (d) => { serverLog += d; });
  server.stderr.on("data", (d) => { serverLog += d; });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("the backend exited:\n" + serverLog);
    try { const r = await fetch(API + "/config"); if (r.ok) return; } catch (e) {}
    await sleep(150);
  }
  throw new Error("the backend didn't start in 20 s:\n" + serverLog);
}
function stopBackend() {
  return new Promise((done) => {
    if (!server || server.exitCode !== null) return done();
    server.once("exit", () => done());
    server.kill("SIGTERM");
    setTimeout(() => { try { server.kill("SIGKILL"); } catch (e) {} done(); }, 3000);
  });
}
function client() {
  let cookie = "";
  return async function call(method, p, body) {
    const headers = { Origin: ORIGIN, Accept: "application/json" };
    if (cookie) headers.Cookie = cookie;
    if (method !== "GET") headers["Content-Type"] = "application/json";
    const r = await fetch(API + p, { method, headers, body: method === "GET" ? undefined : JSON.stringify(body || {}) });
    const set = r.headers.getSetCookie();
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    return { status: r.status, body: data };
  };
}
async function signUpConfirmed(email) {
  const c = client();
  const s = await c("POST", "/signup", { email, phone: "+1 555 010 0000", password: PASSWORD });
  if (s.status !== 201) throw new Error("sign-up " + email + ": " + JSON.stringify(s));
  let link = null;
  for (let i = 0; i < 40 && !link; i++) {
    const m = (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages.find((x) => x.kind === "verify" || /verify-email/.test(x.link || ""));
    if (m) link = m.link;
    else await sleep(100);
  }
  const v = await c("POST", "/email/verify", { token: new URL(link).searchParams.get("token") });
  if (v.status !== 200) throw new Error("verify " + email + ": " + JSON.stringify(v));
  const l = await c("POST", "/login", { email, password: PASSWORD });
  if (l.status !== 200) throw new Error("login " + email + ": " + JSON.stringify(l));
  return c;
}

(async () => {
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const f = path.join(REPO, p === "/" ? "index.html" : p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", args: ["--host-resolver-rules=MAP pmc-site.test 127.0.0.1"] });
  const errors = [];
  const PHONE = { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
  const DESK = { width: 1366, height: 768 };
  try {
    // a device of its own with this board (and these other keys) on it, on the board
    async function device(game, viewport, extra, base, keepTips) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.__requests = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => page.__requests.push(r.url()));
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport || DESK);
      await page.goto((base || BASE) + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => { if (items[k] === null) localStorage.removeItem(k); else localStorage.setItem(k, items[k]); }); }, Object.assign({
        "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": keepTips ? null : "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000), "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" })
      }, game ? { [STATE]: game } : {}, extra || {}));
      await page.goto((base || BASE) + "index.html", { waitUntil: "networkidle2" });
      await sleep(1000);
      if (game) await toBoard(page);
      return page;
    }
    async function toBoard(page) {
      await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(500);
    }
    const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };
    const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), STATE);
    const seats = (st) => st.players.filter((p) => p.playing).map((p) => p.name).join(",");
    // (the app gives players ids of its own on load: by name)
    const winsOf = (st, name) => st.playerWins[(st.players.find((p) => p.name === name) || {}).id] || 0;
    const lineOf = (st) => (st.queue || []).map((id) => (st.players.find((p) => p.id === id) || {}).name);
    const noWins = (st) => !Object.keys(st.playerWins).some((k) => st.playerWins[k]);
    const cardNames = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2 .player-name")].map((n) => (n.querySelector(".player-name-text") || n).textContent.trim()));
    const popup = (page) => page.evaluate(() => {
      const o = document.getElementById("confirm-modal-overlay"), shown = (id) => { const b = document.getElementById(id); return b && !b.classList.contains("hidden") ? b.textContent.trim() : null; };
      return { open: !!o && !o.classList.contains("hidden"), text: document.getElementById("confirm-modal-message").textContent, ok: shown("btn-confirm-modal-ok"), extra: shown("btn-confirm-modal-extra"), cancel: shown("btn-confirm-modal-cancel") };
    });
    const clickId = (page, id) => page.evaluate((id) => document.getElementById(id).click(), id);
    const toastText = (page) => page.evaluate(() => (document.getElementById("page-toast") || {}).textContent || "");
    const bannerText = (page) => page.evaluate(() => (document.getElementById("win-banner") || {}).textContent || "");
    // a card's + clicked (a desktop's mouse: no hold), then the 1.5 s between two racks waited out
    async function plus(page, name) {
      await page.evaluate((name) => {
        const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => c.querySelector(".player-name").textContent.indexOf(name) !== -1);
        card.querySelector(".card-plus-zone .btn-ball.plus").click();
      }, name);
      await sleep(1700);
    }
    const cardMinus = (page, name) => page.evaluate((name) => {
      const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => c.querySelector(".player-name").textContent.indexOf(name) !== -1);
      const b = card && card.querySelector(".card-win-minus");
      return b ? { disabled: b.disabled, faint: b.classList.contains("is-empty"), opacity: getComputedStyle(b).opacity } : null;
    }, name);
    // the Day Report on the full page: 🏁 Races on this day, and the message's preview
    async function dayReport(page) {
      await page.evaluate(() => {
        if (document.getElementById("app").classList.contains("focus-mode")) document.getElementById("btn-toggle-focus").click();
        if (document.getElementById("day-notes-panel").classList.contains("collapsed")) document.getElementById("btn-toggle-day-notes-panel").click();
      });
      await sleep(900);
      return page.evaluate(() => ({
        races: [...document.querySelectorAll("#day-races-list .day-race")].map((li) => li.querySelector(".day-race-title").textContent + " | " + li.querySelector(".day-race-result").textContent),
        preview: (document.getElementById("day-report-preview-text") || {}).textContent || ""
      }));
    }

    // ==== 🧙 C3: the wizard's step 3 is a draft, and Start starts a fresh race ====
    {
      const r1 = minutesAgo(20);
      const game = board(["Ann", "Bob", "Cy", "Dee"], { winnerStays: true, queue: ["cy", "dee"], wins: { ann: 2 },
        history: [rack(minutesAgo(5), "ann", "bob", r1, { Ann: 2, Bob: 0 }), rack(r1, "ann", "bob", r1, { Ann: 1, Bob: 0 })] });
      const page = await device(game, DESK);
      const before = await saved(page);
      await clickId(page, "btn-open-wizard");
      await sleep(400);
      for (let i = 0; i < 2; i++) { await clickId(page, "wizard-btn-next"); await sleep(250); }
      const list = () => page.evaluate(() => [...document.querySelectorAll("#wizard-playing-list li")].map((li) => li.querySelector(".roster-name").textContent.trim() + ":" + li.querySelector(".btn-playing").textContent.trim()));
      const list0 = await list();
      check("step 3: the board's players in its order, Ann and Bob Playing (" + list0.join(" · ") + ")", list0.join("|") === "Ann:Playing|Bob:Playing|Cy:Standby|Dee:Standby", list0);
      await page.evaluate(() => [...document.querySelectorAll("#wizard-playing-list li")].find((li) => /Dee/.test(li.textContent)).querySelector(".btn-playing").click());
      await sleep(300);
      const list1 = await list(), said = await toastText(page);
      const during = await saved(page);
      check("...Dee's Standby tapped (Winner Stays, two seated): Dee Playing, Bob Standby - “" + said.trim() + "” - the list in the same order", list1.join("|") === "Ann:Playing|Bob:Standby|Cy:Standby|Dee:Playing" && /Dee plays; Bob is first in line\./.test(said), { list1, said });
      check("...and nothing on the board changed: Ann and Bob seated, 2–0, the line Cy then Dee", seats(during) === "Ann,Bob" && winsOf(during, "Ann") === 2 && lineOf(during).join("|") === "Cy|Dee" && JSON.stringify(lineOf(during)) === JSON.stringify(lineOf(before)) && JSON.stringify(await cardNames(page)) === JSON.stringify(["Ann", "Bob"]), { seats: seats(during), wins: during.playerWins, line: lineOf(during) });
      await page.evaluate(() => [...document.querySelectorAll("#wizard-playing-list li")].find((li) => /Cy/.test(li.textContent)).querySelector(".btn-playing").click());
      await sleep(300);
      await page.evaluate(() => [...document.querySelectorAll("#wizard-playing-list li")].find((li) => /Cy/.test(li.textContent)).querySelector(".btn-playing").click());
      await sleep(300);
      const list2 = await list();
      check("...Cy in (Dee out, first in line) and out again: the list never moved (" + list2.join(" · ") + ")", list2.map((x) => x.split(":")[0]).join("|") === "Ann|Bob|Cy|Dee" && list2.filter((x) => /Playing/.test(x)).length === 1, list2);
      await page.evaluate(() => [...document.querySelectorAll("#wizard-playing-list li")].find((li) => /Dee/.test(li.textContent)).querySelector(".btn-playing").click());
      await sleep(300);
      for (let i = 0; i < 2; i++) { await clickId(page, "wizard-btn-next"); await sleep(250); }
      const summary = await page.evaluate(() => [...document.querySelectorAll("#wizard-summary .wizard-summary-row")].map((r) => r.textContent));
      check("step 5: “Players playing 2 of 4”, Winner Stays on - next up: Bob (promised first in line), the race a new one from 0–0 (" + summary.join(" · ") + ")",
        summary.some((s) => /Players playing\s*2 of 4/.test(s)) && summary.some((s) => /Winner Stays\s*On - next up: Bob/.test(s)) && summary.some((s) => /The race\s*A new one, from 0–0/.test(s)), summary);
      await clickId(page, "wizard-btn-start");
      await sleep(900);
      const after = await saved(page);
      check("🎱 Start Game: Ann and Dee at the table (" + seats(after) + "), 0–0, no game left on the board, the line starting with Bob (" + lineOf(after).join(", ") + ")",
        seats(after) === "Ann,Dee" && noWins(after) && after.gameHistory.length === 0 && lineOf(after)[0] === "Bob" && JSON.stringify(await cardNames(page)) === JSON.stringify(["Ann", "Dee"]), { seats: seats(after), wins: after.playerWins, games: after.gameHistory.length, line: lineOf(after) });
      await plus(page, "Ann");
      const next = await saved(page);
      check("...the next rack (Ann beats Dee) is a race of its own - its raceId isn't the old race's", next.gameHistory.length === 1 && !!next.gameHistory[0].raceId && next.gameHistory[0].raceId !== r1, next.gameHistory[0]);
      const rep = await dayReport(page);
      check("...🏁 Races on this day: two races - the old 2–0 and the new 1–0 (" + rep.races.join(" / ") + ")", rep.races.length === 2 && /Ann 2 – 0 Bob/.test(rep.races.join(" ")) && /Ann 1 – 0 Dee/.test(rep.races.join(" ")), rep.races);
      await shot(page, "tu-01-wizard-two-races");
    }

    // ==== 🎱 C3: another game, or Teams, while the race has racks: asked ====
    {
      const r1 = minutesAgo(4);
      const page = await device(board(["Ann", "Bob", "Cy", "Dee"], { wins: { ann: 1 }, history: [rack(r1, "ann", "bob", r1, { Ann: 1, Bob: 0 })] }), DESK);
      const pickGame = async (type) => {
        await clickId(page, "btn-board-game");
        await sleep(300);
        await page.evaluate((type) => { const s = document.getElementById("gs-game-type"); s.value = type; s.dispatchEvent(new Event("change", { bubbles: true })); document.getElementById("btn-game-sheet-apply").click(); }, type);
        await sleep(400);
      };
      await pickGame("9ball");
      let p = await popup(page);
      check("9-Ball at 1–0: “A race is on the board: Ann 1–0 Bob. Start a new race (0–0) or keep the score?” - 🆕 New race (0–0) / Keep the score",
        p.open && p.text === "A race is on the board: Ann 1–0 Bob. Start a new race (0–0) or keep the score?" && p.ok === "🆕 New race (0–0)" && p.extra === "Keep the score" && p.cancel === null, p);
      await clickId(page, "btn-confirm-modal-extra");
      await sleep(400);
      let st = await saved(page);
      check("...Keep the score: 9-Ball, still 1–0", st.currentGame.gameType === "9ball" && winsOf(st, "Ann") === 1 && st.gameHistory.length === 1, { game: st.currentGame.gameType, wins: st.playerWins });
      await pickGame("10ball");
      await page.keyboard.press("Escape");
      await sleep(400);
      st = await saved(page);
      check("...10-Ball, Escape: the score kept (never a new race nobody chose), 10-Ball", st.currentGame.gameType === "10ball" && winsOf(st, "Ann") === 1, { game: st.currentGame.gameType, wins: st.playerWins });
      await pickGame("8ball");
      await clickId(page, "btn-confirm-modal-ok");
      await sleep(500);
      st = await saved(page);
      check("...8-Ball, 🆕 New race: 0–0, the board's games filed away, the banner says it (“" + (await bannerText(page)).slice(0, 90) + "”)",
        st.currentGame.gameType === "8ball" && noWins(st) && st.gameHistory.length === 0 && /New race, 0–0/.test(await bannerText(page)), { game: st.currentGame.gameType, wins: st.playerWins, games: st.gameHistory.length });
      await plus(page, "Ann");
      await clickId(page, "btn-board-game");
      await sleep(300);
      await page.evaluate(() => { const r = [...document.querySelectorAll('input[name="gs-mode"]')].find((x) => x.value === "teams"); r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); document.getElementById("btn-game-sheet-apply").click(); });
      await sleep(400);
      p = await popup(page);
      check("Individual → Teams with a rack in the race: asked the same", p.open && /Start a new race \(0–0\) or keep the score\?/.test(p.text), p);
      await page.keyboard.press("Escape");
      await sleep(300);
    }

    // ==== ▶️ C6 + C1.4: New game ====
    {
      const r1 = minutesAgo(30);
      const nine = (ts, w, l, tally) => rack(ts, w, l, r1, tally, { gameType: "9ball", gameLabel: "9-Ball" });
      const game = board(["Ann", "Bob", "Cy", "Dee", "Eve", "Fay", "Gus", "Hal"], { winnerStays: true, queue: ["cy"], away: ["Dee"], wins: { ann: 1, bob: 1 }, game: { gameType: "9ball" },
        history: [nine(minutesAgo(3), "bob", "ann", { Ann: 1, Bob: 1 }), nine(r1, "ann", "bob", { Ann: 1, Bob: 0 })] });
      const page = await device(game, PHONE, { "poolMasterCounter.contacts.v1": JSON.stringify({ Ann: {}, Bob: {}, Cy: {}, Dee: {}, Eve: {}, Fay: {}, Gus: {}, Hal: {}, Ivy: {} }) });
      await clickId(page, "btn-board-new-game");
      await sleep(500);
      const sheet = await page.evaluate(() => {
        const r = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), width: Math.round(b.width) }; };
        const card = document.querySelector("#quick-game-overlay .confirm-modal-card");
        return {
          chips: [...document.querySelectorAll('#quick-game-games input[name="quick-game-type"]')].map((i) => i.parentNode.textContent.trim() + (i.checked ? "*" : "")),
          card: r(card), p1: r(document.getElementById("quick-game-player1")), p2: r(document.getElementById("quick-game-player2")),
          start: r(document.getElementById("btn-quick-game-start")), cancel: r(document.getElementById("btn-quick-game-cancel"))
        };
      });
      check("▶️ New game: 8-Ball · 9-Ball · 10-Ball · Straight Pool · One Pocket, the last game played (9-Ball) picked (" + sheet.chips.join(" · ") + ")", sheet.chips.join("|") === "8-Ball|9-Ball*|10-Ball|Straight Pool|One Pocket", sheet.chips);
      const inner = sheet.card.width - 2 * 20;
      check("...the names full width (" + sheet.p1.width + " px of a " + sheet.card.width + " px card), ▶️ Start above Cancel", sheet.p1.width >= inner - 12 && sheet.p2.width >= inner - 12 && sheet.start.top < sheet.cancel.top, sheet);
      await page.focus("#quick-game-player1");
      await sleep(300);
      const sug = await page.evaluate(() => {
        const list = document.querySelector("#quick-game-overlay .name-autocomplete-list");
        const lb = list.getBoundingClientRect(), p2 = document.getElementById("quick-game-player2").getBoundingClientRect();
        return { n: list.querySelectorAll("li").length, shown: !list.classList.contains("hidden"), listBottom: Math.round(lb.bottom), p2Top: Math.round(p2.top), names: [...list.querySelectorAll("li")].map((li) => li.textContent) };
      });
      check("...Player 1's suggestions: four at most (" + sug.names.join(", ") + "), under it and over nothing - Player 2 pushed down (list ends " + sug.listBottom + ", Player 2 at " + sug.p2Top + ")", sug.shown && sug.n === 4 && sug.listBottom <= sug.p2Top, sug);
      await shot(page, "tu-02-new-game-sheet");
      await page.evaluate(() => {
        const set = (id, v) => { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.blur(); };
        set("quick-game-player1", "Bob");
        set("quick-game-player2", "Ann");
      });
      await sleep(200);
      await clickId(page, "btn-quick-game-start");
      await sleep(900);
      let st = await saved(page);
      const cards = await cardNames(page);
      const dee = st.players.find((p) => p.name === "Dee");
      check("Start (Bob typed first): card ① Bob, card ② Ann (" + cards.join(", ") + "), 9-Ball, 0–0", cards.join("|") === "Bob|Ann" && st.currentGame.gameType === "9ball" && noWins(st), { cards, game: st.currentGame.gameType, wins: st.playerWins });
      check("...the same group tonight: Winner Stays kept, Cy first in line (" + lineOf(st).join(", ") + ") - Dee (🏠 gone home) still home, not in the line", st.currentGame.queueEnabled && lineOf(st)[0] === "Cy" && dee.away === true && lineOf(st).indexOf("Dee") === -1, { line: lineOf(st), dee, ws: st.currentGame.queueEnabled });
      // a board left from last week: no line carried over
      const old = rack(daysAgo(6), "ann", "bob", daysAgo(6), { Ann: 1, Bob: 0 });
      const page2 = await device(board(["Ann", "Bob", "Cy", "Dee"], { winnerStays: true, queue: ["dee", "cy"], wins: { ann: 1 }, history: [old] }), DESK);
      await clickId(page2, "btn-board-new-game");
      await sleep(400);
      await page2.evaluate(() => {
        const set = (id, v) => { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); i.blur(); };
        set("quick-game-player1", "Ann");
        set("quick-game-player2", "Bob");
        document.querySelector('input[name="quick-game-type"][value="straight"]').click();
      });
      await clickId(page2, "btn-quick-game-start");
      await sleep(900);
      st = await saved(page2);
      check("last week's board, the same two: a clean line - Winner Stays not carried over, no line kept; Straight Pool from its chip, to 100 points",
        !st.currentGame.queueEnabled && st.queue.length === 0 && st.currentGame.gameType === "straight" && st.currentGame.target === 100 && st.currentGame.unit === "points", { ws: st.currentGame.queueEnabled, queue: st.queue, game: st.currentGame });
    }

    // ==== ⏹ C7.1: stopping a tied race ====
    {
      const r1 = minutesAgo(15);
      const page = await device(board(["Denis", "Raf"], { wins: { denis: 1, raf: 1 }, history: [rack(minutesAgo(2), "raf", "denis", r1, { Denis: 1, Raf: 1 }), rack(r1, "denis", "raf", r1, { Denis: 1, Raf: 0 })] }), DESK);
      await clickId(page, "btn-board-stop-race");
      await sleep(400);
      const how = await page.evaluate(() => [...document.querySelectorAll('#stop-how input[name="stop-how"]')].map((r) => r.value + (r.checked ? "*" : "") + (r.disabled ? "-" : "")));
      check("⏹ Stop the race at 1–1: “No winner” picked first (" + how.join(" ") + ")", how[0] === "none*" && how[1] === "most", how);
      await page.evaluate(() => { document.querySelector('#stop-how input[value="most"]').click(); document.getElementById("btn-stop-confirm").click(); });
      await sleep(1200);
      const st = await saved(page);
      const trophy = await page.evaluate(() => !document.getElementById("milestone-overlay").classList.contains("hidden"));
      const said = await bannerText(page);
      check("...“Most games won” picked anyway: “⏹ Stopped 1–1: no winner” (“" + said.trim().slice(0, 60) + "”), no trophy, 0–0", /⏹ Stopped 1–1: no winner/.test(said) && !trophy && noWins(st) && st.gameHistory.length === 0, { said, trophy, wins: st.playerWins });
      const rep = await dayReport(page);
      const lines = rep.preview.split("\n").filter((l) => /Stopped|wins the race|win the race|Interrupted/.test(l));
      check("...one line in the Day Report: “Stopped 1–1: no winner (race to 5)” (" + lines.join(" / ") + ")", lines.length === 1 && /Stopped 1–1: no winner \(race to 5\)/.test(lines[0]), { lines, preview: rep.preview.slice(0, 600) });
      // a team race won: "win", not "wins"
      const teams = await device(board(["Denis", "Raf", "Zoe", "Mia"], { seated: ["Denis", "Raf", "Zoe", "Mia"], teams: ["A", "A", "B", "B"], teamWins: { A: 1 }, wins: { denis: 1, raf: 1 }, race: 2,
        history: [Object.assign(rack(minutesAgo(3), "denis", "zoe", minutesAgo(3), { Denis: 1, Raf: 1, Zoe: 0, Mia: 0 }), { isTeam: true, teamId: "A", winnerNames: ["Denis", "Raf"], winnerIds: [pid("denis"), pid("raf")], opponentNames: ["Zoe", "Mia"], raceTarget: 2 })] }), DESK);
      await teams.evaluate(() => [...document.querySelectorAll("#scoreboard .team-card")][0].querySelector(".card-plus-zone .btn-ball.plus").click());
      await sleep(1500);
      const head = await teams.evaluate(() => document.getElementById("milestone-headline").textContent);
      check("a team's race won: “" + head + "” (win, not wins)", /Denis & Raf win\b/.test(head) && !/\bwins\b/.test(head), head);
    }

    // ==== ➖ C7.2: − on a card with no win, just after a Winner Stays rack ====
    for (const reload of [false, true]) {
      const page = await device(board(["Ann", "Bob", "Cy"], { winnerStays: true, queue: ["cy"] }), DESK);
      await plus(page, "Ann");
      if (reload) {
        await page.evaluate((k) => localStorage.removeItem(k), UNDO);
        await page.reload({ waitUntil: "networkidle2" });
        await sleep(1000);
        await toBoard(page);
      }
      let st = await saved(page);
      const m = await cardMinus(page, "Cy");
      check((reload ? "(the page reloaded, ↩'s snapshots gone) " : "") + "Ann beat Bob: Cy sat in for Bob - Cy's − there, faint (no win), still a button", seats(st) === "Ann,Cy" && m && !m.disabled && m.faint, { seats: seats(st), m });
      await page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Cy/.test(c.querySelector(".player-name").textContent)).querySelector(".card-win-minus").click());
      await sleep(300);
      const p = await popup(page);
      check("...tapped: “Nothing to take back for Cy - ↩ Undo the last rack?” - ↩ Undo the last rack / Cancel", p.open && p.text === "Nothing to take back for Cy - ↩ Undo the last rack?" && p.ok === "↩ Undo the last rack" && p.cancel === "Cancel", p);
      await clickId(page, "btn-confirm-modal-ok");
      await sleep(600);
      st = await saved(page);
      check("...↩: the rack gone (0–0), Ann and Bob back at the table, Cy first in line again (" + seats(st) + ")", seats(st) === "Ann,Bob" && st.gameHistory.length === 0 && noWins(st) && lineOf(st)[0] === "Cy" && JSON.stringify(await cardNames(page)) === JSON.stringify(["Ann", "Bob"]), { seats: seats(st), games: st.gameHistory.length, line: lineOf(st) });
    }
    {
      // the rack's own toast ↩: both players and the line back
      const page = await device(board(["Ann", "Bob", "Cy"], { winnerStays: true, queue: ["cy"] }), DESK);
      await page.evaluate(() => {
        const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Ann/.test(c.querySelector(".player-name").textContent));
        card.querySelector(".card-plus-zone .btn-ball.plus").click();
      });
      await sleep(400);
      await page.evaluate(() => document.getElementById("btn-win-banner-undo").click());
      await sleep(500);
      const st = await saved(page);
      check("the rack's toast ↩: Ann and Bob back at the table, Cy first in line, 0–0", seats(st) === "Ann,Bob" && lineOf(st)[0] === "Cy" && st.gameHistory.length === 0, { seats: seats(st), line: lineOf(st) });
    }

    // ==== ✏️ C7.3: Fix a score at 390 px ====
    {
      const page = await device(board(["Marc-André", "Jean-Christophe Tremblay", "Sam", "Zoe"], { winnerStays: true, away: ["Zoe"], queue: ["sam"], wins: { marcandre: 1 } }), PHONE);
      await clickId(page, "btn-board-fix-score");
      await sleep(500);
      const rows = await page.evaluate(() => [...document.querySelectorAll("#fix-score-list > li")].map((li) => {
        if (li.classList.contains("fix-score-group")) return { group: li.textContent };
        const name = li.querySelector(".fix-score-name"), text = name.firstChild;
        // each word on one line (a word broken would have rects on two)
        const words = text.textContent.split(" "), broken = [];
        let at = 0;
        words.forEach((w) => {
          const r = document.createRange();
          r.setStart(text, at);
          r.setEnd(text, at + w.length);
          const tops = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
          if (tops.size > 1) broken.push(w);
          at += w.length + 1;
        });
        return { name: text.textContent, where: (li.querySelector(".fix-score-where") || {}).textContent || "", broken };
      }));
      await shot(page, "tu-03-fix-score");
      const gi = rows.findIndex((r) => r.group);
      check("✏️ Fix a score at 390 px: no word broken across lines (" + rows.filter((r) => r.name).map((r) => r.name + (r.broken.length ? " ✗" + r.broken.join("/") : "")).join(" · ") + ")", rows.filter((r) => r.name).every((r) => !r.broken.length), rows);
      check("...Zoe under “🏠 Gone home”, last, not “waiting”", gi !== -1 && rows[gi].group === "🏠 Gone home" && rows[gi + 1] && rows[gi + 1].name === "Zoe" && rows[gi + 1].where === "" && rows.slice(0, gi).every((r) => r.name !== "Zoe"), rows);
    }

    // ==== C5: names on the cards ====
    const nameFit = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2 .player-name")].map((n) => {
      const text = (n.querySelector(".player-name-text") || n).textContent.trim();
      const cs = getComputedStyle(n), room = n.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const r = document.createRange();
      r.selectNodeContents(n.querySelector(".player-name-text") || n);
      const rects = [...r.getClientRects()].filter((x) => x.width);
      const tops = [...new Set(rects.map((x) => Math.round(x.top / 3)))];
      // each word on one line
      const node = (n.querySelector(".player-name-text") || n).firstChild, broken = [];
      if (node && node.nodeType === 3) {
        let at = 0;
        node.textContent.split(" ").forEach((w) => {
          const wr = document.createRange();
          wr.setStart(node, at);
          wr.setEnd(node, at + w.length);
          if (new Set([...wr.getClientRects()].map((x) => Math.round(x.top))).size > 1) broken.push(w);
          at += w.length + 1;
        });
      }
      const right = Math.max(...rects.map((x) => x.right)), left = Math.min(...rects.map((x) => x.left)), box = n.getBoundingClientRect();
      return { text, px: parseFloat(cs.fontSize), lines: tops.length, broken, clipped: right > box.right - parseFloat(cs.paddingRight) + 1 || left < box.left + parseFloat(cs.paddingLeft) - 1, room: Math.round(room) };
    }));
    for (const [vp, tag] of [[PHONE, "390x844"], [DESK, "1366x768"]]) {
      for (const pair of [["Big Ed", "Marc-André"], ["Jean-Christophe Tremblay", "Zoe"]]) {
        const page = await device(board(pair), vp);
        const fit = await nameFit(page);
        check(tag + ": “" + pair.join("”, “") + "” whole on their cards (" + fit.map((f) => f.text + " " + f.px + "px/" + f.lines + " line" + (f.lines > 1 ? "s" : "")).join(", ") + ") - not clipped, two lines at most, no word broken",
          fit.length === 2 && fit.every((f, i) => f.text === pair[i] && !f.clipped && f.lines <= 2 && !f.broken.length && f.px >= 14), fit);
        await shot(page, "tu-04-names-" + tag + "-" + pair[0].replace(/\W/g, ""));
      }
      const teams = await device(board(["Marc-André", "Mia", "Big Ed", "Zoe"], { seated: ["Marc-André", "Mia", "Big Ed", "Zoe"], teams: ["A", "A", "B", "B"] }), vp);
      const fit = await nameFit(teams);
      const pluses = await teams.evaluate(() => ({ inner: innerHeight, scroll: document.documentElement.scrollHeight, plus: [...document.querySelectorAll("#scoreboard .team-card .card-plus-zone .btn-ball.plus")].map((b) => { const r = b.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; }),
        credit: (document.querySelector("#scoreboard .team-card .team-credit-label") || {}).textContent, chips: [...document.querySelectorAll("#scoreboard .team-card .team-credit-chip")].map((c) => c.textContent.replace(/\d/g, "").trim()) }));
      check(tag + " Teams: “" + fit.map((f) => f.text).join("”, “") + "” whole, not clipped", fit.length === 2 && fit[0].text === "Marc-André & Mia" && fit[1].text === "Big Ed & Zoe" && fit.every((f) => !f.clipped && f.lines <= 2 && !f.broken.length), fit);
      check(tag + " Teams: both + on the screen, no scrolling (" + pluses.plus.map((p) => p.top + "-" + p.bottom).join(", ") + " of " + pluses.inner + ")", pluses.plus.length === 2 && pluses.plus.every((p) => p.bottom <= pluses.inner && p.h >= 56) && pluses.scroll <= pluses.inner + 1, pluses);
      check(tag + " Teams: the chips whole “" + pluses.chips.join("”, “") + "”, said “" + pluses.credit + "”", pluses.credit === "Who potted the winning ball - tap to change" && pluses.chips.join("|") === "Marc-André|Mia|Big Ed|Zoe", pluses);
      await shot(teams, "tu-05-teams-" + tag);
    }

    // ==== 👥 C8.2: the live Players sheet without those gone home, unless searched ====
    {
      const page = await device(board(["Ann", "Bob", "Cy", "Zoe"], { winnerStays: true, away: ["Zoe"], queue: ["cy"] }), PHONE);
      await clickId(page, "btn-board-players");
      await sleep(400);
      const rows = () => page.evaluate(() => ({ names: [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].map((li) => li.querySelector(".players-sheet-name").firstChild.textContent), note: (document.querySelector("#players-sheet-list .players-sheet-gone-note") || {}).textContent || "" }));
      let r = await rows();
      check("👥 Players: Zoe (🏠 gone home) not listed - “" + r.note + "”", r.names.join("|") === "Ann|Bob|Cy" && r.note === "🏠 1 gone home - type their name to find them", r);
      await page.type("#players-sheet-add-name", "zo");
      await sleep(300);
      r = await rows();
      const back = await page.evaluate(() => { const li = [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].find((x) => /Zoe/.test(x.textContent)); return li ? li.querySelector(".btn-playing").textContent : null; });
      check("...“zo” typed: Zoe there, with ↩ Back (" + back + ")", r.names.indexOf("Zoe") !== -1 && /Back/.test(back || "") && r.note === "", { r, back });
      await page.type("#players-sheet-add-name", "e");
      await page.keyboard.press("Enter");
      await sleep(400);
      const st = await saved(page);
      check("...“Zoe” and Enter: back in the line, at its end (" + lineOf(st).join(", ") + ")", st.players.find((p) => p.name === "Zoe").away === false && lineOf(st)[lineOf(st).length - 1] === "Zoe" && st.players.length === 4, lineOf(st));
    }

    // ==== C8.5 the tour's Next; C8.6 the guest's words ====
    {
      // (a new device's Play 8-Ball from the front page: the board, then its tips - js/app.js showBoardTips)
      const page = await device(null, PHONE, {}, BASE, true);
      await page.goto(BASE + "index.html?start=8ball", { waitUntil: "networkidle2" });
      await until(() => page.evaluate(() => !document.getElementById("board-tips").classList.contains("hidden")), 6000, 200);
      await sleep(300);
      const steps = [];
      for (let i = 0; i < 4; i++) {
        const s = await page.evaluate(() => {
          const tips = document.getElementById("board-tips");
          if (tips.classList.contains("hidden")) return null;
          const tip = [...tips.querySelectorAll(".board-tip")].find((t) => !t.classList.contains("hidden"));
          const ok = document.getElementById("btn-board-tips-ok").getBoundingClientRect();
          const plus = [...document.querySelectorAll("#scoreboard .btn-ball.plus, #scoreboard .btn-ball.minus")].map((b) => b.getBoundingClientRect());
          const hit = plus.some((r) => !(ok.right <= r.left || ok.left >= r.right || ok.bottom <= r.top || ok.top >= r.bottom));
          return { tip: tip ? tip.id : null, ok: Math.round(ok.top) + "-" + Math.round(ok.bottom), onPlus: hit, abovePlus: ok.bottom <= Math.min(...plus.map((r) => r.top)), label: document.getElementById("btn-board-tips-ok").textContent };
        });
        if (!s) break;
        steps.push(s);
        if (s.tip === "board-tip-plus") await shot(page, "tu-06-tour-plus");
        await clickId(page, "btn-board-tips-ok");
        await sleep(300);
      }
      const plusStep = steps.find((s) => s.tip === "board-tip-plus");
      check("the tour: its Next never on a + or a −, and above the + buttons on the + tip (" + steps.map((s) => s.tip + " " + s.label + " " + s.ok).join(" · ") + ")", steps.length >= 2 && steps.every((s) => !s.onPlus) && !!plusStep && plusStep.abovePlus, steps);
      const bar = await device(board(["Ann", "Kayla"]), PHONE, { "poolMasterCounter.barMode.v1": "1", "poolMasterCounter.barGuests.v1": JSON.stringify({ kayla: { at: new Date().toISOString(), name: "Kayla" } }) });
      const tag = await bar.evaluate(() => { const t = document.querySelector(".bar-guest-tag"); return t ? { text: t.textContent, shown: !!t.getClientRects().length } : null; });
      check("🍺 the bar board's guest: “" + (tag && tag.text) + "”", !!tag && tag.shown && tag.text === "🕐 Guest · 0/3 games", tag);
      await shot(bar, "tu-06-guest");
    }

    // ==== C8.3: the website asks the computer's server for nothing ====
    {
      const SERVER_PATHS = /\/(api\/pair\/status|voice\/events|api\/drive\/status|api\/backup\/drive-accounts)/;
      const web = await device(board(["Ann", "Bob"]), DESK, {}, SITE);
      await sleep(1500);
      const asked = web.__requests.filter((u) => SERVER_PATHS.test(u));
      check("the website (pmc-site.test): none of /api/pair/status, /voice/events, /api/drive/status, /api/backup/drive-accounts asked for", asked.length === 0 && web.__requests.some((u) => /index\.html/.test(u)), asked);
      const local = await device(board(["Ann", "Bob"]), DESK);
      await sleep(1500);
      const localAsked = [...new Set(local.__requests.filter((u) => SERVER_PATHS.test(u)).map((u) => u.replace(/^https?:\/\/[^/]+/, "").split("?")[0]))];
      check("...localhost (a computer's own page): still asked for (" + localAsked.join(", ") + ")", localAsked.length >= 3, localAsked);
    }

    // ==== C8.4: the top bar on one row (a Club picker, 👤 and one more small label - simulated here, real below) ====
    {
      for (const [size, w] of [["normal", 820], ["larger", 820], ["larger", 1024], ["large", 1180]]) {
        const page = await device(board(["Ann", "Bob", "Cy"], { winnerStays: true }), { width: w, height: 1000 }, size === "normal" ? {} : { "poolMasterCounter.textSize.v1": size });
        await page.evaluate(() => {
          const pick = document.getElementById("board-club-pick");
          pick.textContent = "";
          ["🏛 Le Bar du Coin", "📱 This device only"].forEach((t) => { const o = document.createElement("option"); o.textContent = t; pick.appendChild(o); });
          pick.classList.remove("hidden");
          document.getElementById("account-menu").classList.remove("hidden");
          // (another small label - the virtual tables' "Table 3" - as a direct child of the bar)
          const label = document.createElement("span");
          label.className = "board-topbar-btn";
          label.style.minHeight = "44px";
          label.textContent = "Table 3";
          document.getElementById("board-topbar").insertBefore(label, document.getElementById("board-club-pick"));
          window.dispatchEvent(new Event("resize"));
        });
        await sleep(500);
        const row = await page.evaluate(() => {
          const bar = document.getElementById("board-topbar");
          const kids = [...bar.children].filter((c) => c.getClientRects().length && getComputedStyle(c).position !== "absolute");
          const mids = kids.map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; });
          const pick = document.getElementById("board-club-pick");
          return { spread: Math.round(Math.max(...mids) - Math.min(...mids)), cls: bar.className, club: pick.options[pick.selectedIndex].textContent, clubWhole: pick.scrollWidth <= pick.clientWidth + 2 };
        });
        check("the top bar at " + w + " px" + (size === "normal" ? "" : " and " + (size === "larger" ? "A++" : "A+")) + ": one row with ⚙️, 🔍, “Table 3”, the Club, the line and 👤 (" + row.cls + ")", row.spread < 12, row);
        await shot(page, "tu-07-topbar-" + size + "-" + w);
      }
    }

    // ==== with the real backend: the Club ====
    if (!NO_BACKEND) {
      if (!(await portFree(BPORT))) throw new Error("port " + BPORT + " is busy - set TABLE_UI_BACKEND_PORT to another in 5960-5979");
      await startBackend();
      const G = await signUpConfirmed("gus.table@example.com");
      const ctx = await browser.createBrowserContext();
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push("club: " + e.message));
      pg.on("dialog", (d) => d.dismiss().catch(() => {}));
      await pg.setRequestInterception(true);
      pg.on("request", (r) => { const u = r.url(); if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" }); r.continue(); });
      await pg.setViewport({ width: 820, height: 1180, isMobile: true, hasTouch: true });
      await pg.goto(ORIGIN + "/manifest.json");
      await pg.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, {
        [STATE]: board(["Gus", "Mia", "Raf"], { winnerStays: true }), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.homeScreenTipSeen.v1": "1",
        "poolMasterCounter.migratedFromRepo.v1": "1", "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000),
        "poolMasterCounter.contacts.v1": JSON.stringify({ Hugo: {}, Ivy: {} })
      });
      const openApp = async (hash) => {
        await pg.goto("about:blank");
        await pg.goto(ORIGIN + "/index.html" + (hash || ""), { waitUntil: "networkidle2" });
        await pg.waitForFunction(() => { const l = document.getElementById("cloud-where-local"); return !!(l && l.__wired); }, { timeout: 20000 });
        await sleep(600);
      };
      await openApp("");
      const loggedIn = await pg.evaluate((email, password) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status), "gus.table@example.com", PASSWORD);
      await openApp("#settings/online");
      await pg.evaluate(() => document.getElementById("cloud-where-online").click());
      await until(() => pg.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
      await pg.type("#cloud-new-name", "Le Bar du Coin");
      await pg.click("#btn-cloud-create");
      await until(() => pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden"); }), 5000, 100);
      await pg.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
      const up = await until(async () => { const s = await pg.evaluate(() => window.PMCCloud.status()); return s.mode === "online" && s.phase === "synced" && !s.pending && s; }, 30000, 300);
      check("(the Club: Gus signs in (" + loggedIn + ") and makes “Le Bar du Coin” from his board, synced)", loggedIn === 200 && !!up && up.space && up.space.name === "Le Bar du Coin", up);
      const clubId = up && up.space.id;
      // its roster: Gus, Mia, Raf (the board's), Ivy added, Old Timer taken off; Hugo in another Club of his
      const add = async (spaceId, name) => (await G("POST", "/spaces/" + spaceId + "/players", { name })).body;
      const ivy = await add(clubId, "Ivy");
      const old = await add(clubId, "Old Timer");
      await G("POST", "/spaces/" + clubId + "/players/" + old.player.playerId + "/update", { active: false });
      const other = (await G("POST", "/spaces", { name: "Other Club" })).body;
      if (other && other.space) await add(other.space.id, "Hugo");
      // (the board's roster read again when ▶️ New game opens - its kept copy made stale)
      await pg.evaluate(() => { const k = "poolMasterCounter.clubRoster.v1"; try { const all = JSON.parse(localStorage.getItem(k) || "{}"); Object.keys(all).forEach((id) => { all[id].at = 0; }); localStorage.setItem(k, JSON.stringify(all)); } catch (e) {} });
      await openApp("");
      await pg.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(500);
      const bar = await until(() => pg.evaluate(() => {
        const pick = document.getElementById("board-club-pick");
        if (!pick || pick.classList.contains("hidden") || !pick.options.length) return null;
        const b = document.getElementById("board-topbar");
        const kids = [...b.children].filter((c) => c.getClientRects().length && getComputedStyle(c).position !== "absolute");
        const mids = kids.map((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; });
        return { club: pick.options[pick.selectedIndex].textContent, spread: Math.round(Math.max(...mids) - Math.min(...mids)), kids: kids.map((k) => k.id || k.className) };
      }), 10000, 300);
      check("the top bar's Club picker: “" + (bar && bar.club) + "” (its serial on hover), the bar on one row at 820 px (" + (bar && bar.kids.join(", ")) + ")", !!bar && bar.club === "🏛 Le Bar du Coin" && bar.spread < 12, bar);
      await shot(pg, "tu-08-club-topbar");
      await pg.evaluate(() => document.getElementById("btn-board-new-game").click());
      await sleep(400);
      await pg.focus("#quick-game-player2");
      const offered = await until(() => pg.evaluate(() => {
        const lists = [...document.querySelectorAll("#quick-game-overlay .name-autocomplete-list")];
        const l = lists[1];
        const names = l ? [...l.querySelectorAll("li")].map((li) => li.textContent) : [];
        return names.indexOf("Ivy") !== -1 && names;
      }), 8000, 300);
      check("▶️ New game in the Club: the Club's active roster suggested (" + (offered || []).join(", ") + ") - not Old Timer (taken off), not Hugo (another Club)", !!offered && offered.indexOf("Old Timer") === -1 && offered.indexOf("Hugo") === -1 && offered.indexOf("Mia") !== -1, offered);
      await pg.evaluate(() => document.getElementById("btn-quick-game-cancel").click());
      // /manage › Add players: Tess - on the board's list gone home, not in the line nor the live sheet
      const mg = await ctx.newPage();
      mg.on("pageerror", (e) => errors.push("manage: " + e.message));
      await mg.goto(ORIGIN + "/manage.html", { waitUntil: "networkidle2" });
      await mg.waitForFunction(() => [...document.querySelectorAll("#spaceList button.open-row")].length > 0, { timeout: 10000 }).catch(() => {});
      await mg.evaluate(() => { const row = [...document.querySelectorAll("#spaceList button.open-row")].find((x) => /Le Bar du Coin/.test(x.textContent)); if (row) row.click(); });
      await mg.waitForSelector("#sp-add-name", { visible: true, timeout: 10000 }).catch(() => {});
      await mg.type("#sp-add-name", "Tess");
      await mg.evaluate(() => { const b = [...document.querySelectorAll("#spaceCard [data-block=contacts] button")].find((x) => x.textContent.trim() === "Add player"); if (b) b.click(); });
      const addNote = await until(() => mg.evaluate(() => { const t = document.querySelector("#spaceCard [data-block=contacts] > p.status"); return t && /on the roster now/.test(t.textContent) && t.textContent; }), 10000, 200);
      await mg.close();
      await pg.bringToFront();
      const tess = await until(() => pg.evaluate((k) => JSON.parse(localStorage.getItem(k)).players.find((p) => p.name === "Tess"), STATE), 25000, 300);
      check("/manage › Add players “Tess” (“" + addNote + "”): on the board's list 🏠 gone home - not seated", !!tess && tess.away === true && tess.playing === false, tess);
      await pg.evaluate(() => document.getElementById("btn-board-players").click());
      await sleep(500);
      const sheet = await pg.evaluate(() => ({ names: [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].map((li) => li.querySelector(".players-sheet-name").firstChild.textContent), line: document.getElementById("winner-stays-line").textContent }));
      check("...not in the live 👥 Players sheet (" + sheet.names.join(", ") + "), not in the Winner Stays line (“" + sheet.line + "”)", sheet.names.indexOf("Tess") === -1 && !/Tess/.test(sheet.line), sheet);
    }

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.log("FAIL the probe stopped: " + (e && e.stack || e));
    fails++;
  } finally {
    await browser.close();
    site.close();
    await stopBackend();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})();
