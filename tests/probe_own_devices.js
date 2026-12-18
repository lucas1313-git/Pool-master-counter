// 📱 One account, two devices of one Club (2026-12-10, the owner: "the app is stuck in my ipad ... when the app is open in
// one of my device, i want to be able to change the data in another device, so in all devices I need a regular check if
// the data has changed and an update of the older data"). Their iPad sat watching the table their phone scored - view
// only, every control hidden. Against the REAL accounts backend (port 5918 or OWN_DEVICES_PORT):
// - the owner's first device makes the Club and scores a rack: its table (Table 1);
// - their second device picks the Club: NOT watching (nothing hidden, no "is scoring this table" banner), the same board;
// - it scores a rack: no question - it takes the table over by itself; the first device gets the rack at its next sync,
//   isn't watching either, and scores again without a question - every game on Table 1, no second table;
// - what's left selected or open on a device doesn't keep the other's changes out (2026-12-18, the owner: "When I use
//   the DB in one device, I need all devices with the same login and db setting to sync"): a tick box left selected -
//   the other's rack comes in within seconds; the cursor left in a name box - held while it's typed into, in once the
//   device has been left alone 20 s; 🌙 Tonight left open - in under the open sheet;
// - a device whose last event here was 9 hours ago opens: the 8-hour rule waits for the shared board's latest - the
//   night going on elsewhere isn't closed;
// - no page errors.
// usage: node tests/probe_own_devices.js   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.OWN_DEVICES_PORT) || 5918; // (this probe's port, in 5900-5919)
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-own-devices-"));
const PASSWORD = "a long pass phrase 4 the tables";
const STATE = "poolMasterCounter.state.v2", OUTBOX = "poolMasterCounter.clubOutbox.v1";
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
async function signUpConfirmed(email, name) {
  const c = client();
  const s = await c("POST", "/signup", { email, phone: "+1 555 010 0000", password: PASSWORD, name });
  if (s.status !== 201) throw new Error("sign-up " + email + ": " + JSON.stringify(s));
  let link = null;
  for (let i = 0; i < 40 && !link; i++) {
    const m = (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages.find((x) => x.kind === "verify" || /verify-email/.test(x.link || ""));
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
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 820 } });
    const O = await signUpConfirmed("olga.owner@example.com", "Olga Owner");
    async function device(name) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("dialog", (d) => d.dismiss().catch(() => {}));
      // (every toast said, kept; every fetch sent with keepalive, kept - C4)
      await pg.evaluateOnNewDocument(() => {
        window.__toasts = [];
        window.__keepalive = [];
        const f = window.fetch;
        window.fetch = function (url, init) {
          if (init && init.keepalive) window.__keepalive.push(String(url));
          return f.apply(this, arguments);
        };
        document.addEventListener("DOMContentLoaded", () => {
          const t = document.getElementById("page-toast");
          if (t) new MutationObserver(() => { const s = t.textContent.trim(); if (s && window.__toasts[window.__toasts.length - 1] !== s) window.__toasts.push(s); }).observe(t, { childList: true, subtree: true, characterData: true });
        });
      });
      pg.blockGames = false;
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
        if (pg.blockGames && r.method() === "POST" && /\/api\/account\/spaces\/[^/]+\/games$/.test(u)) return r.respond({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "server_error", message: "down" }) });
        r.continue();
      });
      return pg;
    }
    async function seed(pg, items) {
      await pg.goto(ORIGIN + "/manifest.json");
      await pg.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.homeScreenTipSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, items));
    }
    const booted = (pg) => pg.waitForFunction(() => { const l = document.getElementById("cloud-where-local"); return !!(l && l.__wired); }, { timeout: 20000 });
    async function openApp(pg, hash) {
      await pg.goto("about:blank");
      await pg.goto(ORIGIN + "/index.html" + (hash || ""), { waitUntil: "networkidle2" });
      await booted(pg);
      await sleep(500);
    }
    const login = (pg, email) => pg.evaluate((email, password) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status), email, PASSWORD);
    const cloud = (pg) => pg.evaluate(() => window.PMCCloud.status());
    const synced = (pg) => until(async () => { const s = await cloud(pg); return s.mode === "online" && s.phase === "synced" && !s.pending && s; }, 30000, 300);
    const confirmOk = async (pg) => {
      await until(() => pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden"); }), 5000, 100);
      const text = await pg.evaluate(() => document.getElementById("confirm-modal-overlay").textContent);
      await pg.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
      await sleep(300);
      return text;
    };
    async function winRack(pg, n) {
      await pg.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await pg.keyboard.press(String(n)); await sleep(150);
      await pg.keyboard.press("NumpadAdd"); await sleep(250);
    }
    const games = async (spaceId) => (await O("GET", "/spaces/" + spaceId + "/games?voided=1&limit=200")).body.games || [];
    const tables = async (spaceId) => (await O("GET", "/spaces/" + spaceId + "/tables")).body.tables || [];
    const outbox = (pg) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), OUTBOX);
    const board = (pg) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), STATE);
    const toasts = (pg) => pg.evaluate(() => window.__toasts.slice());
    const toastLike = (pg, re) => until(async () => (await toasts(pg)).find((t) => re.test(t)), 15000, 200);
    const banner = (pg) => pg.evaluate(() => { const b = document.getElementById("table-banner"); return b && !b.classList.contains("hidden") ? b.textContent : ""; });
    const chip = (pg) => pg.evaluate(() => { const c = document.getElementById("board-table-chip"); return c && !c.classList.contains("hidden") ? c.textContent : ""; });
    const viewOnly = (pg) => pg.evaluate(() => document.body.classList.contains("cloud-view-only") && window.PMCCloud.board.watching());
    const seated = (st) => (st.players || []).filter((p) => p.playing).map((p) => p.name).sort();

    // the owner's device makes the Club: Ann and Bo seated, Cy and Di on Standby
    const o1 = await device("owner");
    const players = [{ id: "ann", name: "Ann", playing: true, balls: 0 }, { id: "bo", name: "Bo", playing: true, balls: 0 }, { id: "cy", name: "Cy", playing: false, balls: 0 }, { id: "di", name: "Di", playing: false, balls: 0 }];
    await seed(o1, { [STATE]: JSON.stringify({ players, playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 } }) });
    await openApp(o1, "");
    check("(the owner signs in)", (await login(o1, "olga.owner@example.com")) === 200);
    await openApp(o1, "#settings/online");
    await o1.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => o1.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await o1.type("#cloud-new-name", "Tables Bar");
    await o1.click("#btn-cloud-create");
    await confirmOk(o1);
    const up = await synced(o1);
    check("(\"Tables Bar\" made from the owner's device, synced)", !!up && up.space && up.space.name === "Tables Bar", up);
    const club = up.space.id;
    await openApp(o1, "");
    await synced(o1);


    // the first device scores Ann's rack: its table opens
    await winRack(o1, 1);
    const t1 = await until(async () => { const t = await tables(club); return t.length === 1 && t[0]; }, 10000, 200);
    check("the first device's rack opens Table 1 (scored by Olga Owner)", !!t1 && t1.number === 1 && t1.scorer && t1.scorer.name === "Olga Owner", t1);

    // the same account's second device picks the Club
    const o2 = await device("owner's iPad");
    await seed(o2, {});
    await openApp(o2, "");
    check("(the second device signs in - the same account)", (await login(o2, "olga.owner@example.com")) === 200);
    await openApp(o2, "");
    await until(() => o2.evaluate((id) => { const s = document.getElementById("board-club-pick"); return s && [...s.options].some((o) => o.value === id); }, club), 15000, 300);
    await o2.evaluate((id) => { const s = document.getElementById("board-club-pick"); s.value = id; s.dispatchEvent(new Event("change", { bubbles: true })); }, club);
    await sleep(1500);
    await booted(o2).catch(() => {});
    await synced(o2);
    await sleep(2500);
    const v2 = { viewOnly: await viewOnly(o2), watching: await o2.evaluate(() => window.PMCCloud.board.watching()), banner: await banner(o2), ann: Object.values((await board(o2)).playerWins || {}).reduce((a, b) => a + b, 0) };
    check("the second device: not watching, nothing hidden, no \"is scoring this table\" banner - the same board (1 rack)", !v2.viewOnly && !v2.watching && !/is scoring/.test(v2.banner) && v2.ann === 1, v2);

    // it scores Bo's rack: no question, the table is its now
    await winRack(o2, 2);
    await sleep(800);
    const asked2 = await o2.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? o.textContent : null; });
    check("...it scores a rack: no \"Take over\" question", asked2 === null, asked2);
    const two = await until(async () => { const g = await games(club); return g.length === 2 && g; }, 12000, 300);
    check("...the Club has both racks, both on Table 1 - no second table", !!two && two.every((g) => g.tableId === t1.id) && (await tables(club)).length === 1, { two, tables: await tables(club) });

    // the first device gets it at its next sync, and goes on scoring without a question
    const got = await until(async () => { const st = await board(o1); const n = Object.values(st.playerWins || {}).reduce((a, b) => a + b, 0); return n === 2 && n; }, 25000, 500);
    const v1 = { viewOnly: await viewOnly(o1), watching: await o1.evaluate(() => window.PMCCloud.board.watching()) };
    check("the first device gets the second's rack by itself (2 racks on its board) and isn't watching", got === 2 && !v1.viewOnly && !v1.watching, { got, v1 });
    // (a real next rack - not within the 5 s in which the same players' racks from two devices are one rack scored twice, C1.2)
    await sleep(6000);
    await winRack(o1, 1);
    await sleep(800);
    const asked1 = await o1.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? o.textContent : null; });
    const three = await until(async () => { const g = await games(club); return g.length === 3 && g; }, 12000, 300);
    check("...and scores again: no question, 3 racks in the Club, all Table 1", asked1 === null && !!three && three.every((g) => g.tableId === t1.id), { asked1, three, toasts: await toasts(o1), outbox: await outbox(o1), games: (await games(club)).length });

    // ---- what's left selected or open on a device doesn't keep the other device's changes out (2026-12-18, the owner:
    // "When I use the DB in one device, I need all devices with the same login and db setting to sync") ----
    const racksOn = async (pg) => Object.values((await board(pg)).playerWins || {}).reduce((a, b) => a + b, 0);
    await openApp(o2, "#settings/players");
    await synced(o2);
    // a tick box left selected (a tap leaves it so on an iPad), the device just touched: no hold at all
    const ticked = await o2.evaluate(() => { const x = [...document.querySelectorAll("#players-panel input[type=checkbox]")].find((c) => c.getClientRects().length); if (x) x.focus(); return !!x && document.activeElement === x; });
    await o2.keyboard.press("Shift"); // (touched just now - nothing changed)
    await sleep(6000);
    await winRack(o1, 1);
    const tick = await until(async () => (await racksOn(o2)) === 4, 14000, 400);
    check("a tick box left selected on the second device: the first's rack comes in within seconds (4 racks)", ticked && !!tick, { ticked, racks: await racksOn(o2) });
    // the cursor left in a name box: held while it's being typed into, in once the device has been left alone 20 s
    await o2.evaluate(() => document.getElementById("new-player-name").focus());
    await o2.keyboard.press("Shift");
    await sleep(6000);
    await o2.keyboard.press("Shift");
    await winRack(o1, 1);
    await sleep(9000);
    const held = await racksOn(o2);
    const inBox = await o2.evaluate(() => document.activeElement && document.activeElement.id);
    const left = await until(async () => (await racksOn(o2)) === 5, 30000, 500);
    check("the cursor left in a name box: held while it's typed into (" + held + " racks 9 s on), in once the device is left alone 20 s (5 racks)", inBox === "new-player-name" && held === 4 && !!left, { inBox, held, racks: await racksOn(o2) });
    // 🌙 Tonight left open on it: the same
    await openApp(o2, "");
    await synced(o2);
    await o2.evaluate(() => document.getElementById("btn-board-end-night").click());
    await until(() => o2.evaluate(() => !document.getElementById("end-night-overlay").classList.contains("hidden")), 5000, 100);
    await sleep(21000);
    await winRack(o1, 1);
    const sheet = await until(async () => (await racksOn(o2)) === 6, 20000, 500);
    const stillOpen = await o2.evaluate(() => !document.getElementById("end-night-overlay").classList.contains("hidden"));
    check("🌙 Tonight left open on it: the first's next rack comes in under the open sheet (6 racks)", !!sheet && stillOpen, { racks: await racksOn(o2), stillOpen });

    // a device whose last event was 9 hours ago: the 8-hour rule waits for the shared board's latest
    await synced(o1); // (the first device's board up - the shared board's latest has 3 racks)
    await o2.evaluate(() => localStorage.setItem("poolMasterCounter.lastBoardEvent.v1", String(Date.now() - 9 * 3600 * 1000)));
    await openApp(o2, "");
    await synced(o2);
    await sleep(2500);
    const after = Object.values((await board(o2)).playerWins || {}).reduce((a, b) => a + b, 0);
    const closedToast = (await toasts(o2)).find((t) => /Last night is closed/.test(t));
    check("a device last used 9 hours ago opens: the night going on elsewhere isn't closed (" + after + " racks on its board)", after === 6 && !closedToast, { after, closedToast });

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("probe crashed: " + (e && e.stack ? e.stack : e), false);
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopBackend();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
