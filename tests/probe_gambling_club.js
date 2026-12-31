// 💰 Gambling in a Club (2026-12-30 - js/app.js gamblingModel / gamblingClubPost on accounts/src/gambling-routes.ts;
// the owner: "each player shall be able to see this section, concerning their name. club admins can see all names for
// their club. super admins should be able to see all names or filter by clubs" - "managers and the two players can
// record payments"). A real accounts backend (Node, a temporary database) serving the app on its own port; Olga owns
// "Host Bar", Bob plays there (his account linked to the roster's Bob), Sam is a super manager with a Club of his own.
// Host Bar's games, by its owner: 8-Ball Luc beats Bob (3 balls left) · 9-Ball Bob beats Luc · 8-Ball Luc beats Cid
// (2) - with Luc, Bob and Cid marked 💰: Cid owes Luc $3, Luc owes Bob $1.
// - Olga's device in the Club: "☁️ Host Bar's money games, shared", both debts, the boxes hers to change; 💵 Cid paid
//   Luc $1 (in the Club: $2 left); 9-Ball at $10 (Luc owes Bob $6); ⚪ +1 on Luc v Bob - the Club's correction ($5),
//   the game itself as recorded;
// - Bob's device: "☁️ Host Bar: your own money games", only his debt (Luc owes Bob $5), the prices and who plays not
//   his to change; 💵 Luc paid Bob $2 - his own, taken ($3); Cid's payment never reaches him;
// - Sam (a super manager) in his own Club: 🏛 Club ▾ - This Club, Host Bar, Every Club; Host Bar: all of it, nothing
//   his to pay there from Every Club;
// - a server without 💰 (its answer 404): this device's money games, said so; no page errors.
// usage: node tests/probe_gambling_club.js   (port 5981 - never 4173/4174: the owner's Mac app)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.GAMBLING_CLUB_PORT) || 5981;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-gambling-club-"));
const PASSWORD = "a long pass phrase 4 the tables";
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
let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted", EMAIL_PROVIDER: "log" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(TMP, "accounts.sqlite"), "--static", REPO, "--admin-emails", "sam.super@example.com"],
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
async function outboxLink(email, re) {
  for (let i = 0; i < 40; i++) {
    const m = (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages.filter((x) => re.test(x.link || "")).pop();
    if (m) return m.link;
    await sleep(100);
  }
  return null;
}
async function signUpConfirmed(email, name) {
  const c = client();
  const s = await c("POST", "/signup", { email, phone: "+1 555 010 0000", password: PASSWORD, name });
  if (s.status !== 201) throw new Error("sign-up " + email + ": " + JSON.stringify(s));
  const link = await outboxLink(email, /verify-email/);
  const v = await c("POST", "/email/verify", { token: new URL(link).searchParams.get("token") });
  if (v.status !== 200) throw new Error("verify " + email + ": " + JSON.stringify(v));
  const l = await c("POST", "/login", { email, password: PASSWORD });
  if (l.status !== 200) throw new Error("login " + email + ": " + JSON.stringify(l));
  return c;
}

(async () => {
  let browser = null;
  const errors = [];
  try {
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 900 } });
    const O = await signUpConfirmed("olga.owner@example.com", "Olga Owner");
    const B = await signUpConfirmed("bob.player@example.com", "Bob Player");
    const S = await signUpConfirmed("sam.super@example.com", "Sam Super");
    // (a super manager: the ADMIN_EMAILS address, its password set once with "Forgot password")
    await S("POST", "/password/forgot", { email: "sam.super@example.com" });
    const reset = await outboxLink("sam.super@example.com", /reset-password/);
    check("(Sam's password set once with Forgot password)", (await S("POST", "/password/reset", { token: new URL(reset).searchParams.get("token"), password: PASSWORD })).status === 200);
    check("(Sam is a super manager)", (await S("GET", "/me")).body.user.superManager === true);

    // ---- Host Bar: its roster, its games, who plays for money, Bob linked ----
    const made = await O("POST", "/spaces", { name: "Host Bar" });
    const club = made.body.space.id, code = String(made.body.space.inviteCode || "").replace(/-/g, "");
    const add = async (name, extra) => (await O("POST", "/spaces/" + club + "/players", Object.assign({ name }, extra || {}))).body.player.playerId;
    const luc = await add("Luc"), bob = await add("Bob", { email: "bob.player@example.com" }), cid = await add("Cid");
    // (a game is never dated before its Club existed: these a moment after it was made)
    await sleep(2500);
    const t0 = Date.now() - 2000;
    const game = async (i, type, winners, losers, balls) => (await O("POST", "/spaces/" + club + "/games", Object.assign({ gameType: type, unit: "rack", target: 1, ts: new Date(t0 + i * 400).toISOString(), winners, losers }, balls === undefined ? {} : { ballsLeftOnTable: balls }))).body.game;
    const g1 = await game(1, "8ball", [luc], [bob], 3);
    await game(2, "9ball", [bob], [luc]);
    await game(3, "8ball", [luc], [cid], 2);
    for (const p of [luc, bob, cid]) await O("POST", "/spaces/" + club + "/gambling/players", { playerId: p, on: true });
    check("(Bob joins Host Bar)", (await B("POST", "/spaces/join", { inviteCode: code })).status === 200);
    const bobUser = (await B("GET", "/me")).body.user.id;
    check("(Bob's account linked to the roster's Bob: asked, confirmed)", (await B("POST", "/players/" + bob + "/claim", {})).status === 202 &&
      (await O("POST", "/spaces/" + club + "/players/" + bob + "/link-requests/" + bobUser + "/confirm", {})).status === 200);
    const g1id = g1.gameId || g1.id;

    // ---- the devices ----
    async function device(name, email, opts) {
      opts = opts || {};
      const ctx = await browser.createBrowserContext();
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("dialog", (d) => d.dismiss().catch(() => {}));
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
        if (opts.noGambling && /\/gambling(\/|$|\?)/.test(u)) return r.respond({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found", message: "Not found." }) });
        r.continue();
      });
      await pg.goto(ORIGIN + "/manifest.json");
      await pg.evaluate(() => {
        localStorage.clear();
        const items = { "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.homeScreenTipSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
          "poolMasterCounter.features.v1": JSON.stringify({ preset: "full", off: [] }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000) };
        Object.keys(items).forEach((k) => localStorage.setItem(k, items[k]));
      });
      await pg.goto(ORIGIN + "/index.html", { waitUntil: "networkidle2" });
      await sleep(600);
      const st = await pg.evaluate((email, password) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status), email, PASSWORD);
      // (into the Club, as 🏛 Online's "Use" does: its data down, then the page again)
      const used = await pg.evaluate(async (id, email) => {
        const list = (await window.PMCCloud.spaces()).spaces;
        const sp = list.find((s) => s.id === id);
        if (!sp) return "no such Club in " + JSON.stringify(list.map((s) => s.name));
        await window.PMCCloud.use(sp, email);
        return "ok";
      }, opts.club || club, email);
      await pg.goto(ORIGIN + "/index.html", { waitUntil: "networkidle2" });
      await until(() => pg.evaluate(() => { const s = window.PMCCloud.status(); return s.mode === "online" && s.phase === "synced"; }), 30000, 300);
      check("(" + name + " signed in, in the Club)", st === 200 && used === "ok", { st, used });
      return pg;
    }
    const openPanel = async (pg) => {
      await pg.evaluate(() => document.getElementById("btn-board-menu").click());
      await sleep(400);
      const found = await pg.evaluate(() => { const b = [...document.querySelectorAll("#board-menu-overlay button")].find((x) => x.offsetParent !== null && /💰/.test(x.textContent)); if (b) b.click(); return !!b; });
      await sleep(700);
      return found;
    };
    const look = (pg) => pg.evaluate(() => ({
      source: document.getElementById("gambling-source").textContent,
      balances: [...document.querySelectorAll("#gambling-balances .gambling-balance-who")].map((e) => e.textContent),
      chips: [...document.querySelectorAll("#gambling-players .gs-chip")].map((c) => (c.querySelector("input").checked ? "✓" : "") + c.textContent.trim() + (c.querySelector("input").disabled ? "🔒" : "")),
      owed: document.getElementById("gambling-owed").textContent,
      owes: document.getElementById("gambling-owes").value,
      to: document.getElementById("gambling-to").value,
      settingsLocked: document.getElementById("gambling-count-balls").disabled && document.querySelector('#gambling-win-prices input[data-game-type="9ball"]').disabled,
      payLocked: document.getElementById("btn-gambling-paid").disabled,
      pick: document.getElementById("gambling-club-pick-row").classList.contains("hidden") ? null : [...document.querySelectorAll("#gambling-club-pick option")].map((o) => o.textContent),
      history: [...document.querySelectorAll("#gambling-history .gambling-history-row")].map((li) => li.querySelector(".gambling-history-what").textContent)
    }));
    const setInput = async (pg, sel, value) => { await pg.evaluate((sel, value) => { const el = document.querySelector(sel); el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); }, sel, value); await sleep(300); };
    const settle = (pg, test, ms) => until(async () => { const s = await look(pg); return test(s) && s; }, ms || 10000, 250);

    // ---- Olga: the Club's owner ----
    const olga = await device("Olga", "olga.owner@example.com");
    check("☰ Menu › 💰 Gambling", await openPanel(olga));
    let s = await settle(olga, (x) => x.balances.length === 2);
    check("Olga: “☁️ Host Bar's money games, shared…”, both debts - Cid owes Luc $3, Luc owes Bob $1", !!s && /^☁️ Host Bar's money games, shared/.test(s.source) && s.balances.join(" | ") === "Cid owes Luc $3 | Luc owes Bob $1", s || (await look(olga)));
    check("...the prices and who plays hers to change (the three ticked)", !!s && !s.settingsLocked && ["✓Luc", "✓Bob", "✓Cid"].every((c) => s.chips.includes(c)), s);
    await setInput(olga, "#gambling-owes", "Cid");
    await setInput(olga, "#gambling-to", "Luc");
    await setInput(olga, "#gambling-paid-amount", "1");
    await olga.click("#btn-gambling-paid");
    s = await settle(olga, (x) => x.balances[0] === "Cid owes Luc $2");
    const paid = (await O("GET", "/spaces/" + club + "/gambling")).body.payments;
    check("💵 Cid paid Luc $1: in the Club (Cid owes Luc $2)", !!s && paid.length === 1 && paid[0].from === cid && paid[0].to === luc && paid[0].amount === 1, { s, paid });
    await setInput(olga, '#gambling-win-prices input[data-game-type="9ball"]', "10");
    s = await settle(olga, (x) => x.balances.includes("Luc owes Bob $6"));
    check("9-Ball at $10, the Club's price: Luc owes Bob $6", !!s && (await O("GET", "/spaces/" + club + "/gambling")).body.settings.winPrices["9ball"] === 10, s || (await look(olga)));
    await setInput(olga, "#gambling-owes", "Luc");
    await setInput(olga, "#gambling-to", "Bob");
    await olga.evaluate(() => {
      const row = [...document.querySelectorAll("#gambling-history .gambling-history-row")].find((li) => /8-Ball: 🏆 Luc beat Bob/.test(li.textContent));
      row.querySelector(".gambling-balls-step:last-of-type").click();
    });
    s = await settle(olga, (x) => x.owed === "Luc owes Bob $5");
    const fixed = (await O("GET", "/spaces/" + club + "/gambling")).body.games.find((g) => g.gameId === g1id);
    const own = (await O("GET", "/spaces/" + club + "/games/" + g1id)).body.game;
    check("⚪ +1 on Luc v Bob: the Club's correction (4 balls, Luc owes Bob $5) - the game itself as recorded (3)", !!s && fixed.ballsLeft === 4 && fixed.fixed === true && (own.ballsLeftOnTable ?? own.ballsLeft) === 3, { s, fixed, own });

    // ---- Bob: a player ----
    const bobPg = await device("Bob", "bob.player@example.com");
    await openPanel(bobPg);
    s = await settle(bobPg, (x) => x.balances.length >= 1);
    check("Bob: “☁️ Host Bar: your own money games…”, only his debt - Luc owes Bob $5 (not Cid's)", !!s && /^☁️ Host Bar: your own money games/.test(s.source) && s.balances.join(" | ") === "Luc owes Bob $5", s || (await look(bobPg)));
    check("...the prices and who plays not his to change; Cid not even named", !!s && s.settingsLocked && s.chips.every((c) => c.endsWith("🔒")) && !s.chips.some((c) => /Cid/.test(c)) && !s.history.some((h) => /Cid/.test(h)), s);
    check("...a payment between him and Luc his to record", !!s && s.owes === "Luc" && s.to === "Bob" && !s.payLocked, s);
    await setInput(bobPg, "#gambling-paid-amount", "2");
    await bobPg.click("#btn-gambling-paid");
    s = await settle(bobPg, (x) => x.owed === "Luc owes Bob $3");
    const bobSees = (await B("GET", "/spaces/" + club + "/gambling")).body;
    check("💵 Luc paid Bob $2, recorded by Bob: taken (Luc owes Bob $3); Cid's payment never his to see", !!s && bobSees.payments.length === 1 && bobSees.payments[0].amount === 2 && bobSees.payments[0].mine === true, { s, pays: bobSees.payments });

    // ---- Sam: a super manager, in a Club of his own ----
    const mine = (await S("POST", "/spaces", { name: "Sam's Club" })).body.space.id;
    const sam = await device("Sam", "sam.super@example.com", { club: mine });
    await openPanel(sam);
    s = await settle(sam, (x) => !!x.pick);
    check("Sam (a super manager): 🏛 Club ▾ - This Club, Host Bar, Every Club", !!s && s.pick.join() === "This Club,Host Bar,Every Club", s || (await look(sam)));
    await setInput(sam, "#gambling-club-pick", club);
    s = await settle(sam, (x) => x.balances.length === 2);
    check("...Host Bar: all of it - Luc owes Bob $3, Cid owes Luc $2 - and, a super manager, his to change", !!s && /^☁️ Host Bar's money games, shared/.test(s.source) && s.balances.join(" | ") === "Luc owes Bob $3 | Cid owes Luc $2" && !s.settingsLocked, s || (await look(sam)));
    await setInput(sam, "#gambling-club-pick", "*");
    s = await settle(sam, (x) => /Every Club/.test(x.source) && x.balances.length === 2);
    check("...Every Club: every Club's debts, nothing to change or pay from there", !!s && s.settingsLocked && s.payLocked, s || (await look(sam)));

    // ---- a server without 💰 ----
    const old = await device("Olga (an older server)", "olga.owner@example.com", { noGambling: true });
    await openPanel(old);
    s = await settle(old, (x) => /server doesn't keep money games yet/.test(x.source));
    check("a server without 💰 (404): “…this device's are shown”, the panel works on this device's", !!s && !s.settingsLocked, s || (await look(old)));

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.error(e);
    fails++;
  } finally {
    if (browser) await browser.close();
    await stopBackend();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})();
