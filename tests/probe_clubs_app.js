// 🏛 Clubs part 2, the app's side (2026-12-07, the owner: "the players should have their game history saved, across
// sessions ... I want the players to be able to play in multiple Clubs and keep their history and score ... when I
// start a new Club while I am already in a running Club, the new Club should restart a new current session"), against
// the REAL accounts backend: this probe starts its Node server itself (node accounts/src/node/cli.ts --static <repo>,
// a SQLite file in a temp folder, development mode - emails go to the dev outbox), on port 5360 (CLUBS_PORT; this
// probe's ports: 5350-5399, never 4173/4174).
// - A (ann) makes "Bill's Club" from her device: the ☁️ panel shows its serial number, discreetly;
// - 🎱 finished games go to the Club's database: players by their Club ids, the day session, the device's own
//   clientId; a retry (the same game queued again, the same body posted again) is never a second game; a game
//   played while the server can't be reached waits ("1 finished game waiting") and goes once it can; a game taken
//   back with ↩ Undo before it went is never sent, one taken back after is voided;
// - 📋 the day session made on the server, shown in the Current Session panel;
// - ➕ Create new Club while in a Club: "Bar Night" starts clean on the device (a fresh session, no games, no
//   players; the contact sheet carried over) - Bill's Club keeps its documents, games and roster online;
// - 👥 adding players in Bar Night: Luc, Bob, Dana and Zed typed in by hand are 🕐 guests of the night, off its roster
//   (C2, 2026-12-09); 📇 › 🏛 Share with a Club puts them on it - Luc and Bob by id (the same players as in Bill's
//   Club), Dana (the same email and phone as a player of C's Club, which Ann can't see: the server matches her anyway),
//   Zed (new) - and they're guests no more; 🏛 Add from your Clubs brings Kim from Bill's Club - each the same player id
//   as in the other Club;
// - 🏆 the Leaderboard in Bar Night ranks the server's numbers (the one rating, every Club's games) and says so; 📊
//   Luc's page lists his games in both Clubs, each with its Club's name and serial, and head-to-head with Bob across
//   both; only what the server returns is shown (a history answer whose game has no Club shows no Club);
// - 🏛 ☁️ Send this Club's past games: Bar Night's game the server never had goes in through an import merged on
//   /manage (players pre-matched to its roster), the 3 already there skipped, Luc's rated games one more;
// - 👥 the Players sheet's name box offers only my Clubs' players (Moe of Bill's Club); someone new typed there joins
//   the Club, said so; 📇 the Contact sheet: 🏛 Show one Club's players (its roster's names too), ✅ Select All, one
//   text and one email to everyone selected (the roster's number and address for its manager), 🏛 Share with a Club -
//   the same players by id, those already there counted;
// - 💾 Restore while online: "Bring this backup into the online database" uploads an import, then /manage?import=<id>;
// - B (ben), a player of Bill's Club: his device posts nothing (no games, roster, sessions), sees Luc's games of
//   Bill's Club only, with the note that only his own Clubs' games are shown;
// - no page errors.
// usage: node tests/probe_clubs_app.js   (needs `cd accounts && npm ci` once; puppeteer-core from tests/node_modules)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.CLUBS_PORT) || 5360;
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-clubs-app-"));
const PASSWORD = "a long pass phrase 4 tests";
const STATE = "poolMasterCounter.state.v2", CONTACTS = "poolMasterCounter.contacts.v1", OUTBOX = "poolMasterCounter.clubOutbox.v1";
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

