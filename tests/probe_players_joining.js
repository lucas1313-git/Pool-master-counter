// 🎱 Players and joining (2026-12-09, the signed-in night test, the owner's E1-E8) against the REAL accounts backend
// (its Node server, started here: a SQLite file in a temp folder, development mode, CLUB_CREATION=anyone,
// NEW_CLUB_RATINGS=counted, the dev outbox; port 6010 or PJ_PORT - this probe's ports 6000-6019, never 4173/4174):
// - ✉️ the invitation emails: the Club's number, the role in our words, "The owner of Club № …", what to do (a player:
//   in at sign-in; a game starter: Accept), "Hello Zoe Watcher," for an address with an account - never the Club's name;
// - /manage: an invitation waiting hides "You're not in any Club yet"; 🎉 "You joined Le Bar du Coin as a player" once;
//   a player's Club page: no storage line, "…not on this Club's player list - ask a manager…", Ask to be a 🎱 game
//   starter / a manager, Leave says the games stay; asked: "⏳ Your request to be a 🎱 game starter is waiting" after a
//   reload, Take back…; the owner sees "Wants to be a 🎱 game starter" and approves it; an address the owner typed shows
//   in full under "Invitations waiting";
// - the super manager before the one reset: the setup notice on /manage and /account, the address already in
//   forgot-password; after it, 👥 Every player as a table (Rating, Added by), its "No contact" filter, a sort;
// - the board on Zoe's empty phone: it follows the new Club by itself; view only - "👀 You can follow this Club; its
//   managers and game starters score.", "Waiting for a manager or 🎱 game starter to start a game", the 🎉 card, no
//   🌙 End night, no ⏹ / 🌙 in ☰, ▶️ New game explains first (Ask to be a game starter / Play on this phone only);
//   🏆 a race won on the Club's board comes in: "🎉 You won! 🏆 Zoe won the race to 3 - 3–1"; a rack: "Ana +1"; the
//   Leaderboard's "Not ranked yet" with games to go; 🚪 Sign out: back to its own scoreboard, 🔑 Sign in in the corner.
// No page errors.
// usage: node tests/probe_players_joining.js   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.PJ_PORT) || 6010;
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-joining-"));
const PASSWORD = "a long pass phrase 4 joining";
const BOSS = "boss.pj@example.com";
const CLUB = "Le Bar du Coin";
const STATE = "poolMasterCounter.state.v2";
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
async function outbox(email) {
  return (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages;
}
async function mail(email, kind) {
  for (let i = 0; i < 50; i++) {
    const m = (await outbox(email)).filter((x) => x.kind === kind).pop();
    if (m) return m;
    await sleep(100);
  }
  return null;
}
async function signUpConfirmed(name, email) {
  const c = client();
  const s = await c("POST", "/signup", { name, email, phone: "+1 555 010 0000", password: PASSWORD });
  if (s.status !== 201) throw new Error("sign-up " + email + ": " + JSON.stringify(s));
  const m = await mail(email, "verify-email");
  const v = await c("POST", "/email/verify", { token: new URL(m.link).searchParams.get("token") });
  if (v.status !== 200) throw new Error("verify " + email + ": " + JSON.stringify(v));
  const l = await c("POST", "/login", { email, password: PASSWORD });
  if (l.status !== 200) throw new Error("login " + email + ": " + JSON.stringify(l));
  return c;
}

(async () => {
  let browser = null;
  const errors = [], contexts = [];
  try {
    if (!(await portFree(PORT))) throw new Error("port " + PORT + " is busy - set PJ_PORT to another in 6000-6019");
    await startBackend();
    const olive = await signUpConfirmed("Olive Owner", "olive.pj@example.com");
    const zoe = await signUpConfirmed("Zoe Watcher", "zoe.pj@example.com");
    const fran = await signUpConfirmed("Fran Fresh", "fran.pj@example.com");
    const boss = await signUpConfirmed("The Boss", BOSS);
    const idOf = async (c) => (await c("GET", "/me")).body.user.id;
    const zoeId = await idOf(zoe);
    const club = (await olive("POST", "/spaces", { name: CLUB })).body.space;
    const S = "/spaces/" + club.id;

    // ---- ✉️ the invitations' emails (E4.1) ----
    await olive("POST", S + "/invites", { email: "zoe.pj@example.com" });
    await olive("POST", S + "/invites", { email: "fran.pj@example.com", role: "starter" });
    const toZoe = await mail("zoe.pj@example.com", "space-invite"), toFran = await mail("fran.pj@example.com", "space-invite");
    check("✉️ a player's invitation: “Hello Zoe Watcher,”, “The owner of Club № C-000001…”, “as a player”, “you're in as soon as you sign in” - never the Club's name",
      !!toZoe && /^Hello Zoe Watcher,/.test(toZoe.text) && /The owner of Club № C-000001/.test(toZoe.text) && /as a player/.test(toZoe.text) && /you're in as soon as you sign in/.test(toZoe.text) && !toZoe.text.includes(CLUB) && /C-000001/.test(toZoe.subject), toZoe && toZoe.text);
    check("...a game starter's: “as a 🎱 game starter: you'll start and score its games”, press Accept on Manage Clubs",
      !!toFran && /as a 🎱 game starter: you'll start and score its games/.test(toFran.text) && /press Accept under "Invitations for you" on Manage Clubs/.test(toFran.text) && !toFran.text.includes(CLUB), toFran && toFran.text);

    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    async function newPage(name, c, width) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      if (width) await pg.setViewport({ width, height: 844 });
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(name + ": console " + m.text()); });
      pg.on("dialog", (d) => { errors.push(name + ": a dialog " + d.message()); d.dismiss().catch(() => {}); });
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url();
        if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
        r.continue();
      });
      if (c) await pg.setCookie({ name: "pmc_session", value: c.sid(), url: ORIGIN });
      return pg;
    }
    async function manage(pg) {
      await pg.goto(ORIGIN + "/manage", { waitUntil: "networkidle2" });
      await until(() => pg.evaluate(() => document.getElementById("loading").hidden));
      await sleep(300);
    }
    async function openClub(pg) {
      await pg.evaluate((name) => [...document.querySelectorAll("#spaceList button.open-row")].find((x) => x.textContent.includes(name)).click(), CLUB);
      await until(() => pg.evaluate(() => !document.getElementById("spaceView").hidden && !document.querySelector("#spaceCard [data-block=you]").hidden));
      await sleep(400);
    }
    const youBlock = (pg) => pg.evaluate(() => {
      const b = document.querySelector("#spaceCard [data-block=you]");
      return { text: b.textContent, buttons: [...b.querySelectorAll("button")].map((x) => x.textContent), serialUse: (document.querySelector("#spaceCard .serial-use") || {}).textContent || "" };
    });

    // ---- /manage: an invitation waiting, no "not in any Club" (E7) ----
    const fp = await newPage("fran", fran);
    await manage(fp);
    const fs1 = await fp.evaluate(() => ({ invites: !document.getElementById("invitesCard").hidden, empty: (document.querySelector("#spaceList .empty") || {}).textContent || "" }));
    check("🆕 Fran's /manage: her invitation listed, no “You're not in any Club yet” above it", fs1.invites && !/not in any Club yet/.test(fs1.empty), fs1);

    // ---- /manage: Zoe joined by her invitation - the 🎉 card once (E4.2) ----
    const zp = await newPage("zoe-manage", zoe);
    await manage(zp);
    const card = await zp.evaluate(() => { const c = document.getElementById("joinedCard"); return !c.hidden && { text: c.textContent, buttons: [...c.querySelectorAll("button")].map((b) => b.textContent) }; });
    check("🎉 Zoe's /manage: “🎉 You joined Le Bar du Coin as a player” - 🏛 Follow its board, 🏆 Leaderboard, OK",
      !!card && /🎉 You joined Le Bar du Coin as a player/.test(card.text) && card.buttons.join() === "🏛 Follow its board,🏆 Leaderboard,OK", card);
    await manage(zp);
    check("...once: not again after a reload", await zp.evaluate(() => document.getElementById("joinedCard").hidden));

    // ---- a player's Club page (E5.1, E6.1, E6.2, E7) ----
    await openClub(zp);
    let yb = await youBlock(zp);
    check("👤 a player's Club page: no storage line, “…not on this Club's player list - ask a manager…”, Ask to be a 🎱 game starter / a manager, Leave",
      yb.serialUse === "" && /not on this Club's player list - ask a manager/.test(yb.text) && yb.buttons.join() === "Ask to be a 🎱 game starter,Ask to be a manager,Leave this Club…", yb);
    const leaveWords = await zp.evaluate(() => {
      [...document.querySelectorAll("#spaceCard [data-block=you] button")].find((b) => /Leave this Club/.test(b.textContent)).click();
      const f = document.querySelector("#spaceCard form.confirm");
      const t = f ? f.textContent : "";
      if (f) [...f.querySelectorAll("button")].find((b) => b.type !== "submit").click();
      return t;
    });
    check("...Leave this Club… says “Your games there stay in its history and in your rating; you'll stop seeing its board.”", /Your games there stay in its history and in your rating; you'll stop seeing its board\./.test(leaveWords), leaveWords);
    await zp.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=you] button")].find((b) => /game starter/.test(b.textContent)).click());
    const asked = await until(() => zp.evaluate(() => { const t = document.querySelector("#spaceCard [data-block=you] .status").textContent; return /waiting for the owner or a manager/.test(t) && t; }), 8000);
    check("...🎱 Ask to be a game starter: “Your request is waiting for the owner or a manager.”", !!asked, asked);
    await manage(zp);
    await openClub(zp);
    yb = await youBlock(zp);
    check("...after a reload: “⏳ Your request to be a 🎱 game starter is waiting…”, Take back…; no second Ask to be a game starter",
      /⏳ Your request to be a 🎱 game starter is waiting/.test(yb.text) && yb.buttons.join() === "Take back…,Ask to be a manager,Leave this Club…", yb);

    // ---- the owner: the request, the address she typed (E5.1, E4.3) ----
    const op = await newPage("olive", olive);
    await manage(op);
    await openClub(op);
    const req = await op.evaluate(() => {
      const li = [...document.querySelectorAll("#spaceCard [data-block=requests] li")].find((x) => /Zoe Watcher/.test(x.textContent));
      return li && { text: li.textContent, buttons: [...li.querySelectorAll("button")].map((b) => b.textContent) };
    });
    check("🛠 the owner: “Zoe Watcher - Wants to be a 🎱 game starter” - Approve / Deny…", !!req && /Wants to be a 🎱 game starter/.test(req.text) && req.buttons.join() === "Approve,Deny…", req);
    await op.evaluate(() => {
      const box = document.querySelector("#spaceCard [data-block=invite] input[type=email]");
      box.value = "kayla.pj+test2@example.com";
      box.form.querySelector("button[type=submit]").click();
    });
    const typed = await until(() => op.evaluate(() => [...document.querySelectorAll("#spaceCard [data-block=invite] li .row-title")].map((t) => t.textContent).find((t) => t === "kayla.pj+test2@example.com")), 8000);
    check("✉️ “Invitations waiting”: the address she typed, in full (her device's own memory)", !!typed, typed);
    await op.evaluate(() => [...[...document.querySelectorAll("#spaceCard [data-block=requests] li")].find((x) => /Zoe Watcher/.test(x.textContent)).querySelectorAll("button")].find((b) => b.textContent === "Approve").click());
    const approved = await until(async () => (await zoe("GET", S)).body.space.role === "starter", 8000);
    check("...Approve: Zoe is a 🎱 game starter", !!approved);
    const starterAsk = await zoe("POST", S + "/request-manager", {});
    check("🎱 a game starter asks to be a manager: 202 (no more “You already manage this Club”)", starterAsk.status === 202 && starterAsk.body.request.kind === "manager", starterAsk);
    await zoe("POST", "/spaces/requests/" + starterAsk.body.request.id + "/cancel", {});
    await olive("POST", S + "/members/" + zoeId + "/role", { role: "player" });

    // ---- the super manager before the one reset (E8.1), then 👥 Every player (E8.2) ----
    const bp = await newPage("boss", boss);
    await manage(bp);
    check("🛡 the super manager before the one reset: /manage says how - “…choose a new password once…”, Forgot your password?",
      await bp.evaluate(() => { const n = document.getElementById("setupNotice"); return !n.hidden && /choose a new password once/.test(n.textContent) && /signed in with your new password/.test(n.textContent) && !!n.querySelector("a[href*=forgot]"); }));
    await bp.goto(ORIGIN + "/account", { waitUntil: "networkidle2" });
    check("...and /account", !!(await until(() => bp.evaluate(() => !document.getElementById("setupNotice").hidden), 6000)));
    await bp.goto(ORIGIN + "/forgot-password", { waitUntil: "networkidle2" });
    check("...forgot-password: the address already typed", (await until(() => bp.evaluate(() => document.getElementById("email").value), 6000)) === BOSS);
    await boss("POST", "/password/forgot", { email: BOSS });
    const reset = await mail(BOSS, "reset-password");
    await boss("POST", "/password/reset", { token: new URL(reset.link).searchParams.get("token"), password: PASSWORD + " 2" });
    await bp.setCookie({ name: "pmc_session", value: boss.sid(), url: ORIGIN });
    const ana = (await olive("POST", S + "/players", { name: "Ana", email: "ana.pj@example.com" })).body.player.playerId;
    const bo = (await olive("POST", S + "/players", { name: "Bo" })).body.player.playerId;
    const kayla = (await olive("POST", S + "/players", { name: "Kayla" })).body.player.playerId;
    await olive("POST", S + "/players", { name: "Zoe" });
    await manage(bp);
    await bp.evaluate(() => document.getElementById("allPlayersTab").click());
    const table = await until(() => bp.evaluate(() => {
      const t = document.querySelector("#allTableWrap table.all-players");
      return t && t.querySelectorAll("tbody tr").length >= 4 && { heads: [...t.querySelectorAll("thead th")].map((h) => h.textContent.trim()).filter(Boolean), rows: [...t.querySelectorAll("tbody tr")].map((r) => r.textContent) };
    }), 10000);
    check("👥 Every player: one table - Name, Rating, Games, Clubs, Account, Contact, Added by; “Olive Owner” added them",
      !!table && table.heads.filter((h) => h !== "Pick").join("|").replace(/ [▲▼]/g, "") === "Name|Rating|Games|Clubs|Account|Contact|Added by" && table.rows.some((r) => /Ana/.test(r) && /Olive Owner/.test(r)), table);
    await bp.evaluate(() => { const b = document.getElementById("allNoContact"); b.checked = true; b.dispatchEvent(new Event("change")); });
    const noContact = await until(() => bp.evaluate(() => {
      const names = [...document.querySelectorAll("#allTableWrap tbody tr .all-name")].map((x) => x.textContent);
      return names.length && !names.includes("Ana") && names;
    }), 8000);
    check("...“No contact”: Ana (an email) gone, Bo there", !!noContact && noContact.includes("Bo"), noContact);
    await bp.evaluate(() => [...document.querySelectorAll("#allTableWrap thead button.all-sort")].find((b) => /Rating/.test(b.textContent)).click());
    check("...a heading sorts: Rating", await bp.evaluate(() => [...document.querySelectorAll("#allTableWrap thead th")].some((th) => /Rating/.test(th.textContent) && th.getAttribute("aria-sort") !== "none")));

    // ---- the board on Zoe's empty phone (E4.2, E1, E5.3) ----
    await olive("POST", S + "/members/" + zoeId + "/player", { playerName: "Zoe" });
    for (let i = 0; i < 10; i++) await olive("POST", S + "/games", { gameType: "8ball", unit: "rack", target: 1, ts: new Date(Date.now() - (12 - i) * 1000).toISOString(), winners: [ana], losers: [bo] });
    await olive("POST", S + "/games", { gameType: "8ball", unit: "rack", target: 1, ts: new Date(Date.now() - 1000).toISOString(), winners: [kayla], losers: [bo] });
    const zb = await newPage("zoe-board", zoe, 390);
    await zb.goto(ORIGIN + "/manifest.json");
    await zb.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.homeScreenTipSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full" }));
      localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
    });
    await zb.goto(ORIGIN + "/index.html", { waitUntil: "networkidle2" });
    const following = await until(() => zb.evaluate(() => window.PMCCloud && window.PMCCloud.isOnline() && window.PMCCloud.status().phase !== "downloading" && window.PMCCloud.status()), 30000, 400);
    check("📱 Zoe's empty phone follows the Club she just joined by itself, view only", !!following && following.space.name === CLUB && following.readOnly === true, following);
    await until(() => zb.evaluate(() => document.body.classList.contains("cloud-view-only") && !!document.getElementById("cloud-view-only-line") && !document.getElementById("cloud-view-only-line").classList.contains("hidden")), 15000);
    await sleep(800);
    const look = await zb.evaluate(() => {
      const shown = (el) => !!el && getComputedStyle(el).display !== "none" && !el.closest(".hidden");
      const c = document.getElementById("club-joined-card");
      return {
        line: document.getElementById("cloud-view-only-line").textContent,
        empty: (document.querySelector(".cloud-waiting-hint") || {}).textContent || "",
        card: c ? { text: c.textContent, buttons: [...c.querySelectorAll("button")].map((b) => b.textContent) } : null,
        endNight: shown(document.getElementById("btn-board-end-night")),
        newGame: shown(document.getElementById("btn-board-new-game")),
        wide: document.documentElement.scrollWidth <= window.innerWidth + 1
      };
    });
    check("👀 “👀 You can follow this Club; its managers and game starters score.”", look.line === "👀 You can follow this Club; its managers and game starters score.", look);
    check("...the empty board: “Waiting for a manager or 🎱 game starter to start a game”", look.empty === "Waiting for a manager or 🎱 game starter to start a game", look);
    check("...🎉 “You joined Le Bar du Coin as a player” after the switch - 🏆 Leaderboard (already following), ✕", !!look.card && /You joined Le Bar du Coin/.test(look.card.text) && look.card.buttons.join() === "🏆 Leaderboard,✕", look.card);
    check("...no 🌙 End night on the top bar; no sideways scroll at 390px", !look.endNight && look.wide, look);
    await zb.evaluate(() => document.getElementById("btn-board-menu").click());
    await sleep(300);
    const menu = await zb.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].filter((b) => getComputedStyle(b.closest("li")).display !== "none").map((b) => b.dataset.menuKey));
    check("...☰ Menu: ▶️ New game, no ⏹ Stop the race / ✏️ Fix a score / 🌙 End night", menu.includes("menu.newGame") && !menu.includes("menu.endNight") && !menu.includes("menu.stopRace") && !menu.includes("menu.fixScore"), menu);
    await zb.evaluate(() => document.getElementById("btn-board-menu-close").click());
    await zb.evaluate(() => document.getElementById("btn-board-new-game").click());
    const explain = await until(() => zb.evaluate(() => { const o = document.getElementById("tournament-chooser-overlay"); return o && { text: o.textContent, buttons: [...o.querySelectorAll("button")].map((b) => b.textContent) }; }), 5000);
    check("...▶️ New game explains first: “Only managers and game starters score here.” - 🎱 Ask to be a game starter, 📱 Play on this phone only",
      !!explain && /Only managers and game starters score here\./.test(explain.text) && explain.buttons.includes("🎱 Ask to be a game starter") && explain.buttons.includes("📱 Play on this phone only"), explain);
    await zb.evaluate(() => { const o = document.getElementById("tournament-chooser-overlay"); if (o) o.remove(); });

    // ---- 🏆 a race won on the Club's board, a rack (E2) ----
    const changes = (await olive("GET", S + "/docs/changes?since=0")).body.docs || [];
    let version = ((changes.find((d) => d.key === STATE)) || {}).version || 0;
    const board = (extra) => JSON.stringify(Object.assign({
      players: [{ id: "p1", name: "Zoe", playing: true, balls: 0 }, { id: "p2", name: "Ana", playing: true, balls: 0 }],
      playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 3, rotation: { enabled: false, order: [], every: 1 }
    }, extra));
    const write = async (value) => {
      const r = await olive("POST", S + "/docs/write", { ops: [{ key: STATE, baseVersion: version, value }] });
      if (r.status === 200 && r.body.docs && r.body.docs[0]) version = r.body.docs[0].version;
      return r;
    };
    const w1 = await write(board({ lastRaceWon: { id: "race-zoe-1", names: "Zoe", winnerNames: ["Zoe"], target: 3, score: "3–1", at: Date.now() } }));
    await zb.evaluate(() => window.dispatchEvent(new Event("focus")));
    const raceSaid = await until(() => zb.evaluate(() => { const t = document.body.innerText; return /won the race to 3/.test(t) && t; }), 25000, 500);
    check("🏆 a race won on the Club's board: on Zoe's phone too - “🎉 You won! 🏆 Zoe won the race to 3 - 3–1”",
      w1.status === 200 && !!raceSaid && /🎉 You won! 🏆 Zoe won the race to 3 - 3–1/.test(raceSaid), { w1: w1.status, raceSaid: raceSaid && raceSaid.slice(0, 400) });
    const w2 = await write(board({ lastRaceWon: { id: "race-zoe-1", names: "Zoe", winnerNames: ["Zoe"], target: 3, score: "3–1", at: Date.now() },
      gameHistory: [{ ts: new Date().toISOString(), winnerNames: ["Ana"], opponentNames: ["Zoe"], gameLabel: "8-Ball", unit: "rack", target: 1 }] }));
    await zb.evaluate(() => window.dispatchEvent(new Event("focus")));
    const rack = await until(() => zb.evaluate(() => { const t = document.body.innerText; return /Ana \+1/.test(t); }), 25000, 500);
    check("...a rack won there: “Ana +1”", w2.status === 200 && !!rack, w2.status);
    // (the Players sheet reads on a player's phone: names, a plain "Playing" - no buttons, no Add - E1)
    await zb.evaluate(() => document.getElementById("btn-board-players").click());
    await sleep(400);
    const sheet = await zb.evaluate(() => {
      const shown = (el) => !!el && getComputedStyle(el).display !== "none";
      return [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].map((li) => ({
        name: li.querySelector(".players-sheet-name").firstChild.textContent,
        buttons: [...li.querySelectorAll("button")].filter(shown).length,
        playing: shown(li.querySelector(".cloud-view-show"))
      })).concat([{ add: shown(document.getElementById("players-sheet-add-form")), modes: shown(document.querySelector(".players-sheet-modes")) }]);
    });
    const rows = sheet.slice(0, -1), extra = sheet[sheet.length - 1];
    check("👥 the Players sheet reads: Zoe and Ana “Playing”, no buttons, no Add, no modes", rows.length === 2 && rows.every((r) => r.buttons === 0 && r.playing) && !extra.add && !extra.modes, sheet);
    await zb.evaluate(() => document.getElementById("btn-players-sheet-done").click());
    await sleep(300);

    // ---- the Leaderboard: "Not ranked yet" (E3) ----
    await zb.evaluate(() => { location.hash = "leaderboard"; });
    const nr = await until(() => zb.evaluate(() => {
      const b = document.getElementById("leaderboard-not-ranked");
      return b && !b.classList.contains("hidden") && { title: document.getElementById("leaderboard-not-ranked-title").textContent, items: [...b.querySelectorAll("li")].map((li) => li.textContent), ranked: [...document.querySelectorAll("#leaderboard-list > li")].length };
    }), 20000, 500);
    check("🔟 the Club's Leaderboard: Ana ranked, and under it “Not ranked yet - N games needed” - “Kayla · 1 game · 1 win · N to go”",
      !!nr && /^Not ranked yet - \d+ games needed$/.test(nr.title) && nr.items.some((t) => /^Kayla · 1 game · 1 win · \d+ to go$/.test(t)) && nr.ranked >= 1, nr);
    const phoneBar = await zb.evaluate(() => ({ bar: getComputedStyle(document.getElementById("leaderboard-phone-bar")).display, banner: getComputedStyle(document.getElementById("leaderboard-banner")).display }));
    check("...📱 at 390px: the compact header (two selects, ⓘ), no banner", phoneBar.bar !== "none" && phoneBar.banner === "none", phoneBar);
    await zb.evaluate(() => { history.back(); });
    await sleep(600);

    // ---- 🚪 Sign out on a player's phone (E6.3) ----
    await zb.evaluate(() => { location.hash = ""; });
    await sleep(400);
    await zb.evaluate(() => document.getElementById("btn-board-account").click());
    await sleep(300);
    await zb.evaluate(() => document.getElementById("account-menu-signout").click());
    await until(() => zb.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden"); }), 5000);
    await zb.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
    const out = await until(() => zb.evaluate(() => {
      const t = document.body.innerText;
      return /Signed out - this phone is back on its own scoreboard/.test(t) && { online: window.PMCCloud.isOnline(), viewOnly: document.body.classList.contains("cloud-view-only"), signin: !document.getElementById("board-signin").classList.contains("hidden"), menu: !document.getElementById("account-menu").classList.contains("hidden") };
    }), 10000);
    check("🚪 Sign out: “Signed out - this phone is back on its own scoreboard” - its own storage, 🔑 Sign in in the corner, no 👤 menu",
      !!out && !out.online && !out.viewOnly && out.signin && !out.menu, out);

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.log("FAIL probe crashed: " + (e && e.stack || e));
    fails++;
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    await stopBackend();
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {}
    console.log(fails ? fails + " FAILED" : "all passed");
    process.exit(fails ? 1 : 0);
  }
})();
