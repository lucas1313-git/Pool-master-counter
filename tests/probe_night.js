// 🌙 The end of the evening (2026-12-09, the signed-in night test: End night closed nothing, the server never emailed the
// results, the report was the device's own data, the opt-in hid in a rating popup, players were never told when their
// record changed - the owner's B3, D1-D5), against the REAL accounts backend (its Node server, started here; port 5990 or
// NIGHT_PORT, this probe's ports 5980-5999, never 4173/4174):
// - B3: the owner's device makes "Le Bar du Coin" with Luc and Bob seated; Paul joins and is put on the roster with his
//   own address (linked); three games are recorded in the Club (another table) and one rack on this device:
//   🌙 End night is the Club's night - "🏛 Le Bar du Coin · C-000001 - the night of …", the standings from the Club's
//   games - with "1 game on this device isn't in the Club yet" while the rack waits, gone once it's sent;
// - a game taken back on /manage (the API /manage uses): 🌙 End night and the Day Report drop it at the next opening;
//   the Day Report's preview has the Club's title and "Results by matchup";
// - D1 (the board's part): 🌙 Tonight in the Club - "Change winner…" on a game: the Club's game taken back and its
//   corrected copy counted; 📧 Email the night's results with "Email me a copy": the server emails Paul and the owner -
//   counts and the Club's number, no names;
// - D1 (/manage): 🌙 Tonight with the standings; 🌙 Close the night - the session ended, Paul emailed "Your night at
//   Club № …" (no names); a put-back after it needs a reason;
// - D2: 📇 Contact sheet - "🔕 report" on each row (Bob's needs an email or a phone), 🔔 on for Kim (a contact of this
//   device's, with her email); "The Club emails: Paul" (linked); 📧 Email Report: a box per person and "Email me a copy"
//   - the email app opened with the owner in To and Kim in bcc=; the ✏️ rating popup saving an email writes no manual
//   rating;
// - 🏛 Email the Club, in the Day Report (2026-12-21, the owner: "send the daily report to all the people from a club
//   that have "report" enabled ... before sending I would like to see the list of recipients"): its sheet - the Club,
//   the night, "This player gets it (🔔 report on):" Paul, what they get (no name in the email), "Email me a copy";
//   ✕ Cancel sends nothing; 📧 Send to 1 player with a copy: Paul and the owner emailed by the server, no names;
// - 🏛 Text the Club (2026-12-21, the owner: "I need to send text as well" - from their own phone): Paul with the phone
//   on his account, shown first; 📱 Text 1 player: Messages opened to his number with the report; the phones' read in
//   the Club's Activity (contacts), never the number;
// - D3/D4: Paul's board - a dot on 👤 My account, 🌙 Your last night in its menu; his /account - 🌙 Your last night,
//   🧾 Changes to my record (the take-back, the change of winner) with 🚩 This is wrong (the change disputed), 📧 the
//   night email turned off; back on the board the dot is gone;
// - D5: ☰ Menu › 📝 Day Report › 📝 Today's report closes the menu with the panel on the screen; #day-report goes there;
// - 🌙 Finish the night on the board (in End night's foot): with the Club's night already closed and the score still on
//   the board, the board alone goes back to 0–0 and stays there; with the night open, the Club's night is closed too;
// - no page errors.
// usage: node tests/probe_night.js   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.NIGHT_PORT) || 5990;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-night-"));
const PASSWORD = "a long pass phrase 4 the night";
const STATE = "poolMasterCounter.state.v2", RATINGS = "poolMasterCounter.ratings.v1";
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
async function outbox(to) {
  return (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(to))).json()).messages || [];
}
async function signUpConfirmed(email, name) {
  const c = client();
  const s = await c("POST", "/signup", { email, phone: "+1 555 010 0000", password: PASSWORD, name });
  if (s.status !== 201) throw new Error("sign-up " + email + ": " + JSON.stringify(s));
  let link = null;
  for (let i = 0; i < 40 && !link; i++) {
    const m = (await outbox(email)).find((x) => x.kind === "verify" || /verify-email/.test(x.link || ""));
    if (m) link = m.link;
    else await sleep(100);
  }
  const v = await c("POST", "/email/verify", { token: new URL(link).searchParams.get("token") });
  if (v.status !== 200) throw new Error("verify " + email + ": " + JSON.stringify(v));
  const l = await c("POST", "/login", { email, password: PASSWORD });
  if (l.status !== 200) throw new Error("login " + email + ": " + JSON.stringify(l));
  return c;
}
// the pool day as the device sees it (js/lib/pool-day.js: before 5 a.m. is still last night)
function poolDayNow() {
  const d = new Date();
  if (d.getHours() < 5) d.setDate(d.getDate() - 1);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  let blockGames = false; // (the pages' games refused for a moment: a rack held on its device)
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set NIGHT_PORT to another in 5980-5999");
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    const O = await signUpConfirmed("olga.owner@example.com", "Olga Owner");
    const P = await signUpConfirmed("paul.player@example.com", "Paul Player");

    async function device(name) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("dialog", (d) => d.dismiss().catch(() => {}));
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
        if (blockGames && r.method() === "POST" && /\/api\/account\/spaces\/[^/?]+\/games$/.test(u)) return r.respond({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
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
      await pg.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
      await sleep(300);
    };
    async function winRack(pg, n) {
      await pg.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await pg.keyboard.press(String(n)); await sleep(250);
      await pg.keyboard.press("NumpadAdd"); await sleep(400);
    }
    const games = async (spaceId, voided) => (await O("GET", "/spaces/" + spaceId + "/games?limit=200" + (voided ? "&voided=1" : ""))).body.games || [];
    // 🌙 End night as it shows: its lines, its standings, the Tonight panel's games - once the Club's night is read
    async function endNight(pg) {
      await pg.evaluate(() => { const x = document.getElementById("btn-end-night-close"); if (x && !document.getElementById("end-night-overlay").classList.contains("hidden")) x.click(); });
      await sleep(200);
      await pg.evaluate(() => { const b = document.querySelector("#win-banner .win-banner-close, #rack-toast .rack-toast-close"); if (b) b.click(); });
      await pg.evaluate(() => document.getElementById("btn-board-end-night").click());
      return until(() => pg.evaluate(() => {
        const body = document.getElementById("end-night-body");
        if (!body || document.getElementById("end-night-overlay").classList.contains("hidden")) return null;
        const t = body.textContent;
        if (/Reading the Club's games/.test(t) || !body.querySelector(".end-night-club") || body.getAttribute("data-club-reading") !== "0") return null;
        return {
          club: body.querySelector(".end-night-club").textContent,
          note: (body.querySelector(".end-night-club-note") || {}).textContent || "",
          rows: [...body.querySelectorAll(".end-night-table tr")].map((tr) => [...tr.children].map((td) => td.textContent).slice(0, 2).join(" ")),
          tonight: !!body.querySelector(".end-night-tonight"),
          buttons: [...body.querySelectorAll(".end-night-tonight-actions button")].map((b) => b.textContent),
          games: [...body.querySelectorAll(".end-night-games li")].map((li) => li.querySelector(".end-night-game-text").textContent),
          // (🌙 Finish the night, in the sheet's foot - null when there's nothing to finish)
          finish: ((f) => f && !f.classList.contains("hidden") && f.getBoundingClientRect().height > 0 ? f.textContent : null)(document.getElementById("btn-end-night-finish"))
        };
      }), 15000, 250);
    }

    // ---- setup: the owner's device makes the Club, Luc and Bob seated ----
    const o1 = await device("owner");
    await seed(o1, { [STATE]: JSON.stringify({ players: [{ id: "luc", name: "Luc", playing: true, balls: 0 }, { id: "bob", name: "Bob", playing: true, balls: 0 }],
      playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 } }),
      // (Kim: a contact of this device's, with her email - no player of the Club)
      "poolMasterCounter.contacts.v1": JSON.stringify({ Kim: { email: "kim@example.com", phone: "", reportOptIn: false, notifyMethod: "email", updatedAt: 1 } }) });
    await openApp(o1, "");
    check("(the owner signs in)", (await login(o1, "olga.owner@example.com")) === 200);
    await openApp(o1, "#settings/online");
    await o1.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => o1.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await o1.type("#cloud-new-name", "Le Bar du Coin");
    await o1.click("#btn-cloud-create");
    await confirmOk(o1);
    const up = await synced(o1);
    check("(\"Le Bar du Coin\" made from the owner's device, synced)", !!up && up.space && up.space.name === "Le Bar du Coin", up);
    const club = up.space.id;
    const view = (await O("GET", "/spaces/" + club)).body.space;
    const serial = view.serial;
    await P("POST", "/spaces/join", { inviteCode: view.inviteCode });
    // (Luc and Bob came onto the roster with the Club - the board's players; Paul is added with his own address)
    for (const [name, extra] of [["Luc", {}], ["Bob", {}], ["Paul", { email: "paul.player@example.com" }]]) await O("POST", "/spaces/" + club + "/players", Object.assign({ name }, extra));
    const ids = {};
    ((await O("GET", "/spaces/" + club + "/players")).body.players || []).forEach((p) => { ids[p.name] = p.playerId; });
    const mine = (await P("GET", "/players/me")).body;
    check("(Paul joins; Luc, Bob and Paul on the roster - Paul linked to his account)", !!ids.Luc && !!ids.Bob && mine.player && mine.player.playerId === ids.Paul, { ids, mine });
    // three games at another table, in the Club
    const day = poolDayNow(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const record = async (w, l, k) => (await O("POST", "/spaces/" + club + "/games", { clientId: "probe:" + k, ts: new Date(Date.now() + k).toISOString(), gameType: "8ball", gameLabel: "8-Ball", unit: "rack", target: 1,
      winners: [ids[w]], losers: [ids[l]], day, timeZone: zone })).body.game;
    // (none of Luc against Bob: the board's own rack below is one - the same rack from two devices is one since C1.2)
    const g1 = await record("Paul", "Bob", 1), g2 = await record("Paul", "Luc", 2), g3 = await record("Luc", "Paul", 3);
    check("(three games recorded in the Club: Paul beat Bob, Paul beat Luc, Luc beat Paul)", !!(g1 && g2 && g3), { g1, g2, g3 });

    // ---- B3: 🌙 End night is the Club's night ----
    await openApp(o1, "");
    await synced(o1);
    // (the rack held on this device while End night opens: the Club's games answer 503 - racks go at once since C4)
    blockGames = true;
    await winRack(o1, 1); // (Luc beats Bob on this device)
    const e1 = await endNight(o1);
    check("🌙 End night: the Club's title - “" + (e1 && e1.club) + "”", !!e1 && e1.club.indexOf("🏛 Le Bar du Coin · " + serial + " - the night of ") === 0 && /→/.test(e1.club), e1);
    check("...the standings from the Club's games (Paul 2–1, Luc 1–1, Bob 0–1)", !!e1 && e1.rows.join("|") === "Paul 2–1|Luc 1–1|Bob 0–1", e1 && e1.rows);
    check("...with the rack still waiting: “1 game on this device isn't in the Club yet”", !!e1 && /^1 game on this device isn't in the Club yet/.test(e1.note), e1 && e1.note);
    check("...🏛 Tonight in the Club: Email, CSV - and each game's Change winner / Take back; “" + (e1 && e1.finish) + "” in the sheet's foot", !!e1 && e1.tonight && /^🌙 Finish the night/.test(e1.finish || "") && !e1.buttons.some((b) => /Close the night/.test(b)) && e1.buttons.some((b) => /Email the night's results/.test(b)) && e1.buttons.some((b) => /CSV/.test(b)) && e1.games.length === 3, e1);
    blockGames = false;
    const sent = await until(async () => { const g = await games(club); return g.length === 4 && g; }, 60000, 500);
    check("(the rack reaches the Club)", !!sent);
    const e2 = await endNight(o1);
    check("...opened again once it's sent: no note, Paul 2–1, Luc 2–1, Bob 0–2", !!e2 && !e2.note && e2.rows.slice().sort().join("|") === "Bob 0–2|Luc 2–1|Paul 2–1", e2);

    // a game taken back on /manage (its API): gone from End night and the Day Report at the next opening
    const v = await O("POST", "/spaces/" + club + "/games/" + g1.id + "/void", { reason: "wrong table" });
    check("(Paul beat Bob - the Club's first game - taken back on /manage)", v.status === 200, v);
    const e3 = await endNight(o1);
    check("🌙 End night opened again: the game taken back is gone (Luc 2–1, Bob 0–1), no note", !!e3 && !e3.note && e3.rows.join("|") === "Luc 2–1|Paul 1–1|Bob 0–1", e3);
    await o1.evaluate(() => document.getElementById("btn-end-night-close").click());
    await openApp(o1, "#settings/day-report");
    const preview = await until(() => o1.evaluate(() => {
      const t = document.getElementById("day-report-preview-text").textContent;
      return /Reading the Club's games/.test(t) || !/Le Bar du Coin/.test(t) ? null : t;
    }), 15000, 300);
    check("📝 the Day Report (preview): the Club's title, “Total games: 3”, “Results by matchup” with no times", !!preview && preview.indexOf("🏛 Le Bar du Coin · " + serial + " - the night of") !== -1 && /Total games: 3\b/.test(preview) && /Results by matchup/.test(preview) && !/Game Log/.test(preview) && !/\d:\d\d [AP]M/.test(preview.split("Results by matchup")[1] || ""), preview);

    // ---- D2: 📇 Contact sheet's 🔔 report, 📧 Email Report's recipients ----
    // (Luc: on the Club's roster with no account, the number a manager typed there - 2026-12-21, the owner's players)
    const lucPhone = await O("POST", "/spaces/" + club + "/players/" + ids.Luc + "/update", { phone: "+1 555 010 0042" });
    check("(Luc's number on the Club's roster)", lucPhone.status === 200, lucPhone);
    await openApp(o1, "#contact-sheet");
    const rows = await until(() => o1.evaluate(() => {
      const bob = [...document.querySelectorAll(".contact-sheet-row")].find((li) => li.dataset.name === "Bob");
      const box = bob && bob.querySelector("input.contact-sheet-report-check");
      return box && { text: bob.querySelector(".contact-sheet-report").textContent, disabled: box.disabled, checked: box.checked, button: !!bob.querySelector(".contact-sheet-report button") };
    }), 15000, 300);
    check("📇 Contact sheet: a ☐ “🔔 Gets the report” box on each row (2026-12-21: “instead of a button I would like a checkbox”) - Bob's needs an email or a phone first", !!rows && /🔔 Gets the report/.test(rows.text) && /Needs an email or a phone/.test(rows.text) && rows.disabled && !rows.checked && !rows.button, rows);
    // (Kim: a contact of this device's only, with her email - not on the Club's roster: her 🔔 is this device's flag; a
    // roster player's email goes to the roster since B6 and, once they've played, waits for its confirmation)
    const boxOf = (name) => o1.evaluate((name) => { const li = [...document.querySelectorAll(".contact-sheet-row")].find((x) => x.dataset.name === name); const b = li && li.querySelector("input.contact-sheet-report-check"); return b && { disabled: b.disabled, checked: b.checked }; }, name);
    const tick = (name) => o1.evaluate((name) => { [...document.querySelectorAll(".contact-sheet-row")].find((x) => x.dataset.name === name).querySelector("input.contact-sheet-report-check").click(); }, name);
    const kimOff = await until(async () => { const b = await boxOf("Kim"); return b && !b.disabled && !b.checked && b; }, 8000, 200);
    await tick("Kim");
    const kimOn = await until(async () => { const b = await boxOf("Kim"); return b && b.checked && b; }, 5000, 200);
    check("...Kim (her email on this device): ☐ report, one tick - ☑ on, on this device", !!kimOff && !!kimOn, { kimOff, kimOn });
    const lucOff = await until(async () => { const b = await boxOf("Luc"); return b && !b.disabled && !b.checked && b; }, 8000, 200);
    await tick("Luc");
    const lucOn = await until(async () => { const b = await boxOf("Luc"); return b && b.checked && b; }, 5000, 200);
    check("...Luc (no account, his number on the roster): ☑ on - by text", !!lucOff && !!lucOn, { lucOff, lucOn });
    const navs = [];
    const cdp = await o1.target().createCDPSession();
    await cdp.send("Page.enable");
    cdp.on("Page.frameRequestedNavigation", (e) => navs.push(e.url));
    await openApp(o1, "#settings/day-report");
    await until(() => o1.evaluate(() => /Le Bar du Coin/.test(document.getElementById("day-report-preview-text").textContent)), 15000, 300);
    const line = await o1.evaluate(() => document.getElementById("day-report-recipients-line").textContent);
    check("📝 who gets it: “Emailed to: Kim · Texted to: Luc · The Club emails: Paul”", /Emailed to: Kim/.test(line) && /Texted to: Luc/.test(line) && /The Club emails: Paul/.test(line), line);
    await o1.evaluate(() => document.getElementById("btn-day-report-email").click());
    const sheet = await until(() => o1.evaluate(() => {
      const o = document.querySelector(".report-recipients-overlay");
      return o && { text: o.textContent, boxes: [...o.querySelectorAll("input[type=checkbox]")].map((b) => b.checked) };
    }), 5000, 200);
    check("📧 Email Report: a box per person (Kim, ticked) and “Email me a copy”", !!sheet && /Kim · kim@example.com/.test(sheet.text) && /Email me a copy \(olga.owner@example.com\)/.test(sheet.text) && sheet.boxes.join() === "true,false", sheet);
    await o1.evaluate(() => {
      const o = document.querySelector(".report-recipients-overlay");
      o.querySelectorAll("input[type=checkbox]")[1].click();
      o.querySelector(".btn-primary").click();
    });
    const mail = await until(() => navs.filter((u) => u.startsWith("mailto:")).pop(), 5000, 200);
    check("...the email app: the owner in To, Kim in bcc=, the Club's night in the subject - “" + (mail || "").slice(0, 120) + "…”", !!mail && mail.indexOf("mailto:olga.owner%40example.com?bcc=kim%40example.com&subject=") === 0 && /Le%20Bar%20du%20Coin/.test(mail), mail);

    // ---- 🏛 Email the Club, from the Day Report: who gets it first, then the server's email ----
    await openApp(o1, "#settings/day-report");
    await until(() => o1.evaluate(() => /Le Bar du Coin/.test(document.getElementById("day-report-preview-text").textContent)), 15000, 300);
    const clubBtn = await o1.evaluate(() => { const b = document.getElementById("btn-day-report-club-email"); return b && { hidden: b.classList.contains("hidden"), text: b.textContent }; });
    check("🏛 “" + (clubBtn && clubBtn.text) + "” in the Day Report, beside 📧 Email Report", !!clubBtn && !clubBtn.hidden && clubBtn.text === "🏛 Email the Club", clubBtn);
    const clubSheet = async () => {
      await o1.evaluate(() => document.getElementById("btn-day-report-club-email").click());
      return until(() => o1.evaluate(() => {
        const o = document.querySelector(".club-email-overlay"), send = o && o.querySelector(".club-email-send");
        return send && { title: o.querySelector(".confirm-modal-title").textContent, day: o.querySelector(".club-email-day").textContent, who: o.querySelector(".club-email-who").textContent,
          names: [...o.querySelectorAll(".club-email-list li")].map((li) => li.textContent), text: o.textContent, send: send.textContent, disabled: send.disabled,
          boxes: [...o.querySelectorAll("input[type=checkbox]")].map((b) => b.checked) };
      }), 10000, 200);
    };
    const resultsTo = async (to) => (await outbox(to)).filter((m) => m.kind === "night-results").length;
    const cs = await clubSheet();
    check("...its sheet first: “" + (cs && cs.title) + "”, “" + (cs && cs.who) + "” " + JSON.stringify(cs && cs.names) + ", “" + (cs && cs.send) + "”",
      !!cs && cs.title === "📧 The night's results to Le Bar du Coin · " + serial && /^📅 Report for .+ · 3 games$/.test(cs.day) && cs.who === "This player gets it (🔔 report on):" && JSON.stringify(cs.names) === JSON.stringify(["Paul"]) &&
      /No name or note is ever in the email/.test(cs.text) && /Email me a copy \(olga.owner@example.com\)/.test(cs.text) && cs.boxes.join() === "false" && cs.send === "📧 Send to 1 player" && !cs.disabled && !/@example\.com(?! *\))/.test(cs.text.replace("olga.owner@example.com)", "")), cs);
    await o1.evaluate(() => [...document.querySelectorAll(".club-email-overlay button")].find((b) => b.textContent === "Cancel").click());
    await sleep(800);
    const cancelled = { open: await o1.evaluate(() => !!document.querySelector(".club-email-overlay")), paul: await resultsTo("paul.player@example.com") };
    check("...✕ Cancel: closed, nothing sent", !cancelled.open && cancelled.paul === 0, cancelled);
    await clubSheet();
    await o1.evaluate(() => { const o = document.querySelector(".club-email-overlay"); o.querySelector("input[type=checkbox]").click(); o.querySelector(".club-email-send").click(); });
    const clubToast = await until(() => o1.evaluate(() => { const t = document.getElementById("page-toast"); return t && /results went to|No player gets/.test(t.textContent) && t.textContent; }), 10000, 200);
    const clubMails = await until(async () => { const pa = (await outbox("paul.player@example.com")).filter((m) => m.kind === "night-results"), ol = await resultsTo("olga.owner@example.com"); return pa.length === 1 && ol === 1 && pa[0]; }, 8000, 300);
    const closedAfter = await o1.evaluate(() => !document.querySelector(".club-email-overlay"));
    check("...📧 Send to 1 player, with a copy: “" + (clubToast || "").trim() + "” - Paul and the owner emailed by the server, the sheet closed", !!clubMails && /went to 1 player/.test(clubToast || "") && /copy went to you/.test(clubToast || "") && closedAfter, { clubToast, clubMails: !!clubMails, closedAfter });
    check("...counts and the Club's number - no names in it", !!clubMails && clubMails.text.indexOf(serial) !== -1 && !/Luc|Bob|Paul|Le Bar|Olga/.test(clubMails.text + clubMails.subject + clubMails.html), clubMails && clubMails.text);
    // 🏛 Text the Club: the same people with the phone on their account, shown first - then Messages, from this phone
    const smsBtn = await o1.evaluate(() => { const b = document.getElementById("btn-day-report-club-sms"); return b && { hidden: b.classList.contains("hidden"), text: b.textContent }; });
    check("🏛 “" + (smsBtn && smsBtn.text) + "” beside it (the owner's)", !!smsBtn && !smsBtn.hidden && smsBtn.text === "🏛 Text the Club", smsBtn);
    await o1.evaluate(() => document.getElementById("btn-day-report-club-sms").click());
    const ts = await until(() => o1.evaluate(() => {
      const o = document.querySelector(".club-text-overlay"), send = o && o.querySelector(".club-text-send");
      return send && { title: o.querySelector(".confirm-modal-title").textContent, who: o.querySelector(".club-email-who").textContent, names: [...o.querySelectorAll(".club-email-list li")].map((li) => li.textContent),
        text: o.textContent, send: send.textContent, disabled: send.disabled, boxes: o.querySelectorAll("input[type=checkbox]").length,
        how: [...o.querySelectorAll("input[name=club-text-how]")].map((r) => r.value + (r.checked ? "*" : "")) };
    }), 10000, 200);
    check("...its sheet first: “" + (ts && ts.title) + "”, “" + (ts && ts.who) + "” " + JSON.stringify(ts && ts.names) + ", “" + (ts && ts.send) + "”",
      !!ts && ts.title === "📱 Text the night's report to Le Bar du Coin · " + serial && ts.who === "These 2 players get it (🔔 report on):" && ts.names.length === 2 &&
      /^Luc · /.test(ts.names[0]) && ts.names[0].replace(/\D/g, "").slice(-10) === "5550100042" && ts.names[1] === "Paul · +15550100000" &&
      /sent from your phone, with your number/.test(ts.text) && !/No phone for/.test(ts.text) && ts.boxes === 0 && ts.send === "📱 Text 2 players" && !ts.disabled, ts);
    // (2026-12-21, the owner: "the text should be a group text or individual") 👥 a group text - the 📇 sheet's choice
    // at first (not "send separately") - one Messages with both numbers
    check("...📱 Send it as: 👥 A group text (chosen) or 👤 Individual texts", /📱 Send it as/.test(ts.text) && /👥 A group text \(up to 9 people a text/.test(ts.text) && /👤 Individual texts \(one each - nobody sees the others' numbers\)/.test(ts.text) && ts.how.join() === "group*,each", ts.how);
    let smsBefore = navs.length;
    await o1.evaluate(() => document.querySelector(".club-text-overlay .club-text-send").click());
    const groupSms = await until(() => navs.slice(smsBefore).filter((u) => u.startsWith("sms:")).pop(), 5000, 200);
    check("...👥 a group text: one Messages with both numbers and the report - “" + (groupSms || "").slice(0, 80) + "…”", !!groupSms && /5550100042/.test(groupSms) && /5550100000/.test(groupSms) && /body=/.test(groupSms) && navs.slice(smsBefore).filter((u) => u.startsWith("sms:")).length === 1, groupSms);
    // 👤 individual texts: chosen, kept (the 📇 sheet's "Send separately" with it)
    await o1.evaluate(() => document.getElementById("btn-day-report-club-sms").click());
    await until(() => o1.evaluate(() => !!document.querySelector(".club-text-overlay .club-text-send")), 10000, 200);
    await o1.evaluate(() => document.querySelector(".club-text-overlay input[value=each]").click());
    const keptEach = await o1.evaluate(() => localStorage.getItem("poolMasterCounter.smsSeparate.v1"));
    check("...👤 Individual texts chosen: kept on this device (the 📇 sheet's “Send separately” too)", keptEach === "1", keptEach);
    smsBefore = navs.length;
    await o1.evaluate(() => document.querySelector(".club-text-overlay .club-text-send").click());
    // (a text each: a button per person - Messages opened for each in turn)
    const parts = await until(() => o1.evaluate(() => { const b = [...document.querySelectorAll(".sms-parts-overlay .sms-part-btn")]; return b.length === 2 && b.map((x) => x.textContent); }), 5000, 200);
    await o1.evaluate(() => document.querySelectorAll(".sms-parts-overlay .sms-part-btn")[0].click());
    await sleep(400);
    await o1.evaluate(() => document.querySelectorAll(".sms-parts-overlay .sms-part-btn")[1].click());
    const smsAll = await until(() => { const l = navs.slice(smsBefore).filter((u) => u.startsWith("sms:")); return l.length >= 2 && l; }, 5000, 200);
    const sms = smsAll && smsAll[1];
    check("...👤 a text each: a button for Luc and for Paul - Messages to each number with the report - “" + (sms || "").slice(0, 70) + "…”", !!parts && /Luc/.test(parts[0]) && /Paul/.test(parts[1]) && !!smsAll &&
      /5550100042[&?]body=/.test(smsAll[0]) && /^sms:(\+?1?)?5550100000[&?]body=/.test(sms) && /Le%20Bar%20du%20Coin/.test(sms) && !(await o1.evaluate(() => !!document.querySelector(".club-text-overlay"))), { parts, smsAll });
    await o1.evaluate(() => { const o = document.querySelector(".sms-parts-overlay"); if (o) [...o.querySelectorAll("button")].pop().click(); });
    // 🔔 who gets it (2026-12-21: "only people that played that session" or all "opted in report" ... "only the people of the
    // selected club or all" - the Club's admins): the owner's two choices, kept; Kim (no game, not the Club's) left out
    const scope = await o1.evaluate(() => { const f = document.getElementById("report-scope"); return f && { hidden: f.classList.contains("hidden"), text: f.textContent.replace(/\s+/g, " ").trim(), all: document.getElementById("report-scope-all").checked, everyone: document.getElementById("report-scope-everyone").checked }; });
    check("🔔 “" + (scope && scope.text) + "” - everyone with 🔔 on and all contacts at first", !!scope && !scope.hidden && /Send the report to/.test(scope.text) && /Everyone with 🔔 report on/.test(scope.text) && /Only the players of this night/.test(scope.text) && /All my contacts/.test(scope.text) && /Only Le Bar du Coin's players/.test(scope.text) && scope.all && scope.everyone, scope);
    await o1.evaluate(() => { document.getElementById("report-scope-played").click(); });
    await sleep(300);
    let scoped = await o1.evaluate(() => document.getElementById("day-report-recipients-line").textContent);
    check("...“Only the players of this night”: Kim (no game) left out - “" + scoped + "”", !/Kim/.test(scoped) && /Texted to: Luc/.test(scoped) && /The Club emails: Paul/.test(scoped), scoped);
    await o1.evaluate(() => { document.getElementById("report-scope-all").click(); document.getElementById("report-scope-club").click(); });
    await sleep(300);
    scoped = await o1.evaluate(() => document.getElementById("day-report-recipients-line").textContent);
    const kept = await o1.evaluate(() => localStorage.getItem("poolMasterCounter.reportScope.v1"));
    check("...“Only Le Bar du Coin's players”: Kim (not on its roster) left out, Luc kept - kept on this device " + kept, !/Kim/.test(scoped) && /Texted to: Luc/.test(scoped) && kept === JSON.stringify({ played: false, club: true }), { scoped, kept });
    await o1.evaluate(() => { document.getElementById("report-scope-played").click(); });
    await sleep(200);
    const ce = await clubSheet();
    check("...🏛 Email the Club with both: the night's players (Paul), no “From your own email app” (Kim's out)", !!ce && JSON.stringify(ce.names) === JSON.stringify(["Paul"]) && !/From your own email app/.test(ce.text), ce);
    await o1.evaluate(() => [...document.querySelectorAll(".club-email-overlay button")].find((b) => b.textContent === "Cancel").click());
    await o1.evaluate(() => { document.getElementById("report-scope-all").click(); document.getElementById("report-scope-everyone").click(); });
    await sleep(200);
    const ce2 = await clubSheet();
    check("...back to everyone: 🏛 Email the Club says “From your own email app (📧 Email Report): Kim”", !!ce2 && /From your own email app \(📧 Email Report\): Kim/.test(ce2.text), ce2 && ce2.text);
    await o1.evaluate(() => [...document.querySelectorAll(".club-email-overlay button")].find((b) => b.textContent === "Cancel").click());
    const phoneReads = ((await O("GET", "/spaces/" + club + "/events?kind=contacts&limit=100")).body.events || []).filter((e) => e.type === "night_phones_read");
    check("...the phones' reads kept in the Club's Activity (contacts) - one each time the sheet opened, never the number", phoneReads.length === 2 && !JSON.stringify(phoneReads).includes("555"), phoneReads);
    // (the server's once-in-10-minutes for the night: its row cleared here - 🌙 End night's 📧 below sends again at once)
    { const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync(path.join(TMP, "accounts.sqlite")); db.exec("DELETE FROM night_mail"); db.close(); }

    // the ✏️ rating popup: an email saved, no manual rating
    await openApp(o1, "#settings/players");
    const ratedBefore = await o1.evaluate((k) => JSON.stringify((JSON.parse(localStorage.getItem(k) || "{}").Luc || {})), RATINGS);
    await until(() => o1.evaluate(() => { const b = [...document.querySelectorAll(".roster-edit-rating-btn")].find((x) => /Luc/.test(x.getAttribute("aria-label"))); if (b) b.click(); return !!b; }), 8000, 300);
    await until(() => o1.evaluate(() => !document.getElementById("rating-edit-overlay").classList.contains("hidden")), 5000, 100);
    await o1.evaluate(() => { const e = document.getElementById("rating-edit-email-input"); e.value = "luc@example.com"; e.dispatchEvent(new Event("input", { bubbles: true })); document.getElementById("btn-rating-edit-save").click(); });
    await sleep(500);
    const ratedAfter = await o1.evaluate((k) => JSON.stringify((JSON.parse(localStorage.getItem(k) || "{}").Luc || {})), RATINGS);
    check("✏️ the rating popup: an email saved - no manual rating written", ratedAfter === ratedBefore, { ratedBefore, ratedAfter });

    // ---- D1, the board: Change winner…, 📧 the night's results ----
    await openApp(o1, "");
    await synced(o1);
    const e4 = await endNight(o1);
    check("(🌙 End night: 3 games in Tonight's list)", !!e4 && e4.games.length === 3, e4);
    await o1.evaluate(() => {
      const li = [...document.querySelectorAll(".end-night-games li")].find((x) => /Luc def\. Paul/.test(x.textContent));
      [...li.querySelectorAll("button")].find((b) => /Change winner/.test(b.textContent)).click();
    });
    await until(() => o1.evaluate(() => !!document.querySelector(".tonight-change-overlay")), 5000, 100);
    await o1.type(".tonight-change-overlay input[type=text]", "Paul sank the 8 first");
    await o1.evaluate(() => document.querySelector(".tonight-change-overlay .btn-primary").click());
    const fixed = await until(async () => {
      const all = await games(club, true);
      const old = all.find((g) => g.id === g3.id), copy = all.find((g) => g.correctedFrom === g3.id);
      return old && old.voided && copy && !copy.voided && copy.winners[0].playerId === ids.Paul && copy.losers[0].playerId === ids.Luc && { old, copy };
    }, 10000, 300);
    check("Change winner… on “Luc def. Paul”: the Club's game taken back (with the reason), its corrected copy (Paul beat Luc) counts", !!fixed && fixed.old.voidReason === "Paul sank the 8 first", fixed && { reason: fixed.old.voidReason });
    const e5 = await until(async () => { const e = await endNight(o1); return e && e.rows.join("|") === "Paul 2–0|Luc 1–2|Bob 0–1" && e; }, 15000, 500);
    check("...🌙 End night says so: Paul 2–0, Luc 1–2, Bob 0–1", !!e5, e5);
    await o1.evaluate(() => { document.getElementById("end-night-email-copy").click(); [...document.querySelectorAll(".end-night-tonight-actions button")].find((b) => /Email the night's results/.test(b.textContent)).click(); });
    const toast = await until(() => o1.evaluate(() => { const t = document.getElementById("page-toast"); return t && /results went to|No player gets/.test(t.textContent) && t.textContent; }), 10000, 200);
    // (the second results email each - the first was 🏛 Email the Club's, above)
    const toPaul = await until(async () => (await outbox("paul.player@example.com")).filter((m) => m.kind === "night-results")[1], 8000, 300);
    const toOlga = await until(async () => (await outbox("olga.owner@example.com")).filter((m) => m.kind === "night-results")[1], 8000, 300);
    check("📧 Email the night's results (and a copy): “" + (toast || "").trim() + "” - Paul and the owner emailed", !!toPaul && !!toOlga && /went to 1 player/.test(toast || ""), { toast, toPaul: !!toPaul, toOlga: !!toOlga });
    check("...counts and the Club's number - no names in it", !!toPaul && toPaul.text.indexOf(serial) !== -1 && !/Luc|Bob|Paul|Le Bar|Olga/.test(toPaul.text + toPaul.subject + toPaul.html), toPaul && toPaul.text);

    // ---- D1, /manage: 🌙 Tonight, Close the night ----
    await o1.goto(ORIGIN + "/manage.html", { waitUntil: "networkidle2" });
    await until(() => o1.evaluate(() => !!document.querySelector(".open-row")), 15000, 300);
    await o1.evaluate(() => document.querySelector(".open-row").click());
    const panel = await until(() => o1.evaluate(() => {
      const s = document.querySelector('section[data-block="tonight"]');
      return s && !s.hidden && /Paul/.test(s.textContent) && s.textContent;
    }), 20000, 300);
    check("/manage › 🌙 Tonight: the night still open, its standings, Close / Email / CSV", !!panel && /still open/.test(panel) && /Close the night/.test(panel) && /Email the night's results/.test(panel) && /Download the night \(CSV\)/.test(panel), panel);
    await o1.evaluate(() => [...document.querySelectorAll('section[data-block="tonight"] button')].find((b) => /Close the night/.test(b.textContent)).click());
    await until(() => o1.evaluate(() => !!document.querySelector('section[data-block="tonight"] form.confirm')), 5000, 100);
    await o1.evaluate(() => document.querySelector('section[data-block="tonight"] form.confirm button[type=submit]').click());
    const sessions = await until(async () => { const s = ((await O("GET", "/spaces/" + club + "/sessions")).body.sessions || []).find((x) => x.kind === "day" && x.day === day); return s && s.endedAt && s; }, 10000, 300);
    check("🌙 Close the night: the Club's session ended", !!sessions, sessions);
    const yours = await until(async () => (await outbox("paul.player@example.com")).find((m) => m.kind === "night-player"), 10000, 300);
    check("...Paul gets “Your night at Club № " + serial + "” - counts only, no names", !!yours && yours.subject.indexOf(serial) !== -1 && !/Luc|Bob|Le Bar|Olga/.test(yours.text + yours.subject), yours && { subject: yours.subject, text: yours.text });
    const restored = await O("POST", "/spaces/" + club + "/games/" + g1.id + "/restore", {});
    check("...a put-back after the close needs a reason (400 reason)", restored.status === 400 && restored.body && restored.body.field === "reason", restored);

    // ---- D3/D4: Paul's board and /account ----
    const p1 = await device("paul");
    await seed(p1, {});
    await openApp(p1, "");
    check("(Paul signs in on his phone)", (await login(p1, "paul.player@example.com")) === 200);
    await openApp(p1, "");
    const menu = await until(() => p1.evaluate(() => {
      const dot = document.getElementById("account-menu-dot");
      return dot && !dot.classList.contains("hidden") && { line: document.getElementById("account-menu-night-line").textContent, shown: !document.getElementById("account-menu-night").classList.contains("hidden"), changes: document.getElementById("account-menu-changes").textContent };
    }), 15000, 300);
    check("👤 My account on Paul's board: a dot (changes not seen), 🌙 Your last night - “" + (menu && menu.line) + "”, “" + (menu && menu.changes) + "”", !!menu && menu.shown && /Le Bar du Coin/.test(menu.line) && /2–0/.test(menu.line) && /Changes to my record/.test(menu.changes), menu);
    await p1.goto(ORIGIN + "/account.html#changes", { waitUntil: "networkidle2" });
    const acct = await until(() => p1.evaluate(() => {
      const n = document.getElementById("nightCard"), c = document.getElementById("changesCard");
      if (n.hidden || c.hidden || !document.querySelector("#changesList li")) return null;
      return { night: n.textContent, changes: [...document.querySelectorAll("#changesList li")].map((li) => li.textContent), emails: !document.getElementById("emailsCard").hidden };
    }), 15000, 300);
    check("/account › 🌙 Your last night: the Club, 2 games, 2 won", !!acct && /Le Bar du Coin/.test(acct.night) && /2 games/.test(acct.night) && /2 won - 0 lost/.test(acct.night), acct && acct.night);
    check("...🧾 Changes to my record: the change of winner, by Olga Owner, with 🚩 This is wrong", !!acct && acct.changes.some((t) => /winner was changed/.test(t) && /Olga Owner/.test(t) && /This is wrong/.test(t)), acct && acct.changes);
    await p1.evaluate(() => { const li = [...document.querySelectorAll("#changesList li")].find((x) => /winner was changed/.test(x.textContent)); [...li.querySelectorAll("button")].find((b) => /This is wrong/.test(b.textContent)).click(); });
    const disputed = await until(async () => ((await P("GET", "/players/me/changes")).body.changes || []).find((c) => c.kind === "edited" && c.disputed), 8000, 300);
    check("...🚩 This is wrong: the change is disputed (the super admin's 🚩 flag)", !!disputed);
    await p1.evaluate(() => document.getElementById("emailNight").click());
    const prefs = await until(async () => { const r = (await P("GET", "/players/me/emails")).body; return r && r.nightEmail === false && r; }, 5000, 200);
    check("📧 Emails we send you: “Your night” turned off", !!prefs, prefs);
    await openApp(p1, "");
    const dotGone = await until(() => p1.evaluate(() => { const d = document.getElementById("account-menu-dot"); return d && d.classList.contains("hidden") && !document.getElementById("account-menu-night").classList.contains("hidden"); }), 10000, 300);
    check("...back on the board: the dot is gone (seen), 🌙 Your last night still there", !!dotGone);

    // ---- D5: 📝 Today's report from ☰ Menu, and #day-report ----
    await openApp(o1, "");
    await o1.evaluate(() => document.getElementById("btn-board-menu").click());
    await sleep(400);
    await o1.evaluate(() => [...document.querySelectorAll("#board-menu-overlay button")].find((b) => /Day Report/.test(b.textContent)).click());
    await sleep(300);
    await o1.evaluate(() => [...document.querySelectorAll("#board-menu-overlay button")].find((b) => /Today's report/.test(b.textContent)).click());
    await sleep(2600);
    const d5 = await o1.evaluate(() => { const p = document.getElementById("day-notes-panel"); return { menu: !document.getElementById("board-menu-overlay").classList.contains("hidden"), open: !p.classList.contains("collapsed"), top: Math.round(p.getBoundingClientRect().top), hash: location.hash }; });
    check("☰ Menu › 📝 Day Report › 📝 Today's report: the menu closed, the panel open on the screen", !d5.menu && d5.open && d5.top >= -2 && d5.top < 120 && d5.hash === "#settings/day-report", d5);
    await openApp(o1, "#day-report");
    await sleep(2600);
    const d5b = await o1.evaluate(() => { const p = document.getElementById("day-notes-panel"); return { open: !p.classList.contains("collapsed"), top: Math.round(p.getBoundingClientRect().top), hash: location.hash }; });
    check("...#day-report: the same place (#settings/day-report)", d5b.open && d5b.top >= -2 && d5b.top < 120 && d5b.hash === "#settings/day-report", d5b);

    // ---- 🌙 Finish the night on the board (2026-12-17, the owner: "I just say, finish the night, and the score got
    // stuck there") ----
    const boardNow = (pg) => pg.evaluate(() => {
      const st = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "{}");
      return { wins: Object.values(st.playerWins || {}).filter((n) => n > 0).length, history: (st.gameHistory || []).length, toast: (document.getElementById("page-toast") || {}).textContent || "",
        sheet: !document.getElementById("end-night-overlay").classList.contains("hidden") };
    });
    const asked = (pg) => until(() => pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? o.querySelector(".confirm-modal-message").textContent : null; }), 5000, 100);
    // the Club's night already closed (on /manage, above) and the night's score still on this board
    await openApp(o1, "");
    let bn = await boardNow(o1);
    check("(the Club's night closed on /manage: the night's score is still on Olga's board)", bn.wins > 0, bn);
    const f1 = await endNight(o1);
    check("🌙 End night, the Club's night already closed: “" + (f1 && f1.finish) + "” is there all the same", !!f1 && /^🌙 Finish the night - scores back to 0–0$/.test(f1.finish || ""), f1);
    await o1.click("#btn-end-night-finish");
    const q1 = await asked(o1);
    check("...asked once, for the board alone: “" + q1 + "”", /^Close tonight\?/.test(q1 || "") && /0–0/.test(q1 || ""), q1);
    await o1.click("#btn-confirm-modal-ok");
    bn = await until(async () => { const x = await boardNow(o1); return !x.wins && !x.history && !x.sheet && x; }, 8000, 200);
    check("...yes: the board at 0–0, the sheet closed, “" + (bn && bn.toast.trim()) + "”", !!bn && /Night closed/.test(bn.toast), bn || await boardNow(o1));
    await sleep(2500); // (the shared board synced: the reset stays)
    bn = await boardNow(o1);
    check("...and it stays at 0–0 once the Club has it", !bn.wins && !bn.history, bn);
    const f2 = await endNight(o1);
    check("...End night again: nothing left to finish, no button", !!f2 && !f2.finish, f2);
    await o1.evaluate(() => document.getElementById("btn-end-night-close").click());

    // the Club's night open again, a rack scored: Finish the night closes the Club's night and the board
    const again = await O("POST", "/spaces/" + club + "/sessions/" + sessions.id + "/update", { endedAt: null, reason: "one more game" });
    check("(the night opened again on /manage's API)", again.status === 200, again);
    const before = (await games(club)).length;
    await winRack(o1, 1);
    const more = await until(async () => (await games(club)).length === before + 1, 60000, 500);
    check("(one more rack, in the Club)", !!more);
    const f3 = await endNight(o1);
    check("🌙 End night, the night open: “" + (f3 && f3.finish) + "”", !!f3 && /^🌙 Finish the night - scores back to 0–0$/.test(f3.finish || ""), f3);
    await o1.click("#btn-end-night-finish");
    const q3 = await asked(o1);
    check("...asked once, for the Club and the board: “" + q3 + "”", /^Finish tonight in Le Bar du Coin/.test(q3 || "") && /by email/.test(q3 || "") && /0–0/.test(q3 || ""), q3);
    await o1.click("#btn-confirm-modal-ok");
    const ended = await until(async () => { const x = ((await O("GET", "/spaces/" + club + "/sessions")).body.sessions || []).find((y) => y.id === sessions.id); return x && x.endedAt && x; }, 10000, 300);
    check("...yes: the Club's night is closed", !!ended, ended);
    bn = await until(async () => { const x = await boardNow(o1); return !x.wins && !x.history && !x.sheet && x; }, 8000, 200);
    check("...and the board is at 0–0, the sheet closed, “" + (bn && bn.toast.trim()) + "”", !!bn && /Night closed: the board starts again at 0–0|The night is closed/.test(bn.toast), bn || await boardNow(o1));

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
