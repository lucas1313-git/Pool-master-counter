// 🎱 The four kinds of people on the pages (2026-12-08, the owner: "i need a set of perrmission for super admins,
// admins, game starters, players") - 🛠 Manage Clubs (manage.html, js/spaces-client.js) against the REAL accounts
// backend (its Node server, started here: a SQLite file in a temp folder, development mode, CLUB_CREATION left at
// production's "admins"; port 5760 or ROLES_PORT - this probe's ports 5750-5799, never 4173/4174):
// - a new account: no "Create the Club" form, the admins-only line instead; GET /spaces says canCreateClub false;
// - the owner: each member's role a drop list (Manager / 🎱 Game starter / Player) - a player made a game starter;
//   Invite as a 🎱 game starter; a join request approved as a game starter;
// - a manager: the drop list only Game starter / Player, and none on a manager's or the owner's row;
// - a game starter: "🎱 Game starter", "You start and score this Club's games…", Ask to be a manager, no invitations;
// - the super manager: 🌐 All Clubs - 🏛 every Club (open one: its page, with full rights), 👥 every player with their
//   email, phone and Clubs, 🔎 find, ✏️ edit a phone (saved in every Club), ✅ tick, a Club's button opens it;
//   the others never see the card. 390px: no sideways scroll on the card. No page errors.
// usage: node tests/probe_roles.js [screenshot dir]   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.ROLES_PORT) || 5760;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-roles-"));
const OUT = process.argv[2];
const PASSWORD = "a long pass phrase 4 the roles";
const BOSS = "boss.roles@example.com";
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
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development" }; // (CLUB_CREATION: the default, "admins")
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
// a Node client with its own cookie (the API's own answers, to check the server side); .sid for a page's cookie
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
async function signUpConfirmed(name, email) {
  const c = client();
  const s = await c("POST", "/signup", { name, email, phone: "+1 555 010 0000", password: PASSWORD });
  if (s.status !== 201) throw new Error("sign-up " + email + ": " + JSON.stringify(s));
  let link = null;
  for (let i = 0; i < 40 && !link; i++) {
    const m = (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages.find((x) => x.kind === "verify-email" || /verify-email/.test(x.link || ""));
    if (m) link = m.link;
    else await sleep(100);
  }
  const v = await c("POST", "/email/verify", { token: new URL(link).searchParams.get("token") });
  if (v.status !== 200) throw new Error("verify " + email + ": " + JSON.stringify(v));
  const l = await c("POST", "/login", { email, password: PASSWORD });
  if (l.status !== 200) throw new Error("login " + email + ": " + JSON.stringify(l));
  return c;
}


async function emailLink(email, kind) {
  for (let i = 0; i < 50; i++) {
    const m = (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages.filter((x) => x.kind === kind || new RegExp(kind).test(x.link || "")).pop();
    if (m) return m.link;
    await sleep(100);
  }
  throw new Error("no " + kind + " email for " + email);
}
// (a super manager's rights switch on once their password was set with "Forgot password")
async function resetPassword(c, email) {
  const f = await c("POST", "/password/forgot", { email });
  if (f.status !== 202 && f.status !== 200) throw new Error("forgot " + email + ": " + f.status);
  const token = new URL(await emailLink(email, "reset-password")).searchParams.get("token");
  const r = await c("POST", "/password/reset", { token, password: PASSWORD + " 2" });
  if (r.status !== 200) throw new Error("reset " + email + ": " + JSON.stringify(r));
}

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set ROLES_PORT to another in 5750-5799");
    await startBackend();
    // ---- the people ----
    const boss = await signUpConfirmed("The Boss", BOSS);
    await resetPassword(boss, BOSS);
    const olive = await signUpConfirmed("Olive Owner", "olive.roles@example.com");
    const max = await signUpConfirmed("Max Manager", "max.roles@example.com");
    const stella = await signUpConfirmed("Stella Starter", "stella.roles@example.com");
    const pat = await signUpConfirmed("Pat Player", "pat.roles@example.com");
    const fran = await signUpConfirmed("Fran Fresh", "fran.roles@example.com");
    const ivy = await signUpConfirmed("Ivy Asks", "ivy.roles@example.com");

    check("a new account may not create a Club (CLUB_CREATION admins): 403 cannot_create_club, canCreateClub false",
      (await olive("POST", "/spaces", { name: "Mine" })).body.error === "cannot_create_club" && (await olive("GET", "/spaces")).body.canCreateClub === false);
    const bossClub = (await boss("POST", "/spaces", { name: "Boss Club" })).body.space;
    await olive("POST", "/spaces/join", { inviteCode: bossClub.inviteCode });
    await boss("POST", "/spaces/" + bossClub.id + "/members/" + (await olive("GET", "/me")).body.user.id + "/role", { role: "manager" });
    const made = await olive("POST", "/spaces", { name: "Olive's Thursday" });
    check("...made a manager by the super manager, she creates her own Club", made.status === 201, made);
    const club = made.body.space;
    for (const c of [max, stella, pat]) await c("POST", "/spaces/join", { inviteCode: club.inviteCode });
    const idOf = async (c) => (await c("GET", "/me")).body.user.id;
    const maxId = await idOf(max), stellaId = await idOf(stella), patId = await idOf(pat);
    await olive("POST", "/spaces/" + club.id + "/members/" + maxId + "/role", { role: "manager" });
    await olive("POST", "/spaces/" + club.id + "/players", { name: "Ana", email: "ana.roles@example.com", phone: "+1 514 555 0101" });
    await olive("POST", "/spaces/" + club.id + "/players", { name: "Bo", phone: "+1 514 555 0102" });
    // (Ivy asks to join without a code - an old-style request: by the invite code, as a manager, then the join kept)
    const ivyJoin = await ivy("POST", "/spaces/join", { inviteCode: club.inviteCode, as: "manager" });

    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    async function page(name, c) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(name + ": console " + m.text()); });
      pg.on("dialog", (d) => { errors.push(name + ": a dialog " + d.message()); d.dismiss().catch(() => {}); });
      await pg.setCookie({ name: "pmc_session", value: c.sid(), url: ORIGIN });
      await pg.goto(ORIGIN + "/manage", { waitUntil: "networkidle2" });
      await until(() => pg.evaluate(() => document.getElementById("loading").hidden));
      return pg;
    }
    async function openClub(pg, name) {
      await pg.evaluate((name) => {
        const b = Array.from(document.querySelectorAll("#spaceList button.open-row")).find((x) => x.textContent.includes(name));
        b.click();
      }, name);
      await until(() => pg.evaluate(() => !document.getElementById("spaceView").hidden && document.querySelectorAll("#spaceCard select, #spaceCard li").length > 0));
      await sleep(400);
    }
    const memberRow = (pg, who) => pg.evaluate((who) => {
      const li = Array.from(document.querySelectorAll("#spaceCard [data-block=members] li")).find((x) => x.querySelector(".row-title") && x.querySelector(".row-title").textContent.trim() === who);
      if (!li) return null;
      const sel = li.querySelector("select.role-pick");
      return { badge: (li.querySelector(".badge") || {}).textContent || "", options: sel ? Array.from(sel.options).map((o) => o.value + ":" + o.textContent) : null, value: sel ? sel.value : null };
    }, who);

    // ---- a new account ----
    const fp = await page("fran", fran);
    const fc = await fp.evaluate(() => ({ form: !document.getElementById("createForm").hidden, line: !document.getElementById("createAdminsOnly").hidden ? document.getElementById("createAdminsOnly").textContent : "", all: !document.getElementById("allCard").hidden, empty: (document.querySelector("#spaceList .empty") || {}).textContent || "" }));
    check("🆕 a new account's /manage: no Create form, “Only Club admins create Clubs…”, “Join one with an invite code below”, no 🌐 All Clubs",
      !fc.form && /Only Club admins create Clubs/.test(fc.line) && /Join one with an invite code below/.test(fc.empty) && !fc.all, fc);

    // ---- the owner ----
    const op = await page("olive", olive);
    check("🛠 the owner's /manage: the Create form is there (she's an admin)", await op.evaluate(() => !document.getElementById("createForm").hidden && document.getElementById("createAdminsOnly").hidden));
    await openClub(op, "Olive's Thursday");
    const sRow = await memberRow(op, "Stella Starter");
    check("...a player's row: a role drop list Manager / 🎱 Game starter / Player, on Player",
      sRow && JSON.stringify(sRow.options) === JSON.stringify(["manager:Manager", "starter:🎱 Game starter", "player:Player"]) && sRow.value === "player", sRow);
    // (asked first since 2026-12-09, the signed-in night test: "Make Stella Starter a 🎱 game starter of Olive's Thursday?")
    const stellaAsked = await op.evaluate(() => {
      const li = Array.from(document.querySelectorAll("#spaceCard [data-block=members] li")).find((x) => x.querySelector(".row-title") && x.querySelector(".row-title").textContent.trim() === "Stella Starter");
      const sel = li.querySelector("select.role-pick");
      sel.value = "starter";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      const f = document.querySelector("#spaceCard form.confirm");
      const q = f ? f.querySelector("p").textContent : null;
      if (f) f.querySelector("button[type=submit]").click();
      return q;
    });
    check("...picking a role asks first: “Make Stella Starter a 🎱 game starter of Olive's Thursday?”", stellaAsked === "Make Stella Starter a 🎱 game starter of Olive's Thursday?", stellaAsked);
    await until(async () => ((await memberRow(op, "Stella Starter")) || {}).badge === "🎱 Game starter");
    const after = await memberRow(op, "Stella Starter");
    const said = await op.evaluate(() => Array.from(document.querySelectorAll("#spaceCard .status")).map((s) => s.textContent).join(" | "));
    const members = (await olive("GET", "/spaces/" + club.id)).body.space.members;
    check("...picked 🎱 Game starter: saved (the server says starter), the badge “🎱 Game starter”, “Stella Starter is a game starter now…”",
      members.find((m) => m.userId === stellaId).role === "starter" && after.badge === "🎱 Game starter" && /Stella Starter is a game starter now/.test(said), { after, said });
    check("...⏳ her new Club's page: “Waiting for approval: games don't count for ratings yet” (a manager's new Club, NEW_CLUB_RATINGS approval)",
      /⏳ Waiting for approval: games don't count for ratings yet/.test(await op.evaluate(() => document.getElementById("spaceCard").textContent)));
    const ownerRow = await memberRow(op, "Olive Owner");
    check("...her own row (the owner): no drop list", ownerRow && ownerRow.options === null, ownerRow);
    const inviteAs = await op.evaluate(() => Array.from(document.querySelectorAll("#spaceCard fieldset.choice label")).map((l) => l.textContent.trim()));
    check("...✉️ Invite as: a player / a 🎱 game starter / a manager", JSON.stringify(inviteAs) === JSON.stringify(["a player", "a 🎱 game starter", "a manager"]), inviteAs);
    const ivyReq = await op.evaluate(() => {
      const li = Array.from(document.querySelectorAll("#spaceCard li")).find((x) => /Ivy Asks/.test(x.textContent) && /Wants to be a manager/.test(x.textContent));
      return li ? Array.from(li.querySelectorAll("button")).map((b) => b.textContent) : null;
    });
    check("...a manager request: Approve / Deny… only (no “as game starter” on a manager request)", ivyJoin.status === 202 && ivyReq && ivyReq.join() === "Approve,Deny…", { ivyJoin: ivyJoin.status, ivyReq });

    // ---- a manager ----
    const mp = await page("max", max);
    await openClub(mp, "Olive's Thursday");
    const mStella = await memberRow(mp, "Stella Starter"), mOlive = await memberRow(mp, "Olive Owner"), mPat = await memberRow(mp, "Pat Player");
    check("🛠 a manager: a game starter's or a player's drop list is only 🎱 Game starter / Player; the owner's row none",
      mStella && JSON.stringify(mStella.options) === JSON.stringify(["starter:🎱 Game starter", "player:Player"]) && mStella.value === "starter"
        && mPat && mPat.options && mPat.options.length === 2 && mOlive && mOlive.options === null, { mStella, mPat, mOlive });
    const mInvite = await mp.evaluate(() => Array.from(document.querySelectorAll("#spaceCard fieldset.choice label")).map((l) => l.textContent.trim()));
    check("...✉️ Invite as: a player / a 🎱 game starter (a manager: the owner's)", JSON.stringify(mInvite) === JSON.stringify(["a player", "a 🎱 game starter"]), mInvite);
    await mp.evaluate(() => {
      const li = Array.from(document.querySelectorAll("#spaceCard [data-block=members] li")).find((x) => x.querySelector(".row-title") && x.querySelector(".row-title").textContent.trim() === "Pat Player");
      const sel = li.querySelector("select.role-pick");
      sel.value = "starter";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      document.querySelector("#spaceCard form.confirm button[type=submit]").click(); // (its "are you sure?")
    });
    await until(async () => (await olive("GET", "/spaces/" + club.id)).body.space.members.find((m) => m.userId === patId).role === "starter");
    check("...the manager makes Pat a game starter: saved", (await olive("GET", "/spaces/" + club.id)).body.space.members.find((m) => m.userId === patId).role === "starter");

    // ---- a game starter ----
    const sp = await page("stella", stella);
    const listBadge = await sp.evaluate(() => (document.querySelector("#spaceList .badge") || {}).textContent || "");
    await openClub(sp, "Olive's Thursday");
    const you = await sp.evaluate(() => ({
      text: document.getElementById("spaceCard").textContent,
      ask: Array.from(document.querySelectorAll("#spaceCard button")).some((b) => /Ask to be a manager/.test(b.textContent)),
      invite: !!document.querySelector("#spaceCard input[type=email]"),
      selects: document.querySelectorAll("#spaceCard select.role-pick").length
    }));
    check("🎱 a game starter: “🎱 Game starter” in her list, “You start and score this Club's games…”, Ask to be a manager; no invitations, no role drop lists",
      listBadge === "🎱 Game starter" && /You start and score this Club's games/.test(you.text) && you.ask && !you.invite && you.selects === 0, { listBadge, ask: you.ask, invite: you.invite, selects: you.selects });

    // ---- the super manager ----
    const bp = await page("boss", boss);
    const card = await bp.evaluate(() => ({ shown: !document.getElementById("allCard").hidden, rows: Array.from(document.querySelectorAll("#allList .row-title")).map((x) => x.textContent) }));
    check("👑 the super manager: 🌐 All Clubs shown, 🏛 Every Club lists both Clubs", card.shown && card.rows.includes("Boss Club") && card.rows.includes("Olive's Thursday"), card);
    await bp.click("#allPlayersTab");
    await until(() => bp.evaluate(() => document.querySelectorAll("#allTableWrap .all-pick").length >= 2));
    // (👥 Every player is one table since 2026-12-09, E8.2: a row per player, its name in .all-name)
    const players = await bp.evaluate(() => Array.from(document.querySelectorAll("#allTableWrap tbody tr:not(.all-edit-row)")).map((tr) => ({ name: (tr.querySelector(".all-name") || {}).textContent, text: tr.textContent })));
    const ana = players.find((p) => p.name === "Ana");
    check("...👥 Every player: Ana and Bo, Ana with her email and phone and “🏛 Olive's Thursday”",
      players.length === 2 && ana && /ana\.roles@example\.com/.test(ana.text) && /\+15145550101/.test(ana.text) && /🏛 Olive's Thursday/.test(ana.text), players);
    const others = [];
    for (const [n, pg] of [["fran", fp], ["olive", op], ["max", mp], ["stella", sp]]) others.push(n + ":" + (await pg.evaluate(() => document.getElementById("allCard").hidden)));
    check("...nobody else sees 🌐 All Clubs", others.every((x) => x.endsWith(":true")), others);
    await bp.type("#allFind", "0102");
    await until(() => bp.evaluate(() => document.querySelectorAll("#allTableWrap .all-pick").length === 1));
    const found = await bp.evaluate(() => ({ find: document.getElementById("allFind").value, rows: Array.from(document.querySelectorAll("#allTableWrap tbody tr:not(.all-edit-row)")).map((tr) => tr.textContent.slice(0, 80)), status: document.getElementById("allStatus").textContent }));
    check("...🔎 “0102” (phone digits): Bo alone", found.rows.length === 1 && /^Bo/.test(found.rows[0]), found);
    await bp.evaluate(() => Array.from(document.querySelectorAll("#allTableWrap button")).find((b) => /Edit/.test(b.textContent)).click());
    await bp.waitForSelector("#allTableWrap form.all-edit input[type=tel]");
    await bp.evaluate(() => { const i = document.querySelector("#allTableWrap form.all-edit input[type=tel]"); i.value = "+1 514 555 0199"; });
    await bp.evaluate(() => document.querySelector("#allTableWrap form.all-edit button[type=submit]").click());
    await until(() => bp.evaluate(() => /details are saved/.test(document.getElementById("allStatus").textContent)));
    const roster = (await olive("GET", "/spaces/" + club.id + "/players")).body.players;
    check("...✏️ Bo's phone changed to +1 514 555 0199: “Bo's details are saved, in every Club they play in.”, the Club's roster has it",
      roster.find((p) => p.name === "Bo").contact.phone === "+15145550199" && /Bo's details are saved, in every Club they play in/.test(await bp.evaluate(() => document.getElementById("allStatus").textContent)), roster);
    // (his number isn't “0102” any more: found by name)
    await bp.evaluate(() => { const f = document.getElementById("allFind"); f.value = ""; f.focus(); });
    await bp.type("#allFind", "bo");
    await until(() => bp.evaluate(() => document.querySelectorAll("#allTableWrap .all-pick").length === 1 && /0199/.test(document.getElementById("allTableWrap").textContent)));
    await bp.evaluate(() => document.querySelector("#allTableWrap .all-pick").click());
    check("...✅ ticked: “1 ticked”", (await bp.evaluate(() => document.getElementById("allPicked").textContent)) === "1 ticked");
    await bp.setViewport({ width: 390, height: 844 });
    await sleep(300);
    check("...390px: no sideways scroll", await bp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await bp.setViewport({ width: 1200, height: 900 });
    await bp.evaluate(() => Array.from(document.querySelectorAll("#allTableWrap .all-clubs button")).find((b) => /Olive's Thursday/.test(b.textContent)).click());
    await until(() => bp.evaluate(() => !document.getElementById("spaceView").hidden && /Olive's Thursday/.test(document.getElementById("spaceCard").textContent)));
    const bossOpen = await bp.evaluate(() => ({ selects: document.querySelectorAll("#spaceCard select.role-pick").length, title: document.getElementById("spaceCard").textContent.includes("Olive's Thursday") }));
    check("...a Club's button opens it here, with full rights (the role drop lists)", bossOpen.title && bossOpen.selects >= 3, bossOpen);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await bp.screenshot({ path: path.join(OUT, "roles-boss.png"), fullPage: true }); }

    // ---- 🛡 the guard: ⏳ approval, 🗑 a Club deleted with its made-up players, the 🪦 Graveyard ----
    const anaId = roster.find((p) => p.name === "Ana").playerId;
    // (one Club waiting for approval per account - 2026-12-09, the signed-in night test: Olive's next one waits for it)
    const tooSoon = await olive("POST", "/spaces", { name: "Fake Club" });
    check("🛡 Olive's second Club while Olive's Thursday waits: 409 club_waiting", tooSoon.status === 409 && tooSoon.body.error === "club_waiting", tooSoon);
    await bp.goto(ORIGIN + "/manage", { waitUntil: "networkidle2" });
    await until(() => bp.evaluate(() => !document.getElementById("allCard").hidden && document.querySelectorAll("#allList > li").length >= 2));
    const clubRowOf = (name) => bp.evaluate((name) => {
      const li = [...document.querySelectorAll("#allList > li")].find((x) => (x.querySelector(".row-title") || {}).textContent === name);
      return li ? { text: li.textContent, mode: (li.querySelector("select.role-pick") || {}).value } : null;
    }, name);
    const waitingRow = await clubRowOf("Olive's Thursday");
    check("🛡 🏛 Every Club: Olive's Thursday “⏳ Waiting for approval” (its ratings drop list on it), the line “⏳ 1 Club waits for your approval…”",
      waitingRow && /⏳ Waiting for approval/.test(waitingRow.text) && waitingRow.mode === "pending" && /1 Club waits for your approval/.test(await bp.evaluate(() => document.getElementById("allStatus").textContent)), { waitingRow, status: await bp.evaluate(() => document.getElementById("allStatus").textContent) });
    await bp.evaluate(() => {
      const li = [...document.querySelectorAll("#allList > li")].find((x) => (x.querySelector(".row-title") || {}).textContent === "Olive's Thursday");
      const sel = li.querySelector("select.role-pick");
      sel.value = "counted";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      document.querySelector("#allList form.confirm button[type=submit]").click(); // ("Count Olive's Thursday's 0 games for every rating?" - 2026-12-09)
    });
    await until(() => bp.evaluate(() => /count for ratings now/.test(document.getElementById("allStatus").textContent)));
    check("...✅ picked: “Olive's Thursday's games count for ratings now…” - the server says counted",
      (await boss("GET", "/spaces/" + club.id)).body.space.ratingsMode === "counted" && /Olive's Thursday's games count for ratings now/.test(await bp.evaluate(() => document.getElementById("allStatus").textContent)));
    // (approved: her next one may wait now - a made-up Club with made-up players and one real one)
    const fakeClub = (await olive("POST", "/spaces", { name: "Fake Club" })).body.space;
    // (2026-12-09, A6.2: a ⏳ Club waiting for approval takes no player of another Club - the super manager approves it first)
    const pulled = await olive("POST", "/spaces/" + fakeClub.id + "/players", { name: "Ana", playerId: anaId });
    check("🛡 a ⏳ Club can't pull in a player of another Club: 403 club_pending_approval", pulled.status === 403 && pulled.body.error === "club_pending_approval", pulled);
    await boss("POST", "/admin/spaces/" + fakeClub.id + "/ratings", { mode: "counted" });
    await olive("POST", "/spaces/" + fakeClub.id + "/players", { name: "Ana", playerId: anaId });
    await boss("POST", "/admin/spaces/" + fakeClub.id + "/ratings", { mode: "pending" }); // (and back to waiting, as the checks below have it)
    await olive("POST", "/spaces/" + fakeClub.id + "/players", { name: "Fake One" });
    await olive("POST", "/spaces/" + fakeClub.id + "/players", { name: "Fake Two" });
    await bp.goto(ORIGIN + "/manage", { waitUntil: "networkidle2" });
    await until(() => bp.evaluate(() => !document.getElementById("allCard").hidden && [...document.querySelectorAll("#allList > li")].some((x) => (x.querySelector(".row-title") || {}).textContent === "Fake Club")));
    await bp.evaluate(() => [...document.querySelectorAll("#allList > li")].find((x) => (x.querySelector(".row-title") || {}).textContent === "Fake Club").querySelector("button.danger").click());
    await until(() => bp.evaluate(() => document.querySelectorAll("#allList form.all-delete input[type=checkbox]").length === 3));
    const groups = await bp.evaluate(() => {
      const f = document.querySelector("#allList form.all-delete");
      return [...f.querySelectorAll("h4")].map((h) => h.textContent + " = " + [...h.nextElementSibling.querySelectorAll("li")].map((li) => li.querySelector(".row-title").textContent + (li.querySelector("input").checked ? "☑" : "☐")).join(", "));
    });
    check("...🗑 Delete… on Fake Club: its players - “Only in this Club (2)” ticked, Ana “Also in other Clubs (1)” not",
      groups.length === 2 && /^Only in this Club \(2\).*= Fake One☑, Fake Two☑$/.test(groups[0]) && /^Also in other Clubs \(1\).*= Ana☐$/.test(groups[1]), groups);
    await bp.type("#allList form.all-delete input[type=text]", "Made-up players");
    await bp.evaluate(() => document.querySelector("#allList form.all-delete button[type=submit]").click());
    await bp.waitForSelector("#allList form.confirm button[type=submit]");
    const confirmWords = await bp.evaluate(() => document.querySelector("#allList form.confirm").textContent);
    await bp.evaluate(() => document.querySelector("#allList form.confirm button[type=submit]").click());
    await until(() => bp.evaluate(() => /is in the 🪦 Graveyard/.test(document.getElementById("allStatus").textContent)));
    const afterDel = await boss("GET", "/admin/spaces?deleted=only");
    const inGrave = afterDel.body.spaces.find((x) => x.id === fakeClub.id);
    check("...asked “Delete Fake Club and send 2 of its players to the Graveyard?…”, then “Fake Club is in the 🪦 Graveyard, 2 players with it…” - deleted, its reason kept",
      /Delete Fake Club and send 2 of its players to the Graveyard/.test(confirmWords) && inGrave && inGrave.graveyardCount === 2 && inGrave.deletedReason === "Made-up players", { confirmWords, inGrave });
    await bp.click("#allGraveTab");
    await until(() => bp.evaluate(() => [...document.querySelectorAll("#allList > li")].some((li) => /Fake Club/.test(li.textContent))));
    await bp.evaluate(() => [...document.querySelectorAll("#allList button")].find((b) => /Who\?/.test(b.textContent)).click());
    await until(() => bp.evaluate(() => !!document.querySelector("#allList .all-grave-names")));
    const graveRow = await bp.evaluate(() => [...document.querySelectorAll("#allList > li")].find((li) => /Fake Club/.test(li.textContent)).textContent);
    check("...🪦 Graveyard: Fake Club - “Why: Made-up players”, “🪦 2 players with it”, Who? “Fake One, Fake Two”", /Why: Made-up players/.test(graveRow) && /🪦 2 players with it/.test(graveRow) && /Fake One, Fake Two/.test(graveRow), graveRow);
    await bp.evaluate(() => [...document.querySelectorAll("#allList button")].find((b) => /Restore/.test(b.textContent)).click());
    await until(() => bp.evaluate(() => /is back/.test(document.getElementById("allStatus").textContent)));
    check("...↺ Restore: “Fake Club is back, 2 players with it…” - live again, nobody in its Graveyard",
      !(await boss("GET", "/admin/spaces?deleted=only")).body.spaces.some((x) => x.id === fakeClub.id) && (await boss("GET", "/admin/spaces/" + fakeClub.id + "/graveyard")).body.players.length === 0);
    await boss("POST", "/admin/spaces/" + fakeClub.id + "/delete", { reason: "Again", deletePlayers: [] });
    await bp.click("#allClubsTab");
    await sleep(300);
    await bp.click("#allGraveTab");
    await until(() => bp.evaluate(() => [...document.querySelectorAll("#allList > li")].some((li) => /Fake Club/.test(li.textContent))));
    await bp.evaluate(() => [...document.querySelectorAll("#allList button")].find((b) => /Delete now/.test(b.textContent)).click());
    await bp.waitForSelector("#allList form.confirm input[type=text]");
    const purgeBtnOff = await bp.evaluate(() => document.querySelector("#allList form.confirm button[type=submit]").disabled);
    await bp.type("#allList form.confirm input[type=text]", "Fake Club");
    await bp.evaluate(() => document.querySelector("#allList form.confirm button[type=submit]").click());
    await until(() => bp.evaluate(() => /removed for good/.test(document.getElementById("allStatus").textContent)));
    check("...Delete now…: the Club's name to type first (the button off until then), then “Fake Club is removed for good.” - gone",
      purgeBtnOff && (await boss("GET", "/admin/spaces?deleted=any&q=Fake")).body.spaces.length === 0);
    check("no page errors", errors.length === 0, errors);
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
