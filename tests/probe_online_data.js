// ☁️ The online database, app side (2026-12-06, the owner: "in the full version, I would like the option to be
// using the DB or the local (default) ... if someone decides to use the DB, all local data should be in the db,
// including imported data"), against the REAL accounts backend: this probe starts its Node server itself
// (node accounts/src/node/cli.ts --static <repo>, a SQLite file in a temp folder, development mode - emails go
// to the dev outbox), on port 4950 (ONLINE_PORT), and a plain file server on 4951 for "the Mac app" (no API).
// - three accounts signed up and confirmed through the outbox: A (owner), B (player), C (made a manager);
// - 🧩 Features: ☁️ Online database is a box of the Data group, on in Full, off in Basic;
// - A's device: real data (a game history, contacts, a 7 MB IndexedDB big value - Recover Data copies - and an
//   imported backup: "Ike Imported", his game log), plus secrets (the Anthropic key, Challonge's secret and token,
//   Drive's key and token) and device settings (the theme). #settings/online: Online, the sign-in links
//   (?next= back here); signed in: a named session created - the upload cut short after its first batch by a
//   reload, and finished by itself afterwards (what had landed not sent again); on the server: every synced key
//   byte for byte, the big value in parts, the imported data - no secret, no device setting;
// - B: signs in from the panel's link (back on #settings/online), asks with the invite code ("waiting for
//   approval"), A approves through the API, B switches to the session after a backup file of his own data -
//   his own player never reaches the session; the session's data on his device, the view-only line, no score
//   buttons, no ✏️ Fix a score, a forced tap and a direct save refused, nothing ever pushed, no refusal loop;
//   then 🙋 Ask to be a manager from the panel (a manager request waiting for A);
// - A scores on device 1: B sees it after a poll, without a reload;
// - two managers at once (A and C): the 409 path (C's pull missed A's game) and the pull path (C offline,
//   A scores meanwhile) - both games kept every time, the race's wins added up; offline: the queue kept in the
//   record, pushed once back online; a note changed on both: the session's kept, C's copy listed under ☁️ and
//   downloadable as a backup with C's note in it;
// - back to 📱 On this device: the syncing stops (nothing written to the server afterwards);
// - the Mac app (no accounts API): Online disabled, "needs poolmastercounter.com";
// - no page errors.
// usage: node tests/probe_online_data.js   (needs `cd accounts && npm ci` once; puppeteer-core from tests/node_modules -
// in a worktree without it, NODE_PATH=<the main checkout>/tests/node_modules)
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
const PORT = Number(process.env.ONLINE_PORT) || 4950, MAC_PORT = PORT + 1; // (this probe's ports: 4950-4969)
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-online-"));
const PASSWORD = "a long pass phrase 4 tests";
const STATE = "poolMasterCounter.state.v2", NOTES = "poolMasterCounter.dayNotes.v1", RECORD = "poolMasterCounter.cloud.v1";
const SECRETS = {
  "poolMasterCounter.anthropicApiKey.v1": "sk-ant-TESTKEY-0001",
  "poolMasterCounter.challongeClientSecret.v1": "chsecret-TEST-0002",
  "poolMasterCounter.challongeToken.v2": JSON.stringify({ access_token: "chtoken-TEST-0003" }),
  "poolMasterCounter.driveApiKey.v1": "AIza-TEST-0004",
  "poolMasterCounter.driveBrowserToken.v1": JSON.stringify({ token: "ya29-TEST-0005" }),
  "poolMasterCounter.challongeClientId.v1": "chclient-TEST-0006",
  "poolMasterCounter.driveBrowserClientId.v1": "driveclient-TEST-0007"
};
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

// ---- the backend ----
let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development" };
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
// a Node client with its own cookie (the API's own answers, for checking the server side)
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
  const s = await c("POST", "/signup", { email, password: PASSWORD });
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
// every document of a session, the newest of each key
async function serverDocs(c, spaceId) {
  const docs = {};
  let since = 0;
  for (let i = 0; i < 50; i++) {
    const r = await c("GET", "/spaces/" + spaceId + "/docs/changes?since=" + since + "&limit=500&values=1");
    if (r.status !== 200) throw new Error("changes: " + JSON.stringify(r).slice(0, 300));
    r.body.docs.forEach((d) => { if (!docs[d.key] || docs[d.key].version < d.version) docs[d.key] = d; });
    if (!r.body.more) break;
    since = r.body.next;
  }
  return docs;
}
// a document's value, parts joined
function docValue(docs, key) {
  const d = docs[key];
  if (!d || d.deleted) return undefined;
  const v = d.value;
  if (v && typeof v === "object" && v.$pmcParts) {
    const m = v.$pmcParts;
    let t = "";
    for (let i = 0; i < m.count; i++) t += docs[key + ":part:" + m.gen + ":" + i].value;
    return JSON.parse(t);
  }
  return v;
}
const serverState = async (c, id) => JSON.parse(docValue(await serverDocs(c, id), STATE));
// (a player's race wins, by name - the app gives players ids of its own when it loads)
const wins = (s, name) => s.playerWins[(s.players.find((p) => p.name === name) || {}).id] || 0;

// ---- the app's pages ----
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
function boardState(players, history, wins) {
  return JSON.stringify({
    players: players.map((n, i) => ({ id: n.toLowerCase(), name: n, playing: i < 2, balls: 0 })),
    queue: players.slice(2).map((n) => n.toLowerCase()), playerWins: wins || {}, teamWins: {}, teamMvpWins: {}, gameHistory: history, gamesPlayedCount: history.length,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: true }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 }
  });
}
function game(min, w, l) {
  return { ts: new Date(Date.now() - min * 60000).toISOString(), raceId: "race-1", gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: [w], winnerIds: [w.toLowerCase()],
    opponentNames: [l], isTeam: false, summary: w + " won 8-Ball", scores: null };
}

