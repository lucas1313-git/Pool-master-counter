// 🔤 Look-alike names refused, near ones asked about (2026-12-09, the signed-in night test: "Zое" - a Cyrillic о and е -
// sat next to "Zoe" at #3 on the Leaderboard and searching "Zo" didn't find it; "BigEd" went on next to "Big Ed" without
// a question - the owner's A8), against a real accounts backend (src/node/cli.ts, its own SQLite, emails to its dev
// outbox; port 5920 or LOOKALIKES_PORT - this probe's ports: 5920-5939):
// - the server: "Zое" next to Zoe - 409 name_lookalike, "Zое looks like Zoe"; "Jоe" (a Cyrillic о) - 400 mixed_scripts;
// - /manage › ➕ Add a player: "Zое" - "That name looks just like Zoe, already on the Club's roster: …" under the name;
//   "Jоe" - "A word in that name mixes alphabets …"; "BigEd" - "Did you mean Big Ed?" [Use Big Ed] [No, add “BigEd”]:
//   Use - "Big Ed is on this roster already.", no BigEd; "Marc Andre" next to Marc-André - No, add: a new player;
// - /admin: the Club's row - "🚩 Look-alike player names tried 4 times (look-alikes 2, mixed alphabets 2): Manny Manager
//   (2), Olive Owner (2)";
// - 👥 Every player (a super manager's /manage): "Zo" finds Zoe and an old "Zое" row put straight into the database;
// - the board (index.html from the same server, its localStorage seeded): ▶️ New game "BigEd" v Ana - "Did you mean Big
//   Ed?" - Use: Big Ed v Ana, nobody new; 👥 Players › Add "Zое" next to Zoe - refused in words, the box emptied; "Marc
//   Andre" next to Marc-André - asked, No, add: Marc Andre on the list;
// - no page errors.
// usage: node tests/probe_name_lookalikes.js [screenshot dir]   (needs `cd accounts && npm ci` once). Never 4173/4174.
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const SITE = path.resolve(process.env.PMC_SITE || REPO);
const PORT = Number(process.env.LOOKALIKES_PORT) || 5920; // (this probe's ports: 5920-5939)
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const ADMIN_EMAIL = "boss.lookalikes@example.com";
const OUT = process.argv[2];
// (the look-alike letters, spelled out: a Cyrillic о and е look exactly like o and e)
const CYR_O = String.fromCodePoint(0x43e), CYR_E = String.fromCodePoint(0x435);
const ZOE_LA = "Z" + CYR_O + CYR_E, JOE_MIXED = "J" + CYR_O + "e";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, timeout) {
  const deadline = Date.now() + (timeout || 8000);
  let v;
  while (Date.now() < deadline) {
    v = await fn();
    if (v) return v;
    await sleep(150);
  }
  return v;
}

