// 📲 Host a game (2026-12-29, the owner: "I want to be able to let other logged in people from my club to be hosted by my
// main app in the website, so people could ask permission to join my session from their own computer in the website ...
// when i clik host a game in the website, it should give me a scannable starting point for anyone wanting to join the
// game in the website"; asked what someone let in gets: "another table"). Against the REAL accounts backend (its Node
// server, started here; port 5960 or HOST_GAME_PORT, this probe's ports 5960-5979, never 4173/4174):
// - Olga (the owner) makes the Club "Host Bar" and scores a rack (Table 1); ☰ Menu has 📲 Host a game; on 🎯 Multi
//   Tables, 📲 Host a game shows a QR code drawn in the page (dark pixels on the canvas) and the link
//   <page>#host=<club>.<invite code> - the Club's code, with no dashes, in the #fragment;
// - Kim (an account, not a member) opens the link signed out: sent to /signin?next=/index.html (no code in the address),
//   back after signing in: she joins the Club with the code, her device switches to it, her request to be a 🎱 game
//   starter is filed, and her board says ⏳ waiting for the host;
// - Olga's board shows "🙋 Kim Joiner asks to run a table — ✅ Let in · ✖ Not now" within the 15 s beat; ✅ Let in: Kim
//   is a game starter in the Club;
// - Kim's board says ✅ within the 15 s beat; 🎱 Start your table opens Table 2, she seats Cy and Di and scores a rack
//   (recorded in the Club on Table 2); Olga's 🎯 Multi Tables lists Table 2;
// - Pat (another account) opens the link: Olga says ✖ Not now; Pat's board says so;
// - Gus, a game starter already, opens the link: "You can already start a table";
// - Zed, signed in but not in the Club, opens a link with a wrong code: "This link isn't valid any more";
// - no page errors.
// usage: node tests/probe_host_game.js   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const net = require("net");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.HOST_GAME_PORT) || 5960; // (this probe's port, in 5960-5979)
if (PORT === 4173 || PORT === 4174) throw new Error("4173/4174 are the owner's Mac app - pick another port");
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-host-game-"));
const PASSWORD = "a long pass phrase 4 the tables";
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
    await signUpConfirmed("kim.joiner@example.com", "Kim Joiner");
    await signUpConfirmed("pat.asker@example.com", "Pat Asker");
    const G = await signUpConfirmed("gus.starter@example.com", "Gus Starter");
    async function device(name) {
      const ctx = await browser.createBrowserContext();
      contexts.push(ctx);
      const pg = await ctx.newPage();
      pg.on("pageerror", (e) => errors.push(name + ": " + e.message));
      pg.on("dialog", (d) => d.dismiss().catch(() => {}));
      await pg.evaluateOnNewDocument(() => {
        window.__toasts = [];
        document.addEventListener("DOMContentLoaded", () => {
          const t = document.getElementById("page-toast");
          if (t) new MutationObserver(() => { const s = t.textContent.trim(); if (s && window.__toasts[window.__toasts.length - 1] !== s) window.__toasts.push(s); }).observe(t, { childList: true, subtree: true, characterData: true });
        });
      });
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
      await pg.evaluate((items) => { localStorage.clear(); sessionStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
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
    const toasts = (pg) => pg.evaluate(() => window.__toasts.slice());
    const toastLike = (pg, re) => until(async () => (await toasts(pg)).find((t) => re.test(t)), 15000, 200);
    const shown = (pg, id) => pg.evaluate((id) => { const b = document.getElementById(id); return b && !b.classList.contains("hidden") ? b.textContent.trim() : ""; }, id);
    const chip = (pg) => shown(pg, "board-table-chip");
    const joinBanner = (pg) => shown(pg, "host-join-banner");
    const hostBanner = (pg) => shown(pg, "host-banner");
    const viewOnly = (pg) => pg.evaluate(() => document.body.classList.contains("cloud-view-only"));
    const sheetSeat = async (pg, name) => {
      await pg.evaluate(() => { const o = document.getElementById("players-sheet-overlay"); if (o.classList.contains("hidden")) document.getElementById("btn-board-players").click(); });
      await until(() => pg.evaluate(() => !!document.querySelector("#players-sheet-overlay .players-sheet-row")), 5000, 100);
      await pg.evaluate((name) => {
        const row = [...document.querySelectorAll("#players-sheet-overlay .players-sheet-row")].find((li) => { const n = li.querySelector(".players-sheet-name"); return n && n.textContent.trim().indexOf(name) === 0; });
        if (!row) throw new Error("no row for " + name + " in: " + document.getElementById("players-sheet-overlay").textContent.slice(0, 300));
        row.querySelector(".btn-playing").click();
      }, name);
      await sleep(300);
    };
    const closeSheet = (pg) => pg.evaluate(() => { const c = document.querySelector("#players-sheet-overlay .board-sheet-close, #btn-players-sheet-close"); if (c) c.click(); else document.getElementById("players-sheet-overlay").classList.add("hidden"); });

    // ---- Olga makes the Club and scores a rack ----
    const o1 = await device("Olga");
    const players = [{ id: "ann", name: "Ann", playing: true, balls: 0 }, { id: "bo", name: "Bo", playing: true, balls: 0 }, { id: "cy", name: "Cy", playing: false, balls: 0 }, { id: "di", name: "Di", playing: false, balls: 0 }];
    await seed(o1, { [STATE]: JSON.stringify({ players, playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 } }) });
    await openApp(o1, "");
    check("(Olga signs in)", (await login(o1, "olga.owner@example.com")) === 200);
    await openApp(o1, "#settings/online");
    await o1.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => o1.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await o1.type("#cloud-new-name", "Host Bar");
    await o1.click("#btn-cloud-create");
    await confirmOk(o1);
    const up = await synced(o1);
    check("(\"Host Bar\" made from Olga's device, synced)", !!up && up.space && up.space.name === "Host Bar", up);
    const club = up.space.id;
    const view = (await O("GET", "/spaces/" + club)).body.space;
    const code = String(view.inviteCode || "").replace(/-/g, "");
    await openApp(o1, "");
    await synced(o1);
    await winRack(o1, 1);
    const t1 = await until(async () => { const t = await tables(club); return t.length === 1 && t[0]; }, 10000, 200);
    check("Olga's rack opens Table 1", !!t1 && t1.number === 1, t1);

    // ☰ Menu has 📲 Host a game
    await o1.evaluate(() => document.getElementById("btn-board-menu").click());
    await sleep(400);
    const menuHas = await o1.evaluate(() => /Host a game/.test(document.getElementById("board-menu-list").textContent));
    check("☰ Menu offers 📲 Host a game to the Club's owner", menuHas);
    await o1.keyboard.press("Escape");
    await sleep(300);

    // 🎯 Multi Tables › 📲 Host a game: the QR and the link
    await o1.evaluate(() => document.getElementById("btn-open-group-session").click());
    await sleep(600);
    const sectionShown = await o1.evaluate(() => !document.getElementById("host-game-section").classList.contains("hidden"));
    const lanHidden = await o1.evaluate(() => getComputedStyle(document.getElementById("btn-group-session-host")).display === "none");
    check("the Multi Tables page shows the 📲 Host a game section (the Wi-Fi host button stands aside)", sectionShown && lanHidden, { sectionShown, lanHidden });
    await o1.evaluate(() => document.getElementById("btn-host-game-start").click());
    const link = await until(() => o1.evaluate(() => { const p = document.getElementById("host-game-link"); return p && !document.getElementById("host-game-panel").classList.contains("hidden") ? p.textContent : ""; }), 10000, 200);
    const linkRe = new RegExp("^" + ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "/index\\.html#host=" + club.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\.([A-Z0-9]{20})$");
    const m = linkRe.exec(link || "");
    check("the link is <page>#host=<club>.<invite code> - the Club's code, no dashes, in the #fragment", !!m && m[1] === code, { link, code });
    const qr = await o1.evaluate(() => {
      const c = document.getElementById("host-game-qr"), ctx = c.getContext("2d"), d = ctx.getImageData(0, 0, c.width, c.height).data;
      let dark = 0, light = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i] < 128) dark++; else light++; }
      return { w: c.width, h: c.height, dark, light, hidden: c.classList.contains("hidden") };
    });
    check("the QR code is drawn on the canvas in the page (" + qr.w + "px, " + qr.dark + " dark pixels), no QR service", !qr.hidden && qr.w >= 500 && qr.dark > 20000 && qr.light > qr.dark, qr);
    const hostingToast = await toastLike(o1, /Hosting: people from Host Bar/);
    check("...“" + (hostingToast || "") + "”", !!hostingToast);
    const noReq = await o1.evaluate(() => document.getElementById("host-game-requests").textContent);
    check("nobody asking yet: “" + noReq.trim() + "”", /Nobody is asking/.test(noReq));
    await o1.evaluate(() => document.getElementById("btn-group-session-back").click());
    await sleep(500);

    // ---- Kim opens the link signed out ----
    const k1 = await device("Kim");
    await seed(k1, {});
    await k1.goto(ORIGIN + "/index.html#host=" + club + "." + code, { waitUntil: "networkidle2" }).catch(() => {});
    const atSignin = await until(() => k1.evaluate(() => /\/signin\?next=/.test(location.href) ? location.href : ""), 15000, 200);
    check("signed out, the link sends Kim to sign in: " + atSignin, /\/signin\?next=%2Findex\.html$/.test(atSignin || "") && !/host=/.test(atSignin || ""), atSignin);
    const kept = await k1.evaluate(() => sessionStorage.getItem("pmcHost.join"));
    check("...the link's Club and code wait in this tab (sessionStorage), not in the address", !!kept && JSON.parse(kept).code === code && JSON.parse(kept).stage === "signin");
    check("(Kim signs in)", (await login(k1, "kim.joiner@example.com")) === 200);
    // (back to the scoreboard, as the sign-in page's ?next= brings her)
    await k1.goto(ORIGIN + "/index.html", { waitUntil: "networkidle2" });
    await booted(k1).catch(() => {});
    // (the join, the switch to the Club, the reload, the request: the board says ⏳)
    const waiting = await until(async () => { const b = await joinBanner(k1); return /waiting for the host/.test(b) ? b : ""; }, 40000, 500);
    check("Kim: in the Club with the code, her device switched to it, the request filed - “" + (waiting || "") + "”", /You asked to run a table at Host Bar/.test(waiting || ""), { banner: await joinBanner(k1), toasts: await toasts(k1), cloud: await cloud(k1) });
    const kimCloud = await cloud(k1);
    check("...her device plays for Host Bar, as a player (view only for now)", kimCloud.mode === "online" && kimCloud.space && kimCloud.space.id === club && kimCloud.space.role === "player" && (await viewOnly(k1)), kimCloud);
    const asked = (await O("GET", "/spaces/" + club)).body.space.requests || [];
    check("the Club has Kim's request to be a 🎱 game starter", asked.some((r) => r.kind === "starter" && r.user && r.user.name === "Kim Joiner"), asked);

    // ---- Olga sees it on the board and lets her in ----
    const asks = await until(async () => { const b = await hostBanner(o1); return /Kim Joiner asks to run a table/.test(b) ? b : ""; }, 25000, 500);
    check("Olga's board: “" + (asks || "") + "” within the beat, with ✅ Let in · ✖ Not now", /asks to run a table/.test(asks || "") && /Let in/.test(asks || "") && /Not now/.test(asks || "") && !/@/.test(asks || ""), { banner: await hostBanner(o1) });
    await o1.evaluate(() => document.querySelector("#host-banner [data-host-let-in]").click());
    const letInToast = await toastLike(o1, /Kim Joiner can start a table now/);
    check("✅ Let in: “" + (letInToast || "") + "”", !!letInToast, await toasts(o1));
    const kimRole = await until(async () => { const ms = (await O("GET", "/spaces/" + club)).body.space.members || []; const k = ms.find((x) => x.name === "Kim Joiner" || (x.user && x.user.name === "Kim Joiner")); return k && (k.role === "starter") && k; }, 5000, 200);
    check("...Kim is a 🎱 game starter of Host Bar", !!kimRole, (await O("GET", "/spaces/" + club)).body.space.members);
    const bannerGone = await until(async () => !(await hostBanner(o1)), 5000, 200);
    check("...the ask leaves Olga's board", !!bannerGone);

    // ---- Kim sees ✅ and starts her table ----
    const letIn = await until(async () => { const b = await joinBanner(k1); return /You're in/.test(b) ? b : ""; }, 25000, 500);
    check("Kim's board within the beat: “" + (letIn || "") + "” with 🎱 Start your table", /start a table of your own at Host Bar/.test(letIn || "") && /Start your table/.test(letIn || ""), { banner: await joinBanner(k1), toasts: await toasts(k1) });
    // (her device still watches Table 1 - Olga's - until she starts her own: that banner's choices are hers now)
    const kimNow = await cloud(k1);
    check("...her device is a game starter's now (not read only), still watching Olga's Table 1 until she starts her own", kimNow.readOnly === false && kimNow.space.role === "starter" && (await viewOnly(k1)), kimNow);
    await k1.evaluate(() => document.getElementById("btn-host-join-start").click());
    const askedAnother = await confirmOk(k1);
    check("🎱 Start your table asks “" + askedAnother.trim().slice(0, 60) + "…”", /Start another table on this device/.test(askedAnother));
    const t2 = await until(async () => { const t = (await tables(club)).find((x) => x.number === 2); return t && t.scorer && t.scorer.name === "Kim Joiner" && t; }, 10000, 300);
    check("...Table 2 opens, scored by Kim", !!t2, await tables(club));
    const kimChip = await until(async () => { const c = await chip(k1); return /Table 2/.test(c) ? c : ""; }, 8000, 200);
    check("...her board's chip: “" + (kimChip || "") + "”", /🎱 Table 2/.test(kimChip || ""));
    await sheetSeat(k1, "Cy");
    await sheetSeat(k1, "Di");
    await closeSheet(k1);
    await until(async () => { const t = (await tables(club)).find((x) => x.number === 2); return t && t.players.length === 2; }, 10000, 300);
    const before = (await games(club)).length;
    await winRack(k1, 1);
    const kimGame = await until(async () => { const g = await games(club); return g.length === before + 1 && g; }, 12000, 300);
    check("Kim scores a rack at Table 2: recorded in the Club on Table 2", !!kimGame && kimGame.some((g) => g.tableId === t2.id), kimGame && kimGame.map((g) => g.tableId));
    await o1.evaluate(() => document.getElementById("btn-open-group-session").click());
    const listed = await until(() => o1.evaluate(() => { const t = document.getElementById("club-tables-list").textContent; return /Table 2/.test(t) && /Kim Joiner/.test(t) ? t : ""; }), 10000, 300);
    check("Olga's 🎯 Multi Tables lists Table 2, scored on Kim Joiner's device", !!listed, await o1.evaluate(() => document.getElementById("club-tables-list").textContent));
    await o1.evaluate(() => document.getElementById("btn-group-session-back").click());

    // ---- Pat asks; Olga says ✖ Not now ----
    const p1 = await device("Pat");
    await seed(p1, {});
    await openApp(p1, "");
    check("(Pat signs in)", (await login(p1, "pat.asker@example.com")) === 200);
    // (the link tapped with the scoreboard already open in the tab - the address changes, no page load)
    await p1.goto(ORIGIN + "/index.html#host=" + club + "." + code, { waitUntil: "networkidle2" }).catch(() => {});
    await booted(p1).catch(() => {});
    const patWaits = await until(async () => { const b = await joinBanner(p1); return /waiting for the host/.test(b) ? b : ""; }, 40000, 500);
    check("Pat, signed in, the link tapped in the open page: joined, switched, asked - “" + (patWaits || "") + "”", /Host Bar/.test(patWaits || ""), { banner: await joinBanner(p1), toasts: await toasts(p1) });
    const patAsks = await until(async () => { const b = await hostBanner(o1); return /Pat Asker asks/.test(b) ? b : ""; }, 25000, 500);
    check("Olga's board: “" + (patAsks || "") + "”", !!patAsks);
    await o1.evaluate(() => document.querySelector("#host-banner [data-host-not-now]").click());
    const notNowToast = await toastLike(o1, /Pat Asker was told not now/);
    check("✖ Not now: “" + (notNowToast || "") + "”", !!notNowToast, await toasts(o1));
    const patDenied = await until(async () => { const b = await joinBanner(p1); return /Not now/.test(b) ? b : ""; }, 25000, 500);
    check("Pat's board within the beat: “" + (patDenied || "") + "” with Ask again", /Not now, says Host Bar's host/.test(patDenied || "") && /Ask again/.test(patDenied || ""), { banner: await joinBanner(p1) });

    // ---- Gus, a game starter already ----
    const gJoin = await G("POST", "/spaces/join", { inviteCode: code });
    const gusId = gJoin.body && gJoin.body.space ? (await O("GET", "/spaces/" + club)).body.space.members.find((x) => x.name === "Gus Starter" || (x.user && x.user.name === "Gus Starter")) : null;
    const gusUserId = gusId && (gusId.userId || gusId.id || (gusId.user && gusId.user.id));
    const madeStarter = gusUserId ? await O("POST", "/spaces/" + club + "/members/" + gusUserId + "/role", { role: "starter" }) : { status: 0 };
    check("(Gus is in the Club as a 🎱 game starter)", gJoin.status === 200 && madeStarter.status === 200, { gJoin: gJoin.status, madeStarter });
    const g1 = await device("Gus");
    await seed(g1, {});
    await openApp(g1, "");
    check("(Gus signs in)", (await login(g1, "gus.starter@example.com")) === 200);
    await g1.goto(ORIGIN + "/index.html#host=" + club + "." + code, { waitUntil: "networkidle2" });
    await booted(g1).catch(() => {});
    const gusAlready = await until(async () => { const b = await joinBanner(g1); return /already/.test(b) ? b : ""; }, 40000, 500);
    check("Gus, a game starter already: “" + (gusAlready || "") + "” - no request filed", /You can already start a table at Host Bar/.test(gusAlready || "") && !((await O("GET", "/spaces/" + club)).body.space.requests || []).some((r) => r.user && r.user.name === "Gus Starter"), { banner: await joinBanner(g1), toasts: await toasts(g1) });

    // ---- a wrong code (someone not in the Club: a member's device never needs the code) ----
    await signUpConfirmed("zed.outsider@example.com", "Zed Outsider");
    const z1 = await device("Zed");
    await seed(z1, {});
    await openApp(z1, "");
    check("(Zed signs in)", (await login(z1, "zed.outsider@example.com")) === 200);
    await z1.goto(ORIGIN + "/index.html#host=" + club + ".ABCDEFGHJKMNPQRSTVWX", { waitUntil: "networkidle2" }).catch(() => {});
    const bad = await until(async () => { const b = await joinBanner(z1); return /isn't valid/.test(b) ? b : ""; }, 20000, 500);
    check("a link with a wrong code: “" + (bad || "") + "”", /This link isn't valid any more/.test(bad || "") && !(await z1.evaluate(() => sessionStorage.getItem("pmcHost.join"))), { banner: await joinBanner(z1), toasts: await toasts(z1) });

    // ---- Olga stops hosting ----
    await o1.evaluate(() => document.getElementById("btn-open-group-session").click());
    await sleep(400);
    await o1.evaluate(() => document.getElementById("btn-host-game-stop").click());
    const stopped = await toastLike(o1, /No longer hosting/);
    const panelHidden = await o1.evaluate(() => document.getElementById("host-game-panel").classList.contains("hidden") && !document.getElementById("btn-host-game-start").classList.contains("hidden"));
    check("Stop hosting: “" + (stopped || "") + "”, the button back", !!stopped && panelHidden && !(await o1.evaluate(() => localStorage.getItem("poolMasterCounter.hostGame.v1"))));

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