// ---- the backend ----
let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(TMP, "accounts.sqlite"), "--static", REPO, "--admin-emails", "boss@example.com"],
    { cwd: ACCOUNTS, env, stdio: ["ignore", "pipe", "pipe"] });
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
// a Node client with its own cookie (the API's own answers, to check the server side)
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
  const token = new URL(link).searchParams.get("token");
  const v = await c("POST", "/email/verify", { token });
  if (v.status !== 200) throw new Error("verify " + email + ": " + JSON.stringify(v));
  const l = await c("POST", "/login", { email, password: PASSWORD });
  if (l.status !== 200) throw new Error("login " + email + ": " + JSON.stringify(l));
  return c;
}
const games = async (c, spaceId, extra) => (await c("GET", "/spaces/" + spaceId + "/games?limit=200" + (extra || ""))).body.games || [];
const roster = async (c, spaceId) => (await c("GET", "/spaces/" + spaceId + "/players?inactive=1")).body.players || [];
const byName = (list, n) => list.find((p) => p.name === n) || {};

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set CLUBS_PORT to another in 5350-5399");
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    const A = await signUpConfirmed("ann.owner@example.com");
    const B = await signUpConfirmed("ben.player@example.com");
    const C = await signUpConfirmed("cy.other@example.com");

    // a device: its own browser (cookies, storage); other sites answered empty; the Club's writes counted
    async function device(name) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.__clubWrites = [];
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(name + ": console " + m.text()); });
      pg.on("dialog", (d) => d.dismiss().catch(() => {}));
      await pg.setRequestInterception(true);
      pg.__hold = null;
      pg.on("request", (r) => {
        const u = r.url();
        if (r.method() === "POST" && /\/api\/account\/(spaces\/[^/]+\/(games|players|sessions)|imports)/.test(u)) pg.__clubWrites.push(u.replace(ORIGIN, ""));
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
        if (pg.__hold && pg.__hold(r)) return;
        r.continue();
      });
      return pg;
    }
    const booted = (pg) => pg.waitForFunction(() => { const l = document.getElementById("cloud-where-local"); return !!(l && l.__wired); }, { timeout: 20000 });
    async function seed(pg, items) {
      await pg.goto(ORIGIN + "/manifest.json");
      await pg.evaluate((items) => {
        localStorage.clear();
        Object.keys(items).forEach((k) => localStorage.setItem(k, items[k]));
      }, Object.assign({
        "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.homeScreenTipSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }),
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, items));
    }
    async function openApp(pg, hash) {
      await pg.goto("about:blank");
      await pg.goto(ORIGIN + "/index.html" + (hash || ""), { waitUntil: "networkidle2" });
      await booted(pg);
      await sleep(500);
    }
    const login = (pg, email) => pg.evaluate((email, password) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status), email, PASSWORD);
    const cloud = (pg) => pg.evaluate(() => window.PMCCloud.status());
    const synced = (pg) => until(async () => { const s = await cloud(pg); return s.mode === "online" && s.phase === "synced" && !s.pending && s; }, 30000, 300);
    const outbox = (pg) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{\"games\":[],\"posted\":[]}"), OUTBOX);
    const confirmOk = async (pg) => {
      await until(() => pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden"); }), 5000, 100);
      await pg.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
      await sleep(300);
    };
    // a rack: the Nth seated player wins it (the number pad: their number, then +)
    async function winRack(pg, n) {
      await pg.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await pg.keyboard.press(String(n)); await sleep(250);
      await pg.keyboard.press("NumpadAdd"); await sleep(600);
    }
    const nudge = (pg) => pg.evaluate(() => window.dispatchEvent(new Event("online")));
    const today = (pg) => pg.evaluate(() => window.PMCLib.poolDay.localDateStrFromTs(Date.now()));

    // ==== A's device: Luc, Bob seated, Kim waiting; contacts for Luc and Dana ====
    const a1 = await device("A1");
    await seed(a1, {
      [STATE]: JSON.stringify({ players: [{ id: "luc", name: "Luc", playing: true, balls: 0 }, { id: "bob", name: "Bob", playing: true, balls: 0 }, { id: "kim", name: "Kim", playing: false, balls: 0 }],
        playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
        currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 } }),
      [CONTACTS]: JSON.stringify({ Luc: { email: "luc@example.com", phone: "+1 555 010 1234" }, Dana: { email: "dana@example.com", phone: "+1 555 010 9999" } })
    });
    // ➕ a player straight onto the Contact sheet, on this device alone (the owner: "i need to be able to add a player in the contact sheet")
    const addOnSheet = async (pg, name, email, phone) => {
      await pg.evaluate((n, e, p) => {
        document.getElementById("contact-sheet-add-name").value = n;
        document.getElementById("contact-sheet-add-email").value = e || "";
        document.getElementById("contact-sheet-add-phone").value = p || "";
        document.getElementById("contact-sheet-add-form").requestSubmit();
      }, name, email, phone);
      await sleep(300);
    };
    await openApp(a1, "#contact-sheet");
    const localHelp = await a1.evaluate(() => document.getElementById("contact-sheet-add-help").textContent);
    await addOnSheet(a1, "quinn  ray", "quinn@example.com", "");
    const quinn = await a1.evaluate((c) => ({ row: !!document.querySelector('#contact-sheet-list li[data-name="Quinn Ray"]'), contact: (JSON.parse(localStorage.getItem(c) || "{}"))["Quinn Ray"] || null, toast: document.getElementById("page-toast").textContent }), CONTACTS);
    check("📇 ➕ Add a player (no Club): “quinn ray” and an email - “Quinn Ray is on the contact sheet.”, its row, the email kept (“" + localHelp + "”)",
      quinn.row && !!quinn.contact && quinn.contact.email === "quinn@example.com" && /Quinn Ray is on the contact sheet\./.test(quinn.toast) && localHelp === "A name is enough - an email and a phone if you have them.", quinn);
    await addOnSheet(a1, "QUINN RAY");
    const quinnAgain = await a1.evaluate(() => ({ toast: document.getElementById("page-toast").textContent, rows: document.querySelectorAll('#contact-sheet-list li[data-name="Quinn Ray"], #contact-sheet-list li[data-name="QUINN RAY"]').length }));
    check("...the same name again: “Quinn Ray is already on the contact sheet.”, still one row", /Quinn Ray is already on the contact sheet\./.test(quinnAgain.toast) && quinnAgain.rows === 1, quinnAgain);
    await addOnSheet(a1, "   ", "x@example.com");
    check("...no name: “Type the player's name.”", /Type the player's name\./.test(await a1.evaluate(() => document.getElementById("page-toast").textContent)));
    await openApp(a1, "");
    check("A signs in", (await login(a1, "ann.owner@example.com")) === 200);
    await openApp(a1, "#settings/online");
    await a1.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => a1.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await a1.type("#cloud-new-name", "Bill's Club");
    await a1.click("#btn-cloud-create");
    await confirmOk(a1);
    const up = await synced(a1);
    check("\"Bill's Club\" made from A's device, synced", !!up && up.space && up.space.name === "Bill's Club", up);
    const bill = up.space.id;
    await openApp(a1, "#settings/online");
    const serialSeen = await until(() => a1.evaluate(() => {
      const s = document.querySelector("#cloud-sessions .cloud-session.is-current .cloud-session-serial");
      return s && { serial: s.textContent, line: document.getElementById("cloud-status-line").textContent };
    }), 10000);
    const billSerial = (await A("GET", "/spaces/" + bill)).body.space.serial;
    check("☁️ the panel: the Club's serial (" + billSerial + ") small under its name, and in the status line", !!serialSeen && serialSeen.serial === billSerial && /^C-\d+$/.test(billSerial) && serialSeen.line.indexOf(billSerial) !== -1, serialSeen);

    // ==== 🎱 finished games to the server ====
    await openApp(a1, "");
    await winRack(a1, 1); // (Luc beats Bob)
    let g1 = await until(async () => { const g = await games(A, bill); return g.length === 1 && g; }, 25000, 500);
    let billRoster = await roster(A, bill);
    const lucId = byName(billRoster, "Luc").playerId, bobId = byName(billRoster, "Bob").playerId;
    check("a rack won on the board reaches the Club's games (Luc beat Bob, 8-Ball, by their Club ids)", !!g1 && g1[0].winners[0].playerId === lucId && g1[0].losers[0].playerId === bobId && g1[0].gameType === "8ball" && g1[0].unit === "rack" && !!lucId && !!bobId, g1);
    check("...with this device's clientId (device id : the game's time), its day and its day session", !!g1 && /^[A-Za-z0-9]{8,24}:\d{4}-\d{2}-\d{2}T/.test(g1[0].clientId) && !!g1[0].sessionId, g1 && g1[0]);
    check("...Luc went onto the roster with his contact sheet's email and phone (the managers see them)", byName(billRoster, "Luc").contact && byName(billRoster, "Luc").contact.email === "luc@example.com" && byName(billRoster, "Luc").contact.phone === "+15550101234", byName(billRoster, "Luc"));
    let box = await outbox(a1);
    check("...nothing left waiting; the game remembered as sent (to void it if it's taken back)", box.games.length === 0 && box.posted.some((p) => p.clientId === g1[0].clientId && p.gameId === g1[0].id), box);
    // a retry: the same game queued again (an answer lost), and the same body posted again
    await a1.evaluate((k, cid) => {
      const o = JSON.parse(localStorage.getItem(k));
      const p = o.posted.find((x) => x.clientId === cid);
      o.posted = o.posted.filter((x) => x !== p);
      o.games.push({ spaceId: p.spaceId, clientId: p.clientId, ts: p.ts, via: "board", at: 1, snap: { ts: p.ts, gameType: "8ball", gameLabel: "8-Ball", unit: "rack", target: 1, winnerNames: ["Luc"], opponentNames: ["Bob"] }, tries: 0 });
      localStorage.setItem(k, JSON.stringify(o));
    }, OUTBOX, g1[0].clientId);
    await nudge(a1);
    await until(async () => (await outbox(a1)).games.length === 0, 15000);
    const again = await a1.evaluate((spaceId, cid, ts, w, l) => window.PMCCloud.club.postGame(spaceId, { clientId: cid, ts: ts, gameType: "8ball", winners: [w], losers: [l] }), bill, g1[0].clientId, g1[0].ts, lucId, bobId);
    g1 = await games(A, bill);
    check("a retry is never a second game: queued again and posted again - still one game, the second answer \"duplicate\"", g1.length === 1 && again.duplicate === true && again.gameId === g1[0].id, { count: g1.length, again });
    // offline: the game waits, then goes
    // (since C4 - 2026-12-09 - a rack reaches the Club at once: the race-won screen and the win banner may still be up,
    // where the number pad types balls left - waited out, as the 6 s the game used to wait for its balls left did)
    await until(() => a1.evaluate(() => document.getElementById("milestone-overlay").classList.contains("hidden") && document.getElementById("win-banner").classList.contains("hidden")), 15000, 300);
    a1.__hold = (r) => { if (r.method() === "POST" && /\/games$/.test(r.url())) { r.abort("internetdisconnected"); return true; } return false; };
    await winRack(a1, 2); // (Bob beats Luc)
    const waiting = await until(async () => {
      await sleep(500);
      const o = await outbox(a1);
      const t = await a1.evaluate(() => { const l = document.getElementById("club-outbox-line"); return l && !l.classList.contains("hidden") ? l.textContent : ""; });
      return o.games.length === 1 && o.games[0].tries === 0 && Date.now() && /1 finished game waiting/.test(t) && t;
    }, 20000, 500);
    check("the server unreachable: the game waits on the device (\"" + waiting + "\" in the ☁️ panel)", !!waiting && (await games(A, bill)).length === 1, waiting);
    a1.__hold = null;
    await nudge(a1);
    const two = await until(async () => { const g = await games(A, bill); return g.length === 2 && g; }, 25000, 500);
    check("...back: it goes by itself (2 games; Bob beat Luc), nothing waiting", !!two && two[0].winners[0].playerId === bobId && (await outbox(a1)).games.length === 0, two);
    // taken back right after the win (C4: it went at once - voided), and after it went: voided
    await winRack(a1, 1);
    await sleep(800);
    await a1.evaluate(() => document.getElementById("btn-board-undo").click());
    await sleep(9000);
    // (C4, 2026-12-09: the rack went at once - its take-back voids it there; either way it doesn't count)
    check("↩ Undo right after a win: it doesn't count in the Club (sent at once, then voided), nothing waiting", (await games(A, bill)).length === 2 && (await outbox(a1)).games.length === 0);
    await winRack(a1, 1);
    const three = await until(async () => { const g = await games(A, bill); return g.length === 3 && g; }, 25000, 500);
    check("...the next win goes (3 games)", !!three);
    await a1.evaluate(() => document.getElementById("btn-board-undo").click());
    const voided = await until(async () => { const g = await games(A, bill); const v = await games(A, bill, "&voided=1"); return g.length === 2 && v.some((x) => x.voided) && v; }, 20000, 500);
    check("...↩ Undo after it went: voided on the server (2 counted games, the third kept as voided)", !!voided, voided && voided.map((x) => ({ voided: x.voided, w: x.winners[0].name })));
    // ✏️ Recent Games: Bob's win given to Luc - the Club's copy voided, the game sent again as it is now
    const editWinner = async (to) => {
      await openApp(a1, "#settings/recent-games");
      await a1.evaluate(() => document.querySelector("#history-list .history-edit").click());
      await sleep(300);
      await a1.evaluate((to) => [...document.querySelectorAll("#tournament-chooser-overlay .tournament-chooser-btn")].find((b) => b.textContent === to).click(), to);
    };
    const editedTo = (ts, winnerId, oldId) => until(async () => {
      const g = await games(A, bill), v = await games(A, bill, "&voided=1");
      // (its time kept - or a millisecond or two later when the new result is one the Club holds voided)
      const again = g.find((x) => x.playedAt >= Date.parse(ts) && x.playedAt < Date.parse(ts) + 4);
      return g.length === 2 && again && again.winners[0].playerId === winnerId && v.some((x) => x.id === oldId && x.voided) && { again, count: g.length, shiftMs: again.playedAt - Date.parse(ts) };
    }, 25000, 500);
    const bobWin = (await games(A, bill)).find((x) => x.winners[0].playerId === bobId);
    await editWinner("Luc");
    const edited = await editedTo(bobWin.ts, lucId, bobWin.id);
    check("✏️ a game's winner changed in Recent Games: the Club's copy voided, the game sent again (Luc won, its time kept, a new clientId " + (edited && edited.again.clientId.slice(-10)) + ")", !!edited && /:e[0-9a-z]+$/.test(edited.again.clientId), edited);
    await openApp(a1, "");
    // taken back on a device that didn't send it (no record of it here): found in the Club by its time, voided
    await winRack(a1, 1);
    await until(async () => (await games(A, bill)).length === 3, 25000, 500);
    await until(async () => (await outbox(a1)).posted.length >= 3, 10000);
    const forget = () => a1.evaluate((k) => { const o = JSON.parse(localStorage.getItem(k)); o.posted = []; localStorage.setItem(k, JSON.stringify(o)); }, OUTBOX);
    await forget();
    // (one voided more than before: since C4 the rack taken back right after its win above went first, then was voided)
    const voidedBefore = (await games(A, bill, "&voided=1")).filter((x) => x.voided).length;
    await a1.evaluate(() => document.getElementById("btn-board-undo").click());
    const byTime = await until(async () => { const g = await games(A, bill); const v = await games(A, bill, "&voided=1"); return g.length === 2 && v.filter((x) => x.voided).length === voidedBefore + 1 && v; }, 20000, 500);
    check("...↩ Undo where this device has no record of sending it (as on another manager's device): found by its time and voided", !!byTime, byTime && byTime.map((x) => ({ voided: x.voided, w: x.winners[0].name })));
    // ...and a winner changed there: the same, then sent again under a clientId of its own
    await editWinner("Bob");
    const editedThere = await editedTo(bobWin.ts, bobId, edited && edited.again.id);
    check("...✏️ a winner changed back there: found by its time, voided, sent again (Bob won again, clientId " + (editedThere && editedThere.again.clientId.slice(-10)) + ", " + (editedThere && editedThere.shiftMs) + " ms later: the first Bob win holds that key, voided)", !!editedThere && editedThere.again.clientId !== edited.again.clientId && editedThere.shiftMs === 1, editedThere);
    await openApp(a1, "");

    // ==== 📋 the day session ====
    const day = await today(a1);
    const sessions = (await A("GET", "/spaces/" + bill + "/sessions")).body.sessions;
    const daySession = sessions.find((s) => s.kind === "day" && s.day === day);
    check("📋 a day session for today (" + day + ") in Bill's Club, its games in it", !!daySession && daySession.gameCount === 2 && two.every((x) => x.sessionId === daySession.id), sessions);
    await openApp(a1, "#settings/current-session");
    const sessionLine = await until(() => a1.evaluate(() => { const l = document.getElementById("club-session-line"); return l && !l.classList.contains("hidden") && /games? recorded online/.test(l.textContent) && l.textContent; }), 10000);
    check("...the Current Session panel says so: \"" + sessionLine + "\"", !!sessionLine && sessionLine.indexOf("Bill's Club") !== -1 && sessionLine.indexOf(day) !== -1 && /2 games recorded online/.test(sessionLine), sessionLine);

    // ==== C's Club, which Ann can't see: Dana, with an email and a phone ====
    const cSpace = (await C("POST", "/spaces", { name: "Cy's Club" })).body.space.id;
    const dana = (await C("POST", "/spaces/" + cSpace + "/players", { name: "Dana", email: "dana@example.com", phone: "+15550109999" })).body.player;

    // ==== ➕ Create new Club while in a Club ====
    await synced(a1);
    billRoster = await until(async () => { const r = await roster(A, bill); return r.length === 3 && r; }, 15000, 400);
    check("the board's players all on Bill's roster (Kim too, who hasn't played: put on it when the Club began)", !!billRoster && ["Luc", "Bob", "Kim"].every((n) => byName(billRoster, n).playerId), billRoster);
    const billDocsBefore = (await A("GET", "/spaces/" + bill + "/docs/changes?since=0&values=0&limit=2000")).body.docs.filter((d) => !d.deleted).length;
    await openApp(a1, "#settings/online");
    await until(() => a1.evaluate(() => !!document.getElementById("btn-cloud-create-fresh")), 10000);
    const freshHelp = await a1.evaluate(() => document.getElementById("btn-cloud-create-fresh").closest(".cloud-form").innerText);
    check("☁️ in a Club: ➕ Create new Club offers a clean start (\"" + (freshHelp.match(/A new Club[^.]*\./) || [""])[0] + "\")", /starts clean on this device/.test(freshHelp) && /Bill's Club/.test(freshHelp), freshHelp);
    await a1.type("#cloud-new-name", "Bar Night");
    await a1.click("#btn-cloud-create-fresh");
    await confirmOk(a1);
    await a1.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }).catch(() => {});
    await booted(a1);
    const fresh = await synced(a1);
    const barNight = fresh && fresh.space.id;
    const freshLocal = await a1.evaluate((s, c) => ({ state: JSON.parse(localStorage.getItem(s) || "null"), contacts: JSON.parse(localStorage.getItem(c) || "null") }), STATE, CONTACTS);
    check("\"Bar Night\": this device works from it now, its own serial", !!fresh && fresh.space.name === "Bar Night" && barNight !== bill && /^C-\d+$/.test(fresh.space.serial) && fresh.space.serial !== billSerial, fresh && fresh.space);
    check("...a clean start here: no players, no games (the contact sheet carried over)", (!freshLocal.state || (freshLocal.state.players.length === 0 && (freshLocal.state.gameHistory || []).length === 0)) && freshLocal.contacts && !!freshLocal.contacts.Luc, freshLocal);
    const barSessions = (await A("GET", "/spaces/" + barNight + "/sessions")).body.sessions;
    check("...a fresh day session made for it (no games yet)", barSessions.length === 1 && barSessions[0].kind === "day" && barSessions[0].day === day && barSessions[0].gameCount === 0, barSessions);
    const billDocsAfter = (await A("GET", "/spaces/" + bill + "/docs/changes?since=0&values=0&limit=2000")).body.docs.filter((d) => !d.deleted).length;
    check("...Bill's Club untouched online: its documents (" + billDocsAfter + "), its 2 games, its roster", billDocsAfter === billDocsBefore && (await games(A, bill)).length === 2 && (await roster(A, bill)).length === billRoster.length, { billDocsBefore, billDocsAfter });

    // ==== 👥 adding players in Bar Night ====
    const addByHand = async (name) => {
      await a1.evaluate((n) => {
        const input = document.getElementById("new-player-name");
        input.value = n;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        document.getElementById("btn-add-player").disabled = false;
        document.getElementById("add-player-form").requestSubmit();
      }, name);
      await sleep(400);
    };
    // (C2, 2026-12-09, the owner: "In a Club, any name not on the roster is a guest of the night ... Players › Add":
    // typed in by hand, Luc, Bob, Dana and Zed are 🕐 guests of the night, off Bar Night's roster; put on it on purpose -
    // 📇 Contact sheet › 🏛 Share with a Club - they're the Club's: Luc and Bob by id, Dana by her email and phone, Zed new)
    await openApp(a1, "#settings/players");
    for (const n of ["Luc", "Bob", "Dana", "Zed"]) await addByHand(n);
    const guestsNow = await until(() => a1.evaluate(() => { const g = JSON.parse(localStorage.getItem("poolMasterCounter.barGuests.v1") || "{}"); return ["luc", "bob", "dana", "zed"].every((k) => g[k]) && Object.keys(g); }), 10000, 300);
    await sleep(1500);
    let barRoster = await roster(A, barNight);
    check("C2: Luc, Bob, Dana and Zed added by hand in Bar Night - 🕐 guests of the night (" + (guestsNow || []).join(", ") + "), none on its roster", !!guestsNow && !barRoster.some((p) => ["Luc", "Bob", "Dana", "Zed"].includes(p.name)), { guestsNow, barRoster });
    await openApp(a1, "#contact-sheet");
    await until(() => a1.evaluate(() => ["Luc", "Bob", "Dana", "Zed"].every((n) => document.querySelector('#contact-sheet-list li[data-name="' + n + '"]'))), 10000, 300);
    await a1.evaluate(() => ["Luc", "Bob", "Dana", "Zed"].forEach((n) => document.querySelector('#contact-sheet-list li[data-name="' + n + '"] input[type=checkbox]').click()));
    await a1.evaluate(() => { document.getElementById("contact-sheet-more").open = true; document.getElementById("btn-contact-sheet-share-club").click(); });
    await until(() => a1.evaluate(() => !!document.getElementById("club-dialog-overlay")), 10000, 200);
    await a1.evaluate(() => [...document.querySelectorAll("#club-dialog-overlay .club-choice")].find((b) => b.textContent.includes("Bar Night")).click());
    barRoster = await until(async () => { const r = await roster(A, barNight); return ["Luc", "Bob", "Dana", "Zed"].every((n) => byName(r, n).playerId) && r; }, 15000, 400);
    check("...shared with Bar Night: Luc the same player as in Bill's Club (by id)", !!barRoster && byName(barRoster, "Luc").playerId === lucId, barRoster);
    check("...Bob the same player in both Clubs", !!barRoster && byName(barRoster, "Bob").playerId === bobId, barRoster);
    check("Dana (the same email and phone as a player of a Club Ann can't see): the server's automatic match - the same player", !!barRoster && byName(barRoster, "Dana").playerId === dana.playerId, { barRoster, dana });
    check("Zed (nobody like him anywhere Ann sees): a new player", !!barRoster && !billRoster.some((p) => p.playerId === byName(barRoster, "Zed").playerId));
    await openApp(a1, "");
    const noGuests = await until(() => a1.evaluate(() => { const g = JSON.parse(localStorage.getItem("poolMasterCounter.barGuests.v1") || "{}"); return !["luc", "bob", "zed"].some((k) => g[k]) && Object.keys(g); }), 10000, 300);
    check("...on its roster now: no longer guests on the board (" + JSON.stringify(noGuests) + ")", !!noGuests, noGuests);
    // 🏛 Add from your Clubs: Kim from Bill's Club
    await openApp(a1, "#players");
    const clubBtn = await a1.evaluate(() => { const b = document.getElementById("btn-players-sheet-club"); return b && !b.classList.contains("hidden"); });
    check("👥 Players (a manager in a Club): 🏛 Add from your Clubs", clubBtn);
    await a1.evaluate(() => document.getElementById("btn-players-sheet-club").click());
    const picker = await until(() => a1.evaluate(() => {
      const o = document.getElementById("club-add-overlay");
      return o && { groups: [...o.querySelectorAll(".club-add-group")].map((g) => g.textContent), names: [...o.querySelectorAll(".club-add-label")].map((l) => l.textContent.trim()) };
    }), 15000, 300);
    check("...lists the players of Ann's other Club not here yet: Kim, from \"Bill's Club · " + billSerial + "\" (not Luc, Bob: here already)", !!picker && picker.groups.some((g) => g === "From Bill's Club · " + billSerial) && picker.names.indexOf("Kim") !== -1 && picker.names.indexOf("Luc") === -1 && picker.names.indexOf("Bob") === -1, picker);
    await a1.evaluate(() => {
      const label = [...document.querySelectorAll("#club-add-overlay .club-add-label")].find((l) => l.textContent.trim() === "Kim");
      label.querySelector("input").click();
      document.getElementById("btn-club-add-confirm").click();
    });
    barRoster = await until(async () => { const r = await roster(A, barNight); return byName(r, "Kim").playerId && r; }, 15000, 400);
    const kimOnBoard = await until(() => a1.evaluate((s) => JSON.parse(localStorage.getItem(s)).players.some((p) => p.name === "Kim"), STATE), 8000);
    check("...ticked and added: Kim on the board, the same player as in Bill's Club", !!barRoster && byName(barRoster, "Kim").playerId === byName(billRoster, "Kim").playerId && kimOnBoard, barRoster);

    // ==== three racks in Bar Night: Luc and Bob at the table ====
    await synced(a1);
    await a1.evaluate(() => {
      ["Luc", "Bob"].forEach((n) => {
        const row = [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].find((r) => r.querySelector(".players-sheet-name").firstChild.textContent === n);
        if (row && !row.classList.contains("is-playing")) row.querySelector(".btn-playing").click();
      });
    });
    await sleep(400);
    await a1.evaluate(() => document.getElementById("btn-players-sheet-done").click());
    await openApp(a1, "");
    const seated = await a1.evaluate((s) => JSON.parse(localStorage.getItem(s)).players.filter((p) => p.playing).map((p) => p.name), STATE);
    check("Luc and Bob seated in Bar Night (" + seated.join(", ") + ")", seated.indexOf("Luc") !== -1 && seated.indexOf("Bob") !== -1 && seated.length === 2, seated);
    const firstSeat = seated[0];
    await winRack(a1, 1); await sleep(1500);
    await winRack(a1, 1); await sleep(1500);
    await winRack(a1, 2);
    const barGames = await until(async () => { const g = await games(A, barNight); return g.length === 3 && g; }, 30000, 500);
    check("three racks in Bar Night reach its games", !!barGames, barGames && barGames.length);
    // the Club's games full (413 quota_exceeded - the security review's room for a Club's games): said once, never retried
    let fullTries = 0;
    a1.__hold = (r) => {
      if (r.method() === "POST" && /\/spaces\/[^/]+\/games$/.test(r.url())) {
        fullTries++;
        r.respond({ status: 413, contentType: "application/json", body: JSON.stringify({ error: "quota_exceeded", message: "full", quotaBytes: 52428800, gamesBytes: 52428000, adding: 1300 }) });
        return true;
      }
      return false;
    };
    await winRack(a1, 1);
    let toastSeen = "";
    const fullSaid = await until(() => a1.evaluate(() => {
      const t = document.getElementById("page-toast"), l = document.getElementById("club-outbox-line");
      return { toast: t && !t.classList.contains("hidden") ? t.textContent : "", line: l && !l.classList.contains("hidden") ? l.textContent : "" };
    }).then((s) => { if (/games are as many/.test(s.toast)) toastSeen = s.toast; return toastSeen && /games are as many/.test(s.line) && s.line; }), 20000, 200);
    await a1.evaluate(() => window.dispatchEvent(new Event("online")));
    await sleep(4000);
    check("the Club's games full (413 quota_exceeded): said in a toast and kept in the ☁️ panel (\"" + (fullSaid || "").slice(0, 60) + "…\"), that game dropped, never tried again (" + fullTries + " try)",
      !!fullSaid && /games are as many as the online database holds/.test(fullSaid) && fullTries === 1 && (await outbox(a1)).games.length === 0 && (await games(A, barNight)).length === 3, { fullSaid, fullTries });
    a1.__hold = null;

    // ==== 🏆 the Leaderboard in Bar Night: the server's numbers ====
    const weekFrom = await a1.evaluate(() => window.PMCLib.poolDay.periodStartDate("week").getTime());
    const lbServer = (await A("GET", "/spaces/" + barNight + "/leaderboard?from=" + weekFrom + "&games=1")).body.players;
    await openApp(a1, "#leaderboard");
    await a1.evaluate(() => { const b = document.querySelector('#leaderboard-period-filter .period-btn[data-period="week"]'); b.click(); });
    const lb = await until(() => a1.evaluate(() => {
      const note = document.getElementById("leaderboard-club-note");
      const rows = [...document.querySelectorAll("#leaderboard-list .leaderboard-row")].map((r) => ({ name: r.querySelector(".leaderboard-name-btn").firstChild.textContent, stats: r.querySelector(".leaderboard-row-stats").textContent }));
      return note && /games in the online database/.test(note.textContent) && rows.length && { note: note.textContent, rows };
    }), 15000, 400);
    const luc = byName(lbServer, "Luc"), bob = byName(lbServer, "Bob");
    const rowOf = (n) => lb && lb.rows.find((r) => r.name === n);
    check("🏆 Bar Night's Leaderboard says where its numbers come from: \"" + (lb && lb.note) + "\"", !!lb && lb.note.indexOf("Bar Night · " + fresh.space.serial) !== -1, lb);
    // (2026-12-07, the owner: "the leaderboard by Club ... should use the score, events and performances of the players
    // when they were performing in the Club": the rating shown is Bar Night's own - its 3 games alone, not the 5 everywhere)
    check("...ranks the server's numbers, the rating Bar Night's own: Luc " + (rowOf("Luc") || {}).stats + " (server: Club rating " + Math.round(luc.club.rating) + " from " + luc.club.ratingGames + " games here; " + Math.round(luc.rating) + " from " + luc.ratingGames + " in every Club)",
      !!rowOf("Luc") && !!rowOf("Bob") && rowOf("Luc").stats.indexOf(Math.round(luc.club.rating) + " rating") !== -1 && rowOf("Bob").stats.indexOf(Math.round(bob.club.rating) + " rating") !== -1 && luc.club.ratingGames === 3 && luc.ratingGames === 5 && luc.games === 3 && Math.round(luc.club.rating) !== Math.round(luc.rating) && /the ratings too/.test(lb.note), { lb, luc, bob });
    // 🏛 another of my Clubs' Leaderboard from the picker: Bill's Club, its own games and ratings
    const billLb = (await A("GET", "/spaces/" + bill + "/leaderboard?from=" + weekFrom)).body.players;
    const lbPicker = await until(() => a1.evaluate(() => {
      const row = document.getElementById("leaderboard-club-row"), pick = document.getElementById("leaderboard-club-pick");
      return row && !row.classList.contains("hidden") && pick.options.length >= 2 && { picked: pick.options[pick.selectedIndex].textContent, all: [...pick.options].map((o) => o.textContent) };
    }), 10000, 300);
    check("...🏛 Club: my Clubs to pick from, Bar Night picked - " + JSON.stringify(lbPicker),
      !!lbPicker && lbPicker.picked === "Bar Night · " + fresh.space.serial && lbPicker.all.includes("Bill's Club · " + billSerial), lbPicker);
    await a1.evaluate((id) => { const s = document.getElementById("leaderboard-club-pick"); s.value = id; s.dispatchEvent(new Event("change")); }, bill);
    const lbBill = await until(() => a1.evaluate(() => {
      const note = document.getElementById("leaderboard-club-note").textContent, hint = document.getElementById("leaderboard-empty-hint");
      const rows = [...document.querySelectorAll("#leaderboard-list .leaderboard-row")].map((r) => ({ name: r.querySelector(".leaderboard-name-btn").firstChild.textContent, stats: r.querySelector(".leaderboard-row-stats").textContent }));
      return /Bill's Club/.test(note) && /games in the online database/.test(note) && { note, rows, empty: hint && !hint.classList.contains("hidden") ? hint.textContent : null };
    }), 15000, 400);
    const lucBill = byName(billLb, "Luc"), lucBillRow = lbBill && lbBill.rows.find((r) => r.name === "Luc");
    // (⭐ MVP ranks only those with the period's games - Luc's 2 at Bill's may be too few: then the list says so)
    check("...Bill's Club picked: its own Leaderboard - " + (lucBillRow ? "Luc " + lucBillRow.stats : "“" + (lbBill && lbBill.empty) + "”") + " (server: Luc's Club rating there " + Math.round(lucBill.club.rating) + " from " + lucBill.club.ratingGames + " games)",
      !!lbBill && lucBill.club.ratingGames === 2 && (lucBillRow ? lucBillRow.stats.indexOf(Math.round(lucBill.club.rating) + " rating") !== -1 : !!lbBill.empty && !lbBill.rows.length), { lbBill, lucBill });
    // 🏛 Every Club (2026-12-07, the owner: "i also need a everyclub option"): Bill's Club and Bar Night together, the one rating
    const everyLb = (await A("GET", "/leaderboard?from=" + weekFrom)).body.players;
    const lucEvery = byName(everyLb, "Luc");
    check("(the server's Every Club: Luc's 5 games of both Clubs, the one rating, no Club rating)", lucEvery.games === 5 && lucEvery.ratingGames === 5 && lucEvery.club === undefined, lucEvery);
    const everyChoice = await a1.evaluate(() => [...document.getElementById("leaderboard-club-pick").options].map((o) => o.textContent).pop());
    await a1.evaluate(() => { const s = document.getElementById("leaderboard-club-pick"); s.value = "*"; s.dispatchEvent(new Event("change")); });
    const lbEvery = await until(() => a1.evaluate(() => {
      const note = document.getElementById("leaderboard-club-note").textContent, hint = document.getElementById("leaderboard-empty-hint");
      const rows = [...document.querySelectorAll("#leaderboard-list .leaderboard-row")].map((r) => ({ name: r.querySelector(".leaderboard-name-btn").firstChild.textContent, stats: r.querySelector(".leaderboard-row-stats").textContent }));
      return /Every Club of yours together/.test(note) && { note, rows, empty: hint && !hint.classList.contains("hidden") ? hint.textContent : null };
    }), 15000, 400);
    const lucEveryRow = lbEvery && lbEvery.rows.find((r) => r.name === "Luc");
    check("...“" + everyChoice + "” at the end of the picker: “" + (lbEvery && lbEvery.note) + "” - " + (lucEveryRow ? "Luc " + lucEveryRow.stats : "“" + (lbEvery && lbEvery.empty) + "”") + " (server: " + Math.round(lucEvery.rating) + " from his 5 games)",
      everyChoice === "Every Club" && !!lbEvery && (lucEveryRow ? lucEveryRow.stats.indexOf(Math.round(lucEvery.rating) + " rating") !== -1 : !!lbEvery.empty && !lbEvery.rows.length), { everyChoice, lbEvery, lucEvery });
    await a1.evaluate((id) => { const s = document.getElementById("leaderboard-club-pick"); s.value = id; s.dispatchEvent(new Event("change")); }, barNight);

    // ==== 👤 My account: a drop-down (2026-12-07, the owner: "i need a my account button with a menu to 1- see account
    // 2- manage Clubs 3- invite player 4- password and security 5- switch storage (actually database/actually local
    // storage)", "the menu should be a drop down") ====
    await openApp(a1);
    await until(() => a1.evaluate(() => !document.getElementById("account-menu").classList.contains("hidden")), 10000, 200);
    await a1.click("#btn-board-account");
    const acctMenu = await until(() => a1.evaluate(() => {
      const panel = document.getElementById("account-menu-panel");
      if (panel.classList.contains("hidden")) return null;
      const r = panel.getBoundingClientRect();
      const shown = [...panel.children].filter((x) => !x.classList.contains("hidden"));
      if (!/^Signed in as /.test(shown[0].innerText)) return null; // (who is signed in: asked when it opens)
      return { items: shown.map((x) => x.innerText.replace(/\s+/g, " ").trim()), hrefs: shown.filter((x) => x.tagName === "A").map((a) => a.getAttribute("href")),
        expanded: document.getElementById("btn-board-account").getAttribute("aria-expanded"), onScreen: r.left >= 0 && r.right <= innerWidth };
    }), 5000, 100);
    check("👤 My account opens a drop-down: " + JSON.stringify(acctMenu && acctMenu.items),
      !!acctMenu && acctMenu.expanded === "true" && acctMenu.onScreen && acctMenu.items.length === 7 && /^Signed in as /.test(acctMenu.items[0]) && acctMenu.items[1] === "👤 See my account" && acctMenu.items[2] === "🛠 Manage Clubs" && acctMenu.items[3] === "✉️ Invite a player" && acctMenu.items[4] === "🔒 Password and security" && acctMenu.items[5] === "💾 Switch storage Now: the online database - Bar Night · " + fresh.space.serial && acctMenu.items[6] === "🚪 Sign out", acctMenu);
    check("...its links: account.html, manage.html, this Club's invitations (manage.html?club=…&show=invite), account.html#security - " + JSON.stringify(acctMenu && acctMenu.hrefs),
      !!acctMenu && acctMenu.hrefs.join() === ["account.html", "manage.html", "manage.html?club=" + barNight + "&show=invite", "account.html#security"].join(), acctMenu);
    await a1.click("#account-menu-storage");
    const storageOpened = await until(() => a1.evaluate(() => {
      const p = document.getElementById("online-panel");
      return document.getElementById("account-menu-panel").classList.contains("hidden") && p && !p.classList.contains("collapsed") && p.getBoundingClientRect().height > 0;
    }), 8000, 200);
    check("...💾 Switch storage: the menu closes, ☁️ Where your data lives opens (where it's switched)", !!storageOpened);
    await a1.goto(ORIGIN + "/manage.html?club=" + barNight + "&show=invite", { waitUntil: "networkidle2" });
    const invited = await until(() => a1.evaluate(() => {
      const card = document.getElementById("spaceCard"), sec = card && card.querySelector("[data-block=invite]");
      const box = sec && sec.querySelector("input[type=email]");
      return !document.getElementById("spaceView").hidden && box && document.activeElement === box && { club: (document.getElementById("sp-name") || {}).textContent, address: location.search };
    }), 15000, 300);
    check("...✉️ Invite a player: 🛠 Manage Clubs opens at Bar Night's invitations, the email box ready, the address cleaned - " + JSON.stringify(invited),
      !!invited && invited.club === "Bar Night" && invited.address === "", invited);

    await a1.goto(ORIGIN + "/account.html#security", { waitUntil: "networkidle2" });
    const security = await until(() => a1.evaluate(() => {
      const card = document.getElementById("passwordCard"), r = card.getBoundingClientRect();
      return !card.hidden && document.activeElement === document.getElementById("currentPassword") && { top: Math.round(r.top), seen: r.top >= 0 && r.top < innerHeight - 120 };
    }), 10000, 200);
    check("...🔒 Password and security: Your account opens at Change your password (in view), its first box ready - " + JSON.stringify(security), !!security && security.seen, security);

    // 🚪 Sign out from it (asked first), then 🔑 Sign in in its place; signed in again for what follows
    await openApp(a1);
    await a1.click("#btn-board-account");
    await until(() => a1.evaluate(() => !document.getElementById("account-menu-signout").classList.contains("hidden")), 5000, 100);
    await a1.click("#account-menu-signout");
    const outAsked = await until(() => a1.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") && o.querySelector(".confirm-modal-message").textContent; }), 5000, 100);
    await confirmOk(a1);
    const outSaid = await until(() => a1.evaluate(() => /Signed out\./.test(document.getElementById("page-toast").textContent)), 8000, 200);
    const meAfter = await a1.evaluate(() => fetch("/api/account/me", { credentials: "same-origin" }).then((r) => r.status));
    // (signed out: 🔑 Sign in in 👤 My account's place, the board's upper-right corner - 2026-12-09, the owner)
    const signInShown = await until(() => a1.evaluate(() => {
      const a = document.getElementById("board-signin");
      return document.getElementById("account-menu").classList.contains("hidden") && !a.classList.contains("hidden") && { text: a.textContent.trim(), href: a.getAttribute("href") };
    }), 8000, 200);
    check("...🚪 Sign out: asked (“" + outAsked + "”), “Signed out.”, the backend agrees (" + meAfter + "); the board's corner then offers " + JSON.stringify(signInShown),
      /^Sign out of .+\? This device keeps everything it holds/.test(outAsked || "") && !!outSaid && meAfter === 401 && !!signInShown && /Sign in/.test(signInShown.text) && signInShown.href === "/signin?next=%2Findex.html", { outAsked, outSaid, meAfter, signInShown });
    check("(A signs in again)", (await login(a1, "ann.owner@example.com")) === 200);

    // ==== 📊 Luc's page: his games in both Clubs ====
    await openApp(a1, "#player/Luc");
    const hist = await until(() => a1.evaluate(() => {
      const items = [...document.querySelectorAll("#club-history-list .club-history-game")];
      return items.length && { items: items.map((li) => li.innerText), summary: (document.querySelector(".club-history-summary") || {}).textContent, clubs: (document.querySelector(".club-history-clubs") || {}).textContent };
    }), 15000, 400);
    check("📊 Luc's page in a Club: his 5 games from the server, in Bill's Club and Bar Night, each with its Club's name and serial",
      !!hist && hist.items.length === 5 && hist.items.filter((t) => t.indexOf("Bill's Club · " + billSerial) !== -1).length === 2 && hist.items.filter((t) => t.indexOf("Bar Night · " + fresh.space.serial) !== -1).length === 3, hist);
    // (one date per game since 2026-12-09, E7: its night - "Night of Wed, Dec 9 · 5:34 PM", the 5 a.m. rule - and no second
    // "session of …" date)
    check("...each with its night and time, game, result against whom and rating move (one date, no “session of”); the one rating over every Club",
      !!hist && hist.items.every((t) => /^Night of \w{3}, \w{3} \d{1,2} · \d{1,2}:\d{2}\s?[AP]M · 8-Ball/.test(t) && /(Won against|Lost to) Bob/.test(t) && /Rating [+−±]\d+ → \d+/.test(t) && !/session of/.test(t)) && /rated games, every Club: 5/.test(hist.summary) && /Bill's Club/.test(hist.clubs) && /Bar Night/.test(hist.clubs), hist);
    await a1.evaluate((id) => { const s = document.getElementById("club-h2h-select"); s.value = id; s.dispatchEvent(new Event("change")); }, bobId);
    const h2h = await until(() => a1.evaluate(() => { const t = document.querySelector(".club-h2h-totals"); return t && t.textContent; }), 10000);
    check("...🤝 head-to-head with Bob, across both Clubs: \"" + h2h + "\"", !!h2h && /Against Bob: \d won, \d lost \(5 in all\)/.test(h2h), h2h);

    // ==== 🏛 this Club's past games into the online database (2026-12-07, the owner: "the players in my club management
    // all have a rating of 400, this is wrong, these players should have their all across clubs rating and history"):
    // Bar Night's device holds 4 games, the server 3 (the one the full Club refused) - sent from ☁️, merged on /manage
    // into Bar Night, its players matched to its roster: 1 added, 3 already there, the ratings counted again ====
    const barGamesBefore = (await games(A, barNight)).length;
    const lucBefore = byName((await A("GET", "/spaces/" + barNight + "/leaderboard")).body.players, "Luc");
    await openApp(a1, "#settings/online");
    await until(() => a1.evaluate(() => !!document.getElementById("btn-cloud-past-games")), 10000, 200);
    const pastHelp = await a1.evaluate(() => document.getElementById("btn-cloud-past-games").closest(".cloud-form").innerText);
    check("☁️ in Bar Night: “🏛 This Club's past games” - ratings and histories count only the database's games; send them once", /This Club's past games/.test(pastHelp) && /Send Bar Night's earlier games once/.test(pastHelp), pastHelp);
    await Promise.all([a1.waitForNavigation({ waitUntil: "load", timeout: 30000 }).catch(() => {}), a1.click("#btn-cloud-past-games")]);
    await until(() => /\/manage/.test(a1.url()), 15000);
    await a1.waitForFunction(() => !document.getElementById("importView").hidden && document.getElementById("importReview"), { timeout: 15000 }).catch(() => {});
    const pastScreen = await a1.evaluate(() => {
      const pick = document.getElementById("importClub"), rows = [...document.querySelectorAll("#importBody li[data-import-key]")];
      return { title: (document.getElementById("importTitle") || {}).textContent, pick: pick ? pick.options[pick.selectedIndex].textContent : null,
        rows: rows.map((li) => ({ name: li.querySelector(".row-title").textContent, choice: li.querySelector("select").value })) };
    });
    check("...🛠 Manage Clubs, the import: Bar Night picked, each player matched to Bar Night's (none left as new) - " + (pastScreen.rows || []).map((r) => r.name).join(", "),
      !!pastScreen.pick && /Bar Night/.test(pastScreen.pick) && pastScreen.rows.length >= 2 && pastScreen.rows.every((r) => /^p:/.test(r.choice)) && ["Luc", "Bob"].every((n) => pastScreen.rows.some((r) => r.name === n)), pastScreen);
    await a1.click("#importReview");
    await until(() => a1.evaluate(() => !!document.querySelector(".confirm button[type=submit]")), 8000, 200);
    await a1.click(".confirm button[type=submit]");
    const merged = await until(() => a1.evaluate(() => { const s = (document.getElementById("importStatus") || {}).textContent || ""; return /Merged into/.test(s) && { s, result: (document.getElementById("importResult") || {}).textContent || "" }; }), 20000, 300);
    const barGamesAfter = (await games(A, barNight)).length;
    const lucAfter = byName((await A("GET", "/spaces/" + barNight + "/leaderboard")).body.players, "Luc");
    check("...merged: “" + (merged && merged.s) + "” - " + (merged && merged.result) + " - Bar Night's games " + barGamesBefore + " → " + barGamesAfter + ", Luc's rated games " + lucBefore.ratingGames + " → " + lucAfter.ratingGames,
      !!merged && /Games added: 1 · already recorded: 3/.test(merged.result) && barGamesAfter === barGamesBefore + 1 && lucAfter.ratingGames === lucBefore.ratingGames + 1, { merged, barGamesBefore, barGamesAfter, lucBefore, lucAfter });

    // ==== 🏛 the board's ratings in a Club are the one rating (2026-12-07, the owner: "the q-score of the players is still
    // stuck at 400, i recalculated the score using the recalculate button, but it is still stuck"): a Club's copy here
    // with no ratings (a Club started clean) takes each roster player's from the server; Recalculate keeps them ====
    const RATINGS = "poolMasterCounter.ratings.v1";
    const lucRated = (pg) => pg.evaluate((k) => { const r = JSON.parse(localStorage.getItem(k) || "{}"); const e = r.Luc || r.luc; return e ? { rating: Math.round(e.rating), games: e.gamesPlayed } : null; }, RATINGS);
    await a1.evaluate((k) => { localStorage.setItem(k, "{}"); localStorage.removeItem("poolMasterCounter.clubRoster.v1"); }, RATINGS);
    await openApp(a1);
    // (B4, 2026-12-09: one rating per place - the Club's own, its games alone: the Leaderboard's `club`)
    const lucClub = lucAfter.club;
    const lucTook = await until(async () => { const e = await lucRated(a1); return e && e.games === lucClub.ratingGames && e; }, 15000, 300);
    check("🏛 Bar Night's ratings here emptied (a Club started clean): Luc takes the Club's rating on the next start - " + JSON.stringify(lucTook) + " (the server: " + Math.round(lucClub.rating) + ", " + lucClub.ratingGames + " games)",
      !!lucTook && lucTook.rating === Math.round(lucClub.rating), { lucTook, lucAfter });
    await a1.evaluate(() => document.getElementById("btn-recompute-all-ratings").click());
    const recomputeSaid = await until(() => a1.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") && o.querySelector(".confirm-modal-message").textContent; }), 5000, 100);
    await confirmOk(a1);
    await confirmOk(a1);
    // (a toast only when someone took the Club's rating again - this device's own replay may already be it)
    const tookToast = await until(() => a1.evaluate(() => { const t = document.getElementById("page-toast").textContent; return /took their rating from the Club/.test(t) && t; }), 6000, 200);
    const lucAgain = await lucRated(a1);
    check("...🔧 Recompute All Ratings in a Club says the Club's rating comes after, then “" + tookToast + "” - Luc still " + JSON.stringify(lucAgain),
      /In a Club, each player then takes their rating as the Club has it/.test(recomputeSaid || "") && !!lucAgain && lucAgain.rating === Math.round(lucClub.rating) && lucAgain.games === lucClub.ratingGames, { recomputeSaid, tookToast, lucAgain });

    // ==== 📇 the Contact sheet and the add boxes in the online database (2026-12-07, the owner: "in the contact sheet i
    // want to be able to select people from a club, when i select multiple people i want to be able to send them sms or
    // email, to all of them, right now sms selected only send sms to one player"; "in the contact sheet i want to be able
    // to share player info with another club"; "if I add a player that is either new or in the contact sheet, to be able
    // to add this player to my actual club. only show players that are in any of my clubs") ====
    const moe = (await A("POST", "/spaces/" + bill + "/players", { name: "Moe", email: "moe@example.com", phone: "+1 555 010 3333" })).body.player;
    check("(Moe put on Bill's Club's roster through the API, with an email and a phone)", !!moe && !!moe.playerId, moe);
    await openApp(a1, "#players");
    const offered = await until(() => a1.evaluate(() => {
      const input = document.getElementById("players-sheet-add-name"), names = [...document.querySelectorAll("#club-player-options option")].map((o) => o.value);
      return input.getAttribute("list") === "club-player-options" && names.length && names;
    }), 10000, 300);
    check("👥 Players in a Club: the name box offers my Clubs' players not on the board - Moe of Bill's Club, nobody else", !!offered && offered.join() === "Moe", offered);
    await a1.evaluate(() => { document.getElementById("players-sheet-add-name").value = "Nia"; document.getElementById("players-sheet-add-form").requestSubmit(); });
    // (C2, 2026-12-09: a name the roster doesn't know is 🕐 a guest of the night - until a manager puts her on it, here
    // through the API as /manage's ➕ Add players does)
    const niaGuest = await until(() => a1.evaluate(() => !!JSON.parse(localStorage.getItem("poolMasterCounter.barGuests.v1") || "{}").nia), 10000, 200);
    await sleep(1500);
    check("...someone new typed there (Nia): 🕐 a guest of the night, not on Bar Night's roster (C2)", !!niaGuest && !byName(await roster(A, barNight), "Nia").playerId);
    await A("POST", "/spaces/" + barNight + "/players", { name: "Nia" });
    const niaRoster = await until(async () => { const r = await roster(A, barNight); return byName(r, "Nia").playerId && r; }, 15000, 400);
    check("...put on its roster by a manager: Bar Night's", !!niaRoster);
    await a1.evaluate(() => document.getElementById("btn-players-sheet-done").click());

    // ✏️ a name tapped on the board in a Club (2026-12-08, the owner: "use drop list if there are already players in the
    // club"): the list under the box offers my Clubs' players - Moe, on Bill's Club's roster only - not those at the table
    await openApp(a1);
    await a1.click("#scoreboard .player-panel.card-v2 .player-name-text");
    const boardList = await until(() => a1.evaluate(() => {
      const items = [...document.querySelectorAll("#scoreboard .player-name .name-autocomplete-list li")].map((li) => li.textContent);
      return items.indexOf("Moe") !== -1 && { items, seated: [...document.querySelectorAll("#scoreboard .player-name-text")].map((t) => t.textContent) };
    }), 10000, 300);
    await a1.keyboard.press("Escape");
    check("✏️ in a Club, a name tapped on the board: the list offers my Clubs' players (Moe of Bill's Club) - " + JSON.stringify(boardList && boardList.items),
      !!boardList && boardList.items.indexOf("Moe") !== -1, boardList);

    // 🍺 Play in a bar, signed in, in Bar Night: the Club played for at the top - my Clubs and this device, Bar Night picked
    await a1.goto(ORIGIN + "/index.html?start=bar", { waitUntil: "networkidle2" });
    // (a game on the board is asked about first since 2026-12-09 - ▶ Continue keeps it, on the bar board)
    await until(() => a1.evaluate(() => {
      const o = document.getElementById("confirm-modal-overlay");
      if (o.classList.contains("hidden")) return document.body.classList.contains("bar-mode");
      if (/Continue/.test(document.getElementById("btn-confirm-modal-ok").textContent)) document.getElementById("btn-confirm-modal-ok").click();
      else document.getElementById("btn-confirm-modal-extra").click();
      return false;
    }), 10000, 300);
    const barPick = await until(() => a1.evaluate(() => {
      const sel = document.getElementById("bar-club-pick");
      return document.body.classList.contains("bar-mode") && !sel.classList.contains("hidden") && sel.options.length >= 3 && { picked: sel.options[sel.selectedIndex].textContent, all: [...sel.options].map((o) => o.textContent) };
    }), 10000, 300);
    check("🍺 Play in a bar in a Club: the Club played for, to pick - " + JSON.stringify(barPick),
      !!barPick && barPick.picked === "🏛 Bar Night · " + fresh.space.serial && barPick.all.includes("🏛 Bill's Club · " + billSerial) && barPick.all.includes("📱 No Club - this device only"), barPick);
    await a1.evaluate(() => document.getElementById("btn-bar-exit").click());
    await sleep(300);

    // 📇 🏛 Show: one of my Clubs' players - Bill's Club: Luc (on this sheet), Bob and Kim (on the board), Moe (only on its roster)
    const navs = [];
    const cdp = await a1.target().createCDPSession();
    await cdp.send("Page.enable");
    cdp.on("Page.frameRequestedNavigation", (e) => navs.push(e.url));
    await openApp(a1, "#contact-sheet");
    const clubChoices = await until(() => a1.evaluate(() => {
      const row = document.getElementById("contact-sheet-club-row"), sel = document.getElementById("contact-sheet-club-filter");
      return row && !row.classList.contains("hidden") && sel.options.length >= 3 && [...sel.options].map((o) => o.textContent);
    }), 10000, 300);
    check("📇 the Contact sheet in a Club: “🏛 Show” - everyone on this sheet, or one of my Clubs (with its serial)", !!clubChoices && clubChoices[0] === "Everyone on this sheet" && clubChoices.includes("Bill's Club · " + billSerial) && clubChoices.includes("Bar Night · " + fresh.space.serial), clubChoices);
    await a1.evaluate((id) => { const s = document.getElementById("contact-sheet-club-filter"); s.value = id; s.dispatchEvent(new Event("change")); }, bill);
    const shownBill = await until(() => a1.evaluate(() => {
      const note = document.getElementById("contact-sheet-club-note").textContent;
      return /Showing/.test(note) && { note, names: [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].map((li) => li.dataset.name) };
    }), 10000, 300);
    check("...Bill's Club: “" + (shownBill && shownBill.note) + "” - Bob, Kim, Luc, Moe (Moe from its roster), not Dana, Zed or Nia",
      !!shownBill && shownBill.names.join() === "Bob,Kim,Luc,Moe" && shownBill.note === "Showing Bill's Club's players (4). ✅ Select All picks them all.", shownBill);
    await a1.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a1.click("#btn-contact-sheet-select-all");
    await sleep(200);
    const ticked = await a1.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].filter((li) => li.querySelector("input[type=checkbox]").checked).map((li) => li.dataset.name));
    check("...✅ Select All picks those four", ticked.join() === "Bob,Kim,Luc,Moe", ticked);
    await a1.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a1.click("#btn-contact-sheet-sms");
    await sleep(600);
    const smsHref = navs.filter((u) => u.startsWith("sms:")).pop() || "";
    const smsToast = await a1.evaluate(() => document.getElementById("page-toast").textContent);
    check("💬 Text Selected: one text to everyone with a number - Luc (this sheet's) and Moe (Bill's roster's, for its manager) - “" + smsHref + "”; Bob and Kim named as left out",
      smsHref === "sms://open?addresses=5550101234,5550103333" && // (📒 2026-12-15: without this device's country code - en-US, +1 - tests/probe_address_book.js)
       /Bob/.test(smsToast) && /Kim/.test(smsToast), { smsHref, smsToast, navs });
    // (a test's Chrome opens one outside app per page - the email from the sheet opened again, Bill's Club picked again)
    const billPicked = async () => {
      await openApp(a1, "#contact-sheet");
      await until(() => a1.evaluate((id) => !!document.querySelector('#contact-sheet-club-filter option[value="' + id + '"]'), bill), 10000, 200);
      await a1.evaluate((id) => { const s = document.getElementById("contact-sheet-club-filter"); s.value = id; s.dispatchEvent(new Event("change")); }, bill);
      await until(() => a1.evaluate(() => /Showing/.test(document.getElementById("contact-sheet-club-note").textContent)), 10000, 200);
    };
    await billPicked();
    await a1.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a1.click("#btn-contact-sheet-select-all");
    await sleep(200);
    await a1.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a1.click("#btn-contact-sheet-email");
    await sleep(800);
    const mailHref = navs.filter((u) => u.startsWith("mailto:")).pop() || "";
    check("✉️ Email Selected: one email to both addresses - “" + mailHref + "”", mailHref === "mailto:luc%40example.com,moe%40example.com", { mailHref, navs });

    // 🏛 Share with a Club: Dana, Zed and Nia (Bar Night's) onto Bill's Club - the same players, by id
    await billPicked();
    await a1.evaluate(() => { const s = document.getElementById("contact-sheet-club-filter"); s.value = ""; s.dispatchEvent(new Event("change")); });
    const everyone = await until(() => a1.evaluate(() => { const n = [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].map((li) => li.dataset.name); return n.includes("Nia") && n; }), 8000, 200);
    const whereMoe = await a1.evaluate((st, ct) => { const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/Moe/.test(localStorage.getItem(k) || "")) keys.push(k); } return keys; }, STATE, CONTACTS);
    check("...🏛 Show: everyone on this sheet again (" + (everyone || []).join(", ") + ") - Moe not on it: Bill's Club's roster shown left nothing behind on this device (" + whereMoe.join(", ") + ")", !!everyone && ["Dana", "Zed", "Nia", "Luc"].every((n) => everyone.includes(n)) && !everyone.includes("Moe") && !whereMoe.length, { everyone, whereMoe });
    await a1.evaluate(() => ["Dana", "Zed", "Nia"].forEach((n) => { const b = document.querySelector('#contact-sheet-list li[data-name="' + n + '"] input[type=checkbox]'); if (b) b.click(); }));
    const shareShown = await a1.evaluate(() => !document.getElementById("contact-sheet-share-row").classList.contains("hidden"));
    await a1.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a1.click("#btn-contact-sheet-share-club");
    const shareDialog = await until(() => a1.evaluate(() => {
      const o = document.getElementById("club-dialog-overlay");
      return o && { title: o.querySelector(".confirm-modal-message").textContent, choices: [...o.querySelectorAll(".club-choice")].map((b) => b.textContent) };
    }), 10000, 300);
    check("🏛 Share with a Club… (Dana, Zed, Nia selected): “" + (shareDialog && shareDialog.title) + "” - Bill's Club, Bar Night (the Clubs Ann manages)",
      shareShown && !!shareDialog && shareDialog.title === "Share the selected players with which Club?" && shareDialog.choices.some((t) => t.includes("Bill's Club · " + billSerial)) && shareDialog.choices.some((t) => t.includes("Bar Night")), shareDialog);
    await a1.evaluate(() => [...document.querySelectorAll("#club-dialog-overlay .club-choice")].find((b) => b.textContent.includes("Bill's Club")).click());
    const sharedToast = await until(() => a1.evaluate(() => { const t = document.getElementById("page-toast").textContent; return /Shared with/.test(t) && t; }), 15000, 200);
    const billAfter = await roster(A, bill), barAfter = await roster(A, barNight);
    check("...“" + sharedToast + "” - on Bill's Club's roster as the same players as in Bar Night (Dana: C's Club's too)",
      // (2026-12-09, A6: Dana's place in Bar Night waits for her Accept - she plays at C's Club, which Ann doesn't run - so
      // she isn't Ann's to share by id: found by the sheet's email and phone instead, she's asked for Bill's Club too)
      /Shared with Bill's Club: 2 added, 0 already there\. Asked Dana to accept Bill's Club first\./.test(sharedToast || "") && ["Dana", "Zed", "Nia"].every((n) => byName(billAfter, n).playerId && byName(billAfter, n).playerId === byName(barAfter, n).playerId) && byName(billAfter, "Dana").playerId === dana.playerId, { sharedToast, billAfter });
    await a1.evaluate(() => { document.querySelector('#contact-sheet-list li[data-name="Luc"] input[type=checkbox]').click(); });
    await a1.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a1.click("#btn-contact-sheet-share-club");
    await until(() => a1.evaluate(() => !!document.getElementById("club-dialog-overlay")), 10000, 200);
    await a1.evaluate(() => [...document.querySelectorAll("#club-dialog-overlay .club-choice")].find((b) => b.textContent.includes("Bill's Club")).click());
    const againToast = await until(() => a1.evaluate(() => { const t = document.getElementById("page-toast").textContent; return /Shared with/.test(t) && /already/.test(t) && t; }), 15000, 200);
    check("...again with Luc too: those already there counted, nobody twice - “" + againToast + "”", /Shared with Bill's Club: 0 added, 4 already there\./.test(againToast || "") && (await roster(A, bill)).length === billAfter.length, againToast);
    await cdp.detach().catch(() => {});

    // ➕ Add a player on the sheet in a Club: onto the Club this device is in - and, with another Club shown, onto that one
    await openApp(a1, "#contact-sheet");
    await until(() => a1.evaluate(() => /Bar Night's roster too/.test(document.getElementById("contact-sheet-add-help").textContent)), 10000, 200);
    const clubHelp = await a1.evaluate(() => document.getElementById("contact-sheet-add-help").textContent);
    await addOnSheet(a1, "Omar", "", "+1 555 010 4444");
    const omarSaid = await until(() => a1.evaluate(() => /Omar is on Bar Night's roster now\./.test(document.getElementById("page-toast").textContent)), 15000, 200);
    const omarRoster = await until(async () => { const r = await roster(A, barNight); return byName(r, "Omar").playerId && r; }, 15000, 400);
    check("📇 ➕ in Bar Night: Omar with a phone - on the sheet and on Bar Night's roster (“" + clubHelp + "”), said so",
      !!omarSaid && !!omarRoster && (byName(omarRoster, "Omar").contact || {}).phone === "+15550104444" && !!(await a1.$('#contact-sheet-list li[data-name="Omar"]')), { omar: byName(omarRoster || [], "Omar"), clubHelp });
    await billPicked();
    await until(() => a1.evaluate(() => /Bill's Club's roster too/.test(document.getElementById("contact-sheet-add-help").textContent)), 10000, 200);
    await addOnSheet(a1, "Pia");
    const piaSaid = await until(() => a1.evaluate(() => /Pia is on Bill's Club's roster now\./.test(document.getElementById("page-toast").textContent)), 15000, 200);
    const piaShown = await until(() => a1.evaluate(() => !!document.querySelector('#contact-sheet-list li[data-name="Pia"]')), 10000, 200);
    const piaBill = byName(await roster(A, bill), "Pia"), piaBar = byName(await roster(A, barNight), "Pia");
    check("...🏛 Bill's Club shown: Pia (a name only) goes on Bill's Club's roster - not Bar Night's - and shows in the list, said so", !!piaSaid && !!piaShown && !!piaBill.playerId && !piaBar.playerId, { piaBill, piaBar });

    // ==== 💾 Restore while online: into the database as an import, then /manage ====
    const backupFile = path.join(TMP, "a-backup.json");
    fs.writeFileSync(backupFile, JSON.stringify({
      exportedAt: new Date(Date.now() - 86400000).toISOString(),
      state: { players: [{ id: "ike", name: "Ike", playing: false, balls: 0 }, { id: "iris", name: "Iris", playing: false, balls: 0 }], gameHistory: [], playerWins: {}, teamWins: {}, teamMvpWins: {}, currentGame: { gameType: "8ball", target: 1, mode: "individual" } },
      contacts: { Ike: { email: "ike@example.com", phone: "+15550107777", nickname: "not sent" } },
      playerStats: { Ike: { name: "Ike", sessions: [{ date: "2026-11-01", wins: 1, gamesWon: ["8-Ball"], opponents: ["Iris"], games: [{ ts: "2026-11-01T20:00:00.000Z", gameType: "8ball", gameLabel: "8-Ball", target: 1, result: "won", winnerNames: ["Ike"], opponentNames: ["Iris"], isTeam: false, unit: "rack" }] }] } }
    }));
    await openApp(a1, "#settings/backup");
    await a1.click("#btn-restore");
    await sleep(300);
    const [chooser] = await Promise.all([a1.waitForFileChooser({ timeout: 5000 }), a1.click("#btn-bk-pick-file")]);
    await chooser.accept([backupFile]);
    await sleep(700);
    const how = await a1.evaluate(() => ({ toClub: !document.getElementById("btn-bk-to-club").classList.contains("hidden"), text: document.getElementById("btn-bk-to-club").innerText, add: !!document.getElementById("btn-bk-add").offsetParent, replace: !!document.getElementById("btn-bk-replace").offsetParent }));
    check("💾 Restore while online: \"Bring this backup into the online database\" - and the local restores still there", how.toClub && /Bring this backup into the online database/.test(how.text) && how.add && how.replace, how);
    const statesBefore = await a1.evaluate((s) => localStorage.getItem(s), STATE);
    await Promise.all([a1.waitForNavigation({ waitUntil: "load", timeout: 30000 }).catch(() => {}), a1.click("#btn-bk-to-club")]);
    await until(() => /\/manage/.test(a1.url()), 15000);
    const landed = new URL(a1.url());
    const imports = (await A("GET", "/imports")).body.imports;
    // (/manage takes the id out of the address at once and keeps it for this tab - its import screen's own rule)
    const landedId = landed.searchParams.get("import") || await a1.evaluate(() => { try { return sessionStorage.getItem("pmcSpaces.import"); } catch (e) { return null; } });
    const imp = imports.find((i) => i.id === landedId);
    const impFull = imp ? (await A("GET", "/imports/" + imp.id)).body : null;
    check("...uploaded as an import, then /manage?import=<its id> - the page keeps the id and clears the address (" + landed.pathname + landed.search + ")", landed.pathname === "/manage" && !landed.search && !!imp && imp.status === "uploading" && /^Backup of \d{4}-\d{2}-\d{2}$/.test(imp.label || ""), { url: a1.url(), imports });
    check("...the import holds the backup's game and its players (Ike's contact: email and phone only)", !!impFull && impFull.import.games === 1 && impFull.players.some((p) => p.name === "Ike" && p.contact.email === "ike@example.com") && impFull.players.some((p) => p.name === "Iris"), impFull);
    await openApp(a1, "");
    check("...and nothing on the device changed", (await a1.evaluate((s) => localStorage.getItem(s), STATE)) === statesBefore);

    // ==== B, a player of Bill's Club: reads, never writes ====
    const code = (await A("GET", "/spaces/" + bill)).body.space.inviteCode;
    check("B joins Bill's Club with its code (a player)", (await B("POST", "/spaces/join", { inviteCode: code })).status === 200);
    const b1 = await device("B1");
    await seed(b1, {});
    await openApp(b1, "");
    await login(b1, "ben.player@example.com");
    await openApp(b1, "#settings/online");
    await b1.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => b1.evaluate(() => !!document.querySelector("#cloud-sessions .cloud-use-btn") || window.PMCCloud.isOnline()), 10000);
    // (an empty device: switched at once, no backup question since 2026-12-09 - nothing to lose. And since E4.2 (2026-12-09)
    // an empty device that plays for no Club follows a membership just made by itself - the click only when it hasn't)
    await Promise.all([b1.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }).catch(() => {}), b1.evaluate(() => { const u = document.querySelector("#cloud-sessions .cloud-use-btn"); if (u && !window.PMCCloud.isOnline()) u.click(); }).catch(() => {})]);
    check("B's empty device: no “save a backup first?” question", !(await b1.evaluate(() => !!document.getElementById("btn-cloud-use-no-backup")).catch(() => false)));
    await booted(b1);
    const bs = await until(async () => { const s = await cloud(b1); return s.mode === "online" && s.readOnly && s.phase === "synced" && s; }, 30000, 300);
    check("B's device works from Bill's Club, view only", !!bs && bs.space.id === bill, bs);
    b1.__clubWrites = [];
    await openApp(b1, "");
    await winRack(b1, 1);
    await sleep(9000);
    const bBox = await outbox(b1);
    const bBtn = await b1.evaluate(() => ["btn-club-add-players", "btn-players-sheet-club"].map((id) => document.getElementById(id).classList.contains("hidden")));
    check("a player's device posts nothing: no game, roster or session request (" + b1.__clubWrites.length + "), nothing queued, Bill's Club still 2 games", b1.__clubWrites.length === 0 && bBox.games.length === 0 && (await games(A, bill)).length === 2, { writes: b1.__clubWrites, bBox });
    check("...and no 🏛 Add from your Clubs there", bBtn.every(Boolean), bBtn);
    // 📇 a player's device: no Contact sheet (the owner: "i need the people in th contact sheet to be visible only to club managers")
    const bSheetBtn = await b1.evaluate(() => getComputedStyle(document.getElementById("btn-open-contact-sheet")).display);
    await openApp(b1, "#contact-sheet");
    const bSheet = await b1.evaluate(() => ({ open: !document.getElementById("view-contact-sheet-page").classList.contains("hidden"), hash: location.hash, rows: document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row").length }));
    await b1.evaluate(() => { document.getElementById("btn-open-contact-sheet").click(); });
    const bSaid = await until(() => b1.evaluate(() => /Only the Club's managers can see its contact sheet/.test(document.body.innerText)), 5000, 200);
    check("📇 a player's device in a Club: no Contact sheet - its button gone, its address (#contact-sheet) not opened, and if pressed anyway: “Only the Club's managers can see its contact sheet.”",
      bSheetBtn === "none" && !bSheet.open && bSheet.rows === 0 && !!bSaid && !(await b1.evaluate(() => !document.getElementById("view-contact-sheet-page").classList.contains("hidden"))), { bSheetBtn, bSheet, bSaid });
    await openApp(b1, "#player/Luc");
    const bHist = await until(() => b1.evaluate(() => {
      const items = [...document.querySelectorAll("#club-history-list .club-history-game")];
      return items.length && { items: items.map((li) => li.innerText), scope: (document.querySelector(".club-history-scope") || {}).textContent || "", body: document.getElementById("player-page-club-body").innerText };
    }), 15000, 400);
    check("B sees Luc's games of Bill's Club only (2), with the note that only his own Clubs' games show - nothing of Bar Night",
      !!bHist && bHist.items.length === 2 && bHist.items.every((t) => t.indexOf("Bill's Club") !== -1) && /Only the games of your own Clubs are shown/.test(bHist.scope) && bHist.body.indexOf("Bar Night") === -1, bHist);
    check("...and B's device still posted nothing", b1.__clubWrites.length === 0, b1.__clubWrites);
    // only what the server returns: a history answer whose games carry no Club shows none
    b1.__hold = (r) => {
      if (r.method() === "GET" && /\/players\/[^/]+\/history/.test(r.url())) {
        r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ player: { playerId: lucId, name: "Luc", rating: 410, ratingGames: 2, provisional: true, clubs: [], me: false }, scope: "clubs", cursor: null,
          games: [{ gameId: "00000000-0000-4000-8000-000000000001", ts: "2026-12-01T20:00:00.000Z", club: null, session: null, gameType: "8ball", gameLabel: "8-Ball", isTeam: false, result: "won", teammates: [], opponents: [{ playerId: bobId, name: "Bob" }], rating: null, wonRace: false, skunk: false }] }) });
        return true;
      }
      return false;
    };
    await openApp(b1, "#player/Luc");
    const masked = await until(() => b1.evaluate(() => { const li = document.querySelector("#club-history-list .club-history-game"); return li && { text: li.innerText, where: !!li.querySelector(".club-history-where"), rating: !!li.querySelector(".club-history-rating") }; }), 10000);
    check("only what the server returns: a game with no Club (and no rating move) shows neither (\"" + (masked && masked.text.replace(/\n/g, " / ")) + "\")", !!masked && !masked.where && !masked.rating && /Won against Bob/.test(masked.text), masked);
    b1.__hold = null;

    // ==== 🏛 the Club played for, picked anywhere (2026-12-08, the owner: "i am unable to switch club! ... I need to be
    // able to select what club i am playing very easily from the main page and from the pool counter also from any
    // wizard start ... the clubs I am in, or in the same droplist, the option just save the data in local, also the
    // option "No Club"") ====
    const pickOf = (pg, id) => pg.evaluate((id) => {
      const s = document.getElementById(id), row = s && (s.closest(".club-picker-row") || s.closest("label") || s);
      return s && !(row.hidden || row.classList.contains("hidden")) && s.options.length >= 3 && { picked: s.options[s.selectedIndex].textContent, all: [...s.options].map((o) => o.textContent) };
    }, id);
    await openApp(a1);
    const boardPick = await until(() => pickOf(a1, "board-club-pick"), 10000, 300);
    check("🏛 the board's top bar: the Club played for - " + JSON.stringify(boardPick),
      // (the top bar's picker: the Club's name alone, its serial on hover - C8, 2026-12-09, so the bar keeps one row)
      !!boardPick && boardPick.picked === "🏛 Bar Night" && boardPick.all.includes("🏛 Bill's Club") && boardPick.all[boardPick.all.length - 1] === "📱 No Club - this device only", boardPick);
    await a1.click("#btn-quick-settings"); await a1.click("#btn-board-menu");
    await sleep(250);
    await a1.evaluate(() => { const r = [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((x) => x.dataset.menuKey === "menu.newGame"); if (r) r.click(); });
    const newGamePick = await until(() => pickOf(a1, "quick-game-club-pick"), 10000, 300);
    check("...▶️ New game: the same picker at its top - " + JSON.stringify(newGamePick && newGamePick.picked), !!newGamePick && newGamePick.picked === "🏛 Bar Night · " + fresh.space.serial, newGamePick);
    await a1.keyboard.press("Escape");
    await sleep(300);
    // picked on the board: Bill's Club - at once (from a Club: no backup asked), the page again, in Bill's Club
    await a1.evaluate((id) => { const s = document.getElementById("board-club-pick"); s.value = id; s.dispatchEvent(new Event("change", { bubbles: true })); }, bill);
    const asked = await a1.evaluate(() => !!document.getElementById("tournament-chooser-overlay")).catch(() => false);
    const inBill = await until(async () => { const st = await cloud(a1); return st && st.space && st.space.id === bill && st.phase !== "downloading" && st; }, 40000, 500);
    check("...Bill's Club picked there: switched at once (no backup question - from a Club), the page again, in Bill's Club", !asked && !!inBill, { asked, inBill });
    // 🏠 the front page: the same choices, the Club this device plays for picked; Bar Night picked there, then Play
    // 8-Ball: the app switches to Bar Night as it opens and starts the game there
    await a1.goto(ORIGIN + "/welcome.html", { waitUntil: "networkidle2" });
    const welcomePick = await until(() => pickOf(a1, "welcome-club"), 10000, 300);
    check("🏠 the front page, signed in: “🏛 Playing for” - " + JSON.stringify(welcomePick),
      !!welcomePick && welcomePick.picked === "🏛 Bill's Club · " + billSerial && welcomePick.all.includes("🏛 Bar Night · " + fresh.space.serial) && welcomePick.all[welcomePick.all.length - 1] === "📱 No Club - this device only", welcomePick);
    await a1.evaluate((id) => { const s = document.getElementById("welcome-club"); s.value = id; s.dispatchEvent(new Event("change")); }, barNight);
    await a1.goto(ORIGIN + "/index.html?start=8ball", { waitUntil: "networkidle2" });
    const inBar = await until(async () => { const st = await cloud(a1); return st && st.space && st.space.id === barNight && st.phase !== "downloading" && st; }, 40000, 500);
    await sleep(2000);
    const startedThere = await a1.evaluate(() => ({ game: JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).currentGame.gameType, board: document.getElementById("app").classList.contains("focus-mode") })).catch(() => null);
    check("...Bar Night picked there, then Play 8-Ball: the app switched to Bar Night as it opened, the 8-Ball game started there - " + JSON.stringify(startedThere), !!inBar && !!startedThere && startedThere.game === "8ball" && startedThere.board, { inBar, startedThere });

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.log("FAIL the probe stopped: " + (e && e.stack || e));
    fails++;
  } finally {
    for (const c of contexts) { try { await c.close(); } catch (e) {} }
    if (browser) await browser.close();
    await stopBackend();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
    console.log(fails ? fails + " FAILED" : "all passed");
    process.exit(fails ? 1 : 0);
  }
})();
