// 🏛 Clubs part 2 on the Club pages - manage.html (a Club's players, sessions, games, Leaderboard, serial number,
// hand-overs, manager invitations that wait for Accept, 💾 backup imports merged into a Club) and admin.html (🦸 super
// managers, serial numbers in the Club list and its search, 🧮 the ratings by hand) - against the REAL accounts backend
// (accounts/, the contract docs/clubs-api.md), 2026-12-07. Like tests/probe_manage_pages.js this probe starts the
// backend's Node server itself (node accounts/src/node/cli.ts --static <repo>, a temp SQLite file, development mode so
// emails go to its dev outbox, --admin-emails boss.clubs@example.com; port 5410 or CLUBS_PORT - this probe's ports
// 5410-5419), makes its users from Node, drives the pages in headless Chrome, and stops the server at the end.
// The owner's example: Bill has Bill's Club, Bob a Bar Club; Luc plays in both.
// Flows: the serial number by the Club's name (Copy) and in the list; ➕ a player added by matching - the same email
// AND phone as Bob's Luc: the same player automatically; a name matching a player of Bill's other Club: the
// candidates, "This is them"; a candidate turned down ("No - a new player"); a hostile name as text; ✏️ contact
// details changed (Bill manages every Club of the player) and refused (Luc also plays at Bob's) while the name
// changes; 🔗 two players merged (asked twice, naming both - 2026-12-09), a merge refused (not the owner of Bob's); the sessions and their games (seeded through the API), a game taken
// back (a player sees no Take back and not the game), a new session and its label; the Leaderboard (the game taken back
// not counted); ✉️ a manager invitation waiting in "Invitations for you" until Accept; 🤝 a hand-over offered,
// declined, offered again and cancelled, offered and accepted (from the Club's own page, the owner's name said);
// 💾 imports: /manage?import=<id> - the id out of the address at once, kept in the tab - the summary, the suggestions
// notice ("3 of these 5 players are in Bill's Club", only Clubs Bill manages - never Bob's), the suggested Club
// picked, each player matched (automatically, a candidate in that Club, a new player), the review with the mapping,
// the merge; a second import opened signed out (sign in, back on it) and from "Your backup imports", kept as a new
// Club (named, with its serial); a third discarded; someone else's import id: "isn't there"; /admin: the serial in the
// Club list, a Club found by its serial; 🦸 the super managers - the ADMIN_EMAILS one (no Remove; the API refuses),
// one named (the same words for an address nobody has), waiting for their password reset, removed, named again and
// switched on; with the backend restarted without that ADMIN_EMAILS address, the last super manager can't remove
// themselves; restarted with a tiny SPACE_QUOTA_BYTES, an import merged into a full Club: "no room for more games"
// (413 quota_exceeded, the security review's 2026-12-07 change) - the room its games take shown by the serial; 🧮 the ratings checked and settled; no email, token or import id in any page's address after landing;
// hostile names never run; no page errors.
// usage: node tests/probe_clubs_pages.js [screenshot dir]   (needs `cd accounts && npm ci` once; puppeteer-core from tests/node_modules -
// in a worktree without it, NODE_PATH=<the main checkout>/tests/node_modules). Never 4173/4174 (the owner's Mac app).
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const SITE = path.resolve(process.env.PMC_SITE || REPO);
const PORT = Number(process.env.CLUBS_PORT) || 5410;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const ADMIN_EMAIL = "boss.clubs@example.com";
const OUT = process.argv[2];
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the backend ----
let server = null, serverLog = "";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-clubs-probe-"));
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
// a pool day as the server works it out when none is sent (the UTC date of the time - 5 h)
const poolDay = (ms) => new Date(ms - 5 * 3600 * 1000).toISOString().slice(0, 10);

