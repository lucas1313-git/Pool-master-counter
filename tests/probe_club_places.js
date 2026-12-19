// 📍 The Club of the place (2026-12-16, the owner: "I would like you to use the location. So when I am using a club at a
// certain place and I go back to that place, it should go by default to that club. It should ask me though, if I want
// to switch club, if I'm in another club ... oh, you're at Georgian Vault, would you like to switch for the Georgian
// Vault club?"), js/app.js wireClubPlaces, js/lib/club-places.js - against the REAL accounts backend (started here:
// node accounts/src/node/cli.ts --static <repo>, a SQLite file in a temp folder, port 5372), the browser's location
// set by the test:
// - ☁️ Where your data lives › "📍 Suggest my Club from where I am": off until ticked; ticked (the location allowed):
//   on, nothing remembered yet;
// - Ann makes "Georgian Vault" at the Vault and scores a rack: the place is remembered for it, on the device only -
//   nothing of it in any request;
// - she makes a second Club, "Le Bar du Coin", still at the Vault: the app asks "📍 You're at Georgian Vault. You're
//   playing for Le Bar du Coin - would you like to switch to the Georgian Vault Club?"; No: no switch, not asked again
//   on the next start; asked again later, Yes: the device plays for Georgian Vault;
// - there, playing for it: no question; somewhere else: no question; the setting off: no question;
// - "📍 I play for … here" remembers a place by hand, "Forget the places" forgets them (asked first);
// - no page errors.
// usage: node tests/probe_club_places.js [screenshot dir]   (needs `cd accounts && npm ci` once)
const puppeteer = require("puppeteer-core");
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const ACCOUNTS = path.join(REPO, "accounts");
const PORT = Number(process.env.PLACES_PORT) || 5372; // (the Clubs probes' ports: 5350-5399)
const ORIGIN = "http://localhost:" + PORT, API = ORIGIN + "/api/account";
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-club-places-"));
const PASSWORD = "a long pass phrase 4 tests";
const STATE = "poolMasterCounter.state.v2", PLACES = "poolMasterCounter.clubPlaces.v1";
const OUT = process.argv[2];
const VAULT = { latitude: 37.8044, longitude: -122.2712, accuracy: 20 }, ELSEWHERE = { latitude: 37.9, longitude: -122.35, accuracy: 20 }, BAR = { latitude: 37.8188, longitude: -122.2689, accuracy: 25 };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, step) { const end = Date.now() + (ms || 8000); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() > end) return null; await sleep(step || 200); } }

