// 🖱️ A player's page, its rows (2026-12-29 - js/app.js playerH2hContextMenu / playerTeamContextMenu /
// playerGameContextMenu / playerSessionContextMenu on js/context-menu.js; the owner: "if we use right click and 2
// finger, it should open a menu like all the apps do never do an action directly"):
// - Luc, Bob and Cid over two nights (singles, and Luc & Cid against Bob as a team), 🧩 Full, English; Luc's page;
// - Head-to-Head: a right click on Bob's row (tabindex 0, data-other) - 📊 Bob's page, 🎱 The games against Bob, 📈
//   Compare with Bob in History, 📋 Copy this line; opening it changed nothing; 🎱: #player-stat-detail-overlay with as
//   many games as the row's record (wins + losses); 📊: Bob's page; 📋: "Luc vs Bob 7–3 (70%)", “Line copied.”; 📈: History with Luc
//   and Bob picked; Shift+F10 on the focused row: the same menu;
// - Teams: Luc & Cid's row - 📊 Cid's page, 🎱 The games with Cid (as many as its record), 📋;
// - Session History: a saved night's row - 📊 Bob, 📊 Cid, 🧊 That night in 3D, 📋; 🧊: the page closed,
//   #night-3d-panel unfolded with #night3d-day = that night; a game's line inside it: its own menu (📊 the one it was
//   against, 📋 the line as it reads, no rating numbers);
// - 🧩 Custom without 🧊 night3d: no 🧊; a phone: a two-finger tap on an H2H row opens its menu;
// - no page errors.
// Its own file server on 4365.   usage: node tests/probe_context_menu_player_rows.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4365, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const H2H = ["ctx-pr-player-page", "ctx-pr-games-against", "ctx-pr-compare", "ctx-pr-copy"];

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
  let nights = [];
  try {
    const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    const LAPTOP = { width: 1280, height: 900 };
    // a device of its own: Luc, Bob and Cid over two nights (3 and 1 days ago), Luc's page open (opts: features)
    async function device(viewport, opts) {
      opts = opts || {};
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push("console: " + m.text()); });
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      nights = await page.evaluate((opts) => {
        localStorage.clear();
        const out = {}, now = new Date(), days = [];
        const dayOf = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        // (one game in each of its players' logs: winners, losers, and a team's partners)
        const game = (ts, winners, losers) => {
          const iso = new Date(ts).toISOString(), team = winners.length > 1 || losers.length > 1, day = dayOf(new Date(ts));
          winners.concat(losers).forEach((name) => {
            const won = winners.includes(name), side = won ? winners : losers, other = won ? losers : winners;
            const log = (out[name] = out[name] || { name, sessions: [] });
            let s = log.sessions.find((x) => x.date === day);
            if (!s) log.sessions.push((s = { date: day, wins: 0, gamesWon: [], opponents: [], games: [] }));
            other.forEach((o) => { if (!s.opponents.includes(o)) s.opponents.push(o); });
            s.games.push({ ts: iso, gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", result: won ? "won" : "lost", winnerNames: winners.slice(), opponentNames: other.slice(), teammateNames: side.filter((n) => n !== name), isTeam: team });
            if (won) s.wins += 1;
          });
        };
        [3, 1].forEach((ago, night) => {
          const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 20, 0).getTime();
          days.push(dayOf(new Date(start)));
          let k = 0;
          const at = () => start + (k++) * 600000;
          // Luc-Bob 4 a night (Luc wins 3 of the first night's, 3 of the second's), Luc-Cid 2, Bob-Cid 3, and Luc & Cid against Bob
          [1, 1, 0, 1].forEach((w, i) => game(at(), w ? ["Luc"] : ["Bob"], w ? ["Bob"] : ["Luc"]));
          [1, 0].forEach((w) => game(at(), w ? ["Luc"] : ["Cid"], w ? ["Cid"] : ["Luc"]));
          [1, 0, 1].forEach((w) => game(at(), w ? ["Bob"] : ["Cid"], w ? ["Cid"] : ["Bob"]));
          game(at(), night ? ["Bob"] : ["Luc", "Cid"], night ? ["Luc", "Cid"] : ["Bob"]);
        });
        localStorage.setItem("poolMasterCounter.playerStats.v1", JSON.stringify(out));
        localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
        localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
        localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify(opts.features || { preset: "full", off: [] }));
        return days;
      }, opts);
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1000);
      // (📋 what's copied, kept to read back)
      await page.evaluate(() => { window.__copied = null; try { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } }); } catch (e) {} });
      await openPage(page, "Luc");
      return page;
    }
    // a player's page, from the Leaderboard's row
    const openPage = async (page, who) => {
      await page.evaluate(() => document.getElementById("btn-open-leaderboard").click());
      await sleep(500);
      await page.evaluate((who) => [...document.querySelectorAll("#leaderboard-list .leaderboard-name-btn")].find((b) => b.textContent.trim().startsWith(who)).click(), who);
      await sleep(600);
    };
    const chip = async (page, id) => { await page.evaluate((id) => { const c = document.getElementById(id); if (c.getAttribute("aria-expanded") !== "true") c.click(); c.scrollIntoView({ block: "start" }); }, id); await sleep(400); };
    const visible = (page, id) => page.evaluate((id) => { const el = document.getElementById(id); return !!el && !el.classList.contains("hidden") && !!el.getClientRects().length; }, id);
    const menu = (page) => page.evaluate(() => {
      const m = document.getElementById("pmc-context-menu");
      if (!m || !m.getClientRects().length) return null;
      const t = m.querySelector(".pmc-ctx-title");
      return { title: t ? t.textContent.trim() : "", ids: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.id), words: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.textContent.replace(/\s+/g, " ").trim()) };
    });
    // the middle of an element's first line, scrolled into view
    const spot = (page, sel) => page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + Math.min(40, r.width / 2), y: r.top + Math.min(10, r.height / 2) };
    }, sel);
    const rightClick = async (page, at) => { await page.mouse.click(at.x, at.y, { button: "right" }); await sleep(300); };
    const pick = async (page, id) => { await page.click("#" + id); await sleep(500); };
    const statsOf = (page) => page.evaluate(() => localStorage.getItem("poolMasterCounter.playerStats.v1"));
    const pageName = (page) => page.$eval("#player-page-name", (e) => e.textContent);
    const BOB = '#player-page-h2h-list li.player-h2h-row[data-other="Bob"]';

    // ---- a laptop ----
    const lap = await device(LAPTOP);
    check("Luc's page is open", (await visible(lap, "view-player-page")) && /Luc/.test(await pageName(lap)));
    await chip(lap, "player-page-h2h-chip");
    const row = await lap.evaluate((sel) => { const li = document.querySelector(sel); return li && { tab: li.tabIndex, record: li.querySelector(".player-h2h-record").textContent, pct: li.querySelector(".player-h2h-pct").textContent }; }, BOB);
    check("Head-to-Head: Bob's row carries his name (data-other) and takes the focus (tabindex 0)", !!row && row.tab === 0, row);
    const [w, l] = row ? row.record.split("–").map(Number) : [0, 0];
    check("...its record: 7–3 (the singles, and the two team games against him)", w === 7 && l === 3, row);
    const before = await statsOf(lap);
    await rightClick(lap, await spot(lap, BOB));
    let m = await menu(lap);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await lap.screenshot({ path: path.join(OUT, "player_h2h_menu.png") }); }
    check("a right click on Bob's row: its menu - 📊 his page, 🎱 the games against him, 📈 compare, 📋 copy", !!m && m.title === "Bob" && m.ids.join() === H2H.join(), m);
    check("...the words: “Open Bob's page”, “The games against Bob”, “Compare with Bob in History”, “Copy this line”", !!m && m.words.join("|") === "📊Open Bob's page|🎱The games against Bob|📈Compare with Bob in History|📋Copy this line", m && m.words);
    check("...opening it changed nothing", (await statsOf(lap)) === before);
    await pick(lap, "ctx-pr-games-against");
    const detail = await lap.evaluate(() => ({ title: document.getElementById("player-stat-detail-title").textContent, rows: document.querySelectorAll("#player-stat-detail-list li.player-history-row").length }));
    check("🎱 The games against Bob: #player-stat-detail-overlay, as many games as the row's record (" + (w + l) + ")", (await visible(lap, "player-stat-detail-overlay")) && detail.title === "The games against Bob" && detail.rows === w + l, detail);
    await lap.click("#btn-player-stat-detail-close");
    await sleep(500);
    // 📋
    await rightClick(lap, await spot(lap, BOB));
    await pick(lap, "ctx-pr-copy");
    const copied = await lap.evaluate(() => window.__copied);
    check("📋 Copy this line: “Luc vs Bob " + row.record + " (" + row.pct + ")”", copied === "Luc vs Bob " + row.record + " (" + row.pct + ")", copied);
    const toast = await lap.evaluate(() => { const t = [...document.querySelectorAll(".toast, #toast, [class*=toast]")].find((e) => e.getClientRects().length && /copied/i.test(e.textContent)); return t ? t.textContent.trim() : ""; });
    check("...its toast: “Line copied.” (not the day report's)", /Line copied\./.test(toast) && !/Day report/.test(toast), toast);
    // the keyboard
    await sleep(500);
    await lap.mouse.move(4, 4);
    await lap.focus(BOB);
    await lap.keyboard.down("Shift"); await lap.keyboard.press("F10"); await lap.keyboard.up("Shift");
    await sleep(300);
    m = await menu(lap);
    check("Shift+F10 on the focused row: the same menu, focus on its first item", !!m && m.title === "Bob" && (await lap.evaluate(() => document.activeElement && document.activeElement.id)) === "ctx-pr-player-page", m);
    await lap.keyboard.press("Escape");
    await sleep(500);
    // 📊
    await rightClick(lap, await spot(lap, BOB));
    await pick(lap, "ctx-pr-player-page");
    check("📊 Open Bob's page: Bob's page", (await visible(lap, "view-player-page")) && /Bob/.test(await pageName(lap)), await pageName(lap));

    // ---- Teams ----
    await openPage(lap, "Luc");
    await chip(lap, "player-page-teams-chip");
    const TEAM = '#player-page-teams-list li.player-h2h-row';
    const team = await lap.evaluate((sel) => { const li = document.querySelector(sel); return li && { partners: li.dataset.partners, record: li.querySelector(".player-h2h-record").textContent }; }, TEAM);
    check("Teams: Luc & Cid's row carries the partners (data-partners)", !!team && team.partners === '["Cid"]', team);
    await rightClick(lap, await spot(lap, TEAM));
    m = await menu(lap);
    check("a right click on it: 📊 Cid's page, 🎱 The games with Cid, 📋", !!m && m.title === "Cid" && m.ids.join() === "ctx-pr-player-page,ctx-pr-games-with,ctx-pr-copy" && m.words[1] === "🎱The games with Cid", m);
    await pick(lap, "ctx-pr-games-with");
    const teamTotal = team ? team.record.split("–").map(Number).reduce((a, b) => a + b, 0) : -1;
    const teamRows = await lap.evaluate(() => document.querySelectorAll("#player-stat-detail-list li.player-history-row").length);
    check("🎱 The games with Cid: as many as the row's record (" + teamTotal + ")", (await visible(lap, "player-stat-detail-overlay")) && teamRows === teamTotal && teamTotal === 2, { teamRows, teamTotal });
    await lap.click("#btn-player-stat-detail-close");
    await sleep(500);
    await rightClick(lap, await spot(lap, TEAM));
    await pick(lap, "ctx-pr-copy");
    check("📋 Copy this line: “Luc and Cid 1–1 (50%)”", (await lap.evaluate(() => window.__copied)) === "Luc and Cid 1–1 (50%)", await lap.evaluate(() => window.__copied));

    // ---- Session History ----
    await chip(lap, "player-page-history-chip");
    const SESSION = '#player-page-history-list > li.player-history-row[data-date="' + nights[0] + '"]';
    const sess = await lap.evaluate((sel) => { const li = document.querySelector(sel); return li && { tab: li.tabIndex, opponents: li.dataset.opponents, logRows: li.querySelectorAll(".player-game-log-row[data-ts]").length }; }, SESSION);
    check("Session History: the first night's row carries its date and opponents, its games their ts", !!sess && sess.tab === 0 && sess.opponents === '["Bob","Cid"]' && sess.logRows === 7, sess);
    // a game's line inside it: its own menu
    const GAME = SESSION + " .player-game-log-row";
    await rightClick(lap, await spot(lap, GAME));
    m = await menu(lap);
    check("a game's line: its own menu - 📊 Bob's page, 📋 (not the night's)", !!m && m.title === "8-Ball" && m.ids.join() === "ctx-pr-player-page,ctx-pr-copy" && m.words[0] === "📊Open Bob's page", m);
    await pick(lap, "ctx-pr-copy");
    const line = await lap.evaluate(() => window.__copied);
    check("...📋: the line as it reads, its pieces spaced, no rating numbers", /^\S.* 8-Ball — won by 🏆 Luc$/.test(line || ""), line);
    await sleep(500);
    await rightClick(lap, await spot(lap, SESSION + " .player-history-top"));
    m = await menu(lap);
    if (OUT) await lap.screenshot({ path: path.join(OUT, "player_session_menu.png") });
    check("a right click on the night's row: 📊 Bob, 📊 Cid, 🧊 That night in 3D, 📋", !!m && m.ids.join() === "ctx-pr-player-page,ctx-pr-player-page,ctx-pr-night-3d,ctx-pr-copy" && m.words.join("|") === "📊Open Bob's page|📊Open Cid's page|🧊That night in 🧊 3D|📋Copy this line", m);
    await pick(lap, "ctx-pr-copy");
    const nightLine = await lap.evaluate(() => window.__copied);
    check("...📋: the night as it reads - its date, its wins, who against", (nightLine || "").startsWith(nights[0]) && /wins? · vs Bob and Cid$/.test(nightLine || ""), nightLine);
    await sleep(500);
    await rightClick(lap, await spot(lap, SESSION + " .player-history-top"));
    await pick(lap, "ctx-pr-night-3d");
    await sleep(700);
    const n3 = await lap.evaluate(() => { const p = document.getElementById("night-3d-panel"); const r = p.getBoundingClientRect(); return { collapsed: p.classList.contains("collapsed"), day: document.getElementById("night3d-day").value, top: Math.round(r.top), inView: r.top < innerHeight && r.bottom > 0, empty: !document.getElementById("night3d-empty").classList.contains("hidden") }; });
    if (OUT) await lap.screenshot({ path: path.join(OUT, "player_session_night3d.png") });
    check("🧊 That night in 3D: the page closed, #night-3d-panel unfolded on that night (" + nights[0] + "), in view, drawn", !(await visible(lap, "view-player-page")) && !n3.collapsed && n3.day === nights[0] && n3.inView && !n3.empty, n3);
    // 📈
    await openPage(lap, "Luc");
    await chip(lap, "player-page-h2h-chip");
    await rightClick(lap, await spot(lap, BOB));
    await pick(lap, "ctx-pr-compare");
    const chips = await lap.evaluate(() => [...document.querySelectorAll(".history-player-chip[aria-pressed=true]")].map((b) => b.textContent.trim()).sort());
    check("📈 Compare with Bob in History: #view-history-page, Luc and Bob picked", (await visible(lap, "view-history-page")) && chips.join() === "Bob,Luc", chips);

    // ---- 🧩 Custom without 🧊 ----
    const no3d = await device(LAPTOP, { features: { preset: "custom", off: ["night3d"] } });
    await chip(no3d, "player-page-history-chip");
    await rightClick(no3d, await spot(no3d, SESSION + " .player-history-top"));
    m = await menu(no3d);
    check("🧩 Custom with 🧊 off: the night's menu has no 🧊", !!m && m.ids.join() === "ctx-pr-player-page,ctx-pr-player-page,ctx-pr-copy", m && m.ids);

    // ---- a phone: the two-finger tap ----
    const ph = await device(PHONE);
    await chip(ph, "player-page-h2h-chip");
    const at = await spot(ph, BOB);
    const cdp = await ph.target().createCDPSession();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: Math.round(at.x), y: Math.round(at.y), id: 1 }, { x: Math.round(at.x + 30), y: Math.round(at.y), id: 2 }] });
    await sleep(100);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(400);
    m = await menu(ph);
    if (OUT) await ph.screenshot({ path: path.join(OUT, "player_h2h_menu_phone.png") });
    check("a phone: a two-finger tap on Bob's row opens its menu", !!m && m.title === "Bob" && m.ids.join() === H2H.join(), m);

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
