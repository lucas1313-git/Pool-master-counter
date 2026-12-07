// 🗄️ The online database, end to end against the REAL accounts backend (2026-12-06, the owner: "in the full
// version, I would like the option to be using the DB or the local (default) ... all local data should be in
// the db"). This probe starts the backend's Node server itself (as tests/probe_accounts_e2e.js does: port 4913
// or E2E_PORT, development mode, an in-memory database), makes two confirmed accounts through its API and the
// dev outbox, and drives the scoreboard in two browsers ("devices"):
// - device A (Ann, players Kim and Jo): 🗄️ Online database - 📱 This device picked; ☁️ An online session
//   signed out: "Sign in"; signed in: a new session named - it starts from this device's data: the session
//   holds the board's state and the players' stats, never this device's settings (the theme), never a token;
// - a rack scored on A is saved online by itself (the document's version moves on);
// - device B (Bo, a player of the session - joined with the code, approved by Ann - its own player Zed): the
//   session picked - only "use the session's data here" offered; the page reloads showing Kim and Jo, read-only
//   ("👀 … read-only"); a + tapped on B changes nothing online;
// - a rack scored on A shows on B by itself (B reloads);
// - B, 📱 This device: its own player Zed is back; the session untouched;
// - Bo made a manager: B takes the session again, scores - A shows it by itself;
// - A and B change the same thing while B is offline: the session's version wins on B, and B says so;
// - a reset on A (all its data gone at once) isn't sent on: "This device was reset", Take the session's data
//   again puts it back; the session never lost anything;
// - no page errors.
// usage: node tests/probe_online_db.js [screenshot dir]   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.E2E_PORT) || 4913; // (this project's ports: 4900-4949)
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const OUT = process.argv[2];
const PASS = "correct horse battery staple";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the backend ----
let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", ":memory:", "--static", REPO], { cwd: ACCOUNTS, env, stdio: ["ignore", "pipe", "pipe"] });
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
// the API from Node, as one user (its cookie kept)
function client() {
  let cookie = "";
  return async function call(method, p, body) {
    const headers = { Origin: ORIGIN };
    if (cookie) headers.cookie = cookie;
    if (method !== "GET") headers["content-type"] = "application/json";
    const r = await fetch(API + p, { method, headers, body: method === "GET" ? undefined : JSON.stringify(body || {}) });
    const set = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) {}
    return { status: r.status, data };
  };
}
// a confirmed account (sign-up, the outbox's link, its code used)
async function account(email, name) {
  const call = client();
  await call("POST", "/signup", { email, password: PASS, name });
  const box = await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json();
  const token = new URL(box.messages[0].link).searchParams.get("token");
  await call("POST", "/email/verify", { token });
  const login = await call("POST", "/login", { email, password: PASS });
  if (login.status !== 200) throw new Error("couldn't sign " + email + " in: " + JSON.stringify(login));
  return call;
}

function board(names) {
  return JSON.stringify({
    players: names.map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
  });
}

