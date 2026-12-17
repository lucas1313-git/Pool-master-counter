// 🌙 Gone from the place: the night closed (2026-12-17, the owner: "When my location changes, about 1 mile, close the
// evening and the games, if there is a race and I am gone, close it with the most win games"), js/app.js nightPlaceNote /
// nightLeaveCheck / closeNightOnLeaving, js/lib/club-places.js left - the browser's location set by the test, a race
// to 5 between Ann and Bob:
// - ☁️ Where your data lives › "🌙 Close the night when I've left (about a mile away)": off until ticked;
// - racks scored at the Vault: that's the night's place (on the device only); still there: nothing closed;
// - 2.2 km away, nothing scored for ten minutes: the race closed for Ann (2–1, the most games - "Interrupted", the
//   race-won screen), the night closed (the board back to 0–0), "📍 You're 1.4 mi from where the night was played…";
// - a tie (1–1): the race closed with no winner, the night closed;
// - not closed: a rack scored a minute ago; a position sure only to 3 km; the box unticked;
// - only the one who started the night ("I means the manger that started the evening"): its first score puts them down
//   for it on the board - this device, signed out; the account, signed in; a night another device or another manager
//   started isn't closed by this one leaving, and the box says whose night it is;
// - no page errors.
// Its own file server on 5244.   usage: node tests/probe_leave_closes_night.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5244, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2", PLACES = "poolMasterCounter.clubPlaces.v1", EVENT = "poolMasterCounter.lastBoardEvent.v1";
const VAULT = { latitude: 37.8044, longitude: -122.2712, accuracy: 20 }, FAR = { latitude: 37.8244, longitude: -122.2712, accuracy: 25 }, VAGUE = { latitude: 37.8244, longitude: -122.2712, accuracy: 3000 };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, step) { const end = Date.now() + (ms || 8000); for (;;) { let v = null; try { v = await fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() > end) return null; await sleep(step || 200); } }

