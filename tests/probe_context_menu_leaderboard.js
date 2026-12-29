// 🖱️ A Leaderboard row's menu (2026-12-29 - js/app.js leaderboardRowContextMenu on js/context-menu.js; the owner: "if
// we use right click and 2 finger, it should open a menu like all the apps do never do an action directly"):
// - Ann, Bob and Cid, 12 games each over three nights, 🧩 Full: a right click on the #2 row opens its menu with its 8
//   items in their order (📊 Open the page, ❓ why here, 🧗 how to climb, 📈 compare in History, 📤 Share as PDF, 📋
//   copy the line, 🔢 rating, 📇 email & phone), each icon shown once; opening it changed nothing;
// - 📊 picked: that player's page; 📈 picked: History with those two players picked (two chips pressed);
// - 📋: the line on the clipboard ("#2 Bob — …"); ❓: the row's own explanation;
// - a phone: a two-finger tap on the #1 row opens its menu; two fingers moved 60 px (a scroll): no menu;
// - "Not ranked yet" (Dee, 6 games): 📊 her page, ⏳ 4 to go (a line, not to pick), 📇; a best team run (Ann & Bob):
//   📊 each one's page;
// - 🧩 Custom with 📈 History graphs off: no 📈 item; a team row (Teams view, the Sharks): 📊 for each of its players, no
//   📈 / rating / contact, and it takes the focus for the menu key;
// - no page errors.
// Its own file server on 4363.   usage: node tests/probe_context_menu_leaderboard.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4363, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ORDER8 = ["ctx-lb-player-page", "ctx-lb-explain", "ctx-lb-climb", "ctx-lb-compare", "ctx-lb-share", "ctx-lb-copy", "ctx-lb-rating", "ctx-lb-contact"];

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
    // a device of its own: three players with 12 games each over three nights (Ann ahead, then Bob, then Cid), the
    // Leaderboard open (features: "full", or a { preset, off } of its own)
    async function device(viewport, features) {
      const ctx = await browser.createBrowserContext();
      await ctx.overridePermissions(BASE, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push("console: " + m.text()); });
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((features) => {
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
        // (each pair 2 games a night for three nights: 12 games each - Ann wins 9, Bob 6, Cid 3)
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
        // (Dee: 6 games against Cid one night - under "Not ranked yet", 4 to go)
        for (let g = 0; g < 6; g++) {
          const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3, 21, 0).getTime() + g * 600000;
          add("Dee", t, g < 2, "Cid");
          add("Cid", t, g >= 2, "Dee");
        }
        localStorage.setItem("poolMasterCounter.playerStats.v1", JSON.stringify(out));
        // (a team run: Ann & Bob, 3 in a row)
        localStorage.setItem("poolMasterCounter.runRecords.v1", JSON.stringify({ teamBest: { "ann|bob": { names: ["Ann", "Bob"], value: 3, ts: new Date(now.getTime() - 2 * 86400000).toISOString(), clubTeam: "Sharks", gameType: "8ball" } } }));
        // (two Club teams, for the Teams view: Ann & Bob the Sharks, Cid the Jets)
        localStorage.setItem("poolMasterCounter.contacts.v1", JSON.stringify({ Ann: { clubTeam: "Sharks" }, Bob: { clubTeam: "Sharks" }, Cid: { clubTeam: "Jets" } }));
        localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
        localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
        localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify(features === "full" ? { preset: "full", off: [] } : features));
      }, features || "full");
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1000);
      await openLeaderboard(page);
      return page;
    }
    const openLeaderboard = async (page) => {
      await page.evaluate(() => document.getElementById("btn-open-leaderboard").click());
      await sleep(600);
    };
    const visible = (page, id) => page.evaluate((id) => { const el = document.getElementById(id); return !!el && !el.classList.contains("hidden") && !!el.getClientRects().length; }, id);
    const menu = (page) => page.evaluate(() => {
      const m = document.getElementById("pmc-context-menu");
      if (!m || !m.getClientRects().length) return null;
      const t = m.querySelector(".pmc-ctx-title");
      return { title: t ? t.textContent.trim() : "", ids: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.id), words: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.textContent.replace(/\s+/g, " ").trim()) };
    });
    // the rows: their names and where the rank sits (a spot with no button on it)
    const rows = (page) => page.evaluate(() => [...document.querySelectorAll("#leaderboard-list li.leaderboard-row")].map((li) => {
      const r = li.querySelector(".leaderboard-rank").getBoundingClientRect();
      return { name: li.querySelector(".leaderboard-name-btn").firstChild.textContent.trim(), x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }));
    const rightClick = async (page, row) => { await page.mouse.click(row.x, row.y, { button: "right" }); await sleep(300); };
    const pick = async (page, id) => { await page.click("#" + id); await sleep(500); };

    // ---- a laptop ----
    const lap = await device(LAPTOP);
    let list = await rows(lap);
    check("the Leaderboard has its three rows", list.length === 3, list);
    const second = list[1], first = list[0];
    const statsBefore = await lap.evaluate(() => localStorage.getItem("poolMasterCounter.playerStats.v1") + localStorage.getItem("poolMasterCounter.ratings.v1"));
    await rightClick(lap, second);
    let m = await menu(lap);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await lap.screenshot({ path: path.join(OUT, "lb_menu_laptop.png") }); }
    check("a right click on the #2 row (" + second.name + ") opens its menu: 8 items in their order", !!m && m.title === second.name && m.ids.join() === ORDER8.join(), m);
    check("...the words: “Open " + second.name + "'s page”, “Compare with " + first.name + " in History”, “Copy this line” - each icon once", !!m && m.words[0] === "📊Open " + second.name + "'s page" && m.words[3] === "📈Compare with " + first.name + " in History" && m.words[5] === "📋Copy this line" && m.words[2] === "🧗How to climb & why here" && m.words[4] === "📤Share as PDF" && m.words[7] === "📇Email & phone", m && m.words);
    check("...opening it changed nothing", (await lap.evaluate(() => localStorage.getItem("poolMasterCounter.playerStats.v1") + localStorage.getItem("poolMasterCounter.ratings.v1"))) === statsBefore);
    await pick(lap, "ctx-lb-player-page");
    const pageName = await lap.evaluate(() => document.getElementById("player-page-name").textContent);
    check("📊 Open " + second.name + "'s page: #view-player-page with that name", (await visible(lap, "view-player-page")) && pageName.indexOf(second.name) !== -1, pageName);
    await lap.evaluate(() => document.getElementById("btn-player-page-back").click());
    await sleep(500);
    if (!(await visible(lap, "view-leaderboard-page"))) await openLeaderboard(lap);
    list = await rows(lap);
    await rightClick(lap, list[1]);
    await pick(lap, "ctx-lb-compare");
    const chips = await lap.evaluate(() => [...document.querySelectorAll(".history-player-chip[aria-pressed=true]")].map((b) => b.textContent.trim()));
    if (OUT) await lap.screenshot({ path: path.join(OUT, "lb_compare_history.png") });
    check("📈 Compare with " + first.name + ": #view-history-page, two players picked - " + second.name + " and " + first.name, (await visible(lap, "view-history-page")) && chips.length === 2 && chips.indexOf(second.name) !== -1 && chips.indexOf(first.name) !== -1, chips);
    await lap.evaluate(() => document.getElementById("btn-history-back").click());
    await sleep(500);
    if (!(await visible(lap, "view-leaderboard-page"))) await openLeaderboard(lap);
    list = await rows(lap);
    await rightClick(lap, list[1]);
    await pick(lap, "ctx-lb-copy");
    const copied = await lap.evaluate(() => navigator.clipboard.readText().catch((e) => "ERR " + e.message));
    check("📋 Copy this line: “#2 " + second.name + " — …” on the clipboard", copied.indexOf("#2 " + second.name + " — ") === 0 && copied.length > 12, copied);
    await sleep(500);
    await rightClick(lap, list[1]);
    await pick(lap, "ctx-lb-explain");
    const explained = await lap.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return !!o && !o.classList.contains("hidden") ? document.getElementById("confirm-modal-message").textContent : ""; });
    check("❓ why here: the row's own explanation, against " + first.name, explained.indexOf(first.name) !== -1 && explained.indexOf(second.name) !== -1, explained.slice(0, 200));
    await lap.keyboard.press("Escape");
    await sleep(300);
    // the keyboard: Shift+F10 on the row's name
    await sleep(500);
    await lap.mouse.move(4, 4);
    await lap.evaluate(() => document.querySelectorAll("#leaderboard-list li.leaderboard-row .leaderboard-name-btn")[1].focus());
    await lap.keyboard.down("Shift"); await lap.keyboard.press("F10"); await lap.keyboard.up("Shift");
    await sleep(300);
    m = await menu(lap);
    check("Shift+F10 on the #2 name: the same menu, focus on its first item", !!m && m.title === second.name && m.ids.length === 8 && (await lap.evaluate(() => document.activeElement && document.activeElement.id)) === "ctx-lb-player-page", m);
    await lap.keyboard.press("Escape");
    // "Not ranked yet": Dee's line
    await sleep(500);
    const dee = await lap.evaluate(() => { const li = [...document.querySelectorAll("#leaderboard-not-ranked-list li.leaderboard-not-ranked-item")].find((x) => x.dataset.name === "Dee"); if (!li) return null; li.scrollIntoView({ block: "center" }); const r = li.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2, tab: li.tabIndex }; });
    check("“Not ranked yet” lists Dee (6 games), her line taking the focus (tabindex 0)", !!dee && dee.tab === 0, dee);
    if (dee) {
      await rightClick(lap, dee);
      m = await menu(lap);
      const toGo = await lap.evaluate(() => { const b = document.getElementById("ctx-lb-to-go"); return b ? b.getAttribute("aria-disabled") : null; });
      check("...a right click on it: 📊 Open Dee's page, ⏳ 4 to go (a line, not to pick), 📇 email & phone", !!m && m.title === "Dee" && m.ids.join() === "ctx-lb-player-page,ctx-lb-to-go,ctx-lb-contact" && m.words[1] === "⏳4 to go" && toGo === "true", { m, toGo });
      await lap.click("#ctx-lb-to-go");
      await sleep(300);
      check("...⏳ picked: nothing happens, the menu stays", !!(await menu(lap)) && !(await visible(lap, "view-player-page")));
      await pick(lap, "ctx-lb-player-page");
      const deePage = await lap.evaluate(() => document.getElementById("player-page-name").textContent);
      check("...📊 picked: Dee's page", (await visible(lap, "view-player-page")) && deePage.indexOf("Dee") !== -1, deePage);
      await lap.evaluate(() => document.getElementById("btn-player-page-back").click());
      await sleep(500);
      if (!(await visible(lap, "view-leaderboard-page"))) await openLeaderboard(lap);
    }

    // ---- a phone: the two-finger tap ----
    const ph = await device(PHONE);
    const cdp = await ph.target().createCDPSession();
    const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    list = await rows(ph);
    const r1 = await ph.evaluate(() => { const r = document.querySelector("#leaderboard-list li.leaderboard-row").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await touch("touchStart", [{ x: Math.round(r1.x - 20), y: Math.round(r1.y), id: 1 }, { x: Math.round(r1.x + 20), y: Math.round(r1.y), id: 2 }]);
    await sleep(100);
    await touch("touchEnd", []);
    await sleep(400);
    m = await menu(ph);
    if (OUT) await ph.screenshot({ path: path.join(OUT, "lb_menu_phone.png") });
    check("a phone: a two-finger tap (40 px apart, 100 ms) on the #1 row opens its menu", !!m && m.title === list[0].name && m.ids[0] === "ctx-lb-player-page", m);
    await ph.keyboard.press("Escape");
    await sleep(700);
    await touch("touchStart", [{ x: Math.round(r1.x - 20), y: Math.round(r1.y), id: 1 }, { x: Math.round(r1.x + 20), y: Math.round(r1.y), id: 2 }]);
    await sleep(40);
    await touch("touchMove", [{ x: Math.round(r1.x - 20), y: Math.round(r1.y - 60), id: 1 }, { x: Math.round(r1.x + 20), y: Math.round(r1.y - 60), id: 2 }]);
    await sleep(40);
    await touch("touchEnd", []);
    await sleep(400);
    check("...two fingers moved 60 px (a scroll): no menu", !(await menu(ph)));

    // ---- 🧩 Custom, 📈 History graphs off ----
    const custom = await device(LAPTOP, { preset: "custom", off: ["historyGraphs"] });
    list = await rows(custom);
    await rightClick(custom, list[1]);
    m = await menu(custom);
    check("🧩 Custom with 📈 History graphs off: no 📈 item, the other 7 there", !!m && m.ids.indexOf("ctx-lb-compare") === -1 && m.ids.join() === ORDER8.filter((id) => id !== "ctx-lb-compare").join(), m && m.ids);
    await custom.keyboard.press("Escape");

    // ---- a team row (the Teams view: the Sharks, Ann & Bob) ----
    await lap.click("#leaderboard-view-teams").catch(() => lap.evaluate(() => document.getElementById("leaderboard-view-teams").click()));
    await sleep(500);
    const team = await lap.evaluate(() => [...document.querySelectorAll("#leaderboard-list li.leaderboard-row")].map((li) => {
      const r = li.querySelector(".leaderboard-rank").getBoundingClientRect();
      return { name: li._pmcLb && li._pmcLb.entry.name, members: li._pmcLb && li._pmcLb.entry.members, tab: li.tabIndex, popup: li.getAttribute("aria-haspopup"), x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }).find((t) => t.name === "Sharks"));
    check("the Teams view has the Sharks (Ann & Bob), their row taking the focus (tabindex 0, aria-haspopup=menu)", !!team && (team.members || []).join() === "Ann,Bob" && team.tab === 0 && team.popup === "menu", team);
    if (team) {
      await sleep(500);
      await rightClick(lap, team);
      m = await menu(lap);
      check("...its menu: 📊 Ann's page and 📊 Bob's page, ❓, 🧗, 📤, 📋 - no 📈, no rating, no contact", !!m && m.title === "Sharks" && m.ids.join() === "ctx-lb-player-page,ctx-lb-player-page,ctx-lb-explain,ctx-lb-climb,ctx-lb-share,ctx-lb-copy" && m.words[0] === "📊Open Ann's page" && m.words[1] === "📊Open Bob's page", m);
      await lap.keyboard.press("Escape");
      await sleep(500);
      await lap.mouse.move(4, 4);
      await lap.evaluate(() => [...document.querySelectorAll("#leaderboard-list li.leaderboard-row")].find((li) => li._pmcLb && li._pmcLb.entry.name === "Sharks").focus());
      await lap.keyboard.press("ContextMenu");
      await sleep(300);
      m = await menu(lap);
      check("...the menu key on the focused team row: the same menu", !!m && m.title === "Sharks", m);
      await lap.keyboard.press("Escape");
    }
    // the Teams view's best team runs: Ann & Bob's line
    await sleep(500);
    const run = await lap.evaluate(() => { const li = document.querySelector("#leaderboard-team-runs-list li.leaderboard-team-run"); if (!li) return null; li.scrollIntoView({ block: "center" }); const r = li.getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2, names: li.dataset.names }; });
    check("the best team runs list Ann & Bob's run (data-names)", !!run && run.names === JSON.stringify(["Ann", "Bob"]), run);
    if (run) {
      await rightClick(lap, run);
      m = await menu(lap);
      check("...a right click on it: 📊 Open Ann's page, 📊 Open Bob's page", !!m && m.title === "Ann & Bob" && m.ids.join() === "ctx-lb-player-page,ctx-lb-player-page" && m.words[1] === "📊Open Bob's page", m);
      await pick(lap, "ctx-lb-player-page");
      check("...the first picked: Ann's page", (await visible(lap, "view-player-page")) && (await lap.evaluate(() => document.getElementById("player-page-name").textContent)).indexOf("Ann") !== -1);
    }

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