(async () => {
  let browser = null, mac = null;
  const errors = [], contexts = [];
  try {
    for (const p of [PORT, MAC_PORT]) if (!(await portFree(p))) throw new Error("port " + p + " is busy - set ONLINE_PORT to another in 4950-4969");
    await startBackend();
    mac = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, "http://x/").pathname);
      if (p.endsWith("/")) p += "index.html";
      const f = path.join(REPO, p);
      if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
      fs.createReadStream(f).pipe(res);
    });
    await new Promise((ok) => mac.listen(MAC_PORT, ok));
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });

    const A = await signUpConfirmed("ann.owner@example.com");
    await signUpConfirmed("ben.player@example.com");
    const C = await signUpConfirmed("cy.manager@example.com");

    // a device: its own browser (cookies, storage); other sites answered empty; its requests noted
    async function device(name) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.__writes = 0;
      pg.__name = name;
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("console", (m) => {
        if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(name + ": console " + m.text());
      });
      pg.on("request", (r) => { if (r.method() === "POST" && /\/docs\/write$/.test(r.url())) pg.__writes++; });
      await pg.setRequestInterception(true);
      pg.__hold = null; // (a function deciding what to do with a request - the tests below)
      pg.on("request", (r) => {
        if (r.isInterceptResolutionHandled && r.isInterceptResolutionHandled()) return;
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("http://localhost:" + MAC_PORT) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
        if (pg.__hold && pg.__hold(r)) return;
        r.continue();
      });
      return pg;
    }
    const booted = (pg) => pg.waitForFunction(() => { const l = document.getElementById("cloud-where-local"); return !!(l && l.__wired); }, { timeout: 20000 });
    async function seed(pg, origin, items) {
      await pg.goto(origin + "/manifest.json");
      await pg.evaluate((items) => {
        localStorage.clear();
        Object.keys(items).forEach((k) => localStorage.setItem(k, items[k]));
      }, Object.assign({
        "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, items));
    }
    async function openApp(pg, hash, origin) {
      // (a fresh page every time - the same address with a # would only scroll)
      await pg.goto("about:blank");
      await pg.goto((origin || ORIGIN) + "/index.html" + (hash || ""), { waitUntil: "networkidle2" });
      await booted(pg);
      await sleep(400);
    }
    const login = (pg, email) => pg.evaluate((email, password) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status), email, PASSWORD);
    const cloud = (pg) => pg.evaluate(() => window.PMCCloud.status());
    const record = (pg) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), RECORD);
    const synced = (pg) => until(async () => { const s = await cloud(pg); return s.mode === "online" && s.phase === "synced" && !s.pending && s; }, 25000, 250);
    const localState = (pg) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k)), STATE);
    const closeModals = async (pg) => {
      for (let i = 0; i < 10; i++) {
        const open = await pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); if (o && !o.classList.contains("hidden")) { document.getElementById("btn-confirm-modal-ok").click(); return true; } return false; });
        if (!open) break;
        await sleep(400);
      }
    };
    const panelText = (pg) => pg.evaluate(() => document.getElementById("online-panel-body").innerText);
    async function pickOnline(pg) {
      await pg.evaluate(() => { const r = document.getElementById("cloud-where-online"); r.click(); });
      await sleep(300);
    }
    // ✏️ Fix a score: winner beats loser - a game on record, the winner's race win
    async function fixScore(pg, winner, loser) {
      await pg.evaluate(() => { const q = document.getElementById("quick-settings-panel"); if (q.classList.contains("hidden")) document.getElementById("btn-quick-settings").click(); });
      await pg.click("#btn-board-menu");
      await sleep(250);
      await pg.evaluate(() => document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.fixScore"]').click());
      await sleep(250);
      await pg.evaluate((w) => {
        const li = [...document.querySelectorAll("#fix-score-list .fix-score-row")].find((r) => r.querySelector(".fix-score-name").firstChild.textContent === w);
        li.querySelector(".fix-score-plus").click();
      }, winner);
      await sleep(250);
      await pg.evaluate((l) => [...document.querySelectorAll("#tournament-chooser-overlay .tournament-chooser-btn")].find((b) => b.textContent === l).click(), loser);
      await sleep(250);
      await pg.click("#btn-fix-score-done");
      await sleep(200);
    }
    async function toBoard(pg) {
      await pg.evaluate(() => { if (!document.getElementById("app").classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(300);
    }

    // ==== 🧩 the feature switch ====
    const a1 = await device("A1");
    await seed(a1, ORIGIN, {});
    await openApp(a1, "#settings/features");
    const feat = await a1.evaluate(() => {
      const box = document.getElementById("feature-onlineData");
      const group = box && box.closest("fieldset").querySelector("legend").getAttribute("data-i18n");
      return { box: !!box, checked: box && box.checked, group, words: box && box.parentNode.innerText };
    });
    check("🧩 Features: a ☁️ Online database box in the Data group, ticked in Full", feat.box && feat.checked && feat.group === "features.grpData" && /Online database/.test(feat.words), feat);
    await a1.evaluate(() => document.getElementById("features-preset-basic").click());
    await sleep(300);
    const basic = await a1.evaluate(() => ({ off: document.documentElement.classList.contains("feature-off-onlineData"), ticked: document.getElementById("feature-onlineData").checked }));
    check("...🌱 Basic leaves it off (its panel and menu item hidden)", basic.off && !basic.ticked, basic);
    await a1.evaluate(() => document.getElementById("features-preset-full").click());
    await sleep(300);

    // ==== A's device: real data, an import, a big value, secrets, device settings ====
    const hist = [game(30, "Luc", "Bob"), game(45, "Kim", "Ann"), game(60, "Bob", "Kim")];
    await seed(a1, ORIGIN, Object.assign({
      [STATE]: boardState(["Luc", "Bob", "Kim", "Ann"], hist, { luc: 1, kim: 1, bob: 1 }),
      "poolMasterCounter.contacts.v1": JSON.stringify({ Luc: { email: "luc@example.com" } }),
      "poolMasterCounter.rosters.v1": JSON.stringify([{ id: "r1", name: "Tuesday list", players: ["Luc", "Bob", "Kim", "Ann"] }]),
      "poolMasterCounter.theme.v1": "light",
      "pmc-room-plan": JSON.stringify({ w: 4.2 })
    }, SECRETS));
    await openApp(a1, "");
    // 7 MB of Recover Data copies in IndexedDB (a big value: parts, and more than one upload batch)
    await a1.evaluate(() => {
      const snaps = [];
      // (12 - Recover Data keeps that many - of about 650 KB each)
      for (let i = 0; i < 12; i++) snaps.push({ id: "snap-" + i, type: "stats", ts: new Date(Date.UTC(2026, 9, 1 + i)).toISOString(), label: "Copy " + i, data: { filler: ("snapshot " + i + " ").repeat(56000) } });
      return window.PMCBigStore.set("resetSnapshots", snaps);
    });
    // an imported backup: Ike and Iris, Ike's game log (Restore › Add to what's here)
    const backupFile = path.join(TMP, "imported-backup.json");
    fs.writeFileSync(backupFile, JSON.stringify({
      exportedAt: new Date(Date.now() - 86400000).toISOString(),
      state: { players: [{ id: "ike", name: "Ike Imported", playing: false, balls: 0 }, { id: "iris", name: "Iris Imported", playing: false, balls: 0 }], gameHistory: [], playerWins: {}, teamWins: {}, teamMvpWins: {}, currentGame: { gameType: "8ball", target: 1, mode: "individual" } },
      playerStats: { "Ike Imported": { name: "Ike Imported", sessions: [{ date: "2026-11-01", wins: 1, gamesWon: ["8-Ball"], opponents: ["Iris Imported"], wonTournament: false,
        games: [{ ts: "2026-11-01T20:00:00.000Z", gameType: "8ball", gameLabel: "8-Ball", target: 1, result: "won", winnerNames: ["Ike Imported"], opponentNames: ["Iris Imported"], teammateNames: [], isTeam: false, unit: "rack" }] }] } },
      rosters: [{ id: "r-imp", name: "Imported list", players: ["Ike Imported", "Iris Imported"] }]
    }));
    await openApp(a1, "#settings/backup");
    await a1.click("#btn-restore");
    await sleep(300);
    const [chooser] = await Promise.all([a1.waitForFileChooser({ timeout: 5000 }), a1.click("#btn-bk-pick-file")]);
    await chooser.accept([backupFile]);
    await sleep(700);
    await a1.click("#btn-bk-add");
    await until(async () => { await closeModals(a1); const s = await localState(a1); return s.players.some((p) => p.name === "Ike Imported"); }, 15000, 300);
    await sleep(1500);
    await closeModals(a1);
    await booted(a1);
    const a1Before = await a1.evaluate((k) => ({ players: JSON.parse(localStorage.getItem(k)).players.map((p) => p.name).sort() }), STATE);
    const a1Stats = await a1.evaluate(() => window.PMCBigStore.load("playerStats", null));
    check("A's device before: Luc, Bob, Kim, Ann and the imported Ike and Iris, Ike's game log in IndexedDB", JSON.stringify(a1Before.players) === JSON.stringify(["Ann", "Bob", "Ike Imported", "Iris Imported", "Kim", "Luc"]) && !!(a1Stats && a1Stats["Ike Imported"]), { a1Before, statsKeys: a1Stats && Object.keys(a1Stats) });

    // ==== the panel, signed out: Online, then the sign-in links ====
    await openApp(a1, "#settings/online");
    const out = await a1.evaluate(() => ({ local: document.getElementById("cloud-where-local").checked, onlineOff: document.getElementById("cloud-where-online").disabled, unavailable: !document.getElementById("cloud-unavailable").classList.contains("hidden") }));
    check("#settings/online: ☁️ Where your data lives open, 📱 On this device chosen, Online offered (this site has the accounts API)", out.local && !out.onlineOff && !out.unavailable, out);
    const menuItem = await a1.evaluate(() => {
      document.getElementById("btn-quick-settings").click();
      document.getElementById("btn-board-menu").click();
      const row = document.querySelector('#board-menu-list .board-menu-row[data-menu-key="cloud.menu"]');
      const sec = row && row.closest("[data-menu-section]").dataset.menuSection;
      document.getElementById("btn-board-menu-close") ? document.getElementById("btn-board-menu-close").click() : null;
      return { row: !!row, sec, text: row && row.textContent };
    });
    check("☰ Menu › Data: ☁️ Where your data lives", menuItem.row && menuItem.sec === "menu.secData" && /Where your data lives/.test(menuItem.text), menuItem);
    await openApp(a1, "#settings/online");
    await pickOnline(a1);
    const links = await until(() => a1.evaluate(() => { const a = document.getElementById("cloud-signin-link"), b = document.getElementById("cloud-signup-link"); return a && b && { signin: a.getAttribute("href"), signup: b.getAttribute("href") }; }), 8000);
    check("Online, signed out: Sign in and Create an account, each with ?next= back to /index.html#settings/online", links && links.signin === "/signin?next=" + encodeURIComponent("/index.html#settings/online") && links.signup === "/signup?next=" + encodeURIComponent("/index.html#settings/online"), links);

    // ==== A signs in, creates "Tuesday 8-Ball": the upload cut short by a reload, finished by itself ====
    check("A signs in (the site's own cookie)", (await login(a1, "ann.owner@example.com")) === 200);
    await openApp(a1, "#settings/online");
    await pickOnline(a1);
    const who = await until(() => a1.evaluate(() => { const w = document.getElementById("cloud-who"); return w && w.textContent; }), 8000);
    check("signed in: \"Signed in as ann.owner@example.com\", no sessions yet, the create and join forms", who === "Signed in as ann.owner@example.com" && /No sessions yet/.test(await panelText(a1)) && await a1.evaluate(() => !!document.getElementById("cloud-new-name") && !!document.getElementById("cloud-join-code")), who);
    let writesSeen = 0, held = null;
    a1.__hold = (r) => {
      if (r.method() === "POST" && /\/docs\/write$/.test(r.url())) {
        writesSeen++;
        if (writesSeen === 2) { held = r; return true; } // (the second batch never answers: the tab is closed under it)
      }
      return false;
    };
    await a1.type("#cloud-new-name", "Tuesday 8-Ball");
    await a1.click("#btn-cloud-create");
    await sleep(300);
    const confirmText = await a1.evaluate(() => document.getElementById("confirm-modal-message").textContent);
    check("Create: asked first - everything on this device goes up, A manages it", /Create the session "Tuesday 8-Ball" and upload everything on this device/.test(confirmText), confirmText);
    await a1.click("#btn-confirm-modal-ok");
    await until(() => held, 15000, 100);
    const midway = await record(a1);
    check("...the upload going (its first batch in, the second one on its way): the device's record says \"uploading\"", !!held && midway && midway.mode === "online" && midway.phase === "uploading", midway);
    let spaces = (await A("GET", "/spaces")).body.spaces;
    const spaceId = spaces[0] && spaces[0].id;
    const stateVersionMidway = (await serverDocs(A, spaceId))[STATE];
    a1.__hold = null;
    await a1.reload({ waitUntil: "networkidle2" });
    await booted(a1);
    const doneUp = await synced(a1);
    const recAfter = await record(a1);
    check("after the reload: the upload went on by itself and finished - ☁️ Synced, nothing waiting", !!doneUp && recAfter.phase === "ready" && recAfter.pending.length === 0, { doneUp, recAfter: recAfter && { phase: recAfter.phase, pending: recAfter.pending } });
    let docs = await serverDocs(A, spaceId);
    check("...what had landed before wasn't sent again (the state is still version 1)", stateVersionMidway && stateVersionMidway.version === 1 && docs[STATE].version === 1, { midway: stateVersionMidway && stateVersionMidway.version, now: docs[STATE] && docs[STATE].version });
    spaces = (await A("GET", "/spaces")).body.spaces;
    check("the server: one session \"Tuesday 8-Ball\", A its owner", spaces.length === 1 && spaces[0].name === "Tuesday 8-Ball" && spaces[0].role === "owner", spaces);

    // everything arrived, byte for byte; the big value in parts; no secret; no device setting
    const local = await a1.evaluate(() => { const out = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out[k] = localStorage.getItem(k); } return out; });
    const synced_ = ["poolMasterCounter.state.v2", "poolMasterCounter.rosters.v1", "poolMasterCounter.contacts.v1", "poolMasterCounter.ratings.v1", "poolMasterCounter.playerAdded.v1"];
    const mismatch = synced_.filter((k) => local[k] !== undefined && docs[k] && docs[k].value !== local[k]).concat(synced_.filter((k) => local[k] !== undefined && !docs[k]));
    check("every synced localStorage key on the server, byte for byte (state, lists, contacts, ratings, dates added)", mismatch.length === 0 && synced_.every((k) => local[k] === undefined || docs[k]), { mismatch, have: Object.keys(docs).filter((k) => !/:part:/.test(k)) });
    const bigLocal = await a1.evaluate(() => window.PMCBigStore.load("resetSnapshots", null));
    const bigDoc = docs["idb:pmc-big:resetSnapshots"];
    const parts = Object.keys(docs).filter((k) => /^idb:pmc-big:resetSnapshots:part:/.test(k) && !docs[k].deleted);
    check("the 7 MB big value: a manifest and its parts, joined it's exactly the device's", !!(bigDoc && bigDoc.value.$pmcParts && parts.length === bigDoc.value.$pmcParts.count && parts.length >= 15 && JSON.stringify(docValue(docs, "idb:pmc-big:resetSnapshots")) === JSON.stringify(bigLocal)), { manifest: bigDoc && bigDoc.value, parts: parts.length, localLen: JSON.stringify(bigLocal).length, localIds: bigLocal && bigLocal.map((s) => s.id).join(), serverIds: (docValue(docs, "idb:pmc-big:resetSnapshots") || []).map((s) => s.id).join() });
    const orphans = Object.keys(docs).filter((k) => /:part:/.test(k) && !docs[k].deleted && !k.startsWith("idb:pmc-big:resetSnapshots:part:" + bigDoc.value.$pmcParts.gen + ":"));
    check("...no parts left over from the interrupted try", orphans.length === 0, orphans);
    const srvState = JSON.parse(docs[STATE].value), srvStats = docValue(docs, "idb:pmc-big:playerStats"), srvRosters = JSON.parse(docs["poolMasterCounter.rosters.v1"].value);
    check("the imported data is in the session: Ike and Iris on the roster, Ike's game log, the imported list", srvState.players.some((p) => p.name === "Ike Imported") && !!(srvStats && srvStats["Ike Imported"] && srvStats["Ike Imported"].sessions.length) && srvRosters.some((r) => r.name === "Imported list"), { players: srvState.players.map((p) => p.name), stats: srvStats && Object.keys(srvStats) });
    const allText = JSON.stringify(Object.values(docs).map((d) => [d.key, d.value]));
    const leaked = Object.keys(SECRETS).filter((k) => docs[k]).concat(Object.values(SECRETS).filter((v) => allText.indexOf(v) !== -1 || allText.indexOf(JSON.stringify(v).slice(1, -1)) !== -1).map((v) => "value " + v.slice(0, 12)));
    check("no secret went up: no Anthropic key, Challonge secret or token, Drive key or token (keys or values)", leaked.length === 0 && !Object.keys(docs).some((k) => /api[-_.]?key|secret|token|password|credential/i.test(k)), leaked);
    const deviceOnly = ["poolMasterCounter.theme.v1", "poolMasterCounter.features.v1", "pmc-room-plan", "poolMasterCounter.bigStoreGen.v1", RECORD].filter((k) => docs[k]);
    check("no device setting went up (theme, features, the room plan, the big store's generation, the sync record)", deviceOnly.length === 0, deviceOnly);
    const qs = await a1.evaluate(() => { const b = document.getElementById("btn-cloud-status"); return { shown: !b.classList.contains("hidden"), text: b.textContent }; });
    check("⚙️ Quick settings: \"☁️ Synced\"", qs.shown && /Synced/.test(qs.text), qs);
    const invite = (await A("GET", "/spaces/" + spaceId)).body.space.inviteCode;

    // ==== B: signs in from the panel, asks to join, is approved, switches - his own data never goes up ====
    const b = await device("B");
    await seed(b, ORIGIN, { [STATE]: boardState(["Zed", "Yan"], [game(10, "Zed", "Yan")], { zed: 1 }) });
    await openApp(b, "#settings/online");
    await pickOnline(b);
    await until(() => b.evaluate(() => !!document.getElementById("cloud-signin-link")), 8000);
    await Promise.all([b.waitForNavigation({ waitUntil: "networkidle0" }), b.click("#cloud-signin-link")]);
    await b.type("#email", "ben.player@example.com");
    await b.type("#password", PASSWORD);
    await Promise.all([b.waitForNavigation({ waitUntil: "networkidle2", timeout: 15000 }), b.click("#form button[type=submit]")]);
    await booted(b);
    const back = await until(() => b.evaluate(() => { const w = document.getElementById("cloud-who"); return w && { where: location.pathname + location.hash, who: w.textContent, online: document.getElementById("cloud-where-online").checked }; }), 10000);
    check("B signs in from the panel's link and comes back to /index.html#settings/online, Online still chosen, signed in", back && back.where === "/index.html#settings/online" && back.who === "Signed in as ben.player@example.com" && back.online, back);
    await b.type("#cloud-join-code", invite.toLowerCase().replace(/-/g, " "));
    await b.click("#btn-cloud-join");
    const waiting = await until(async () => /Waiting for approval: Tuesday 8-Ball/.test(await panelText(b)), 8000);
    check("B asks with the invite code (typed any old way): \"⏳ Waiting for approval: Tuesday 8-Ball\"", !!waiting, await panelText(b));
    const req = (await A("GET", "/spaces/" + spaceId)).body.space.requests[0];
    check("A approves B's request through the API", (await A("POST", "/spaces/" + spaceId + "/requests/" + req.id + "/approve", {})).status === 200);
    await openApp(b, "#settings/online");
    await pickOnline(b);
    await until(() => b.evaluate(() => !!document.getElementById("btn-cloud-use-0")), 8000);
    const row = await b.evaluate(() => document.querySelector("#cloud-sessions .cloud-session").innerText);
    check("B's sessions: \"Tuesday 8-Ball\", Player, Use on this device; no Manage link for a player", /Tuesday 8-Ball/.test(row) && /Player/.test(row) && /Use on this device/.test(row) && await b.evaluate(() => !document.getElementById("cloud-manage-link")), row);
    await b.click("#btn-cloud-use-0");
    await sleep(300);
    const offer = await b.evaluate(() => { const o = document.getElementById("tournament-chooser-overlay"); return o && { title: o.querySelector(".confirm-modal-message").textContent, buttons: [...o.querySelectorAll("button")].map((x) => x.textContent) }; });
    check("Use on this device: replaces this device's data, nothing added - a backup file first offered", offer && /replaces what's on this device/.test(offer.title) && offer.buttons.join("|") === "💾 Save a backup, then switch|Switch without a backup|Cancel", offer);
    await Promise.all([b.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }), b.click("#btn-cloud-backup-then-use")]);
    await booted(b);
    await sleep(800);
    const bNow = await b.evaluate((k) => ({ players: JSON.parse(localStorage.getItem(k)).players.map((p) => p.name).sort(), lastBackup: JSON.parse(localStorage.getItem("poolMasterCounter.lastBackup.v1") || "null"), lineShown: !document.getElementById("cloud-view-only-line").classList.contains("hidden"), line: document.getElementById("cloud-view-only-line").textContent, viewOnly: document.body.classList.contains("cloud-view-only") }), STATE);
    check("...a backup of B's own data saved first, then the session's data on B's device (no Zed or Yan)", !!(bNow.lastBackup && bNow.lastBackup.where) && JSON.stringify(bNow.players) === JSON.stringify(["Ann", "Bob", "Ike Imported", "Iris Imported", "Kim", "Luc"]), bNow);
    const bBig = await b.evaluate(() => window.PMCBigStore.load("resetSnapshots", null));
    check("...the big value too (from its parts)", JSON.stringify(bBig) === JSON.stringify(bigLocal), { len: bBig && bBig.length });
    docs = await serverDocs(A, spaceId);
    check("...and nothing of B's went into the session (no Zed anywhere)", JSON.stringify(Object.values(docs).map((d) => d.value)).indexOf("Zed") === -1);
    check("B, a player: \"👀 You can view this session; only its managers can change it.\" on the board", bNow.lineShown && bNow.viewOnly && /only its managers can change it/.test(bNow.line), bNow);

    // ==== A scores on device 1; B sees it after a poll ====
    await toBoard(a1);
    await toBoard(b);
    const lucCard = (pg) => pg.evaluate(() => { const p = [...document.querySelectorAll("#scoreboard .player-panel")].find((x) => /Luc/.test(x.querySelector(".player-name").textContent)); return p ? p.innerText.replace(/\s+/g, " ") : ""; });
    const bCard0 = await lucCard(b), bLoads0 = await b.evaluate(() => performance.getEntriesByType("navigation").length + ":" + performance.timeOrigin);
    const s0 = await serverState(A, spaceId);
    await fixScore(a1, "Luc", "Bob");
    await synced(a1);
    const s1 = await serverState(A, spaceId);
    check("A scores on device 1 (✏️ Luc beats Bob): the game and Luc's race win on the server in seconds", s1.gameHistory.length === s0.gameHistory.length + 1 && s1.gameHistory[0].winnerNames[0] === "Luc" && wins(s1, "Luc") === wins(s0, "Luc") + 1, { before: s0.playerWins, after: s1.playerWins });
    const tsNew = s1.gameHistory[0].ts;
    const bSaw = await until(() => b.evaluate((k, ts) => JSON.parse(localStorage.getItem(k)).gameHistory.some((g) => g.ts === ts), STATE, tsNew), 20000, 300);
    const bCard1 = await until(async () => { const t = await lucCard(b); return t !== bCard0 && t; }, 5000, 200);
    const bLoads1 = await b.evaluate(() => performance.getEntriesByType("navigation").length + ":" + performance.timeOrigin);
    check("B sees it after a poll, without a reload: stored, and Luc's card drawn again with his new win", !!bSaw && !!bCard1 && bLoads1 === bLoads0, { bCard0, bCard1 });

    // ==== B can't score ====
    const bButtons = await b.evaluate(() => { const all = [...document.querySelectorAll("#scoreboard button.btn-ball")]; return { n: all.length, enabled: all.filter((x) => !x.disabled).length }; });
    const bMenu = await b.evaluate(() => {
      document.getElementById("btn-quick-settings").click();
      const hidden = ["btn-board-new-game", "btn-board-fix-score", "btn-board-undo"].every((id) => getComputedStyle(document.getElementById(id)).display === "none");
      document.getElementById("btn-board-menu").click();
      const fix = !!document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.fixScore"]');
      const ng = !!document.querySelector('#board-menu-list .board-menu-row[data-menu-key="menu.newGame"]');
      const close = document.getElementById("btn-board-menu-close");
      if (close) close.click();
      return { hidden, fix, ng };
    });
    check("B can't score: every score button off, ⚙️ New game / Fix a score / Undo gone, no ✏️ Fix a score or ▶️ New game in ☰ Menu", bButtons.n > 0 && bButtons.enabled === 0 && bMenu.hidden && !bMenu.fix && !bMenu.ng, { bButtons, bMenu });
    await sleep(300);
    const bBefore = await b.evaluate((k) => localStorage.getItem(k), STATE);
    const forced = await b.evaluate(() => {
      const plus = document.querySelector("#scoreboard button.btn-ball.plus") || document.querySelector("#scoreboard button.btn-ball");
      plus.disabled = false;
      plus.click();
      return true;
    });
    await sleep(400);
    const toast = await b.evaluate(() => [document.getElementById("win-toast"), document.getElementById("page-toast")].filter(Boolean).map((t) => t.classList.contains("hidden") ? "" : t.textContent).join(""));
    const direct = await b.evaluate((k) => { localStorage.setItem(k, JSON.stringify({ players: [] })); return localStorage.getItem(k); }, STATE);
    await sleep(2500);
    const bAfter = await b.evaluate((k) => localStorage.getItem(k), STATE);
    check("...a forced tap: \"👀 You can view this session; only its managers can change it.\", nothing changed", forced && /only its managers can change it/.test(toast) && bAfter === bBefore, { toast });
    check("...a save straight into storage refused (the session's copy stays)", direct === bBefore && bAfter === bBefore);
    check("...and B's device never wrote to the server", b.__writes === 0, b.__writes);
    const bl0 = (await b.evaluate(() => window.PMCCloud._stats())).blocked;
    await sleep(4000);
    const bl1 = (await b.evaluate(() => window.PMCCloud._stats())).blocked;
    check("...left alone, B refuses nothing more (no refuse-and-redraw loop)", bl1 === bl0, { bl0, bl1 });
    await openApp(b, "#settings/online");
    await until(() => b.evaluate(() => !!document.getElementById("btn-cloud-ask-manager-0")), 8000);
    await b.click("#btn-cloud-ask-manager-0");
    const askedMgr = await until(async () => /Waiting to be made a manager: Tuesday 8-Ball/.test(await panelText(b)), 8000);
    const mreq = (await A("GET", "/spaces/" + spaceId)).body.space.requests.find((r) => r.kind === "manager");
    check("B asks to be a manager from the panel: \"⏳ Waiting to be made a manager\", for A (the owner) to answer", !!askedMgr && !!mreq && mreq.user.email === "ben.player@example.com" && mreq.canDecide === true && await b.evaluate(() => !document.getElementById("btn-cloud-ask-manager-0")), { mreq });

    // ==== C, a manager: joins, A makes C a manager, C switches ====
    const c = await device("C");
    await seed(c, ORIGIN, {});
    await openApp(c, "#settings/online");
    check("C signs in", (await login(c, "cy.manager@example.com")) === 200);
    await openApp(c, "#settings/online");
    await pickOnline(c);
    await until(() => c.evaluate(() => !!document.getElementById("cloud-join-code")), 8000);
    await c.type("#cloud-join-code", invite);
    await c.click("#btn-cloud-join");
    await until(async () => /Waiting for approval/.test(await panelText(c)), 8000);
    const reqC = (await A("GET", "/spaces/" + spaceId)).body.space.requests.find((r) => r.user.email === "cy.manager@example.com");
    await A("POST", "/spaces/" + spaceId + "/requests/" + reqC.id + "/approve", {});
    const cUser = (await A("GET", "/spaces/" + spaceId)).body.space.members.find((m) => m.email === "cy.manager@example.com");
    check("A approves C, then makes C a manager (API)", (await A("POST", "/spaces/" + spaceId + "/members/" + cUser.userId + "/role", { role: "manager" })).status === 200);
    await openApp(c, "#settings/online");
    await pickOnline(c);
    await until(() => c.evaluate(() => !!document.getElementById("btn-cloud-use-0")), 8000);
    await c.click("#btn-cloud-use-0");
    await sleep(300);
    await Promise.all([c.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }), c.click("#btn-cloud-use-no-backup")]);
    await booted(c);
    await synced(c);
    const cNow = await c.evaluate(() => ({ viewOnly: document.body.classList.contains("cloud-view-only"), role: window.PMCCloud.status().space.role }));
    check("C, a manager, works from the session and can score (no view-only line)", !cNow.viewOnly && cNow.role === "manager", cNow);

    // ==== two managers at once: the 409 path (C's pull didn't see A's game) ====
    await toBoard(c);
    const t0 = await serverState(A, spaceId);
    await fixScore(a1, "Kim", "Ann");
    await synced(a1);
    // (C's next look at the changes says nothing new - as if it read them just before A's game landed)
    c.__hold = (r) => {
      if (r.method() === "GET" && /\/docs\/changes\?/.test(r.url()) && /values=1/.test(r.url())) {
        const since = Number(new URL(r.url()).searchParams.get("since")) || 0;
        r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ seq: since, next: since, more: false, resync: false, docs: [] }) });
        return true;
      }
      return false;
    };
    const st0 = await c.evaluate(() => window.PMCCloud._stats());
    await fixScore(c, "Bob", "Luc");
    const after409 = await until(async () => { const s = await c.evaluate(() => window.PMCCloud._stats()); return s.pushConflicts > st0.pushConflicts && s; }, 20000, 250);
    await synced(c);
    c.__hold = null;
    const t1 = await serverState(A, spaceId);
    const newGames = t1.gameHistory.slice(0, 2).map((g) => g.winnerNames[0] + ">" + g.opponentNames[0]).sort();
    check("two managers at once (A: Kim beats Ann; C, not having seen it: Bob beats Luc): C's write refused (409), merged, sent again", !!after409, { st0, after409 });
    check("...both games kept on the server, the race's wins added up (Kim +1, Bob +1), games played +2", t1.gameHistory.length === t0.gameHistory.length + 2 && JSON.stringify(newGames) === JSON.stringify(["Bob>Luc", "Kim>Ann"]) &&
      wins(t1, "Kim") === wins(t0, "Kim") + 1 && wins(t1, "Bob") === wins(t0, "Bob") + 1 && t1.gamesPlayedCount === t0.gamesPlayedCount + 2,
      { newGames, before: t0.playerWins, after: t1.playerWins, played: [t0.gamesPlayedCount, t1.gamesPlayedCount] });
    const aGot = await until(() => a1.evaluate((k, n) => JSON.parse(localStorage.getItem(k)).gameHistory.length === n, STATE, t1.gameHistory.length), 20000, 300);
    check("...and A's device takes in C's game too", !!aGot);

    // ==== offline, then online: the queue kept, then pushed; the pull path of a conflict ====
    await c.setOfflineMode(true);
    await fixScore(c, "Ann", "Kim");
    const offline = await until(async () => { const s = await cloud(c); return s.phase === "offline" && s; }, 15000, 250);
    const offRec = await record(c);
    check("C offline scores: ⚠️ Offline, the change waiting in the device's record (the queue)", !!offline && offRec.pending.indexOf(STATE) !== -1 && /Offline/.test(await c.evaluate(() => document.getElementById("cloud-status-label").textContent)), { offline, pending: offRec && offRec.pending });
    const u0 = await serverState(A, spaceId);
    await fixScore(a1, "Luc", "Kim");
    await synced(a1);
    const m0 = await c.evaluate(() => window.PMCCloud._stats());
    await c.setOfflineMode(false);
    await c.evaluate(() => window.dispatchEvent(new Event("online")));
    const merged = await until(async () => { const s = await c.evaluate(() => window.PMCCloud._stats()); return s.merges > m0.merges && s; }, 20000, 250);
    await synced(c);
    const u1 = await serverState(A, spaceId);
    const both = u1.gameHistory.slice(0, 2).map((g) => g.winnerNames[0] + ">" + g.opponentNames[0]).sort();
    check("back online: C pulls A's game first (merged with its own), then pushes the queue - both games on the server", !!merged && u1.gameHistory.length === u0.gameHistory.length + 2 && JSON.stringify(both) === JSON.stringify(["Ann>Kim", "Luc>Kim"]) && wins(u1, "Ann") === wins(u0, "Ann") + 1 && wins(u1, "Luc") === wins(u0, "Luc") + 1, { both, before: u0.playerWins, after: u1.playerWins });
    check("...nothing waiting any more", (await record(c)).pending.length === 0);
    check("...no copy kept for games (they merge)", (await c.evaluate(() => window.PMCCloud.keptList())).length === 0);

    // ==== the same note changed on both: the session's kept, C's copy kept on C ====
    const today = await c.evaluate(() => { const d = new Date(Date.now() - 5 * 3600000); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); });
    const setNote = (pg, text) => pg.evaluate((text) => {
      if (document.getElementById("app").classList.contains("focus-mode")) document.getElementById("btn-toggle-focus").click();
      const t = document.getElementById("day-notes-textarea");
      t.value = text;
      t.dispatchEvent(new Event("input", { bubbles: true }));
    }, text);
    await c.setOfflineMode(true);
    await setNote(c, "C's note: table 2 wobbles");
    await sleep(900);
    await setNote(a1, "A's note: league night");
    await sleep(900);
    await a1.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); window.PMCCloud.syncNow(); });
    await synced(a1);
    const notesA = JSON.parse((await serverDocs(A, spaceId))[NOTES].value);
    await c.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); });
    await c.setOfflineMode(false);
    await c.evaluate(() => window.dispatchEvent(new Event("online")));
    const kept = await until(async () => { const k = await c.evaluate(() => window.PMCCloud.keptList()); return k.length && k; }, 20000, 300);
    await synced(c);
    const cNotes = await c.evaluate((k) => JSON.parse(localStorage.getItem(k)), NOTES);
    const noteKeys = Object.keys(notesA);
    check("a note changed on both (A online, C offline): the session's note kept on both devices", noteKeys.length > 0 && Object.values(notesA).some((v) => /A's note/.test(JSON.stringify(v))) && /A's note/.test(JSON.stringify(cNotes)) && !/C's note/.test(JSON.stringify(cNotes)), { notesA, cNotes, today });
    const cStatus = await c.evaluate(() => document.getElementById("cloud-status-label").textContent);
    check("...C's copy kept on C, said in the status (⚠️ Changed on two devices)", !!kept && kept.length === 1 && kept[0].key === NOTES && /Changed on two devices/.test(cStatus), { kept, cStatus });
    await openApp(c, "#settings/online");
    await until(() => c.evaluate(() => !!document.getElementById("btn-cloud-kept-download-0")), 8000);
    const keptUi = await c.evaluate(() => document.getElementById("cloud-kept-box").innerText);
    const dl = path.join(TMP, "downloads-c");
    fs.mkdirSync(dl, { recursive: true });
    const cdp = await c.createCDPSession();
    await cdp.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dl });
    await c.click("#btn-cloud-kept-download-0");
    const file = await until(() => { const f = fs.readdirSync(dl).filter((x) => /kept-copy.*\.json$/.test(x)); return f.length && f[0]; }, 10000, 200);
    let keptFile = null;
    try { keptFile = JSON.parse(fs.readFileSync(path.join(dl, file), "utf8")); } catch (e) {}
    check("☁️ lists the kept copy, and downloads it as a backup with C's note in it (Restore › Add brings it back)", /Copies kept after a conflict/.test(keptUi) && !!(keptFile && keptFile.state && keptFile.dayNotes && /C's note/.test(JSON.stringify(keptFile.dayNotes)) && keptFile.keptFromConflict), { keptUi, file, keys: keptFile && Object.keys(keptFile) });
    const statusAfterSeen = await c.evaluate(() => document.getElementById("cloud-status-label").textContent);
    check("...seen there: the status back to ☁️ Synced", /Synced/.test(statusAfterSeen), statusAfterSeen);

    // ==== back to 📱 On this device: the syncing stops ====
    await c.evaluate(() => document.getElementById("cloud-where-local").click());
    await sleep(300);
    const localAsk = await c.evaluate(() => document.getElementById("confirm-modal-message").textContent);
    await c.click("#btn-confirm-modal-ok");
    await sleep(500);
    const cLocal = await c.evaluate(() => ({ s: window.PMCCloud.status(), hidden: document.getElementById("btn-cloud-status").classList.contains("hidden"), leave: !!document.querySelector("#cloud-sessions .cloud-leave-btn") }));
    check("📱 On this device: asked first (everything stays here, the session stays online), then no ☁️ status, Leave offered to a manager", /Everything stays on this device, and the session stays online/.test(localAsk) && cLocal.s.mode === "local" && cLocal.hidden, { localAsk, cLocal });
    const v0 = (await serverDocs(A, spaceId))[STATE].version, w0 = c.__writes;
    await toBoard(c);
    await fixScore(c, "Kim", "Luc");
    await sleep(5000);
    const v1 = (await serverDocs(A, spaceId))[STATE].version;
    check("...a score on C afterwards stays on C: nothing written to the server", v1 === v0 && c.__writes === w0, { v0, v1, writes: [w0, c.__writes] });

    // ==== the Mac app: no accounts API ====
    const m = await device("Mac");
    await seed(m, "http://localhost:" + MAC_PORT, {});
    await openApp(m, "#settings/online", "http://localhost:" + MAC_PORT);
    const macPanel = await until(() => m.evaluate(() => {
      const note = document.getElementById("cloud-unavailable");
      return !note.classList.contains("hidden") && { disabled: document.getElementById("cloud-where-online").disabled, note: note.textContent, local: document.getElementById("cloud-where-local").checked };
    }), 8000);
    check("the Mac app (no accounts API): Online disabled, \"Online needs poolmastercounter.com\", On this device stays", macPanel && macPanel.disabled && /needs poolmastercounter\.com/.test(macPanel.note) && macPanel.local, macPanel);

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.log("FAIL the probe stopped: " + (e && e.stack || e));
    fails++;
  } finally {
    for (const ctx of contexts) { try { await ctx.close(); } catch (e) {} }
    if (browser) await browser.close();
    if (mac) mac.close();
    await stopBackend();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
