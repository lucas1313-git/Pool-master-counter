// 🖱️ A player's page, on their name (2026-12-29 - js/app.js playerPageContextMenu on js/context-menu.js; the owner: "if
// we use right click and 2 finger, it should open a menu like all the apps do never do an action directly"):
// - Ann, Bob and Cid with 12 games each, 🧩 Full, English: a right click on Bob's name (h1#player-page-name, tabindex 0)
//   opens its menu - 📇 email & phone, 🔢 rating, 🏅 achievements, 📈 Show in History, 📤 Share as PDF, 📊 CSV, 💾 save
//   to history, 🗑️ Reset Stats (danger, last); opening it changed nothing; the ▾ switcher (a select) keeps the browser's
//   menu;
// - 📈 Show in History: #view-history-page with one chip pressed (Bob); 🏅: the achievements; 🗑️: asks first, Cancel
//   leaves his stats as they were; Shift+F10 on the name: the same menu;
// - French: 🌐 the name in this language joins, third;
// - 🧩 Custom without 📇 contacts: no 📇; a phone: a two-finger tap on the name opens it;
// - no page errors.
// Its own file server on 4364.   usage: node tests/probe_context_menu_player_page.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4364, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FULL = ["ctx-pp-contact", "ctx-pp-rating", "ctx-pp-achievements", "ctx-pp-history", "ctx-pp-share", "ctx-pp-csv", "ctx-pp-save", "ctx-pp-reset"];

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
    const LAPTOP = { width: 1280, height: 800 };
    // a device of its own: Ann, Bob and Cid with 12 games each over three nights, Bob's page open (opts: features, lang)
    async function device(viewport, opts) {
      opts = opts || {};
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push("console: " + m.text()); });
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((opts) => {
        localStorage.clear();
        const out = {}, now = new Date();
        const dayOf = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        const add = (name, ts, won, opp) => {
          const log = (out[name] = out[name] || { name, sessions: [] });
          const day = dayOf(new Date(ts));
          let s = log.sessions.find((x) => x.date === day);
          if (!s) log.sessions.push((s = { date: day, wins: 0, gamesWon: [], opponents: [], games: [] }));
          s.games.push({ ts: new Date(ts).toISOString(), gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", result: won ? "won" : "lost", winnerNames: [won ? name : opp], opponentNames: [opp], teammateNames: [], isTeam: false });
          if (won) s.wins += 1;
        };
        const plan = [["Ann", "Bob", [1, 1, 0, 1, 1, 0]], ["Ann", "Cid", [1, 1, 1, 0, 1, 1]], ["Bob", "Cid", [1, 0, 1, 1, 0, 1]]];
        [6, 4, 2].forEach((ago, night) => {
          plan.forEach(([a, b, wins], pi) => {
            for (let g = 0; g < 2; g++) {
              const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 20, 0).getTime() + (pi * 2 + g) * 600000;
              const aWon = !!wins[night * 2 + g];
              add(a, t, aWon, b);
              add(b, t, !aWon, a);
            }
          });
        });
        localStorage.setItem("poolMasterCounter.playerStats.v1", JSON.stringify(out));
        localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
        localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
        localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify(opts.features || { preset: "full", off: [] }));
        if (opts.lang) localStorage.setItem("poolMasterCounter.language.v1", opts.lang);
      }, opts);
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1000);
      await openBob(page);
      return page;
    }
    // Bob's page, from the Leaderboard's row
    const openBob = async (page) => {
      await page.evaluate(() => document.getElementById("btn-open-leaderboard").click());
      await sleep(500);
      await page.evaluate(() => [...document.querySelectorAll("#leaderboard-list .leaderboard-name-btn")].find((b) => /Bob/.test(b.textContent)).click());
      await sleep(600);
    };
    const visible = (page, id) => page.evaluate((id) => { const el = document.getElementById(id); return !!el && !el.classList.contains("hidden") && !!el.getClientRects().length; }, id);
    const menu = (page) => page.evaluate(() => {
      const m = document.getElementById("pmc-context-menu");
      if (!m || !m.getClientRects().length) return null;
      const t = m.querySelector(".pmc-ctx-title");
      return { title: t ? t.textContent.trim() : "", ids: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.id), words: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.textContent.replace(/\s+/g, " ").trim()), danger: [...m.querySelectorAll(".pmc-ctx-item.is-danger")].map((b) => b.id) };
    });
    // the name's words (a spot clear of the rating badge and ✏️ beside it)
    const nameSpot = (page) => page.evaluate(() => { const h = document.getElementById("player-page-name"); const r = document.createRange(); r.selectNodeContents(h.firstChild || h); const b = (h.firstChild && h.firstChild.nodeType === 3 ? r : h).getBoundingClientRect(); return { x: b.left + Math.min(12, b.width / 2), y: b.top + b.height / 2 }; });
    const rightClick = async (page, at) => { await page.mouse.click(at.x, at.y, { button: "right" }); await sleep(300); };
    const pick = async (page, id) => { await page.click("#" + id); await sleep(500); };
    const statsOf = (page) => page.evaluate(() => localStorage.getItem("poolMasterCounter.playerStats.v1"));

    // ---- a laptop, English ----
    const lap = await device(LAPTOP);
    check("Bob's page is open", (await visible(lap, "view-player-page")) && /Bob/.test(await lap.$eval("#player-page-name", (e) => e.textContent)));
    const h1 = await lap.evaluate(() => { const h = document.getElementById("player-page-name"); return { tab: h.tabIndex, popup: h.getAttribute("aria-haspopup") }; });
    check("its name takes the focus (tabindex 0, aria-haspopup=menu)", h1.tab === 0 && h1.popup === "menu", h1);
    const before = await statsOf(lap);
    await rightClick(lap, await nameSpot(lap));
    let m = await menu(lap);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await lap.screenshot({ path: path.join(OUT, "player_page_menu.png") }); }
    check("a right click on Bob's name: his menu, its items in their order - 🗑️ Reset Stats last, in red", !!m && m.title === "Bob" && m.ids.join() === FULL.join() && m.danger.join() === "ctx-pp-reset", m);
    check("...the words: “Edit rating for Bob”, “Show in History”, “Share as PDF”, “Export as Excel (CSV)” - each icon once", !!m && m.words[1] === "🔢Edit rating for Bob" && m.words[3] === "📈Show in History" && m.words[4] === "📤Share as PDF" && m.words[5] === "📊Export as Excel (CSV)" && m.words[6] === "💾Save to history", m && m.words);
    check("...opening it changed nothing", (await statsOf(lap)) === before);
    await lap.keyboard.press("Escape");
    await sleep(500);
    // the switcher: a select - the browser's own menu
    const sw = await lap.evaluate(() => { const s = document.getElementById("player-page-switcher"); const r = s.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; });
    if (sw) {
      await lap.evaluate(() => { window.__cmPrevented = null; window.addEventListener("contextmenu", (e) => { window.__cmPrevented = e.defaultPrevented; }, { once: true }); });
      await lap.mouse.click(sw.x, sw.y, { button: "right" });
      await sleep(300);
      check("the ▾ switcher (a select): no menu of ours, the browser's left alone", !(await menu(lap)) && (await lap.evaluate(() => window.__cmPrevented)) === false, await lap.evaluate(() => window.__cmPrevented));
      await lap.keyboard.press("Escape");
    }
    // 🏅
    await sleep(500);
    await rightClick(lap, await nameSpot(lap));
    await pick(lap, "ctx-pp-achievements");
    check("🏅 Achievements: Bob's achievements", (await visible(lap, "achievements-modal-overlay")) && /Bob/.test(await lap.$eval("#achievements-modal-title", (e) => e.textContent)));
    await lap.evaluate(() => document.getElementById("achievements-modal-overlay").classList.add("hidden"));
    // 🗑️ asks first
    await sleep(500);
    await rightClick(lap, await nameSpot(lap));
    await pick(lap, "ctx-pp-reset");
    const asked = await visible(lap, "confirm-modal-overlay");
    if (asked) { await lap.click("#btn-confirm-modal-cancel"); await sleep(300); }
    check("🗑️ Reset Stats: asks first; Cancel leaves his stats as they were", asked && (await statsOf(lap)) === before);
    // 📊 the CSV - from the menu, and from the page's own button (the same downloadPlayerStatsCsv)
    const dl = fs.mkdtempSync(path.join(require("os").tmpdir(), "pmc-csv-"));
    const cdpLap = await lap.target().createCDPSession();
    await cdpLap.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dl });
    await sleep(500);
    await rightClick(lap, await nameSpot(lap));
    await pick(lap, "ctx-pp-csv");
    await sleep(800);
    const viaMenu = fs.readdirSync(dl).filter((f) => /^pool-master-counter-player-stats-bob-.*\.csv$/.test(f));
    viaMenu.forEach((f) => fs.unlinkSync(path.join(dl, f)));
    await lap.evaluate(() => document.getElementById("btn-player-page-csv").click());
    await sleep(800);
    const viaButton = fs.readdirSync(dl).filter((f) => /^pool-master-counter-player-stats-bob-.*\.csv$/.test(f));
    const csvText = viaButton.length ? fs.readFileSync(path.join(dl, viaButton[0]), "utf8") : "";
    check("📊 Export as Excel (CSV): Bob's spreadsheet downloads - from the menu and from the page's button", viaMenu.length === 1 && viaButton.length === 1 && /Cid|Ann/.test(csvText), { viaMenu, viaButton, csv: csvText.slice(0, 120) });
    fs.rmSync(dl, { recursive: true, force: true });
    // the keyboard
    await sleep(500);
    await lap.mouse.move(4, 4);
    await lap.focus("#player-page-name");
    await lap.keyboard.down("Shift"); await lap.keyboard.press("F10"); await lap.keyboard.up("Shift");
    await sleep(300);
    m = await menu(lap);
    check("Shift+F10 on the name: the same menu, focus on its first item", !!m && m.title === "Bob" && (await lap.evaluate(() => document.activeElement && document.activeElement.id)) === "ctx-pp-contact", m);
    await lap.keyboard.press("Escape");
    // 📈
    await sleep(500);
    await rightClick(lap, await nameSpot(lap));
    await pick(lap, "ctx-pp-history");
    const chips = await lap.evaluate(() => [...document.querySelectorAll(".history-player-chip[aria-pressed=true]")].map((b) => b.textContent.trim()));
    check("📈 Show in History: #view-history-page, one chip pressed - Bob", (await visible(lap, "view-history-page")) && chips.join() === "Bob", chips);

    // ---- French: 🌐 the name in this language ----
    const fr = await device(LAPTOP, { lang: "french" });
    await rightClick(fr, await nameSpot(fr));
    m = await menu(fr);
    check("French: 🌐 the name in this language joins, third", !!m && m.ids[2] === "ctx-pp-translated-name" && m.ids.length === FULL.length + 1, m);
    await pick(fr, "ctx-pp-translated-name");
    check("...picked: the box for Bob's name in French", (await visible(fr, "confirm-modal-overlay")) && /Bob/.test(await fr.$eval("#confirm-modal-message", (e) => e.textContent)));

    // ---- 🧩 Custom without 📇 contacts ----
    const noContacts = await device(LAPTOP, { features: { preset: "custom", off: ["contacts"] } });
    await rightClick(noContacts, await nameSpot(noContacts));
    m = await menu(noContacts);
    check("🧩 Custom with 📇 contacts off: no 📇, the rest there", !!m && m.ids.join() === FULL.filter((id) => id !== "ctx-pp-contact").join(), m && m.ids);

    // ---- a phone: the two-finger tap ----
    const ph = await device(PHONE);
    const cdp = await ph.target().createCDPSession();
    const at = await nameSpot(ph);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: Math.round(at.x), y: Math.round(at.y), id: 1 }, { x: Math.round(at.x + 30), y: Math.round(at.y), id: 2 }] });
    await sleep(100);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(400);
    m = await menu(ph);
    if (OUT) await ph.screenshot({ path: path.join(OUT, "player_page_menu_phone.png") });
    check("a phone: a two-finger tap on Bob's name opens his menu", !!m && m.title === "Bob" && m.ids[0] === "ctx-pp-contact", m);

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
