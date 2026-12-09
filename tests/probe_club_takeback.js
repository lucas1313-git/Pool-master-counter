// ⚠️ A game starter's take-back in a Club (2026-12-09, the signed-in night test: Gus took back a rack already sent - the
// server answered 403, a void needs a manager - and the outbox then threw away every game still waiting for the Club,
// silently), js/app.js clubOutboxError - against the REAL accounts backend (its Node server, started here; port 5772 or
// TAKEBACK_PORT, this probe's ports 5770-5779, never 4173/4174):
// - the owner's device makes the Club "Gus Bar" with Luc and Bob seated; Stella joins and is made a 🎱 game starter;
// - Stella's empty device picks the Club (no backup question: nothing to lose) and wins a rack for Luc - it reaches it;
// - she wins the next for Bob and at once takes Luc's back with the card's − (asked, OK): since A4 (2026-12-09) her own
//   rack of the day is hers to take back - it's voided in the Club (her role, the board's reason) - and Bob's rack,
//   waiting beside it, still reaches the Club, counted (the refusal and its toast: an older server's 403, and a
//   rack that isn't hers - tests/probe_starter_void.js);
// - no page errors.
// usage: node tests/probe_club_takeback.js   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.TAKEBACK_PORT) || 5772;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-takeback-"));
const PASSWORD = "a long pass phrase 4 the takeback";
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
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted" };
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
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set TAKEBACK_PORT to another in 5770-5779");
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    const O = await signUpConfirmed("olga.owner@example.com");
    const S = await signUpConfirmed("stella.starter@example.com");

    async function device(name) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("dialog", (d) => d.dismiss().catch(() => {}));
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
      await pg.keyboard.press("NumpadAdd"); await sleep(600);
    }
    const games = async (spaceId) => (await O("GET", "/spaces/" + spaceId + "/games?voided=1&limit=200")).body.games || [];

    // the owner's device makes the Club, Luc and Bob seated
    const o1 = await device("owner");
    await seed(o1, { [STATE]: JSON.stringify({ players: [{ id: "luc", name: "Luc", playing: true, balls: 0 }, { id: "bob", name: "Bob", playing: true, balls: 0 }],
      playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 } }) });
    await openApp(o1, "");
    check("(the owner signs in)", (await login(o1, "olga.owner@example.com")) === 200);
    await openApp(o1, "#settings/online");
    await o1.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => o1.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await o1.type("#cloud-new-name", "Gus Bar");
    await o1.click("#btn-cloud-create");
    await confirmOk(o1);
    const up = await synced(o1);
    check("(\"Gus Bar\" made from the owner's device, synced)", !!up && up.space && up.space.name === "Gus Bar", up);
    const club = up.space.id;
    const code = (await O("GET", "/spaces/" + club)).body.space.inviteCode;
    await S("POST", "/spaces/join", { inviteCode: code });
    const sId = (await S("GET", "/me")).body.user.id;
    const made = await O("POST", "/spaces/" + club + "/members/" + sId + "/role", { role: "starter" });
    check("(Stella joins and is made a 🎱 game starter)", made.status === 200, made);

    // Stella's device picks the Club
    const s1 = await device("starter");
    await seed(s1, {});
    await openApp(s1, "");
    check("(Stella signs in)", (await login(s1, "stella.starter@example.com")) === 200);
    await openApp(s1, "");
    await until(() => s1.evaluate((id) => { const s = document.getElementById("board-club-pick"); return s && [...s.options].some((o) => o.value === id); }, club), 15000, 300);
    await s1.evaluate((id) => { const s = document.getElementById("board-club-pick"); s.value = id; s.dispatchEvent(new Event("change", { bubbles: true })); }, club);
    // (an empty device: no backup question - nothing to lose, since 2026-12-09)
    const askedBackup = await until(() => s1.evaluate(() => !!document.getElementById("btn-cloud-use-no-backup")).catch(() => false), 2500, 200);
    check("Stella's empty device picks Gus Bar: no “save a backup first?” question", !askedBackup, askedBackup);
    await sleep(1500);
    await booted(s1).catch(() => {});
    const inClub = await synced(s1);
    await sleep(800);
    const seated = await s1.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2 .player-name")].map((n) => (n.querySelector(".player-name-text") || n).textContent.trim()));
    check("Stella's device in Gus Bar: Luc and Bob on the board - " + seated.join(" v "), !!inClub && inClub.space && inClub.space.id === club && seated.join() === "Luc,Bob", { inClub, seated });

    // a rack for Luc reaches the Club
    await winRack(s1, 1);
    const g1 = await until(async () => { const g = await games(club); return g.length === 1 && g; }, 25000, 500);
    check("a rack for Luc reaches the Club", !!g1, g1);
    await s1.evaluate(() => { const x = document.querySelector("#win-banner .win-banner-close, #rack-toast .rack-toast-close"); if (x) x.click(); });
    await sleep(400);

    // Bob's rack, then Luc's taken back at once - her own rack of the day: voided in the Club (A4); Bob's rack still goes
    await winRack(s1, 2);
    await s1.evaluate(() => {
      const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Luc/.test(c.querySelector(".player-name").textContent));
      card.querySelector(".card-win-minus").click();
    });
    await confirmOk(s1);
    const g2 = await until(async () => { const g = await games(club); return g.length === 2 && g.some((x) => x.voided) && g.some((x) => !x.voided) && g; }, 30000, 500);
    const lucs = g2 && g2.find((x) => x.voided), bobs = g2 && g2.find((x) => !x.voided);
    check("Luc's rack taken back on Stella's device: voided in the Club - her own rack of the day (" + (lucs ? lucs.voidRole + ", " + lucs.voidReason : "-") + ")",
      !!lucs && lucs.winners[0].name === "Luc" && lucs.voidRole === "starter" && /^board:/.test(lucs.voidReason), g2);
    const box = await until(async () => { const b = await s1.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), OUTBOX); return !(b.games || []).length && b; }, 10000, 300);
    check("...and Bob's rack, waiting beside it, still reaches the Club, counted - nothing waiting",
      !!bobs && bobs.winners[0].name === "Bob" && bobs.counted && !!box, { g2, box });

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
