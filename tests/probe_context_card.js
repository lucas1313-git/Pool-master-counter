// 🖱️ A score card's menu (2026-12-29 - js/app.js cardContextMenu on js/context-menu.js; the owner: "if we use right
// click and 2 finger, it should open a menu like all the apps do never do an action directly"):
// - a laptop (1280x800), Ann and Bob at the table in 8-Ball, Cid waiting, Ann one win up: a right click on Ann's card
//   opens #pmc-context-menu, titled with her name, its items in their order - ⇄ Switch Player, − take back, ＋ add a
//   win, ✏️ Fix a score, then ✏️ Rename, 🏷️ Nickname, 📊 her page, 🔢 her rating, 📇 email & phone, then ↕️ Arrange,
//   👥 Players; Bob's has no − (no win yet); nothing happened by opening it; ⇄ picked: the "who plays instead" sheet;
//   Escape: closed with nothing done, focus back on the card's number; after a rack, ↩ Undo is in it; Shift+F10 on the
//   number and on ⇄ (both aria-haspopup="menu"): the menu under the button; 🏷️ Nickname…: a box, the board shows it;
// - a phone (390x844, touch): a two-finger tap on Bob's + opens his card's menu at the fingers' midpoint - no rack, no
//   "hold to score" toast; one finger on the + still says "Hold for half a second to score"; a finger on each card:
//   the board's menu (a stand-in registered here - the board's own comes later), not a card's;
// - 🍺 the bar board: the same menu on a card (a right click, and a two-finger tap on its +);
// - 🌱 Basic: ⇄, −, ＋, ✏️ Fix a score, 👥 Players only - no rename, nickname, page, rating, contact or arrange;
// - a team card (Ann & Bob against Cid & Dee): ⇄ and 📊 once for each of its players, − for the team one win up;
// - a guest's device (body.network-guest-mode): nothing that changes the game - 📊, 📇 and 👥 stay;
// - no page errors.
// Its own file server on 4361.   usage: node tests/probe_context_card.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4361, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ann and Bob at the table, Cid waiting, Ann one win up (teams: Ann & Bob on A, Cid & Dee on B - A one win up)
function board(teams) {
  const p = (name, playing, teamId) => Object.assign({ id: name.toLowerCase(), name: name, playing: playing, balls: 0 }, teamId ? { teamId: teamId } : {});
  return JSON.stringify({
    players: teams ? [p("Ann", true, "A"), p("Bob", true, "A"), p("Cid", true, "B"), p("Dee", true, "B")] : [p("Ann", true), p("Bob", true), p("Cid", false)],
    playerWins: teams ? { ann: 1, bob: 1 } : { ann: 1 }, teamWins: teams ? { A: 1 } : {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 1,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: teams ? "teams" : "individual", queueEnabled: false }, raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 }
  });
}
// every item a card's menu can hold, in its order
const ORDER = ["ctx-card-switch", "ctx-card-sit-out", "ctx-card-take-back", "ctx-card-add-win", "ctx-card-fix-score", "ctx-card-undo", "ctx-card-rename", "ctx-card-nickname", "ctx-card-player-page", "ctx-card-rating", "ctx-card-contact", "ctx-card-arrange", "ctx-card-players"];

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
    // a device of its own with this board on it (opts: bar - the 🍺 bar board; basic - 🌱 Basic; teams)
    async function device(viewport, opts) {
      opts = opts || {};
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push("console: " + m.text()); });
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        [STATE]: board(opts.teams), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, opts.bar ? { "poolMasterCounter.barMode.v1": "1" } : {}, opts.basic ? { "poolMasterCounter.features.v1": JSON.stringify({ preset: "basic", off: [] }) } : { "poolMasterCounter.features.v1": JSON.stringify({ preset: "full", off: [] }) }));
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1200);
      await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(500);
      return page;
    }
    // the menu up now: its title, its items' ids and words, where it is, what has the focus
    const menu = (page) => page.evaluate(() => {
      const m = document.getElementById("pmc-context-menu");
      if (!m || !m.getClientRects().length) return null;
      const r = m.getBoundingClientRect(), t = m.querySelector(".pmc-ctx-title");
      return { title: t ? t.textContent.trim() : "", ids: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.id), words: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.textContent.replace(/\s+/g, " ").trim()),
        left: r.left, top: r.top, right: r.right, bottom: r.bottom, focused: document.activeElement && (document.activeElement.id || document.activeElement.className) };
    });
    const ordered = (ids) => ids.every((id, i) => i === 0 || ORDER.indexOf(ids[i - 1]) <= ORDER.indexOf(id));
    // a card's spots: its plain part (left edge, half-way down), its number, its +, its ⇄
    const card = (page, name) => page.evaluate((name) => {
      const c = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => (c.querySelector(".player-name").textContent || "").indexOf(name) !== -1);
      const mid = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
      const r = c.getBoundingClientRect();
      return { x: r.left + Math.min(16, r.width * 0.08), y: r.top + r.height * 0.5, number: mid(c.querySelector(".stat-value")), plus: mid(c.querySelector(".card-plus-zone .btn-ball.plus")), swap: mid(c.querySelector(".card-swap-btn")) };
    }, name);
    // (the card by the name it shows - the app gives the players ids of its own as it loads)
    const focusOn = (page, name, sel) => page.evaluate((name, sel) => { const c = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => (c.querySelector(".player-name").textContent || "").indexOf(name) !== -1); c.querySelector(sel).focus(); }, name, sel);
    const saved = (page) => page.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); return { games: s.gameHistory.length, wins: JSON.stringify(s.playerWins), playing: s.players.filter((p) => p.playing).map((p) => p.name).join() }; }, STATE);
    const toast = (page) => page.evaluate(() => [...document.querySelectorAll(".toast, #toast, .action-toast, [class*=toast]")].filter((t) => t.getClientRects().length).map((t) => t.textContent.trim()).join(" | "));
    const shown = (page, id) => page.evaluate((id) => { const el = document.getElementById(id); return !!el && !el.classList.contains("hidden") && !!el.getClientRects().length; }, id);
    const pick = async (page, id) => { await page.click("#" + id); await sleep(250); };

    // ---- (a) a laptop: the right click ----
    const lap = await device(LAPTOP);
    const before = await saved(lap);
    let ann = await card(lap, "Ann");
    await lap.mouse.click(ann.x, ann.y, { button: "right" });
    await sleep(300);
    let m = await menu(lap);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await lap.screenshot({ path: path.join(OUT, "card_menu_laptop.png") }); }
    const fullAnn = ["ctx-card-switch", "ctx-card-take-back", "ctx-card-add-win", "ctx-card-fix-score", "ctx-card-rename", "ctx-card-nickname", "ctx-card-player-page", "ctx-card-rating", "ctx-card-contact", "ctx-card-arrange", "ctx-card-players"];
    check("a laptop: a right click on Ann's card opens the menu titled “Ann”, its items in their order", !!m && m.title === "Ann" && m.ids.join() === fullAnn.join() && ordered(m.ids), m);
    check("...their words: “Take back Ann's last win”, “Add a win for Ann”, “Ann's page”, “Edit rating for Ann”", !!m && m.words.some((w) => /Take back Ann's last win/.test(w)) && m.words.some((w) => /Add a win for Ann/.test(w)) && m.words.some((w) => /Ann's page/.test(w)) && m.words.some((w) => /Edit rating for Ann/.test(w)), m && m.words);
    check("...no 🪑 sits out (two at the table) and no ↩ Undo (nothing to undo yet)", !!m && m.ids.indexOf("ctx-card-sit-out") === -1 && m.ids.indexOf("ctx-card-undo") === -1, m && m.ids);
    check("...opening it changed nothing", JSON.stringify(await saved(lap)) === JSON.stringify(before), { before, after: await saved(lap) });
    await pick(lap, "ctx-card-switch");
    check("⇄ Switch Player: the “who plays instead” sheet, for Ann", await shown(lap, "bench-sheet-overlay") && /Ann/.test(await lap.$eval("#bench-sheet-title", (e) => e.textContent)), await lap.$eval("#bench-sheet-title", (e) => e.textContent));
    await lap.evaluate(() => document.getElementById("bench-sheet-overlay").classList.add("hidden"));
    const bob = await card(lap, "Bob");
    await lap.mouse.click(bob.x, bob.y, { button: "right" });
    await sleep(300);
    m = await menu(lap);
    check("Bob's card: his name, no − (no win yet), ＋ there", !!m && m.title === "Bob" && m.ids.indexOf("ctx-card-take-back") === -1 && m.ids.indexOf("ctx-card-add-win") !== -1, m);
    await lap.keyboard.press("Escape");
    await sleep(150);
    // (from the number: a right click on it - the focus there before - Escape puts it back)
    ann = await card(lap, "Ann");
    await focusOn(lap, "Ann", ".stat-value");
    await lap.mouse.click(ann.number.x, ann.number.y, { button: "right" });
    await sleep(300);
    const opened = !!(await menu(lap));
    await lap.keyboard.press("Escape");
    await sleep(150);
    const afterEsc = await lap.evaluate(() => ({ menu: !!document.getElementById("pmc-context-menu") && !!document.getElementById("pmc-context-menu").getClientRects().length, focus: document.activeElement && document.activeElement.className, card: document.activeElement && document.activeElement.closest(".player-panel") && document.activeElement.closest(".player-panel").querySelector(".player-name").textContent, bench: !document.getElementById("bench-sheet-overlay").classList.contains("hidden") }));
    check("a right click on Ann's number, then Escape: closed, nothing done, focus back on her card's number", opened && !afterEsc.menu && /stat-value/.test(afterEsc.focus || "") && /Ann/.test(afterEsc.card || "") && !afterEsc.bench && JSON.stringify(await saved(lap)) === JSON.stringify(before), afterEsc);
    // the keyboard: Shift+F10 on the number, the ContextMenu key on ⇄
    const haspopup = await lap.evaluate(() => { const c = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Ann/.test(c.querySelector(".player-name").textContent)); return [c.querySelector(".stat-value").getAttribute("aria-haspopup"), c.querySelector(".card-swap-btn").getAttribute("aria-haspopup")].join(); });
    check("the card's number and ⇄ say aria-haspopup=“menu”", haspopup === "menu,menu", haspopup);
    await sleep(500); // (the component lets a second open pass only 500 ms after the first - its de-duplication)
    await lap.mouse.move(4, 4); // (the pointer off the card: an item under it would take the focus, as in any menu)
    await focusOn(lap, "Ann", ".stat-value");
    await lap.keyboard.down("Shift"); await lap.keyboard.press("F10"); await lap.keyboard.up("Shift");
    await sleep(300);
    m = await menu(lap);
    // (under the number - or over it, the menu being too tall for the room below)
    check("Shift+F10 on Ann's number: her menu, at the number's left edge, under it or over it, focus on ⇄", !!m && m.title === "Ann" && Math.abs(m.left - ann.number.left) <= 2 && (Math.abs(m.top - ann.number.bottom) <= 10 || m.top <= ann.number.top + 2) && m.bottom <= 800 && m.focused === "ctx-card-switch", { m, number: ann.number });
    await lap.keyboard.press("Escape");
    await sleep(150);
    await sleep(500);
    await focusOn(lap, "Bob", ".card-swap-btn");
    await lap.keyboard.press("ContextMenu");
    await sleep(300);
    m = await menu(lap);
    check("the ContextMenu key on Bob's ⇄: his menu, at the button's left edge, under it or over it", !!m && m.title === "Bob" && Math.abs(m.left - bob.swap.left) <= 2 && (Math.abs(m.top - bob.swap.bottom) <= 10 || m.top <= bob.swap.top + 2), { m, swap: bob.swap });
    await lap.keyboard.press("Escape");
    await sleep(150);
    // 🏷️ a nickname typed in its box
    await sleep(500);
    await lap.mouse.click(ann.x, ann.y, { button: "right" });
    await sleep(300);
    await pick(lap, "ctx-card-nickname");
    const box = await lap.evaluate(() => { const i = document.getElementById("confirm-modal-input"); const o = document.getElementById("confirm-modal-overlay"); return { open: !!o && !o.classList.contains("hidden"), input: !!i && !i.classList.contains("hidden") && !!i.getClientRects().length }; });
    if (box.input) { await lap.evaluate(() => { document.getElementById("confirm-modal-input").value = "Annie"; }); await lap.click("#btn-confirm-modal-ok"); await sleep(400); }
    const annName = await lap.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2 .player-name")].map((n) => n.textContent).join(" | "));
    check("🏷️ Nickname…: a box; “Annie” typed - the card shows Annie", box.open && box.input && /Annie/.test(annName), { box, annName });
    // ↩ after a rack (Bob wins one - his +)
    const bobPlus = (await card(lap, "Bob")).plus;
    await lap.mouse.click(bobPlus.x, bobPlus.y);
    await sleep(900);
    await lap.evaluate(() => { const b = document.querySelector(".win-banner .btn, #win-banner button"); if (b && b.getClientRects().length && /next|ok|continue/i.test(b.textContent)) b.click(); });
    await sleep(300);
    const afterRack = await saved(lap);
    ann = await card(lap, "Ann");
    await lap.mouse.click(ann.x, ann.y, { button: "right" });
    await sleep(300);
    m = await menu(lap);
    check("after a rack (Bob's): ↩ Undo is in the menu, after ✏️ Fix a score", afterRack.games === before.games + 1 && !!m && m.ids.indexOf("ctx-card-undo") === m.ids.indexOf("ctx-card-fix-score") + 1, { afterRack, m });
    await lap.keyboard.press("Escape");
    await sleep(150);
    // a guest's device: nothing that changes the game
    await lap.evaluate(() => document.body.classList.add("network-guest-mode"));
    await lap.mouse.click(ann.x, ann.y, { button: "right" });
    await sleep(300);
    m = await menu(lap);
    // (📇 her email and phone stay, as the ☰ Menu's 📇 Contact Sheet does there - not the game)
    check("a guest's device: 📊 her page, 📇 email & phone, 👥 Players - nothing that changes the game", !!m && m.ids.join() === "ctx-card-player-page,ctx-card-contact,ctx-card-players", m && m.ids);
    await lap.keyboard.press("Escape");
    await lap.evaluate(() => document.body.classList.remove("network-guest-mode"));

    // ---- (b) a phone: the two-finger tap ----
    const ph = await device(PHONE);
    const phBefore = await saved(ph);
    const cdp = await ph.target().createCDPSession();
    const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    let bobP = await card(ph, "Bob");
    const p1 = { x: Math.round(bobP.plus.x - 25), y: Math.round(bobP.plus.y - 8), id: 1 }, p2 = { x: Math.round(bobP.plus.x + 25), y: Math.round(bobP.plus.y + 8), id: 2 };
    const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    await touch("touchStart", [p1, p2]);
    await sleep(90);
    await touch("touchEnd", []);
    await sleep(700); // (longer than the half-second hold: nothing armed under it)
    m = await menu(ph);
    if (OUT) await ph.screenshot({ path: path.join(OUT, "card_menu_phone.png") });
    const atMid = !!m && (Math.abs(m.left - mid.x) <= 4 || Math.abs(m.right - mid.x) <= 4) && (Math.abs(m.top - mid.y) <= 4 || Math.abs(m.bottom - mid.y) <= 4);
    check("a phone: a two-finger tap on Bob's + opens Bob's card menu at the fingers' midpoint", !!m && m.title === "Bob" && atMid, { m, mid });
    const phAfter = await saved(ph);
    check("...no rack scored, no “hold to score” toast, nothing armed", JSON.stringify(phAfter) === JSON.stringify(phBefore) && !/Hold for half a second/.test(await toast(ph)) && (await ph.evaluate(() => document.querySelectorAll(".hold-arming").length)) === 0, { phBefore, phAfter, toast: await toast(ph) });
    await ph.keyboard.press("Escape");
    await sleep(200);
    bobP = await card(ph, "Bob");
    await ph.touchscreen.tap(bobP.plus.x, bobP.plus.y);
    await sleep(250);
    check("...one finger tapping the + still says “Hold for half a second to score” (and scores nothing)", /Hold for half a second/.test(await toast(ph)) && (await saved(ph)).games === phBefore.games, { toast: await toast(ph), saved: await saved(ph) });
    await sleep(2500); // (the toast gone)
    // a finger on each card: the board's menu - a stand-in for the board's own, which comes later
    await ph.evaluate(() => {
      window.__boardStandIn = PMCContextMenu.register({ selector: "#scoreboard, #board-topbar, #board-status", kind: "board", build: () => ({ title: "Board stand-in", items: [{ id: "ctx-board-test", label: "Board test", run: () => {} }] }) });
    });
    const annP = await card(ph, "Ann");
    bobP = await card(ph, "Bob");
    await touch("touchStart", [{ x: Math.round(annP.x + 20), y: Math.round(annP.y), id: 1 }, { x: Math.round(bobP.x + 20), y: Math.round(bobP.y), id: 2 }]);
    await sleep(90);
    await touch("touchEnd", []);
    await sleep(400);
    m = await menu(ph);
    check("...a finger on Ann's card and one on Bob's: the board's menu, not a card's", !!m && m.title === "Board stand-in" && m.ids.join() === "ctx-board-test", m);
    await ph.keyboard.press("Escape");
    await sleep(150);
    check("...and still nothing scored", JSON.stringify(await saved(ph)) === JSON.stringify(phBefore), await saved(ph));

    // ---- (c) 🍺 the bar board ----
    const bar = await device(LAPTOP, { bar: true });
    const barBefore = await saved(bar);
    let barAnn = await card(bar, "Ann");
    await bar.mouse.click(barAnn.x, barAnn.y, { button: "right" });
    await sleep(300);
    m = await menu(bar);
    if (OUT) await bar.screenshot({ path: path.join(OUT, "card_menu_bar.png") });
    check("🍺 the bar board (a laptop): a right click on Ann's card opens the same menu", !!m && m.title === "Ann" && m.ids.join() === fullAnn.join(), m);
    await bar.keyboard.press("Escape");
    await sleep(150);
    if (barAnn.plus) {
      await bar.mouse.click(barAnn.plus.x, barAnn.plus.y, { button: "right" });
      await sleep(300);
      m = await menu(bar);
      check("...a right click on her + (held, it would score): the menu, nothing scored", !!m && m.title === "Ann" && JSON.stringify(await saved(bar)) === JSON.stringify(barBefore), { m, saved: await saved(bar) });
      await bar.keyboard.press("Escape");
    }
    const barPh = await device(PHONE, { bar: true });
    const barPhBefore = await saved(barPh);
    const cdp2 = await barPh.target().createCDPSession();
    const bp = (await card(barPh, "Bob")).plus;
    await cdp2.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: Math.round(bp.x - 20), y: Math.round(bp.y), id: 1 }, { x: Math.round(bp.x + 20), y: Math.round(bp.y), id: 2 }] });
    await sleep(90);
    await cdp2.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(700);
    m = await menu(barPh);
    check("🍺 the bar board (a phone): a two-finger tap on Bob's + - his menu, no rack", !!m && m.title === "Bob" && JSON.stringify(await saved(barPh)) === JSON.stringify(barPhBefore), { m, saved: await saved(barPh) });

    // ---- (d) 🌱 Basic ----
    const basic = await device(LAPTOP, { basic: true });
    const bAnn = await card(basic, "Ann");
    await basic.mouse.click(bAnn.x, bAnn.y, { button: "right" });
    await sleep(300);
    m = await menu(basic);
    check("🌱 Basic: ⇄, −, ＋, ✏️ Fix a score, 👥 Players - nothing else", !!m && m.ids.join() === "ctx-card-switch,ctx-card-take-back,ctx-card-add-win,ctx-card-fix-score,ctx-card-players", m && m.ids);

    // ---- a team card ----
    const team = await device(LAPTOP, { teams: true });
    const tCard = await team.evaluate(() => { const c = document.querySelector("#scoreboard .player-panel.card-v2.team-card[data-team-id=A]"); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + 16, y: r.top + r.height * 0.5 }; });
    if (tCard) {
      await team.mouse.click(tCard.x, tCard.y, { button: "right" });
      await sleep(300);
      m = await menu(team);
      const n = (id) => m ? m.ids.filter((x) => x === id).length : 0;
      check("a team card (Ann & Bob, one win up): titled with both, ⇄ and 📊 once for each, − for the team, no rename or rating", !!m && /Ann/.test(m.title) && /Bob/.test(m.title) && n("ctx-card-switch") === 2 && n("ctx-card-player-page") === 2 && n("ctx-card-take-back") === 1 && n("ctx-card-rename") === 0 && n("ctx-card-rating") === 0 && ordered(m.ids), m);
      await team.keyboard.press("Escape");
    } else check("a team card on the board", false, "no .team-card[data-team-id=A]");

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
