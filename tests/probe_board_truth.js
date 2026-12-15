// 🏛 The board trusts the Club (2026-12-09, the signed-in night test: every tester saw the board's copy of a Club drift
// from the Club's own numbers - merges and deletions made on /manage never reached the boards, boards brought deleted
// or merged players back, the ratings disagreed, contacts lived in two address books), against the REAL accounts
// backend (its Node server, started here; port 6020 or BOARD_TRUTH_PORT - this probe's ports 6020-6039, never
// 4173/4174):
// - B1: the owner's device makes "Le Bar du Coin" with Luc and BigEd seated; BigEd is merged into "Big Ed" in the Club
//   (POST /players/merge, as /manage does it); the board reloaded shows Big Ed in his seat, and a rack he wins goes to
//   the kept player - no "BigEd" made again;
// - B4: his card's rating is the Club's own (its Leaderboard's `club`), the tap on it says "All Clubs: …"; a game the
//   owner takes back in the Club (a typed reason) leaves the board's history at its next start;
// - C2: Denis sits in over Luc's card, then a manager takes him off the roster; his rack isn't sent: "Denis was taken off
//   Le Bar du Coin. Play them as a guest tonight?" - 🕐 yes: his card says so, the rack waits on the device; a name
//   the roster doesn't know (Players › Add "Zoe") is a guest of the night, kept off the roster;
// - B2: 📇 Marc-André's 🗑️ asks "Send Marc-André to the Graveyard?", then ↩ Undo for 10 s; the Club has him off its
//   roster ("Off the roster" on /manage); put back there, the board has him back as Standby; Bob taken off on /manage:
//   the board's Graveyard has him;
// - B6: the 📇 Contact sheet - 🔎 Find and the list first, no ID column, "Merge selected (pick 2)" with the count; a
//   phone typed for a roster player goes to the roster;
// - X2: a Club whose code joins need approval - the ☁️ panel's Join says "Your request to join is waiting for a manager";
// - no page errors.
// usage: node tests/probe_board_truth.js   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.BOARD_TRUTH_PORT) || 6020;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-board-truth-"));
const PASSWORD = "a long pass phrase 4 the board truth";
const STATE = "poolMasterCounter.state.v2", OUTBOX = "poolMasterCounter.clubOutbox.v1", GUESTS = "poolMasterCounter.barGuests.v1", GRAVE = "poolMasterCounter.graveyardPlayers.v1";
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
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set BOARD_TRUTH_PORT to another in 6020-6039");
    await startBackend();
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    const O = await signUpConfirmed("olga.owner@example.com", "Olga Owner");
    const J = await signUpConfirmed("jules.joiner@example.com", "Jules Joiner");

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
    const confirmText = async (pg) => {
      await until(() => pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden"); }), 5000, 100);
      return pg.evaluate(() => (document.querySelector("#confirm-modal-overlay .confirm-modal-message") || document.getElementById("confirm-modal-overlay")).textContent.trim());
    };
    const confirmOk = async (pg) => {
      await until(() => pg.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden"); }), 5000, 100);
      await pg.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
      await sleep(300);
    };
    async function winRack(pg, n) {
      await pg.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await pg.keyboard.press(String(n)); await sleep(250);
      await pg.keyboard.press("NumpadAdd"); await sleep(600);
    }
    const closeBanner = (pg) => pg.evaluate(() => { const x = document.querySelector("#win-banner .win-banner-close, #rack-toast .rack-toast-close"); if (x) x.click(); });
    const games = async (spaceId) => (await O("GET", "/spaces/" + spaceId + "/games?voided=1&limit=200")).body.games || [];
    const roster = async (spaceId) => (await O("GET", "/spaces/" + spaceId + "/players?inactive=1")).body.players || [];
    const local = (pg, key) => pg.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), key);
    // (each card's player by its id in the board's state - a card may show a first name alone)
    const cards = (pg) => pg.evaluate((k) => { const st = JSON.parse(localStorage.getItem(k) || "{}"); return [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].map((c) => ({
      name: ((st.players || []).find((p) => p.id === c.dataset.playerId) || {}).name || "",
      rating: ((c.querySelector(".rating-badge") || {}).textContent || "").trim(),
      guest: ((c.querySelector(".bar-guest-tag") || {}).textContent || "").trim() })); }, STATE);
    const toast = (pg, re) => until(() => pg.evaluate((src) => { const t = document.getElementById("page-toast"); return t && !t.classList.contains("hidden") && new RegExp(src).test(t.textContent) && t.textContent.trim(); }, re.source), 25000, 200);

    // ---- the owner's device makes the Club: Luc and BigEd seated; Bob, Denis, Marc-André waiting
    const o1 = await device("owner");
    const seat = (id, name, playing) => ({ id, name, playing, balls: 0, teamId: null });
    await seed(o1, { [STATE]: JSON.stringify({ players: [seat("luc", "Luc", true), seat("biged", "BigEd", true), seat("bob", "Bob", false), seat("denis", "Denis", false), seat("marc", "Marc-André", false)],
      playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 } }) });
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
    const founded = await until(async () => { const r = await roster(club); return r.length >= 5 && r; }, 20000, 400);
    check("(its board's five players on its roster)", !!founded && ["Luc", "BigEd", "Bob", "Denis", "Marc-André"].every((n) => founded.some((p) => p.name === n)), founded && founded.map((p) => p.name));
    const id = (list, name) => (list.find((p) => p.name === name) || {}).playerId;

    // ---- B1: BigEd merged into "Big Ed" in the Club; the board reloaded follows; his rack goes to the kept player
    const bigEd = await O("POST", "/spaces/" + club + "/players", { name: "Big Ed" });
    const keptId = bigEd.body && bigEd.body.player && bigEd.body.player.playerId;
    const merged = await O("POST", "/players/merge", { fromPlayerId: id(founded, "BigEd"), intoPlayerId: keptId });
    check("(BigEd merged into Big Ed in the Club, as /manage does it)", merged.status === 200, merged);
    await synced(o1);
    await openApp(o1, "");
    const followed = await until(async () => { const c = await cards(o1); return c.some((x) => x.name === "Big Ed") && c; }, 15000, 300);
    check("B1: the board reloaded - BigEd's seat is Big Ed's now (" + (followed ? followed.map((c) => c.name).join(" v ") : "-") + ")", !!followed && !followed.some((c) => c.name === "BigEd"), followed);
    const st1 = await local(o1, STATE);
    check("...and nowhere on the board is BigEd any more (its state)", !!st1 && !st1.players.some((p) => p.name === "BigEd") && st1.players.some((p) => p.name === "Big Ed" && p.playing), st1 && st1.players);
    await winRack(o1, 2);
    await sleep(7000);
    const g1 = await until(async () => { const g = await games(club); return g.length === 1 && g; }, 25000, 500);
    check("...his rack reaches the Club for the kept player (Big Ed)", !!g1 && g1[0].winners.length === 1 && g1[0].winners[0].playerId === keptId, g1);
    const after1 = await roster(club);
    check("...and no \"BigEd\" was made again on the roster", !after1.some((p) => p.name === "BigEd"), after1.map((p) => p.name + (p.active ? "" : " (off)")));
    await closeBanner(o1);

    // ---- B4: the Club's own rating on his card; the tap says "All Clubs"
    const lb = (await O("GET", "/spaces/" + club + "/leaderboard")).body.players || [];
    const own = lb.find((p) => p.playerId === keptId);
    const shown = await until(async () => { const c = (await cards(o1)).find((x) => x.name === "Big Ed"); return c && own && own.club && c.rating === String(Math.round(own.club.rating)) && c; }, 15000, 300);
    check("B4: Big Ed's card shows the Club's own rating (" + (own && own.club ? Math.round(own.club.rating) : "-") + ")", !!shown, { card: (await cards(o1)), own });
    const bubble = await o1.evaluate(() => {
      const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => { const b = c.querySelector(".rating-badge"); return b && b.dataset.name === "Big Ed"; });
      const b = card && card.querySelector(".rating-badge");
      if (!b) return null;
      b.click();
      const e = document.getElementById("explain-bubble");
      return e && !e.classList.contains("hidden") ? e.textContent : null;
    });
    check("...a tap on it: the Club's rating, the other labelled - “" + (bubble || "").trim() + "”", !!bubble && /Le Bar du Coin/.test(bubble) && /All Clubs: \d+/.test(bubble), bubble);

    // ---- C2: Denis sits in over Luc, then taken off the roster: his rack waits, the board asks
    await o1.evaluate(() => { const t = [...document.querySelectorAll("#scoreboard .player-panel.card-v2 .player-name-text")].find((n) => n.textContent.trim() === "Luc"); t.click(); });
    await sleep(400);
    await o1.keyboard.type("Denis");
    await o1.keyboard.press("Enter");
    const sat = await until(async () => { const c = await cards(o1); return c.some((x) => x.name === "Denis") && c; }, 8000, 200);
    check("(Denis sits in over Luc's card - " + (sat ? sat.map((c) => c.name).join(" v ") : "-") + ")", !!sat, await cards(o1));
    await synced(o1);
    const off = await O("POST", "/spaces/" + club + "/players/" + id(founded, "Denis") + "/update", { active: false });
    check("(a manager takes Denis off the roster)", off.status === 200, off);
    const seatOf = (await cards(o1)).findIndex((c) => c.name === "Denis") + 1;
    await winRack(o1, seatOf);
    const asked = await toast(o1, /Denis was taken off Le Bar du Coin/);
    check("C2: Denis's rack isn't sent - the board asks: “" + (asked || "") + "”", !!asked && /Play them as a guest tonight\?/.test(asked), asked);
    const g2 = await games(club);
    check("...nothing reached the Club for him", g2.length === 1, g2.length);
    await o1.evaluate(() => { const b = document.querySelector("#page-toast .page-toast-action"); if (b) b.click(); });
    await sleep(800);
    const guests = await local(o1, GUESTS);
    const denisCard = (await cards(o1)).find((c) => c.name === "Denis");
    check("...🕐 Guest tonight: he's a guest of the night (" + (denisCard ? denisCard.guest : "-") + "), never back on the roster", !!guests && guests.denis && guests.denis.removed === true && !!denisCard && /🕐/.test(denisCard.guest)
      && !(await roster(club)).find((p) => p.name === "Denis").active, { guests, denisCard });
    const box = await local(o1, OUTBOX);
    check("...his rack waits on the device", !!box && (box.games || []).filter((e) => !e.void).length === 1, box);
    await closeBanner(o1);

    // a name the roster doesn't know: Players › Add "Zoe" - a guest of the night, off the roster
    await openApp(o1, "#settings/players");
    await until(() => o1.evaluate(() => { const i = document.getElementById("new-player-name"); return i && i.getClientRects().length; }), 8000, 200);
    await o1.type("#new-player-name", "Zoe");
    await o1.evaluate(() => document.getElementById("btn-add-player").click());
    const zoe = await until(async () => { const g = await local(o1, GUESTS); return g && g.zoe && g; }, 8000, 200);
    await sleep(2500);
    check("C2: Players › Add “Zoe” - a guest of the night (🕐), not put on the roster", !!zoe && !zoe.zoe.removed && !(await roster(club)).some((p) => p.name === "Zoe"), { zoe, roster: (await roster(club)).map((p) => p.name) });

    // ---- B6 + B2: the 📇 Contact sheet - Find and the list first, no ID column; Marc-André to the Graveyard
    await openApp(o1, "#contact-sheet");
    await until(() => o1.evaluate(() => !document.getElementById("view-contact-sheet-page").classList.contains("hidden") && document.querySelectorAll("#contact-sheet-list li.contact-sheet-row").length > 2), 10000, 300);
    const layout = await o1.evaluate(() => {
      const page = document.getElementById("view-contact-sheet-page");
      const order = [...page.children].map((n) => n.id || n.className);
      const more = document.getElementById("contact-sheet-more");
      // (2026-12-15, the owner: "I need the contact sheet controls at the top of the window": the tools, then 🔎 Find and the list)
      return { findFirst: order.indexOf("contact-sheet-controls-panel") < order.indexOf("contact-sheet-find-row") && order.indexOf("contact-sheet-find-row") < order.indexOf("contact-sheet-list"),
        ids: document.querySelectorAll("#contact-sheet-list .contact-sheet-id-input").length, mergeInMore: !!(more && more.contains(document.getElementById("btn-contact-sheet-merge-selected"))),
        merge: document.getElementById("btn-contact-sheet-merge-selected").textContent.trim() };
    });
    check("B6: the tools at the top, then 🔎 Find right over the list, the bulk actions under More…, no ID column; merge says “" + layout.merge + "”", layout.findFirst && layout.ids === 0 && layout.mergeInMore && /pick 2/.test(layout.merge) && /0 selected/.test(layout.merge), layout);
    await o1.evaluate(() => { const li = [...document.querySelectorAll("#contact-sheet-list li.contact-sheet-row")].find((x) => x.dataset.name === "Bob"); li.querySelector("input[type=checkbox]").click(); });
    const merge1 = await o1.evaluate(() => document.getElementById("btn-contact-sheet-merge-selected").textContent.trim());
    check("...one ticked: “" + merge1 + "”", /1 selected/.test(merge1), merge1);
    await o1.evaluate(() => { const li = [...document.querySelectorAll("#contact-sheet-list li.contact-sheet-row")].find((x) => x.dataset.name === "Bob"); li.querySelector("input[type=checkbox]").click(); });
    // a phone typed for a roster player: to the roster
    await until(() => o1.evaluate(() => { const li = [...document.querySelectorAll("#contact-sheet-list li.contact-sheet-row")].find((x) => x.dataset.name === "Bob"); return li && li.querySelector("input[type=tel]"); }), 8000, 300);
    await sleep(1200);
    await o1.evaluate(() => {
      const li = [...document.querySelectorAll("#contact-sheet-list li.contact-sheet-row")].find((x) => x.dataset.name === "Bob");
      const tel = li.querySelector("input[type=tel]");
      tel.value = "514 555 0199";
      tel.dispatchEvent(new Event("input", { bubbles: true }));
      tel.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const phoned = await until(async () => { const p = (await roster(club)).find((x) => x.name === "Bob"); return p && p.contact && p.contact.phone && /5145550199$/.test(p.contact.phone) && p; }, 10000, 400);
    check("B6: Bob's phone typed on the sheet is on the Club's roster (" + (phoned ? phoned.contact.phone : "-") + ")", !!phoned, (await roster(club)).find((x) => x.name === "Bob"));

    await o1.evaluate(() => { const li = [...document.querySelectorAll("#contact-sheet-list li.contact-sheet-row")].find((x) => x.dataset.name === "Marc-André"); li.querySelector(".contact-sheet-remove-btn").click(); });
    const ask = await confirmText(o1);
    check("B2: 🗑️ asks by name - “" + ask + "”", /^Send Marc-André to the Graveyard\?/.test(ask) && /Le Bar du Coin/.test(ask), ask);
    await confirmOk(o1);
    const undo = await until(() => o1.evaluate(() => { const t = document.getElementById("page-toast"), b = t && t.querySelector(".page-toast-action"); return t && !t.classList.contains("hidden") && b && /Undo/.test(b.textContent) && t.textContent.trim(); }), 5000, 100);
    check("...then ↩ Undo: “" + (undo || "") + "”", !!undo && /Marc-André/.test(undo), undo);
    const offRoster = await until(async () => { const p = (await roster(club)).find((x) => x.name === "Marc-André"); return p && p.active === false && p; }, 10000, 300);
    check("...the Club has him off its roster", !!offRoster, (await roster(club)).find((x) => x.name === "Marc-André"));
    await synced(o1);

    // /manage says it
    const m1 = await device("manage");
    await seed(m1, {});
    await m1.goto(ORIGIN + "/manifest.json");
    check("(the owner on /manage)", (await login(m1, "olga.owner@example.com")) === 200);
    await m1.goto(ORIGIN + "/manage.html?club=" + club, { waitUntil: "networkidle2" });
    const manageOff = await until(() => m1.evaluate(() => {
      const row = document.querySelector('li[data-player] .row-title') && [...document.querySelectorAll("li[data-player]")].find((li) => /Marc-André/.test(li.textContent));
      return row && /Off the roster/.test(row.textContent) && row.textContent.replace(/\s+/g, " ").slice(0, 160);
    }), 20000, 400);
    check("...and /manage shows him “Off the roster”", !!manageOff, manageOff);
    const rating = await m1.evaluate(() => { const li = [...document.querySelectorAll("li[data-player]")].find((x) => /Big Ed/.test(x.textContent)); return li ? li.textContent.replace(/\s+/g, " ") : null; });
    check("B4: /manage's roster: the Club's rating, All Clubs labelled - “" + (rating || "").slice(0, 120) + "”", !!rating && /Rating here \d+/.test(rating) && /All Clubs: \d+/.test(rating), rating);
    const tab = await m1.evaluate(() => { const t = document.getElementById("allGraveTab"); return t ? t.textContent.trim() : null; });
    check("B2.5: /manage's Club tab is “🪦 Deleted Clubs”", tab === "🪦 Deleted Clubs", tab);

    // put back there; Bob taken off there - the board follows at its next start
    const back = await O("POST", "/spaces/" + club + "/players/" + id(founded, "Marc-André") + "/update", { active: true });
    const bobOff = await O("POST", "/spaces/" + club + "/players/" + id(founded, "Bob") + "/update", { active: false });
    check("(on /manage: Marc-André put back, Bob taken off)", back.status === 200 && bobOff.status === 200, [back, bobOff]);
    // ...and a game the owner takes back in the Club, with a reason
    const voided = await O("POST", "/spaces/" + club + "/games/" + g1[0].id + "/void", { reason: "Wrong rack" });
    check("(the owner takes back Big Ed's rack in the Club: “Wrong rack”)", voided.status === 200, voided);
    await openApp(o1, "");
    const followed2 = await until(async () => {
      const st = await local(o1, STATE), grave = await local(o1, GRAVE) || {};
      const marc = st && st.players.find((p) => p.name === "Marc-André");
      return marc && marc.playing === false && grave.Bob && !st.players.some((p) => p.name === "Bob") && { marc, grave };
    }, 15000, 300);
    check("B2: put back on /manage - the board has Marc-André back as Standby; Bob taken off there - in the board's Graveyard", !!followed2, { st: (await local(o1, STATE) || {}).players, grave: await local(o1, GRAVE) });
    const hist = await until(async () => { const st = await local(o1, STATE); return st && !(st.gameHistory || []).some((g) => g.ts === g1[0].ts) && st; }, 15000, 300);
    check("B4.3: the game the Club took back has left the board's history", !!hist, ((await local(o1, STATE)) || {}).gameHistory);

    // ---- X2: a Club whose code joins wait for a manager
    const code = (await O("GET", "/spaces/" + club)).body.space.inviteCode;
    const appr = await O("POST", "/spaces/" + club + "/join-approval", { on: true });
    check("(the owner: new members by code need approval)", appr.status === 200, appr);
    const j1 = await device("joiner");
    await seed(j1, {});
    await openApp(j1, "");
    check("(Jules signs in)", (await login(j1, "jules.joiner@example.com")) === 200);
    await openApp(j1, "#settings/online");
    await j1.evaluate(() => { const b = document.getElementById("cloud-where-online"); if (b) b.click(); });
    await until(() => j1.evaluate(() => !!document.getElementById("cloud-join-code")), 10000, 200);
    await j1.type("#cloud-join-code", code);
    await j1.evaluate(() => document.getElementById("btn-cloud-join").click());
    const waiting = await toast(j1, /waiting for a manager/);
    check("X2: Join with the code - “" + (waiting || "") + "”", !!waiting && /Your request to join is waiting for a manager/.test(waiting), waiting);
    void J;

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
