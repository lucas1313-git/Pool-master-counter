// 🔍 Show all, in three parts, and a swipe that folds (2026-12-20, the owner: "in the Show All page, I want on iPad and
// iPhone to swipe to open and close the folded divs. So a click or a swipe will open the div and close the div as well.
// Also, I would like to clearly separate the main page as the top menu should be also foldable. Then the game settings,
// which is everything in between the menu, that means the player, everything, that's the game setting. And then the post
// game, which is everything after the game"), js/app.js wirePageZones / wireFoldSwipe, index.html .zone-bar / data-zone:
// then: "At the top would be that foldable menu, swipeable. After that, the scorecard. Under the scorecard, a mega
// section called Play Settings ... And under that, a mega section also called ... After the Game":
// - the full page on an iPad, in order: ☰ Menu (in the header, over its buttons), the score cards, 🎱 Play settings
//   (over Players), 🏁 After the game - every panel of the page in one of the parts;
// - a tap on a part's bar folds it (its panels gone, the bar says so), a tap again unfolds it; the other parts stay;
// - a swipe across a bar - to the left or to the right - does the same; up and down doesn't, nor a short move;
// - a swipe across a panel's own bar, and across its folded line, unfolds and folds the panel, as a tap does;
// - folded parts are kept over a reload; a panel asked for by name (expandAndScrollToPanel) unfolds its part;
// - the board (Focus Mode): no bars;
// - 🦋 (the same day: "a fade in, fade out in between the section, like it's a metamorphic instead of a shift of view.
//   So the score view turn into the score view from the main section, and then the swipe down mega section appear")
//   🎱 Back to the board and 🔍 Show all are a view transition (js/app.js morphFocusMode): the score cards' panel has
//   its own name while it lasts, the full page's two mega sections slide down one after the other, and nothing of
//   it is left once it's over;
// - an iPhone: the same bars, each as wide as the screen, nothing wider than it;
// - no page errors.
// Its own file server on 5247.   usage: node tests/probe_page_zones.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5247, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATE = JSON.stringify({
  players: ["Luc", "Bob", "Ann"].map((n, i) => ({ id: "p" + i, name: n, playing: i < 2, balls: 0, teamId: null })),
  playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
  currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
});

