// 🚫 The super admin's brakes, a game starter's documents and the Club's door (2026-12-09, the signed-in night test: a
// game starter could overwrite the Club's stats, ratings and history; a starter's Welcome New Player turned a typed 900
// into 400900; owning an unapproved Club gave Club-creation rights forever, accounts couldn't be disabled, nobody alerted
// the super admin; a posted invite code let anyone in) - against the REAL accounts backend (its Node server, started
// here: a SQLite file in a temp folder, development mode, CLUB_CREATION "admins", NEW_CLUB_RATINGS "approval",
// EMAIL_PROVIDER "log"; port 5860 or BRAKES_PORT - this probe's ports 5860-5879, never 4173/4174):
// - 🎱 a game starter's device runs a night on the board in the super manager's Club - racks scored (each a race won at
//   race to 1), a player added with 👋 Welcome New Player - every docs/write it sends answered 200 (none 403), nothing
//   left waiting, no console error; the Club has the board and the new player; the stats, ratings and report archive it
//   saved stay on the device (the Club's copies untouched by it); its own write of idb:pmc-big:playerStats - 403;
// - 👋 Welcome New Player step 2: on the starter's device the rating, email, phone and day's-report boxes hidden; on a
//   device of its own the "Starting rating" box empty, 50 refused ("a whole number from 100 to 1000"), 900 kept as 900;
// - 🚫 /admin › Accounts: Raf's row - "Disable Raf Rider? They're signed out everywhere and their 2 Clubs stop counting."
//   - Disable: his session gone, his password answered as a wrong one, his two Clubs ⏳; the row "Disabled" with Enable;
// - ⏳ the dev outbox: the super manager emailed when Raf's Club started waiting (its №, /manage#allCard, no name);
// - 🚪 the owner ticks "New members by code need approval" on /manage; a newcomer's code: "Your request to join … is
//   waiting"; the owner's /manage: 🆕 on the Club's row, the request under "Waiting for an answer", 🆕 beside Members
//   with "Nia New - Asked to join", ✓ Seen clears it; no email for it. No page errors.
// usage: node tests/probe_admin_brakes.js [screenshot dir]   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.BRAKES_PORT) || 5860;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-brakes-"));
const OUT = process.argv[2];
const PASSWORD = "a long pass phrase 4 the brakes";
const BOSS = "boss.brakes@example.com";
const STATE = "poolMasterCounter.state.v2", RATINGS = "poolMasterCounter.ratings.v1";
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
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "admins", NEW_CLUB_RATINGS: "approval", EMAIL_PROVIDER: "log" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(TMP, "accounts.sqlite"), "--static", REPO, "--admin-emails", BOSS],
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
// a Node client with its own cookie (the API's own answers); .sid for a page's cookie
function client() {
  let cookie = "";
  const call = async function (method, p, body) {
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
  call.sid = () => (/pmc_session=([^;]+)/.exec(cookie) || [])[1] || "";
  return call;
}
const outbox = async (to) => (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(to))).json()).messages;
async function emailLink(email, kind) {
  for (let i = 0; i < 50; i++) {
    const m = (await outbox(email)).filter((x) => x.kind === kind || new RegExp(kind).test(x.link || "")).shift();
    if (m) return m.link;
    await sleep(100);
  }
  throw new Error("no " + kind + " email for " + email);
}
async function signUpConfirmed(name, email) {
  const c = client();
  const s = await c("POST", "/signup", { name, email, phone: "+1 555 010 0000", password: PASSWORD });
  if (s.status !== 201) throw new Error("sign-up " + email + ": " + JSON.stringify(s));
  const v = await c("POST", "/email/verify", { token: new URL(await emailLink(email, "verify-email")).searchParams.get("token") });
  if (v.status !== 200) throw new Error("verify " + email + ": " + JSON.stringify(v));
  const l = await c("POST", "/login", { email, password: PASSWORD });
  if (l.status !== 200) throw new Error("login " + email + ": " + JSON.stringify(l));
  return c;
}
// (a super manager's rights switch on once their password was set with "Forgot password")
async function resetPassword(c, email) {
  const f = await c("POST", "/password/forgot", { email });
  if (f.status !== 202 && f.status !== 200) throw new Error("forgot " + email + ": " + f.status);
  const link = (await until(async () => (await outbox(email)).find((x) => x.kind === "reset-password"), 5000, 100)).link;
  const r = await c("POST", "/password/reset", { token: new URL(link).searchParams.get("token"), password: PASSWORD });
  if (r.status !== 200) throw new Error("reset " + email + ": " + JSON.stringify(r));
}

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set BRAKES_PORT to another in 5860-5879");
    await startBackend();
    const B = await signUpConfirmed("The Boss", BOSS);
    await resetPassword(B, BOSS);
    const S = await signUpConfirmed("Stella Starter", "stella.brakes@example.com");
    const R = await signUpConfirmed("Raf Rider", "raf.brakes@example.com");
    const N = await signUpConfirmed("Nia New", "nia.brakes@example.com");
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });

    // a device: its page errors and console errors kept, the docs/write answers it got listed, the outside world cut off
    async function device(name) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.writes = [];
      pg.writeKeys = [];
      pg.failed = [];
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      // (a resource refused with 403 is what this probe is about; the app's own 404s - optional files - and the 401s
      // before signing in are listed in pg.failed, by address)
      pg.on("console", (m) => { if (m.type() === "error" && (!/Failed to load resource/.test(m.text()) || /status of 403/.test(m.text()))) errors.push(name + ": console " + m.text()); });
      pg.on("dialog", (d) => { errors.push(name + ": a dialog " + d.message()); d.dismiss().catch(() => {}); });
      pg.on("request", (r) => {
        if (!/\/docs\/write$/.test(r.url())) return;
        try { pg.writeKeys.push(...JSON.parse(r.postData() || "{}").ops.map((o) => o.key)); } catch (e) {}
      });
      pg.on("response", (r) => {
        if (/\/docs\/write$/.test(r.url())) pg.writes.push(r.status());
        if (r.status() >= 400) pg.failed.push(r.status() + " " + r.request().method() + " " + r.url().replace(ORIGIN, ""));
      });
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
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
      await pg.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
      await sleep(300);
    };
    async function winRack(pg, n) {
      await pg.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await pg.keyboard.press(String(n)); await sleep(250);
      await pg.keyboard.press("NumpadAdd"); await sleep(800);
      await pg.evaluate(() => { const x = document.querySelector("#win-banner .win-banner-close, #rack-toast .rack-toast-close"); if (x) x.click(); });
      await sleep(400);
    }
    const games = async (spaceId) => (await B("GET", "/spaces/" + spaceId + "/games?limit=200")).body.games || [];
    const docsOf = async (spaceId, keys) => (await B("POST", "/spaces/" + spaceId + "/docs/get", { keys })).body;
    // 👋 Welcome New Player, opened by its address (#welcome) on top of the board; step 1's Go → step 2
    async function welcomeStep2(pg) {
      await pg.evaluate(() => { location.hash = "#welcome"; });
      await until(() => pg.evaluate(() => !document.getElementById("onboarding-overlay").classList.contains("hidden")), 8000, 150);
      await pg.click("#btn-onboarding-go");
      await until(() => pg.evaluate(() => !document.getElementById("onboarding-step-2").classList.contains("hidden")), 5000, 100);
      return pg.evaluate(() => {
        const shown = (id) => { const e = document.getElementById(id); return !!(e && !e.classList.contains("hidden") && e.getClientRects().length); };
        const label = document.getElementById("onboarding-report-optin-checkbox").parentNode;
        return {
          rating: shown("onboarding-rating-input"), ratingValue: document.getElementById("onboarding-rating-input").value,
          email: shown("onboarding-email-form"), phone: shown("onboarding-phone-form"), report: !label.classList.contains("hidden") && !!label.getClientRects().length,
          explain: document.querySelector("#onboarding-step-2 .wizard-step-explain").textContent
        };
      });
    }
    const welcomeFinish = async (pg) => {
      await until(() => pg.evaluate(() => !document.getElementById("onboarding-step-3").classList.contains("hidden")), 5000, 100);
      await pg.evaluate(() => { document.querySelector("input[name=onboarding-play-choice][value=later]").checked = true; });
      await pg.click("#btn-onboarding-go");
      await until(() => pg.evaluate(() => document.getElementById("onboarding-overlay").classList.contains("hidden")), 5000, 100);
    };

    // ---- 🎱 a game starter runs a night on the board ----
    // (the super manager's device makes "Brakes Bar" with Luc and Bob seated - a super manager's Club counts at once)
    const o1 = await device("boss device");
    await seed(o1, { [STATE]: JSON.stringify({ players: [{ id: "luc", name: "Luc", playing: true, balls: 0 }, { id: "bob", name: "Bob", playing: true, balls: 0 }],
      playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } }),
      [RATINGS]: JSON.stringify({ Luc: { rating: 400, history: [] }, Bob: { rating: 400, history: [] } }) });
    await openApp(o1, "");
    check("(the super manager signs in on a device)", (await login(o1, BOSS)) === 200);
    await openApp(o1, "#settings/online");
    await o1.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => o1.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await o1.type("#cloud-new-name", "Brakes Bar");
    await o1.click("#btn-cloud-create");
    await confirmOk(o1);
    const up = await synced(o1);
    check("(\"Brakes Bar\" made from the super manager's device, synced)", !!up && up.space && up.space.name === "Brakes Bar", up);
    const club = up.space.id;
    await o1.browserContext().close(); // (nobody else writes to it tonight)
    const code = (await B("GET", "/spaces/" + club)).body.space.inviteCode;
    await S("POST", "/spaces/join", { inviteCode: code });
    const sId = (await S("GET", "/me")).body.user.id;
    check("(Stella joins with the code and is made a 🎱 game starter)", (await B("POST", "/spaces/" + club + "/members/" + sId + "/role", { role: "starter" })).status === 200);
    const before = await docsOf(club, [RATINGS, "idb:pmc-big:playerStats", "idb:pmc-big:reportArchive"]);
    const versionsBefore = Object.fromEntries((before.docs || []).map((d) => [d.key, d.version]));

    const s1 = await device("starter");
    await seed(s1, {});
    await openApp(s1, "");
    check("(Stella signs in)", (await login(s1, "stella.brakes@example.com")) === 200);
    await openApp(s1, "");
    await until(() => s1.evaluate((id) => { const s = document.getElementById("board-club-pick"); return s && [...s.options].some((o) => o.value === id); }, club), 15000, 300);
    await s1.evaluate((id) => { const s = document.getElementById("board-club-pick"); s.value = id; s.dispatchEvent(new Event("change", { bubbles: true })); }, club);
    await sleep(1500);
    await booted(s1).catch(() => {});
    const inClub = await synced(s1);
    check("(Stella's device in Brakes Bar, synced)", !!inClub && inClub.space && inClub.space.id === club && inClub.space.role === "starter", inClub);
    await sleep(800);

    // (a night at race to 5: each rack a game the Club records, the board's wins going up - a push after each)
    const settle = async (n) => { await until(async () => (await games(club)).length >= n, 30000, 500); await synced(s1); await sleep(2600); await synced(s1); };
    await winRack(s1, 1);
    await settle(1);
    await winRack(s1, 2);
    await settle(2);
    // 👋 a new player, by Welcome New Player: on a game starter's device, the name alone
    const sw = await welcomeStep2(s1);
    check("👋 on the game starter's device (in a Club), step 2: the rating, email, phone and day's-report boxes hidden - “" + sw.explain + "”",
      !sw.rating && !sw.email && !sw.phone && !sw.report && /owner and managers keep the ratings and contact details/.test(sw.explain), sw);
    await s1.type("#onboarding-name-input", "Cy");
    await s1.click("#btn-onboarding-go");
    await welcomeFinish(s1);
    await sleep(2600);
    await synced(s1);
    await winRack(s1, 1);
    await settle(3);
    const night = await cloud(s1);
    const statuses = s1.writes.slice();
    const sentKeys = [...new Set(s1.writeKeys)].sort();
    // (⚠️ not this change's: adding a player on a game starter's device asks the Club's "who might this be"
    // (players/candidates), refused to a game starter - the roster adds' own fix; listed, not counted here)
    const refusals = s1.failed.filter((f) => /^403/.test(f));
    const others = refusals.filter((f) => !/\/players\/candidates$/.test(f));
    if (refusals.length > others.length) console.log("NOTE " + (refusals.length - others.length) + "× 403 POST …/players/candidates on the starter's device (roster adds/candidates: not this probe's to fix)");
    check("the night on Stella's device: 3 racks and Cy - " + statuses.length + " docs/write sent (" + sentKeys.join(", ") + "), every one 200, no docs 403, nothing waiting",
      statuses.length >= 3 && statuses.every((x) => x === 200) && sentKeys.join() === "poolMasterCounter.playerAdded.v1,poolMasterCounter.state.v2" && !others.length
        && night.phase === "synced" && night.pending === 0 && (await games(club)).length === 3, { statuses, sentKeys, failed: s1.failed, night });
    const after = await docsOf(club, [STATE, "poolMasterCounter.playerAdded.v1", RATINGS, "idb:pmc-big:playerStats", "idb:pmc-big:reportArchive"]);
    const byKey = Object.fromEntries((after.docs || []).map((d) => [d.key, d]));
    const board = byKey[STATE] ? JSON.parse(byKey[STATE].value) : null;
    const addedDays = byKey["poolMasterCounter.playerAdded.v1"] ? JSON.parse(byKey["poolMasterCounter.playerAdded.v1"].value) : {};
    check("...the Club has the board with Cy on it and the day Cy was added",
      !!board && board.players.some((p) => p.name === "Cy") && Object.keys(addedDays).some((n) => n === "Cy"), { players: board && board.players.map((p) => p.name), addedDays });
    // (what the device saved of the rest - ratings, rated games, the days' notes...: changed here, not as last synced)
    const keptHere = await s1.evaluate(() => {
      const r = window.PMCCloud.record(), out = [];
      Object.keys(r.hashes).forEach((k) => { if (k.indexOf("idb:") === 0 || k.indexOf("private:") === 0) return; const v = localStorage.getItem(k); if (v !== null && window.PMCCloud._hash(v) !== r.hashes[k]) out.push(k); });
      return out;
    });
    check("...the ratings and stats it saved stayed on the device (" + (keptHere.join(", ") || "none") + "): the Club's ratings, stats and report archive untouched by it",
      [RATINGS, "idb:pmc-big:playerStats", "idb:pmc-big:reportArchive"].every((k) => (byKey[k] ? byKey[k].version : undefined) === versionsBefore[k]) && keptHere.length > 0 && keptHere.every((k) => k !== STATE),
      { versionsBefore, after: Object.fromEntries(Object.entries(byKey).map(([k, d]) => [k, d.version])), keptHere });
    const refused = await S("POST", "/spaces/" + club + "/docs/write", { ops: [{ key: "idb:pmc-big:playerStats", baseVersion: versionsBefore["idb:pmc-big:playerStats"] || 0, value: { Cy: { sessions: [] } } }] });
    check("a game starter's own write of idb:pmc-big:playerStats: 403", refused.status === 403 && refused.body.error === "forbidden", refused);

    // ---- 👋 the Starting rating box, on a device of its own ----
    const l1 = await device("local");
    await seed(l1, {});
    await openApp(l1, "");
    const lw = await welcomeStep2(l1);
    check("👋 on a device of its own, step 2: the rating, email and phone boxes there, the Starting rating box empty", lw.rating && lw.email && lw.phone && lw.ratingValue === "", lw);
    await l1.type("#onboarding-name-input", "Dee");
    await l1.type("#onboarding-rating-input", "50");
    await l1.click("#btn-onboarding-go");
    await sleep(300);
    const said = await l1.evaluate(() => ({ step2: !document.getElementById("onboarding-step-2").classList.contains("hidden"), note: document.getElementById("onboarding-contact-requirement").textContent, hidden: document.getElementById("onboarding-contact-requirement").classList.contains("hidden") }));
    check("...50: refused, “" + said.note + "”, still on step 2", said.step2 && !said.hidden && /whole number from 100 to 1000/.test(said.note), said);
    await l1.evaluate(() => { document.getElementById("onboarding-rating-input").value = ""; });
    await l1.type("#onboarding-rating-input", "900");
    await l1.click("#btn-onboarding-go");
    await welcomeFinish(l1);
    const dee = await l1.evaluate((k) => { const r = JSON.parse(localStorage.getItem(k) || "{}"); const key = Object.keys(r).find((n) => n.toLowerCase() === "dee"); return key ? r[key].rating : null; }, RATINGS);
    check("...900 typed into the empty box: Dee's starting rating is 900 (not 400900)", dee === 900, dee);

    // ---- ⏳ Raf's Clubs, the super manager emailed; 🚫 Disable account ----
    const rId = (await R("GET", "/me")).body.user.id;
    await R("POST", "/spaces/join", { inviteCode: code });
    await B("POST", "/spaces/" + club + "/members/" + rId + "/role", { role: "manager" });
    const raf1 = (await R("POST", "/spaces", { name: "Raf One - call 1-800-555-0199" })).body.space;
    const waitingMail = await until(async () => (await outbox(BOSS)).find((m) => m.kind === "club-waiting"), 5000, 150);
    check("⏳ Raf (a manager of Brakes Bar) makes a Club: it waits, and the super manager is emailed - its №, /manage#allCard, no name",
      raf1 && raf1.ratingsMode === "pending" && !!waitingMail && waitingMail.link === ORIGIN + "/manage#allCard" && waitingMail.text.includes(raf1.serial) && !/Raf|1-800/.test(waitingMail.text), { raf1, waitingMail });
    const second = await R("POST", "/spaces", { name: "Raf Two" });
    check("...a second one while it waits: 409 club_waiting", second.status === 409 && second.body.error === "club_waiting", second);
    await B("POST", "/admin/spaces/" + raf1.id + "/ratings", { mode: "counted" });
    const raf2 = (await R("POST", "/spaces", { name: "Raf Two" })).body.space;
    await B("POST", "/admin/spaces/" + raf2.id + "/ratings", { mode: "counted" });
    const rp = await device("raf");
    await rp.setCookie({ name: "pmc_session", value: R.sid(), url: ORIGIN });
    await rp.goto(ORIGIN + "/manage", { waitUntil: "networkidle2" });
    check("(Raf's /manage open, signed in)", await until(() => rp.evaluate(() => document.getElementById("loading").hidden), 8000));

    const bp = await device("boss");
    await bp.setCookie({ name: "pmc_session", value: B.sid(), url: ORIGIN });
    await bp.goto(ORIGIN + "/admin", { waitUntil: "networkidle2" });
    await until(() => bp.evaluate(() => !document.getElementById("adminUi").hidden), 8000);
    await bp.click("#tabBtn-accounts");
    await bp.type("#accountQ", "raf.brakes");
    await bp.evaluate(() => document.querySelector("#accountSearch button[type=submit]").click());
    const rafRow = () => bp.evaluate(() => {
      const li = [...document.querySelectorAll("#accountList > li")].find((x) => /raf\.brakes@example\.com/.test(x.textContent));
      return li ? { text: li.textContent, buttons: [...li.querySelectorAll(".row-actions button")].map((b) => b.textContent) } : null;
    });
    const row0 = await until(rafRow, 8000);
    check("🚫 /admin › Accounts: Raf's row - Their Clubs, 🚫 Disable account…, No new Clubs", !!row0 && row0.buttons.join() === "Their Clubs,🚫 Disable account…,No new Clubs", row0);
    await bp.evaluate(() => [...document.querySelectorAll("#accountList > li")].find((x) => /raf\.brakes/.test(x.textContent)).querySelector("button.danger").click());
    await bp.waitForSelector("#accountList form.confirm button[type=submit]");
    const ask = await bp.evaluate(() => document.querySelector("#accountList form.confirm").textContent);
    check("...asked “Disable Raf Rider? They're signed out everywhere and their 2 Clubs stop counting.”", /Disable Raf Rider\? They're signed out everywhere and their 2 Clubs stop counting\./.test(ask), ask);
    await bp.evaluate(() => document.querySelector("#accountList form.confirm button[type=submit]").click());
    await until(() => bp.evaluate(() => /is disabled/.test(document.getElementById("accountsStatus").textContent)), 8000);
    const row1 = await until(async () => { const r = await rafRow(); return r && /Disabled/.test(r.text) && r; }, 8000);
    const me = await R("GET", "/me");
    const again = await client()("POST", "/login", { email: "raf.brakes@example.com", password: PASSWORD });
    const wrong = await client()("POST", "/login", { email: "raf.brakes@example.com", password: "not his pass phrase at all" });
    const modes = await Promise.all([raf1.id, raf2.id].map(async (id) => (await B("GET", "/admin/spaces/" + id)).body.space.ratingsMode));
    check("...Disable: “Raf Rider is disabled…”, the row says Disabled with Enable; his session gone (401), his password answered as a wrong one, both his Clubs ⏳",
      !!row1 && row1.buttons.includes("Enable") && me.status === 401 && again.status === 401 && JSON.stringify(again.body) === JSON.stringify(wrong.body) && modes.join() === "pending,pending",
      { row1, me: me.status, again, wrong, modes });
    await rp.reload({ waitUntil: "networkidle2" });
    check("...his own /manage, reloaded: off to sign in", await until(() => rp.evaluate(() => /signin|sign-in/.test(location.pathname)), 8000), await rp.evaluate(() => location.href));
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await bp.screenshot({ path: path.join(OUT, "brakes-admin.png"), fullPage: true }); }

    // ---- 🚪 New members by code need approval; 🔔 the managers' notice ----
    await bp.goto(ORIGIN + "/manage", { waitUntil: "networkidle2" });
    await until(() => bp.evaluate(() => document.getElementById("loading").hidden), 8000);
    const openClub = async (pg, name) => {
      await pg.evaluate((name) => [...document.querySelectorAll("#spaceList button.open-row")].find((x) => x.textContent.includes(name)).click(), name);
      await until(() => pg.evaluate(() => !document.getElementById("spaceView").hidden && document.querySelectorAll("#spaceCard li").length > 0), 8000);
      await sleep(400);
    };
    await openClub(bp, "Brakes Bar");
    await bp.evaluate(() => { const t = [...document.querySelectorAll("#spaceCard input[type=checkbox]")].find((x) => /-join-approval$/.test(x.id)); t.click(); });
    await until(() => bp.evaluate(() => /waits for your approval/.test(document.getElementById("spaceCard").textContent)), 8000);
    const gate = await bp.evaluate(() => ({ ticked: [...document.querySelectorAll("#spaceCard input[type=checkbox]")].find((x) => /-join-approval$/.test(x.id)).checked, help: /can ask to join/.test(document.getElementById("spaceCard").textContent) }));
    check("🚪 on /manage, the owner ticks “New members by code need approval”: saved (the server says on), the code's help says they ask",
      gate.ticked && gate.help && (await B("GET", "/spaces/" + club)).body.space.joinApproval === true, gate);
    const mailsBefore = (await outbox(BOSS)).length;
    const np = await device("nia");
    await np.setCookie({ name: "pmc_session", value: N.sid(), url: ORIGIN });
    await np.goto(ORIGIN + "/manage", { waitUntil: "networkidle2" });
    await until(() => np.evaluate(() => !document.getElementById("joinCard").hidden), 8000);
    await np.type("#inviteCode", code);
    await np.click("#joinBtn");
    const niaSaid = await until(() => np.evaluate(() => { const t = document.getElementById("joinStatus").textContent; return /waiting/.test(t) && t; }), 8000);
    const niaIn = (await N("GET", "/spaces")).body.spaces.some((s) => s.id === club);
    check("...Nia types the code: “" + niaSaid + "” - not in the Club yet", !!niaSaid && /Your request to join Brakes Bar is waiting/.test(niaSaid) && !niaIn, { niaSaid, niaIn });
    await bp.goto(ORIGIN + "/manage", { waitUntil: "networkidle2" });
    await until(() => bp.evaluate(() => document.getElementById("loading").hidden), 8000);
    const listBadge = await until(() => bp.evaluate(() => {
      const b = [...document.querySelectorAll("#spaceList button.open-row")].find((x) => x.textContent.includes("Brakes Bar"));
      const badge = b && [...b.querySelectorAll(".badge")].find((x) => /🆕/.test(x.textContent));
      return badge ? badge.textContent : null;
    }), 8000);
    await openClub(bp, "Brakes Bar");
    const seen = await bp.evaluate(() => {
      const card = document.getElementById("spaceCard");
      const req = [...card.querySelectorAll("[data-block=requests] li")].find((li) => /Nia New/.test(li.textContent));
      const h = card.querySelector("[data-block=members] h3");
      const box = card.querySelector("[id$=-join-notices]");
      return { request: req ? req.textContent : null, title: h ? h.textContent : "", notices: box ? [...box.querySelectorAll("li")].map((li) => li.textContent) : [] };
    });
    check("...the owner's /manage: “" + listBadge + "” on Brakes Bar's row, Nia's request under Waiting for an answer, 🆕 beside Members and “Nia New - Asked to join” at its top",
      !!listBadge && !!seen.request && /Members 🆕 \d/.test(seen.title) && seen.notices.some((t) => /Nia New/.test(t) && /Asked to join/.test(t)), { listBadge, seen });
    if (OUT) await bp.screenshot({ path: path.join(OUT, "brakes-manage.png"), fullPage: true });
    await bp.evaluate(() => [...document.querySelectorAll("#spaceCard [id$=-join-notices] button")].find((b) => /Seen/.test(b.textContent)).click());
    await until(() => bp.evaluate(() => !document.querySelector("#spaceCard [id$=-join-notices]")), 8000);
    const cleared = await bp.evaluate(() => { const h = document.querySelector("#spaceCard [data-block=members] h3"); return { box: !!document.querySelector("#spaceCard [id$=-join-notices]"), title: h.innerText.trim(), badge: [...h.querySelectorAll(".badge")].some((b) => !b.hidden) }; });
    check("...✓ Seen: the list gone, Members without its 🆕; no email went out for any of it",
      !cleared.box && !cleared.badge && cleared.title === "Members" && (await outbox(BOSS)).length === mailsBefore, { cleared, mails: (await outbox(BOSS)).slice(0, 3).map((m) => m.kind) });

    // (the starter's refused players/candidates - see the NOTE above - is the one 403 left to the roster adds' fix)
    const real = errors.filter((e) => !(/^starter: console Failed to load resource: the server responded with a status of 403/.test(e) && refusals.length > others.length));
    check("no page errors, no console errors (no other 403)", real.length === 0, real);
  } catch (e) {
    console.log("FAIL the probe stopped: " + (e && e.stack || e));
    fails++;
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopBackend();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
