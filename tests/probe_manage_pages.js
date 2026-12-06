// 👥🛡 The shared-session pages - manage.html (my sessions) and admin.html (the site manager's), js/spaces-client.js -
// against the REAL accounts backend (accounts/, docs/sessions-api.md), 2026-12-06. Like probe_accounts_e2e this
// probe starts the backend's Node server itself (node accounts/src/node/cli.ts --static <repo>, a temp SQLite file,
// development mode so emails go to its dev outbox, --admin-emails site.admin.e2e@example.com; port 4970 or
// MANAGE_PORT), makes its users from Node (sign up → the outbox link → confirm → sign in), drives the pages in
// headless Chrome, and stops the server at the end.
// Flows: signed out, /manage goes to sign in with ?next=/manage and comes back; the owner's session made through
// the API (owner on /manage); a second user asks to join with the code on /manage, the owner approves there -
// roles right on both sides (the player: their role, Ask to be a manager, Leave, no members); the owner makes a
// manager on /manage; a manager sees no role buttons, no rename/hand over/delete, can't answer a manager request,
// and a role change forced through the API is 403; a manager demoted meanwhile who presses Remove gets "doesn't
// allow that" and the page redrawn as a player's; asking to be a manager with the code, approved by the owner on
// /manage; a player's "Ask to be a manager", approved by the site manager on /admin (Manager requests); invite
// by email - the same words for an address with an account, one without and a member, an invitation accepted on
// /manage, one taken back; a member linked to a roster name from the session's own state document (the suggestion
// list from docs/get), a taken name refused under the field; the invite code - copy, a new one (the old one then
// "No session has this invite code"); rename, hand over (the old owner a manager), delete (the name typed first),
// restore on /admin (Deleted only); the site manager's lists (managers, accounts by email, activity) and a role
// changed by the site manager; a player leaving; a non-admin on /admin sees only "This page is for the site
// manager" (no /admin/* request made); hostile names (session, user, player) drawn as text; Back from a session
// to the list; French words; nothing wider than a phone; no email or invite code in any page's address (nor an
// invite code in any request's); no usage tracking; no page errors.
// usage: node tests/probe_manage_pages.js [screenshot dir]   (needs `cd accounts && npm ci` once; puppeteer-core
// from tests/node_modules - in a worktree without it, NODE_PATH=<the main checkout>/tests/node_modules;
// PMC_SITE=<dir> serves another build - the public one from tests/publicbuild/build-public.js, minified).
// Never 4173/4174 (the owner's Mac app).
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const SITE = path.resolve(process.env.PMC_SITE || REPO); // (the pages served: the repo, or a build of it)
// the scoreboard, as "← Back to the scoreboard" has it: index.html - "play" in the website's build
const BOARD = fs.existsSync(path.join(SITE, "play.html")) ? "play" : "index.html";
const PORT = Number(process.env.MANAGE_PORT) || 4970; // (this probe's ports: 4970-4989)
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const ADMIN_EMAIL = "site.admin.e2e@example.com";
const OUT = process.argv[2];
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the backend ----
let server = null, serverLog = "";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-manage-probe-"));
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(tmp, "accounts.sqlite"), "--static", SITE, "--admin-emails", ADMIN_EMAIL],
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
async function outbox(to) {
  const r = await fetch(API + "/dev/outbox?to=" + encodeURIComponent(to));
  return (await r.json()).messages;
}
async function emailLink(to, kind) {
  for (let i = 0; i < 40; i++) {
    const m = (await outbox(to)).find((x) => x.kind === kind);
    if (m) return m.link;
    await sleep(100);
  }
  throw new Error("no " + kind + " email for " + to);
}
// the API from Node, as a user (their session cookie)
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
// a user: signed up, confirmed from the outbox link, signed in (from Node)
async function makeUser(name, email, password) {
  const su = await call(null, "POST", "signup", { name, email, password });
  if (su.status !== 201) throw new Error("signup " + email + ": " + su.status + " " + JSON.stringify(su.data));
  const token = new URL(await emailLink(email, "verify-email")).searchParams.get("token");
  const v = await call(null, "POST", "email/verify", { token });
  if (v.status !== 200) throw new Error("verify " + email + ": " + v.status);
  return signIn({ name, email, password });
}
// "Forgot password" once, by its emailed link: the session that comes with the new password replaces the old
// one (a site manager's address needs this once - security review 2026-12-06)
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
async function signIn(u) {
  const r = await fetch(API + "/login", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ email: u.email, password: u.password }) });
  const c = r.headers.getSetCookie().map((x) => /^pmc_session=([^;]+)/.exec(x)).find(Boolean);
  if (!c) throw new Error("login " + u.email + ": " + r.status);
  u.sid = c[1];
  return u;
}

