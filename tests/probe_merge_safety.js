// 🔀 Safe player merges on 🛠 Manage Clubs (2026-12-09, the signed-in night test: a manager, "Raf", merged the owner's
// player into his own and kept the wins; Activity said "Raf merged two players into one") - manage.html,
// js/spaces-client.js against the REAL accounts backend (its Node server, started here: a SQLite file in a temp folder,
// development mode, CLUB_CREATION anyone, NEW_CLUB_RATINGS counted; port 5800 or MERGE_PORT - this probe's ports
// 5800-5819, never 4173/4174):
// - the owner's Merge… on Sam: no player picked yet ("Choose a player…", Merge them off); Raf picked - both players'
//   games, rating and Clubs; the first press asks again naming both ("Merge Sam (2 games, …) into Raf (3 games, …)?")
//   and merges nothing; the second merges;
// - under Raf: "merged from Sam by Olive Owner · ↺ Un-merge"; Activity: "Olive Owner merged Sam (2 games) into Raf (3 games)";
// - ↺ Un-merge, asked in the page: Sam back with his 2 games (the server says so), "un-merged Sam (2 games) from Raf"
//   in Activity, the merge line "- un-merged since";
// - the manager's Merge…: "Merging players is for the Club's owner, or a super manager: ask the owner, Olive Owner." -
//   no form; at 390px no sideways scroll; no page errors.
// usage: node tests/probe_merge_safety.js [screenshot dir]   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.MERGE_PORT) || 5800;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-merge-"));
const OUT = process.argv[2];
const PASSWORD = "a long pass phrase 4 the merges";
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
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set MERGE_PORT to another in 5800-5819");
    await startBackend();
    // ---- the Club: Olive owns it, Max manages it; Sam beat Bo twice, Raf beat Cy three times ----
    const olive = await signUpConfirmed("Olive Owner", "olive.merge@example.com");
    const max = await signUpConfirmed("Max Manager", "max.merge@example.com");
    const club = (await olive("POST", "/spaces", { name: "Merge Night" })).body.space;
    await max("POST", "/spaces/join", { inviteCode: club.inviteCode });
    await olive("POST", "/spaces/" + club.id + "/members/" + (await max("GET", "/me")).body.user.id + "/role", { role: "manager" });
    const P = "/spaces/" + club.id;
    const add = async (name) => (await olive("POST", P + "/players", { name })).body.player.playerId;
    const sam = await add("Sam"), raf = await add("Raf"), bo = await add("Bo"), cy = await add("Cy");
    // (dated after the Club was made - 2026-12-09, A2: a game from before it exists is refused - a second apart)
    let second = 0;
    const play = (w, l) => olive("POST", P + "/games", { ts: new Date(Date.now() + (second++) * 1000).toISOString(), gameType: "8ball", unit: "rack", target: 1, winners: [w], losers: [l] });
    for (let i = 0; i < 2; i++) await play(sam, bo);
    for (let i = 0; i < 3; i++) await play(raf, cy);
    const roster = async () => (await olive("GET", P + "/players?inactive=1")).body;
    const rating = async (id) => Math.round((await olive("GET", "/players/" + id)).body.player.rating);
    const samRating = await rating(sam), rafRating = await rating(raf);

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
      await until(() => pg.evaluate(() => !document.getElementById("spaceView").hidden && document.querySelectorAll("#spaceCard li[data-player]").length > 0));
      await sleep(400);
    }
    const playerRow = (pg, id) => pg.evaluate((id) => {
      const li = document.querySelector('#spaceCard li[data-player="' + id + '"]');
      return li ? li.textContent.replace(/\s+/g, " ").trim() : null;
    }, id);
    const clickIn = (pg, id, text) => pg.evaluate((id, text) => {
      const li = document.querySelector('#spaceCard li[data-player="' + id + '"]');
      const b = li && Array.from(li.querySelectorAll("button")).find((x) => x.textContent.trim() === text);
      if (b) b.click();
      return !!b;
    }, id, text);
    const status = (pg) => pg.evaluate(() => Array.from(document.querySelectorAll("#spaceCard .status")).map((s) => s.textContent).join(" | "));
    const activity = (pg) => pg.evaluate(() => (document.querySelector('#spaceCard section[data-block="activity"]') || {}).textContent || "");

    // ---- the owner merges Sam into Raf ----
    const op = await page("olive", olive);
    await openClub(op, "Merge Night");
    check("(the owner opens the Club: Sam and Raf on its roster)", !!(await playerRow(op, sam)) && !!(await playerRow(op, raf)));
    check("the owner's Merge… on Sam opens the merge form", await clickIn(op, sam, "Merge…"));
    await until(() => op.evaluate(() => !!document.querySelector("form.player-merge select")));
    const form0 = await op.evaluate(() => {
      const f = document.querySelector("form.player-merge"), sel = f.querySelector("select");
      return { first: sel.options[0].value + "|" + sel.options[0].textContent, value: sel.value, off: f.querySelector("button[type=submit]").disabled, text: f.textContent };
    });
    check("...no player picked yet: “Choose a player…” first, Merge them off; “It can be undone (↺ Un-merge) for 30 days.”",
      form0.first === "|Choose a player…" && form0.value === "" && form0.off && /can be undone \(↺ Un-merge\) for 30 days/.test(form0.text), form0);
    await op.evaluate((raf) => { const sel = document.querySelector("form.player-merge select"); sel.value = raf; sel.dispatchEvent(new Event("change", { bubbles: true })); }, raf);
    const facts = await until(() => op.evaluate(() => { const l = Array.from(document.querySelectorAll("form.player-merge .merge-fact")).map((p) => p.textContent); return l.length === 2 && l; }));
    check("...Raf picked: both players' games, rating and Clubs - " + JSON.stringify(facts),
      !!facts && facts[0] === "Sam: 2 games · rating " + samRating + " · Clubs: Merge Night (C-000001)" && facts[1] === "Raf: 3 games · rating " + rafRating + " · Clubs: Merge Night (C-000001)", facts);
    await op.evaluate(() => document.querySelector("form.player-merge button[type=submit]").click());
    await sleep(400);
    const asked = await op.evaluate(() => ({ status: document.querySelector("form.player-merge .status").textContent, yes: document.querySelector("form.player-merge button[type=submit]").textContent }));
    check("...the first press asks again, naming both: “" + asked.status + "” - " + asked.yes,
      asked.status === "Merge Sam (2 games, " + samRating + ") into Raf (3 games, " + rafRating + ")? Every game of Sam's moves to Raf." && asked.yes === "Yes, merge them", asked);
    check("...and merges nothing yet", (await roster()).players.some((p) => p.playerId === sam));
    await op.evaluate(() => document.querySelector("form.player-merge button[type=submit]").click());
    const gone = await until(async () => !(await playerRow(op, sam)) && (await status(op)), 10000);
    check("...the second press merges: Sam off the roster, “Sam and Raf are one player now: Raf. ↺ Un-merge is under Raf for 30 days.”",
      !!gone && /Sam and Raf are one player now: Raf\. ↺ Un-merge is under Raf for 30 days\./.test(gone), gone);
    const rafLine = await playerRow(op, raf);
    check("under Raf: “merged from Sam by Olive Owner · ↺ Un-merge”", /merged from Sam by Olive Owner · ↺ Un-merge/.test(rafLine || ""), rafLine);
    const after = await roster();
    check("(the server: Raf's mergedFrom, Sam an alias for Raf)", after.players.find((p) => p.playerId === raf).mergedFrom.length === 1
      && JSON.stringify(after.aliases.map((a) => [a.name, a.intoName])) === JSON.stringify([["Sam", "Raf"]]), after.aliases);
    if (OUT) await op.screenshot({ path: path.join(OUT, "merge-merged.png"), fullPage: true });

    // ---- Activity ----
    await op.evaluate(() => { const b = Array.from(document.querySelectorAll('#spaceCard section[data-block="activity"] button')).find((x) => /Show the activity/.test(x.textContent)); if (b) b.click(); });
    const line = await until(async () => { const t = await activity(op); return /merged Sam/.test(t) && t; }, 8000);
    check("Activity: “Olive Owner merged Sam (2 games) into Raf (3 games)”", !!line && /Olive Owner merged Sam \(2 games\) into Raf \(3 games\)/.test(line), line);

    // ---- ↺ Un-merge ----
    check("↺ Un-merge under Raf asks in the page", await clickIn(op, raf, "↺ Un-merge"));
    const box = await until(() => op.evaluate(() => { const f = document.querySelector("#spaceCard form.confirm:not(.player-merge)"); return f && f.textContent; }));
    check("...“Un-merge Sam from Raf? The games Sam had before the merge go back to Sam; games played since stay with Raf.”",
      !!box && /Un-merge Sam from Raf\? The games Sam had before the merge go back to Sam; games played since stay with Raf\./.test(box), box);
    await op.evaluate(() => document.querySelector("#spaceCard form.confirm:not(.player-merge) button[type=submit]").click());
    const back = await until(async () => (await playerRow(op, sam)) && (await status(op)), 10000);
    check("...Sam back on the roster: “Sam is a player of their own again; Raf keeps the games played since the merge.”",
      !!back && /Sam is a player of their own again; Raf keeps the games played since the merge\./.test(back), back);
    const undone = await roster();
    const samNow = (await olive("GET", "/players/" + sam)).body.player;
    check("(the server: Sam's 2 games back, at his rating; no alias, no “merged from”)", samNow.playerId === sam && samNow.ratingGames === 2 && Math.round(samNow.rating) === samRating
      && undone.aliases.length === 0 && undone.players.find((p) => p.playerId === raf).mergedFrom.length === 0, { samNow, aliases: undone.aliases });
    check("...and nothing under Raf any more", !/merged from/.test((await playerRow(op, raf)) || ""));
    const line2 = await until(async () => { const t = await activity(op); return /un-merged Sam/.test(t) && t; }, 8000);
    check("Activity: “Olive Owner un-merged Sam (2 games) from Raf”, and the merge “- un-merged since”",
      !!line2 && /Olive Owner un-merged Sam \(2 games\) from Raf/.test(line2) && /merged Sam \(2 games\) into Raf \(3 games\) - un-merged since/.test(line2), line2);
    if (OUT) await op.screenshot({ path: path.join(OUT, "merge-undone.png"), fullPage: true });

    // ---- the manager: Ask the owner ----
    const mp = await page("max", max);
    await openClub(mp, "Merge Night");
    check("the manager's Merge… on Sam", await clickIn(mp, sam, "Merge…"));
    const ask = await until(() => mp.evaluate(() => { const f = document.querySelector("form.player-merge"); return f && { text: f.textContent, select: !!f.querySelector("select"), buttons: Array.from(f.querySelectorAll("button")).map((b) => b.textContent) }; }));
    check("...“Merging players is for the Club's owner, or a super manager: ask the owner, Olive Owner.” - no form, a Close button",
      !!ask && /Merging players is for the Club's owner, or a super manager: ask the owner, Olive Owner\./.test(ask.text) && !ask.select && ask.buttons.join() === "Close", ask);
    const mergeTry = await max("POST", "/players/merge", { fromPlayerId: sam, intoPlayerId: raf });
    check("(and the server says the same to him: 403 owner_only)", mergeTry.status === 403 && mergeTry.body.error === "owner_only", mergeTry);
    await mp.setViewport({ width: 390, height: 844 });
    await sleep(400);
    const wide = await mp.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
    check("...at 390px: no sideways scroll (" + wide.sw + " ≤ " + wide.w + ")", wide.sw <= wide.w, wide);
    if (OUT) await mp.screenshot({ path: path.join(OUT, "merge-ask-owner.png"), fullPage: true });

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