(async () => {
  let browser = null;
  const errors = [], contexts = [], navigations = [], requests = [];
  try {
    await startBackend(ADMIN_EMAIL);
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    async function fresh(user) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      await ctx.overridePermissions(ORIGIN, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]).catch(() => {});
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(pg.url() + ": " + e.message));
      pg.on("console", (m) => {
        if (m.type() === "error" && !/Failed to load resource: the server responded with a status of [45]\d\d/.test(m.text())) errors.push(pg.url() + ": console " + m.text());
      });
      pg.on("dialog", (d) => { errors.push("a dialog: " + d.type() + " " + d.message()); d.dismiss().catch(() => {}); });
      pg.on("framenavigated", (f) => { if (f === pg.mainFrame()) navigations.push(f.url()); });
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        requests.push({ url: u, page: pg });
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:")) return r.respond({ status: 204, body: "" });
        if (r.isNavigationRequest() && ["/index.html", "/play"].includes(new URL(u).pathname)) return r.respond({ status: 200, contentType: "text/html", body: "<!doctype html><title>Scoreboard</title><p id=board>scoreboard</p>" });
        r.continue();
      });
      if (user) await pg.setCookie({ name: "pmc_session", value: user.sid, url: ORIGIN });
      return pg;
    }
    const go = (pg, p) => pg.goto(ORIGIN + "/" + p, { waitUntil: "networkidle0" });
    const here = (pg) => pg.evaluate(() => location.pathname + location.search + location.hash);
    async function type(pg, sel, v) { await pg.$eval(sel, (el) => { el.value = ""; }); if (v) await pg.type(sel, v); }
    async function waitText(pg, sel, re, timeout) {
      await pg.waitForFunction((s, src, flags) => { const e = document.querySelector(s); return e && new RegExp(src, flags).test(e.textContent); }, { timeout: timeout || 8000 }, sel, re.source, re.flags).catch(() => {});
      return pg.$eval(sel, (e) => e.textContent).catch(() => "");
    }
    async function openManage(pg) {
      await go(pg, "manage");
      await pg.waitForFunction(() => location.pathname !== "/manage" || (document.getElementById("loading").hidden && !document.getElementById("createCard").hidden), { timeout: 8000 }).catch(() => {});
    }
    async function openClub(pg, name) {
      const ok = await pg.evaluate((n) => { const b = [...document.querySelectorAll("#spaceList button.open-row")].find((x) => x.querySelector(".row-title").textContent === n); if (b) b.click(); return !!b; }, name);
      if (!ok) return false;
      await pg.waitForFunction((n) => { const h = document.getElementById("sp-name"); return h && h.textContent === n && !document.getElementById("spaceView").hidden; }, { timeout: 8000 }, name).catch(() => {});
      // (its players and sessions read after the Club itself)
      await pg.waitForFunction(() => !/Loading/.test(document.querySelector("#spaceCard [data-block=roster]").textContent) && !/Loading/.test(document.querySelector("#spaceCard [data-block=sessions]").textContent), { timeout: 8000 }).catch(() => {});
      return true;
    }
    async function clickButton(pg, scope, label) {
      return pg.evaluate((scope, label) => {
        const b = [...document.querySelectorAll(scope + " button")].find((x) => x.textContent.trim() === label && !x.closest("[hidden]") && !x.disabled);
        if (b) b.click();
        return !!b;
      }, scope, label);
    }
    const confirmText = (pg) => pg.$eval(".confirm p", (p) => p.textContent).catch(() => null);
    async function confirmYes(pg) { await pg.click(".confirm button[type=submit]"); await sleep(150); }
    const block = (b) => "#spaceCard [data-block=" + b + "]";
    // 🔄 Refresh in the open Club, and wait until it's all read again (a block redrawn meanwhile would drop a question)
    async function refreshPanel(pg) {
      await pg.click("#spaceCard .toolbar button.secondary");
      await pg.waitForFunction(() => !document.querySelector("#spaceCard .toolbar button.secondary").disabled, { timeout: 8000 }).catch(() => {});
      await sleep(150);
    }
    async function blockNote(pg, b, re) { return waitText(pg, block(b) + " > p.status", re); }
    async function topNote(pg, re) { return waitText(pg, "#spaceCard > p.status", re); }
    const rosterRows = (pg) => pg.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=roster] ul.roster > li")].map((li) => ({
      name: li.querySelector(".row-title").textContent, id: li.getAttribute("data-player"), text: li.textContent,
      contact: (li.querySelector(".contact") || {}).textContent || null, buttons: [...li.querySelectorAll(":scope > .row-actions button")].map((b) => b.textContent)
    })));
    async function rosterButton(pg, name, label) {
      return pg.evaluate((name, label) => {
        const li = [...document.querySelectorAll("#spaceCard [data-block=roster] ul.roster > li")].find((x) => x.querySelector(".row-title").textContent === name);
        const b = li && [...li.querySelectorAll(":scope > .row-actions button")].find((x) => x.textContent === label);
        if (b) b.click();
        return !!b;
      }, name, label);
    }
    async function waitRoster(pg, name) {
      await pg.waitForFunction((n) => [...document.querySelectorAll("#spaceCard [data-block=roster] ul.roster .row-title")].some((t) => t.textContent === n), { timeout: 8000 }, name).catch(() => {});
    }
    async function shot(pg, name) {
      if (!OUT) return;
      for (const w of [390, 1200]) {
        await pg.setViewport({ width: w, height: w === 390 ? 844 : 900 });
        await sleep(150);
        await pg.screenshot({ path: path.join(OUT, "clubs_" + name + "_" + w + ".png"), fullPage: true });
      }
      await pg.setViewport({ width: 1200, height: 900 });
    }
    const pwned = (pg) => pg.evaluate(() => ({ flag: window.__pwned || null, img: document.querySelectorAll("img[src='x'], img[src='y']").length }));

    // ---- the people and their Clubs ----
    // (each word capitalised, 40 characters at most: as a scoreboard writes a player's name, which ➕ Add players does too)
    const HOSTILE_PLAYER = "<img Src=x Onerror=\"__pwned='pl'\">Hal";
    const HOSTILE_IMPORT = "<img src=y onerror=\"window.__pwned='import'\">Zoe";
    const bill = await makeUser("Bill Owner", "bill.clubs@example.com", "corner pocket at Bill's");
    const bob = await makeUser("Bob Bar", "bob.clubs@example.com", "the bar table is short");
    const mona = await makeUser("Mona Manager", "mona.clubs@example.com", "eight ball corner pocket");
    const pete = await makeUser("Pete Player", "pete.clubs@example.com", "corner pocket bank shot");
    const admin = await makeUser("Site Admin", ADMIN_EMAIL, "the boss's own first pass");
    const sue = await makeUser("Sue Super", "sue.clubs@example.com", "a second pair of hands");
    const EMAILS = [bill, bob, mona, pete, admin, sue].map((u) => u.email).concat(["luc@example.com", "dana@example.com", "dana.new@example.com", "nobody.clubs@example.com"]);
    const mk = async (u, name) => { const r = await call(u, "POST", "spaces", { name }); if (r.status !== 201) throw new Error("space " + name + ": " + r.status); return r.data.space; };
    const A = await mk(bill, "Bill's Club"), B = await mk(bob, "Bar Club"), A2 = await mk(bill, "Bill's Thursday");
    // (the Clubs made three days ago, straight in the probe's own database - 2026-12-09, A2: a game dated before its
    // Club existed is refused, and the games below are yesterday's and today's)
    { const { DatabaseSync } = require("node:sqlite"); const sq = new DatabaseSync(path.join(tmp, "accounts.sqlite")); sq.prepare("UPDATE spaces SET created_at = created_at - ?").run(3 * 86400000); sq.close(); }
    check("(three Clubs made through the API, each with its serial number: C-000001, C-000002, C-000003)", A.serial === "C-000001" && B.serial === "C-000002" && A2.serial === "C-000003", [A.serial, B.serial, A2.serial]);
    await call(pete, "POST", "spaces/join", { inviteCode: A.inviteCode });
    const add = async (u, space, body) => { const r = await call(u, "POST", "spaces/" + space + "/players", body); if (r.status !== 201 && r.status !== 200) throw new Error("add " + body.name + ": " + r.status + " " + JSON.stringify(r.data)); return r.data.player.playerId; };
    const lucB = await add(bob, B.id, { name: "Luc", email: "luc@example.com", phone: "+1 555 010 1234" });
    const danaA2 = await add(bill, A2.id, { name: "Dana", email: "dana@example.com" });
    await add(bill, A2.id, { name: "Eve" });

    // ---- the serial number: discreet, by the Club's name; in the list ----
    const b = await fresh(bill);
    await openManage(b);
    const listRows = await b.evaluate(() => [...document.querySelectorAll("#spaceList button.open-row")].map((x) => ({ name: x.querySelector(".row-title").textContent, serial: (x.querySelector(".serial") || {}).textContent || "" })));
    check("/manage: each Club in the list with its serial number, small (“№ C-000001”)", listRows.some((x) => x.name === "Bill's Club" && x.serial === "№ C-000001") && listRows.some((x) => x.name === "Bill's Thursday" && x.serial === "№ C-000003"), listRows);
    await openClub(b, "Bill's Club");
    const serialLine = await b.evaluate(() => { const s = document.getElementById("sp-serial"), t = s.querySelector(".serial"); return { text: t.textContent, use: s.querySelector(".serial-use").textContent, hidden: s.hidden, size: parseFloat(getComputedStyle(t).fontSize), title: parseFloat(getComputedStyle(document.getElementById("sp-name")).fontSize) }; });
    check("…the Club opened: “Club № C-000001” under its name - small (well under the name's size); beside it, as small, the room its games take (“games: 0 KB of 50 MB”)", serialLine.text === "Club № C-000001" && serialLine.use === "games: 0 KB of 50 MB" && !serialLine.hidden && serialLine.size < serialLine.title * 0.7, serialLine);
    await clickButton(b, "#sp-serial", "Copy");
    let s = await topNote(b, /copied|selected/);
    const clip = await b.evaluate(() => navigator.clipboard.readText().catch(() => null));
    check("…Copy: “Club number C-000001 copied.” - the number on the clipboard", s === "Club number C-000001 copied." && (clip === null || clip === "C-000001"), { s, clip });
    const blocks = await b.evaluate(() => ["roster", "sessions", "leaderboard"].map((n) => !document.querySelector("#spaceCard [data-block=" + n + "]").hidden));
    check("…its Players, Sessions and games, and Leaderboard blocks", blocks.every(Boolean), blocks);

    // ---- ➕ a player: the same email AND phone as Bob's Luc - the same player, automatically ----
    // (🌙 Tonight sits above Players since 2026-12-09 - D1: left out of the order looked at)
    const addBlock = await b.evaluate(() => { const sec = document.querySelector("#spaceCard [data-block=contacts]"); return { order: [...document.querySelectorAll("#spaceCard section.block")].map((x) => x.getAttribute("data-block")).filter((x) => x !== "tonight").slice(2, 4).join(), title: sec.querySelector("h3").textContent, help: sec.querySelector("p.help").textContent, form: !!sec.querySelector("form.add-player"), labels: [...sec.querySelectorAll("form.add-player label")].map((l) => l.textContent).join(" | ") }; });
    check("➕ Add players, right under Players: “A name is enough - no email or phone number needed.”, the form - Player's name | Email (optional) | Phone (optional)",
      addBlock.order === "roster,contacts" && addBlock.title === "➕ Add players" && addBlock.help.startsWith("A name is enough - no email or phone number needed.") && addBlock.form && addBlock.labels === "Player's name | Email (optional) | Phone (optional)", addBlock);
    await type(b, "#sp-add-name", "Lucas");
    await type(b, "#sp-add-email", "luc@example.com");
    await type(b, "#sp-add-phone", "+1 (555) 010-1234");
    await b.click("#spaceCard form.add-player button[type=submit]");
    // (2026-12-09, A6.1: Luc plays at Bob's, which Bill doesn't manage - his place waits for Bob's Accept)
    s = await blockNote(b, "contacts", /asked/);
    let rows = await rosterRows(b);
    let lucas = rows.find((x) => x.name === "Lucas");
    check("➕ add “Lucas” with Luc's email and phone (he plays at Bob's): no candidates to pick from (Bob's Club isn't Bill's) - the same player, ⏳ waiting: “Lucas plays in another Club: asked…”, no contact details meanwhile",
      s === "Lucas plays in another Club: asked. They join this roster once they - or that Club's owner - accept." && lucas && lucas.id === lucB && /⏳ Waiting for their Accept/.test(lucas.text) && lucas.contact === null && !(await b.$("#spaceCard .picker")), { s, rows });
    const accepted = await call(bob, "POST", "players/" + lucB + "/roster-requests/" + A.id + "/accept", {});
    await b.evaluate(() => [...document.querySelectorAll("#spaceCard button")].find((x) => x.textContent === "🔄 Refresh").click());
    await b.waitForFunction(() => [...document.querySelectorAll("#spaceCard [data-block=roster] ul.roster > li")].some((li) => /Lucas/.test(li.textContent) && /luc@example\.com/.test(li.textContent)), { timeout: 8000 }).catch(() => {});
    lucas = (await rosterRows(b)).find((x) => x.name === "Lucas");
    check("…Bob accepts: his row has the contact details the server gives the Club's managers (luc@example.com · +15550101234); the form emptied", accepted.status === 200 && lucas && lucas.contact === "luc@example.com · +15550101234" && !(await b.$eval("#sp-add-name", (i) => i.value)), { accepted, lucas });
    // a name matching a player of Bill's other Club: the candidates
    await type(b, "#sp-add-name", "Dana");
    await b.click("#spaceCard form.add-player button[type=submit]");
    await b.waitForSelector("#spaceCard .picker", { timeout: 8000 }).catch(() => {});
    const picker = await b.evaluate(() => { const p = document.querySelector("#spaceCard .picker"); return p && { ask: p.querySelector("p").textContent, rows: [...p.querySelectorAll("ul.rows > li")].map((li) => li.textContent), buttons: [...p.querySelectorAll("button")].map((x) => x.textContent) }; });
    check("➕ add “Dana” (no email or phone): “Is Dana one of these players?” - Dana of Bill's Thursday (same name, “Plays in Bill's Thursday (C-000003)”, her email), This is them / No - a new player / Cancel",
      picker && picker.ask === "Is Dana one of these players?" && picker.rows.length === 1 && /same name/.test(picker.rows[0]) && picker.rows[0].includes("Plays in Bill's Thursday (C-000003)") && picker.rows[0].includes("dana@example.com") && picker.buttons.join() === "This is them,No - a new player,Cancel", picker);
    await clickButton(b, "#spaceCard .picker", "This is them");
    s = await blockNote(b, "contacts", /on the roster now/);
    rows = await rosterRows(b);
    check("…This is them: “Dana is on the roster now, with their history.” - the same player as at Bill's Thursday", s === "Dana is on the roster now, with their history." && rows.some((x) => x.name === "Dana" && x.id === danaA2) && !(await b.$("#spaceCard .picker")), { s, rows });
    await type(b, "#sp-add-name", "Eve");
    await b.click("#spaceCard form.add-player button[type=submit]");
    await b.waitForSelector("#spaceCard .picker", { timeout: 8000 }).catch(() => {});
    await clickButton(b, "#spaceCard .picker", "No - a new player");
    s = await blockNote(b, "contacts", /on the roster now/);
    rows = await rosterRows(b);
    check("➕ “Eve” (an Eve at Bill's Thursday): No - a new player - “Eve is on the roster now, as a new player.” (a new player, not Thursday's Eve)", s === "Eve is on the roster now, as a new player." && rows.some((x) => x.name === "Eve"), { s, rows });
    await type(b, "#sp-add-name", HOSTILE_PLAYER);
    await b.click("#spaceCard form.add-player button[type=submit]");
    s = await blockNote(b, "contacts", /on the roster now/);
    await waitRoster(b, HOSTILE_PLAYER);
    check("➕ a hostile name: added and drawn as text (its own bold <bdi>), nothing run", s === HOSTILE_PLAYER + " is on the roster now, as a new player." && (await rosterRows(b)).some((x) => x.name === HOSTILE_PLAYER) && !(await pwned(b)).flag && !(await pwned(b)).img, { s, p: await pwned(b) });
    await type(b, "#sp-add-name", "eve");
    await b.click("#spaceCard form.add-player button[type=submit]");
    await b.waitForSelector("#spaceCard .picker", { timeout: 8000 }).catch(() => {});
    const here2 = await b.evaluate(() => { const p = document.querySelector("#spaceCard .picker"); return p ? [...p.querySelectorAll("ul.rows > li")].map((li) => li.textContent) : []; });
    await clickButton(b, "#spaceCard .picker", "No - a new player");
    s = await waitText(b, "#sp-add-name-error", /name/);
    check("…“eve” again: the candidates say who is “Already on this roster”; a new one with a name taken here: under the field - “Another player in this Club has that name.”", here2.some((t) => /Already on this roster/.test(t)) && s === "Another player in this Club has that name.", { here2, s });
    await type(b, "#sp-add-name", "");
    // (each one on the Club's scoreboard list too - its state document's players - as the app adds one: off the table)
    const stateDoc = (await call(bill, "POST", "spaces/" + A.id + "/docs/get", { keys: ["poolMasterCounter.state.v2"] })).data.docs.find((d) => d.key === "poolMasterCounter.state.v2");
    const boardPlayers = stateDoc && !stateDoc.deleted ? JSON.parse(stateDoc.value).players : [];
    // (Lucas, who waited for Bob's Accept, isn't put on the board by the add - 2026-12-09)
    check("…each one added is on the Club's scoreboard too (its players: Dana, Eve, the hostile name - off the table, no team)", ["Dana", "Eve", HOSTILE_PLAYER].every((n) => boardPlayers.some((p) => p.name === n && p.playing === false && p.teamId === null)) && boardPlayers.filter((p) => p.name === "Eve").length === 1, boardPlayers.map((p) => p.name));

    // ---- ✏️ contact details: allowed (Bill manages every Club Dana is in) and refused (Lucas also plays at Bob's) ----
    await rosterButton(b, "Dana", "Edit…");
    await b.waitForSelector("#spaceCard form.player-edit", { timeout: 5000 }).catch(() => {});
    await type(b, "#sp-edit-email", "dana.new@example.com");
    await b.click("#spaceCard form.player-edit button[type=submit]");
    s = await blockNote(b, "roster", /saved/);
    rows = await rosterRows(b);
    // (2026-12-09, A5.2: a new email counts once the link sent to it is confirmed)
    check("✏️ Dana's email changed (Bill manages both of her Clubs): “Dana: saved. … waiting for confirmation at d***@example.com.” - her row says so",
      s === "Dana: saved. The new email counts once it's confirmed: waiting for confirmation at d***@example.com." && rows.find((x) => x.name === "Dana").contact === "dana@example.com" && /Waiting for confirmation at d\*\*\*@example\.com/.test(rows.find((x) => x.name === "Dana").text), { s, dana: rows.find((x) => x.name === "Dana") });
    let danaLink = null;
    for (let i = 0; i < 40 && !danaLink; i++) {
      const m = (await (await fetch(API + "/dev/outbox?to=dana.new%40example.com")).json()).messages.find((x) => x.kind === "player-email-confirm");
      if (m) danaLink = m.link; else await sleep(100);
    }
    const confirmed = await call(null, "POST", "players/email/confirm", { token: new URL(danaLink).searchParams.get("token") });
    check("…its link confirmed: the new address is hers", confirmed.status === 200 && (await call(bill, "GET", "spaces/" + A.id + "/players")).data.players.find((x) => x.name === "Dana").contact.email === "dana.new@example.com", confirmed);
    await rosterButton(b, "Lucas", "Edit…");
    await b.waitForSelector("#spaceCard form.player-edit", { timeout: 5000 }).catch(() => {});
    const editHint = await b.$eval("#spaceCard form.player-edit .hint", (e) => e.textContent).catch(() => "");
    await type(b, "#sp-edit-phone", "+1 555 999 0000");
    await b.click("#spaceCard form.player-edit button[type=submit]");
    s = await waitText(b, "#spaceCard form.player-edit p.status", /super manager/);
    check("✏️ Lucas's phone (he also plays at Bob's): refused in the form - “This player also plays in Clubs you don't manage: only a super manager can change their contact details.” (the hint said so)",
      s === "This player also plays in Clubs you don't manage: only a super manager can change their contact details." && /only the owner of all their Clubs/.test(editHint), { s, editHint });
    check("…his phone unchanged (the API)", (await call(bill, "GET", "spaces/" + A.id + "/players")).data.players.find((x) => x.playerId === lucB).contact.phone === "+15550101234");
    await clickButton(b, "#spaceCard form.player-edit", "Cancel");
    await rosterButton(b, "Lucas", "Edit…");
    await b.waitForSelector("#spaceCard form.player-edit", { timeout: 5000 }).catch(() => {});
    await type(b, "#sp-edit-name", "Lucas L");
    await b.click("#spaceCard form.player-edit button[type=submit]");
    s = await blockNote(b, "roster", /Lucas L: saved/);
    rows = await rosterRows(b);
    check("…his name in this Club, though: “Lucas L: saved.” (Bob's Club still says Luc)", s === "Lucas L: saved." && rows.some((x) => x.name === "Lucas L") && (await call(bob, "GET", "spaces/" + B.id + "/players")).data.players.some((x) => x.name === "Luc"), { s });

    // ---- 🔗 merge two players (allowed), and one refused ----
    const pet1 = await add(bill, A.id, { name: "Pete" });
    const pet2 = await add(bill, A.id, { name: "Petey" });
    await refreshPanel(b);
    await waitRoster(b, "Petey");
    await rosterButton(b, "Petey", "Merge…");
    await b.waitForSelector("#spaceCard form.player-merge", { timeout: 5000 }).catch(() => {});
    const mergeQ = await b.$eval("#spaceCard form.player-merge p", (p) => p.textContent).catch(() => "");
    // (2026-12-09, safe merges - tests/probe_merge_safety.js: nobody picked beforehand, both players' facts, then a
    // second press naming both)
    const mergeTwice = async (into) => {
      await b.select("#sp-merge-into", into);
      await b.waitForFunction(() => document.querySelectorAll("#spaceCard form.player-merge .merge-fact").length === 2, { timeout: 5000 }).catch(() => {});
      await b.click("#spaceCard form.player-merge button[type=submit]");
      await waitText(b, "#spaceCard form.player-merge p.status", /Every game of/);
      await b.click("#spaceCard form.player-merge button[type=submit]");
    };
    await mergeTwice(pet1);
    s = await blockNote(b, "roster", /one player now/);
    rows = await rosterRows(b);
    check("🔗 Petey → Merge…: asks in the page (“…It can be undone (↺ Un-merge) for 30 days.”), Pete picked and confirmed: “Petey and Pete are one player now: Pete. ↺ Un-merge is under Pete for 30 days.” - Petey gone",
      /^Is Petey the same person as another player\? .*It can be undone \(↺ Un-merge\) for 30 days\.$/.test(mergeQ) && s === "Petey and Pete are one player now: Pete. ↺ Un-merge is under Pete for 30 days." && !rows.some((x) => x.name === "Petey") && rows.some((x) => x.name === "Pete" && x.id === pet1), { mergeQ, s });
    await rosterButton(b, "Lucas L", "Merge…");
    await b.waitForSelector("#spaceCard form.player-merge", { timeout: 5000 }).catch(() => {});
    const danaId = rows.find((x) => x.name === "Dana").id;
    await mergeTwice(danaId);
    s = await waitText(b, "#spaceCard form.player-merge p.status", /super manager/);
    check("🔗 Lucas L into Dana: refused (Lucas plays at Bob's) - “Only the owner of every Club these players are on, or a super manager, can merge them or undo a merge. Ask the owner.”", s === "Only the owner of every Club these players are on, or a super manager, can merge them or undo a merge. Ask the owner.", s);
    await clickButton(b, "#spaceCard form.player-merge", "Cancel");
    check("…no dialog was used", !errors.some((e) => /a dialog/.test(e)));

    // ---- sessions and games (seeded through the API: games come from the app's devices), a game taken back ----
    const now = Date.now();
    const rec = async (w, l, at, scores, cid) => {
      const r = await call(bill, "POST", "spaces/" + A.id + "/games", { clientId: cid, ts: new Date(at).toISOString(), day: poolDay(at), gameType: "9ball", gameLabel: "9-Ball", unit: "rack", target: 3, winners: [w], losers: [l], ...(scores ? { details: { scores } } : {}) });
      if (r.status !== 201) throw new Error("game: " + r.status + " " + JSON.stringify(r.data));
      return r.data.game;
    };
    const day1 = now - 26 * 3600 * 1000, day2 = now - 2 * 3600 * 1000;
    await rec(lucB, pet1, day1, null, "probe:g1");
    const g2 = await rec(danaId, lucB, day2 - 60000, { [danaId]: 3, [lucB]: 1 }, "probe:g2");
    await rec(pet1, danaId, day2, null, "probe:g3");
    await refreshPanel(b);
    await b.waitForFunction(() => document.querySelectorAll("#spaceCard ul.sessions > li").length >= 2, { timeout: 8000 }).catch(() => {});
    const sessions = await b.evaluate(() => [...document.querySelectorAll("#spaceCard ul.sessions > li")].map((li) => ({ id: li.getAttribute("data-session"), text: li.textContent, buttons: [...li.querySelectorAll(":scope > .row-actions button")].map((x) => x.textContent) })));
    check("Sessions and games: the two day sessions, newest first - its date, “Day”, “2 games”; Show the games / Label…", sessions.length === 2 && /Day/.test(sessions[0].text) && /2 games/.test(sessions[0].text) && /1 game/.test(sessions[1].text) && sessions[0].buttons.slice(0, 2).join() === "Show the games,Label…", sessions); // (and 🗑 Take back all N games… since 2026-12-09, A12.3)
    const facts = await b.$eval("#spaceCard .facts", (e) => e.textContent);
    check("…the Club's facts count its games (“3 games”)", /3 games/.test(facts), facts);
    await clickButton(b, "#spaceCard ul.sessions > li:first-child > .row-actions", "Show the games");
    await b.waitForFunction(() => document.querySelectorAll("#spaceCard ul.sessions > li:first-child ul.games > li").length === 2, { timeout: 8000 }).catch(() => {});
    const games = () => b.evaluate(() => [...document.querySelectorAll("#spaceCard ul.sessions > li:first-child ul.games > li")].map((li) => ({ id: li.getAttribute("data-game"), line: li.querySelector(".game-line").textContent, sub: li.querySelector(".row-sub").textContent, voided: li.classList.contains("voided"), buttons: [...li.querySelectorAll("button")].map((x) => x.textContent) })));
    let gl = await games();
    check("…Show the games: newest first - “Pete beat Dana”, “Dana beat Lucas L3–1” (the score), each with its game type and time, Take back… and Change winner… (a manager - 2026-12-09, D1.4)",
      gl.length === 2 && gl[0].line === "Pete beat Dana" && gl[1].line === "Dana beat Lucas L3–1" && /9-Ball · /.test(gl[1].sub) && gl.every((x) => x.buttons.join() === "Take back…,Change winner…"), gl);
    await b.evaluate((gid) => [...document.querySelector("#spaceCard li[data-game='" + gid + "']").querySelectorAll("button")].find((x) => x.textContent === "Take back…").click(), g2.id);
    const voidQ = await confirmText(b);
    // (a reason asked since 2026-12-09, A3 - the players of the game see it)
    await b.type("form.confirm input[type=text]", "Wrong winner");
    await confirmYes(b);
    s = await blockNote(b, "sessions", /taken back/);
    await b.waitForFunction((gid) => { const li = document.querySelector("#spaceCard li[data-game='" + gid + "']"); return li && li.classList.contains("voided"); }, { timeout: 8000 }, g2.id).catch(() => {});
    gl = await games();
    check("…Take back…: asks first (“Take back this game - Dana beat Lucas L? It stops counting for the Leaderboard and the ratings.”) - “Game taken back: it doesn't count any more.”, the game marked “Taken back”, its only button “↺ Put it back” (the owner's - 2026-12-09, A3)",
      voidQ === "Take back this game - Dana beat Lucas L? It stops counting for the Leaderboard and the ratings." && s === "Game taken back: it doesn't count any more." && gl.find((x) => x.id === g2.id).voided && /Taken back/.test(gl.find((x) => x.id === g2.id).line) && gl.find((x) => x.id === g2.id).buttons.join() === "↺ Put it back", { voidQ, s, gl });
    check("…voided on the server", (await call(bill, "GET", "spaces/" + A.id + "/games/" + g2.id)).data.game.voided === true);
    // a new session and its label
    await b.select("#sp-session-kind", "tournament");
    await type(b, "#sp-session-label", "Friday cup");
    await b.click("#spaceCard form.add-session button[type=submit]");
    s = await blockNote(b, "sessions", /Session added/);
    // (a session with no game that counts is tucked away since 2026-12-09, A12.3: "Show the empty session")
    await b.waitForFunction(() => [...document.querySelectorAll("#spaceCard [data-block=sessions] button")].some((x) => /^Show (the )?empty session/.test(x.textContent)), { timeout: 8000 }).catch(() => {});
    await b.evaluate(() => { const x = [...document.querySelectorAll("#spaceCard [data-block=sessions] button")].find((y) => /^Show (the )?empty session/.test(y.textContent)); if (x) x.click(); });
    await b.waitForFunction(() => [...document.querySelectorAll("#spaceCard ul.sessions .row-title")].some((t) => t.textContent === "Friday cup"), { timeout: 8000 }).catch(() => {});
    const cup = await b.evaluate(() => { const li = [...document.querySelectorAll("#spaceCard ul.sessions > li")].find((x) => x.querySelector(".row-title").textContent === "Friday cup"); return li && li.textContent; });
    check("＋ New session (Tournament, “Friday cup”): “Session added.” - listed under its label, “Tournament”, 0 games", s === "Session added." && cup && /Tournament/.test(cup) && /0 games/.test(cup), { s, cup });
    await b.evaluate(() => { const li = [...document.querySelectorAll("#spaceCard ul.sessions > li")].find((x) => x.querySelector(".row-title").textContent === "Friday cup"); [...li.querySelectorAll("button")].find((x) => x.textContent === "Label…").click(); });
    await b.waitForSelector("#spaceCard ul.sessions form.confirm input", { timeout: 5000 }).catch(() => {});
    await b.$eval("#spaceCard ul.sessions form.confirm input", (i) => { i.value = ""; });
    await b.type("#spaceCard ul.sessions form.confirm input", "Friday cup final");
    await b.click("#spaceCard ul.sessions form.confirm button[type=submit]");
    s = await blockNote(b, "sessions", /Saved/);
    check("…Label…: renamed “Friday cup final” - “Saved.”", s === "Saved." && (await b.evaluate(() => [...document.querySelectorAll("#spaceCard ul.sessions .row-title")].some((t) => t.textContent === "Friday cup final"))), s);

    // ---- the Club's Leaderboard: the server's; the game taken back doesn't count ----
    await clickButton(b, block("leaderboard"), "Show the Leaderboard");
    await b.waitForSelector("#spaceCard table.board tbody tr", { timeout: 8000 }).catch(() => {});
    const board = await b.evaluate(() => ({ help: (document.querySelector("#spaceCard [data-block=leaderboard] p.help") || {}).textContent, head: [...document.querySelectorAll("#spaceCard table.board th")].map((t) => t.textContent), rows: [...document.querySelectorAll("#spaceCard table.board tbody tr")].map((tr) => [...tr.children].map((td) => (td.querySelector("bdi.who") || td).textContent)) }));
    const row = (n) => board.rows.find((r) => r[1] === n);
    check("Leaderboard: #, Player, Rating, Won, Lost, Win rate, All Clubs - Pete 1-1, Lucas L 1-0, Dana 0-1 (the game taken back not counted), Eve 0-0 “–”",
      board.head.join() === "#,Player,Rating,Won,Lost,Win rate,All Clubs" && row("Pete") && row("Pete")[3] === "1" && row("Pete")[4] === "1" && row("Lucas L")[3] === "1" && row("Lucas L")[4] === "0" && row("Dana")[3] === "0" && row("Dana")[4] === "1" && row("Eve")[5] === "–", board);
    // (2026-12-07, the owner: "the leaderboard by Club ... should use the score, events and performances of the players
    // when they were performing in the Club": Rating is the Club's own - its games alone -, All Clubs the one rating)
    const lbApi = (await call(bill, "GET", "spaces/" + A.id + "/leaderboard")).data.players;
    const lbOf = (n) => lbApi.find((x) => x.name === n) || {};
    check("…“" + board.help + "” - Rating the Club's own (Pete " + (row("Pete") || [])[2] + "), All Clubs the one rating (" + (row("Pete") || [])[6] + ")",
      /this Club's games alone, the rating too/.test(board.help || "") && !!lbOf("Pete").club && row("Pete")[2].replace("*", "") === String(Math.round(lbOf("Pete").club.rating)) && row("Pete")[6] === String(Math.round(lbOf("Pete").rating)), { board, pete: lbOf("Pete") });
    check("…a hostile name in it as text", board.rows.some((r) => r[1] === HOSTILE_PLAYER) && !(await pwned(b)).flag);
    const wideA = await b.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    await b.setViewport({ width: 390, height: 844 });
    await sleep(200);
    const narrow = await b.evaluate(() => ({ page: document.documentElement.scrollWidth, gutter: Math.round(document.getElementById("spaceCard").getBoundingClientRect().left) }));
    await b.setViewport({ width: 1200, height: 900 });
    check("…at 390px nothing scrolls sideways (the table scrolls in its own box), 16px at the sides", !wideA && narrow.page <= 390 && narrow.gutter === 16, narrow);
    await shot(b, "club_owner");

    // ---- a player: the Club's players (no contact details, no buttons), sessions, games (none taken back shown) ----
    const p = await fresh(pete);
    await openManage(p);
    await openClub(p, "Bill's Club");
    const prow = await rosterRows(p);
    check("Pete (a player) opens it: the players - no contact details, no Edit/Merge, no add form", prow.length >= 5 && prow.every((x) => x.contact === null && !x.buttons.length) && !(await p.$("#spaceCard form.add-player")) && !(await p.$("#spaceCard form.add-session")), prow);
    // (today's day session - the Friday cup, started later, is listed above it)
    const today = "#spaceCard ul.sessions > li[data-session='" + sessions[0].id + "']";
    await clickButton(p, today + " > .row-actions", "Show the games");
    await p.waitForFunction((t) => document.querySelectorAll(t + " ul.games > li").length >= 1, { timeout: 8000 }, today).catch(() => {});
    const pgames = await p.evaluate((t) => [...document.querySelectorAll(t + " ul.games > li")].map((li) => li.textContent), today);
    check("…the session's games: “Pete beat Dana” only (the one taken back isn't shown to players), no Take back…", pgames.length === 1 && /Pete beat Dana/.test(pgames[0]) && !/Take back/.test(pgames[0]), pgames);

    // ---- ✉️ a manager invitation waits for Accept (security review 2026-12-07, finding 6) ----
    await go(b, "manage");
    await b.waitForFunction(() => document.getElementById("loading").hidden, { timeout: 8000 }).catch(() => {});
    await openClub(b, "Bill's Thursday");
    await type(b, "#sp-invite-email", mona.email);
    await b.evaluate(() => { const r = document.querySelector("#spaceCard [data-block=invite] input[type=radio][value=manager]"); if (r) r.click(); });
    await b.click("#spaceCard [data-block=invite] button[type=submit]");
    s = await blockNote(b, "invite", /Invitation saved/);
    check("✉️ Bill invites Mona as a manager: “…whoever signs in with it can accept it under “Invitations for you”.”", s === "Invitation saved for 14 days. We'll email that address; whoever signs in with it can accept it under “Invitations for you”.", s);
    const m = await fresh(mona);
    await openManage(m);
    await m.waitForFunction(() => !document.getElementById("invitesCard").hidden, { timeout: 8000 }).catch(() => {});
    const inv = await m.evaluate(() => ({ list: [...document.querySelectorAll("#spaceList .row-title")].map((t) => t.textContent), invites: [...document.querySelectorAll("#inviteList > li")].map((li) => li.textContent) }));
    check("…Mona's /manage: not in it by herself - “Invitations for you”: Bill's Thursday, Manager, “You're invited to help manage it…”, Accept / Decline…",
      !inv.list.includes("Bill's Thursday") && inv.invites.length === 1 && /Bill's Thursday/.test(inv.invites[0]) && /Manager/.test(inv.invites[0]) && /You're invited to help manage it/.test(inv.invites[0]) && /Accept/.test(inv.invites[0]), inv);
    await clickButton(m, "#inviteList", "Accept");
    s = await waitText(m, "#status", /You're in/);
    await m.waitForFunction(() => [...document.querySelectorAll("#spaceList .row-title")].some((t) => t.textContent === "Bill's Thursday"), { timeout: 8000 }).catch(() => {});
    const mrows = await m.evaluate(() => [...document.querySelectorAll("#spaceList button.open-row")].map((x) => x.textContent));
    check("…Accept: “You're in Bill's Thursday now.” - in her list as Manager", s === "You're in Bill's Thursday now." && mrows.some((t) => /Bill's Thursday/.test(t) && /Manager/.test(t)), { s, mrows });

    // ---- 🤝 a hand-over: offered → declined; offered → cancelled; offered → accepted (from the Club's page) ----
    const monaId = (await call(bill, "GET", "spaces/" + A2.id)).data.space.members.find((x) => x.email === mona.email).userId;
    async function offer() {
      await refreshPanel(b);
      await b.waitForFunction(() => document.querySelectorAll("#sp-transfer option").length > 0, { timeout: 8000 }).catch(() => {});
      await b.select("#sp-transfer", monaId);
      await clickButton(b, block("settings"), "Hand over…");
      const q = await confirmText(b);
      await confirmYes(b);
      return { q, note: await blockNote(b, "settings", /Offered to/) };
    }
    let o = await offer();
    check("🤝 Bill offers Bill's Thursday to Mona: “Offer Bill's Thursday to Mona Manager? Once they accept, they own it and you become a manager.” - “Offered to Mona Manager…”",
      o.q === "Offer Bill's Thursday to Mona Manager? Once they accept, they own it and you become a manager." && o.note === "Offered to Mona Manager. They'll find it on their Clubs page and have 14 days to accept.", o);
    await openManage(m);
    await m.waitForFunction(() => !document.getElementById("handoversCard").hidden, { timeout: 8000 }).catch(() => {});
    const card = await m.evaluate(() => [...document.querySelectorAll("#handoverList > li")].map((li) => ({ text: li.textContent, buttons: [...li.querySelectorAll("button")].map((x) => x.textContent) })));
    check("…Mona's “Clubs offered to you”: Bill's Thursday, № C-000003, “Its owner wants to hand it to you, until …”, Accept the Club / Decline… / Open the Club",
      card.length === 1 && /Bill's Thursday/.test(card[0].text) && /№ C-000003/.test(card[0].text) && /Its owner wants to hand it to you, until/.test(card[0].text) && card[0].buttons.join() === "Accept the Club,Decline…,Open the Club", card);
    await clickButton(m, "#handoverList", "Decline…");
    const decQ = await confirmText(m);
    await confirmYes(m);
    s = await waitText(m, "#handoversStatus", /declined/);
    check("…Decline…: asks first (“Decline Bill's Thursday? It stays with its owner.”) - “Hand-over declined: the Club stays with its owner.”, no offer left", decQ === "Decline Bill's Thursday? It stays with its owner." && s === "Hand-over declined: the Club stays with its owner." && (await m.$eval("#handoverList", (e) => e.children.length)) === 0, { decQ, s });
    o = await offer();
    const waiting = await waitText(b, "#sp-handover-waiting", /waiting/);
    check("…offered again: “Offered to Mona Manager: waiting for them to accept, until …”", /^Offered to Mona Manager: waiting for them to accept, until /.test(waiting), waiting);
    await clickButton(b, block("settings"), "Cancel the offer…");
    const canQ = await confirmText(b);
    await confirmYes(b);
    s = await blockNote(b, "settings", /cancelled/);
    check("…Cancel the offer…: asks first (“Cancel the offer to Mona Manager?”) - “Offer cancelled.”, the waiting line gone", canQ === "Cancel the offer to Mona Manager?" && s === "Offer cancelled." && !(await b.$("#sp-handover-waiting")), { canQ, s });
    await openManage(m);
    check("…Mona: nothing offered any more", await m.$eval("#handoversCard", (e) => e.hidden));
    await offer();
    await openManage(m);
    await openClub(m, "Bill's Thursday");
    await m.waitForSelector("#sp-handover-offer", { timeout: 8000 }).catch(() => {});
    const offerBox = await m.$eval("#sp-handover-offer", (e) => ({ text: e.querySelector("p").textContent, buttons: [...e.querySelectorAll("button")].map((x) => x.textContent) })).catch(() => null);
    check("…offered once more; Mona opens the Club: “Bill Owner wants to hand you this Club. Accept it to become its owner; they become a manager.” - Accept the Club / Decline…",
      offerBox && offerBox.text === "Bill Owner wants to hand you this Club. Accept it to become its owner; they become a manager." && offerBox.buttons.join() === "Accept the Club,Decline…", offerBox);
    await clickButton(m, "#sp-handover-offer", "Accept the Club");
    s = await blockNote(m, "you", /You own/);
    const mfacts = await m.$eval("#spaceCard .facts", (e) => e.textContent);
    check("…Accept the Club: “You own Bill's Thursday now.” - Owner; Bill a manager", s === "You own Bill's Thursday now." && /Owner/.test(mfacts) && (await call(bill, "GET", "spaces/" + A2.id)).data.space.role === "manager", { s, mfacts });

    // ---- 💾 an import: /manage?import=<id> - the summary, the suggestions, the mapping, the merge ----
    const old = (d, h) => new Date(Date.UTC(2025, 5, d, h)).toISOString();
    const g = (ts, w, l, extra) => Object.assign({ ts, gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: w, opponentNames: l }, extra || {});
    async function stage(label, batch) {
      const imp = await call(bill, "POST", "imports", { label, timeZone: "UTC" });
      if (imp.status !== 201) throw new Error("import: " + imp.status + " " + JSON.stringify(imp.data));
      const r = await call(bill, "POST", "imports/" + imp.data.import.id + "/batches", batch);
      if (r.status !== 200) throw new Error("batch: " + r.status + " " + JSON.stringify(r.data));
      return imp.data.import.id;
    }
    const IMP1 = await stage("Old tablet", {
      contacts: { Lucas: { email: "luc@example.com", phone: "+15550101234" } },
      roster: ["Idle"],
      gameHistory: [g(old(1, 20), ["Lucas"], ["Dana"]), g(old(1, 21), ["Dana"], ["Pete"]), g(old(2, 20), ["Pete"], ["Zed"]), g(old(2, 21), ["Zed"], [HOSTILE_IMPORT]),
        g(old(3, 20), [HOSTILE_IMPORT], ["Lucas"]), g(old(3, 21), ["Lucas"], ["Zed"])]
    });
    const IMP2 = await stage("Garage table", { gameHistory: [g(old(10, 20), ["Quinn"], ["Ray"]), g(old(10, 21), ["Ray"], ["Quinn"])] });
    const IMP3 = await stage("Mistake", { gameHistory: [g(old(12, 20), ["Sol"], ["Tia"])] });
    // the list: my imports waiting
    await openManage(b);
    await b.waitForFunction(() => !document.getElementById("importsCard").hidden, { timeout: 8000 }).catch(() => {});
    const imps = await b.evaluate(() => [...document.querySelectorAll("#importList > li")].map((li) => ({ text: li.textContent, buttons: [...li.querySelectorAll(":scope > .row-actions button")].map((x) => x.textContent) })));
    check("/manage “Your backup imports”: the three waiting - label, “Waiting to be merged”, “Kept until …”, Open and merge / Discard…",
      imps.length === 3 && ["Old tablet", "Garage table", "Mistake"].every((n) => imps.some((x) => x.text.includes(n) && /Waiting to be merged/.test(x.text) && /Kept until/.test(x.text) && x.buttons.join() === "Open and merge,Discard…")), imps);
    // the app's redirect: /manage?import=<id>
    await go(b, "manage?import=" + IMP1);
    await b.waitForFunction(() => !document.getElementById("importView").hidden && document.querySelector("#importSuggest"), { timeout: 8000 }).catch(() => {});
    const at = await here(b), kept = await b.evaluate(() => sessionStorage.getItem("pmcSpaces.import"));
    check("💾 /manage?import=<id> (the app's redirect): the import id out of the address at once (/manage), kept in this tab", at === "/manage" && kept === IMP1, { at, kept });
    const view = await b.evaluate(() => ({
      title: document.getElementById("importTitle").textContent, facts: (document.querySelector("#importBody .import-facts") || {}).textContent,
      help: [...document.querySelectorAll("#importBody > p.help")].map((x) => x.textContent),
      suggest: [...document.querySelectorAll("#importSuggest p")].map((x) => x.textContent), first: (document.querySelector("#importSuggest .first-club") || {}).textContent,
      bold: document.querySelector("#importSuggest .first-club") ? getComputedStyle(document.querySelector("#importSuggest .first-club")).fontWeight : "",
      picked: (document.getElementById("importClub") || {}).value, into: (document.getElementById("importTarget-club") || {}).checked,
      rows: [...document.querySelectorAll("ul.import-players > li")].map((li) => ({ key: li.getAttribute("data-import-key"), name: li.querySelector(".row-title").textContent, text: li.textContent, value: li.querySelector("select").value, nameShown: !li.querySelector(".import-name").hidden }))
    }));
    check("…“Merge a backup into a Club”: 6 players · 6 games · Jun 1, 2025 to Jun 3, 2025; “From Old tablet”; kept until …",
      view.title === "Merge a backup into a Club" && /6 players/.test(view.facts) && /6 games/.test(view.facts) && /Jun 1, 2025 to Jun 3, 2025/.test(view.facts) && view.help.some((x) => x === "From Old tablet") && view.help.some((x) => /^Kept until .*: merge it or discard it before then\.$/.test(x)), view);
    check("…the notice, big and first: “3 of these 5 players are in Bill's Club. № C-000001” (then “1 of these 5 players is in Bill's Thursday.”) - never Bob's Club (Bill doesn't manage it)",
      view.first === "3 of these 5 players are in Bill's Club. № C-000001" && Number(view.bold) >= 700 && view.suggest.some((x) => /^1 of these 5 players is in Bill's Thursday\./.test(x)) && !view.suggest.some((x) => /Bar Club/.test(x)), view.suggest);
    const vr = (k) => view.rows.find((x) => x.key === k) || {};
    check("…“Merge into one of my Clubs”, Bill's Club picked; Lucas matched automatically (same email and phone), Dana and Pete to the players of Bill's Club, Zed and the hostile name new players (with a name field) - no row for “Idle” (no games)",
      view.into && view.picked === A.id && vr("lucas").value === "p:" + lucB && /Matched automatically to .*: the same email and phone\./.test(vr("lucas").text) && vr("dana").value === "p:" + danaId && vr("pete").value === "p:" + pet1 && vr("zed").value === "new" && vr("zed").nameShown && view.rows.length === 5 && !view.rows.some((x) => x.name === "Idle") && view.rows.some((x) => x.name === HOSTILE_IMPORT && x.value === "new"), view.rows);
    check("…the hostile imported name as text", !(await pwned(b)).flag && !(await pwned(b)).img, await pwned(b));
    await b.setViewport({ width: 390, height: 844 });
    await sleep(200);
    const impNarrow = await b.evaluate(() => ({ page: document.documentElement.scrollWidth, gutter: Math.round(document.getElementById("importCard").getBoundingClientRect().left) }));
    await b.setViewport({ width: 1200, height: 900 });
    check("…the import screen at 390px: nothing scrolls sideways, 16px at the sides", impNarrow.page <= 390 && impNarrow.gutter === 16, impNarrow);
    await shot(b, "import");
    const idleNote = await b.evaluate(() => [...document.querySelectorAll("#importBody .hint")].map((x) => x.textContent));
    check("…“Names without games in the backup, left out: 1.”", idleNote.includes("Names without games in the backup, left out: 1."), idleNote);
    await b.click("#importReview");
    await b.waitForSelector("#importBody .confirm", { timeout: 5000 }).catch(() => {});
    const review = await b.evaluate(() => { const c = document.querySelector("#importBody .confirm"); return c && { q: c.querySelector("p").textContent, summary: c.querySelector(".summary-line").textContent, lines: [...c.querySelectorAll("ul.mapping li")].map((li) => li.textContent), yes: c.querySelector("button[type=submit]").textContent }; });
    check("…Review the merge…: “Merge this backup into Bill's Club?” - “Games: 6 · players matched: 3 · new players: 2”, each mapping (“Dana → Dana”, “Zed → a new player, Zed”), Merge now",
      review && review.q === "Merge this backup into Bill's Club?" && review.summary === "Games: 6 · players matched: 3 · new players: 2" && review.lines.includes("Dana → Dana") && review.lines.includes("Zed → a new player, Zed") && review.lines.length === 5 && review.yes === "Merge now", review);
    await confirmYes(b);
    s = await waitText(b, "#importStatus", /Merged into/);
    const result = await b.evaluate(() => (document.getElementById("importResult") || {}).textContent || "");
    check("…Merge now: “Merged into Bill's Club (№ C-000001).” - “Games added: 6 · already recorded: 0 · left out: 0”, “New players: 2 · players matched: 3”; the id gone from the tab",
      s === "Merged into Bill's Club (№ C-000001)." && /Games added: 6 · already recorded: 0 · left out: 0/.test(result) && /New players: 2 · players matched: 3/.test(result) && (await b.evaluate(() => sessionStorage.getItem("pmcSpaces.import"))) === null, { s, result });
    await clickButton(b, "#importBody", "Open the Club");
    await b.waitForFunction(() => !document.getElementById("spaceView").hidden && document.getElementById("sp-name").textContent === "Bill's Club", { timeout: 8000 }).catch(() => {});
    await waitRoster(b, "Zed");
    await b.waitForFunction(() => /From a backup/.test(document.querySelector("#spaceCard [data-block=sessions]").textContent), { timeout: 8000 }).catch(() => {});
    const after = await b.evaluate(() => ({ roster: [...document.querySelectorAll("#spaceCard ul.roster .row-title")].map((t) => t.textContent), sessions: document.querySelector("#spaceCard [data-block=sessions]").textContent }));
    check("…Open the Club: Zed and the hostile name on its roster now, its backup's days as sessions “From a backup”", after.roster.includes("Zed") && after.roster.includes(HOSTILE_IMPORT) && /From a backup/.test(after.sessions), after);

    // a second import: opened signed out (sign in, then back on it), kept as a new Club
    const so = await fresh(null);
    await so.goto(ORIGIN + "/manage?import=" + IMP2, { waitUntil: "networkidle0" });
    await so.waitForFunction(() => location.pathname === "/signin", { timeout: 8000 }).catch(() => {});
    const soAt = await here(so);
    check("💾 the second import's link signed out: to sign in with ?next=/manage - the id in no address", soAt === "/signin?next=%2Fmanage" && !soAt.includes(IMP2), soAt);
    await type(so, "#email", bill.email);
    await type(so, "#password", bill.password);
    await Promise.all([so.waitForNavigation({ waitUntil: "networkidle0" }), so.click("#form button[type=submit]")]);
    await so.waitForFunction(() => !document.getElementById("importView").hidden && document.querySelector("#importSuggest"), { timeout: 8000 }).catch(() => {});
    const soView = await so.evaluate(() => ({ at: location.pathname + location.search, notice: (document.querySelector("#importSuggest") || {}).textContent, facts: (document.querySelector("#importBody .import-facts") || {}).textContent }));
    check("…signed in there: back on /manage, on the import (“2 players · 2 games”) - “None of these players are on the roster of a Club you manage.”", soView.at === "/manage" && /2 players/.test(soView.facts) && /None of these players are on the roster of a Club you manage/.test(soView.notice), soView);
    await so.click("#importTarget-new");
    await type(so, "#importNewName", "Imported Club");
    await so.click("#importReview");
    await so.waitForSelector("#importBody .confirm", { timeout: 5000 }).catch(() => {});
    const q2 = await confirmText(so);
    await confirmYes(so);
    s = await waitText(so, "#importStatus", /Merged into/);
    const newClub = (await call(bill, "GET", "spaces")).data.spaces.find((x) => x.name === "Imported Club");
    check("…“Create a new Club” named “Imported Club”: “Create the Club Imported Club with this backup?” - “Merged into Imported Club (№ C-00000N).”, Bill its owner",
      q2 === "Create the Club Imported Club with this backup?" && newClub && newClub.role === "owner" && s === "Merged into Imported Club (№ " + newClub.serial + ")." && /^C-\d{6}$/.test(newClub.serial), { q2, s, newClub });
    // a third, opened from the list and discarded
    await openManage(b);
    await b.waitForFunction(() => document.querySelectorAll("#importList > li").length > 0, { timeout: 8000 }).catch(() => {});
    await b.evaluate(() => { const li = [...document.querySelectorAll("#importList > li")].find((x) => /Mistake/.test(x.textContent)); [...li.querySelectorAll("button")].find((x) => x.textContent === "Open and merge").click(); });
    await b.waitForFunction(() => !document.getElementById("importView").hidden && document.getElementById("importDiscard"), { timeout: 8000 }).catch(() => {});
    check("💾 the third from “Your backup imports” (Open and merge): its screen, the address still /manage", (await here(b)) === "/manage" && (await b.evaluate(() => /Mistake/.test(document.getElementById("importBody").textContent))));
    await b.click("#importDiscard");
    const discQ = await confirmText(b);
    await confirmYes(b);
    s = await waitText(b, "#status", /discarded/);
    await b.waitForFunction(() => /Earlier imports/.test(document.getElementById("importList").textContent), { timeout: 8000 }).catch(() => {});
    const done = await b.evaluate(() => ({ list: !document.getElementById("listView").hidden, imports: document.getElementById("importList").textContent }));
    check("…Discard…: asks first (“Discard this import? Nothing from it goes into any Club.”) - back on the list: “Import discarded.”; “Earlier imports (3)”: two Merged, one Discarded",
      discQ === "Discard this import? Nothing from it goes into any Club." && s === "Import discarded." && done.list && /Earlier imports \(3\)/.test(done.imports) && /Discarded/.test(done.imports) && /Merged into Bill's Club/.test(done.imports), { discQ, s, done });
    check("…its staged rows gone (the API: discarded)", (await call(bill, "GET", "imports/" + IMP3)).data.import.status === "discarded");
    // someone else's import id
    await go(m, "manage?import=" + IMP1);
    await m.waitForFunction(() => !document.getElementById("importView").hidden && document.getElementById("importStatus").textContent, { timeout: 8000 }).catch(() => {});
    const other = await m.evaluate(() => ({ at: location.pathname + location.search, s: document.getElementById("importStatus").textContent, body: document.getElementById("importBody").textContent, kept: sessionStorage.getItem("pmcSpaces.import") }));
    check("💾 Bill's import id opened by Mona: “This import isn't there…” - nothing of it shown, the id dropped from her tab, the address bare",
      other.s === "This import isn't there: it was discarded, has expired, or was sent from another account." && !other.body && other.kept === null && other.at === "/manage", other);

    // ---- /admin: the serial numbers, a Club found by its serial; super managers; the ratings ----
    await resetPassword(admin, "the boss's new pass");
    const ad = await fresh(admin);
    await go(ad, "admin");
    await ad.waitForFunction(() => !document.getElementById("adminUi").hidden && document.querySelectorAll("#sessionList button.open-row").length > 0, { timeout: 8000 }).catch(() => {});
    const adminRows = await ad.evaluate(() => [...document.querySelectorAll("#sessionList button.open-row")].map((x) => ({ name: x.querySelector(".row-title").textContent, serial: (x.querySelector(".serial") || {}).textContent, text: x.textContent })));
    check("/admin Clubs: each with its serial number (“№ C-000002” for Bar Club) and its games", adminRows.some((x) => x.name === "Bar Club" && x.serial === "№ C-000002") && adminRows.some((x) => x.name === "Bill's Club" && /games/.test(x.text)), adminRows);
    const label = await ad.$eval("label[for=sessionQ]", (l) => l.textContent);
    await type(ad, "#sessionQ", "c3");
    await ad.click("#sessionSearch button[type=submit]");
    await ad.waitForFunction(() => document.querySelectorAll("#sessionList button.open-row").length === 1, { timeout: 8000 }).catch(() => {});
    let found = await ad.evaluate(() => [...document.querySelectorAll("#sessionList .row-title")].map((t) => t.textContent));
    check("…search “c3” (“Club name, number (C-000123) or owner's email”): just Bill's Thursday", label === "Club name, number (C-000123) or owner's email" && found.join() === "Bill's Thursday", { label, found });
    await type(ad, "#sessionQ", "C-000002");
    await ad.click("#sessionSearch button[type=submit]");
    await ad.waitForFunction(() => [...document.querySelectorAll("#sessionList .row-title")].map((t) => t.textContent).join() === "Bar Club", { timeout: 8000 }).catch(() => {});
    found = await ad.evaluate(() => [...document.querySelectorAll("#sessionList .row-title")].map((t) => t.textContent));
    check("…“C-000002”: just Bar Club", found.join() === "Bar Club", found);
    // a super manager opens Bob's Club: its players with contact details; Luc's phone is theirs to change
    await ad.evaluate(() => document.querySelector("#sessionList button.open-row").click());
    await ad.waitForFunction(() => document.getElementById("ad-name").textContent === "Bar Club" && [...document.querySelectorAll("#spaceCard ul.roster .row-title")].length > 0, { timeout: 8000 }).catch(() => {});
    const adSerial = await ad.$eval("#ad-serial .serial", (e) => e.textContent).catch(() => "");
    const adRoster = await rosterRows(ad);
    check("…opened (a super manager, not a member): “Club № C-000002”, Super manager; Luc with his contact details, Edit… / Merge…", adSerial === "Club № C-000002" && /Super manager/.test(await ad.$eval("#spaceCard .facts", (e) => e.textContent)) && adRoster.some((x) => x.name === "Luc" && x.contact === "luc@example.com · +15550101234" && x.buttons.includes("Edit…")), { adSerial, adRoster });
    await rosterButton(ad, "Luc", "Edit…");
    await ad.waitForSelector("#spaceCard form.player-edit", { timeout: 5000 }).catch(() => {});
    const unlinkBtn = await ad.evaluate(() => [...document.querySelectorAll("#spaceCard form.player-edit button")].map((x) => x.textContent));
    await type(ad, "#ad-edit-phone", "+1 555 010 9999");
    await ad.click("#spaceCard form.player-edit button[type=submit]");
    s = await blockNote(ad, "roster", /saved/);
    check("…a super manager changes Luc's phone (refused to Bill): “Luc: saved.”; the edit form has “Unlink the account…” for them", s === "Luc: saved." && (await call(bob, "GET", "spaces/" + B.id + "/players")).data.players.find((x) => x.name === "Luc").contact.phone === "+15550109999" && unlinkBtn.includes("Unlink the account…"), { s, unlinkBtn });
    await ad.evaluate(() => document.querySelector("#spaceCard .toolbar .link-btn").click());
    // 🦸 super managers
    await ad.click("#tabBtn-supers");
    await ad.waitForFunction(() => document.querySelectorAll("#superList > li[data-super]").length > 0, { timeout: 8000 }).catch(() => {});
    const supers = () => ad.evaluate(() => [...document.querySelectorAll("#superList > li[data-super]")].map((li) => ({ name: li.querySelector(".row-title").textContent, text: li.textContent, buttons: [...li.querySelectorAll("button")].map((x) => x.textContent) })));
    let sl = await supers();
    await shot(ad, "admin_supers");
    check("🦸 Super managers: Site Admin - Rights on, From the site's settings, (you), no Remove (an ADMIN_EMAILS one can't be removed)", sl.length === 1 && sl[0].name === "Site Admin" && /Rights on/.test(sl[0].text) && /From the site's settings/.test(sl[0].text) && /\(you\)/.test(sl[0].text) && !sl[0].buttons.length, sl);
    const adminUserId = await ad.$eval("#superList > li[data-super]", (li) => li.getAttribute("data-super"));
    const envRemove = await call(admin, "POST", "admin/super-managers/" + adminUserId + "/remove", {});
    check("…the API refuses to remove it too (409 conflict)", envRemove.status === 409 && envRemove.data.error === "conflict", envRemove);
    const named = [];
    for (const addr of [sue.email, "nobody.clubs@example.com"]) {
      await type(ad, "#superEmail", addr);
      await ad.click("#superForm button[type=submit]");
      named.push(await waitText(ad, "#supersStatus", /If that address/));
      await ad.evaluate(() => { document.getElementById("supersStatus").textContent = ""; });
    }
    check("…name one by email - Sue's, and an address nobody has: the same words each time (“If that address belongs to a confirmed account, it's a super manager now…”)",
      named.length === 2 && named.every((x) => x === "If that address belongs to a confirmed account, it's a super manager now. Its rights switch on once it sets its password with “Forgot your password?”."), named);
    await ad.waitForFunction(() => document.querySelectorAll("#superList > li[data-super]").length === 2, { timeout: 8000 }).catch(() => {});
    sl = await supers();
    const sueRow = sl.find((x) => x.name === "Sue Super");
    check("…the list: Sue Super - “Waiting for their password reset”, “named by boss.clubs@example.com on …”, Remove… (nobody else added)", sl.length === 2 && sueRow && /Waiting for their password reset/.test(sueRow.text) && sueRow.text.includes("named by " + ADMIN_EMAIL + " on") && sueRow.buttons.join() === "Remove…", sl);
    await type(ad, "#superEmail", "not an email");
    await ad.click("#superForm button[type=submit]");
    s = await waitText(ad, "#superEmail-error", /email/);
    check("…a bad address: under the field", s === "Enter an email address like name@example.com.", s);
    await ad.evaluate(() => [...document.querySelectorAll("#superList > li[data-super]")].find((li) => /Sue Super/.test(li.textContent)).querySelector("button").click());
    const remQ = await confirmText(ad);
    await confirmYes(ad);
    s = await waitText(ad, "#supersStatus", /any more/);
    check("…Remove…: asks first (“Remove Sue Super as a super manager? They keep their account and their Clubs.”) - “Sue Super isn't a super manager any more.”, gone from the list",
      remQ === "Remove Sue Super as a super manager? They keep their account and their Clubs." && s === "Sue Super isn't a super manager any more." && (await supers()).length === 1, { remQ, s });
    // named again; Sue's proof; her /admin
    await type(ad, "#superEmail", sue.email);
    await ad.click("#superForm button[type=submit]");
    await waitText(ad, "#supersStatus", /If that address/);
    const preSue = await fresh(sue);
    await go(preSue, "admin");
    await preSue.waitForFunction(() => !document.getElementById("setupNeeded").hidden || !document.getElementById("denied").hidden || !document.getElementById("adminUi").hidden, { timeout: 8000 }).catch(() => {});
    const preSueView = await preSue.evaluate(() => ({ setup: !document.getElementById("setupNeeded").hidden, text: document.getElementById("setupNeeded").textContent, ui: !document.getElementById("adminUi").hidden }));
    check("…Sue, named again, before her password reset: /admin says “To switch on your super manager rights, choose a new password once…” - no tabs", preSueView.setup && /To switch on your super manager rights/.test(preSueView.text) && !preSueView.ui, preSueView);
    await resetPassword(sue, "a second pair of new hands");
    const su = await fresh(sue);
    await go(su, "admin");
    await su.waitForFunction(() => !document.getElementById("adminUi").hidden, { timeout: 8000 }).catch(() => {});
    await su.click("#tabBtn-supers");
    await su.waitForFunction(() => document.querySelectorAll("#superList > li[data-super]").length === 2, { timeout: 8000 }).catch(() => {});
    const sueList = await su.evaluate(() => [...document.querySelectorAll("#superList > li[data-super]")].map((li) => li.textContent));
    check("…after it: her /admin open, “Super managers” - her row “Rights on”, “(you)”", sueList.some((t) => /Sue Super/.test(t) && /Rights on/.test(t) && /\(you\)/.test(t)), sueList);
    const acc = await call(admin, "GET", "admin/accounts?q=sue.clubs");
    check("…Accounts: her row says superManager (the badge reads “Super manager”)", acc.data.accounts[0].superManager === true);
    // 🧮 the ratings by hand
    await ad.click("#tabBtn-supers");
    await ad.click("#ratingsCheck");
    s = await waitText(ad, "#ratingsStatus", /matches|Differences/);
    check("🧮 Check the ratings: “Every rating matches. Games: N, players: M.”", /^Every rating matches\. Games: \d+, players: \d+\.$/.test(s), s);
    await ad.click("#ratingsSettle");
    s = await waitText(ad, "#ratingsStatus", /Done|More/);
    check("…Work out pending ratings: “Done. Games looked at: …, worked out again: ….”", /^Done\. Games looked at: \d+, worked out again: \d+\.$/.test(s), s);
    // hostile names on /admin
    check("…hostile names never ran on /admin", !(await pwned(ad)).flag && !(await pwned(ad)).img);

    // ---- never the last: the backend restarted without the ADMIN_EMAILS address - Sue the only one with rights ----
    await stopBackend();
    await startBackend("someone.else.clubs@example.com");
    await go(su, "admin");
    await su.waitForFunction(() => !document.getElementById("adminUi").hidden, { timeout: 8000 }).catch(() => {});
    await su.click("#tabBtn-supers");
    await su.waitForFunction(() => document.querySelectorAll("#superList > li[data-super]").length === 2, { timeout: 8000 }).catch(() => {});
    const lastList = await su.evaluate(() => [...document.querySelectorAll("#superList > li[data-super]")].map((li) => li.textContent));
    await su.evaluate(() => [...document.querySelectorAll("#superList > li[data-super]")].find((li) => /Sue Super/.test(li.textContent)).querySelector("button").click());
    const selfQ = await confirmText(su);
    await confirmYes(su);
    s = await waitText(su, "#supersStatus", /last/);
    check("🦸 never the last: the boss's address out of ADMIN_EMAILS (Rights off), Sue removing herself - asks (“Stop being a super manager yourself?…”), refused: “This is the last super manager: name another one first.” - still hers",
      lastList.some((t) => /Site Admin/.test(t) && /Rights off/.test(t)) && selfQ === "Stop being a super manager yourself? This page closes for you at once." && s === "This is the last super manager: name another one first." && !(await su.evaluate(() => document.getElementById("adminUi").hidden)), { lastList, selfQ, s });

    // ---- a Club's games full (413 quota_exceeded): restarted with a tiny SPACE_QUOTA_BYTES, an import merged into it ----
    await stopBackend();
    await startBackend("someone.else.clubs@example.com", { SPACE_QUOTA_BYTES: "4096" });
    const IMP4 = await stage("Full club", { gameHistory: [g(old(14, 20), ["Uma"], ["Vic"])] });
    await go(b, "manage?import=" + IMP4);
    await b.waitForFunction(() => !document.getElementById("importView").hidden && document.getElementById("importReview"), { timeout: 8000 }).catch(() => {});
    await b.select("#importClub", A.id);
    await b.click("#importReview");
    await b.waitForSelector("#importBody .confirm", { timeout: 5000 }).catch(() => {});
    await confirmYes(b);
    s = await waitText(b, "#importStatus", /no room/);
    check("💾 an import into a Club whose games are full (SPACE_QUOTA_BYTES 4096): “That Club has no room for more games: the merge stopped part way. Merge it again into another Club, or ask a super manager to raise the limit.” - the import still there to merge elsewhere",
      s === "That Club has no room for more games: the merge stopped part way. Merge it again into another Club, or ask a super manager to raise the limit." && (await call(bill, "GET", "imports/" + IMP4)).data.import.status === "uploading" && !!(await b.$("#importReview")), s);
    // (the import still waits in this tab: /manage opens on it again - back to the list, then the Club)
    await openManage(b);
    await b.waitForFunction(() => !document.getElementById("importView").hidden && document.getElementById("importReview"), { timeout: 8000 }).catch(() => {});
    check("…/manage again: the import that couldn't go in is still kept in the tab and opens again", await b.evaluate(() => !document.getElementById("importView").hidden && sessionStorage.getItem("pmcSpaces.import") !== null));
    await b.click("#importBack");
    await b.waitForFunction(() => !document.getElementById("listView").hidden, { timeout: 8000 }).catch(() => {});
    await openClub(b, "Bill's Club");
    const fullUse = await b.$eval("#sp-serial .serial-use", (e) => e.textContent).catch(() => "");
    check("…its serial line says so: “games: N KB of 4 KB”", /^games: \d+ KB of 4 KB$/.test(fullUse) && Number(/(\d+) KB of/.exec(fullUse)[1]) >= 4, fullUse);

    // ---- what went out ----
    const pageUrls = navigations.filter((u) => u.startsWith(ORIGIN));
    const landings = [ORIGIN + "/manage?import=" + IMP1, ORIGIN + "/manage?import=" + IMP2];
    landings.push(ORIGIN + "/manage?import=" + IMP4);
    const leaky = pageUrls.filter((u) => !landings.includes(u)).filter((u) => EMAILS.some((e) => decodeURIComponent(u).toLowerCase().includes(e)) || /import=|token=|request=|spaceId=|email=|code=/i.test(u) || [IMP1, IMP2, IMP3, IMP4].some((i) => u.includes(i)));
    check("no email, token or import id in any page's address but the import links themselves (" + pageUrls.length + " pages opened)", leaky.length === 0, leaky);
    const emailInApi = requests.filter((x) => /\/api\/account\//.test(x.url) && !/\/admin\/accounts\?/.test(x.url) && EMAILS.some((e) => decodeURIComponent(x.url).toLowerCase().includes(e.split("@")[0] + "@")));
    check("no email in any API address", emailInApi.length === 0, emailInApi.map((x) => x.url));
    for (const pg of [b, p, m, ad, so, su]) {
      const pw = await pwned(pg);
      if (pw.flag || pw.img) check("hostile names never ran (" + pg.url() + ")", false, pw);
    }
    check("hostile names never ran anywhere (no window.__pwned, no <img src=x>)", true);
    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.log("FAIL probe crashed: " + (e && e.stack || e));
    if (serverLog) console.log(serverLog.split("\n").slice(-20).join("\n"));
    fails++;
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopBackend();
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
