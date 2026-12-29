// 🖱️ The right-click / two-finger-tap menu (2026-12-28, the owner: "if we use right click and 2 finger, it should open a
// menu like all the apps do never do an action directly"; "for a tablet or phone right click should be a 2 finger
// click"), js/context-menu.js (window.PMCContextMenu) with a test menu registered on the score cards (the app's own
// menus come later - the probe registers its own three items: one checked, one danger):
// - a laptop (1280x800): a right click on Ann's card opens #pmc-context-menu (role="menu", three menuitems, the
//   contextmenu event defaultPrevented) inside the viewport; at a card's bottom-right corner it flips and stays inside;
//   focus on the first item, ArrowDown moves it, Enter runs the item and closes, focus back where it was; Escape closes
//   with nothing run;
// - inputs and selected text keep the browser's own menu (👥 the players sheet's box; a triple-clicked name);
// - the keyboard: Shift+F10 and the ContextMenu key on a focused number open it under that button;
// - a phone (390x844, touch): a two-finger tap on Bob's card opens it at the midpoint - no "hold to score" toast, no
//   .hold-arming left, no game won, no click on the +; a second finger landing late, two fingers moved 30 px, one
//   finger: no menu; a contextmenu 100 ms after the tap: still one menu;
// - an iPad's trackpad (a plain contextmenu event): one menu; another 200 ms later elsewhere: the first closes, one;
// - every theme: the menu's background is that theme's --bg-panel; 🔠 A++ makes an item taller;
// - 📊 analytics (a test ID, Google's scripts stubbed): context_menu_opened { kind: card, via: mouse } once per open,
//   the item picked click_ctx_test_one;
// - no page errors.
// Its own file server on 4360.   usage: node tests/probe_context_menu.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4360, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function board(game) {
  return JSON.stringify({
    players: ["Ann", "Bob"].map((n) => ({ id: n.toLowerCase(), name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: Object.assign({ gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, game || {}), raceToWinsTarget: 9, rotation: { enabled: false, order: [], every: 1 }
  });
}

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
    // a device of its own with Ann and Bob at 8-Ball (analytics: a test ID, Google's scripts answered with nothing)
    async function device(viewport, analytics) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      if (analytics) {
        await page.setRequestInterception(true);
        page.on("request", (r) => { if (/googletagmanager\.com|google-analytics\.com/.test(r.url())) r.respond({ status: 200, contentType: "text/javascript", body: "" }); else r.continue(); });
      }
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        [STATE]: board(), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, analytics ? { "poolMasterCounter.analyticsId.v1": "G-TEST1234" } : {}));
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1200);
      await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(500);
      // the test menu on each score card (the app registers none yet), and a window-level ear for what the browser was
      // left to do with each contextmenu
      await page.evaluate(() => {
        window.__ran = ""; window.__hit = null; window.__cm = null;
        window.addEventListener("contextmenu", (e) => { window.__cm = e.defaultPrevented; });
        // (priority 10: over the app's own card menu - cardContextMenu, tests/probe_context_card.js - this file tests
        // the component, with a menu of its own)
        PMCContextMenu.register({
          selector: "#scoreboard .player-panel", kind: "card", priority: 10,
          build: (target, hit) => {
            window.__hit = { x: hit.x, y: hit.y, via: hit.via, touches: (hit.touches || []).length, el: hit.element && hit.element.className };
            return { title: "Test card", items: [
              { id: "ctx-test-one", icon: "🎱", label: "Test one", run: () => { window.__ran = "one"; } },
              { id: "ctx-test-two", icon: "✓", label: "Test two", checked: true, run: () => { window.__ran = "two"; } },
              { id: "ctx-test-three", icon: "🗑", label: "Test three", danger: true, run: () => { window.__ran = "three"; } }
            ] };
          }
        });
      });
      return page;
    }
    const menu = (page) => page.evaluate(() => {
      const m = document.getElementById("pmc-context-menu");
      if (!m) return null;
      const r = m.getBoundingClientRect();
      return { role: m.getAttribute("role"), aria: m.getAttribute("aria-label"), items: m.querySelectorAll("[role^=menuitem]").length, panels: document.querySelectorAll(".pmc-ctx-panel").length,
        left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: innerWidth, vh: innerHeight, focused: document.activeElement && document.activeElement.id,
        roles: [...m.querySelectorAll("[role^=menuitem]")].map((b) => b.getAttribute("role") + (b.getAttribute("aria-checked") ? ":" + b.getAttribute("aria-checked") : "") + (b.classList.contains("is-danger") ? ":danger" : "")) };
    });
    const inside = (m) => !!m && m.left >= 0 && m.top >= 0 && m.right <= m.vw + 0.5 && m.bottom <= m.vh + 0.5;
    const card = (page, name) => page.evaluate((name) => {
      const c = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => (c.querySelector(".player-name").textContent || "").indexOf(name) !== -1);
      const r = c.getBoundingClientRect(), n = c.querySelector(".stat-value").getBoundingClientRect(), p = c.querySelector(".card-plus-zone .btn-ball.plus").getBoundingClientRect(), nm = c.querySelector(".player-name").getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width * 0.08, y: r.top + r.height * 0.5,
        number: { left: n.left, top: n.top, right: n.right, bottom: n.bottom, x: n.left + n.width / 2, y: n.top + n.height / 2 }, plus: { x: p.left + p.width / 2, y: p.top + p.height / 2 }, name: { x: nm.left + nm.width / 2, y: nm.top + nm.height / 2 } };
    }, name);
    const games = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).gameHistory.length, STATE);
    const toast = (page) => page.evaluate(() => [...document.querySelectorAll(".toast, #toast, .action-toast, [class*=toast]")].filter((t) => t.getClientRects().length).map((t) => t.textContent.trim()).join(" | "));

    // ---- 1. a laptop: the right click ----
    const lap = await device(LAPTOP);
    let ann = await card(lap, "Ann");
    await lap.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Ann/.test(c.querySelector(".player-name").textContent)).querySelector(".card-plus-zone .btn-ball.plus").focus());
    await lap.mouse.click(ann.x, ann.y, { button: "right" });
    await sleep(300);
    let m = await menu(lap);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await lap.screenshot({ path: path.join(OUT, "ctx_laptop.png") }); }
    check("a laptop: a right click on Ann's card opens #pmc-context-menu - role=menu, aria-label “Actions”, three items (one checked, one danger), the browser's menu prevented", !!m && m.role === "menu" && m.aria === "Actions" && m.items === 3 && m.roles.join() === "menuitem,menuitemcheckbox:true,menuitem:danger" && (await lap.evaluate(() => window.__cm)) === true, { m, cm: await lap.evaluate(() => window.__cm) });
    check("...inside the viewport, at the pointer", inside(m) && Math.abs(m.left - ann.x) <= 1 && Math.abs(m.top - ann.y) <= 1, m);
    check("...focus on the first item", !!m && m.focused === "ctx-test-one", m && m.focused);
    await lap.keyboard.press("ArrowDown");
    check("...ArrowDown moves it to the second", (await menu(lap)).focused === "ctx-test-two", (await menu(lap)).focused);
    await lap.keyboard.press("Enter");
    await sleep(120);
    const afterEnter = await lap.evaluate(() => ({ ran: window.__ran, menu: !!document.getElementById("pmc-context-menu"), focused: document.activeElement && document.activeElement.className, games: 0 }));
    check("...Enter runs “Test two”, the menu closes, focus back on the + it was on", afterEnter.ran === "two" && !afterEnter.menu && /btn-ball/.test(afterEnter.focused || "") && /plus/.test(afterEnter.focused || ""), afterEnter);
    await lap.evaluate(() => { window.__ran = ""; });
    const bob = await card(lap, "Bob");
    // (16 px in from the corner: the card's corners are rounded)
    await lap.mouse.click(bob.right - 16, bob.bottom - 16, { button: "right" });
    await sleep(300);
    m = await menu(lap);
    check("...at Bob's card's bottom-right corner (" + Math.round(bob.right - 16) + "," + Math.round(bob.bottom - 16) + " of " + LAPTOP.width + "x" + LAPTOP.height + "): the menu flips up and left and stays inside", inside(m) && m.right <= bob.right - 16 + 1 && m.bottom <= bob.bottom - 16 + 1, m);
    await lap.keyboard.press("Escape");
    await sleep(100);
    check("...Escape closes it, nothing run", !(await menu(lap)) && (await lap.evaluate(() => window.__ran)) === "", await lap.evaluate(() => window.__ran));
    // (outside: a pointerdown anywhere else)
    await lap.mouse.click(ann.x, ann.y, { button: "right" });
    await sleep(200);
    await lap.mouse.click(5, 5);
    await sleep(150);
    check("...a click outside closes it, nothing run", !(await menu(lap)) && (await lap.evaluate(() => window.__ran)) === "");

    // ---- 2. inputs and selected text: the browser's own menu ----
    await lap.evaluate(() => document.getElementById("btn-board-players").click());
    await sleep(400);
    const box = await lap.evaluate(() => { const r = document.getElementById("players-sheet-add-name").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown: r.height > 0 }; });
    await lap.evaluate(() => { window.__cm = null; });
    await lap.mouse.click(box.x, box.y, { button: "right" });
    await sleep(200);
    check("👥 a right click in the players sheet's name box: no menu of ours, the browser's left alone", box.shown && !(await menu(lap)) && (await lap.evaluate(() => window.__cm)) === false, { box, cm: await lap.evaluate(() => window.__cm) });
    // (the cards' text can't be selected - user-select: none, a held finger selects nothing - and the app's pointer
    // handling leaves a triple-click or a drag on a sheet selecting nothing either; so the rule is tried on the sheet's
    // title with the selection made by code, and a test menu on the sheet: a right click on the title opens it, the
    // title selected it doesn't)
    await lap.evaluate(() => { window.__unregSheet = PMCContextMenu.register({ selector: "#players-sheet-overlay", kind: "test", build: () => ({ items: [{ id: "ctx-test-sheet", label: "Sheet test", run: () => {} }] }) }); });
    const title = await lap.evaluate(() => { const r = document.getElementById("players-sheet-title").getBoundingClientRect(); return { x: r.left + Math.min(20, r.width / 3), y: r.top + r.height / 2 }; });
    await lap.mouse.click(title.x, title.y, { button: "right" });
    await sleep(200);
    const onTitle = await menu(lap);
    await lap.keyboard.press("Escape");
    await sleep(100);
    await lap.mouse.click(title.x, title.y, { clickCount: 3 });
    await sleep(150);
    await lap.evaluate(() => { if (String(window.getSelection()).trim().length < 2) window.getSelection().selectAllChildren(document.getElementById("players-sheet-title")); });
    const selected = await lap.evaluate(() => String(window.getSelection()));
    await lap.evaluate(() => { window.__cm = null; });
    await lap.mouse.click(title.x, title.y, { button: "right" });
    await sleep(200);
    check("the sheet's title: a right click opens the sheet's test menu; selected (“" + selected.trim() + "”) and right-clicked: no menu of ours, the browser's left alone", !!onTitle && onTitle.items === 1 && selected.trim().length > 2 && !(await menu(lap)) && (await lap.evaluate(() => window.__cm)) === false, { onTitle, selected, cm: await lap.evaluate(() => window.__cm) });
    await lap.evaluate(() => { window.getSelection().removeAllRanges(); window.__unregSheet(); PMCContextMenu.close(); });
    await lap.evaluate(() => document.getElementById("btn-players-sheet-close").click());
    await sleep(300);

    // ---- 3. the keyboard ----
    await lap.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Ann/.test(c.querySelector(".player-name").textContent)).querySelector(".stat-value").focus());
    ann = await card(lap, "Ann");
    await lap.keyboard.down("Shift");
    await lap.keyboard.press("F10");
    await lap.keyboard.up("Shift");
    await sleep(300);
    m = await menu(lap);
    const under = (m, n) => !!m && m.top >= n.bottom && m.top <= n.bottom + 8 && Math.abs(m.left - n.left) <= 8;
    check("Shift+F10 on Ann's focused number: the menu under that button (via keyboard), first item focused", under(m, ann.number) && m.focused === "ctx-test-one" && (await lap.evaluate(() => window.__hit.via)) === "keyboard" && m.panels === 1, { m, number: ann.number });
    await lap.keyboard.press("Escape");
    await sleep(100);
    check("...Escape: closed, focus back on the number", !(await menu(lap)) && (await lap.evaluate(() => document.activeElement.className.indexOf("stat-value") !== -1)));
    await lap.keyboard.press("ContextMenu");
    await sleep(300);
    m = await menu(lap);
    check("the ContextMenu key: the same", under(m, ann.number) && m.panels === 1, m);
    await lap.keyboard.press("Escape");
    await sleep(100);

    // ---- 4. a phone: the two-finger tap ----
    const ph = await device(PHONE);
    const cdp = await ph.target().createCDPSession();
    const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    const plusClicks = (page) => page.evaluate(() => window.__plus);
    await ph.evaluate(() => { window.__plus = 0; document.querySelectorAll("#scoreboard .card-plus-zone .btn-ball.plus").forEach((b) => b.addEventListener("click", () => { window.__plus++; })); });
    let bobP = await card(ph, "Bob");
    const p1 = { x: Math.round(bobP.plus.x - 30), y: Math.round(bobP.plus.y - 10), id: 1 }, p2 = { x: Math.round(bobP.plus.x + 30), y: Math.round(bobP.plus.y + 10), id: 2 };
    const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    await touch("touchStart", [p1, p2]);
    await sleep(100);
    await touch("touchEnd", []);
    await sleep(400);
    m = await menu(ph);
    const hit = await ph.evaluate(() => window.__hit);
    if (OUT) await ph.screenshot({ path: path.join(OUT, "ctx_phone.png") });
    const atMid = !!m && (Math.abs(m.left - mid.x) <= 4 || Math.abs(m.right - mid.x) <= 4) && (Math.abs(m.top - mid.y) <= 4 || Math.abs(m.bottom - mid.y) <= 4);
    check("a phone: a two-finger tap on Bob's + (100 ms) opens the menu at the fingers' midpoint (via touch, both touches given)", atMid && inside(m) && hit && hit.via === "touch" && hit.touches === 2 && Math.abs(hit.x - mid.x) <= 1 && Math.abs(hit.y - mid.y) <= 1, { m, mid, hit });
    const phoneState = await ph.evaluate(() => ({ arming: document.querySelectorAll(".hold-arming").length, wins: JSON.stringify(JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).playerWins) }));
    check("...no “hold to score” toast, no .hold-arming left, no win, no click on the +", !/Hold for half a second/.test(await toast(ph)) && phoneState.arming === 0 && phoneState.wins === "{}" && (await games(ph)) === 0 && (await plusClicks(ph)) === 0, { toast: await toast(ph), phoneState, plus: await plusClicks(ph) });
    check("...the menu itself has the focus (no item: no keyboard pops up), one panel", !!m && m.focused === "pmc-context-menu" && m.panels === 1, m);
    // (a tap on an item: a normal one-finger tap)
    await ph.touchscreen.tap(m.left + 40, m.top + 60);
    await sleep(150);
    check("...a one-finger tap on “Test one” runs it and closes the menu", (await ph.evaluate(() => window.__ran)) === "one" && !(await menu(ph)), await ph.evaluate(() => window.__ran));
    await ph.evaluate(() => { window.__ran = ""; });
    // the second finger late
    await touch("touchStart", [p1]);
    await sleep(400);
    await touch("touchStart", [p1, p2]);
    await sleep(80);
    await touch("touchEnd", []);
    await sleep(300);
    check("...the second finger landing 400 ms after the first: no menu", !(await menu(ph)));
    // moved: a two-finger scroll
    const scrollable = await ph.evaluate(() => document.scrollingElement.scrollHeight > innerHeight + 2);
    const y0 = await ph.evaluate(() => scrollY);
    await touch("touchStart", [p1, p2]);
    await sleep(40);
    await touch("touchMove", [{ x: p1.x, y: p1.y - 30, id: 1 }, { x: p2.x, y: p2.y - 30, id: 2 }]);
    await sleep(40);
    await touch("touchEnd", []);
    await sleep(300);
    check("...two fingers moved 30 px: no menu" + (scrollable ? ", the page scrolled" : " (the board doesn't scroll)"), !(await menu(ph)) && (!scrollable || (await ph.evaluate(() => scrollY)) !== y0), { scrollable, y0, y: await ph.evaluate(() => scrollY) });
    // one finger
    bobP = await card(ph, "Bob");
    await ph.touchscreen.tap(bobP.x, bobP.y);
    await sleep(300);
    check("...one finger on Bob's card: no menu", !(await menu(ph)));
    await ph.keyboard.press("Escape");
    await sleep(200);
    // a tap then a contextmenu event (iPadOS can send one for a touch)
    await touch("touchStart", [p1, p2]);
    await sleep(80);
    await touch("touchEnd", []);
    await sleep(100);
    await ph.evaluate((p) => { document.elementFromPoint(p.x, p.y).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y })); }, mid);
    await sleep(200);
    m = await menu(ph);
    check("...a contextmenu event 100 ms after the tap: still one menu, at the tap", !!m && m.panels === 1 && (await ph.evaluate(() => document.querySelectorAll("#pmc-context-menu").length)) === 1 && atMid, m);
    await ph.keyboard.press("Escape");
    await sleep(100);
    check("...and no game won by any of it", (await games(ph)) === 0 && (await plusClicks(ph)) === 0, { games: await games(ph), plus: await plusClicks(ph) });

    // ---- 5. an iPad's trackpad: contextmenu events ----
    ann = await card(lap, "Ann");
    await lap.evaluate((p) => { document.elementFromPoint(p.x, p.y).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y })); }, { x: ann.x, y: ann.y });
    await sleep(200);
    const first = await menu(lap);
    const bobL = await card(lap, "Bob");
    await lap.evaluate((p) => { document.elementFromPoint(p.x, p.y).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y })); }, { x: bobL.x, y: bobL.y });
    await sleep(200);
    m = await menu(lap);
    check("a plain contextmenu event on Ann's card: one menu; another 200 ms later on Bob's: the first closed, one menu at the new spot", !!first && first.panels === 1 && !!m && m.panels === 1 && Math.abs(m.left - bobL.x) <= 1 && Math.abs(m.top - bobL.y) <= 1 && (await lap.evaluate(() => document.querySelectorAll("#pmc-context-menu").length)) === 1, { first, m });
    await lap.keyboard.press("Escape");
    await sleep(100);

    // ---- 6. every theme, and 🔠 A++ ----
    const themes = await lap.evaluate(() => [...document.querySelectorAll("#theme-select option")].map((o) => o.value));
    const wrongThemes = [];
    for (const t of themes) {
      await lap.evaluate((t) => { const s = document.getElementById("theme-select"); s.value = t; s.dispatchEvent(new Event("change", { bubbles: true })); }, t);
      await sleep(80);
      ann = await card(lap, "Ann");
      await lap.mouse.click(ann.x, ann.y, { button: "right" });
      await sleep(150);
      const got = await lap.evaluate(() => {
        const m = document.getElementById("pmc-context-menu"); if (!m) return { menu: false };
        const probe = document.createElement("div"); probe.style.cssText = "position:fixed;left:-50px;top:-50px;width:1px;height:1px;background:var(--bg-panel)"; document.body.appendChild(probe);
        const r = { menu: true, theme: document.documentElement.getAttribute("data-theme"), bg: getComputedStyle(m).backgroundColor, want: getComputedStyle(probe).backgroundColor, text: getComputedStyle(m).color };
        probe.remove(); return r;
      });
      if (!got.menu || got.bg !== got.want || got.theme !== t) wrongThemes.push({ t, got });
      await lap.keyboard.press("Escape");
      await sleep(60);
    }
    check("every theme (" + themes.length + "): the menu's background is that theme's --bg-panel", themes.length >= 10 && wrongThemes.length === 0, wrongThemes);
    await lap.evaluate(() => { const s = document.getElementById("theme-select"); s.value = "crimson-felt"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    const itemHeight = async () => { ann = await card(lap, "Ann"); await lap.mouse.click(ann.x, ann.y, { button: "right" }); await sleep(150); const h = await lap.evaluate(() => document.getElementById("ctx-test-one").getBoundingClientRect().height); await lap.keyboard.press("Escape"); await sleep(60); return h; };
    const hNormal = await itemHeight();
    await lap.evaluate(() => document.querySelector(".text-size-btn[data-text-size='larger']").click());
    await sleep(150);
    const hLarger = await itemHeight();
    if (OUT) { ann = await card(lap, "Ann"); await lap.mouse.click(ann.x, ann.y, { button: "right" }); await sleep(150); await lap.screenshot({ path: path.join(OUT, "ctx_text_larger.png") }); await lap.keyboard.press("Escape"); }
    check("🔠 A++: an item taller (" + hNormal + " -> " + hLarger + " px; 44 px at least at A)", hNormal >= 44 && hLarger > hNormal + 4 && (await lap.evaluate(() => document.documentElement.getAttribute("data-text-size"))) === "larger", { hNormal, hLarger });
    await lap.evaluate(() => document.querySelector(".text-size-btn[data-text-size='normal']").click());

    // ---- 7. 📊 analytics ----
    const an = await device(LAPTOP, true);
    const annA = await card(an, "Ann");
    await an.mouse.click(annA.x, annA.y, { button: "right" });
    await sleep(300);
    await an.evaluate(() => document.getElementById("ctx-test-one").click());
    await sleep(200);
    const sent = await an.evaluate(() => window.PMCAnalytics.sent.map((x) => ({ event: x.event, kind: x.params.kind, via: x.params.via, control: x.params.control })));
    const opened = sent.filter((x) => x.event === "context_menu_opened"), picked = sent.filter((x) => x.event === "click_ctx_test_one");
    check("📊 the open: context_menu_opened { kind: card, via: mouse } once; the item: click_ctx_test_one (control ctx-test-one), no ui_click", opened.length === 1 && opened[0].kind === "card" && opened[0].via === "mouse" && picked.length === 1 && picked[0].control === "ctx-test-one" && !sent.some((x) => x.event === "ui_click"), sent);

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
