// 🔐 A player's identity on the pages (2026-12-09, the signed-in night test: a cheating manager, "Raf", took over a
// player by changing her email to his sock puppet's address, and pulled players of other Clubs into his own without
// asking them - the owner's A5 and A6; accounts/src/player-identity.ts, docs/clubs-api.md "A player's identity") -
// manage.html, account.html and verify-email.html against the REAL accounts backend (its Node server, started here: a
// SQLite file in a temp folder, development mode, CLUB_CREATION=anyone, NEW_CLUB_RATINGS=counted, emails to its dev
// outbox; port 5840 or IDENTITY_PORT - this probe's ports 5840-5859, never 4173/4174):
// - a manager changing a played player's email: refused, "…Ask the owner.";
// - the owner's change: "waiting for confirmation at d***@example.com" on the row; the link from the email opens
//   verify-email?for=player - "Confirm this email for a player" - and its button makes it the player's; the Activity
//   line names the player and masks both addresses;
// - 🔗 "Is this you?" on the account page, "Yes, that's me", then a manager's "Yes, link them" on /manage › Players;
// - a player of another Club added by email and phone: "⏳ Waiting for their Accept"; the player accepts on her account
//   page ("Raf wants to add you to Le Bar du Coin"); "a player with this email exists - ask to add them?" and the
//   other Club's owner's Accept on /manage;
// - "Remove me from this roster" for a Club she never joined;
// - no page errors.
// usage: node tests/probe_player_identity.js [screenshot dir]   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.IDENTITY_PORT) || 5840;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-identity-"));
const OUT = process.argv[2];
const PASSWORD = "a long pass phrase 4 identities";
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
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted", EMAIL_PROVIDER: "log" };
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
// a Node client with its own cookie; .sid for a page's cookie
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
    const m = (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages.filter((x) => x.kind === kind).shift();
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

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set IDENTITY_PORT to another in 5840-5859");
    await startBackend();
    // ---- the people, Joe's and its players (a game each: "played") ----
    const olive = await signUpConfirmed("Olive Owner", "olive.identity@example.com");
    const manny = await signUpConfirmed("Manny Manager", "manny.identity@example.com");
    const kayla = await signUpConfirmed("Kayla", "kayla.identity@example.com");
    const raf = await signUpConfirmed("Raf", "raf.identity@example.com");
    const joe = (await olive("POST", "/spaces", { name: "Joe's" })).body.space;
    await manny("POST", "/spaces/join", { inviteCode: joe.inviteCode });
    const mannyId = (await manny("GET", "/me")).body.user.id;
    await olive("POST", "/spaces/" + joe.id + "/members/" + mannyId + "/role", { role: "manager" });
    const add = async (c, space, body) => { const r = await c("POST", "/spaces/" + space + "/players", body); if (r.status !== 201 && r.status !== 200) throw new Error("add " + body.name + ": " + JSON.stringify(r)); return r.body.player.playerId; };
    const kaylaP = await add(olive, joe.id, { name: "Kayla", email: "kayla.identity@example.com" });
    const dee = await add(olive, joe.id, { name: "Dee", email: "dee@example.com" });
    const bo = await add(olive, joe.id, { name: "Bo" });
    // (dated after the Club was made - 2026-12-09, A2: a game from before it exists is refused - a second apart)
    const ts = (n) => new Date(Date.now() + n * 1000).toISOString();
    for (const [w, l, m] of [[kaylaP, bo, 1], [dee, bo, 2]]) {
      const g = await olive("POST", "/spaces/" + joe.id + "/games", { ts: ts(m), gameType: "8ball", winners: [w], losers: [l] });
      if (g.status !== 201) throw new Error("game: " + JSON.stringify(g));
    }

    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    async function page(name, c, where) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(name + ": console " + m.text()); });
      pg.on("dialog", (d) => { errors.push(name + ": a dialog " + d.message()); d.dismiss().catch(() => {}); });
      if (c) await pg.setCookie({ name: "pmc_session", value: c.sid(), url: ORIGIN });
      await pg.goto(ORIGIN + where, { waitUntil: "networkidle2" });
      return pg;
    }
    async function manage(name, c) {
      const pg = await page(name, c, "/manage");
      await until(() => pg.evaluate(() => document.getElementById("loading").hidden));
      return pg;
    }
    async function openClub(pg, clubName) {
      await pg.evaluate((n) => [...document.querySelectorAll("#spaceList button.open-row")].find((x) => x.textContent.includes(n)).click(), clubName);
      await until(() => pg.evaluate(() => !document.getElementById("spaceView").hidden && document.querySelectorAll("#spaceCard [data-block=roster] ul.roster li").length > 0));
      await sleep(300);
    }
    const rosterRow = (pg, n) => pg.evaluate((n) => {
      const li = [...document.querySelectorAll("#spaceCard [data-block=roster] ul.roster > li")].find((x) => x.querySelector(".row-title") && x.querySelector(".row-title").textContent === n);
      return li ? li.textContent : null;
    }, n);
    const clickIn = (pg, scope, label) => pg.evaluate((scope, label) => {
      const b = [...document.querySelectorAll(scope + " button")].find((x) => x.textContent.trim() === label && !x.disabled);
      if (b) b.click();
      return !!b;
    }, scope, label);
    async function editContact(pg, playerName, email) {
      await pg.evaluate((n) => {
        const li = [...document.querySelectorAll("#spaceCard [data-block=roster] ul.roster > li")].find((x) => x.querySelector(".row-title") && x.querySelector(".row-title").textContent === n);
        [...li.querySelectorAll(".row-actions button")].find((b) => b.textContent === "Edit…").click();
      }, playerName);
      await pg.waitForSelector("#sp-edit-email");
      await pg.evaluate(() => { document.getElementById("sp-edit-email").value = ""; });
      await pg.type("#sp-edit-email", email);
      await pg.evaluate(() => document.querySelector("form.player-edit button[type=submit]").click());
    }
    const shot = async (pg, name) => { if (OUT) await pg.screenshot({ path: path.join(OUT, "identity_" + name + ".png"), fullPage: true }); };

    // ---- A5.1: a manager can't move a played player's email ----
    const mp = await manage("manny", manny);
    await openClub(mp, "Joe's");
    await editContact(mp, "Dee", "raf.sock@example.test");
    const refused = await until(() => mp.evaluate(() => { const st = document.querySelector("form.player-edit .status"); return st && /error/.test(st.className) ? st.textContent : null; }));
    check("A5.1 the manager's change of Dee's email (Dee has played): refused - “…only the owner of every Club they play in can change their email or phone. Ask the owner.”",
      /only the owner of every Club they play in/.test(refused || "") && /Ask the owner\./.test(refused || ""), refused);
    check("...nothing changed", (await olive("GET", "/spaces/" + joe.id + "/players")).body.players.find((p) => p.playerId === dee).contact.email === "dee@example.com");

    // ---- A5.2: the owner's change waits for its link ----
    const op = await manage("olive", olive);
    await openClub(op, "Joe's");
    await editContact(op, "Dee", "dee.new@example.com");
    const waitNote = await until(() => op.evaluate(() => { const s = document.querySelector("#spaceCard [data-block=roster] .status.ok"); return s && /waiting for confirmation/.test(s.textContent) ? s.textContent : null; }));
    check("A5.2 the owner's change: “Dee: saved. The new email counts once it's confirmed: waiting for confirmation at d***@example.com.”",
      waitNote === "Dee: saved. The new email counts once it's confirmed: waiting for confirmation at d***@example.com.", waitNote);
    const deeRow = await rosterRow(op, "Dee");
    check("...Dee's row: still dee@example.com, and “Waiting for confirmation at d***@example.com”", /dee@example\.com/.test(deeRow || "") && /Waiting for confirmation at d\*\*\*@example\.com/.test(deeRow || ""), deeRow);
    await shot(op, "waiting");
    const link = await emailLink("dee.new@example.com", "player-email-confirm");
    const notice = (await (await fetch(API + "/dev/outbox?to=dee%40example.com")).json()).messages.find((x) => x.kind === "player-email-notice");
    check("...the old address is told (no link code in it)", !!notice && !/token/.test(notice.link), notice);
    const vp = await page("the new address", null, new URL(link).pathname + new URL(link).search);
    await until(() => vp.evaluate(() => !document.getElementById("confirmRow").hidden));
    const vpage = await vp.evaluate(() => ({ title: document.getElementById("title").textContent, button: document.getElementById("confirmBtn").textContent, url: location.search, resend: document.getElementById("resendForm").hidden }));
    check("...its link: verify-email?for=player - “Confirm this email for a player”, “Confirm this email”; the code out of the address bar",
      vpage.title === "Confirm this email for a player" && vpage.button === "Confirm this email" && vpage.url === "?for=player" && vpage.resend, vpage);
    await vp.click("#confirmBtn");
    const done = await until(() => vp.evaluate(() => { const s = document.getElementById("status"); return /ok/.test(s.className) ? s.textContent : null; }));
    check("...pressed: “Thank you: this email is the player's now…” - and it is", /this email is the player's now/.test(done || "") &&
      (await olive("GET", "/spaces/" + joe.id + "/players")).body.players.find((p) => p.playerId === dee).contact.email === "dee.new@example.com", done);
    // the Activity line: the player named, both addresses masked
    await op.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=activity] button")].find((b) => /Show/.test(b.textContent)).click());
    const line = await until(() => op.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=activity] li")].map((li) => li.textContent).find((t) => /email from/.test(t)) || null));
    check("A5.4 Activity: “Olive Owner changed Dee's email from d***@example.com to d***@example.com - confirmed”",
      /^Olive Owner changed Dee's email from d\*\*\*@example\.com to d\*\*\*@example\.com - confirmed/.test(line || ""), line);

    // ---- A5.3: 🔗 "Is this you?" and a manager's confirmation ----
    const kp = await page("kayla", kayla, "/account");
    await until(() => kp.evaluate(() => !document.getElementById("playerCard").hidden));
    const offer = await kp.evaluate(() => document.getElementById("playerBody").textContent);
    check("A5.3 Kayla's account page: “🔗 Is this you? Kayla at Joe's (№ C-000001)” - nothing linked by itself",
      /🔗 Is this you\? Kayla at Joe's \(№ C-000001\)/.test(offer) && (await kayla("GET", "/players/me")).body.player === null, offer);
    await clickIn(kp, "#playerBody", "Yes, that's me");
    const asked = await until(() => kp.evaluate(() => /Asked/.test(document.getElementById("playerStatus").textContent) ? document.getElementById("playerBody").textContent : null));
    check("...“Yes, that's me”: asked - “a manager of Joe's confirms it's you”", /a manager of Joe's confirms it's you/.test(asked || ""), asked);
    await mp.evaluate(() => [...document.querySelectorAll("#spaceCard button")].find((b) => b.textContent === "🔄 Refresh").click());
    await until(() => mp.evaluate(() => /says they are/.test(document.querySelector("#spaceCard [data-block=roster]").textContent)));
    const ask = await rosterRow(mp, "Kayla");
    check("...the manager's Players: “🔗 Kayla says they are Kayla” with “Yes, link them”", /🔗 Kayla says they are Kayla/.test(ask || ""), ask);
    await clickIn(mp, "#spaceCard [data-block=roster] .link-request", "Yes, link them");
    const linked = await until(() => mp.evaluate(() => { const s = document.querySelector("#spaceCard [data-block=roster] .status.ok"); return s && /linked/.test(s.textContent) ? s.textContent : null; }));
    check("...“Yes, link them”: “Kayla is linked to their account now.” - she is", linked === "Kayla is linked to their account now." && (await kayla("GET", "/players/me")).body.player.playerId === kaylaP, linked);

    // ---- A6.1: Raf adds Kayla by her email and phone - she accepts on her account page ----
    const coin = (await raf("POST", "/spaces", { name: "Le Bar du Coin" })).body.space;
    await add(raf, coin.id, { name: "Mo" });
    const rp = await manage("raf", raf);
    await openClub(rp, "Le Bar du Coin");
    await rp.type("#sp-add-name", "K");
    await rp.type("#sp-add-email", "kayla.identity@example.com");
    await rp.type("#sp-add-phone", "+1 555 010 0000");
    await rp.evaluate(() => document.querySelector("form.add-player button[type=submit]").click());
    const waitAdd = await until(() => rp.evaluate(() => { const s = document.querySelector("#spaceCard [data-block=contacts] .status"); return s && /asked/.test(s.textContent) ? s.textContent : null; }));
    await until(() => rp.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=roster] .row-title")].some((t) => t.textContent === "K")));
    const kRow = await rosterRow(rp, "K");
    check("A6.1 Raf adds “K” with Kayla's email and phone: “K plays in another Club: asked…”; the row “⏳ Waiting for their Accept” - no rating",
      /K plays in another Club: asked/.test(waitAdd || "") && /⏳ Waiting for their Accept/.test(kRow || "") && !/Rating/.test(kRow || ""), { waitAdd, kRow });
    await shot(rp, "waiting_add");
    await kp.reload({ waitUntil: "networkidle2" });
    const req = await until(() => kp.evaluate(() => /wants to add you/.test(document.getElementById("playerBody").textContent) ? document.getElementById("playerBody").textContent : null));
    check("...Kayla's account page: “Raf wants to add you to Le Bar du Coin (№ C-000002)” - Accept / Decline", /Raf wants to add you to Le Bar du Coin \(№ C-000002\)/.test(req || ""), req);
    await shot(kp, "request");
    await clickIn(kp, "#playerBody", "Accept");
    const acc = await until(() => kp.evaluate(() => /roster now/.test(document.getElementById("playerStatus").textContent) ? document.getElementById("playerStatus").textContent : null));
    const kNow = (await raf("GET", "/spaces/" + coin.id + "/players")).body.players.find((p) => p.name === "K");
    check("...Accept: “You're on Le Bar du Coin's roster now.” - no longer waiting", acc === "You're on Le Bar du Coin's roster now." && kNow && kNow.pending === false, { acc, kNow });

    // ---- A6.3: "a player with this email exists - ask to add them?" - Joe's owner accepts on /manage ----
    await rp.type("#sp-add-name", "Dee");
    await rp.type("#sp-add-email", "dee.new@example.com");
    await rp.evaluate(() => document.querySelector("form.add-player button[type=submit]").click());
    const unseen = await until(() => rp.evaluate(() => { const li = document.querySelector("#spaceCard .add-picker li.unseen"); return li ? li.textContent : null; }));
    const pickerText = await rp.evaluate(() => document.querySelector("#spaceCard .add-picker").textContent);
    check("A6.3 Raf types Dee's email: “A player with this email already exists in another Club.” - “Ask to add them”, never her Club, rating or details",
      /A player with this email already exists in another Club\./.test(unseen || "") && !/Joe's|Rating|C-000001/.test(pickerText), pickerText);
    await clickIn(rp, "#spaceCard .add-picker li.unseen", "Ask to add them");
    await until(() => rp.evaluate(() => /Dee plays in another Club: asked/.test(document.querySelector("#spaceCard [data-block=contacts] .status").textContent)));
    await op.reload({ waitUntil: "networkidle2" });
    await until(() => op.evaluate(() => !document.getElementById("rosterRequestsCard").hidden));
    const ownerReq = await op.evaluate(() => document.getElementById("rosterRequestList").textContent);
    check("...Joe's owner's /manage: “⏳ Players other Clubs ask for” - “Raf wants to add Dee to Le Bar du Coin”", /Raf wants to add Dee to Le Bar du Coin/.test(ownerReq), ownerReq);
    await clickIn(op, "#rosterRequestList", "Accept");
    const ownerOk = await until(() => op.evaluate(() => /Accepted/.test(document.getElementById("rosterRequestsStatus").textContent) ? document.getElementById("rosterRequestsStatus").textContent : null));
    check("...Accept: “Accepted: on Le Bar du Coin's roster now.”", ownerOk === "Accepted: on Le Bar du Coin's roster now.", ownerOk);

    // ---- A6.4: "Remove me from this roster" ----
    await kp.reload({ waitUntil: "networkidle2" });
    await until(() => kp.evaluate(() => /You play as/.test(document.getElementById("playerBody").textContent)));
    const clubs = await kp.evaluate(() => [...document.querySelectorAll("#playerBody li")].map((li) => li.textContent));
    check("A6.4 Kayla's player: Joe's and Le Bar du Coin, each “Remove me from this roster” (a member of neither)",
      clubs.length === 2 && clubs.every((t) => /Remove me from this roster/.test(t)), clubs);
    await kp.evaluate(() => [...document.querySelectorAll("#playerBody li")].find((li) => /Le Bar du Coin/.test(li.textContent)).querySelector("button").click());
    const ask2 = await kp.evaluate(() => document.querySelector("#playerBody .pk-confirm p").textContent);
    await clickIn(kp, "#playerBody", "Yes, remove me");
    const left = await until(() => kp.evaluate(() => /off/.test(document.getElementById("playerStatus").textContent) ? document.getElementById("playerStatus").textContent : null));
    const kLeft = (await raf("GET", "/spaces/" + coin.id + "/players?inactive=1")).body.players.find((p) => p.name === "K");
    check("...asked first (“Take your player off Le Bar du Coin's roster? Your games there stay…”), then “You're off Le Bar du Coin's roster.” - off it",
      /Take your player off Le Bar du Coin's roster\? Your games there stay/.test(ask2) && left === "You're off Le Bar du Coin's roster." && kLeft && kLeft.active === false && kLeft.left === true, { ask2, left, kLeft });
    await kp.setViewport({ width: 390, height: 844 });
    await sleep(200);
    const wide = await kp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check("...390px: no sideways scroll on the account page", wide <= 0, wide);
    await shot(kp, "account_390");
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