// ---- the backend ----
let server = null, serverLog = "";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-lookalikes-probe-"));
const DB_PATH = path.join(tmp, "accounts.sqlite");
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", DB_PATH, "--static", SITE, "--admin-emails", ADMIN_EMAIL],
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
  const proc = server;
  return new Promise((done) => {
    if (!proc || proc.exitCode !== null) return done();
    const timer = setTimeout(() => { try { proc.kill("SIGKILL"); } catch (e) {} done(); }, 3000);
    proc.once("exit", () => { clearTimeout(timer); done(); });
    proc.kill("SIGTERM");
  });
}
async function emailLink(to, kind) {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(API + "/dev/outbox?to=" + encodeURIComponent(to));
    const m = (await r.json()).messages.filter((x) => x.kind === kind).pop();
    if (m) return m.link;
    await sleep(100);
  }
  throw new Error("no " + kind + " email for " + to);
}
async function call(user, method, p, body) {
  const headers = { Origin: ORIGIN };
  if (user) headers.Cookie = "pmc_session=" + user.sid;
  if (method !== "GET") headers["Content-Type"] = "application/json";
  const r = await fetch(API + "/" + p, { method, headers, body: method === "GET" ? undefined : JSON.stringify(body || {}) });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) {}
  return { status: r.status, data };
}
async function signIn(u) {
  const r = await fetch(API + "/login", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email: u.email, password: u.password }) });
  const c = r.headers.getSetCookie().map((x) => /^pmc_session=([^;]+)/.exec(x)).find(Boolean);
  if (!c) throw new Error("login " + u.email + ": " + r.status);
  u.sid = c[1];
  return u;
}
async function makeUser(name, email, password) {
  const su = await call(null, "POST", "signup", { name, email, phone: "+1 555 010 0000", password });
  if (su.status !== 201) throw new Error("signup " + email + ": " + su.status + " " + JSON.stringify(su.data));
  const token = new URL(await emailLink(email, "verify-email")).searchParams.get("token");
  const v = await call(null, "POST", "email/verify", { token });
  if (v.status !== 200) throw new Error("verify " + email + ": " + v.status);
  const u = await signIn({ name, email, password });
  u.id = (await call(u, "GET", "me")).data.user.id;
  return u;
}
// "Forgot password" once (a super manager's proof - security review 2026-12-06)
async function resetPassword(u, password) {
  const f = await call(null, "POST", "password/forgot", { email: u.email });
  if (f.status !== 202 && f.status !== 200) throw new Error("forgot " + u.email + ": " + f.status);
  const token = new URL(await emailLink(u.email, "reset-password")).searchParams.get("token");
  const r = await fetch(API + "/password/reset", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ token, password }) });
  const c = r.headers.getSetCookie().map((x) => /^pmc_session=([^;]+)/.exec(x)).find(Boolean);
  if (r.status !== 200 || !c) throw new Error("reset " + u.email + ": " + r.status);
  u.password = password;
  u.sid = c[1];
  return u;
}

// the board's localStorage: Big Ed, Ana and Zoe on it, Marc-André waiting
const STATE = "poolMasterCounter.state.v2";
function board() {
  return JSON.stringify({
    players: [{ id: "ed", name: "Big Ed", playing: true, balls: 0 }, { id: "ana", name: "Ana", playing: true, balls: 0 }, { id: "zoe", name: "Zoe", playing: false, balls: 0 }, { id: "marc", name: "Marc-André", playing: false, balls: 0 }],
    playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
  });
}