(async () => {
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const f = path.join(REPO, p === "/" || p === "/play" ? "index.html" : p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  try {
    // (the app opens on the board: 🔍 Show all is the full page)
    async function showAll(page) {
      await page.waitForSelector("#btn-zone-settings");
      await sleep(500);
      await page.evaluate(() => document.getElementById("btn-board-show-all").click());
      await sleep(1700); // (🦋 the switch and the sections' slide over)
    }
    async function device(w, h, more) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("dialog", (d) => { errors.push("a dialog: " + d.message()); d.dismiss().catch(() => {}); });
      await page.setBypassServiceWorker(true);
      await page.setViewport({ width: w, height: h, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      await page.goto(BASE + "manifest.json");
      await page.evaluate((state) => {
        localStorage.clear();
        const items = { "poolMasterCounter.state.v2": state, "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
          "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000),
          // (a session going on - a rack a moment ago: nothing folds by itself, probe_session_fold.js)
          "poolMasterCounter.lastBoardEvent.v1": String(Date.now()) };
        Object.keys(items).forEach((k) => localStorage.setItem(k, items[k]));
      }, more ? JSON.stringify(Object.assign(JSON.parse(STATE), more)) : STATE);
      await page.goto(BASE + "play");
      await showAll(page);
      return page;
    }
    const look = (page) => page.evaluate(() => {
      const shown = (el) => !!el && el.getClientRects().length > 0;
      const app = document.getElementById("app");
      const zones = {};
      ["menu", "settings", "post"].forEach((z) => {
        const bar = document.getElementById("btn-zone-" + z), parts = [...app.querySelectorAll('[data-zone="' + z + '"]')].filter((el) => !el.classList.contains("hidden"));
        zones[z] = { bar: shown(bar), open: bar.getAttribute("aria-expanded"), title: bar.querySelector(".zone-bar-title").textContent, folded: app.classList.contains("zone-" + z + "-folded"),
          parts: parts.length, showing: parts.filter(shown).length, top: Math.round(bar.getBoundingClientRect().top + window.scrollY), width: Math.round(bar.getBoundingClientRect().width) };
      });
      return { zones, focus: app.classList.contains("focus-mode"), wide: document.documentElement.scrollWidth - window.innerWidth,
        board: Math.round(document.getElementById("scoreboard-panel").getBoundingClientRect().top + window.scrollY),
        players: Math.round(document.getElementById("players-panel").getBoundingClientRect().top + window.scrollY),
        nav: Math.round(document.querySelector(".header-nav-row").getBoundingClientRect().top + window.scrollY),
        // (every panel of the full page belongs to a part)
        loose: [...app.children].filter((el) => el.matches(".panel") && !el.hasAttribute("data-zone")).map((el) => el.id) };
    });
    // a finger drawn from (x, y) by (dx, dy) on el - real touch events, as a phone sends them
    async function swipe(page, sel, dx, dy, wait) {
      await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center", behavior: "instant" }), sel);
      await sleep(80);
      const box = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
      const x0 = box.x - dx / 2, y0 = box.y - dy / 2;
      await page.touchscreen.touchStart(x0, y0);
      for (let k = 1; k <= 5; k++) await page.touchscreen.touchMove(x0 + (dx * k) / 5, y0 + (dy * k) / 5);
      await page.touchscreen.touchEnd();
      await sleep(wait === undefined ? 700 : wait); // (the slide of the fold, over)
    }
    // what a part is doing right now: its animations' first frame, and how tall it stands
    const sliding = (page, sel) => page.evaluate((s) => {
      const el = document.querySelector(s), a = el.getAnimations().filter((x) => x.effect && x.effect.getKeyframes().some((k) => k.transform && k.transform !== "none"));
      const k = a.length ? a[0].effect.getKeyframes() : [];
      const tx = (f) => (f ? parseFloat((String(f.transform).match(/translateX\((-?[\d.]+)px\)/) || [0, 0])[1]) : 0);
      return { running: a.length, fromX: tx(k[0]), toX: tx(k[k.length - 1]), fromH: k[0] ? k[0].height : null, toH: k[k.length - 1] ? k[k.length - 1].height : null,
        h: Math.round(el.getBoundingClientRect().height), shown: el.getClientRects().length > 0, clip: document.getElementById("app").style.overflowX };
    }, sel);

    // ---- an iPad ----
    const pad = await device(1024, 1366);
    let v = await look(pad);
    if (OUT) await pad.screenshot({ path: path.join(OUT, "zones_ipad_open.png"), fullPage: true });
    check("the full page on an iPad, in order: ☰ Menu over the header's buttons, the score cards, 🎱 Play settings over Players, 🏁 After the game - all three unfolded",
      !v.focus && v.zones.menu.bar && v.zones.settings.bar && v.zones.post.bar && v.zones.menu.title === "☰ Menu" && v.zones.settings.title === "🎱 Play settings" && v.zones.post.title === "🏁 After the game" &&
      v.zones.menu.top < v.nav && v.nav < v.board && v.board < v.zones.settings.top && v.zones.settings.top < v.players && v.players < v.zones.post.top &&
      ["menu", "settings", "post"].every((z) => v.zones[z].open === "true" && !v.zones[z].folded && v.zones[z].parts > 0 && v.zones[z].showing === v.zones[z].parts), v);
    check("every panel of the page is in one of the parts; nothing wider than the screen", v.loose.length === 0 && v.wide <= 0, { loose: v.loose, wide: v.wide });

    await pad.evaluate(() => document.getElementById("btn-zone-settings").click());
    v = await look(pad);
    check("a tap on 🎱 Play settings folds it: its panels gone, the bar says so - the menu and the rest stay", v.zones.settings.folded && v.zones.settings.open === "false" && v.zones.settings.showing === 0 && v.zones.menu.showing > 0 && v.zones.post.showing === v.zones.post.parts, v.zones);
    await pad.evaluate(() => document.getElementById("btn-zone-settings").click());
    v = await look(pad);
    check("...a tap again unfolds it", !v.zones.settings.folded && v.zones.settings.open === "true" && v.zones.settings.showing === v.zones.settings.parts, v.zones.settings);

    // ---- the swipe is seen: a slide from the finger's side while the part opens (the owner, the same day: "when I
    // swipe I would like an animation for the section opening, that would be a slide from the direction where I
    // swipe, together with the section opening") ----
    const POST = "#" + (await pad.evaluate(() => [...document.querySelectorAll('#app > .panel[data-zone="post"]')].find((el) => el.getClientRects().length).id));
    const full = (await sliding(pad, POST)).h;
    await swipe(pad, "#btn-zone-post", -160, 6, 120);
    let sl = await sliding(pad, POST);
    v = await look(pad);
    check("a swipe to the left across 🏁 After the game: its panels go off to the left as they shrink - still there for that moment", sl.running === 1 && sl.shown && sl.fromX === 0 && sl.toX < -50 && sl.toH === "0px" && sl.h < full && !v.zones.post.folded && sl.clip === "clip", { sl, full });
    await sleep(700);
    sl = await sliding(pad, POST);
    v = await look(pad);
    check("...then folded, nothing left of the slide", v.zones.post.folded && v.zones.post.showing === 0 && sl.running === 0 && !sl.shown && sl.clip === "", { sl, post: v.zones.post });
    await swipe(pad, "#btn-zone-post", 160, -4, 120);
    sl = await sliding(pad, POST);
    v = await look(pad);
    check("a swipe to the right unfolds it: the panels come in from the left - where the finger came from - growing to their height", sl.running === 1 && sl.shown && sl.fromX < -50 && sl.toX === 0 && sl.fromH === "0px" && parseFloat(sl.toH) === full && sl.h < full && !v.zones.post.folded, { sl, full });
    await sleep(700);
    sl = await sliding(pad, POST);
    check("...and stand as before, nothing left of the slide", sl.running === 0 && sl.h === full && sl.clip === "", { sl, full });
    await swipe(pad, "#btn-zone-post", 160, 0, 120);
    sl = await sliding(pad, POST);
    check("a swipe to the right folds it off to the right", sl.running === 1 && sl.fromX === 0 && sl.toX > 50 && sl.toH === "0px", sl);
    await sleep(700);
    await swipe(pad, "#btn-zone-post", -160, 0, 120);
    sl = await sliding(pad, POST);
    check("...and a swipe to the left brings it back in from the right", sl.running === 1 && sl.fromX > 50 && sl.toX === 0, sl);
    await sleep(700);
    // a panel's own bar: its body the same way
    await swipe(pad, "#btn-toggle-players-panel", 150, 0, 120);
    sl = await sliding(pad, "#players-panel .panel-body");
    check("a swipe across the Players panel's bar: its body comes in from the finger's side, growing", sl.running === 1 && sl.shown && sl.fromX < -50 && sl.toX === 0 && sl.fromH === "0px", sl);
    await sleep(700);
    await swipe(pad, "#btn-toggle-players-panel", 150, 0);
    check("...and folded again by the next swipe", await pad.evaluate(() => document.getElementById("players-panel").classList.contains("collapsed")));
    await swipe(pad, "#btn-zone-post", -160, 6);
    v = await look(pad);
    check("a swipe to the left across 🏁 After the game folds it", v.zones.post.folded && v.zones.post.showing === 0, v.zones.post);
    await swipe(pad, "#btn-zone-post", 160, -4);
    v = await look(pad);
    check("...a swipe to the right unfolds it", !v.zones.post.folded && v.zones.post.showing === v.zones.post.parts, v.zones.post);
    await swipe(pad, "#btn-zone-post", 10, 140);
    await swipe(pad, "#btn-zone-post", 22, 0);
    v = await look(pad);
    check("...a finger drawn down across it (the page's scroll), or a short move, doesn't", !v.zones.post.folded, v.zones.post);
    await swipe(pad, "#btn-zone-menu", 180, 0);
    v = await look(pad);
    check("a swipe across ☰ Menu folds the header's buttons, theme and language", v.zones.menu.folded && v.zones.menu.showing === 0, v.zones.menu);
    if (OUT) await pad.screenshot({ path: path.join(OUT, "zones_ipad_menu_folded.png"), fullPage: true });

    // a panel's own bar, and its folded line
    const panelOpen = () => pad.evaluate(() => ({ collapsed: document.getElementById("players-panel").classList.contains("collapsed"), aria: document.getElementById("btn-toggle-players-panel").getAttribute("aria-expanded") }));
    await swipe(pad, "#btn-toggle-players-panel", 150, 3);
    let pp = await panelOpen();
    check("a swipe across the Players panel's own bar unfolds the panel, as a tap does", !pp.collapsed && pp.aria === "true", pp);
    await swipe(pad, "#btn-toggle-players-panel", -150, 0);
    pp = await panelOpen();
    check("...a swipe again folds it", pp.collapsed && pp.aria === "false", pp);
    await swipe(pad, "#players-panel-summary", 150, 0);
    pp = await panelOpen();
    check("...a swipe across its folded line unfolds it too", !pp.collapsed && pp.aria === "true", pp);
    await pad.evaluate(() => document.getElementById("btn-toggle-players-panel").click());
    pp = await panelOpen();
    check("...and a tap still folds it (one fold a tap, not two)", pp.collapsed, pp);
    // (a real tap, through the touch screen: one fold)
    await pad.evaluate(() => document.getElementById("btn-zone-settings").scrollIntoView({ block: "center", behavior: "instant" }));
    await sleep(800); // (well after the swipe before it: the browser takes a tap right after another touch for a double tap)
    const tapAt = await pad.evaluate(() => { const r = document.getElementById("btn-zone-settings").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    // a tap grows it open and shrinks it closed, where it stands (the owner, asked whether a tap should: "Grow open yes")
    const SET = "#" + (await pad.evaluate(() => [...document.querySelectorAll('#app > .panel[data-zone="settings"]')].find((el) => el.getClientRects().length).id));
    const setFull = (await sliding(pad, SET)).h;
    const grow = (page, sel) => page.evaluate((q) => { const el = document.querySelector(q), a = el.getAnimations().filter((x) => x.effect && x.effect.getKeyframes().some((k) => k.height === "0px")); const k = a.length ? a[0].effect.getKeyframes() : [];
      return { running: a.length, fromH: k[0] ? k[0].height : null, toH: k.length ? k[k.length - 1].height : null, x: k.map((f) => f.transform).join(" "), h: Math.round(el.getBoundingClientRect().height), shown: el.getClientRects().length > 0 }; }, sel);
    await pad.touchscreen.tap(tapAt.x, tapAt.y);
    await sleep(120);
    let gr = await grow(pad, SET);
    v = await look(pad);
    check("a finger's tap on 🎱 Play settings: its panels shrink where they stand - no slide to a side - still there for that moment", gr.running === 1 && gr.shown && gr.toH === "0px" && gr.h < setFull && /^translateX\(0px\) translateX\(0px\)$/.test(gr.x) && !v.zones.settings.folded, { gr, setFull });
    await sleep(700);
    v = await look(pad);
    check("...then folded, once", v.zones.settings.folded && v.zones.settings.showing === 0, v.zones.settings);
    await sleep(400);
    await pad.touchscreen.tap(tapAt.x, tapAt.y);
    await sleep(120);
    gr = await grow(pad, SET);
    v = await look(pad);
    check("a tap again unfolds it at once, and its panels grow from nothing to their height", !v.zones.settings.folded && gr.running === 1 && gr.fromH === "0px" && parseFloat(gr.toH) === setFull && gr.h < setFull, { gr, setFull });
    await sleep(700);
    gr = await grow(pad, SET);
    check("...and stand as before, nothing left of it", gr.running === 0 && gr.h === setFull, { gr, setFull });
    // (a click from the code - a jump to a panel - folds and unfolds at once, as ever)
    await pad.evaluate(() => document.getElementById("btn-zone-settings").click());
    v = await look(pad);
    check("a click from the code folds at once", v.zones.settings.folded && v.zones.settings.showing === 0, v.zones.settings);

    // the Current Session panel: "Setup" over its first part, and its folded line (the owner, the same day: "there is
    // a title called "tournament setup" Just Setup is better. Also no need to say 8 ball -> rack only "8 ball" is
    // better so it should look like this: "Race-to 5 , Team, , Winner stay Rotate each 4 game, (8 balls, 9 balls,
    // 8 ball Rotation, Straight pool to 25)". Should be bold letter what is not the games in the rotation")
    const line = (page) => page.evaluate(() => { const el = document.getElementById("game-setup-panel-summary");
      return { html: el.innerHTML, text: el.textContent, weight: el.querySelector("strong") ? getComputedStyle(el.querySelector("strong")).fontWeight : "", heading: document.querySelector("#game-setup-panel .session-subsection-heading").textContent }; });
    let ln = await line(pad);
    check('Current Session: "Setup" over its first part', ln.heading === "Setup", ln.heading);
    check('...its folded line: "Race to 5, Individual" bold, then the game by its name alone - (8-Ball), no "1 rack"', ln.html === "<strong>Race to 5</strong>, <strong>Individual</strong> (8-Ball)" && Number(ln.weight) >= 700, ln);
    const rot = await device(1024, 1366, { rotation: { enabled: true, every: 4, order: [{ gameType: "8ball", target: 1, unit: "rack" }, { gameType: "9ball", target: 1, unit: "rack" }, { gameType: "8ballrotation", target: 1, unit: "rack" }, { gameType: "straight", target: 25, unit: "points" }] },
      currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: true } });
    ln = await line(rot);
    check("...Winner Stays and a rotation: all bold but the rotation's games, in brackets - Straight Pool with its points", ln.html === "<strong>Race to 5</strong>, <strong>Individual</strong>, <strong>Winner Stays</strong>, <strong>Rotate every 4 games</strong> (8-Ball, 9-Ball, 8 Ball Rotation, Straight Pool to 25)", ln);
    await rot.close();

    // kept over a reload; a panel asked for by name unfolds its part
    await pad.evaluate(() => document.getElementById("btn-zone-post").click());
    await pad.reload();
    await showAll(pad);
    v = await look(pad);
    check("folded parts are kept over a reload (the menu, the settings and after the game, all folded)", ["menu", "settings", "post"].every((z) => v.zones[z].folded && v.zones[z].open === "false" && v.zones[z].showing === 0 && v.zones[z].bar), v.zones);
    if (OUT) await pad.screenshot({ path: path.join(OUT, "zones_ipad_all_folded.png"), fullPage: true });
    await pad.evaluate(() => { location.hash = "#settings/features"; });
    await sleep(900);
    v = await look(pad);
    const feat = await pad.evaluate(() => ({ collapsed: document.getElementById("features-panel").classList.contains("collapsed"), shown: document.getElementById("features-panel").getClientRects().length > 0 }));
    check("a panel asked for by its address (#settings/features) unfolds its part and itself - the other parts stay folded", !v.zones.post.folded && !feat.collapsed && feat.shown && v.zones.settings.folded && v.zones.menu.folded, { zones: v.zones, feat });
    // (a panel of a folded part opened by something else: its part unfolds with it)
    await pad.evaluate(() => { document.getElementById("players-panel").classList.remove("collapsed"); });
    await sleep(200);
    v = await look(pad);
    check("a panel of a folded part opened from elsewhere: its part unfolds with it", !v.zones.settings.folded && v.zones.settings.showing === v.zones.settings.parts, v.zones.settings);

    // the board: no bars - and the switch is a morph, not a jump
    const during = await pad.evaluate(() => {
      document.getElementById("btn-back-to-board").click();
      return { app: document.getElementById("app").className, html: document.documentElement.className, vt: typeof document.startViewTransition === "function" };
    });
    await sleep(700);
    v = await look(pad);
    check("the board (Focus Mode): no bars", v.focus && !v.zones.menu.bar && !v.zones.settings.bar && !v.zones.post.bar, v.zones);
    check("🎱 Back to the board is a view transition: the score cards' panel named for it while it lasts", during.vt && /view-morphing/.test(during.app) && /pmc-morph/.test(during.html), during);
    const morph = await pad.evaluate(() => new Promise((ok) => {
      const app = document.getElementById("app"), seen = { named: null, arriving: false };
      document.getElementById("btn-board-show-all").click();
      seen.named = getComputedStyle(document.getElementById("scoreboard-panel")).viewTransitionName;
      const t0 = performance.now();
      (function tick() {
        if (app.classList.contains("page-arriving")) {
          seen.arriving = true;
          seen.barAnim = getComputedStyle(document.getElementById("btn-zone-settings")).animationName;
          seen.panelAnim = getComputedStyle(document.getElementById("players-panel")).animationName;
          seen.postDelay = getComputedStyle(document.getElementById("btn-zone-post")).animationDelay;
          seen.settingsDelay = getComputedStyle(document.getElementById("btn-zone-settings")).animationDelay;
          return ok(seen);
        }
        if (performance.now() - t0 > 1500) return ok(seen);
        requestAnimationFrame(tick);
      })();
    }));
    check("🔍 Show all: the score cards glide into the full page (their own picture), then 🎱 Play settings and 🏁 After the game slide down, one after the other",
      morph.named === "pmc-board" && morph.arriving && morph.barAnim === "zone-slide-in" && morph.panelAnim === "zone-slide-in" && parseFloat(morph.postDelay) > parseFloat(morph.settingsDelay) && parseFloat(morph.settingsDelay) > 0, morph);
    await sleep(1800);
    const after = await pad.evaluate(() => ({ app: document.getElementById("app").className, html: document.documentElement.className, named: getComputedStyle(document.getElementById("scoreboard-panel")).viewTransitionName, top: window.scrollY }));
    check("...and once it's over nothing of it is left on the page (no name on the panel, no class)", !/view-morphing|page-arriving|board-arriving|focus-mode/.test(after.app) && !/pmc-morph/.test(after.html) && after.named === "none" && after.top === 0, after);

    // ---- an iPhone ----
    const phone = await device(390, 844);
    v = await look(phone);
    if (OUT) await phone.screenshot({ path: path.join(OUT, "zones_iphone_open.png"), fullPage: true });
    check("an iPhone: the same three bars, each nearly as wide as the screen, nothing wider than it", ["menu", "settings", "post"].every((z) => v.zones[z].bar && v.zones[z].width >= 330 && v.zones[z].width <= 390) && v.wide <= 0, v);
    await swipe(phone, "#btn-zone-settings", -120, 5);
    await swipe(phone, "#btn-zone-post", 120, 5);
    v = await look(phone);
    if (OUT) await phone.screenshot({ path: path.join(OUT, "zones_iphone_folded.png"), fullPage: true });
    check("...a swipe folds each there too", v.zones.settings.folded && v.zones.post.folded && !v.zones.menu.folded, v.zones);

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("crashed: " + (e && e.stack || e), false);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
