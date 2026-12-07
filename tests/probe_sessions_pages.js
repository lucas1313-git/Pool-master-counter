// 👥 The online sessions' pages in a real browser, against the real accounts backend (accounts/, Node +
// SQLite in memory, serving the API and these pages on one origin):
// - manage.html: no session yet -> create one -> its page (code, members, history); a second account asks
//   to join with the code from the link (manage.html?join=<code>); the owner says yes; make manager; rename;
//   invite by email; the invited account accepts; delete
// - admin.html: "not for you" for an ordinary account; the site manager sees the sessions and the accounts,
//   and restores the deleted session
// Usage: node tests/probe_sessions_pages.js [shots-folder]      (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.E2E_PORT) || 4914; // (this project's ports: 4900-4949)
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const OUT = process.argv[2];
const PASS = "correct horse battery staple";
const BOSS = "boss.pg@example.com";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", ":memory:", "--static", REPO, "--admin-emails", BOSS], { cwd: ACCOUNTS, env, stdio: ["ignore", "pipe", "pipe"] });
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
// a confirmed account (sign-up, the outbox's link, its code used)
async function account(email, name) {
  const post = (p, body) => fetch(API + p, { method: "POST", headers: { Origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) });
  await post("/signup", { email, password: PASS, name });
  const box = await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json();
  await post("/email/verify", { token: new URL(box.messages[0].link).searchParams.get("token") });
}

