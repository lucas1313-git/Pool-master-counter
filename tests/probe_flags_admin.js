// 🚩 The super admin's one home (2026-12-09, the signed-in night test: the flags cried wolf and missed real cheating,
// cleaning up meant two admin pages with no links between them, approving a Club was one unconfirmed click - the
// owner's A11, A12 parts 1, 2 and 4) - admin.html, manage.html and the board's 👤 My account against the REAL accounts
// backend (its Node server, started here: a SQLite file in a temp folder, development mode, CLUB_CREATION anyone,
// NEW_CLUB_RATINGS approval, EMAIL_PROVIDER log; port 5880 or FLAGS_PORT - this probe's ports 5880-5899, never
// 4173/4174):
// - /admin's Clubs: a Club waiting shows "⏳ Waiting for approval", its 🚩 flag pointing at who took back games he didn't
//   record (his name a link to the Club's Activity filtered to his take-backs: /manage?club=…&show=activity&kind=voids
//   &actor=…), the ✅ / ⏳ / 🚫 drop list, ✅ Approve and 🗑 Delete…;
// - 🚫 picked: asked "Leave Raf Practice Room's N games out of every rating?" - Cancel changes nothing;
// - ✅ Approve: asked "Count Raf Practice Room's N games for every rating?" - then counted, "✅ Approved by The Boss, …";
// - ✓ Looked at it: the flag hidden (the server: reviewedFlags), back with "Show the 🚩 flags already looked at";
// - 🪧 a flag changed on a Club that isn't counted: a popup says "… is not officially counted for ratings" and why, with
//   "✅ Count its games for ratings" / "Leave it as it is"; every Club's row says how it stands ("✅ Counted for ratings" too);
// - 🗑 Delete…: its form (why, its players); Cancel;
// - 🌐 All Clubs on /admin → /manage's All Clubs in view (the address back to /manage), the same guard there;
//   🛡 Site admin in /manage's header for the super manager only; in the board's 👤 My account for the super manager only;
// - a member's role asks first: "Make Kim Starter a manager of Le Bar du Coin?";
// - 390px: no sideways scroll on /admin; no page errors.
// usage: node tests/probe_flags_admin.js [screenshot dir]   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.FLAGS_PORT) || 5880;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-flags-"));
const OUT = process.argv[2];
const PASSWORD = "a long pass phrase 4 the flags";
const BOSS = "boss.flags@example.com";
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
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "approval", EMAIL_PROVIDER: "log" };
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
async function emailLink(email, kind) {
  for (let i = 0; i < 50; i++) {
    const m = (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages.filter((x) => x.kind === kind || new RegExp(kind).test(x.link || "")).pop();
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
  const token = new URL(await emailLink(email, "reset-password")).searchParams.get("token");
  const r = await c("POST", "/password/reset", { token, password: PASSWORD + " 2" });
  if (r.status !== 200) throw new Error("reset " + email + ": " + JSON.stringify(r));
}

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set FLAGS_PORT to another in 5880-5899");
    await startBackend();
    // ---- the people and their Clubs ----
    const boss = await signUpConfirmed("The Boss", BOSS);
    await resetPassword(boss, BOSS);
    const olive = await signUpConfirmed("Olive Owner", "olive.flags@example.com");
    const manny = await signUpConfirmed("Manny Manager", "manny.flags@example.com");
    const kim = await signUpConfirmed("Kim Starter", "kim.flags@example.com");
    const idOf = async (c) => (await c("GET", "/me")).body.user.id;
    const mannyId = await idOf(manny), kimId = await idOf(kim), oliveId = await idOf(olive);
    // Raf Practice Room: Olive's - ⏳ waiting (NEW_CLUB_RATINGS approval); Manny, a manager there, records 6 games and Olive takes back 3 of them (2026-12-09, A3: a manager taking back someone else's game only asks the owner)
    const raf = (await olive("POST", "/spaces", { name: "Raf Practice Room" })).body.space;
    await manny("POST", "/spaces/join", { inviteCode: raf.inviteCode });
    await olive("POST", "/spaces/" + raf.id + "/members/" + mannyId + "/role", { role: "manager" });
    const ana = (await olive("POST", "/spaces/" + raf.id + "/players", { name: "Ana" })).body.player.playerId;
    const bo = (await olive("POST", "/spaces/" + raf.id + "/players", { name: "Bo" })).body.player.playerId;
    const games = [];
    for (let i = 0; i < 6; i++) {
      const g = await manny("POST", "/spaces/" + raf.id + "/games", { clientId: "probe:" + i, ts: new Date(Date.now() + i * 1000).toISOString(), gameType: "8ball", unit: "rack", target: 1, winners: [i % 2 ? ana : bo], losers: [i % 2 ? bo : ana] });
      if (g.status !== 201) throw new Error("record: " + JSON.stringify(g));
      games.push(g.body.game.id);
    }
    for (const id of games.slice(0, 3)) await olive("POST", "/spaces/" + raf.id + "/games/" + id + "/void", { reason: "probe" });
    // Le Bar du Coin: the Boss's own (counted), Kim a player there
    const bar = (await boss("POST", "/spaces", { name: "Le Bar du Coin" })).body.space;
    await kim("POST", "/spaces/join", { inviteCode: bar.inviteCode });
    const rafRow = async () => (await boss("GET", "/admin/spaces?deleted=none")).body.spaces.find((s) => s.id === raf.id);
    const before = await rafRow();
    check("(the server: Raf Practice Room ⏳ pending, 🚩 voids_of_others pointing at Olive Owner - 3)",
      before.ratingsMode === "pending" && before.flags.includes("voids_of_others") && before.flagDetails.voids_of_others.people[0].name === "Olive Owner" && before.flagDetails.voids_of_others.count === 3, before);
    const n = before.gameCount;

    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    async function page(name, c, where) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(name + ": console " + m.text()); });
      pg.on("dialog", (d) => { errors.push(name + ": a dialog " + d.message()); d.dismiss().catch(() => {}); });
      await pg.setCookie({ name: "pmc_session", value: c.sid(), url: ORIGIN });
      if (where) await pg.goto(ORIGIN + where, { waitUntil: "networkidle2" });
      return pg;
    }
    // Raf Practice Room's row on /admin's Clubs
    const ROW = (name) => [...document.querySelectorAll("#sessionList > li")].find((x) => (x.querySelector(".row-title") || {}).textContent === name);
    const rowState = (pg) => pg.evaluate((ROW) => {
      const li = eval("(" + ROW + ")")("Raf Practice Room");
      if (!li) return null;
      const sel = li.querySelector("select.role-pick");
      return {
        badges: [...li.querySelectorAll(".all-marks .badge")].map((b) => b.textContent),
        trail: (li.querySelector(".all-trail") || {}).textContent || "",
        flags: [...li.querySelectorAll(".all-flag-line")].map((f) => ({ text: f.querySelector(".all-flag-words").textContent, hidden: f.hidden, reviewed: f.classList.contains("flag-reviewed"), tools: f.querySelector(".all-flag-tools").textContent })),
        mode: sel ? sel.value : null, options: sel ? sel.options.length : 0,
        buttons: [...li.querySelectorAll(":scope > .row-actions button")].map((b) => b.textContent)
      };
    }, ROW.toString());
    const status = (pg, id) => pg.evaluate((id) => document.getElementById(id).textContent, id || "sessionsStatus");

    // ---- /admin: the Club row ----
    const ap = await page("boss-admin", boss, "/admin");
    await until(() => ap.evaluate(() => !document.getElementById("adminUi").hidden && document.querySelectorAll("#sessionList > li").length >= 2));
    let row = await until(() => rowState(ap));
    check("🛡 /admin › Clubs: Raf Practice Room “⏳ Waiting for approval”, “🚩 Olive Owner took back 3 games they didn't record”, the drop list on ⏳ (3 choices), “✅ Approve” and “🗑 Delete…”",
      row && row.badges.join() === "⏳ Waiting for approval" && row.flags.length === 1 && row.flags[0].text === "🚩 Olive Owner took back 3 games they didn't record"
        && row.mode === "pending" && row.options === 3 && row.buttons.join() === "✅ Approve,🗑 Delete…", row);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await ap.screenshot({ path: path.join(OUT, "flags-admin-waiting.png"), fullPage: true }); }
    const links = await ap.evaluate((ROW) => {
      const li = eval("(" + ROW + ")")("Raf Practice Room");
      const who = li.querySelector(".all-flag-words a.who"), see = li.querySelector("a.flag-see");
      return { who: who && new URL(who.href).pathname + new URL(who.href).search, whoText: who && who.textContent, see: see && new URL(see.href).pathname + new URL(see.href).search, seeText: see && see.textContent };
    }, ROW.toString());
    const want = "/manage?club=" + raf.id + "&show=activity&kind=voids&actor=" + oliveId;
    check("...“Olive Owner” is a link to the Club's Activity filtered to her take-backs (" + want + "), and so is “🔎 See it in Activity”",
      links.who === want && links.whoText === "Olive Owner" && links.see === want && links.seeText === "🔎 See it in Activity", links);

    // 🚫 picked: asked first - Cancel changes nothing
    await ap.evaluate((ROW) => {
      const sel = eval("(" + ROW + ")")("Raf Practice Room").querySelector("select.role-pick");
      sel.value = "excluded";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }, ROW.toString());
    const askedOut = await until(() => ap.evaluate(() => { const f = document.querySelector("#sessionList form.confirm"); return f && f.querySelector("p").textContent; }));
    await ap.evaluate(() => [...document.querySelectorAll("#sessionList form.confirm button")].find((b) => b.textContent === "Cancel").click());
    await sleep(300);
    row = await rowState(ap);
    check("...🚫 picked: asked “Leave Raf Practice Room's " + n + " games out of every rating?” - Cancel: the drop list back on ⏳, still waiting on the server",
      askedOut === "Leave Raf Practice Room's " + n + " games out of every rating?" && row.mode === "pending" && (await rafRow()).ratingsMode === "pending" && !(await ap.$("#sessionList form.confirm")), { askedOut, row });

    // ✅ Approve: asked first, then counted - "Approved by The Boss, …"
    await ap.evaluate((ROW) => [...eval("(" + ROW + ")")("Raf Practice Room").querySelectorAll("button")].find((b) => b.textContent === "✅ Approve").click(), ROW.toString());
    const askedIn = await until(() => ap.evaluate(() => { const f = document.querySelector("#sessionList form.confirm"); return f && { q: f.querySelector("p").textContent, yes: f.querySelector("button[type=submit]").textContent }; }));
    await ap.evaluate(() => document.querySelector("#sessionList form.confirm button[type=submit]").click());
    await until(() => ap.evaluate(() => /count for ratings now/.test(document.getElementById("sessionsStatus").textContent)), 10000);
    row = await until(async () => { const r = await rowState(ap); return r && /Approved by/.test(r.trail) && r; });
    const after = await rafRow();
    check("...✅ Approve: asked “Count Raf Practice Room's " + n + " games for every rating?” (“✅ Count them”), then “✅ Raf Practice Room's games count for ratings now…” - counted on the server, “" + (row && row.trail) + "”, the badge “✅ Counted for ratings”, no Approve",
      askedIn && askedIn.q === "Count Raf Practice Room's " + n + " games for every rating?" && askedIn.yes === "✅ Count them" && after.ratingsMode === "counted" && after.ratingsChangedBy.name === "The Boss"
        && /^✅ Approved by The Boss, \w+ \d+, \d{4}/.test(row.trail) && row.badges.join() === "✅ Counted for ratings" && row.mode === "counted" && row.buttons.join() === "🗑 Delete…"
        && /Raf Practice Room's games count for ratings now/.test(await status(ap)), { askedIn, row, after: after.ratingsChangedBy });

    // ✓ Looked at it: hidden until there's something new; "Show the 🚩 flags already looked at" shows it
    await ap.evaluate((ROW) => [...eval("(" + ROW + ")")("Raf Practice Room").querySelectorAll(".all-flag-line button")].find((b) => b.textContent === "✓ Looked at it").click(), ROW.toString());
    await until(() => ap.evaluate(() => /hidden until something new comes up/.test(document.getElementById("sessionsStatus").textContent)), 10000);
    row = await rowState(ap);
    const server = await rafRow();
    check("...✓ Looked at it: “Raf Practice Room: that 🚩 flag is hidden until something new comes up.” - the line hidden, the server says reviewed",
      row.flags.length === 1 && row.flags[0].hidden && row.flags[0].reviewed && !server.flags.includes("voids_of_others") && server.reviewedFlags.includes("voids_of_others"), { row, flags: server.flags, reviewed: server.reviewedFlags });
    await ap.evaluate(() => document.querySelector("#tab-sessions label.all-reviewed input").click());
    row = await rowState(ap);
    check("...“Show the 🚩 flags already looked at”: back, dimmed, “✓ Looked at by The Boss, …” and “↺ Show it again”",
      !row.flags[0].hidden && /✓ Looked at by The Boss, /.test(row.flags[0].tools) && /↺ Show it again/.test(row.flags[0].tools), row);
    // 🪧 a flag changed on a Club that isn't counted (2026-12-16, the owner: "when I changed the flag, it was not clear that
    // the club will be counted for ratings, maybe a popup telling this club is not officially counted for rating would
    // clarify"): no popup while it's counted (the lines above); put on hold, a flag shown again - the popup says so
    const popupNow = () => ap.evaluate(() => { const d = document.querySelector("dialog.mg-popup"); return d && d.open ? { title: d.querySelector(".mg-popup-title").textContent, lines: [...d.querySelectorAll(".mg-popup-line")].map((p) => p.textContent), buttons: [...d.querySelectorAll("button")].map((b) => b.textContent) } : null; });
    const flagButton = (label) => ap.evaluate((ROW, label) => { const b = [...eval("(" + ROW + ")")("Raf Practice Room").querySelectorAll(".all-flag-line button")].find((x) => x.textContent === label); if (b) b.click(); return !!b; }, ROW.toString(), label);
    check("(a flag looked at on a counted Club: no popup)", !(await popupNow()));
    check("(Raf Practice Room put on hold again, through the API)", (await boss("POST", "/admin/spaces/" + raf.id + "/ratings", { mode: "pending" })).status === 200);
    await flagButton("↺ Show it again");
    let pop = await until(() => popupNow(), 10000);
    row = await rowState(ap);
    check("↺ Show it again on a Club on hold: a popup - “Raf Practice Room is not officially counted for ratings.”, “⏳ It is waiting for approval…”, “Hiding or showing a 🚩 flag doesn't change that.” - “✅ Count its games for ratings” / “Leave it as it is”; its badge “⏳ Waiting for approval”",
      !!pop && pop.title === "Raf Practice Room is not officially counted for ratings." && /^⏳ It is waiting for approval: its games don't change anyone's rating yet\.$/.test(pop.lines[0]) && pop.lines[1] === "Hiding or showing a 🚩 flag doesn't change that."
        && pop.buttons.join("|") === "✅ Count its games for ratings|Leave it as it is" && row.badges.join() === "⏳ Waiting for approval", { pop, badges: row && row.badges });
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await ap.screenshot({ path: path.join(OUT, "flags-not-counted-popup.png") }); }
    await ap.evaluate(() => [...document.querySelectorAll("dialog.mg-popup button")].find((b) => b.textContent === "Leave it as it is").click());
    await sleep(300);
    check("...Leave it as it is: closed, still on hold", !(await popupNow()) && (await rafRow()).ratingsMode === "pending");
    await flagButton("✓ Looked at it");
    pop = await until(() => popupNow(), 10000);
    await ap.evaluate(() => [...document.querySelectorAll("dialog.mg-popup button")].find((b) => /^✅ Count its games/.test(b.textContent)).click());
    await until(() => ap.evaluate(() => /games count for ratings now/.test(document.getElementById("sessionsStatus").textContent)), 10000);
    row = await rowState(ap);
    check("✓ Looked at it: the popup again - ✅ Count its games for ratings: counted on the server, “✅ Counted for ratings” on its row", !!pop && (await rafRow()).ratingsMode === "counted" && row.badges.join() === "✅ Counted for ratings" && row.mode === "counted", { pop, row });
    await ap.evaluate(() => document.querySelector("#tab-sessions label.all-reviewed input").click());

    // 🗑 Delete…: its form - why, its players - then Cancel
    await ap.evaluate((ROW) => [...eval("(" + ROW + ")")("Raf Practice Room").querySelectorAll("button")].find((b) => b.textContent === "🗑 Delete…").click(), ROW.toString());
    const del = await until(() => ap.evaluate(() => { const f = document.querySelector("#sessionList form.all-delete"); return f && f.querySelectorAll("input[type=checkbox]").length === 2 && { title: f.querySelector("h3").textContent, groups: [...f.querySelectorAll("h4")].map((h) => h.textContent) }; }));
    await ap.evaluate(() => [...document.querySelectorAll("#sessionList form.all-delete button")].find((b) => b.textContent === "Cancel").click());
    check("...🗑 Delete…: “🗑 Delete Raf Practice Room” with its 2 players (“Only in this Club (2)…”); Cancel closes it",
      del && del.title === "🗑 Delete Raf Practice Room" && /^Only in this Club \(2\)/.test(del.groups[0]) && !(await ap.$("#sessionList form.all-delete")), del);

    await ap.setViewport({ width: 390, height: 844 });
    await sleep(300);
    check("...390px: no sideways scroll on /admin", await ap.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await ap.setViewport({ width: 1200, height: 900 });
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await ap.screenshot({ path: path.join(OUT, "flags-admin.png"), fullPage: true }); }

    // ---- 🌐 All Clubs from /admin → /manage's All Clubs, the same guard; 🛡 Site admin back ----
    const allLink = await ap.evaluate(() => { const a = document.getElementById("allClubsLink"); return { shown: !a.hidden, text: a.textContent, href: a.getAttribute("href") }; });
    check("🌐 /admin's header: “🌐 All Clubs” → manage#all-clubs", allLink.shown && allLink.text === "🌐 All Clubs" && allLink.href === "manage#all-clubs", allLink);
    await Promise.all([ap.waitForNavigation({ waitUntil: "networkidle2" }), ap.click("#allClubsLink")]);
    const landed = await until(() => ap.evaluate(() => {
      const card = document.getElementById("allCard"), r = card.getBoundingClientRect();
      const li = [...document.querySelectorAll("#allList > li")].find((x) => (x.querySelector(".row-title") || {}).textContent === "Raf Practice Room");
      return !card.hidden && li && { top: Math.round(r.top), address: location.pathname + location.search + location.hash, trail: (li.querySelector(".all-trail") || {}).textContent,
        flagHidden: !!li.querySelector(".all-flag-line.flag-reviewed[hidden]"), approve: [...li.querySelectorAll("button")].some((b) => b.textContent === "✅ Approve"),
        admin: (() => { const a = document.getElementById("siteAdminLink"); return { shown: !a.hidden, text: a.textContent, href: a.getAttribute("href") }; })() };
    }), 15000);
    check("...on /manage: 🌐 All Clubs in view (the address back to /manage), Raf Practice Room with the same “✅ Approved by The Boss…” and its looked-at flag hidden",
      landed && landed.top >= -2 && landed.top < 200 && landed.address === "/manage" && /^✅ Approved by The Boss, /.test(landed.trail) && landed.flagHidden && !landed.approve, landed);
    check("...🛡 /manage's header: “🛡 Site admin” → admin, for the super manager", landed && landed.admin.shown && landed.admin.text === "🛡 Site admin" && landed.admin.href === "admin", landed && landed.admin);
    const op = await page("olive-manage", olive, "/manage");
    await until(() => op.evaluate(() => document.getElementById("loading").hidden));
    await sleep(300);
    check("...and nobody else: Olive's /manage has no 🛡 Site admin, no 🌐 All Clubs", await op.evaluate(() => document.getElementById("siteAdminLink").hidden && document.getElementById("allCard").hidden));

    // ---- a member's role: asked first ----
    await ap.evaluate(() => [...document.querySelectorAll("#spaceList button.open-row")].find((b) => b.textContent.includes("Le Bar du Coin")).click());
    await until(() => ap.evaluate(() => !document.getElementById("spaceView").hidden && document.querySelectorAll("#spaceCard select.role-pick").length > 0));
    await ap.evaluate(() => {
      const li = [...document.querySelectorAll("#spaceCard li")].find((x) => x.querySelector(".row-title") && x.querySelector(".row-title").textContent.trim() === "Kim Starter");
      const sel = li.querySelector("select.role-pick");
      sel.value = "manager";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const roleAsk = await until(() => ap.evaluate(() => { const f = document.querySelector("#spaceCard form.confirm"); return f && { q: f.querySelector("p").textContent, still: f.closest("li").querySelector("select.role-pick").value }; }));
    const roleBefore = (await boss("GET", "/spaces/" + bar.id)).body.space.members.find((m) => m.userId === kimId).role;
    await ap.evaluate(() => document.querySelector("#spaceCard form.confirm button[type=submit]").click());
    await until(async () => (await boss("GET", "/spaces/" + bar.id)).body.space.members.find((m) => m.userId === kimId).role === "manager", 10000);
    check("👥 a member's role asks first: “Make Kim Starter a manager of Le Bar du Coin?” (the list still on Player, nothing saved), then saved",
      roleAsk && roleAsk.q === "Make Kim Starter a manager of Le Bar du Coin?" && roleAsk.still === "player" && roleBefore === "player"
        && (await boss("GET", "/spaces/" + bar.id)).body.space.members.find((m) => m.userId === kimId).role === "manager", { roleAsk, roleBefore });

    // ---- the board's 👤 My account: 🛡 Site admin for the super manager only ----
    async function accountMenu(name, c) {
      const pg = await page(name, c);
      await pg.goto(ORIGIN + "/manifest.json");
      await pg.evaluate(() => {
        localStorage.clear();
        const items = { "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.homeScreenTipSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
          "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000) };
        Object.keys(items).forEach((k) => localStorage.setItem(k, items[k]));
      });
      await pg.goto(ORIGIN + "/index.html", { waitUntil: "networkidle2" });
      await until(() => pg.evaluate(() => !document.getElementById("account-menu").classList.contains("hidden")), 20000, 200);
      await pg.click("#btn-board-account");
      await until(() => pg.evaluate(() => !document.getElementById("account-menu-who").classList.contains("hidden")), 8000, 100);
      await sleep(300);
      return pg.evaluate(() => { const a = document.getElementById("account-menu-admin"); return { shown: !a.classList.contains("hidden"), text: a.textContent, href: a.getAttribute("href") }; });
    }
    const bossMenu = await accountMenu("boss-board", boss);
    const oliveMenu = await accountMenu("olive-board", olive);
    check("🎱 the board's 👤 My account: “🛡 Site admin” → admin.html for the super manager; not for Olive",
      bossMenu.shown && bossMenu.text === "🛡 Site admin" && bossMenu.href === "admin.html" && !oliveMenu.shown, { bossMenu, oliveMenu });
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
