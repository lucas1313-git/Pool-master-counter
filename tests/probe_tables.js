// 🎱 Virtual tables, the board's owner, a rack scored twice, and racks sent at once (2026-12-09 - the owner: "if 2 players
// start a game in the same club, they should not be able to use the same players, they will get a virtual new pool
// table"; the signed-in night test's C1 and C4), against the REAL accounts backend (its Node server, started here; port
// 5940 or TABLES_PORT, this probe's ports 5940-5959, never 4173/4174). Two pages scoring at once:
// - the owner's device (Olga) makes the Club "Tables Bar" with Ann and Bo seated; Gus joins as a 🎱 game starter and his
//   device picks the Club - the same board, nobody's table yet;
// - C1.2: Gus's device offline, both pages score Ann's rack within a second: Olga's goes at once (C4: no 6 s wait), its
//   table opens - "🎱 Table 1", the game carries it; Gus's, back online, is refused as a duplicate and taken back on
//   his board - "Ann's rack was already scored on another device" -, the Club holding the rack once;
// - C4: the balls left typed in on Olga's win banner reach the Club's game as an update;
// - C1.1: Gus's device, opened again, sees "🎱 Olga Owner is scoring this table" (view only), a tap to score asks "Take
//   over from Olga Owner?", 👀 Watch folds the banner, Take over makes Gus the scorer - and Olga's device, at its next
//   sync, watches: "Gus Starter took over Table 1";
// - C1.3: a merge of two boards that each benched a player still has two players seated;
// - 🎱 Start another table on Olga's device: Table 2, a fresh board of its own (its own document); Ann - Playing at Table
//   1 - is refused there and goes back on Standby ("Ann is playing at Table 1 (Gus Starter's computer)"), Cy and Di sit;
//   their rack carries Table 2;
// - C4: a rack the Club couldn't take goes the moment the page is hidden, with fetch keepalive;
// - /manage › Sessions and games › "🎱 Tables now": both tables, Free this player, Close this table;
// - 🌙 End night's Done ends Olga's table; no page errors.
// usage: node tests/probe_tables.js   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.TABLES_PORT) || 5940;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-tables-"));
const PASSWORD = "a long pass phrase 4 the tables";
const STATE = "poolMasterCounter.state.v2", OUTBOX = "poolMasterCounter.clubOutbox.v1";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, step) {
  const end = Date.now() + (ms || 10000);
  let v;
  while (Date.now() < end) {
    try { v = await fn(); } catch (e) { v = null; }
    if (v) return v;
    await sleep(step || 200);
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
let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted", EMAIL_PROVIDER: "log" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(TMP, "accounts.sqlite"), "--static", REPO],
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
    const timer = setTimeout(() => { try { server.kill("SIGKILL"); } catch (e) {} done(); }, 3000);
    server.once("exit", () => { clearTimeout(timer); done(); });
    server.kill("SIGTERM");
  });
}
function client() {
  let cookie = "";
  return async function (method, p, body) {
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
async function signUpConfirmed(email, name) {
  const c = client();
  const s = await c("POST", "/signup", { email, phone: "+1 555 010 0000", password: PASSWORD, name });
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
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set TABLES_PORT to another in 5940-5959");
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    const O = await signUpConfirmed("olga.owner@example.com", "Olga Owner");
    const G = await signUpConfirmed("gus.starter@example.com", "Gus Starter");

    async function device(name) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("dialog", (d) => d.dismiss().catch(() => {}));
      // (every toast said, kept; every fetch sent with keepalive, kept - C4)
      await pg.evaluateOnNewDocument(() => {
        window.__toasts = [];
        window.__keepalive = [];
        const f = window.fetch;
        window.fetch = function (url, init) {
          if (init && init.keepalive) window.__keepalive.push(String(url));
          return f.apply(this, arguments);
        };
        document.addEventListener("DOMContentLoaded", () => {
          const t = document.getElementById("page-toast");
          if (t) new MutationObserver(() => { const s = t.textContent.trim(); if (s && window.__toasts[window.__toasts.length - 1] !== s) window.__toasts.push(s); }).observe(t, { childList: true, subtree: true, characterData: true });
        });
      });
      pg.blockGames = false;
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
        if (pg.blockGames && r.method() === "POST" && /\/api\/account\/spaces\/[^/]+\/games$/.test(u)) return r.respond({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "server_error", message: "down" }) });
        r.continue();
      });
      return pg;
    }
    async function seed(pg, items) {
      await pg.goto(ORIGIN + "/manifest.json");
      await pg.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.homeScreenTipSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, items));
    }
    const booted = (pg) => pg.waitForFunction(() => { const l = document.getElementById("cloud-where-local"); return !!(l && l.__wired); }, { timeout: 20000 });
    async function openApp(pg, hash) {
      await pg.goto("about:blank");
      await pg.goto(ORIGIN + "/index.html" + (hash || ""), { waitUntil: "networkidle2" });
      await booted(pg);
      await sleep(500);
    }
    const login = (pg, email) => pg.evaluate((email, password) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status), email, PASSWORD);
    const cloud = (pg) => pg.evaluate(() => window.PMCCloud.status());
    const synced = (pg) => until(async () => { const s = await cloud(pg); return s.mode === "online" && s.phase === "synced" && !s.pending && s; }, 30000, 300);
    const confirmOk = async (pg) => {
      await until(() => pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden"); }), 5000, 100);
      const text = await pg.evaluate(() => document.getElementById("confirm-modal-overlay").textContent);
      await pg.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
      await sleep(300);
      return text;
    };
    async function winRack(pg, n) {
      await pg.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await pg.keyboard.press(String(n)); await sleep(150);
      await pg.keyboard.press("NumpadAdd"); await sleep(250);
    }
    const games = async (spaceId) => (await O("GET", "/spaces/" + spaceId + "/games?voided=1&limit=200")).body.games || [];
    const tables = async (spaceId) => (await O("GET", "/spaces/" + spaceId + "/tables")).body.tables || [];
    const outbox = (pg) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), OUTBOX);
    const board = (pg) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), STATE);
    const toasts = (pg) => pg.evaluate(() => window.__toasts.slice());
    const toastLike = (pg, re) => until(async () => (await toasts(pg)).find((t) => re.test(t)), 15000, 200);
    const banner = (pg) => pg.evaluate(() => { const b = document.getElementById("table-banner"); return b && !b.classList.contains("hidden") ? b.textContent : ""; });
    const chip = (pg) => pg.evaluate(() => { const c = document.getElementById("board-table-chip"); return c && !c.classList.contains("hidden") ? c.textContent : ""; });
    const viewOnly = (pg) => pg.evaluate(() => document.body.classList.contains("cloud-view-only") && window.PMCCloud.board.watching());
    const seated = (st) => (st.players || []).filter((p) => p.playing).map((p) => p.name).sort();

    // the owner's device makes the Club: Ann and Bo seated, Cy and Di on Standby
    const o1 = await device("owner");
    const players = [{ id: "ann", name: "Ann", playing: true, balls: 0 }, { id: "bo", name: "Bo", playing: true, balls: 0 }, { id: "cy", name: "Cy", playing: false, balls: 0 }, { id: "di", name: "Di", playing: false, balls: 0 }];
    await seed(o1, { [STATE]: JSON.stringify({ players, playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 } }) });
    await openApp(o1, "");
    check("(the owner signs in)", (await login(o1, "olga.owner@example.com")) === 200);
    await openApp(o1, "#settings/online");
    await o1.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => o1.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await o1.type("#cloud-new-name", "Tables Bar");
    await o1.click("#btn-cloud-create");
    await confirmOk(o1);
    const up = await synced(o1);
    check("(\"Tables Bar\" made from the owner's device, synced)", !!up && up.space && up.space.name === "Tables Bar", up);
    const club = up.space.id;
    const code = (await O("GET", "/spaces/" + club)).body.space.inviteCode;
    await G("POST", "/spaces/join", { inviteCode: code });
    const gId = (await G("GET", "/me")).body.user.id;
    check("(Gus joins and is made a 🎱 game starter)", (await O("POST", "/spaces/" + club + "/members/" + gId + "/role", { role: "starter" })).status === 200);
    await openApp(o1, "");
    await synced(o1);

    // Gus's device picks the Club: the same board, nobody's table yet
    const g1 = await device("gus");
    await seed(g1, {});
    await openApp(g1, "");
    check("(Gus signs in)", (await login(g1, "gus.starter@example.com")) === 200);
    await openApp(g1, "");
    await until(() => g1.evaluate((id) => { const s = document.getElementById("board-club-pick"); return s && [...s.options].some((o) => o.value === id); }, club), 15000, 300);
    await g1.evaluate((id) => { const s = document.getElementById("board-club-pick"); s.value = id; s.dispatchEvent(new Event("change", { bubbles: true })); }, club);
    await sleep(1500);
    await booted(g1).catch(() => {});
    const inClub = await synced(g1);
    await sleep(800);
    check("(Gus's device in Tables Bar, Ann and Bo seated on its board too)", !!inClub && inClub.space && inClub.space.id === club && seated(await board(g1)).join() === "Ann,Bo", inClub);
    check("nobody's table yet: no table in the Club, no \"Table\" in either top bar", (await tables(club)).length === 0 && !(await chip(o1)) && !(await chip(g1)));

    // C1.2 + C4: two pages score Ann's rack at once - Gus's offline
    await g1.setOfflineMode(true);
    await sleep(300);
    const t0 = Date.now();
    await winRack(o1, 1);
    await winRack(g1, 1);
    const gOffline = await board(g1);
    check("(Gus's device, offline, scores Ann's rack too - its own copy, waiting in its outbox)", (gOffline.gameHistory || []).length === 1 && ((await outbox(g1)).games || []).length === 1,
      { games: (gOffline.gameHistory || []).length, outbox: await outbox(g1) });
    const g1Stored = await until(async () => { const g = await games(club); return g.length === 1 && g[0]; }, 10000, 150);
    const tookMs = Date.now() - t0;
    check("C4: Olga's rack reaches the Club at once (" + tookMs + " ms - it waited 6 s for its balls left)", !!g1Stored && tookMs < 4000, { tookMs, g1Stored });
    const t1 = await until(async () => { const t = await tables(club); return t.length === 1 && t[0]; }, 8000, 200);
    check("her first rack opens her table: Table 1, scored by Olga, Ann and Bo Playing at it", !!t1 && t1.number === 1 && t1.scorer && t1.scorer.name === "Olga Owner"
      && t1.players.map((p) => p.name).sort().join() === "Ann,Bo", t1);
    check("...\"🎱 Table 1\" in her top bar", /Table 1/.test(await until(() => chip(o1), 5000)), await chip(o1));
    const stored = await until(async () => { const g = (await games(club))[0]; return g && g.tableId && g; }, 8000, 200);
    check("...and the game carries its table and its rack number (" + (stored ? stored.tableId === t1.id : "-") + ", rack " + (stored ? stored.rackNo : "-") + ")", !!stored && stored.tableId === t1.id && stored.rackNo === 1, stored);

    // C4: the balls left typed in on her win banner follow as an update
    const more = await o1.evaluate(() => { const b = document.getElementById("btn-win-banner-more"); if (b) b.click(); return !!b; });
    await sleep(200);
    await o1.evaluate(() => { const p = document.querySelector("#win-banner .balls-left-btn.plus"); if (p) { p.click(); setTimeout(() => { const q = document.querySelector("#win-banner .balls-left-btn.plus"); if (q) q.click(); }, 150); } });
    const balls = await until(async () => { const g = (await games(club))[0]; return g && g.ballsLeftOnTable === 1 && g; }, 12000, 300);
    check("C4: the balls left typed in after (1) reach the same game as an update", more && !!balls, { more, game: (await games(club))[0] });

    // Gus's device back online: its rack is the same rack - refused, taken back on his board, said
    await g1.setOfflineMode(false);
    await g1.evaluate(() => window.dispatchEvent(new Event("online")));
    const dupSaid = await toastLike(g1, /already scored on another device/);
    check("C1.2: Gus's rack, sent once back online, is refused as a duplicate and taken back - “" + (dupSaid || "") + "”", !!dupSaid && /Ann/.test(dupSaid), await toasts(g1));
    await sleep(1500);
    const once = await games(club);
    check("...the Club holds the rack once", once.length === 1 && !once[0].voided, once.map((g) => ({ by: g.recordedBy && g.recordedBy.name, voided: g.voided })));
    const gBox = await until(async () => { const b = await outbox(g1); return !(b.games || []).length && b; }, 10000, 300);
    check("...nothing left waiting on his device", !!gBox, await outbox(g1));
    const winsOf = (st, name) => { const p = (st.players || []).find((x) => x.name === name); return p ? st.playerWins[p.id] || 0 : -1; };
    const oneOnBoard = await until(async () => { const st = await board(o1); return (st.gameHistory || []).length === 1 && winsOf(st, "Ann") === 1 && st; }, 20000, 400);
    check("...and the shared board has Ann's rack once (1 win, 1 game)", !!oneOnBoard, { wins: (await board(o1)).playerWins, games: ((await board(o1)).gameHistory || []).length });

    // C1.1: Gus's device opened again - Olga scores this table: view only, with the choices
    await openApp(g1, "");
    const gBanner = await until(() => banner(g1), 15000, 300);
    check("C1.1: Gus's device sees “" + (gBanner || "").trim().slice(0, 60) + "…” - view only, with 👀 Watch, 🎱 Start another table, Take over",
      /Olga Owner is scoring this table/.test(gBanner || "") && (await viewOnly(g1)) && (await g1.evaluate(() => ["btn-table-watch", "btn-table-another", "btn-table-take-over"].every((id) => !!document.getElementById(id)))), gBanner);
    check("...\"👀 Table 1\" in its top bar", /Table 1/.test(await chip(g1)), await chip(g1));
    await g1.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await g1.keyboard.press("2"); await sleep(150);
    await g1.keyboard.press("NumpadAdd");
    const asked = await until(() => g1.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") && o.textContent; }), 4000, 100);
    check("...a tap to score asks first: “" + (asked || "").trim().slice(0, 60) + "…”", !!asked && /Take over from Olga Owner\?/.test(asked), asked);
    if (asked) await g1.evaluate(() => document.getElementById("btn-confirm-modal-cancel").click());
    await sleep(800);
    check("...cancelled: nothing scored (the Club still has one game, Bo no win on the board)", (await games(club)).length === 1 && winsOf(await board(g1), "Bo") <= 0);
    await g1.evaluate(() => document.getElementById("btn-table-watch").click());
    await sleep(300);
    const folded = await banner(g1);
    check("👀 Watch: the banner folds to “" + folded.trim() + "”", /Watching Table 1/.test(folded) && /Olga Owner is scoring/.test(folded) && (await g1.evaluate(() => !!document.getElementById("btn-table-change"))), folded);

    // C1.3: two boards that each benched a player, merged - still two seated
    const merged = await g1.evaluate((k) => {
      const mk = (on) => ({ players: [{ id: "ann", name: "Ann", playing: on.includes("ann"), balls: 0 }, { id: "bo", name: "Bo", playing: on.includes("bo"), balls: 0 }, { id: "cy", name: "Cy", playing: on.includes("cy"), balls: 0 }],
        playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [], currentGame: { mode: "individual", gameType: "8ball", target: 1 } });
      const r = window.PMCCloud._merge3(mk(["ann", "bo"]), mk(["bo"]), mk(["ann"]), window.PMCCloud._mergeFor(k));
      const teams = window.PMCCloud._merge3(Object.assign(mk(["ann", "bo"]), { currentGame: { mode: "teams" } }), Object.assign(mk(["bo"]), { currentGame: { mode: "teams" } }), Object.assign(mk(["ann"]), { currentGame: { mode: "teams" } }), window.PMCCloud._mergeFor(k));
      return { seated: r.value.players.filter((p) => p.playing).map((p) => p.id).sort(), teams: teams.value.players.filter((p) => p.playing).length };
    }, STATE);
    check("C1.3: a merge where each board benched a player still has two seated (" + merged.seated.join(", ") + "); teams are left as they are", merged.seated.length === 2 && merged.teams === 0, merged);

    // C1.1: Take over from Olga
    await g1.evaluate(() => document.getElementById("btn-table-change").click());
    await sleep(200);
    await g1.evaluate(() => document.getElementById("btn-table-take-over").click());
    const tookAsk = await confirmOk(g1);
    check("Take over: asked first - “" + tookAsk.trim().slice(0, 70) + "…”", /Take over from Olga Owner\?/.test(tookAsk), tookAsk);
    const gScores = await until(async () => { const t = (await tables(club))[0]; return t && t.scorer && t.scorer.userId === gId && t; }, 10000, 300);
    check("...Gus scores Table 1 now; his device isn't view only any more (“" + (await chip(g1)) + "” in its top bar)", !!gScores && !(await viewOnly(g1)) && !(await banner(g1)) && /Table 1/.test(await chip(g1)), gScores);
    await winRack(o1, 2);
    const oSaid = await toastLike(o1, /took over Table 1/);
    const oBanner = await until(() => banner(o1), 10000, 300);
    check("...and Olga's device, at its next sync, watches: “" + (oSaid || "") + "” - “" + (oBanner || "").trim().slice(0, 50) + "…”",
      !!oSaid && /Gus Starter/.test(oSaid) && /Gus Starter is scoring this table/.test(oBanner || "") && (await viewOnly(o1)), { oSaid, oBanner });

    // 🎱 Start another table on Olga's device: Table 2, a fresh board of its own
    await o1.evaluate(() => document.getElementById("btn-table-another").click());
    await confirmOk(o1);
    const t2 = await until(async () => { const t = await tables(club); return t.length === 2 && t.find((x) => x.number === 2); }, 10000, 300);
    const oBoard = await board(o1);
    check("🎱 Start another table: Table 2 is Olga's, her board its own (" + (await o1.evaluate(() => window.PMCCloud.board.number())) + "), everyone on Standby, nothing scored",
      !!t2 && t2.scorer && t2.scorer.name === "Olga Owner" && /Table 2/.test(await chip(o1)) && !(await viewOnly(o1)) && (await o1.evaluate(() => window.PMCCloud.board.number())) === 2
      && seated(oBoard).length === 0 && !(oBoard.gameHistory || []).length, { t2, chip: await chip(o1), seated: seated(oBoard) });
    const gStill = await board(g1);
    check("...Gus's board is still Table 1's (Ann and Bo seated)", seated(gStill).join() === "Ann,Bo", seated(gStill));
    // seat Ann (Playing at Table 1): refused - back on Standby; Cy and Di sit
    const sheetSeat = async (pg, name) => {
      await pg.evaluate(() => { const o = document.getElementById("players-sheet-overlay"); if (o.classList.contains("hidden")) document.getElementById("btn-board-players").click(); });
      await until(() => pg.evaluate(() => !!document.querySelector("#players-sheet-overlay .players-sheet-row")), 5000, 100);
      await pg.evaluate((name) => {
        const row = [...document.querySelectorAll("#players-sheet-overlay .players-sheet-row")].find((li) => { const n = li.querySelector(".players-sheet-name"); return n && n.textContent.trim().indexOf(name) === 0; });
        if (!row) throw new Error("no row for " + name + " in: " + document.getElementById("players-sheet-overlay").textContent.slice(0, 300));
        row.querySelector(".btn-playing").click();
      }, name);
      await sleep(300);
    };
    await sheetSeat(o1, "Ann");
    const annSaid = await toastLike(o1, /Ann is playing at Table 1/);
    const annBack = await until(async () => !(await board(o1)).players.find((p) => p.name === "Ann").playing, 8000, 200);
    check("Ann seated at Table 2 is refused - “" + (annSaid || "") + "” - and back on Standby", !!annSaid && /Gus Starter's computer/.test(annSaid) && !!annBack, { annSaid, toasts: await toasts(o1) });
    await sheetSeat(o1, "Cy");
    await sheetSeat(o1, "Di");
    await o1.evaluate(() => { const c = document.querySelector("#players-sheet-overlay .board-sheet-close, #btn-players-sheet-close"); if (c) c.click(); else document.getElementById("players-sheet-overlay").classList.add("hidden"); });
    const t2Seats = await until(async () => { const t = (await tables(club)).find((x) => x.number === 2); return t && t.players.map((p) => p.name).sort().join() === "Cy,Di" && t; }, 10000, 300);
    check("...Cy and Di sit at Table 2 (free: Standby at Table 1)", !!t2Seats, (await tables(club)).map((t) => ({ n: t.number, p: t.players.map((p) => p.name) })));
    const before2 = (await games(club)).length;
    await winRack(o1, 1); // (Cy - the first card at Table 2)
    const atTwo = await until(async () => { const g = await games(club); return g.length === before2 + 1 && g.find((x) => x.tableId === t2.id); }, 10000, 300);
    check("their rack carries Table 2", !!atTwo && atTwo.winners.map((w) => w.name).concat(atTwo.losers.map((l) => l.name)).sort().join() === "Cy,Di", atTwo);

    // C4: a rack the Club can't take now goes the moment the page is hidden - with fetch keepalive
    o1.blockGames = true;
    const before3 = (await games(club)).length;
    await winRack(o1, 2); // (Di)
    await until(async () => ((await outbox(o1)).games || []).some((e) => !e.void && !e.update && e.waitUntil), 10000, 200);
    o1.blockGames = false;
    await o1.evaluate(() => { window.__keepalive.length = 0; Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
    const flushed = await until(async () => (await games(club)).length === before3 + 1, 3000, 150);
    const kept = await o1.evaluate(() => window.__keepalive.slice());
    check("C4: a rack waiting out a failure goes as soon as the page is hidden, with keepalive", !!flushed && kept.some((u) => /\/games$/.test(u)), { flushed, kept });
    await o1.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange")); });

    // /manage › "🎱 Tables now": both tables, Free this player, Close this table
    const m1 = await device("manage");
    await seed(m1, {});
    await m1.goto(ORIGIN + "/manifest.json");
    await login(m1, "olga.owner@example.com");
    await m1.goto(ORIGIN + "/manage.html?club=" + club, { waitUntil: "networkidle2" });
    const now = await until(() => m1.evaluate(() => { const b = [...document.querySelectorAll(".trust-box")].find((x) => /Tables now/.test(x.textContent)); return b && b.textContent; }), 20000, 300);
    check("/manage lists “🎱 Tables now”: Table 1 on Gus Starter's computer (Ann, Bo), Table 2 on Olga's (Cy, Di)", !!now && /Table 1 · Gus Starter's computer/.test(now) && /Table 2 · Olga Owner's computer/.test(now) && /Ann/.test(now) && /Cy/.test(now), now);
    if (now) {
      await m1.evaluate(() => {
        const box = [...document.querySelectorAll(".trust-box")].find((x) => /Tables now/.test(x.textContent));
        const row = [...box.querySelectorAll(".table-player")].find((r) => /Cy/.test(r.textContent));
        row.querySelector("button").click();
      });
      const freed = await until(async () => { const t = (await tables(club)).find((x) => x.number === 2); return t && t.players.map((p) => p.name).join() === "Di" && t; }, 10000, 300);
      check("...“Free this player” frees Cy at Table 2", !!freed, (await tables(club)).map((t) => ({ n: t.number, p: t.players.map((p) => p.name) })));
      await until(() => m1.evaluate(() => /Cy is free/.test(document.body.textContent)), 5000, 200);
      await m1.evaluate(() => {
        const box = [...document.querySelectorAll(".trust-box")].find((x) => /Tables now/.test(x.textContent));
        const li = [...box.querySelectorAll("li")].find((x) => /Table 1/.test(x.textContent));
        [...li.querySelectorAll("button")].find((b) => /Close this table/.test(b.textContent)).click();
      });
      await sleep(300);
      await m1.evaluate(() => { const yes = [...document.querySelectorAll(".confirm button")].find((b) => /Close this table/.test(b.textContent)); if (yes) yes.click(); });
      const closed = await until(async () => { const t = await tables(club); return t.length === 1 && t[0].number === 2 && t; }, 10000, 300);
      check("...“Close this table” ends Table 1: only Table 2 is live", !!closed, (await tables(club)).map((t) => t.number));
      const act = ((await O("GET", "/spaces/" + club + "/events?kind=tables&limit=20")).body.events || []).map((e) => e.type + ":" + (e.info && e.info.tableNumber));
      check("...the Activity's 🎱 Tables says who took over, freed and closed which table", act.includes("table_taken_over:1") && act.includes("table_player_freed:2") && act.includes("table_closed:1"), act);
    }

    // 🌙 End night's Done ends Olga's table
    await o1.evaluate(() => document.getElementById("btn-board-end-night").click());
    await until(() => o1.evaluate(() => !document.getElementById("end-night-overlay").classList.contains("hidden")), 5000, 100);
    const note = await o1.evaluate(() => { const n = document.getElementById("end-night-table-note"); return n && !n.classList.contains("hidden") ? n.textContent : ""; });
    await o1.evaluate(() => document.getElementById("btn-end-night-done").click());
    const ended = await until(async () => (await tables(club)).length === 0, 10000, 300);
    check("🌙 End night says “" + note.trim() + "” - its Done ends Table 2: no table live", /Done ends Table 2/.test(note) && !!ended, { note, tables: await tables(club) });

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
