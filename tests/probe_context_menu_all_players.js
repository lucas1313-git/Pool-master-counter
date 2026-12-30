// 🖱️ An All Players card (2026-12-29 - js/app.js allPlayerCardContextMenu on js/context-menu.js; the owner: "if we use
// right click and 2 finger, it should open a menu like all the apps do never do an action directly"):
// - Luc, Bob and Cid over two nights, 🧩 Full, English; 📊 All Players;
// - a right click on the 2nd card: 📊 Open the page, ⬇️ Open the card, 📈 Show in History, 📇 email & phone, 🔢 rating,
//   📋 Copy this line - opening it changed nothing (the card still folded); ⬇️: the card opens (no is-collapsed); its
//   menu then says ⬆️ Fold the card; 📋: "Name · NN% win rate", "Line copied."; 📊: #view-player-page;
// - 📈 See as Graph: the menu gains 📈 Show Graph, which opens a folded card and shows its graph;
// - Shift+F10 on the card's focused button: the same menu;
// - a phone: a two-finger tap on a folded card opens its menu and the card does NOT toggle - and a click that comes
//   right after the tap (some browsers send one) is swallowed; a click later on still opens it;
// - no page errors.
// Its own file server on 4366.   usage: node tests/probe_context_menu_all_players.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4366, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FOLDED = ["ctx-ap-player-page", "ctx-ap-expand", "ctx-ap-history", "ctx-ap-contact", "ctx-ap-rating", "ctx-pr-copy"];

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
    const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    const LAPTOP = { width: 1280, height: 900 };
    // a device of its own: Luc, Bob and Cid over two nights (3 and 1 days ago), 📊 All Players open
    async function device(viewport) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push("console: " + m.text()); });
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate(() => {
        localStorage.clear();
        const out = {}, now = new Date();
        const dayOf = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        const game = (ts, winner, loser) => {
          const iso = new Date(ts).toISOString(), day = dayOf(new Date(ts));
          [winner, loser].forEach((name) => {
            const won = name === winner, other = won ? loser : winner;
            const log = (out[name] = out[name] || { name, sessions: [] });
            let s = log.sessions.find((x) => x.date === day);
            if (!s) log.sessions.push((s = { date: day, wins: 0, gamesWon: [], opponents: [], games: [] }));
            if (!s.opponents.includes(other)) s.opponents.push(other);
            s.games.push({ ts: iso, gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", result: won ? "won" : "lost", winnerNames: [winner], opponentNames: [other], teammateNames: [], isTeam: false });
            if (won) s.wins += 1;
          });
        };
        [3, 1].forEach((ago) => {
          const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 20, 0).getTime();
          let k = 0;
          const at = () => start + (k++) * 600000;
          [1, 1, 0, 1].forEach((w) => game(at(), w ? "Luc" : "Bob", w ? "Bob" : "Luc"));
          [1, 0].forEach((w) => game(at(), w ? "Luc" : "Cid", w ? "Cid" : "Luc"));
          [1, 0, 1].forEach((w) => game(at(), w ? "Bob" : "Cid", w ? "Cid" : "Bob"));
        });
        localStorage.setItem("poolMasterCounter.playerStats.v1", JSON.stringify(out));
        localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
        localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
        localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full", off: [] }));
      });
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1000);
      await page.evaluate(() => { window.__copied = null; try { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } }); } catch (e) {} });
      await openAllPlayers(page);
      return page;
    }
    const openAllPlayers = async (page) => { await page.evaluate(() => document.getElementById("btn-open-global-stats").click()); await sleep(700); };
    const visible = (page, id) => page.evaluate((id) => { const el = document.getElementById(id); return !!el && !el.classList.contains("hidden") && !!el.getClientRects().length; }, id);
    const menu = (page) => page.evaluate(() => {
      const m = document.getElementById("pmc-context-menu");
      if (!m || !m.getClientRects().length) return null;
      const t = m.querySelector(".pmc-ctx-title");
      return { title: t ? t.textContent.trim() : "", ids: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.id), words: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.textContent.replace(/\s+/g, " ").trim()) };
    });
    // the 2nd card: its name, folded or not, its line
    const SECOND = "#all-players-list li.all-player-card:nth-child(2)";
    const card = (page) => page.evaluate((sel) => { const li = document.querySelector(sel); return li && { name: li.dataset.name, folded: li.classList.contains("is-collapsed"), line: li.querySelector(".all-player-card-header .all-player-summary").textContent }; }, SECOND);
    const spot = (page, sel) => page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + Math.min(40, r.width / 2), y: r.top + Math.min(14, r.height / 2) };
    }, sel);
    const HEADER = SECOND + " .all-player-card-header";
    const rightClick = async (page, at) => { await page.mouse.click(at.x, at.y, { button: "right" }); await sleep(300); };
    const pick = async (page, id) => { await page.click("#" + id); await sleep(500); };

    // ---- a laptop ----
    const lap = await device(LAPTOP);
    check("📊 All Players is open, its cards drawn", (await visible(lap, "view-all-players-page")) && (await lap.$$eval("#all-players-list li.all-player-card", (l) => l.length)) === 3);
    let c = await card(lap);
    check("the 2nd card carries its name (data-name), folded", !!c && !!c.name && c.folded, c);
    await rightClick(lap, await spot(lap, HEADER));
    let m = await menu(lap);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await lap.screenshot({ path: path.join(OUT, "all_players_menu.png") }); }
    check("a right click on it: its menu - 📊 page, ⬇️ Open the card, 📈 History, 📇, 🔢, 📋", !!m && m.title === c.name && m.ids.join() === FOLDED.join(), m);
    check("...the words: “Open " + c.name + "'s page”, “Open the card”, “Show in History”, “Copy this line”", !!m && m.words[0] === "📊Open " + c.name + "'s page" && m.words[1] === "⬇️Open the card" && m.words[2] === "📈Show in History" && m.words[5] === "📋Copy this line", m && m.words);
    check("...opening it changed nothing: the card still folded", (await card(lap)).folded);
    await pick(lap, "ctx-ap-expand");
    check("⬇️ Open the card: the card opens (no is-collapsed)", !(await card(lap)).folded);
    await rightClick(lap, await spot(lap, HEADER));
    m = await menu(lap);
    check("...its menu now: ⬆️ Fold the card", !!m && m.ids[1] === "ctx-ap-collapse" && m.words[1] === "⬆️Fold the card", m);
    await pick(lap, "ctx-pr-copy");
    c = await card(lap);
    check("📋 Copy this line: “" + c.name + " · " + c.line + "”, “Line copied.”", (await lap.evaluate(() => window.__copied)) === c.name + " · " + c.line && /Line copied\./.test(await lap.evaluate(() => document.body.innerText)), await lap.evaluate(() => window.__copied));
    // the keyboard
    await sleep(500);
    await lap.mouse.move(4, 4);
    await lap.focus(SECOND + " .all-player-card-toggle");
    await lap.keyboard.down("Shift"); await lap.keyboard.press("F10"); await lap.keyboard.up("Shift");
    await sleep(300);
    m = await menu(lap);
    check("Shift+F10 on the card's button: the same menu, focus on its first item", !!m && m.title === c.name && (await lap.evaluate(() => document.activeElement && document.activeElement.id)) === "ctx-ap-player-page", m);
    await lap.keyboard.press("Escape");
    await sleep(500);
    // 📈 the graph view: Show Graph
    await lap.evaluate(() => document.getElementById("btn-toggle-all-players-view").click());
    await sleep(600);
    await rightClick(lap, await spot(lap, HEADER));
    m = await menu(lap);
    check("📈 See as Graph: the menu gains 📈 Show Graph, third", !!m && m.ids[2] === "ctx-ap-graph" && m.words[2] === "📈Show Graph", m);
    await pick(lap, "ctx-ap-graph");
    const g = await lap.evaluate((sel) => { const li = document.querySelector(sel); const h = document.querySelector(".all-player-graph-holder:not(.hidden)"); return { folded: li.classList.contains("is-collapsed"), graph: !!h && !!h.childElementCount }; }, SECOND);
    check("...picked: the folded card opens and shows its graph", !g.folded && g.graph, g);
    // 📊
    await rightClick(lap, await spot(lap, HEADER));
    await pick(lap, "ctx-ap-player-page");
    check("📊 Open the page: #view-player-page, " + c.name + "'s", (await visible(lap, "view-player-page")) && (await lap.$eval("#player-page-name", (e) => e.textContent)).includes(c.name));

    // ---- a phone: the two-finger tap ----
    const ph = await device(PHONE);
    const cp = await card(ph);
    const at = await spot(ph, HEADER);
    const cdp = await ph.target().createCDPSession();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: Math.round(at.x), y: Math.round(at.y), id: 1 }, { x: Math.round(at.x + 30), y: Math.round(at.y), id: 2 }] });
    await sleep(100);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // (a click right after the tap, as some browsers send one: swallowed)
    await ph.evaluate((sel) => document.querySelector(sel + " .all-player-card-toggle").click(), SECOND);
    await sleep(400);
    m = await menu(ph);
    if (OUT) await ph.screenshot({ path: path.join(OUT, "all_players_menu_phone.png") });
    check("a phone: a two-finger tap on the folded card opens its menu", !!m && m.title === cp.name && m.ids[1] === "ctx-ap-expand", m);
    check("...and the card did NOT toggle - the click that came right after was swallowed", (await card(ph)).folded);
    await ph.evaluate(() => document.getElementById("pmc-context-menu") && window.PMCContextMenu.close());
    await sleep(400);
    await ph.evaluate((sel) => document.querySelector(sel + " .all-player-card-toggle").click(), SECOND);
    await sleep(300);
    check("...a click later on still opens the card", !(await card(ph)).folded);

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
