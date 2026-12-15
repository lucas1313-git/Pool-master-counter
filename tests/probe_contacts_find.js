// 🔎 Find a contact, ➕ add them one by one (2026-12-08, the owner: "send another agent to add a find in my contact
// players one by one") - 🛠 Manage Clubs › ➕ Add players › From your contacts (manage.html, js/spaces-client.js) and the
// app's 📇 Contact sheet (index.html, js/app.js) - against the REAL accounts backend: this probe starts its Node server
// itself (node accounts/src/node/cli.ts --static <repo>, a SQLite file in a temp folder, development mode - emails go
// to the dev outbox), on port 5710 (FIND_PORT; this probe's ports: 5700-5749, never 4173/4174), and stops it at the end.
// /manage: the find box over the Club's contacts - a name, an email or a phone; no case, no accents (Zoë, Ångström,
// Łukasz, Dupré); a phone's digits however it's written; every word in any order; nothing found said so; Select all
// ticks only the rows shown; ➕ Add on a row: that contact on the roster and on the scoreboard's list, invited when
// they have an email (no invitation without one), "✓ On the roster…" on the row, the row out of the "to add" ones (no
// box to tick, Select all and Add selected leave it), the find box keeping its words and the focus; a refusal said on
// its row, the row still there to try again; the ticked batch (Select all, Add selected) as it was; 390px wide: no
// sideways scroll, 44px+ to tap, a tap on ➕ Add. The app: the find box at the top of the list (name, nickname, email,
// phone digits), "N of M shown", nobody found said so; ✅ Select All picks only the rows shown, one ticked under
// another find stays ticked and is said; 390px, light and dark themes; 🏛 Show one Club's players - the find narrows
// those, its roster's email and phone count, ✅ Select All picks only those found. No page errors.
// usage: node tests/probe_contacts_find.js [screenshot dir]   (needs `cd accounts && npm ci` once; puppeteer-core from
// tests/node_modules - in a worktree, a link to the main checkout's)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.FIND_PORT) || 5710;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-contacts-find-"));
const OUT = process.argv[2];
const PASSWORD = "a long pass phrase 4 the find";
const STATE = "poolMasterCounter.state.v2", CONTACTS = "poolMasterCounter.contacts.v1";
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
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(TMP, "accounts.sqlite"), "--static", REPO, "--admin-emails", "boss.find@example.com"],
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

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set FIND_PORT to another in 5700-5749");
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    async function page(name, sid) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(name + ": console " + m.text()); });
      pg.on("dialog", (d) => { errors.push(name + ": a dialog " + d.message()); d.dismiss().catch(() => {}); });
      await pg.setRequestInterception(true);
      pg.__fail = null;
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
        if (pg.__fail && pg.__fail(r)) { pg.__fail = null; return r.respond({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "busy" }) }); }
        r.continue();
      });
      if (sid) await pg.setCookie({ name: "pmc_session", value: sid, url: ORIGIN });
      return pg;
    }
    async function shot(pg, name) {
      if (!OUT) return;
      await pg.screenshot({ path: path.join(OUT, "find_" + name + ".png"), fullPage: true });
    }

    // ==== 🛠 Manage Clubs › ➕ Add players › From your contacts ====
    const O = await signUpConfirmed("Olive Owner", "olive.find@example.com");
    const club = (await O("POST", "/spaces", { name: "Find Club" })).body.space;
    check("(Olive's Club made through the API)", !!club && !!club.id, club);
    // (Pat Picker plays in another of Olive's Clubs: his contact here is asked about - "This is them")
    const other = (await O("POST", "/spaces", { name: "Other Club" })).body.space;
    const pat = (await O("POST", "/spaces/" + other.id + "/players", { name: "Pat Picker" })).body.player;
    check("(Pat Picker on Olive's Other Club's roster)", !!pat && !!pat.playerId, pat);
    const CONTACTS_DOC = JSON.stringify({
      "Zoë Ångström": { email: "zoe.find@example.com", phone: "+1 (514) 555-0123" },
      "Bob Martin": { email: "bob.find@example.com" },
      "Bobby Tables": { phone: "514.555.9876" },
      "Ana María": {},
      "Carl Dupré": { phone: "438 555 0100" },
      "Łukasz Nowak": { phone: "+48 600 700 800" },
      "Dee Dee": { email: "dee.find@example.com", phone: "438-555-0199" },
      "Pat Picker": {}
    });
    const w = await O("POST", "/spaces/" + club.id + "/docs/write", { ops: [{ key: "private:" + CONTACTS, baseVersion: 0, value: CONTACTS_DOC }] });
    check("(its managers-only contacts document written: 8 contacts - accents, phones written every way, nothing but a name, one who plays in Olive's Other Club)", w.status === 200, w);
    const rosterNames = async () => ((await O("GET", "/spaces/" + club.id + "/players?inactive=1")).body.players || []).map((p) => p.name);
    const invitedNames = async () => ((await O("GET", "/spaces/" + club.id)).body.space.invites || []).map((i) => i.playerName);
    const boardNames = async () => {
      const d = ((await O("POST", "/spaces/" + club.id + "/docs/get", { keys: [STATE] })).body.docs || [])[0];
      return d && d.value ? (JSON.parse(d.value).players || []).map((p) => p.name) : [];
    };

    const m = await page("manage", O.sid());
    await m.goto(ORIGIN + "/manage", { waitUntil: "networkidle0" });
    await m.waitForFunction(() => [...document.querySelectorAll("#spaceList button.open-row")].some((b) => b.querySelector(".row-title").textContent === "Find Club"), { timeout: 10000 });
    await m.evaluate(() => [...document.querySelectorAll("#spaceList button.open-row")].find((b) => b.querySelector(".row-title").textContent === "Find Club").click());
    await m.waitForFunction(() => { const s = document.querySelector("#spaceCard [data-block=contacts]"); return s && !s.hidden && [...s.querySelectorAll("button")].some((b) => b.textContent === "Show the contacts"); }, { timeout: 10000 });
    const findHiddenBefore = await m.evaluate(() => { const f = document.getElementById("sp-contacts-find"); return !f || !!f.closest("[hidden]"); });
    check("➕ Add players before the contacts are shown: no find box yet", findHiddenBefore);
    await m.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=contacts] button")].find((b) => b.textContent === "Show the contacts").click());
    await m.waitForFunction(() => document.querySelectorAll("#spaceCard ul.contact-list > li").length === 8, { timeout: 10000 });
    const layout = await m.evaluate(() => {
      const sec = document.querySelector("#spaceCard [data-block=contacts]"), input = document.getElementById("sp-contacts-find"), form = sec.querySelector("form.contacts-form");
      const sub = [...sec.querySelectorAll("h4.sub")].find((h) => /From your contacts/.test(h.textContent));
      return {
        label: (document.querySelector('label[for="sp-contacts-find"]') || {}).textContent, type: input.type, placeholder: input.placeholder, shown: !input.closest("[hidden]"),
        afterSub: !!sub && !!(sub.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING), beforeList: !!(input.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING), inForm: !!input.closest("form"),
        adds: [...sec.querySelectorAll("ul.contact-list > li")].map((li) => { const b = li.querySelector("button.contact-add"); return b && b.textContent + " | " + b.getAttribute("aria-label"); })
      };
    });
    check("From your contacts: “🔎 Find” over the list (under its heading, before the ticked list, outside its form), “Name, email or phone”",
      layout.label === "🔎 Find" && layout.type === "search" && layout.placeholder === "Name, email or phone" && layout.shown && layout.afterSub && layout.beforeList && !layout.inForm, layout);
    check("…an “➕ Add” on every row, named for its contact (“Add Zoë Ångström”…)", layout.adds.length === 8 && layout.adds.every((a) => /^➕ Add \| Add .+/.test(a || "")) && layout.adds.includes("➕ Add | Add Zoë Ångström"), layout.adds);

    const shownRows = () => m.evaluate(() => [...document.querySelectorAll("#spaceCard ul.contact-list > li")].filter((li) => !li.hidden && li.offsetParent !== null).map((li) => li.querySelector("bdi.who").textContent));
    const findCount = () => m.evaluate(() => document.getElementById("sp-contacts-find-count").textContent);
    async function find(text) {
      await m.evaluate((t) => { const i = document.getElementById("sp-contacts-find"); i.value = t; i.dispatchEvent(new Event("input", { bubbles: true })); }, text);
      return shownRows();
    }
    // (typed for real: key by key)
    await m.click("#sp-contacts-find");
    await m.keyboard.type("zoe");
    let rows = await shownRows();
    check("typed “zoe”: Zoë Ångström only (no accents asked) - “1 of 8 shown”", rows.join() === "Zoë Ångström" && (await findCount()) === "1 of 8 shown", { rows, count: await findCount() });
    rows = await find("ANGSTROM");
    check("“ANGSTROM”: Zoë (no case, the Å an A)", rows.join() === "Zoë Ångström", rows);
    rows = await find("lukasz");
    check("“lukasz”: Łukasz Nowak (the Ł an L)", rows.join() === "Łukasz Nowak", rows);
    rows = await find("dupre");
    check("“dupre”: Carl Dupré", rows.join() === "Carl Dupré", rows);
    rows = await find("5145550123");
    check("“5145550123”: Zoë - her “+1 (514) 555-0123”, the digits whatever the writing", rows.join() === "Zoë Ångström", rows);
    rows = await find("514 555");
    check("“514 555”: Zoë and Bobby (“514.555.9876”)", rows.join() === "Zoë Ångström,Bobby Tables" || rows.join() === "Bobby Tables,Zoë Ångström", rows);
    rows = await find("(438) 555-0199");
    check("“(438) 555-0199”: Dee Dee (written “438-555-0199”)", rows.join() === "Dee Dee", rows);
    rows = await find("bob.find@");
    check("“bob.find@”: Bob Martin, by his email", rows.join() === "Bob Martin", rows);
    rows = await find("martin bob");
    check("“martin bob”: Bob Martin - every word, in any order", rows.join() === "Bob Martin", rows);
    rows = await find("xyz");
    let count = await findCount();
    check("“xyz”: nobody - “No contact matches “xyz”.”", rows.length === 0 && count === "No contact matches “xyz”.", { rows, count });
    rows = await find("bob");
    check("“bob”: Bob Martin and Bobby Tables - “2 of 8 shown”", rows.slice().sort().join() === "Bob Martin,Bobby Tables" && (await findCount()) === "2 of 8 shown", rows);
    const ticked = () => m.evaluate(() => [...document.querySelectorAll("#spaceCard ul.contact-list > li")].filter((li) => { const b = li.querySelector("input[type=checkbox]"); return b && b.checked; }).map((li) => li.querySelector("bdi.who").textContent).sort());
    await m.click("#sp-contacts-all");
    let t = await ticked();
    check("…Select all: only the two shown are ticked", t.join() === "Bob Martin,Bobby Tables" && (await m.$eval("#sp-contacts-all", (b) => b.checked)), t);
    await m.click("#sp-contacts-all");
    check("…Select all again: none ticked", (await ticked()).length === 0, await ticked());
    await shot(m, "manage_found_1200");

    // ➕ one by one: Bob (an email: on the roster and invited), the find box keeps its words and the focus
    await find("bob mar");
    await m.focus("#sp-contacts-find");
    const bobAdd = await m.evaluateHandle(() => [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((li) => li.querySelector("bdi.who").textContent === "Bob Martin").querySelector("button.contact-add"));
    await bobAdd.click();
    const bobRow = await until(() => m.evaluate(() => {
      const li = [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((x) => x.querySelector("bdi.who").textContent === "Bob Martin");
      const r = li && li.querySelector(".contact-result");
      return r && { result: r.textContent, kind: r.className, done: li.classList.contains("contact-done"), box: !!li.querySelector("input[type=checkbox]"), add: !!li.querySelector("button.contact-add"), shown: !li.hidden };
    }), 15000);
    const focusAfter = await m.evaluate(() => ({ id: document.activeElement && document.activeElement.id, value: document.getElementById("sp-contacts-find").value, note: document.querySelector("#spaceCard [data-block=contacts] > p.status").textContent }));
    check("➕ Add on Bob Martin's row (“bob mar” found): “✓ On the roster, invited by email” on his row - no box to tick, no ➕ Add: out of the “to add” ones, still shown",
      !!bobRow && bobRow.result === "✓ On the roster, invited by email" && /ok/.test(bobRow.kind) && bobRow.done && !bobRow.box && !bobRow.add && bobRow.shown, bobRow);
    check("…the find box keeps “bob mar” and the focus (for the next one); the block's line says it too, for a screen reader", focusAfter.id === "sp-contacts-find" && focusAfter.value === "bob mar" && focusAfter.note === "Bob Martin: ✓ On the roster, invited by email", focusAfter);
    check("…Bob Martin on the Club's roster, invited as “Bob Martin”, and on its scoreboard's list", (await rosterNames()).includes("Bob Martin") && (await invitedNames()).includes("Bob Martin") && (await boardNames()).includes("Bob Martin"), { roster: await rosterNames(), invites: await invitedNames(), board: await boardNames() });
    const boxesLeft = await m.evaluate(() => document.querySelectorAll("#spaceCard ul.contact-list > li input[type=checkbox]").length);
    check("…7 contacts left to tick", boxesLeft === 7, boxesLeft);

    // the next one straight from the keyboard: the find box's words replaced, Ana (nothing but a name): on, not invited
    await m.$eval("#sp-contacts-find", (i) => i.select());
    await m.keyboard.type("ana");
    rows = await shownRows();
    check("…typed on in the same box (“ana”): Ana María", rows.join() === "Ana María", rows);
    const invitesBefore = (await invitedNames()).length;
    await m.evaluate(() => [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((li) => li.querySelector("bdi.who").textContent === "Ana María").querySelector("button.contact-add").click());
    const anaRow = await until(() => m.evaluate(() => { const li = [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((x) => x.querySelector("bdi.who").textContent === "Ana María"); const r = li && li.querySelector(".contact-result"); return r && r.textContent; }), 15000);
    check("…➕ Add: “✓ On the roster” - on the roster, no invitation (no email)", anaRow === "✓ On the roster" && (await rosterNames()).includes("Ana María") && (await invitedNames()).length === invitesBefore, { anaRow, invites: await invitedNames() });
    check("…the focus back in the find box, “ana” kept", await m.evaluate(() => document.activeElement.id === "sp-contacts-find" && document.activeElement.value === "ana"));

    // a refusal: said on its row; the row still to add; tried again
    await find("dee");
    m.__fail = (r) => r.method() === "POST" && /\/players\/candidates$/.test(r.url());
    await m.evaluate(() => [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((li) => li.querySelector("bdi.who").textContent === "Dee Dee").querySelector("button.contact-add").click());
    const deeErr = await until(() => m.evaluate(() => { const li = [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((x) => x.querySelector("bdi.who").textContent === "Dee Dee"); const r = li && li.querySelector(".contact-result"); return r && { text: r.textContent, kind: r.className, box: !!li.querySelector("input[type=checkbox]"), add: !!li.querySelector("button.contact-add:not([disabled])") }; }), 15000);
    check("➕ Add refused (the server busy): its words on the row - “Busy right now. Please try again in a moment.” - the row still to tick and to add, Dee not on the roster",
      !!deeErr && deeErr.text === "Busy right now. Please try again in a moment." && /error/.test(deeErr.kind) && deeErr.box && deeErr.add && !(await rosterNames()).includes("Dee Dee"), deeErr);
    await m.evaluate(() => [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((li) => li.querySelector("bdi.who").textContent === "Dee Dee").querySelector("button.contact-add").click());
    const deeOk = await until(() => m.evaluate(() => { const li = [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((x) => x.querySelector("bdi.who").textContent === "Dee Dee"); const r = li && li.querySelector(".contact-result"); return r && /On the roster/.test(r.textContent) && r.textContent; }), 15000);
    check("…➕ Add again: “✓ On the roster, invited by email”", deeOk === "✓ On the roster, invited by email" && (await rosterNames()).includes("Dee Dee"), deeOk);

    // one who may already play in Olive's Clubs: asked about above (“Is Pat Picker one of these players?”), said on his
    // row; “This is them” - the same player, and his row gone from the list
    await find("pat");
    await m.evaluate(() => [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((li) => li.querySelector("bdi.who").textContent === "Pat Picker").querySelector("button.contact-add").click());
    const patAsk = await until(() => m.evaluate(() => {
      const q = document.querySelector("#spaceCard .add-picker .picker p"), li = [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((x) => x.querySelector("bdi.who").textContent === "Pat Picker");
      const r = li && li.querySelector(".contact-result");
      return q && r && { ask: q.textContent, row: r.textContent, kind: r.className, focus: document.activeElement === q, add: !!li.querySelector("button.contact-add") };
    }), 15000);
    check("➕ Add on Pat Picker (on Olive's Other Club's roster): “Is Pat Picker one of these players?” above, the focus there; his row: “May already play in your Clubs: say who they are above.”, still to add",
      !!patAsk && patAsk.ask === "Is Pat Picker one of these players?" && patAsk.row === "May already play in your Clubs: say who they are above." && /info/.test(patAsk.kind) && patAsk.focus && patAsk.add, patAsk);
    await m.evaluate(() => [...document.querySelectorAll("#spaceCard .add-picker button")].find((b) => b.textContent === "This is them").click());
    const patOn = await until(async () => { const r = ((await O("GET", "/spaces/" + club.id + "/players?inactive=1")).body.players || []).find((x) => x.name === "Pat Picker"); return r; }, 15000);
    const patGone = await until(() => m.evaluate(() => ![...document.querySelectorAll("#spaceCard ul.contact-list > li")].some((x) => x.querySelector("bdi.who").textContent === "Pat Picker") && document.querySelector("#spaceCard [data-block=contacts] > p.status").textContent), 10000);
    check("…“This is them”: the same player (his id from the Other Club) on this roster - “Pat Picker is on the roster now, with their history.”, his row out of the list", !!patOn && patOn.playerId === pat.playerId && patGone === "Pat Picker is on the roster now, with their history.", { patOn, patGone });

    // 📱 390px wide (a phone, its own page): no sideways scroll, every target 44px+, a tap on ➕ Add
    const p = await page("phone", O.sid());
    await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await p.goto(ORIGIN + "/manage", { waitUntil: "networkidle0" });
    await p.waitForFunction(() => [...document.querySelectorAll("#spaceList button.open-row")].some((b) => b.querySelector(".row-title").textContent === "Find Club"), { timeout: 10000 });
    await p.evaluate(() => [...document.querySelectorAll("#spaceList button.open-row")].find((b) => b.querySelector(".row-title").textContent === "Find Club").click());
    await p.waitForFunction(() => { const s = document.querySelector("#spaceCard [data-block=contacts]"); return s && !s.hidden && [...s.querySelectorAll("button")].some((b) => b.textContent === "Show the contacts"); }, { timeout: 10000 });
    await p.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=contacts] button")].find((b) => b.textContent === "Show the contacts").click());
    await p.waitForFunction(() => document.querySelectorAll("#spaceCard ul.contact-list > li").length === 4, { timeout: 10000 }).catch(() => {});
    await sleep(300);
    const narrow = await p.evaluate(() => {
      const sec = document.querySelector("#spaceCard [data-block=contacts]"), input = document.getElementById("sp-contacts-find");
      const r = (e) => e.getBoundingClientRect();
      return {
        scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth, input: Math.round(r(input).height), inputRight: Math.round(r(input).right),
        adds: [...sec.querySelectorAll("button.contact-add")].map((b) => ({ h: Math.round(r(b).height), w: Math.round(r(b).width), right: Math.round(r(b).right) })),
        ticks: [...sec.querySelectorAll("ul.contact-list label.check-line")].map((l) => Math.round(r(l).height)),
        fontSize: parseFloat(getComputedStyle(input).fontSize)
      };
    });
    check("📱 390px: the 4 still to add; no sideways scroll (" + narrow.scroll + " ≤ " + narrow.client + "), the find box " + narrow.input + "px tall, 16px+ type (no zoom), every ➕ Add 44px+ and inside the screen, every row to tick 44px+",
      narrow.scroll <= narrow.client && narrow.input >= 44 && narrow.inputRight <= 390 && narrow.fontSize >= 16 && narrow.adds.length === 4 && narrow.adds.every((a) => a.h >= 44 && a.w >= 44 && a.right <= 390) && narrow.ticks.every((h) => h >= 44), narrow);
    await shot(p, "manage_390");
    await p.tap("#sp-contacts-find");
    await p.keyboard.type("carl");
    const carlBtn = await p.evaluateHandle(() => [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((li) => li.querySelector("bdi.who").textContent === "Carl Dupré").querySelector("button.contact-add"));
    await carlBtn.tap();
    const carlRow = await until(() => p.evaluate(() => { const li = [...document.querySelectorAll("#spaceCard ul.contact-list > li")].find((x) => x.querySelector("bdi.who").textContent === "Carl Dupré"); const r = li && li.querySelector(".contact-result"); return r && r.textContent; }), 15000);
    const carlFocus = await p.evaluate(() => ({ id: document.activeElement && document.activeElement.id, value: document.getElementById("sp-contacts-find").value, scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    check("…typed “carl”, a tap on Carl Dupré's ➕ Add: “✓ On the roster”, the find box still says “carl” and has the focus; still no sideways scroll", carlRow === "✓ On the roster" && carlFocus.id === "sp-contacts-find" && carlFocus.value === "carl" && carlFocus.scroll <= carlFocus.client && (await rosterNames()).includes("Carl Dupré"), { carlRow, carlFocus });
    await shot(p, "manage_390_added");

    // the ticked batch as it was: 🔄 Refresh on the computer (Carl's on now - the rows added there still say how it
    // went, the find box's words kept), Select all (the rows added one by one aren't among them), Add selected
    await m.click("#spaceCard .toolbar button.secondary");
    await m.waitForFunction(() => !document.querySelector("#spaceCard .toolbar button.secondary").disabled && !document.querySelector('#spaceCard ul.contact-list > li button[aria-label="Add Carl Dupré"]'), { timeout: 10000 }).catch(() => {});
    const refreshed = await m.evaluate(() => ({ find: document.getElementById("sp-contacts-find").value, done: [...document.querySelectorAll("#spaceCard ul.contact-list > li.contact-done bdi.who")].map((b) => b.textContent).sort() }));
    check("🔄 Refresh: Carl (added on the phone) out of the list, Bob, Ana and Dee still saying how it went, “pat” still in the find box", refreshed.find === "pat" && refreshed.done.join() === "Ana María,Bob Martin,Dee Dee", refreshed);
    await find("");
    await m.click("#sp-contacts-all");
    t = await ticked();
    check("Select all with nothing typed: the 3 still to add (Zoë, Bobby, Łukasz) - not those added from their rows", t.join() === "Bobby Tables,Zoë Ångström,Łukasz Nowak", t);
    await m.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=contacts] button")].find((b) => b.textContent === "Add selected").click());
    const batch = await until(() => m.evaluate(() => { const s = document.querySelector("#spaceCard [data-block=contacts] > p.status").textContent; return /On the roster:/.test(s) && s; }), 20000);
    check("…Add selected: “On the roster: 3. Invited by email: 1 - …” (Zoë has an email)", batch === "On the roster: 3. Invited by email: 1 - each is a member as soon as they sign in with that address.", batch);
    const end = await until(() => m.evaluate(() => {
      const sec = document.querySelector("#spaceCard [data-block=contacts]");
      return /No contacts left to add/.test(sec.textContent) && { rows: [...sec.querySelectorAll("ul.contact-list > li")].map((li) => li.querySelector("bdi.who").textContent + " " + li.querySelector(".contact-result").textContent), boxes: sec.querySelectorAll("ul.contact-list input[type=checkbox]").length, find: !document.getElementById("sp-contacts-find").closest("[hidden]") };
    }), 10000);
    check("…“No contacts left to add.” - those added one by one still say how it went, nothing left to tick, the find box still there for them",
      !!end && end.boxes === 0 && end.find && end.rows.length === 3 && end.rows.includes("Bob Martin ✓ On the roster, invited by email") && end.rows.includes("Ana María ✓ On the roster") && end.rows.includes("Dee Dee ✓ On the roster, invited by email"), end);
    const all = await rosterNames();
    check("…all 8 on the Club's roster", ["Zoë Ångström", "Bob Martin", "Bobby Tables", "Ana María", "Carl Dupré", "Łukasz Nowak", "Dee Dee", "Pat Picker"].every((n) => all.includes(n)), all);

    // ==== the app's 📇 Contact sheet ====
    const a = await page("app");
    await a.goto(ORIGIN + "/manifest.json");
    await a.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, {
      "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.homeScreenTipSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
      "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000),
      [STATE]: JSON.stringify({ players: [{ id: "luc", name: "Luc", playing: true, balls: 0 }, { id: "kim", name: "Kim", playing: true, balls: 0 }], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
        currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 } }),
      [CONTACTS]: JSON.stringify({ "Zoë Ångström": { email: "zoe@example.com", phone: "+15145550123" }, "Bob Martin": { email: "bob@example.com" }, "Bobby Tables": { phone: "5145559876" }, "Ana María": {}, "Carl Dupré": { nickname: "Shark" } })
    });
    const openSheet = async () => {
      await a.goto("about:blank");
      await a.goto(ORIGIN + "/index.html#contact-sheet", { waitUntil: "networkidle2" });
      await a.waitForFunction(() => { const v = document.getElementById("view-contact-sheet-page"); return v && !v.classList.contains("hidden") && document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row").length > 0; }, { timeout: 20000 });
      await sleep(300);
    };
    await openSheet();
    const sheetRows = () => a.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].filter((li) => !li.classList.contains("hidden")).map((li) => li.dataset.name));
    const sheetFind = async (text) => {
      await a.evaluate((t) => { const i = document.getElementById("contact-sheet-find"); i.value = t; i.dispatchEvent(new Event("input", { bubbles: true })); }, text);
      return sheetRows();
    };
    const sheetCount = () => a.evaluate(() => document.getElementById("contact-sheet-find-count").textContent);
    const appLayout = await a.evaluate(() => {
      const input = document.getElementById("contact-sheet-find"), list = document.getElementById("contact-sheet-list"), panel = document.getElementById("contact-sheet-controls-panel");
      return { label: document.querySelector('label[for="contact-sheet-find"]').textContent, placeholder: input.placeholder, type: input.type,
        // (B6, 2026-12-09: 🔎 Find and the list first - the ticked count between them - the panel with ➕ and More… after)
        // (2026-12-15, the owner: "I need the contact sheet controls at the top of the window": the panel, then 🔎 Find right over the list)
        between: !!(panel.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING) && !!(input.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING) && input.parentNode.nextElementSibling.nextElementSibling === list,
        all: document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row").length, count: document.getElementById("contact-sheet-find-count").textContent };
    });
    check("📇 the Contact sheet: “🔎 Find” right over the list, under the tools (“Name, email or phone”), every row shown, no count while it's empty",
      appLayout.label === "🔎 Find" && appLayout.placeholder === "Name, email or phone" && appLayout.type === "search" && appLayout.between && appLayout.all === 7 && appLayout.count === "", appLayout);
    await a.click("#contact-sheet-find");
    await a.keyboard.type("zoe");
    let srows = await sheetRows();
    check("…typed “zoe”: Zoë Ångström only - “1 of 7 shown”", srows.join() === "Zoë Ångström" && (await sheetCount()) === "1 of 7 shown", { srows, count: await sheetCount() });
    srows = await sheetFind("shark");
    check("…“shark”: Carl Dupré, by his nickname", srows.join() === "Carl Dupré", srows);
    srows = await sheetFind("DUPRE");
    check("…“DUPRE”: Carl Dupré (no case, no accent)", srows.join() === "Carl Dupré", srows);
    srows = await sheetFind("(514) 555");
    check("…“(514) 555”: Bobby and Zoë - their numbers' digits", srows.slice().sort().join() === "Bobby Tables,Zoë Ångström", srows);
    srows = await sheetFind("bob@ex");
    check("…“bob@ex”: Bob Martin, by his email", srows.join() === "Bob Martin", srows);
    srows = await sheetFind("xyz");
    const none = await a.evaluate(() => { const n = document.getElementById("contact-sheet-find-none"); return n && n.textContent; });
    check("…“xyz”: nobody - “No one on this list matches “xyz”.” in the list", srows.length === 0 && none === "No one on this list matches “xyz”.", { srows, none });
    srows = await sheetFind("bob");
    const sheetTicked = () => a.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].filter((li) => li.querySelector("input[type=checkbox]").checked).map((li) => li.dataset.name).sort());
    const summary = () => a.evaluate(() => document.getElementById("contact-sheet-selected-summary").textContent);
    await a.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a.click("#btn-contact-sheet-select-all");
    await sleep(200);
    let st = await sheetTicked();
    check("…“bob”, ✅ Select All: only the two shown - “2 selected”", st.join() === "Bob Martin,Bobby Tables" && (await summary()) === "2 selected" && (await sheetRows()).length === 2 && (await a.$eval("#contact-sheet-find", (i) => i.value)) === "bob", { st, summary: await summary() });
    await sheetFind("ana");
    await a.evaluate(() => document.querySelector('#contact-sheet-list li[data-name="Ana María"] input[type=checkbox]').click());
    st = await sheetTicked();
    let sum = await summary();
    check("…“ana”, Ana María ticked: the two Bobs stay ticked, hidden - “3 selected 2 of them hidden by 🔎 Find.”", st.join() === "Ana María,Bob Martin,Bobby Tables" && sum === "3 selected 2 of them hidden by 🔎 Find.", { st, sum });
    await a.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a.click("#btn-contact-sheet-select-all");
    await sleep(200);
    check("…✅ Select All with every row shown ticked: none selected", (await sheetTicked()).length === 0 && (await summary()) === "0 selected", { st: await sheetTicked(), sum: await summary() });
    await a.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a.click("#btn-contact-sheet-select-all");
    await sleep(200);
    st = await sheetTicked();
    check("…✅ Select All again: Ana María alone (the rows shown, only those)", st.join() === "Ana María" && (await summary()) === "1 selected", { st, sum: await summary() });
    srows = await sheetFind("");
    check("…the find box emptied: all 7 rows again, no count", srows.length === 7 && (await sheetCount()) === "", { srows, count: await sheetCount() });
    await sheetFind("zoe");
    await a.evaluate(() => document.getElementById("btn-contact-sheet-back").click());
    await sleep(400);
    await a.evaluate(() => document.getElementById("btn-open-contact-sheet").click());
    await sleep(400);
    const reopened = await a.evaluate(() => ({ open: !document.getElementById("view-contact-sheet-page").classList.contains("hidden"), find: document.getElementById("contact-sheet-find").value }));
    srows = await sheetRows();
    check("…“zoe” found, Back, then 📇 Contact Sheet again: the whole list, the find box emptied", reopened.open && reopened.find === "" && srows.length === 7, { reopened, srows });
    // 📱 390px; dark (the default) and a light theme
    // (the width alone: isMobile would load the page again)
    await a.setViewport({ width: 390, height: 844 });
    await sheetFind("b");
    await sleep(300);
    const contrast = () => a.evaluate(() => {
      const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const ratio = (a, b) => { const l1 = lum(rgb(a)), l2 = lum(rgb(b)); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
      const input = document.getElementById("contact-sheet-find"), cs = getComputedStyle(input), ph = getComputedStyle(input, "::placeholder");
      return { text: Math.round(ratio(cs.color, cs.backgroundColor) * 10) / 10, placeholder: Math.round(ratio(ph.color, cs.backgroundColor) * 10) / 10, height: Math.round(input.getBoundingClientRect().height),
        right: Math.round(input.getBoundingClientRect().right), scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth, fontSize: parseFloat(cs.fontSize) };
    });
    const dark = await contrast();
    check("📱 390px: no sideways scroll (" + dark.scroll + " ≤ " + dark.client + "), the find box " + dark.height + "px tall and inside the screen, 16px+ type; dark theme: its text " + dark.text + ":1, its placeholder " + dark.placeholder + ":1",
      dark.scroll <= dark.client && dark.height >= 44 && dark.right <= 390 && dark.fontSize >= 16 && dark.text >= 4.5 && dark.placeholder >= 4.5, dark);
    await shot(a, "app_390_dark");
    await a.evaluate(() => { document.documentElement.setAttribute("data-theme", "daybreak-chalk"); });
    await sleep(200);
    const light = await contrast();
    check("…a light theme (Daybreak Chalk): its text " + light.text + ":1, its placeholder " + light.placeholder + ":1", light.text >= 4.5 && light.placeholder >= 4.5, light);
    await shot(a, "app_390_light");
    await a.evaluate(() => { document.documentElement.removeAttribute("data-theme"); });
    await a.setViewport({ width: 1200, height: 900 });
    await sheetFind("");

    // 🏛 Show one Club's players: the find narrows those (its roster's email and phone count); Select All, only those found
    const A = await signUpConfirmed("Ann Find", "ann.find@example.com");
    const login = await a.evaluate((email, password) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status), "ann.find@example.com", PASSWORD);
    check("(Ann signs in on the app's device)", login === 200, login);
    await a.goto(ORIGIN + "/index.html#settings/online", { waitUntil: "networkidle2" });
    await a.waitForFunction(() => { const l = document.getElementById("cloud-where-local"); return !!(l && l.__wired); }, { timeout: 20000 });
    await a.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => a.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await a.type("#cloud-new-name", "Find Night");
    await a.click("#btn-cloud-create");
    await until(() => a.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden"); }), 5000, 100);
    await a.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
    const up = await until(async () => { const s = await a.evaluate(() => window.PMCCloud.status()); return s.mode === "online" && s.phase === "synced" && !s.pending && s; }, 30000, 300);
    check("(“Find Night” made from the device, synced)", !!up && up.space && up.space.name === "Find Night", up);
    const night = up.space.id;
    const moe = (await A("POST", "/spaces/" + night + "/players", { name: "Moe Roster", email: "moe.roster@example.com", phone: "+1 555 010 3333" })).body.player;
    const mia = (await A("POST", "/spaces/" + night + "/players", { name: "Mia Roster" })).body.player;
    check("(Moe - an email and a phone - and Mia put on Find Night's roster through the API, on no sheet)", !!moe && !!mia, { moe, mia });
    await openSheet();
    await until(() => a.evaluate((id) => !!document.querySelector('#contact-sheet-club-filter option[value="' + id + '"]'), night), 10000);
    await a.evaluate((id) => { const s = document.getElementById("contact-sheet-club-filter"); s.value = id; s.dispatchEvent(new Event("change")); }, night);
    const clubShown = await until(() => a.evaluate(() => /Showing/.test(document.getElementById("contact-sheet-club-note").textContent) && [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].filter((li) => !li.classList.contains("hidden")).map((li) => li.dataset.name)), 10000);
    check("🏛 Show Find Night: its players - Moe and Mia (its roster only) among them, none of the sheet's own that aren't on it (Zoë, Ana)", !!clubShown && clubShown.includes("Moe Roster") && clubShown.includes("Mia Roster") && !clubShown.includes("Zoë Ångström") && !clubShown.includes("Ana María"), clubShown);
    srows = await sheetFind("moe.roster@");
    check("…🔎 “moe.roster@”: Moe Roster - his roster's email, on no sheet", srows.join() === "Moe Roster", srows);
    srows = await sheetFind("5550103333");
    check("…🔎 “5550103333”: Moe - his roster's “+1 555 010 3333”", srows.join() === "Moe Roster", srows);
    srows = await sheetFind("roster");
    check("…🔎 “roster”: Mia and Moe", srows.slice().sort().join() === "Mia Roster,Moe Roster" && (await sheetCount()) === "2 of " + clubShown.length + " shown", { srows, count: await sheetCount() });
    await a.evaluate(() => { document.getElementById("contact-sheet-more").open = true; }); // (📇 the bulk actions folded under More… - B6)
    await a.click("#btn-contact-sheet-select-all");
    await sleep(200);
    st = await sheetTicked();
    check("…✅ Select All: Mia and Moe, nobody else of the Club's", st.join() === "Mia Roster,Moe Roster" && (await summary()) === "2 selected", { st, sum: await summary() });
    srows = await sheetFind("zoe");
    check("…🔎 “zoe” with Find Night shown: nobody (Zoë isn't one of its players)", srows.length === 0, srows);
    srows = await sheetFind("");
    check("…emptied: every one of Find Night's players again", srows.length === clubShown.length, { srows, clubShown });
    // (the board's own roster cache of the Club it plays for - names and ids, no contact details, read afresh at each start
    // since 2026-12-09's "the board trusts the Club" - is by design; nothing else may keep Moe, nothing his email)
    const leftOnDevice = await a.evaluate(() => { const keys = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), v = localStorage.getItem(k) || ""; if ((/Moe Roster/.test(v) && k !== "poolMasterCounter.clubRoster.v1") || /moe\.roster@example\.com/.test(v)) keys.push(k); } return keys; });
    check("…finding wrote nothing on this device (Moe, only on the roster, in none of its storage)", leftOnDevice.length === 0, leftOnDevice);

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.log("FAIL the probe stopped: " + (e && e.stack || e));
    console.log("page errors so far: " + JSON.stringify(errors).slice(0, 3000));
    fails++;
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopBackend();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
