// 🔎 Activity that can be used to hunt, and renames that leave a trace, on /manage (2026-12-09, the signed-in night
// test - findings A7 and A13), against a real accounts backend (src/node/cli.ts, its own SQLite, emails to its dev
// outbox; port 5915 or ACTIVITY_PORT - this probe's ports: 5900-5919):
// - the roster: "Dennis (was Denis)" after the owner's rename; the Club's Leaderboard the same;
// - Members: "3 games recorded" for the owner, "0 games recorded" for the manager;
// - Activity names its targets ("Olive Owner renamed Denis → Dennis"), groups repeats ("Manny Manager took 3 players
//   off the roster" · show → the three lines, each with the player's name), filters by kind (Renames: the rename only)
//   and by person (Manny Manager: his lines only);
// - a 🚩 flag's link (/manage?club=<id>&show=activity&kind=roster&actor=<id>): the Club opened at its Activity,
//   filtered to it, the filters showing it; the address cleaned;
// - a manager renaming a player with games: "Only the Club's owner can do that here. Ask the owner.";
// - no page errors.
// usage: node tests/probe_activity.js   (needs `cd accounts && npm ci` once). Never 4173/4174 (the owner's Mac app).
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const SITE = path.resolve(process.env.PMC_SITE || REPO);
const PORT = Number(process.env.ACTIVITY_PORT) || 5915; // (this probe's ports: 5900-5919)
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const ADMIN_EMAIL = "boss.activity@example.com";
const OUT = process.argv[2];
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the backend ----
let server = null, serverLog = "";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-activity-probe-"));
async function startBackend(adminEmails, extraEnv) {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = Object.assign({ PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted" }, extraEnv || {});
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(tmp, "accounts.sqlite"), "--static", SITE, "--admin-emails", adminEmails],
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
// (this probe restarts the backend: the process stopped is this one - a late SIGKILL must never reach the next one)
function stopBackend() {
  const proc = server;
  return new Promise((done) => {
    if (!proc || proc.exitCode !== null) return done();
    const timer = setTimeout(() => { try { proc.kill("SIGKILL"); } catch (e) {} done(); }, 3000);
    proc.once("exit", () => { clearTimeout(timer); done(); });
    proc.kill("SIGTERM");
  });
}
async function outbox(to) {
  const r = await fetch(API + "/dev/outbox?to=" + encodeURIComponent(to));
  return (await r.json()).messages;
}
async function emailLink(to, kind) {
  for (let i = 0; i < 40; i++) {
    const m = (await outbox(to)).filter((x) => x.kind === kind).pop();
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
  return signIn({ name, email, password });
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

(async () => {
  let browser = null;
  const errors = [];
  try {
    await startBackend(ADMIN_EMAIL);
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    async function fresh(user) {
      const ctx = await browser.createBrowserContext();
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(pg.url() + ": " + e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource: the server responded with a status of [45]\d\d/.test(m.text())) errors.push(pg.url() + ": console " + m.text()); });
      pg.on("dialog", (d) => { errors.push("a dialog: " + d.message()); d.dismiss().catch(() => {}); });
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:")) return r.respond({ status: 204, body: "" });
        if (r.isNavigationRequest() && ["/index.html", "/play"].includes(new URL(u).pathname)) return r.respond({ status: 200, contentType: "text/html", body: "<!doctype html><title>Scoreboard</title>" });
        r.continue();
      });
      await pg.setCookie({ name: "pmc_session", value: user.sid, url: ORIGIN });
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
    const block = (b) => "#spaceCard [data-block=" + b + "]";
    const lines = (pg) => pg.$$eval(block("activity") + " ul.events > li", (lis) => lis.map((li) => ({ text: li.querySelector("span").textContent, count: Number(li.getAttribute("data-count")) || 1 })));
    async function pick(pg, label, value) {
      await pg.evaluate((label, value) => {
        const lab = [...document.querySelectorAll("#spaceCard .activity-filters label")].find((l) => l.firstChild.textContent === label);
        const sel = lab.querySelector("select");
        sel.value = value;
        sel.dispatchEvent(new Event("change"));
      }, label, value);
      await sleep(600);
    }

    // ---- a Club, its owner and a manager, five players, three games, three taken off, a rename (from Node) ----
    const olive = await makeUser("Olive Owner", "olive.activity@example.com", "chalk the cue twice");
    const manny = await makeUser("Manny Manager", "manny.activity@example.com", "chalk the cue twice");
    const made = await call(olive, "POST", "spaces", { name: "Hunt Club" });
    const sid = made.data.space.id;
    await call(manny, "POST", "spaces/join", { inviteCode: made.data.space.inviteCode });
    await call(olive, "POST", "spaces/" + sid + "/members/" + manny.user + "/role", { role: "manager" });
    const me = await call(manny, "GET", "me");
    manny.id = me.data.user.id;
    await call(olive, "POST", "spaces/" + sid + "/members/" + manny.id + "/role", { role: "manager" });
    const ids = {};
    for (const n of ["Ann", "Bo", "Cy", "Denis", "Zoe"]) ids[n] = (await call(olive, "POST", "spaces/" + sid + "/players", { name: n })).data.player.playerId;
    // (dated after the Club was made - 2026-12-09, A2: a game from before it exists is refused)
    let t = Date.now();
    for (const [w, l] of [["Zoe", "Denis"], ["Denis", "Zoe"], ["Zoe", "Denis"]]) {
      t += 1000;
      const g = await call(olive, "POST", "spaces/" + sid + "/games", { gameType: "8ball", unit: "rack", target: 1, ts: new Date(t).toISOString(), winners: [ids[w]], losers: [ids[l]] });
      if (g.status !== 201) throw new Error("game: " + g.status + " " + JSON.stringify(g.data));
    }
    for (const n of ["Ann", "Bo", "Cy"]) await call(manny, "POST", "spaces/" + sid + "/players/" + ids[n] + "/update", { active: false });
    const rn = await call(olive, "POST", "spaces/" + sid + "/players/" + ids.Denis + "/update", { name: "Dennis" });
    check("(the owner renamed Denis → Dennis)", rn.status === 200, rn);

    // ---- the owner's /manage ----
    const pg = await fresh(olive);
    await openClub(pg, "Hunt Club");
    const roster = await pg.$$eval(block("roster") + " ul.roster > li", (lis) => lis.map((li) => li.querySelector(".row-main").textContent));
    check("roster: “Dennis(was Denis)” after the rename", roster.some((r) => /^Dennis\(was Denis\)/.test(r)), roster);
    const members = await pg.$eval(block("members"), (b) => b.textContent);
    check("Members: “3 games recorded” (the owner), “0 games recorded” (the manager)", /3 games recorded/.test(members) && /0 games recorded/.test(members), members);
    await clickButton(pg, block("leaderboard"), "Show the Leaderboard");
    await pg.waitForSelector(block("leaderboard") + " table.board tbody tr", { timeout: 8000 }).catch(() => {});
    const board = await pg.$$eval(block("leaderboard") + " table.board tbody tr td:nth-child(2)", (tds) => tds.map((td) => td.textContent));
    check("the Club's Leaderboard: “Dennis(was Denis)”", board.some((r) => r === "Dennis(was Denis)"), board);

    await clickButton(pg, block("activity"), "Show the activity");
    await pg.waitForFunction((s) => document.querySelectorAll(s + " ul.events > li").length > 2, { timeout: 8000 }, block("activity")).catch(() => {});
    let ls = await lines(pg);
    check("Activity names its target: “Olive Owner renamed Denis → Dennis”", ls.some((l) => l.text === "Olive Owner renamed Denis → Dennis"), ls);
    const group = ls.find((l) => l.count === 3);
    check("…repeats grouped: “Manny Manager took 3 players off the roster”", group && group.text === "Manny Manager took 3 players off the roster", ls);
    await clickButton(pg, block("activity") + " li.event-group", "show");
    await sleep(200);
    const inside = await pg.$$eval(block("activity") + " li.event-group .event-group-lines > li > span", (s) => s.map((x) => x.textContent));
    check("…“show”: the three lines, each naming the player", inside.length === 3 && ["Ann", "Bo", "Cy"].every((n) => inside.includes("Manny Manager took " + n + " off the roster")), inside);
    check("…the five players added, grouped: “Olive Owner added 5 players to the roster”", ls.some((l) => l.count === 5 && l.text === "Olive Owner added 5 players to the roster"), ls);
    await pg.evaluate((s) => { const g = [...document.querySelectorAll(s + " li.event-group")].find((li) => li.getAttribute("data-count") === "5"); [...g.querySelectorAll(":scope > button")].find((b) => b.textContent === "show").click(); }, block("activity"));
    await sleep(200);
    const added = await pg.$$eval(block("activity") + " li.event-group[data-count='5'] .event-group-lines > li > span", (s) => s.map((x) => x.textContent));
    check("…each naming the player: “Olive Owner added Zoe to the roster”", added.includes("Olive Owner added Zoe to the roster") && added.length === 5, added);
    await pick(pg, "Show", "renames");
    ls = await lines(pg);
    check("filter by kind (Renames): the rename only", ls.length === 1 && ls[0].text === "Olive Owner renamed Denis → Dennis", ls);
    await pick(pg, "Show", "");
    await pick(pg, "By", manny.id);
    ls = await lines(pg);
    check("filter by person (Manny Manager): his lines only", ls.length > 0 && ls.every((l) => l.text.startsWith("Manny Manager")), ls);

    // ---- a flag's link ----
    const pg2 = await fresh(olive);
    await pg2.goto(ORIGIN + "/manage?club=" + sid + "&show=activity&kind=roster&actor=" + manny.id, { waitUntil: "networkidle0" });
    await pg2.waitForFunction((s) => document.querySelectorAll(s + " ul.events > li").length > 0, { timeout: 8000 }, block("activity")).catch(() => {});
    const linked = await lines(pg2);
    const sel = await pg2.$$eval("#spaceCard .activity-filters select", (s) => s.map((x) => x.value));
    const addr = await pg2.evaluate(() => location.search);
    check("a flag's link: the Club's Activity, filtered (roster, by Manny) - the filters show it, the address cleaned",
      linked.length === 1 && linked[0].count === 3 && sel[0] === "roster" && sel[1] === manny.id && addr === "", { linked, sel, addr });

    // ---- a manager renaming a played player ----
    const pm = await fresh(manny);
    await openClub(pm, "Hunt Club");
    await pm.waitForFunction(() => [...document.querySelectorAll("#spaceCard [data-block=roster] ul.roster > li .row-title")].some((t) => t.textContent === "Zoe"), { timeout: 8000 }).catch(() => {});
    await pm.evaluate(() => { const li = [...document.querySelectorAll("#spaceCard [data-block=roster] ul.roster > li")].find((x) => x.querySelector(".row-title").textContent === "Zoe"); [...li.querySelectorAll("button")].find((b) => b.textContent === "Edit…").click(); });
    await sleep(200);
    await pm.evaluate(() => { const i = document.querySelector("#spaceCard [data-block=roster] form input[name=name]"); i.value = "Zoey"; });
    await pm.click("#spaceCard [data-block=roster] form button[type=submit]");
    await sleep(800);
    const said = await pm.evaluate(() => document.querySelector("#spaceCard [data-block=roster]").textContent);
    check("a manager renaming a player with games: “Only the Club's owner can do that here. Ask the owner.”", /Only the Club's owner can do that here\. Ask the owner\./.test(said), said.slice(0, 400));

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