let server = null, serverLog = "";
async function startBackend() {
  if (!fs.existsSync(path.join(ACCOUNTS, "node_modules", "hono"))) throw new Error("accounts/node_modules is missing - run `cd accounts && npm ci` first");
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, ENVIRONMENT: "development", CLUB_CREATION: "anyone", NEW_CLUB_RATINGS: "counted" };
  server = spawn(process.execPath, ["src/node/cli.ts", "--port", String(PORT), "--db", path.join(TMP, "accounts.sqlite"), "--static", REPO], { cwd: ACCOUNTS, env, stdio: ["ignore", "pipe", "pipe"] });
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
async function signUpConfirmed(email) {
  const post = (p, body) => fetch(API + p, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const s = await post("/signup", { email, phone: "+1 555 010 0000", password: PASSWORD });
  if (s.status !== 201) throw new Error("sign-up: " + s.status);
  let link = null;
  for (let i = 0; i < 40 && !link; i++) {
    const m = (await (await fetch(API + "/dev/outbox?to=" + encodeURIComponent(email))).json()).messages.find((x) => /verify-email/.test(x.link || ""));
    if (m) link = m.link; else await sleep(100);
  }
  await post("/email/verify", { token: new URL(link).searchParams.get("token") });
}

(async () => {
  let browser = null;
  const errors = [], bodies = [];
  try {
    await startBackend();
    await signUpConfirmed("ann.places@example.com");
    browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
    const ctx = await browser.createBrowserContext();
    await ctx.overridePermissions(ORIGIN, ["geolocation"]);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      const u = r.url();
      if (!u.startsWith(ORIGIN) && !u.startsWith("data:") && !u.startsWith("blob:")) return r.respond({ status: 204, body: "" });
      bodies.push(u + " " + (r.postData() || ""));
      r.continue();
    });
    await page.setGeolocation(VAULT);
    const booted = () => page.waitForFunction(() => { const l = document.getElementById("cloud-where-local"); return !!(l && l.__wired); }, { timeout: 20000 });
    const openApp = async (hash) => { await page.goto("about:blank"); await page.goto(ORIGIN + "/index.html" + (hash || ""), { waitUntil: "networkidle2" }); await booted(); await sleep(500); };
    const cloud = () => page.evaluate(() => window.PMCCloud.status());
    const synced = () => until(async () => { const s = await cloud(); return s.mode === "online" && s.phase === "synced" && !s.pending && s; }, 30000, 300);
    const modal = () => page.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? o.textContent.replace(/\s+/g, " ").trim() : ""; });
    const asked = (ms) => until(async () => { const t = await modal(); return /📍/.test(t) && t; }, ms || 12000, 300);
    const answer = async (yes) => { await page.evaluate((yes) => { const no = document.getElementById("btn-confirm-modal-extra"); (yes || no.classList.contains("hidden") ? document.getElementById(yes ? "btn-confirm-modal-ok" : "btn-confirm-modal-cancel") : no).click(); }, yes); await sleep(400); };
    const places = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), PLACES);
    const box = () => page.evaluate(() => { const b = document.getElementById("club-place-box"); return { shown: !!b && !b.classList.contains("hidden") && b.getClientRects().length > 0, on: document.getElementById("club-place-on").checked, here: (document.getElementById("btn-club-place-here") || {}).textContent || "", hereShown: !document.getElementById("btn-club-place-here").classList.contains("hidden"), count: document.getElementById("club-place-count").textContent, forget: !document.getElementById("btn-club-place-forget").classList.contains("hidden") }; });
    const winRack = async () => { await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); }); await page.keyboard.press("1"); await sleep(250); await page.keyboard.press("NumpadAdd"); await sleep(800); };

    await page.goto(ORIGIN + "/manifest.json");
    await page.evaluate((state) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.state.v2", state);
      ["onboardingSeen", "boardTipsSeen", "homeScreenTipSeen", "migratedFromRepo"].forEach((k) => localStorage.setItem("poolMasterCounter." + k + ".v1", "1"));
      localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full" }));
      localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
    }, JSON.stringify({ players: [{ id: "luc", name: "Luc", playing: true, balls: 0 }, { id: "bob", name: "Bob", playing: true, balls: 0 }], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, queue: [],
      currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 } }));
    await openApp("");
    const loggedIn = await page.evaluate((email, password) => fetch("/api/account/login", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status), "ann.places@example.com", PASSWORD);
    check("(Ann signs in)", loggedIn === 200, loggedIn);

    // ---- the first Club, at the Vault ----
    await openApp("#settings/online");
    await page.evaluate(() => document.getElementById("cloud-where-online").click());
    await until(() => page.evaluate(() => !!document.getElementById("cloud-new-name")), 10000);
    await page.type("#cloud-new-name", "Georgian Vault");
    await page.click("#btn-cloud-create");
    await until(async () => !!(await modal()), 5000);
    await answer(true);
    const first = await synced();
    const vaultId = first && first.space.id;
    check("(“Georgian Vault” made from her device)", !!first && first.space.name === "Georgian Vault", first);
    await openApp("#settings/online");
    let b = await box();
    check("☁️ Where your data lives: “📍 Suggest my Club from where I am” - off until ticked, nothing remembered, no question", b.shown && !b.on && !b.hereShown && b.count === "" && (await places()) === null && !(await asked(3500)), b);
    await page.click("#club-place-on");
    b = await until(async () => { const x = await box(); return x.on && x.hereShown && x; }, 8000);
    check("...ticked (the location allowed): on - “No place remembered yet…”, “📍 I play for Georgian Vault here” offered", !!b && b.on && /No place remembered yet/.test(b.count) && b.hereShown && b.here === "📍 I play for Georgian Vault here" && !b.forget, b);

    // ---- a rack scored there: the place remembered, on the device only ----
    await page.evaluate(() => { if (!document.getElementById("app").classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
    await sleep(500);
    await winRack();
    const kept = await until(async () => { const p = await places(); return p && p.places.length === 1 && p; }, 8000);
    check("a rack scored for Georgian Vault at the Vault: the place is remembered for it", !!kept && kept.places[0].id === vaultId && kept.places[0].name === "Georgian Vault" && Math.abs(kept.places[0].lat - VAULT.latitude) < 0.0001 && Math.abs(kept.places[0].lon - VAULT.longitude) < 0.0001, kept);
    await synced();
    await sleep(1500);
    const leaked = bodies.filter((x) => /37\.80|122\.27|clubPlaces/.test(x));
    check("...on the device only: no latitude, longitude or place in any request so far (" + bodies.length + " requests)", bodies.length > 20 && leaked.length === 0, leaked.slice(0, 3));

    // ---- a second Club made at the same place: asked to switch back ----
    await openApp("#settings/online");
    await until(() => page.evaluate(() => !!document.getElementById("btn-cloud-create-fresh")), 10000);
    await page.type("#cloud-new-name", "Le Bar du Coin");
    await page.click("#btn-cloud-create-fresh");
    await until(async () => !!(await modal()), 5000);
    await answer(true);
    await page.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }).catch(() => {});
    await booted();
    // (the question comes up as the app starts: the syncing waits behind any popup - the Club it plays for is known at once)
    const second = await until(async () => { const st = await cloud(); return st.mode === "online" && st.space && st.space.name === "Le Bar du Coin" && st; }, 30000, 300);
    check("(“Le Bar du Coin” made: the device plays for it now)", !!second && second.space.name === "Le Bar du Coin", second && second.space);
    let q = await asked(15000);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, "club_place_ask.png") }); }
    const buttons = await page.evaluate(() => [...document.querySelectorAll("#confirm-modal-overlay button")].filter((x) => !x.classList.contains("hidden") && x.getClientRects().length).map((x) => x.textContent.trim()));
    check("at the Vault, playing for Le Bar du Coin: “📍 You're at Georgian Vault. You're playing for Le Bar du Coin - would you like to switch to the Georgian Vault Club?” - “Switch to Georgian Vault” / “Not now”",
      !!q && /📍 You're at Georgian Vault\. You're playing for Le Bar du Coin - would you like to switch to the Georgian Vault Club\?/.test(q) && buttons.includes("Switch to Georgian Vault") && buttons.includes("Not now"), { q, buttons });
    await answer(false);
    await sleep(600);
    check("No: still Le Bar du Coin", (await cloud()).space.name === "Le Bar du Coin");
    await openApp("");
    check("...and not asked again on the next start", !(await asked(6000)), await modal());
    // (six hours later: the answer forgotten)
    await page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); Object.keys(d.declined).forEach((id) => { d.declined[id] -= 7 * 3600 * 1000; }); localStorage.setItem(k, JSON.stringify(d)); }, PLACES);
    await openApp("");
    q = await asked(15000);
    check("six hours on: asked again", !!q, q);
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2", timeout: 30000 }).catch(() => {}), answer(true)]);
    await booted();
    const back = await synced();
    check("Yes: the device plays for Georgian Vault", !!back && back.space.name === "Georgian Vault" && back.space.id === vaultId, back && back.space);
    check("...there, playing for it: no question", !(await asked(6000)), await modal());

    // ---- elsewhere; the setting off ----
    await page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); d.places[0].id = "another-club"; localStorage.setItem(k, JSON.stringify(d)); }, PLACES);
    await openApp("");
    check("a place remembered for a Club that isn't hers any more: no question", !(await asked(6000)), await modal());
    await page.evaluate((k, id) => { const d = JSON.parse(localStorage.getItem(k)); d.places[0].id = id; d.places[0].name = "Le Bar du Coin"; d.places[0].lat = 37.8188; d.places[0].lon = -122.2689; d.declined = {}; localStorage.setItem(k, JSON.stringify(d)); }, PLACES, second.space.id);
    await page.setGeolocation(ELSEWHERE);
    await openApp("");
    check("Le Bar du Coin's place 1.6 km off, the device somewhere else: no question", !(await asked(6000)), await modal());
    await page.setGeolocation(BAR);
    await openApp("");
    q = await asked(15000);
    check("at the bar, playing for Georgian Vault: “📍 You're at Le Bar du Coin. You're playing for Georgian Vault - would you like to switch to the Le Bar du Coin Club?”", !!q && /You're at Le Bar du Coin\. You're playing for Georgian Vault/.test(q), q);
    await answer(false);
    await page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); d.declined = {}; d.on = false; localStorage.setItem(k, JSON.stringify(d)); }, PLACES);
    await openApp("");
    check("the setting off: no question, the places kept", !(await asked(6000)) && (await places()).places.length === 1, await modal());

    // ---- by hand, and forgetting ----
    await page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); d.on = true; localStorage.setItem(k, JSON.stringify(d)); }, PLACES);
    await openApp("#settings/online");
    await until(async () => (await box()).hereShown, 8000);
    await page.click("#btn-club-place-here");
    const said = await until(() => page.evaluate(() => { const t = document.getElementById("page-toast").textContent; return /Remembered/.test(t) && t; }), 8000);
    b = await box();
    const two = await places();
    check("“📍 I play for Georgian Vault here”: “Remembered: this is where you play for Georgian Vault.” - a place for each Club now, named under the box", !!said && /this is where you play for Georgian Vault/.test(said) && two.places.length === 2 && /Georgian Vault/.test(b.count) && /Le Bar du Coin/.test(b.count) && b.forget, { said, b, two });
    await page.click("#btn-club-place-forget");
    const sure = await until(async () => await modal(), 5000);
    await answer(true);
    b = await box();
    check("Forget the places: asked first, then none left - the setting still on", /Forget every place/.test(sure || "") && (await places()).places.length === 0 && b.on && /No place remembered yet/.test(b.count), { sure, b });
    const leakedEnd = bodies.filter((x) => /37\.8[01]|122\.2[67]|clubPlaces/.test(x));
    check("nothing of the places in any request, to the end (" + bodies.length + " requests)", leakedEnd.length === 0, leakedEnd.slice(0, 3));
    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("the probe ran to its end", false, String(e && e.stack || e) + "\n" + serverLog.slice(-600));
  } finally {
    if (browser) await browser.close();
    await stopBackend();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