(async () => {
  let browser = null;
  const errors = [], contexts = [], navigations = [], requests = [];
  try {
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    // a page in a fresh browser - signed in as `user` (its session cookie) or not; other sites answered empty
    async function fresh(user, opts) {
      opts = opts || {};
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
      await pg.evaluateOnNewDocument((lang) => {
        try { if (lang) localStorage.setItem("poolMasterCounter.language.v1", lang); localStorage.setItem("poolMasterCounter.analyticsId.v1", "G-PROBE1234"); } catch (e) {}
      }, opts.lang || "");
      if (user) await pg.setCookie({ name: "pmc_session", value: user.sid, url: ORIGIN });
      pg.__user = user;
      return pg;
    }
    const go = (pg, p) => pg.goto(ORIGIN + "/" + p, { waitUntil: "networkidle0" });
    const here = (pg) => pg.evaluate(() => location.pathname + location.search + location.hash);
    async function type(pg, sel, v) { await pg.$eval(sel, (el) => { el.value = ""; }); await pg.type(sel, v); }
    // wait until a selector's text matches
    async function waitText(pg, sel, re, timeout) {
      await pg.waitForFunction((s, src, flags) => { const e = document.querySelector(s); return e && new RegExp(src, flags).test(e.textContent); }, { timeout: timeout || 8000 }, sel, re.source, re.flags).catch(() => {});
      return pg.$eval(sel, (e) => e.textContent).catch(() => "");
    }
    // /manage, its list drawn
    async function openManage(pg) {
      await go(pg, "manage");
      await pg.waitForFunction(() => location.pathname !== "/manage" || (document.getElementById("loading").hidden && !document.getElementById("createCard").hidden), { timeout: 8000 }).catch(() => {});
    }
    const listRows = (pg) => pg.evaluate(() => [...document.querySelectorAll("#spaceList button.open-row")].map((b) => ({ name: b.querySelector(".row-title").textContent, role: (b.querySelector(".badge") || {}).textContent || "", sub: b.querySelector(".row-sub").textContent })));
    // a session opened from the list (by its name)
    async function openSession(pg, name) {
      const ok = await pg.evaluate((n) => { const b = [...document.querySelectorAll("#spaceList button.open-row")].find((x) => x.querySelector(".row-title").textContent === n); if (b) b.click(); return !!b; }, name);
      if (!ok) return false;
      await pg.waitForFunction((n) => { const h = document.getElementById("sp-name"); return h && h.textContent === n && !document.getElementById("spaceView").hidden; }, { timeout: 8000 }, name).catch(() => {});
      await sleep(100);
      return true;
    }
    // what the open session shows (manage.html: prefix "sp"; admin.html: "ad")
    const panelState = (pg, card) => pg.evaluate((card) => {
      const c = document.getElementById(card || "spaceCard");
      const blk = (n) => c.querySelector("[data-block=" + n + "]");
      const shown = (n) => !blk(n).hidden;
      const rows = (n) => [...blk(n).querySelectorAll("ul.rows > li")].map((li) => ({
        title: (li.querySelector(".row-title") || {}).textContent || "", badges: [...li.querySelectorAll(".badge")].map((b) => b.textContent),
        sub: (li.querySelector(".row-sub") || {}).textContent || "", buttons: [...li.querySelectorAll("button")].map((b) => b.textContent.trim()), text: li.textContent
      }));
      return {
        name: c.querySelector("h2").textContent, facts: c.querySelector(".facts").textContent, top: c.querySelector(":scope > p.status").textContent,
        blocks: ["you", "requests", "members", "code", "invite", "settings", "activity"].filter(shown),
        you: blk("you").textContent, youButtons: [...blk("you").querySelectorAll("button")].map((b) => b.textContent.trim()),
        requests: shown("requests") ? rows("requests") : null, requestsText: blk("requests").textContent, members: shown("members") ? rows("members") : null,
        invites: shown("invite") ? rows("invite") : null, code: shown("code") ? c.querySelector(".code").textContent : null,
        status: Object.fromEntries(["you", "requests", "members", "code", "invite", "settings", "activity"].map((n) => [n, blk(n).querySelector(":scope > p.status").textContent]))
      };
    }, card);
    // a button in a block's row (by the row's title), clicked
    async function clickRow(pg, block, title, label, card) {
      return pg.evaluate((card, block, title, label) => {
        const c = document.getElementById(card || "spaceCard");
        const li = [...c.querySelectorAll("[data-block=" + block + "] ul.rows > li")].find((x) => (x.querySelector(".row-title") || {}).textContent === title);
        const b = li && [...li.querySelectorAll("button")].find((x) => x.textContent.trim() === label);
        if (b) b.click();
        return !!b;
      }, card, block, title, label);
    }
    async function clickButton(pg, scope, label) {
      return pg.evaluate((scope, label) => {
        const b = [...document.querySelectorAll(scope + " button")].find((x) => x.textContent.trim() === label && !x.closest("[hidden]"));
        if (b) b.click();
        return !!b;
      }, scope, label);
    }
    // the in-page "are you sure?": its question, then its yes
    const confirmText = (pg) => pg.$eval(".confirm p", (p) => p.textContent).catch(() => null);
    async function confirmYes(pg) { await pg.click(".confirm button[type=submit]"); await sleep(150); }
    async function blockNote(pg, block, re, card) { return waitText(pg, "#" + (card || "spaceCard") + " [data-block=" + block + "] > p.status", re); }
    async function topNote(pg, re, card) { return waitText(pg, "#" + (card || "spaceCard") + " > p.status", re); }
    async function shot(pg, name) {
      if (!OUT) return;
      for (const w of [390, 1368]) {
        await pg.setViewport({ width: w, height: w === 390 ? 844 : 900 });
        await sleep(150);
        await pg.screenshot({ path: path.join(OUT, "manage_" + name + "_" + w + ".png"), fullPage: true });
      }
      await pg.setViewport({ width: 1200, height: 900 });
    }
    const pwned = (pg) => pg.evaluate(() => ({ flag: window.__pwned || null, img: document.querySelectorAll("img[src='x'], img[src='y']").length }));

    // ---- the people ----
    const HOSTILE_USER = "<img src=x onerror=\"window.__pwned='user'\">Hank";
    const HOSTILE_SESSION = "<b>Bold</b><img src=y onerror=\"window.__pwned='session'\">";
    const HOSTILE_PLAYER = "<img src=x onerror=window.__pwned='player'>";
    const olive = await makeUser("Olive Owner", "olive.e2e@example.com", "chalk the cue twice");
    const pete = await makeUser("Pete Player", "pete.e2e@example.com", "corner pocket bank shot");
    const mona = await makeUser("Mona Manager", "mona.e2e@example.com", "eight ball corner pocket");
    const rita = await makeUser("Rita Requests", "rita.e2e@example.com", "green felt and rails");
    const sam = await makeUser("Sam Asks", "sam.e2e@example.com", "blue table chalk dust");
    const hank = await makeUser(HOSTILE_USER, "hank.e2e@example.com", "rail first then the eight");
    const ivy = await makeUser("Ivy Invitee", "ivy.e2e@example.com", "break and run the rack");
    const admin = await makeUser("Site Admin", ADMIN_EMAIL, "the site manager's own pass");
    const EMAILS = [olive, pete, mona, rita, sam, hank, ivy, admin].map((u) => u.email).concat(["nobody.e2e@example.com"]);

    // ---- signed out: /manage → sign in (?next=/manage) → back on /manage ----
    const o = await fresh(null);
    await go(o, "manage");
    await o.waitForFunction(() => location.pathname === "/signin", { timeout: 8000 }).catch(() => {});
    check("signed out: /manage goes to sign in with ?next=/manage", (await here(o)) === "/signin?next=%2Fmanage", await here(o));
    await type(o, "#email", olive.email);
    await type(o, "#password", olive.password);
    await Promise.all([o.waitForNavigation({ waitUntil: "networkidle0" }), o.click("#form button[type=submit]")]);
    await o.waitForFunction(() => document.getElementById("loading").hidden, { timeout: 8000 }).catch(() => {});
    const empty = await o.evaluate(() => document.getElementById("spaceList").textContent);
    check("…signed in there: back on /manage - “You're not in any session yet”", (await here(o)) === "/manage" && /not in any session yet/.test(empty), { at: await here(o), empty });
    olive.sid = (await o.browserContext().cookies(ORIGIN)).find((c) => c.name === "pmc_session").value;
    const noTracking = await o.evaluate(() => ({ tracker: !!window.PMCAnalytics, dataLayer: !!window.dataLayer, scripts: [...document.scripts].map((s) => s.src).filter((s) => /analytics|googletagmanager/.test(s)) }));
    check("no usage tracking on /manage (a visitor with it on)", !noTracking.tracker && !noTracking.dataLayer && !noTracking.scripts.length, noTracking);

    // ---- the owner's session, made through the API ----
    const made = await call(olive, "POST", "spaces", { name: "Tuesday 8-Ball at Joe's" });
    check("the owner makes a session through the API: 201, owner", made.status === 201 && made.data.space.role === "owner", made);
    const SPACE = made.data.space.id, SNAME = "Tuesday 8-Ball at Joe's";
    let code = made.data.space.inviteCode;
    await o.click("#refreshBtn");
    await o.waitForFunction(() => document.querySelectorAll("#spaceList button.open-row").length === 1, { timeout: 8000 }).catch(() => {});
    let rows = await listRows(o);
    check("🔄 Refresh: the session in the owner's list - Owner, 1 member", rows.length === 1 && rows[0].name === SNAME && rows[0].role === "Owner" && /1 member/.test(rows[0].sub), rows);

    // ---- a second user asks to join with the code, on /manage ----
    const p = await fresh(pete);
    await openManage(p);
    await type(p, "#inviteCode", code.toLowerCase().replace(/-/g, " "));
    await p.click("#joinForm button[type=submit]");
    let s = await waitText(p, "#joinStatus", /waiting/);
    check("join with the code (typed in small letters, spaces for dashes): “Your request to join <the session> is waiting for its owner or a manager.”", s === "Your request to join " + SNAME + " is waiting for its owner or a manager." && !(await p.$eval("#inviteCode", (i) => i.value)), s);
    let myReq = await p.evaluate(() => [...document.querySelectorAll("#requestList > li")].map((li) => li.textContent));
    check("…“Your requests”: the session, Waiting, To join, Take back…", myReq.length === 1 && /Tuesday 8-Ball at Joe's/.test(myReq[0]) && /Waiting/.test(myReq[0]) && /To join/.test(myReq[0]) && /Take back…/.test(myReq[0]), myReq);
    check("…the code in no address (the page's, or any request's)", !navigations.concat(requests.map((r) => r.url)).some((u) => u.toUpperCase().replace(/[^0-9A-Z]/g, "").includes(code.replace(/-/g, ""))));
    await type(p, "#inviteCode", "ZZZZZ-ZZZZZ-ZZZZZ-ZZZZZ");
    await p.click("#joinForm button[type=submit]");
    s = await waitText(p, "#inviteCode-error", /invite code/);
    check("a code nobody has (404): under the field - “No session has this invite code. Check it, or ask for a new one.”", s === "No session has this invite code. Check it, or ask for a new one." && (await p.$eval("#inviteCode", (i) => i.getAttribute("aria-invalid"))) === "true", s);
    if (OUT) await shot(p, "player_list");

    // ---- the owner approves on /manage ----
    await openManage(o);
    await openSession(o, SNAME);
    let st = await panelState(o);
    check("the owner opens the session: Owner, its blocks (requests, members, code, invite, the session itself, activity)", /Owner/.test(st.facts) && ["you", "requests", "members", "code", "invite", "settings", "activity"].every((b) => st.blocks.includes(b)) && st.code === code, st);
    check("…Pete's request waiting: “Wants to join”, Approve / Deny…", st.requests.length === 1 && st.requests[0].title === "Pete Player" && st.requests[0].badges.includes("Wants to join") && st.requests[0].buttons.join() === "Approve,Deny…", st.requests);
    check("…the page's address still /manage (no session id, no code)", (await here(o)) === "/manage");
    await clickRow(o, "requests", "Pete Player", "Approve");
    s = await blockNote(o, "requests", /in the session/);
    st = await panelState(o);
    check("Approve: “Pete Player is in the session now.”, nobody waiting", s === "Pete Player is in the session now." && st.requests.length === 0 && /Nobody is waiting/.test(st.requestsText), { s, st });
    const roleOf = (st, name) => { const m = (st.members || []).find((x) => x.title === name); return m ? m.badges.join() : null; };
    check("…members: Olive Owner (you) Owner, Pete Player Player - with their emails", roleOf(st, "Olive Owner") === "Owner" && roleOf(st, "Pete Player") === "Player" && st.members.find((x) => x.title === "Pete Player").sub.includes(pete.email), st.members);
    const oliveRow = st.members.find((x) => x.title === "Olive Owner");
    check("…no Remove or role button on the owner's own row (Player name… only)", oliveRow.buttons.join() === "Player name…", oliveRow.buttons);
    check("…Pete's row: Player name…, Make manager, Remove…", st.members.find((x) => x.title === "Pete Player").buttons.join() === "Player name…,Make manager,Remove…", st.members);

    // ---- the player's side: their role, Ask to be a manager, Leave; no members ----
    await openManage(p);
    rows = await listRows(p);
    check("Pete's list: the session - Player, 2 members", rows.length === 1 && rows[0].role === "Player" && /2 members/.test(rows[0].sub), rows);
    myReq = await p.evaluate(() => [...document.querySelectorAll("#requestList > li")].map((li) => li.textContent));
    check("…his request: Approved", /Approved/.test(myReq[0]), myReq);
    await openSession(p, SNAME);
    st = await panelState(p);
    check("Pete opens it: “You can see this session's games and scores, but not change them.”, Ask to be a manager, Leave this session… - no members, code, invitations or settings", /can see this session's games and scores, but not change them/.test(st.you) && st.youButtons.join() === "Ask to be a manager,Leave this session…" && st.blocks.join() === "you", st);
    if (OUT) await shot(p, "player_session");
    const forced = await p.evaluate((id) => fetch("/api/account/spaces/" + id + "/invite-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).then((r) => r.status), SPACE);
    check("…a player forcing a new invite code through the API: 403", forced === 403, forced);

    // ---- the owner makes a manager on /manage ----
    let r = await call(mona, "POST", "spaces/join", { inviteCode: code });
    r = await call(olive, "POST", "spaces/" + SPACE + "/requests/" + r.data.request.id + "/approve", {});
    check("(Mona joins: asked with the code, the owner approves through the API)", r.status === 200, r);
    await o.click("#spaceCard .toolbar button.secondary");
    await o.waitForFunction(() => [...document.querySelectorAll("[data-block=members] .row-title")].some((t) => t.textContent === "Mona Manager"), { timeout: 8000 }).catch(() => {});
    await clickRow(o, "members", "Mona Manager", "Make manager");
    s = await blockNote(o, "members", /manager now/);
    st = await panelState(o);
    check("🔄 Refresh, then Make manager: “Mona Manager is a manager now.”, her badge Manager, her button Make player", s === "Mona Manager is a manager now." && roleOf(st, "Mona Manager") === "Manager" && st.members.find((x) => x.title === "Mona Manager").buttons.includes("Make player"), { s, members: st.members });

    // ---- a manager: no role buttons, no rename/hand over/delete; a forced role change 403 ----
    const m = await fresh(mona);
    await openManage(m);
    await openSession(m, SNAME);
    st = await panelState(m);
    check("Mona (manager) opens it: Manager, “You help manage this session…”, Leave this session…", /Manager/.test(st.facts) && /You help manage this session/.test(st.you) && st.youButtons.join() === "Leave this session…", st);
    check("…requests, members, code, invitations, activity - not the session itself (rename, hand over, delete)", ["requests", "members", "code", "invite", "activity"].every((b) => st.blocks.includes(b)) && !st.blocks.includes("settings"), st.blocks);
    const peteRow = st.members.find((x) => x.title === "Pete Player"), oliveRowM = st.members.find((x) => x.title === "Olive Owner"), monaRow = st.members.find((x) => x.title === "Mona Manager");
    check("…no Make manager / Make player anywhere; Remove… for a player only (not the owner, not herself)", !st.members.some((x) => x.buttons.some((b) => /^Make /.test(b))) && peteRow.buttons.join() === "Player name…,Remove…" && oliveRowM.buttons.join() === "Player name…" && monaRow.buttons.join() === "Player name…", st.members);
    const inviteRoles = await m.$$eval("#spaceCard [data-block=invite] input[type=radio]", (els) => els.length);
    check("…the invitation form has no “a manager” choice for her", inviteRoles === 0, inviteRoles);
    const peteUserId = (await call(olive, "GET", "spaces/" + SPACE)).data.space.members.find((x) => x.email === pete.email).userId;
    const forcedRole = await m.evaluate((id, uid) => fetch("/api/account/spaces/" + id + "/members/" + uid + "/role", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role: "manager" }) }).then((r) => r.json().then((b) => [r.status, b.error])), SPACE, peteUserId);
    check("…a role change forced through the API: 403 forbidden", forcedRole[0] === 403 && forcedRole[1] === "forbidden", forcedRole);
    if (OUT) await shot(m, "manager_session");

    // ---- the manager-request path, approved by the owner on /manage ----
    const rt = await fresh(rita);
    await openManage(rt);
    await type(rt, "#inviteCode", code);
    await rt.click("#joinForm input[value=manager]");
    await rt.click("#joinForm button[type=submit]");
    s = await waitText(rt, "#joinStatus", /waiting/);
    check("Rita, with the code, “asking to be a manager”: “Your request to manage <the session> is waiting for its owner or the site manager.”", s === "Your request to manage " + SNAME + " is waiting for its owner or the site manager.", s);
    const notice = await outbox(olive.email);
    check("…the owner gets the short email (no names, no session name, a link to /manage)", notice.some((x) => x.kind === "manager-request" && /\/manage$/.test(x.link) && !x.text.includes("Rita") && !x.text.includes("Tuesday")), notice.map((x) => [x.kind, x.link]));
    await m.click("#spaceCard .toolbar button.secondary");
    await m.waitForFunction(() => /Rita/.test(document.querySelector("[data-block=requests]").textContent), { timeout: 8000 }).catch(() => {});
    st = await panelState(m);
    const ritaForMona = (st.requests || []).find((x) => x.title === "Rita Requests");
    check("Mona (manager) sees Rita's manager request - no Approve/Deny: “Only the owner or the site manager can answer this one.”", ritaForMona && ritaForMona.badges.includes("Wants to be a manager") && !ritaForMona.buttons.length && /Only the owner or the site manager can answer this one/.test(ritaForMona.text), st.requests);
    const ritaReq = (await call(olive, "GET", "spaces/" + SPACE)).data.space.requests.find((x) => x.kind === "manager");
    r = await call(mona, "POST", "spaces/" + SPACE + "/requests/" + ritaReq.id + "/approve", {});
    check("…forced through the API: 403 forbidden", r.status === 403 && r.data.error === "forbidden", r);
    await o.click("#spaceCard .toolbar button.secondary");
    await o.waitForFunction(() => /Rita/.test(document.querySelector("[data-block=requests]").textContent), { timeout: 8000 }).catch(() => {});
    await clickRow(o, "requests", "Rita Requests", "Approve");
    s = await blockNote(o, "requests", /manager now/);
    st = await panelState(o);
    check("the owner approves it on /manage: “Rita Requests is a manager now.” - Manager in the members", s === "Rita Requests is a manager now." && roleOf(st, "Rita Requests") === "Manager", { s, members: st.members });

    // ---- a manager demoted meanwhile presses Remove: said in words, the page redrawn as a player's ----
    const monaId = st.members.find((x) => x.title === "Mona Manager") && (await call(olive, "GET", "spaces/" + SPACE)).data.space.members.find((x) => x.email === mona.email).userId;
    const peteId = (await call(olive, "GET", "spaces/" + SPACE)).data.space.members.find((x) => x.email === pete.email).userId;
    await m.click("#spaceCard .toolbar button.secondary");
    await sleep(300);
    r = await call(olive, "POST", "spaces/" + SPACE + "/members/" + monaId + "/role", { role: "player" });
    await clickRow(m, "members", "Pete Player", "Remove…");
    check("…Remove… asks first, in the page: “Remove Pete Player from this session? They lose access at once.”", (await confirmText(m)) === "Remove Pete Player from this session? They lose access at once.", await confirmText(m));
    await confirmYes(m);
    s = await topNote(m, /doesn't allow/);
    st = await panelState(m);
    check("Mona demoted meanwhile (by the owner), presses Remove: 403 - “Your role in this session doesn't allow that.”, redrawn as a player (no members)", s === "Your role in this session doesn't allow that." && st.blocks.join() === "you" && /Player/.test(st.facts), { s, st });
    check("…and Pete is still in", (await call(olive, "GET", "spaces/" + SPACE)).data.space.members.some((x) => x.userId === peteId));
    await call(olive, "POST", "spaces/" + SPACE + "/members/" + monaId + "/role", { role: "manager" });

    // ---- a player's "Ask to be a manager", approved by the site manager on /admin ----
    r = await call(sam, "POST", "spaces/join", { inviteCode: code });
    await call(olive, "POST", "spaces/" + SPACE + "/requests/" + r.data.request.id + "/approve", {});
    const sm = await fresh(sam);
    await openManage(sm);
    await openSession(sm, SNAME);
    await clickButton(sm, "#spaceCard [data-block=you]", "Ask to be a manager");
    s = await blockNote(sm, "you", /waiting/);
    check("Sam (player): Ask to be a manager - “Your request is waiting for the owner or the site manager.”", s === "Your request is waiting for the owner or the site manager.", s);
    const adminMails = await outbox(ADMIN_EMAIL);
    check("…the site manager gets the short email, its link /admin", adminMails.some((x) => x.kind === "manager-request" && /\/admin$/.test(x.link)), adminMails.map((x) => [x.kind, x.link]));
    // (the site manager's address before its one password reset: /admin says how - and nothing else)
    const pre = await fresh(admin);
    await go(pre, "admin");
    await pre.waitForFunction(() => !document.getElementById("setupNeeded").hidden || !document.getElementById("denied").hidden, { timeout: 8000 }).catch(() => {});
    const preView = await pre.evaluate(() => ({ setup: !document.getElementById("setupNeeded").hidden, text: document.getElementById("setupNeeded").textContent, link: (document.querySelector("#setupNeeded a") || {}).getAttribute ? document.querySelector("#setupNeeded a").getAttribute("href") : null, denied: !document.getElementById("denied").hidden, ui: !document.getElementById("adminUi").hidden }));
    check("the site manager's address before its one password reset: /admin says to choose a new password once with “Forgot your password?” (a link to it) - no tabs", preView.setup && /Forgot your password/.test(preView.text) && /^forgot-password/.test(preView.link || "") && !preView.denied && !preView.ui, preView);
    await resetPassword(admin, "the site manager's new pass");
    const ad = await fresh(admin);
    await go(ad, "admin");
    await ad.waitForFunction(() => !document.getElementById("adminUi").hidden && document.querySelectorAll("#sessionList > li").length > 0, { timeout: 8000 }).catch(() => {});
    const adminSessions = await ad.evaluate(() => [...document.querySelectorAll("#sessionList button.open-row")].map((b) => b.textContent));
    check("/admin for the site manager: Sessions first - the session, its owner and counts", adminSessions.some((t) => t.includes(SNAME) && t.includes("Olive Owner") && t.includes(olive.email) && /\d members/.test(t) && /2 managers/.test(t)), adminSessions);
    const adminTracking = await ad.evaluate(() => !!window.PMCAnalytics || !!window.dataLayer);
    check("…no usage tracking on /admin", !adminTracking);
    await ad.click("#tabBtn-requests");
    await ad.waitForFunction(() => document.querySelectorAll("#requestList > li .row-title").length > 0, { timeout: 8000 }).catch(() => {});
    const adminReqs = await ad.evaluate(() => [...document.querySelectorAll("#requestList > li")].map((li) => ({ title: li.querySelector(".row-title") && li.querySelector(".row-title").textContent, text: li.textContent, buttons: [...li.querySelectorAll("button")].map((b) => b.textContent) })));
    check("Manager requests: Sam's - in the session, Player now, Approve / Deny… / Open the session", adminReqs.length === 1 && adminReqs[0].title === "Sam Asks" && adminReqs[0].text.includes("in " + SNAME) && /Player/.test(adminReqs[0].text) && adminReqs[0].buttons.join() === "Approve,Deny…,Open the session", adminReqs);
    await ad.evaluate(() => [...document.querySelectorAll("#requestList button")].find((b) => b.textContent === "Approve").click());
    s = await waitText(ad, "#requestsStatus", /manager now/);
    check("…Approve: “Sam Asks is a manager now.” - the list empty", s === "Sam Asks is a manager now." && /No manager requests waiting/.test(await ad.$eval("#requestList", (e) => e.textContent)), s);
    check("…Sam is a manager (the API)", (await call(olive, "GET", "spaces/" + SPACE)).data.space.members.find((x) => x.email === sam.email).role === "manager");
    const viaSite = (await call(olive, "GET", "spaces/" + SPACE + "/events?limit=5")).data.events.find((e) => e.type === "request_approved");
    check("…the audit trail says it was the site manager", viaSite && viaSite.viaSiteManager === true, viaSite);

    // ---- invite by email: the same words whatever the address; accepted; taken back ----
    await o.click("#spaceCard .toolbar button.secondary");
    await sleep(300);
    const inviteWords = [];
    for (const addr of [ivy.email, "nobody.e2e@example.com", pete.email]) {
      await type(o, "#sp-invite-email", addr);
      await o.click("#spaceCard [data-block=invite] button[type=submit]");
      inviteWords.push(await blockNote(o, "invite", /Invitation saved/));
      await sleep(100);
    }
    check("invite by email - an account, no account, a member: the same words each time (“Invitation saved for 14 days…”)", inviteWords.every((w) => w === "Invitation saved for 14 days. We'll email that address a link; whoever signs in with it can accept.") && new Set(inviteWords).size === 1, inviteWords);
    check("…the field emptied, the email nowhere on the page", !(await o.$eval("#sp-invite-email", (i) => i.value)) && !(await o.evaluate((e) => document.body.textContent.includes(e), "nobody.e2e@example.com")));
    st = await panelState(o);
    check("…“Invitations waiting”: three, by their hints (n***@example.com...), Take back…", st.invites.length === 3 && st.invites.every((x) => /\*\*\*@example\.com/.test(x.title) && x.buttons.join() === "Take back…"), st.invites);
    check("…an email to each address, its link /manage (nothing for the page to tell apart)", (await outbox("nobody.e2e@example.com")).some((x) => x.kind === "space-invite" && /\/manage$/.test(x.link)) && (await outbox(ivy.email)).some((x) => x.kind === "space-invite"));
    await type(o, "#sp-invite-email", "not an email");
    await o.click("#spaceCard [data-block=invite] button[type=submit]");
    s = await waitText(o, "#sp-invite-email-error", /email address/);
    check("…a bad address: under the field, nothing sent", s === "Enter an email address like name@example.com.", s);
    const nobodyHint = st.invites.find((x) => /^n\*\*\*/.test(x.title)).title;
    await clickRow(o, "invite", nobodyHint, "Take back…");
    check("Take back…: asks first - “Take back the invitation for n***@example.com? Its link stops working.”", (await confirmText(o)) === "Take back the invitation for " + nobodyHint + "? Its link stops working.", await confirmText(o));
    await confirmYes(o);
    s = await blockNote(o, "invite", /taken back/);
    check("…“Invitation taken back.” - two left", s === "Invitation taken back." && (await panelState(o)).invites.length === 2, s);
    const iv = await fresh(ivy);
    await openManage(iv);
    const ivyInv = await iv.evaluate(() => ({ shown: !document.getElementById("invitesCard").hidden, text: document.getElementById("inviteList").textContent }));
    check("Ivy (invited, has an account) on /manage: “Invitations for you” - the session, “You're invited to play in it, until …”, Accept / Decline…", ivyInv.shown && ivyInv.text.includes(SNAME) && /You're invited to play in it, until/.test(ivyInv.text) && /Accept/.test(ivyInv.text) && /Decline…/.test(ivyInv.text), ivyInv);
    await clickButton(iv, "#inviteList", "Accept");
    s = await waitText(iv, "#status", /You're in/);
    rows = await listRows(iv);
    check("…Accept: “You're in <the session> now.”, in her list as Player, the invitation gone", s === "You're in " + SNAME + " now." && rows.some((x) => x.name === SNAME && x.role === "Player") && (await iv.$eval("#invitesCard", (e) => e.hidden)), { s, rows });

    // ---- a member linked to a roster name from the session's own state ----
    const state = JSON.stringify({ players: [{ id: "a", name: "Pete" }, { id: "b", name: "Mona" }, { id: "c", name: HOSTILE_PLAYER }, { id: "d", name: "pete" }, { name: 42 }, null], gameHistory: [] });
    r = await call(olive, "POST", "spaces/" + SPACE + "/docs/write", { ops: [{ key: "poolMasterCounter.state.v2", baseVersion: 0, value: state }] });
    check("(the scoreboard's state written into the session: players Pete, Mona, a hostile name)", r.status === 200, r);
    await clickRow(o, "members", "Pete Player", "Player name…");
    await o.waitForFunction(() => document.querySelectorAll("#sp-roster option").length > 0, { timeout: 8000 }).catch(() => {});
    const options = await o.$$eval("#sp-roster option", (os) => os.map((x) => x.value));
    check("Player name…: suggestions from the session's players (docs/get) - Pete, Mona, the hostile one, once each, nothing that isn't a name", options.length === 3 && options.includes("Pete") && options.includes("Mona") && options.includes(HOSTILE_PLAYER), options);
    await o.type("#spaceCard form.inline input[name=playerName]", "Pete");
    await o.click("#spaceCard form.inline button[type=submit]");
    s = await blockNote(o, "members", /scoreboard now/);
    st = await panelState(o);
    check("…Save: “Pete Player is Pete on the scoreboard now.” - his row “on the scoreboard: Pete”", s === "Pete Player is Pete on the scoreboard now." && st.members.find((x) => x.title === "Pete Player").sub.includes("on the scoreboard: Pete"), { s, members: st.members });
    await clickRow(o, "members", "Mona Manager", "Player name…");
    await o.waitForFunction(() => document.querySelectorAll("#sp-roster option").length > 0, { timeout: 8000 }).catch(() => {});
    const monaOptions = await o.$$eval("#sp-roster option", (os) => os.map((x) => x.value));
    check("…for Mona: Pete is left out (linked to someone else)", !monaOptions.includes("Pete") && monaOptions.includes("Mona"), monaOptions);
    await o.type("#spaceCard form.inline input[name=playerName]", "pete");
    await o.click("#spaceCard form.inline button[type=submit]");
    s = await waitText(o, "#spaceCard form.inline .field-error", /already linked/);
    check("…a name already linked (any case): 409 under the field - “That player name is already linked to another member.”", s === "That player name is already linked to another member.", s);
    await type(o, "#spaceCard form.inline input[name=playerName]", HOSTILE_PLAYER);
    await o.click("#spaceCard form.inline button[type=submit]");
    s = await blockNote(o, "members", /^Mona Manager is/);
    check("…a hostile player name saved and said as text", s === "Mona Manager is " + HOSTILE_PLAYER + " on the scoreboard now." && !(await pwned(o)).flag && !(await pwned(o)).img, { s, p: await pwned(o) });
    await openManage(p);
    rows = await listRows(p);
    check("Pete's own list: “on the scoreboard: Pete”", rows[0] && rows[0].sub.includes("on the scoreboard: Pete"), rows);
    await openSession(p, SNAME);
    check("…in the session: “On the scoreboard you're Pete.”", /On the scoreboard you're Pete\./.test((await panelState(p)).you));

    // ---- the invite code: copy, a new one ----
    await clickButton(o, "#spaceCard [data-block=code]", "Copy");
    s = await blockNote(o, "code", /Copied|selected/);
    check("the invite code: Copy - “Copied.” (or selected to copy)", s === "Copied." || /selected/.test(s), s);
    await clickButton(o, "#spaceCard [data-block=code]", "New code…");
    check("New code…: asks first", /Make a new code\? The old one stops working at once/.test(await confirmText(o)), await confirmText(o));
    await confirmYes(o);
    s = await blockNote(o, "code", /new code/);
    const newCode = (await panelState(o)).code;
    check("…“Here's the new code…”, a different code", /Here's the new code/.test(s) && newCode && newCode !== code, { s, newCode, code });
    const oldTry = await call(hank, "POST", "spaces/join", { inviteCode: code });
    check("…the old code: 404 for whoever tries it", oldTry.status === 404 && oldTry.data.field === "inviteCode", oldTry);
    code = newCode;

    // ---- hostile names: a user, a session ----
    r = await call(hank, "POST", "spaces/join", { inviteCode: code });
    await o.click("#spaceCard .toolbar button.secondary");
    await o.waitForFunction(() => /Hank/.test(document.querySelector("[data-block=requests]").textContent), { timeout: 8000 }).catch(() => {});
    st = await panelState(o);
    check("a hostile user name in the requests: as text (“<img src=x onerror=…>Hank”), nothing run", st.requests.some((x) => x.title === HOSTILE_USER) && !(await pwned(o)).flag && !(await pwned(o)).img, { req: st.requests, p: await pwned(o) });
    await clickRow(o, "requests", HOSTILE_USER, "Deny…");
    check("…Deny…: asks first, the name as text in the question", (await confirmText(o)) === "Turn down " + HOSTILE_USER + "'s request to join?", await confirmText(o));
    const boldName = await o.$eval(".confirm p bdi.who", (b) => b.textContent).catch(() => null);
    check("…the name its own bold <bdi>", boldName === HOSTILE_USER, boldName);
    await confirmYes(o);
    s = await blockNote(o, "requests", /Turned down/);
    check("…“Turned down.”", s === "Turned down.", s);
    const hostileSpace = await call(hank, "POST", "spaces", { name: HOSTILE_SESSION });
    const hk = await fresh(hank);
    await openManage(hk);
    rows = await listRows(hk);
    check("a hostile session name in the list: as text", rows.some((x) => x.name === HOSTILE_SESSION) && !(await pwned(hk)).flag && !(await pwned(hk)).img, rows);
    await openSession(hk, HOSTILE_SESSION);
    st = await panelState(hk);
    check("…opened: its name as text (the title, no <b> element made)", st.name === HOSTILE_SESSION && (await hk.$$eval("#spaceCard h2 b, #spaceCard h2 img", (x) => x.length)) === 0 && !(await pwned(hk)).flag, st.name);
    const myReqHank = await hk.evaluate(() => document.getElementById("requestList").textContent);
    check("…Hank's turned-down request: Turned down", /Turned down/.test(myReqHank), myReqHank);

    // ---- rename, hand over, delete ----
    await type(o, "#sp-rename", "  Tuesday   Night 8-Ball  ");
    await o.click("#spaceCard [data-block=settings] form button[type=submit]");
    s = await blockNote(o, "settings", /Renamed/);
    const renamed = (await panelState(o)).name;
    check("Rename (spaces tidied): “Renamed.”, the new name on top", s === "Renamed." && renamed === "Tuesday Night 8-Ball", { s, renamed });
    const NAME2 = "Tuesday Night 8-Ball";
    await o.select("#sp-transfer", monaId);
    await clickButton(o, "#spaceCard [data-block=settings]", "Hand over…");
    check("Hand over…: asks first - “Hand <session> over to Mona Manager? Only they or the site manager can hand it back.”", (await confirmText(o)) === "Hand " + NAME2 + " over to Mona Manager? Only they or the site manager can hand it back.", await confirmText(o));
    await confirmYes(o);
    s = await topNote(o, /owns the session now/);
    st = await panelState(o);
    check("…“Mona Manager owns the session now.” - Olive now Manager, the session's own block gone for her", s === "Mona Manager owns the session now." && /Manager/.test(st.facts) && !st.blocks.includes("settings") && roleOf(st, "Mona Manager") === "Owner" && roleOf(st, "Olive Owner") === "Manager", { s, st });
    // the hostile session: deleted by its owner (the name typed first)
    await clickButton(hk, "#spaceCard [data-block=settings]", "Delete this session…");
    const delQ = await confirmText(hk);
    const delDisabled = await hk.$eval(".confirm button[type=submit]", (b) => b.disabled);
    await hk.type(".confirm input", "not its name");
    const stillDisabled = await hk.$eval(".confirm button[type=submit]", (b) => b.disabled);
    await type(hk, ".confirm input", HOSTILE_SESSION.toUpperCase());
    const enabled = await hk.$eval(".confirm button[type=submit]", (b) => !b.disabled);
    check("Delete this session…: asks first, the name to type - the button off until it's typed (any case)", delQ === "Delete " + HOSTILE_SESSION + " for everyone? Type its name below to confirm." && delDisabled && stillDisabled && enabled, { delQ, delDisabled, stillDisabled, enabled });
    await confirmYes(hk);
    s = await waitText(hk, "#status", /is deleted/);
    rows = await listRows(hk);
    check("…deleted: back on the list - “<name> is deleted. The site manager can bring it back within 30 days.”, gone from the list", s === HOSTILE_SESSION + " is deleted. The site manager can bring it back within 30 days." && !rows.some((x) => x.name === HOSTILE_SESSION) && !(await hk.evaluate(() => document.getElementById("listView").hidden)), { s, rows });
    check("…no dialog was used (window.confirm / alert)", !errors.some((e) => /a dialog/.test(e)));

    // ---- restore on /admin; the site manager's other lists ----
    await ad.click("#tabBtn-sessions");
    await ad.select("#sessionDeleted", "only");
    await ad.waitForFunction(() => [...document.querySelectorAll("#sessionList .row-title")].length > 0 && /Deleted/.test(document.getElementById("sessionList").textContent), { timeout: 8000 }).catch(() => {});
    const deletedRows = await ad.evaluate(() => [...document.querySelectorAll("#sessionList button.open-row")].map((b) => ({ name: b.querySelector(".row-title").textContent, text: b.textContent })));
    check("/admin, Deleted only: the hostile session - Deleted, “gone for good …”, as text", deletedRows.length === 1 && deletedRows[0].name === HOSTILE_SESSION && /Deleted/.test(deletedRows[0].text) && /gone for good/.test(deletedRows[0].text) && !(await pwned(ad)).flag, deletedRows);
    await ad.evaluate(() => document.querySelector("#sessionList button.open-row").click());
    await ad.waitForFunction(() => !document.getElementById("spaceView").hidden && document.getElementById("ad-name").textContent, { timeout: 8000 }).catch(() => {});
    await sleep(200);
    st = await panelState(ad);
    check("…opened: Deleted, “You see this session as the site manager.”, the members (read only), Restore this session", /Deleted/.test(st.facts) && /as the site manager/.test(st.you) && st.members && st.members.every((x) => !x.buttons.length) && st.blocks.includes("settings") && !st.blocks.includes("requests"), st);
    check("…the page's address still /admin", (await here(ad)) === "/admin");
    await clickButton(ad, "#spaceCard [data-block=settings]", "Restore this session");
    s = await topNote(ad, /Restored/);
    st = await panelState(ad);
    check("Restore: “Restored: its members see it again.” - live again, its blocks back", /^Restored/.test(s) && !/Deleted/.test(st.facts) && st.blocks.includes("settings") && st.blocks.includes("members"), { s, st });
    await openManage(hk);
    check("…back in its owner's list", (await listRows(hk)).some((x) => x.name === HOSTILE_SESSION));
    // the site manager changes a role in a session they aren't in
    await ad.evaluate(() => document.querySelector("#spaceCard .toolbar .link-btn").click());
    await ad.waitForFunction(() => document.getElementById("spaceView").hidden && !document.getElementById("gate").hidden, { timeout: 8000 }).catch(() => {});
    await ad.select("#sessionDeleted", "none");
    await type(ad, "#sessionQ", "night");
    await ad.click("#sessionSearch button[type=submit]");
    await ad.waitForFunction(() => document.querySelectorAll("#sessionList button.open-row").length === 1, { timeout: 8000 }).catch(() => {});
    const found = await ad.evaluate(() => [...document.querySelectorAll("#sessionList .row-title")].map((t) => t.textContent));
    check("← Back to the list, then search “night”: just that session", found.length === 1 && found[0] === NAME2, found);
    await ad.evaluate(() => document.querySelector("#sessionList button.open-row").click());
    await ad.waitForFunction(() => [...document.querySelectorAll("#spaceCard [data-block=members] .row-title")].some((t) => t.textContent === "Ivy Invitee"), { timeout: 8000 }).catch(() => {});
    st = await panelState(ad);
    check("…opened by the site manager: Site manager, every block (they may do everything)", /Site manager/.test(st.facts) && ["requests", "members", "code", "invite", "settings", "activity"].every((b) => st.blocks.includes(b)) && st.members.find((x) => x.title === "Ivy Invitee").buttons.includes("Make manager"), st);
    await clickRow(ad, "members", "Ivy Invitee", "Make manager");
    s = await blockNote(ad, "members", /manager now/);
    check("…Make manager: “Ivy Invitee is a manager now.”", s === "Ivy Invitee is a manager now.", s);
    await clickButton(ad, "#spaceCard [data-block=activity]", "Show the activity");
    await ad.waitForFunction(() => document.querySelectorAll("#spaceCard ul.events li").length > 3, { timeout: 8000 }).catch(() => {});
    const acts = await ad.$$eval("#spaceCard ul.events li", (lis) => lis.map((li) => li.textContent));
    check("…its activity: newest first - “Site Admin made Ivy Invitee a manager (as the site manager)”, the hand-over", /^Site Admin made Ivy Invitee a manager\(as the site manager\)/.test(acts[0]) && acts.some((t) => /Olive Owner handed the session over to Mona Manager/.test(t)), acts.slice(0, 6));
    const firstPage = acts.length;
    const moreShown = await clickButton(ad, "#spaceCard [data-block=activity]", "Show more");
    await ad.waitForFunction((n) => document.querySelectorAll("#spaceCard ul.events li").length > n, { timeout: 8000 }, firstPage).catch(() => {});
    const allOfIt = await ad.$$eval("#spaceCard ul.events li", (lis) => lis.map((li) => li.textContent));
    check("…25 at a time: Show more - the older ones under them, down to “Olive Owner created the session”", firstPage === 25 && moreShown && allOfIt.length > 25 && /Olive Owner created the session/.test(allOfIt[allOfIt.length - 1]) && allOfIt.some((t) => /Olive Owner let Pete Player join/.test(t)), { firstPage, moreShown, n: allOfIt.length, last: allOfIt[allOfIt.length - 1] });
    await ad.evaluate(() => document.querySelector("#spaceCard .toolbar .link-btn").click());
    await ad.click("#tabBtn-managers");
    await ad.waitForFunction(() => document.querySelectorAll("#managerList > li .row-title").length > 2, { timeout: 8000 }).catch(() => {});
    const mgrs = await ad.evaluate(() => [...document.querySelectorAll("#managerList > li")].map((li) => li.textContent));
    check("Managers: every owner and manager - Mona (Owner), Olive, Rita, Sam, Ivy (Manager) of the session; Hank (Owner) of his", mgrs.some((t) => /Mona Manager/.test(t) && /Owner/.test(t) && t.includes(NAME2)) && ["Olive Owner", "Rita Requests", "Sam Asks", "Ivy Invitee"].every((n) => mgrs.some((t) => t.includes(n) && /Manager/.test(t))) && mgrs.some((t) => t.includes(HOSTILE_USER) && t.includes(HOSTILE_SESSION)), mgrs);
    await ad.click("#tabBtn-accounts");
    await type(ad, "#accountQ", "pete.e2e");
    await ad.click("#accountSearch button[type=submit]");
    await ad.waitForFunction(() => document.querySelectorAll("#accountList > li").length === 1 && /pete\.e2e@example\.com/.test(document.getElementById("accountList").textContent), { timeout: 8000 }).catch(() => {});
    const accts = await ad.evaluate(() => [...document.querySelectorAll("#accountList > li")].map((li) => li.textContent));
    check("Accounts, by email (“pete.e2e”): his account - ✓ Confirmed, owns 0 · in 1", accts.length === 1 && /pete\.e2e@example\.com/.test(accts[0]) && /✓ Confirmed/.test(accts[0]) && /owns 0 · in 1/.test(accts[0]), accts);
    await clickButton(ad, "#accountList", "Their sessions");
    await ad.waitForFunction(() => /Tuesday Night/.test(document.getElementById("accountList").textContent), { timeout: 8000 }).catch(() => {});
    check("…Their sessions: the session, Player", /Tuesday Night 8-Ball/.test(await ad.$eval("#accountList", (e) => e.textContent)) && /Player/.test(await ad.$eval("#accountList", (e) => e.textContent)));
    await ad.click("#tabBtn-activity");
    await ad.waitForFunction(() => document.querySelectorAll("#eventList > li").length > 5, { timeout: 8000 }).catch(() => {});
    const allActs = await ad.$$eval("#eventList > li", (lis) => lis.map((li) => li.textContent));
    check("Activity (every session): newest first, with “in <session>” and Open the session", allActs.length > 10 && /Site Admin made Ivy Invitee a manager/.test(allActs[0]) && allActs[0].includes("in " + NAME2) && /Open the session/.test(allActs[0]) && allActs.some((t) => /restored the session/.test(t)), allActs.slice(0, 4));
    if (OUT) await shot(ad, "admin_activity");

    // ---- a player leaves ----
    await openManage(iv);
    await openSession(iv, NAME2);
    // (Ivy is a manager now: Leave this session… is still hers)
    await clickButton(iv, "#spaceCard [data-block=you]", "Leave this session…");
    check("Leave this session…: asks first", /^Leave Tuesday Night 8-Ball\? To come back you'll need the invite code or a new invitation\.$/.test(await confirmText(iv)), await confirmText(iv));
    await confirmYes(iv);
    s = await waitText(iv, "#status", /You've left/);
    check("…“You've left <the session>.” - back on the list, not in it", s === "You've left " + NAME2 + "." && !(await listRows(iv)).some((x) => x.name === NAME2), s);

    // ---- Back from a session goes to the list ----
    await openManage(p);
    await openSession(p, NAME2);
    await p.goBack();
    await p.waitForFunction(() => !document.getElementById("listView").hidden, { timeout: 5000 }).catch(() => {});
    check("the browser's Back from a session: the list (still /manage)", !(await p.evaluate(() => document.getElementById("listView").hidden)) && (await here(p)) === "/manage");
    await p.goForward();
    await p.waitForFunction((n) => !document.getElementById("spaceView").hidden && document.getElementById("sp-name").textContent === n, { timeout: 5000 }, NAME2).catch(() => {});
    check("…Forward: the session again", (await p.evaluate(() => document.getElementById("sp-name").textContent)) === NAME2);

    // ---- a non-admin on /admin: nothing but the sentence ----
    const before = requests.length;
    await go(p, "admin");
    await p.waitForFunction(() => !document.getElementById("denied").hidden, { timeout: 8000 }).catch(() => {});
    const na = await p.evaluate(() => ({ denied: document.getElementById("denied").textContent.trim(), ui: !document.getElementById("adminUi").hidden, lists: ["sessionList", "requestList", "managerList", "accountList", "eventList"].map((id) => document.getElementById(id).children.length).reduce((a, b) => a + b, 0), refresh: !document.getElementById("refreshBtn").hidden }));
    const adminCalls = requests.slice(before).filter((x) => x.page === p && /\/api\/account\/admin\//.test(x.url));
    check("a signed-in non-admin on /admin: “This page is for the site manager.” - no tabs, no rows, no /admin/* request", na.denied === "This page is for the site manager." && !na.ui && na.lists === 0 && !na.refresh && adminCalls.length === 0, { na, adminCalls: adminCalls.map((x) => x.url) });
    const signedOutAdmin = await fresh(null);
    await go(signedOutAdmin, "admin");
    await signedOutAdmin.waitForFunction(() => location.pathname === "/signin", { timeout: 8000 }).catch(() => {});
    check("signed out, /admin: sign in with ?next=/admin", (await here(signedOutAdmin)) === "/signin?next=%2Fadmin", await here(signedOutAdmin));

    // ---- the account page's links ----
    await go(o, "account");
    await o.waitForSelector("#who:not([hidden])", { timeout: 8000 }).catch(() => {});
    const oLinks = await o.evaluate(() => ({ manage: document.getElementById("manageLink").getAttribute("href"), admin: !document.getElementById("adminLink").hidden }));
    await go(ad, "account");
    await ad.waitForSelector("#who:not([hidden])", { timeout: 8000 }).catch(() => {});
    const aLinks = await ad.evaluate(() => ({ manage: document.getElementById("manageLink").getAttribute("href"), admin: !document.getElementById("adminLink").hidden, href: document.getElementById("adminLink").getAttribute("href") }));
    check("account page: “👥 Manage my sessions” → manage for everyone; “🛡 Site admin” → admin only for the site manager", oLinks.manage === "manage" && !oLinks.admin && aLinks.admin && aLinks.href === "admin", { oLinks, aLinks });
    const backs = [];
    for (const pg of [o, ad]) for (const name of ["manage", "admin"]) { await go(pg, name); backs.push(await pg.$eval('a[data-i18n="acct.backToScoreboard"]', (a) => a.getAttribute("href"))); }
    check("every page: “← Back to the scoreboard” → " + BOARD + " (index.html; play on the website)", backs.every((h) => h === BOARD), backs);

    // ---- French ----
    const fr = await fresh(olive, { lang: "french" });
    await openManage(fr);
    await sleep(300);
    const frWords = await fr.evaluate(() => ({ h1: document.querySelector("h1").textContent, title: document.title, join: document.getElementById("joinTitle").textContent, role: (document.querySelector("#spaceList .badge") || {}).textContent }));
    check("French: “Vos sessions”, its title, “Rejoindre une session”, the role “Gérant”", frWords.h1 === "Vos sessions" && frWords.title === "Vos sessions - Pool Master Counter" && frWords.join === "Rejoindre une session" && frWords.role === "Gérant", frWords);

    // ---- phone width ----
    const ph = await fresh(olive);
    await ph.setViewport({ width: 390, height: 844 });
    const wide = [];
    await openManage(ph);
    if ((await ph.evaluate(() => document.documentElement.scrollWidth)) > 390) wide.push("manage list " + (await ph.evaluate(() => document.documentElement.scrollWidth)));
    await openSession(ph, NAME2);
    await clickRow(ph, "members", "Pete Player", "Remove…");
    if ((await ph.evaluate(() => document.documentElement.scrollWidth)) > 390) wide.push("manage session " + (await ph.evaluate(() => document.documentElement.scrollWidth)));
    const gutter = await ph.evaluate(() => { const r = document.querySelector("#spaceCard").getBoundingClientRect(); return [Math.round(r.left), Math.round(390 - r.right)]; });
    if (OUT) await ph.screenshot({ path: path.join(OUT, "manage_owner_session_390.png"), fullPage: true });
    const pa = await fresh(admin);
    await pa.setViewport({ width: 390, height: 844 });
    await go(pa, "admin");
    await pa.waitForFunction(() => document.querySelectorAll("#sessionList > li").length > 0, { timeout: 8000 }).catch(() => {});
    if ((await pa.evaluate(() => document.documentElement.scrollWidth)) > 390) wide.push("admin " + (await pa.evaluate(() => document.documentElement.scrollWidth)));
    if (OUT) await pa.screenshot({ path: path.join(OUT, "admin_390.png"), fullPage: true });
    check("at 390px nothing scrolls sideways (/manage list and session with a question open, /admin); 16px at the sides", wide.length === 0 && gutter[0] === 16 && gutter[1] === 16, { wide, gutter });

    // ---- what went out ----
    const pageUrls = navigations.filter((u) => u.startsWith(ORIGIN));
    const leaky = pageUrls.filter((u) => EMAILS.some((e) => decodeURIComponent(u).toLowerCase().includes(e)) || /join=|code=|token=|spaceId=|email=/i.test(u));
    check("no email, code or id in any page's address (" + pageUrls.length + " pages opened)", leaky.length === 0, leaky);
    const allCodes = [made.data.space.inviteCode, code].map((c) => c.replace(/-/g, ""));
    const codeInUrl = requests.filter((x) => allCodes.some((c) => x.url.toUpperCase().replace(/[^0-9A-Z]/g, "").includes(c)));
    check("no invite code in any request's address (" + requests.length + " requests)", codeInUrl.length === 0, codeInUrl.map((x) => x.url));
    const emailInApi = requests.filter((x) => /\/api\/account\//.test(x.url) && !/\/admin\/accounts\?/.test(x.url) && EMAILS.some((e) => decodeURIComponent(x.url).toLowerCase().includes(e.split("@")[0])));
    check("no email in any API address but the site manager's account search (GET admin/accounts?q=, as the contract has it)", emailInApi.length === 0, emailInApi.map((x) => x.url));
    for (const pg of [o, p, m, ad, hk]) {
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