(async () => {
  let browser = null;
  const errors = [];
  try {
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    const shot = async (pg, name) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, name + ".png"), fullPage: true }); } };
    async function fresh(user, label) {
      const ctx = await browser.createBrowserContext();
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(label + " " + pg.url() + ": " + e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource: the server responded with a status of [45]\d\d/.test(m.text())) errors.push(label + " " + pg.url() + ": console " + m.text()); });
      pg.on("dialog", (d) => { errors.push("a dialog: " + d.message()); d.dismiss().catch(() => {}); });
      if (user) await pg.setCookie({ name: "pmc_session", value: user.sid, url: ORIGIN });
      return pg;
    }
    async function openClub(pg, name) {
      await pg.goto(ORIGIN + "/manage", { waitUntil: "networkidle0" });
      await pg.waitForFunction(() => document.querySelectorAll("#spaceList button.open-row").length > 0, { timeout: 8000 }).catch(() => {});
      await pg.evaluate((n) => { const b = [...document.querySelectorAll("#spaceList button.open-row")].find((x) => x.querySelector(".row-title").textContent === n); if (b) b.click(); }, name);
      await pg.waitForFunction(() => !/Loading/.test((document.querySelector("#spaceCard [data-block=roster]") || {}).textContent || "Loading"), { timeout: 8000 }).catch(() => {});
    }
    async function clickButton(pg, scope, label) {
      return pg.evaluate((scope, label) => {
        const b = [...document.querySelectorAll(scope + " button")].find((x) => x.textContent.trim() === label && !x.closest("[hidden]") && !x.disabled);
        if (b) b.click();
        return !!b;
      }, scope, label);
    }
    const FORM = "#spaceCard form.add-player";
    // a name typed into ➕ Add a player and sent (set as a value: the look-alike letters aren't on a keyboard)
    async function addTyped(pg, name) {
      await pg.evaluate((sel, v) => {
        const i = document.querySelector(sel + " input[name=name]");
        i.value = v;
        i.dispatchEvent(new Event("input", { bubbles: true }));
      }, FORM, name);
      await pg.click(FORM + " button[type=submit]");
    }
    const nameError = (pg) => until(() => pg.evaluate((sel) => { const e = document.querySelector(sel + " .field-error"); return e && !e.hidden ? e.textContent : ""; }, FORM));
    const contactsNote = (pg, re) => until(() => pg.evaluate((src) => { const t = (document.querySelector("#spaceCard [data-block=contacts] > p.status") || {}).textContent || ""; return new RegExp(src).test(t) ? t : ""; }, re.source));
    const rosterNames = (pg) => pg.$$eval("#spaceCard [data-block=roster] ul.roster > li .row-title", (t) => t.map((x) => x.textContent));

    // ---- a Club, its owner, a manager, a super manager (from Node) ----
    const boss = await resetPassword(await makeUser("The Boss", ADMIN_EMAIL, "chalk the cue twice"), "chalk the cue three times");
    const olive = await makeUser("Olive Owner", "olive.lookalikes@example.com", "chalk the cue twice");
    const manny = await makeUser("Manny Manager", "manny.lookalikes@example.com", "chalk the cue twice");
    const made = await call(olive, "POST", "spaces", { name: "Look Club" });
    const sid = made.data.space.id;
    await call(manny, "POST", "spaces/join", { inviteCode: made.data.space.inviteCode });
    await call(olive, "POST", "spaces/" + sid + "/members/" + manny.id + "/role", { role: "manager" });
    const ids = {};
    for (const n of ["Zoe", "Big Ed", "Bob", "Marc-André"]) ids[n] = (await call(olive, "POST", "spaces/" + sid + "/players", { name: n })).data.player.playerId;

    // ---- the server refuses ----
    const look = await call(manny, "POST", "spaces/" + sid + "/players", { name: ZOE_LA });
    check("the server: “Zое” (a Cyrillic о and е) next to Zoe - 409 name_lookalike, like Zoe, “Zое looks like Zoe”",
      look.status === 409 && look.data.error === "name_lookalike" && look.data.like === "Zoe" && look.data.message === ZOE_LA + " looks like Zoe", look);
    const mixed = await call(manny, "POST", "spaces/" + sid + "/players", { name: JOE_MIXED });
    check("the server: “Jоe” (a Cyrillic о in a Latin word) - 400 invalid_input, reason mixed_scripts", mixed.status === 400 && mixed.data.reason === "mixed_scripts" && mixed.data.field === "name", mixed);

    // ---- /manage › ➕ Add a player (the owner) ----
    const pg = await fresh(olive, "olive");
    await openClub(pg, "Look Club");
    await pg.waitForSelector(FORM, { timeout: 8000 }).catch(() => {});
    await addTyped(pg, ZOE_LA);
    let said = await nameError(pg);
    check("/manage › Add a player “Zое”: “That name looks just like Zoe, already on the Club's roster: use Zoe, or a name that looks different.”",
      said === "That name looks just like Zoe, already on the Club's roster: use Zoe, or a name that looks different.", said);
    await shot(pg, "lookalike-manage-refused");
    await addTyped(pg, JOE_MIXED);
    said = await until(() => pg.evaluate((sel) => { const e = document.querySelector(sel + " .field-error"); return e && !e.hidden && /alphabets/.test(e.textContent) ? e.textContent : ""; }, FORM));
    check("…“Jоe”: “A word in that name mixes alphabets - Latin letters with Cyrillic or Greek ones. Type it in one alphabet.”",
      said === "A word in that name mixes alphabets - Latin letters with Cyrillic or Greek ones. Type it in one alphabet.", said);
    await addTyped(pg, "BigEd");
    const ask = await until(() => pg.evaluate(() => { const b = document.querySelector("#spaceCard .did-you-mean"); return b && { q: b.querySelector("p").textContent, buttons: [...b.querySelectorAll("button")].map((x) => x.textContent) }; }));
    check("…“BigEd”: “Did you mean Big Ed?” [Use Big Ed] [No, add “BigEd”]", ask && ask.q === "Did you mean Big Ed?" && ask.buttons.join() === "Use Big Ed,No, add “BigEd”", ask);
    await shot(pg, "lookalike-manage-did-you-mean");
    await clickButton(pg, "#spaceCard .did-you-mean", "Use Big Ed");
    said = await contactsNote(pg, /on this roster already/);
    let roster = await rosterNames(pg);
    check("…Use Big Ed: “Big Ed is on this roster already.” - no BigEd added", said === "Big Ed is on this roster already." && !roster.includes("BigEd") && !(await pg.$("#spaceCard .did-you-mean")), { said, roster });
    await addTyped(pg, "Marc Andre");
    const ask2 = await until(() => pg.evaluate(() => { const b = document.querySelector("#spaceCard .did-you-mean"); return b && b.querySelector("p").textContent; }));
    check("…“Marc Andre”: “Did you mean Marc-André?”", ask2 === "Did you mean Marc-André?", ask2);
    await clickButton(pg, "#spaceCard .did-you-mean", "No, add “Marc Andre”");
    said = await contactsNote(pg, /on the roster now/);
    await until(async () => (await rosterNames(pg)).includes("Marc Andre"));
    roster = await rosterNames(pg);
    check("…No, add “Marc Andre”: “Marc Andre is on the roster now, as a new player.”", said === "Marc Andre is on the roster now, as a new player." && roster.includes("Marc Andre") && roster.includes("Marc-André"), { said, roster });

    // ---- /admin: the Club's 🚩 flag names who tried ----
    const ap = await fresh(boss, "boss-admin");
    await ap.goto(ORIGIN + "/admin", { waitUntil: "networkidle2" });
    const flag = await until(() => ap.evaluate(() => {
      const li = [...document.querySelectorAll("#sessionList > li")].find((x) => (x.querySelector(".row-title") || {}).textContent === "Look Club");
      return li ? [...li.querySelectorAll(".all-flag-line .all-flag-words")].map((f) => f.textContent).find((t) => /Look-alike/.test(t)) || "" : "";
    }), 10000);
    check("/admin › Clubs: Look Club “🚩 Look-alike player names tried 4 times (look-alikes 2, mixed alphabets 2): Manny Manager (2), Olive Owner (2)”",
      flag === "🚩 Look-alike player names tried 4 times (look-alikes 2, mixed alphabets 2): Manny Manager (2), Olive Owner (2)", flag);
    const see = await ap.evaluate(() => {
      const li = [...document.querySelectorAll("#sessionList > li")].find((x) => (x.querySelector(".row-title") || {}).textContent === "Look Club");
      const line = [...li.querySelectorAll(".all-flag-line")].find((f) => /Look-alike/.test(f.textContent));
      return line ? line.querySelector("a.flag-see").getAttribute("href") : "";
    });
    check("…its 🔎 See it in Activity: that Club's roster lines", see.includes("club=" + sid) && see.includes("kind=roster"), see);
    await shot(ap, "lookalike-admin-flag");

    // ---- 👥 Every player: "Zo" finds an old "Zое" row ----
    const other = await call(olive, "POST", "spaces", { name: "Old Club" });
    const { DatabaseSync } = require("node:sqlite");
    const raw = new DatabaseSync(DB_PATH);
    raw.exec("PRAGMA busy_timeout = 5000");
    const oldId = crypto.randomUUID();
    raw.prepare("INSERT INTO players (id, display_name, name_key, created_at, updated_at) VALUES (?, ?, ?, 1, 1)").run(oldId, ZOE_LA, ZOE_LA.toLowerCase());
    raw.prepare("INSERT INTO club_players (space_id, player_id, name, name_key, active, added_at, updated_at) VALUES (?, ?, ?, ?, 1, 1, 1)").run(other.data.space.id, oldId, ZOE_LA, ZOE_LA.toLowerCase());
    raw.close();
    const bp = await fresh(boss, "boss-manage");
    await bp.goto(ORIGIN + "/manage", { waitUntil: "networkidle0" });
    await bp.waitForSelector("#allPlayersTab", { visible: true, timeout: 8000 }).catch(() => {});
    await bp.click("#allPlayersTab");
    await sleep(500);
    await bp.type("#allFind", "Zo");
    const found = await until(async () => {
      // (👥 Every player is a sortable table since 2026-12-09, E8 - each name in its row's first name cell)
      const names = await bp.$$eval("#allTableWrap td.all-name", (t) => t.map((x) => x.textContent.trim()));
      return names.includes(ZOE_LA) && names.includes("Zoe") ? names : null;
    });
    check("👥 Every player: “Zo” finds Zoe and the old “Zое” row (its skeleton filled at the search)", !!found, found || await bp.$$eval("#allTableWrap tr", (t) => t.map((x) => x.textContent)));
    await shot(bp, "lookalike-every-player");

    // ---- the board ----
    const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    async function device() {
      const page = await fresh(null, "board");
      await page.setBypassServiceWorker(true);
      await page.setViewport(PHONE);
      await page.goto(ORIGIN + "/manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, {
        [STATE]: board(), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      });
      await page.goto(ORIGIN + "/index.html", { waitUntil: "networkidle2" });
      await sleep(1300);
      await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(400);
      return page;
    }
    const popup = (page) => page.evaluate(() => ({ open: !document.getElementById("confirm-modal-overlay").classList.contains("hidden"), text: document.getElementById("confirm-modal-message").textContent, ok: document.getElementById("btn-confirm-modal-ok").textContent, extra: document.getElementById("btn-confirm-modal-extra").textContent }));
    const players = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).players.map((p) => p.name + (p.playing ? "*" : "")), STATE);
    const toast = (page) => page.evaluate(() => (document.getElementById("page-toast") || {}).textContent || "");

    // ▶️ New game: "BigEd" v Ana
    let ph = await device();
    await ph.evaluate(() => document.getElementById("btn-board-new-game").click());
    await sleep(300);
    await ph.evaluate(() => {
      const a = document.getElementById("quick-game-player1"), b = document.getElementById("quick-game-player2");
      a.value = "BigEd";
      a.dispatchEvent(new Event("input", { bubbles: true }));
      b.value = "Ana";
      b.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await ph.click("#btn-quick-game-start");
    await sleep(400);
    let p = await popup(ph);
    check("the board › ▶️ New game “BigEd” v Ana: “Did you mean Big Ed?” - Use Big Ed / No, add “BigEd”", p.open && p.text === "Did you mean Big Ed?" && p.ok === "Use Big Ed" && p.extra === "No, add “BigEd”", p);
    await shot(ph, "lookalike-board-new-game");
    await ph.click("#btn-confirm-modal-ok");
    await sleep(900);
    let list = await players(ph);
    check("…Use Big Ed: Big Ed v Ana at the table, nobody new - " + list.join(", "), list.includes("Big Ed*") && list.includes("Ana*") && !list.some((n) => /^BigEd/.test(n)) && list.length === 4, list);
    await ph.browserContext().close();

    // 👥 Players › Add: "Zое" refused in words; "Marc Andre" asked, then added as typed
    ph = await device();
    const addName = async (v) => {
      await ph.evaluate((v) => {
        const i = document.getElementById("new-player-name");
        i.value = v;
        i.dispatchEvent(new Event("input", { bubbles: true }));
        document.getElementById("add-player-form").requestSubmit();
      }, v);
      await sleep(500);
    };
    await addName(ZOE_LA);
    const refusedSaid = await toast(ph);
    list = await players(ph);
    check("the board › 👥 Players › Add “Zое” next to Zoe: refused in words - “" + refusedSaid + "” - the box emptied, nobody added",
      refusedSaid.includes("looks just like Zoe, already here") && list.length === 4 && !(await ph.$eval("#new-player-name", (i) => i.value)), { refusedSaid, list });
    await addName("Marc Andre");
    p = await popup(ph);
    check("…“Marc Andre” next to Marc-André: “Did you mean Marc-André?” - Use Marc-André / No, add “Marc Andre”", p.open && p.text === "Did you mean Marc-André?" && p.ok === "Use Marc-André" && p.extra === "No, add “Marc Andre”", p);
    await ph.click("#btn-confirm-modal-extra");
    await sleep(600);
    list = await players(ph);
    check("…No, add: Marc Andre on the list beside Marc-André - " + list.join(", "), list.includes("Marc Andre") && list.includes("Marc-André") && list.length === 5, list);
    await addName("Bob" + CYR_O);
    const mixedSaid = await toast(ph);
    check("…“Bobо” (a Cyrillic о at the end): “… mixes alphabets in one word …”", /mixes alphabets in one word/.test(mixedSaid) && (await players(ph)).length === 5, mixedSaid);
    await ph.browserContext().close();

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("probe crashed: " + (e && e.stack ? e.stack : e), false);
  } finally {
    if (browser) await browser.close().catch(() => {});
    await stopBackend();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