(async () => {
  await startBackend();
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 820 } });
  const errors = [];
  try {
    const ann = await account("ann.db@example.com", "Ann"), bo = await account("bo.db@example.com", "Bo");
    // a device: its own browser profile, a board with these players, nobody signed in yet
    async function device(names, label) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(label + ": " + e.message));
      await page.goto(ORIGIN + "/manifest.json");
      await page.evaluate((state) => {
        localStorage.clear();
        ["onboardingSeen", "boardTipsSeen", "homeScreenTipSeen", "migratedFromRepo"].forEach((k) => localStorage.setItem("poolMasterCounter." + k + ".v1", "1"));
        localStorage.setItem("poolMasterCounter.state.v2", state);
        localStorage.setItem("poolMasterCounter.theme.v1", "ocean-blue");
        localStorage.setItem("poolMasterCounter.challongeToken.v2", "a-secret-token");
      }, board(names));
      await page.goto(ORIGIN + "/index.html", { waitUntil: "networkidle2" });
      await sleep(600);
      return page;
    }
    const signIn = (page, email) => page.evaluate((email, pass) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email, password: pass }) }).then((r) => r.status), email, PASS);
    const openPanel = async (page) => {
      await page.evaluate(() => { if (document.getElementById("app").classList.contains("focus-mode")) document.getElementById("btn-toggle-focus").click(); if (document.getElementById("online-db-panel").classList.contains("collapsed")) document.getElementById("btn-toggle-online-db-panel").click(); });
      await sleep(300);
    };
    const panel = (page) => page.evaluate(() => {
      const shown = (id) => { const el = document.getElementById(id); return !!el && !el.classList.contains("hidden") && !!el.offsetParent; };
      const text = (id) => (document.getElementById(id) || {}).textContent || "";
      return {
        controls: shown("db-controls"), mode: (document.querySelector('input[name="db-mode"]:checked') || {}).value,
        signedOut: shown("db-signed-out"), signedIn: shown("db-signed-in"), who: text("db-who"),
        spaces: [...document.querySelectorAll("#db-space option")].map((o) => o.textContent), newRow: shown("db-new-row"),
        download: shown("db-how-download-row"), upload: shown("db-how-upload-row"), on: shown("db-on"),
        line: text("db-session-line"), status: text("db-status"), summary: text("online-db-panel-summary"), error: text("db-pick-error"),
        badge: shown("online-readonly-badge") ? text("online-readonly-badge") : "", resetKeep: shown("btn-db-reset-keep"), resetDrop: shown("btn-db-reset-drop"),
        sync: window.PMCSpaceSync.state()
      };
    });
    const names = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel .player-name")].map((n) => n.textContent.replace(/\d.*$/, "").trim()));
    const wins = (page) => page.evaluate(() => { const s = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")); const out = {}; s.players.forEach((p) => { out[p.name] = (s.playerWins || {})[p.id] || 0; }); return out; });
    const rack = async (page, name) => {
      await page.evaluate((name) => [...document.querySelectorAll("#scoreboard .btn-ball.plus")].find((b) => b.getAttribute("aria-label").endsWith(" for " + name)).click(), name);
      await sleep(900);
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(200);
    };
    const until = async (fn, ms) => { const end = Date.now() + (ms || 15000); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() > end) return null; await sleep(250); } };
    const pickOnline = async (page) => {
      await page.evaluate(() => document.querySelector('input[name="db-mode"][value="space"]').click());
      await sleep(900);
    };
    // the wins by name in the session's own copy of the board (the app gives its players ids of its own)
    const online = async (call, id) => {
      const doc = (await docs(call, id))["poolMasterCounter.state.v2"];
      const st = JSON.parse(doc.value), out = { version: doc.version };
      st.players.forEach((pl) => { out[pl.name] = (st.playerWins || {})[pl.id] || 0; });
      return out;
    };
    // the session's documents, as the server has them
    const docs = async (call, id) => {
      const r = await call("GET", "/spaces/" + id + "/docs/changes?since=0&limit=500");
      const out = {};
      (r.data.docs || []).forEach((d) => { out[d.key] = d; });
      return out;
    };

    // ---- device A: local to begin, then a new session from its data ----
    const A = await device(["Kim", "Jo"], "A");
    await openPanel(A);
    let p = await until(async () => { const x = await panel(A); return x.controls ? x : null; });
    check("A: 🗄️ Online database - the backend is here: 📱 This device picked, \"Everything is kept on this device.\"", !!p && p.mode === "local" && /kept on this device/.test(p.summary) && p.sync.mode === "local", p);
    await pickOnline(A);
    p = await panel(A);
    check("...☁️ An online session, signed out: \"Sign in to use an online session.\" (nothing else to pick)", p.signedOut && !p.signedIn, p);
    await signIn(A, "ann.db@example.com");
    await A.evaluate(() => document.querySelector('input[name="db-mode"][value="local"]').click());
    await pickOnline(A);
    p = await panel(A);
    check("...signed in as Ann, no session yet: ➕ A new session… with its name to give - it starts from this device's data", p.signedIn && /ann\.db@example\.com/.test(p.who) && p.spaces.length === 1 && /new session/i.test(p.spaces[0]) && p.newRow && !p.download && p.upload, p);
    await A.click("#btn-db-start");
    await sleep(300);
    const noName = (await panel(A)).error;
    await A.type("#db-new-name", "Tuesday 8-Ball at Joe's");
    await A.click("#btn-db-start");
    p = await until(async () => { const x = await panel(A); return x.on && x.sync.status === "ok" ? x : null; }, 20000);
    if (OUT) await A.screenshot({ path: path.join(OUT, "online_db_on.png") });
    check("...no name: \"Give the session a name.\"; named: the session in use - \"Tuesday 8-Ball at Joe's - you are the owner\", saved online", /Give the session a name/.test(noName) && !!p && /Tuesday 8-Ball at Joe's/.test(p.line) && /owner/.test(p.line) && /Saved online/.test(p.status) && p.sync.mode === "space", { noName, p });
    const spaces = (await ann("GET", "/spaces")).data.spaces;
    const id = spaces[0].id;
    let d = await docs(ann, id);
    const state0 = d["poolMasterCounter.state.v2"];
    check("the session holds the board (Kim and Jo) and the stats - not this device's theme, not a token", !!state0 && /"Kim"/.test(state0.value) && /"Jo"/.test(state0.value) && !d["poolMasterCounter.theme.v1"] && !Object.keys(d).some((k) => /token|theme|features/i.test(k)), Object.keys(d));

    // ---- a rack on A is saved by itself ----
    await rack(A, "Kim");
    const saved = await until(async () => { const x = await online(ann, id); return x.version > state0.version && x.Kim === 1 ? x : null; }, 12000);
    check("a rack for Kim on A: saved online by itself (the board's document moved on, Kim 1)", !!saved, await online(ann, id));

    // ---- device B: a player of the session ----
    const code = (await ann("GET", "/spaces/" + id)).data.space.inviteCode;
    const asked = await bo("POST", "/spaces/join", { inviteCode: code });
    const okd = await ann("POST", "/spaces/" + id + "/requests/" + asked.data.request.id + "/approve", {});
    const B = await device(["Zed"], "B");
    await signIn(B, "bo.db@example.com");
    await openPanel(B);
    await until(async () => (await panel(B)).controls);
    await pickOnline(B);
    p = await panel(B);
    check("B (Bo, joined with the code and approved - a player): the session to pick, only \"Use the session's data here\"", asked.status === 202 && okd.status === 200 && p.spaces.length === 2 && /Tuesday 8-Ball at Joe's/.test(p.spaces[0]) && /read-only/.test(p.spaces[0]) && p.download && !p.upload && !p.newRow, { asked: asked.status, okd: okd.status, p });
    await Promise.all([B.waitForNavigation({ waitUntil: "networkidle2", timeout: 20000 }).catch(() => {}), B.click("#btn-db-start")]);
    await sleep(900);
    const bNames = await names(B), bWins = await wins(B);
    await openPanel(B);
    p = await panel(B);
    if (OUT) await B.screenshot({ path: path.join(OUT, "online_db_player.png") });
    check("...picked: B reloads showing the session's Kim and Jo (Kim 1) - read-only (\"👀 Tuesday 8-Ball at Joe's · read-only\"), its own theme kept", bNames.join() === "Kim,Jo" && bWins.Kim === 1 && /read-only/.test(p.badge) && /Tuesday 8-Ball at Joe's/.test(p.badge) && p.sync.role === "player" && (await B.evaluate(() => localStorage.getItem("poolMasterCounter.theme.v1"))) === "ocean-blue", { bNames, bWins, p });
    const before = (await docs(ann, id))["poolMasterCounter.state.v2"].version;
    await rack(B, "Jo");
    await sleep(3500);
    check("...a + tapped on B (read-only): nothing changes online", (await docs(ann, id))["poolMasterCounter.state.v2"].version === before);

    // ---- A scores: B shows it by itself ----
    await rack(A, "Kim");
    const seen = await until(async () => { const w = await wins(B); return w.Kim === 2 && w.Jo === 0 ? w : null; }, 25000);
    check("a second rack for Kim on A: B shows Kim 2 by itself (and its own tapped rack for Jo is gone - the session's version)", !!seen && (await names(B)).join() === "Kim,Jo", await wins(B));

    // ---- B back to its own data ----
    await openPanel(B);
    await B.evaluate(() => document.querySelector('input[name="db-mode"][value="local"]').click());
    await sleep(400);
    await Promise.all([B.waitForNavigation({ waitUntil: "networkidle2", timeout: 20000 }).catch(() => {}), B.evaluate(() => document.getElementById("btn-confirm-modal-ok").click())]);
    await sleep(900);
    const own = await names(B);
    check("B, 📱 This device: its own player Zed is back; the session still holds Kim 2", own.join() === "Zed" && (await B.evaluate(() => window.PMCSpaceSync.state().mode)) === "local" && (await online(ann, id)).Kim === 2, own);

    // ---- Bo a manager: B scores, A shows it ----
    const boId = (await bo("GET", "/me")).data.user.id;
    const made = await ann("POST", "/spaces/" + id + "/members/" + boId + "/role", { role: "manager" });
    await openPanel(B);
    await pickOnline(B);
    await Promise.all([B.waitForNavigation({ waitUntil: "networkidle2", timeout: 20000 }).catch(() => {}), B.click("#btn-db-start")]);
    await sleep(1200);
    await rack(B, "Jo");
    const onA = await until(async () => { const w = await wins(A); return w.Jo === 1 && w.Kim === 2 ? w : null; }, 25000);
    check("Bo made a manager: B takes the session again and scores a rack for Jo - A shows Jo 1 by itself", made.status === 200 && !!onA, { made: made.status, a: await wins(A), b: await wins(B) });

    // ---- the same thing changed on both: the session's version wins on B, and B says so ----
    const bLoads = [];
    B.on("load", async () => { const at = Date.now(); await sleep(700); try { bLoads.push({ at, banner: await B.evaluate(() => (document.getElementById("win-banner") || {}).textContent || ""), hidden: await B.evaluate(() => document.getElementById("win-banner").classList.contains("hidden")) }); } catch (e) { bLoads.push({ at, err: String(e).slice(0, 60) }); } });
    await B.setOfflineMode(true);
    await rack(B, "Jo");
    await rack(A, "Kim");
    await until(async () => (await online(ann, id)).Kim === 3, 12000);
    await B.setOfflineMode(false);
    const settled = await until(async () => { const w = await wins(B); return w.Kim === 3 && w.Jo === 1 ? w : null; }, 30000);
    const said = await B.evaluate(() => (document.getElementById("win-banner") || {}).textContent || "");
    await sleep(1500);
    check("B offline scores for Jo while A scores for Kim: back online, B shows the session's Kim 3 - Jo 1 and says someone else changed the same thing", !!settled && bLoads.some((l) => /Someone else changed the same thing/.test(l.banner || "")), { b: await wins(B), said, bLoads });

    // ---- a reset on A isn't sent on by itself ----
    const held = Object.values(await docs(ann, id)).filter((x) => !x.deleted).length;
    await A.evaluate(() => { Object.keys(localStorage).filter((k) => /^poolMasterCounter\./.test(k) && !/onboardingSeen|boardTipsSeen|homeScreenTipSeen|migratedFromRepo/.test(k)).forEach((k) => localStorage.removeItem(k)); });
    await openPanel(A);
    p = await until(async () => { const x = await panel(A); return x.sync.status === "reset" ? x : null; }, 12000);
    const live = Object.values(await docs(ann, id)).filter((x) => !x.deleted).length;
    check("A's data all removed at once: not sent on - \"This device was reset\", Reset the session too / Take the session's data again; the session lost nothing", !!p && /This device was reset/.test(p.status) && p.resetKeep && p.resetDrop && live === held && held >= 2, { p, live, held });
    await Promise.all([A.waitForNavigation({ waitUntil: "networkidle2", timeout: 20000 }).catch(() => {}), A.click("#btn-db-reset-drop")]);
    await sleep(900);
    check("...Take the session's data again: A shows Kim 3 - Jo 1 again", JSON.stringify(await wins(A)) === JSON.stringify({ Kim: 3, Jo: 1 }), await wins(A));

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    await stopBackend();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch(async (e) => { console.log("FAIL crashed: " + (e && e.stack)); await stopBackend(); process.exit(1); });
