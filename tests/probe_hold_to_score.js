// ✋ Hold to score (2026-12-09, the owner: "In bar mode and in my phone I want a timeout of 1/2 second on clicking
// score so I don't pocket click"), js/app.js startScoreHold / rackTapBounced:
// - a phone (390x844, touch) on the usual board, 8-Ball: a quick tap on a card's + wins nothing and says "Hold for
//   half a second to score"; a finger kept down fills the card (.hold-arming) and at half a second the rack is in,
//   the finger still down - lifting it adds nothing; lifted at 0.3 s: nothing; slid away: nothing; the + from the
//   keyboard (Enter) still scores;
// - a points game on the phone keeps its quick taps;
// - 🍺 the bar board on the phone (2026-12-09, the owner: "the app is too sensitive to add points, so I would like the +
//   and - buttons back"; "in bar mode, i need the switch player button back"): each card's foot ⇄ Switch player · − · +;
//   the card and its number score nothing, tapped or held; the + held half a second: its rack; ⇄ opens "who plays
//   instead";
// - 🍺 the bar board's − ("I need to be able to remove score in bar play"): on every card, greyed until a rack is played
//   (faint on a card with no win of its own - it asks to undo the last rack, since 2026-12-09);
//   after a reload (↩ off) it asks first, then the rack and the game are gone, the − greyed again; none on the usual board;
// - a tablet-size screen with a mouse on the usual board: a click scores as before; on the bar board there: a click on
//   the + doesn't, the mouse held half a second on it does, held on the card nothing;
// - no page errors.
// Its own file server on 5233.   usage: node tests/probe_hold_to_score.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5233, BASE = "http://localhost:" + PORT + "/";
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
    const DESK = { width: 1180, height: 820 };
    // a device of its own with this board on it (bar: the 🍺 bar board kept from before)
    async function device(viewport, game, bar) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        [STATE]: board(game), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, bar ? { "poolMasterCounter.barMode.v1": "1" } : {}));
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1200);
      await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(500);
      return page;
    }
    const games = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).gameHistory.length, STATE);
    const points = (page, name) => page.evaluate((k, name) => (JSON.parse(localStorage.getItem(k)).players.find((p) => p.name === name) || {}).balls, STATE, name);
    const lastWinner = (page) => page.evaluate((k) => { const g = JSON.parse(localStorage.getItem(k)).gameHistory[0]; return g ? g.winnerNames.join() : ""; }, STATE);
    // the middle of what's asked for on a player's card: "plus", "number", or the card's lower part
    const spot = (page, name, what) => page.evaluate((name, what) => {
      const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => (c.querySelector(".player-name").textContent || "").indexOf(name) !== -1);
      const el = what === "plus" ? card.querySelector(".card-plus-zone .btn-ball.plus") : what === "number" ? card.querySelector(".stat-value") : card;
      const r = el.getBoundingClientRect();
      // (the card: its left edge, half-way down - clear of its number and of the bar board's foot)
      return what === "card" ? { x: r.left + r.width * 0.06, y: r.top + r.height * 0.5 } : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, name, what);
    const arming = (page) => page.evaluate(() => document.querySelectorAll("#scoreboard .player-panel.hold-arming").length);
    const toast = (page) => page.evaluate(() => [...document.querySelectorAll(".toast, #toast, .action-toast, [class*=toast]")].filter((t) => t.getClientRects().length).map((t) => t.textContent.trim()).join(" | "));
    const calm = async (page) => { await page.evaluate(() => document.querySelectorAll("#milestone-overlay:not(.hidden) #btn-milestone-close, #win-banner:not(.hidden) .win-banner-close").forEach((b) => b.click())); await sleep(700); };

    // ---- a phone, the usual board ----
    const ph = await device(PHONE);
    let at = await spot(ph, "Ann", "plus");
    await ph.touchscreen.tap(at.x, at.y);
    await sleep(500);
    let said = await toast(ph);
    check("a phone, 8-Ball: a quick tap on Ann's + wins nothing - “Hold for half a second to score”", (await games(ph)) === 0 && /Hold for half a second to score/.test(said), { games: await games(ph), said });
    await sleep(700);
    at = await spot(ph, "Ann", "plus");
    await ph.touchscreen.touchStart(at.x, at.y);
    await sleep(200);
    const filling = await arming(ph), early = await games(ph);
    await sleep(550);
    const held = await games(ph), stillFilling = await arming(ph);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await ph.screenshot({ path: path.join(OUT, "hold_phone.png") }); }
    await ph.touchscreen.touchEnd();
    await sleep(700);
    check("...the finger kept down: the card fills (nothing yet at 0.2 s), and at half a second Ann's rack is in - the finger still down", filling === 1 && early === 0 && held === 1 && stillFilling === 0 && (await lastWinner(ph)) === "Ann", { filling, early, held, stillFilling });
    check("...lifting the finger adds nothing", (await games(ph)) === 1, await games(ph));
    await calm(ph);
    at = await spot(ph, "Bob", "plus");
    await ph.touchscreen.touchStart(at.x, at.y);
    await sleep(300);
    await ph.touchscreen.touchEnd();
    await sleep(600);
    check("...lifted at 0.3 s: nothing", (await games(ph)) === 1 && (await arming(ph)) === 0, await games(ph));
    await ph.touchscreen.touchStart(at.x, at.y);
    await sleep(150);
    await ph.touchscreen.touchMove(at.x + 40, at.y + 10);
    await sleep(600);
    const slid = await games(ph);
    await ph.touchscreen.touchEnd();
    await sleep(500);
    check("...slid away while held: nothing", slid === 1 && (await games(ph)) === 1, { slid });
    await ph.evaluate(() => { const b = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Bob/.test(c.querySelector(".player-name").textContent)).querySelector(".card-plus-zone .btn-ball.plus"); b.focus(); });
    await ph.keyboard.press("Enter");
    await sleep(700);
    check("...the + from the keyboard (Enter) still scores: Bob's rack", (await games(ph)) === 2 && (await lastWinner(ph)) === "Bob", { games: await games(ph), last: await lastWinner(ph) });

    // ---- a points game on the phone: quick taps ----
    const pts = await device(PHONE, { gameType: "straight", target: 50, unit: "points" });
    at = await spot(pts, "Ann", "plus");
    await pts.touchscreen.tap(at.x, at.y);
    await sleep(250);
    await pts.touchscreen.tap(at.x, at.y);
    await sleep(500);
    check("a points game on the phone (Straight Pool): two quick taps on + are two points", (await points(pts, "Ann")) === 2, await points(pts, "Ann"));

    // ---- 🍺 the bar board on the phone: ⇄ · − · + at each card's foot, the card itself scoring nothing ----
    const bar = await device(PHONE, null, true);
    check("(the 🍺 bar board is up)", await bar.evaluate(() => document.body.classList.contains("bar-mode")));
    const feet = await bar.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].map((c) => {
      const f = c.querySelector(".bar-foot");
      const shown = (el) => !!el && el.getClientRects().length > 0 && el.getBoundingClientRect().height >= 44;
      return { name: c.querySelector(".player-name").textContent.trim(), swap: shown(f && f.querySelector(".card-swap-btn")), minus: shown(f && f.querySelector(".bar-minus")), plus: shown(f && f.querySelector(".card-plus-zone .btn-ball.plus")), order: f ? [...f.children].map((x) => x.className.split(" ")[0]).join() : "" };
    }));
    check("🍺 each card's foot: ⇄ Switch player, −, + (each 44px+ to tap)", feet.length === 2 && feet.every((f) => f.swap && f.minus && f.plus && f.order === "card-swap-btn,bar-minus,card-plus-zone"), feet);
    for (const what of ["card", "number"]) {
      at = await spot(bar, "Bob", what);
      await bar.touchscreen.tap(at.x, at.y);
      await sleep(600);
      at = await spot(bar, "Bob", what);
      await bar.touchscreen.touchStart(at.x, at.y);
      await sleep(750);
      await bar.touchscreen.touchEnd();
      await sleep(600);
      check("...Bob's " + what + ": tapped or held half a second, nothing scored", (await games(bar)) === 0, await games(bar));
    }
    at = await spot(bar, "Bob", "plus");
    await bar.touchscreen.tap(at.x, at.y);
    await sleep(500);
    said = await toast(bar);
    check("...a quick tap on Bob's +: nothing - “Hold for half a second to score”", (await games(bar)) === 0 && /Hold for half a second to score/.test(said), { games: await games(bar), said });
    await sleep(700);
    at = await spot(bar, "Bob", "plus");
    await bar.touchscreen.touchStart(at.x, at.y);
    await sleep(750);
    const barHeld = await games(bar);
    if (OUT) await bar.screenshot({ path: path.join(OUT, "hold_bar.png") });
    await bar.touchscreen.touchEnd();
    await sleep(700);
    check("...Bob's + held half a second: his rack, once", barHeld === 1 && (await games(bar)) === 1 && (await lastWinner(bar)) === "Bob", { barHeld, games: await games(bar) });
    await calm(bar);
    // ---- 🍺 the bar board's − ("I need to be able to remove score in bar play"): greyed until a rack, then the last rack
    // taken back after a yes - after a reload too, when ↩ knows nothing any more ----
    // (a − with no win on its card but a rack just played is faint - it asks "↩ Undo the last rack?" since 2026-12-09, the
    // signed-in night test, C7 - see probe_table_ui; "works" here: a win of its own to take back)
    const minusOn = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].filter((c) => { const m = c.querySelector(".bar-minus"); return !!m && m.getClientRects().length > 0 && !m.disabled && !m.classList.contains("is-empty"); }).map((c) => c.querySelector(".player-name").textContent.trim()));
    const minusFaint = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].filter((c) => { const m = c.querySelector(".bar-minus"); return !!m && !m.disabled && m.classList.contains("is-empty"); }).map((c) => c.querySelector(".player-name").textContent.trim()));
    const confirmText = (page) => page.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? o.textContent.replace(/\s+/g, " ").trim() : ""; });
    const wins = (page, name) => page.evaluate((k, name) => { const st = JSON.parse(localStorage.getItem(k)); const p = st.players.find((x) => x.name === name); return (st.playerWins || {})[p.id] || 0; }, STATE, name);
    let withMinus = await minusOn(bar), faint = await minusFaint(bar);
    check("🍺 Bob's − works (he has a rack), Ann's faint (nothing of hers to take back)", withMinus.length === 1 && /Bob/.test(withMinus[0]) && faint.length === 1 && /Ann/.test(faint[0]), { withMinus, faint });
    await bar.reload({ waitUntil: "networkidle2" });
    await sleep(1200);
    const undoOff = await bar.evaluate(() => document.getElementById("btn-bar-undo").disabled);
    await bar.evaluate(() => [...document.querySelectorAll("#scoreboard .bar-minus")].find((m) => !m.disabled && !m.classList.contains("is-empty")).scrollIntoView({ block: "center" }));
    await bar.tap("#scoreboard .player-panel.card-v2 .bar-minus:not(:disabled):not(.is-empty)");
    await sleep(500);
    const asked = await confirmText(bar);
    const beforeYes = await games(bar);
    await bar.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
    await sleep(700);
    // (↩ is kept through a reload since 2026-12-09 - tests/probe_hold_undo.js; the − asks all the same)
    check("...after a reload (↩ kept): − asks “Take back Bob's win over Ann…?” - nothing gone before the yes", !undoOff && /Take back Bob's win over Ann/.test(asked) && beforeYes === 1, { undoOff, asked, beforeYes });
    check("...yes: the rack is gone - no game, Bob back to 0, his − greyed again", (await games(bar)) === 0 && (await wins(bar, "Bob")) === 0 && (await minusOn(bar)).length === 0, { games: await games(bar), bob: await wins(bar, "Bob") });
    // ⇄ Switch player: "who plays instead"
    await bar.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Ann/.test(c.querySelector(".player-name").textContent)).querySelector(".bar-foot .card-swap-btn").click());
    await sleep(500);
    const bench = await bar.evaluate(() => { const o = document.getElementById("bench-sheet-overlay") || document.getElementById("bench-sheet"); return o && !o.classList.contains("hidden") ? (document.getElementById("bench-sheet-title") || {}).textContent : ""; });
    check("...⇄ on Ann's card: “who plays instead” opens for her", /Ann/.test(bench || ""), bench);
    await bar.keyboard.press("Escape");
    await sleep(400);
    at = await spot(bar, "Ann", "plus");
    await bar.touchscreen.touchStart(at.x, at.y);
    await sleep(750);
    await bar.touchscreen.touchEnd();
    await sleep(700);
    check("...Ann's + held: her rack", (await games(bar)) === 1 && (await lastWinner(bar)) === "Ann", { games: await games(bar), last: await lastWinner(bar) });

    // ---- a bigger screen with a mouse ----
    const desk = await device(DESK);
    at = await spot(desk, "Ann", "plus");
    await desk.mouse.click(at.x, at.y);
    await sleep(700);
    check("a tablet-size screen, the usual board: a click on + scores as before", (await games(desk)) === 1 && (await lastWinner(desk)) === "Ann", await games(desk));
    // (2026-12-09, the owner: "i still need a minus button on the bar score card to remove wins ... phone or tablet I NEED
    // IT": a one-rack game's card on the usual board has its − too - the player's last win taken back, asked first)
    const winMinus = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].map((c) => {
      const m = c.querySelector(".card-plus-zone .card-win-minus");
      return c.querySelector(".player-name-text").textContent.trim() + ":" + (!m || !m.getClientRects().length ? "none" : m.disabled ? "greyed" : m.classList.contains("is-empty") ? "faint" : "on");
    }).join());
    check("...a tablet, the usual board: a − on each card - Ann's works (she has a win), Bob's faint (nothing of his)", (await winMinus(desk)) === "Ann:on,Bob:faint", await winMinus(desk));
    if (OUT) await desk.screenshot({ path: path.join(OUT, "minus_tablet.png") });
    await desk.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Ann/.test(c.querySelector(".player-name-text").textContent)).querySelector(".card-win-minus").click());
    await sleep(500);
    const deskAsk = await desk.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? o.textContent.replace(/\s+/g, " ").trim() : ""; });
    await desk.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
    await sleep(700);
    check("...Ann's −: asks “Take back Ann's win over Bob…?”, then the win is gone - no game, her − greyed", /Take back Ann's win over Bob/.test(deskAsk) && (await games(desk)) === 0 && (await winMinus(desk)) === "Ann:greyed,Bob:greyed", { deskAsk, games: await games(desk), minus: await winMinus(desk) });
    check("...and no bar-board foot there", (await desk.evaluate(() => [...document.querySelectorAll("#scoreboard .bar-minus, #scoreboard .bar-foot")].filter((m) => m.getClientRects().length > 0).length)) === 0);
    const phoneMinus = await winMinus(ph);
    check("...the phone's usual board too: a − on each card (Bob has a win there: his works)", /Bob:on/.test(phoneMinus) && /Ann:/.test(phoneMinus) && !/none/.test(phoneMinus), phoneMinus);
    const deskBar = await device(DESK, null, true);
    at = await spot(deskBar, "Bob", "card");
    await deskBar.mouse.move(at.x, at.y);
    await deskBar.mouse.down();
    await sleep(750);
    await deskBar.mouse.up();
    await sleep(600);
    const cardHeld = await games(deskBar);
    at = await spot(deskBar, "Bob", "plus");
    await deskBar.mouse.click(at.x, at.y);
    await sleep(600);
    const clicked = await games(deskBar);
    await sleep(600);
    await deskBar.mouse.move(at.x, at.y);
    await deskBar.mouse.down();
    await sleep(750);
    const mouseHeld = await games(deskBar);
    await deskBar.mouse.up();
    await sleep(700);
    check("...the 🍺 bar board there: the card held - nothing; a click on the + doesn't score, the mouse held half a second on it does - once", cardHeld === 0 && clicked === 0 && mouseHeld === 1 && (await games(deskBar)) === 1, { cardHeld, clicked, mouseHeld, games: await games(deskBar) });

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