(async () => {
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const f = path.join(REPO, p === "/" ? "index.html" : p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  try {
    // a device of its own, at the Vault, a race to 5 on its board
    // (me: signed in as { id, name } - the accounts' answers made up here; starter: who is down for the night already)
    async function device(me, starter) {
      const ctx = await browser.createBrowserContext();
      await ctx.overridePermissions("http://localhost:" + PORT, ["geolocation"]);
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      if (me) {
        await page.setRequestInterception(true);
        page.on("request", (r) => {
          const u = r.url();
          if (/\/api\/account\/config$/.test(u)) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ minPasswordLength: 10 }) });
          if (/\/api\/account\/me$/.test(u)) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ user: { id: me.id, email: me.id + "@example.com", name: me.name, phone: null, emailVerified: true } }) });
          if (/\/api\/account\//.test(u)) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ spaces: [], requests: [], inviteRequests: [] }) });
          r.continue();
        });
      }
      await page.setBypassServiceWorker(true);
      await page.setViewport({ width: 1180, height: 900 });
      await page.setGeolocation(VAULT);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((k, starter) => {
        localStorage.clear();
        localStorage.setItem(k, JSON.stringify({ players: ["Ann", "Bob"].map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
          nightStartedBy: starter ? Object.assign({ at: Date.now() }, starter) : undefined,
          currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } }));
        ["onboardingSeen", "boardTipsSeen", "migratedFromRepo", "homeScreenTipSeen"].forEach((x) => localStorage.setItem("poolMasterCounter." + x + ".v1", "1"));
        localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full" }));
        localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
      }, STATE, starter || null);
      return page;
    }
    const open = async (page, hash) => { await page.goto("about:blank"); await page.goto(BASE + "index.html" + (hash || ""), { waitUntil: "networkidle2" }); await sleep(1200); };
    const st = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), STATE);
    const places = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), PLACES);
    const win = async (page, name) => {
      await page.evaluate((name) => { const c = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((x) => x.querySelector(".player-name").textContent.includes(name)); c.querySelector(".card-plus-zone .btn-ball.plus").click(); }, name);
      await sleep(700);
      await page.evaluate(() => document.querySelectorAll("#milestone-overlay:not(.hidden) #btn-milestone-close").forEach((x) => x.click()));
    };
    // (the games and the board's last event put `minutes` back: as if that long had gone by)
    const age = (page, minutes) => page.evaluate((k, ev, ms) => {
      const s = JSON.parse(localStorage.getItem(k));
      (s.gameHistory || []).forEach((g) => { if (g && g.ts) g.ts = new Date(Date.parse(g.ts) - ms).toISOString(); });
      localStorage.setItem(k, JSON.stringify(s));
      localStorage.setItem(ev, String(Date.now() - ms));
    }, STATE, EVENT, minutes * 60000);
    const banner = (page) => page.evaluate(() => [...document.querySelectorAll("#banner-notice, .banner-notice, [id*=banner]")].filter((b) => b.getClientRects().length).map((b) => b.textContent.replace(/\s+/g, " ").trim()).join(" | "));
    const wins = (s, name) => (s.playerWins || {})[(s.players.find((p) => p.name === name) || {}).id] || 0;
    const tick = async (page) => {
      await open(page, "#settings/online");
      const before = await page.evaluate(() => { const b = document.getElementById("club-place-leave"); return { shown: b.getClientRects().length > 0, checked: b.checked, words: b.closest("label").textContent.trim() }; });
      await page.click("#club-place-leave");
      await until(async () => { const p = await places(page); return p && p.leave === true; }, 8000);
      return before;
    };
    const toBoard = (page) => page.evaluate(() => { if (!document.getElementById("app").classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });

    // ---- the setting, the night's place ----
    const a = await device();
    const box = await tick(a);
    check("☁️ Where your data lives: “🌙 Close the night when I've left (about a mile away)” - off until ticked", box.shown && !box.checked && /^🌙 Close the night when I've left \(about a mile away\)/.test(box.words) && (await places(a)).leave === true, box);
    await toBoard(a);
    await sleep(400);
    await win(a, "Ann"); await win(a, "Bob"); await win(a, "Ann");
    const noted = await until(async () => { const p = await places(a); return p && p.night && p; }, 8000);
    check("racks scored at the Vault (Ann 2, Bob 1): that's the night's place, kept on the device", !!noted && Math.abs(noted.night.lat - VAULT.latitude) < 0.0001 && Math.abs(noted.night.lon - VAULT.longitude) < 0.0001, noted);
    await age(a, 10);
    await open(a, "");
    await sleep(6500);
    let s = await st(a);
    check("ten minutes on, still at the Vault: nothing closed (Ann 2, Bob 1)", s.gameHistory.length === 3 && wins(s, "Ann") === 2 && wins(s, "Bob") === 1, { games: s.gameHistory.length });

    // ---- a mile and more away ----
    await a.setGeolocation(VAGUE);
    await open(a, "");
    await sleep(6500);
    s = await st(a);
    check("2.2 km away by a position sure only to 3 km: nothing closed", s.gameHistory.length === 3, { games: s.gameHistory.length });
    await a.setGeolocation(FAR);
    await open(a, "");
    const closed = await until(async () => { const x = await st(a); return x.gameHistory.length === 0 && x; }, 12000, 300);
    const said = await banner(a);
    const screen = await a.evaluate(() => { const o = document.getElementById("milestone-overlay"); return o && !o.classList.contains("hidden") ? o.textContent.replace(/\s+/g, " ").trim() : ""; });
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await a.screenshot({ path: path.join(OUT, "left_night_closed.png") }); }
    check("2.2 km away, sure to 25 m: the race closed for Ann - the race-won screen (“Ann”, 2–1, “Interrupted…most games won”)", !!closed && closed.lastRaceWon && closed.lastRaceWon.winnerNames.join() === "Ann" && /Ann/.test(screen) && /2\s*[–-]\s*1/.test(screen) && /Most games won/i.test(screen), { last: closed && closed.lastRaceWon, screen: screen.slice(0, 400) });
    check("...and the night closed: the board back to 0–0, on that screen “📍 You're 1.4 mi from where the night was played: the night is closed… The race is closed: Ann won it 2–1, with the most games.”",
      !!closed && wins(closed, "Ann") === 0 && wins(closed, "Bob") === 0 && /🌙\s*You're 1\.4 mi from where the night was played: the night is closed\./.test(screen) && /The race is closed: Ann won it 2–1, with the most games\./.test(screen) && (await places(a)).night === null, { said, screen: screen.slice(-500) });

    // ---- a tie ----
    const b = await device();
    await tick(b);
    await toBoard(b);
    await sleep(400);
    await win(b, "Ann"); await win(b, "Bob");
    await until(async () => { const p = await places(b); return p && p.night; }, 8000);
    await age(b, 10);
    await b.setGeolocation(FAR);
    await open(b, "");
    const tied = await until(async () => { const x = await st(b); return x.gameHistory.length === 0 && x; }, 12000, 300);
    const saidTie = await banner(b);
    check("a tie (1–1) and gone: the race closed with no winner - “The race is closed at 1–1: a tie, no winner.” - the night closed", !!tied && /the night is closed\./.test(saidTie) && /The race is closed at 1–1: a tie, no winner\./.test(saidTie) && !(tied.lastRaceWon && tied.lastRaceWon.winnerNames && tied.lastRaceWon.winnerNames.length), { saidTie, last: tied && tied.lastRaceWon });

    // ---- not closed: just scored; the box unticked ----
    const c = await device();
    await tick(c);
    await toBoard(c);
    await sleep(400);
    await win(c, "Ann");
    await until(async () => { const p = await places(c); return p && p.night; }, 8000);
    await c.setGeolocation(FAR);
    await open(c, "");
    await sleep(6500);
    check("gone, but a rack scored a minute ago: nothing closed (someone's still playing)", (await st(c)).gameHistory.length === 1);
    await age(c, 10);
    await c.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); d.leave = false; localStorage.setItem(k, JSON.stringify(d)); }, PLACES);
    await open(c, "");
    await sleep(6500);
    check("the box unticked: nothing closed, ten minutes on and 2.2 km away", (await st(c)).gameHistory.length === 1);
    // ---- only the one who started the night (2026-12-17, the owner: "I means the manger that started the evening") ----
    const whose = async (page) => { await open(page, "#settings/online"); await sleep(500); return page.evaluate(() => document.getElementById("club-place-leave-who").textContent); };
    // signed out: the device that scored the night's first rack
    const d = await device();
    await tick(d);
    await toBoard(d);
    await sleep(400);
    await win(d, "Ann");
    await until(async () => { const p = await places(d); return p && p.night; }, 8000);
    const by = (await st(d)).nightStartedBy;
    check("the night's first rack: its starter kept on the board - signed out, this device", !!by && by.userId === "" && /^[A-Za-z0-9]{8,24}$/.test(by.device) && typeof by.at === "number", by);
    check("...☁️ the box says “You started tonight's night: it closes when you've left.”", (await whose(d)) === "You started tonight's night: it closes when you've left.");
    await d.evaluate((k) => { const x = JSON.parse(localStorage.getItem(k)); x.nightStartedBy.device = "someoneElse123456"; localStorage.setItem(k, JSON.stringify(x)); }, STATE);
    await age(d, 10);
    await d.setGeolocation(FAR);
    await open(d, "");
    await sleep(6500);
    check("a night another device started: 2.2 km away, ten minutes on - nothing closed", (await st(d)).gameHistory.length === 1);
    // signed in: the account that scored it
    const luc = await device({ id: "u-luc", name: "Luc" });
    await tick(luc);
    await toBoard(luc);
    await sleep(400);
    await win(luc, "Ann"); await win(luc, "Ann"); await win(luc, "Bob");
    await until(async () => { const p = await places(luc); return p && p.night; }, 8000);
    const byLuc = (await st(luc)).nightStartedBy;
    check("signed in as Luc: the night is down to his account (“Luc”), not to a device", !!byLuc && byLuc.userId === "u-luc" && byLuc.name === "Luc" && byLuc.device === "", byLuc);
    await age(luc, 10);
    await luc.setGeolocation(FAR);
    await open(luc, "");
    const lucClosed = await until(async () => { const x = await st(luc); return x.gameHistory.length === 0 && x; }, 14000, 300);
    check("...Luc 2.2 km away: his night closes, the race for Ann (2–1, though Bob won the last rack) - and nobody is down for the next night", !!lucClosed && lucClosed.lastRaceWon && lucClosed.lastRaceWon.winnerNames.join() === "Ann" && lucClosed.lastRaceWon.score === "2–1" && !lucClosed.nightStartedBy, lucClosed && { last: lucClosed.lastRaceWon, by: lucClosed.nightStartedBy });
    const mona = await device({ id: "u-mona", name: "Mona" }, { userId: "u-luc", name: "Luc", device: "" });
    await tick(mona);
    await toBoard(mona);
    await sleep(400);
    await win(mona, "Bob");
    await sleep(1500);
    const monaState = await st(mona), monaPlaces = await places(mona);
    check("Mona, another manager, scores on the night Luc started: it stays Luc's, and her device keeps no night's place", monaState.nightStartedBy.userId === "u-luc" && !monaPlaces.night, { by: monaState.nightStartedBy, night: monaPlaces.night });
    check("...her box says “Luc started tonight's night: it closes when they've left, not when you do.”", (await whose(mona)) === "Luc started tonight's night: it closes when they've left, not when you do.");
    await age(mona, 10);
    await mona.setGeolocation(FAR);
    await open(mona, "");
    await sleep(6500);
    check("...Mona 2.2 km away: nothing closed - it isn't her night to close", (await st(mona)).gameHistory.length === 1);
    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("the probe ran to its end", false, String(e && e.stack || e));
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