(async () => {
  await startBackend();
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1100, height: 900 } });
  const errors = [];
  try {
    await account("ann.pg@example.com", "Ann"); await account("bo.pg@example.com", "Bo"); await account("cy.pg@example.com", "Cy"); await account(BOSS, "Boss");
    // one signed-in browser per person
    async function person(email, label) {
      const ctx = await (browser.createBrowserContext ? browser.createBrowserContext() : browser.createIncognitoBrowserContext());
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(label + ": " + e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(label + " console: " + m.text()); });
      page.on("dialog", (d) => d.accept());
      await page.goto(ORIGIN + "/signin.html", { waitUntil: "load" });
      const ok = await page.evaluate(async (email, pass) => (await fetch("/api/account/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: pass }) })).status, email, PASS);
      if (ok !== 200) throw new Error("couldn't sign " + email + " in: " + ok);
      return page;
    }
    const open = async (page, where) => { await page.goto(ORIGIN + "/" + where, { waitUntil: "load" }); await sleep(900); };
    const shown = (page, id) => page.evaluate((id) => { const e = document.getElementById(id); return !!e && !e.hidden && e.offsetParent !== null; }, id);
    const text = (page, id) => page.evaluate((id) => (document.getElementById(id) || {}).innerText || "", id);
    // the button with these words in the row that holds this text
    const press = async (page, listId, rowText, buttonText) => {
      const done = await page.evaluate((listId, rowText, buttonText) => {
        const rows = Array.prototype.slice.call(document.querySelectorAll("#" + listId + " > li"));
        const row = rows.filter((li) => li.innerText.indexOf(rowText) !== -1)[0];
        const b = row && Array.prototype.slice.call(row.querySelectorAll("button")).filter((x) => x.innerText.trim() === buttonText)[0];
        if (!b) return false;
        b.click(); return true;
      }, listId, rowText, buttonText);
      await sleep(900);
      return done;
    };
    const shot = async (page, name) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, name + ".png"), fullPage: true }); } };

    const ann = await person("ann.pg@example.com", "Ann"), bo = await person("bo.pg@example.com", "Bo"), cy = await person("cy.pg@example.com", "Cy"), boss = await person(BOSS, "Boss");

    // ---- manage.html: create ----
    await open(ann, "manage.html");
    check("no session yet: the page says so and offers to create or join", await shown(ann, "noSpaces") && await shown(ann, "newForm") && await shown(ann, "joinForm"), await text(ann, "mine"));
    await ann.type("#newName", "Tuesday 8-Ball");
    await ann.click("#newForm button[type=submit]");
    await sleep(1200);
    const code = (await text(ann, "inviteCode")).trim();
    check("created: its page opens with a code, the owner in the members", await shown(ann, "spaceCard") && /Tuesday 8-Ball/.test(await text(ann, "spaceName")) && code.length >= 6 && /Ann/.test(await text(ann, "memberList")) && /Owner/.test(await text(ann, "memberList")),
      { name: await text(ann, "spaceName"), code, members: await text(ann, "memberList") });
    await shot(ann, "manage-owner");

    // ---- join with the code from a link ----
    await open(bo, "manage.html?join=" + encodeURIComponent(code));
    const joinField = await bo.$eval("#joinCode", (e) => e.value);
    check("the link's code is in the join box and out of the address bar", joinField === code && !/join=/.test(bo.url()), { joinField, url: bo.url() });
    await bo.click("#joinForm button[type=submit]");
    await sleep(1200);
    check("asked: the request shows as waiting, the session isn't in the list yet", /Tuesday 8-Ball/.test(await text(bo, "requestList")) && /Waiting/.test(await text(bo, "requestList")) && !/Tuesday/.test(await text(bo, "spaceList")), { sent: await text(bo, "requestList"), status: await text(bo, "status") });

    // ---- the owner answers, then roles ----
    await open(ann, "manage.html");
    await press(ann, "spaceList", "Tuesday 8-Ball", "Open");
    check("the owner sees the request", /Bo/.test(await text(ann, "askList")), await text(ann, "askList"));
    await press(ann, "askList", "Bo", "Yes");
    check("yes: Bo is a member, a player", /Bo[\s\S]*Player/.test(await text(ann, "memberList")) && !/Bo/.test(await text(ann, "askList")), await text(ann, "memberList"));
    await press(ann, "memberList", "Bo", "Make manager");
    check("made manager", /Bo[\s\S]*Manager/.test(await text(ann, "memberList")), await text(ann, "memberList"));
    await ann.$eval("#renameName", (e) => { e.value = ""; });
    await ann.type("#renameName", "Tuesday Night Pool");
    await ann.click("#renameForm button[type=submit]");
    await sleep(1200);
    check("renamed", /Tuesday Night Pool/.test(await text(ann, "spaceName")) && /Tuesday Night Pool/.test(await text(ann, "spaceList")), await text(ann, "spaceName"));

    // ---- invite by email, accepted on the other side ----
    await ann.type("#inviteEmail", "cy.pg@example.com");
    await ann.click("#inviteForm button[type=submit]");
    await sleep(1200);
    check("invited: the invitation is listed", /Player/.test(await text(ann, "sentList")) && /Take back/.test(await text(ann, "sentList")), { invites: await text(ann, "sentList"), status: await text(ann, "spaceStatus") });
    await open(cy, "manage.html");
    check("the invited account sees the invitation", await shown(cy, "invitesCard") && /Tuesday Night Pool/.test(await text(cy, "inviteList")), await text(cy, "invitesCard"));
    await press(cy, "inviteList", "Tuesday Night Pool", "Accept");
    await sleep(600);
    check("accepted: Cy is in, a player with nothing to manage", /Tuesday Night Pool/.test(await text(cy, "spaceList")) && await shown(cy, "spaceCard") && !(await shown(cy, "codeBlock")) && !(await shown(cy, "inviteBlock")) && await shown(cy, "leaveBtn") && await shown(cy, "askManager"),
      { list: await text(cy, "spaceList") });
    await shot(cy, "manage-player");
    await open(bo, "manage.html");
    await press(bo, "spaceList", "Tuesday Night Pool", "Open");
    check("the manager sees the code and the members, not the delete button", await shown(bo, "codeBlock") && await shown(bo, "membersBlock") && !(await shown(bo, "deleteBtn")), await text(bo, "spaceCard"));

    // ---- history ----
    await open(ann, "manage.html");
    await press(ann, "spaceList", "Tuesday Night Pool", "Open");
    await ann.click("#moreEvents");
    await sleep(1000);
    const history = await text(ann, "eventList");
    check("the history lists what happened", /Session created/.test(history) && /Request approved/.test(history) && /Role changed/.test(history) && /Invitation accepted/.test(history), history);
    await shot(ann, "manage-history");

    // ---- admin.html ----
    await open(ann, "admin.html");
    check("admin.html for an ordinary account: not for you, nothing listed", /for the site's managers/.test(await text(ann, "status")) && !(await shown(ann, "admin")), await text(ann, "status"));
    await open(boss, "manage.html");
    check("the site manager's own sessions page links to admin.html", await shown(boss, "adminLink"));
    await open(cy, "manage.html");
    check("... and nobody else's does", !(await shown(cy, "adminLink")));
    await open(boss, "admin.html");
    check("the site manager sees the sessions and their owner", await shown(boss, "admin") && /Tuesday Night Pool/.test(await text(boss, "spaceList")) && /ann\.pg@example\.com/.test(await text(boss, "spaceList")), await text(boss, "spaceList"));
    check("... and the owners and managers", /Ann/.test(await text(boss, "managerList")) && /Bo/.test(await text(boss, "managerList")), await text(boss, "managerList"));
    await boss.type("#accountQ", "cy.pg");
    await boss.click("#accountSearch button[type=submit]");
    await sleep(1000);
    check("account lookup", /cy\.pg@example\.com/.test(await text(boss, "accountList")), await text(boss, "accountList"));
    await shot(boss, "admin");

    // ---- delete, restore ----
    await open(ann, "manage.html");
    await press(ann, "spaceList", "Tuesday Night Pool", "Open");
    await ann.click("#deleteBtn");
    await sleep(1200);
    check("deleted: gone from the owner's list", !/Tuesday Night Pool/.test(await text(ann, "spaceList")) && !(await shown(ann, "spaceCard")), await text(ann, "mine"));
    await open(boss, "admin.html");
    await boss.click("#spaceDeleted");
    await sleep(1000);
    check("the site manager finds it among the deleted ones", /Tuesday Night Pool/.test(await text(boss, "spaceList")), await text(boss, "spaceList"));
    await press(boss, "spaceList", "Tuesday Night Pool", "Restore");
    await open(ann, "manage.html");
    check("restored: back in the owner's list", /Tuesday Night Pool/.test(await text(ann, "spaceList")), await text(ann, "spaceList"));

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("the probe ran to its end", false, String(e && e.stack || e));
  } finally {
    await browser.close();
    await stopBackend();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
