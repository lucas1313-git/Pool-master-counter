// The board, tier 2 of the review of 2026-12-09 (the owner: "do tier 2 and 3 I agree for all the changes"), at phone
// (390x844, touch), tablet (820x1180, touch) and desktop (1440x900) sizes:
// 1. 🧾 a rack won is a toast at the foot of the screen - "Kim won rack 1 · 1–0 · ↩ Undo · More · ✕" - never over a
//    card's name or ⇄ Switch Player (on a phone it lies over the bottom bar); every button 44 px or more; More opens
//    Change winner, 🎱 Balls left (its − + and ✔ OK) - each saved as before; ↩ takes the rack back; gone after 6 s, or
//    at the next score (a point in a points game); a digit on the keyboard types the balls left (More opens), Enter
//    keeps it; a race won: its full-screen moment, never the toast with it; Celebrations Off: the toast says it;
// 2. ⛰️ on the hill: a ribbon on the card (a team's card too), no popup, not in the toast;
// 3. 💺 players keep their seat with Winner Stays: the winner stays where they sit, the newcomer takes the loser's
//    seat - the usual board, the 🍺 bar board and the Teams board; ↩ puts everyone back in their seat;
// 4. 🍺 the bar board says "Next: Cy, then Dee" (+1 for the rest) in one short line, only while someone waits;
// 5. 📱 a phone's usual board has a bottom bar ↩ Undo · 👥 Players · ☰ Menu (not on a tablet, a desktop or the bar
//    board); the board's upper-right corner (the owner, 2026-12-09): 🔑 Sign in signed out, 👤 My account signed in,
//    at every size, an icon alone on a phone (a fake accounts backend: /api/account/config, /me 401 or a user); the bar
//    board's 🔑 Sign in a small icon;
// 6. ❔ a tap on the "🕐 Guest · 0/3 games" guest tag says what it means (nothing else happens), a tap on a rating number in ⇄ Switch
//    Player says what it is (nobody sits in); nothing said until tapped;
// and no page errors. Screenshots of each, when a folder is given.
// Its own file server on 4810.   usage: node tests/probe_board_tier2.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4810, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (a rack scored, then this long before the next: a cool-down after a scored rack may refuse one sooner)
const RACK_GAP = 1800;

const SIZES = {
  phone: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  tablet: { width: 820, height: 1180, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
  desktop: { width: 1440, height: 900, deviceScaleFactor: 1 }
};
// the accounts backend, faked: none (a copy without accounts), signed out, or signed in
let accounts = "none";

function board(o) {
  const players = o.players.map((p) => Object.assign({ id: p.name.toLowerCase(), balls: 0, playing: false, teamId: null }, p));
  return JSON.stringify({
    players, playerWins: o.wins || {}, teamWins: o.teamWins || {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: Object.assign({ gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, o.game || {}),
    raceToWinsTarget: o.race || 0, queue: o.queue || [], teamQueue: o.teamQueue || [], teamBenched: {},
    rotation: { enabled: false, order: [], every: 1 }
  });
}

(async () => {
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    if (p.startsWith("/api/account/")) {
      const json = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      if (accounts === "none") { res.writeHead(404); return res.end("404"); }
      if (p === "/api/account/config") return json(200, { minPasswordLength: 10, turnstileSiteKey: null });
      if (p === "/api/account/me") return accounts === "in" ? json(200, { user: { id: "u1", email: "kim@example.com", name: "Kim" } }) : json(401, { error: "unauthorized" });
      if (p === "/api/account/spaces") return accounts === "in" ? json(200, { spaces: [] }) : json(401, { error: "unauthorized" });
      return json(404, { error: "not_found" });
    }
    const f = path.join(REPO, p === "/" ? "index.html" : p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };

  async function open(size, state, extra) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(size + ": " + e.message));
    await page.setBypassServiceWorker(true);
    await page.setViewport(SIZES[size]);
    await page.goto(BASE + "manifest.json");
    await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
      "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
      "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000), [STATE]: state
    }, extra || {}));
    await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
    await sleep(1000);
    page.ctx = ctx;
    return page;
  }
  // a card's + clicked by the code (counted whatever the hold-to-score rules - a click from the code always is)
  async function score(page, name) {
    const ok = await page.evaluate((name) => {
      const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => (c.querySelector(".player-name").textContent || "").indexOf(name) !== -1);
      const plus = card && card.querySelector(".card-plus-zone .btn-ball.plus");
      if (!plus || plus.disabled) return false;
      plus.click();
      return true;
    }, name);
    await sleep(700);
    return ok;
  }
  const cards = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].map((c) => ((c.querySelector(".player-name-text") || c.querySelector(".player-name")).textContent || "").trim()));
  const st = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), STATE);
  // (a player's wins by name - the ids are the app's own once it has started)
  const winsOf = (s, name) => { const p = s.players.find((x) => x.name === name); return p ? s.playerWins[p.id] || 0 : 0; };
  const toast = (page) => page.evaluate(() => {
    const b = document.getElementById("win-banner");
    if (b.classList.contains("hidden") || !b.getClientRects().length) return null;
    const r = b.getBoundingClientRect();
    const box = (el) => { const q = el.getBoundingClientRect(); return { w: Math.round(q.width), h: Math.round(q.height), label: (el.getAttribute("aria-label") || el.textContent).trim() }; };
    const hit = (q) => !(q.right <= r.left || q.left >= r.right || q.bottom <= r.top || q.top >= r.bottom);
    const covered = [];
    document.querySelectorAll("#scoreboard .player-panel.card-v2").forEach((c) => {
      c.querySelectorAll(".player-name, .card-swap-btn, .team-swap-btn").forEach((el) => { if (el.getClientRects().length && hit(el.getBoundingClientRect())) covered.push(el.className.split(" ")[0] + " " + el.textContent.trim().slice(0, 20)); });
    });
    const foot = document.getElementById("board-bottom-bar");
    const fr = foot && foot.getClientRects().length ? foot.getBoundingClientRect() : null;
    return {
      text: b.innerText.replace(/\s+/g, " ").trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), ih: innerHeight, covered,
      buttons: [...b.querySelectorAll("button")].filter((x) => x.getClientRects().length).map(box),
      more: !!b.querySelector(".win-banner-more-body"), footTop: fr ? Math.round(fr.top) : null
    };
  });
  const small = (t) => t.buttons.filter((x) => x.w < 44 || x.h < 44);
  const click = (page, sel) => page.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.click(); return !!el; }, sel);
  const visible = (page, sel) => page.evaluate((sel) => { const el = document.querySelector(sel); return !!el && !el.classList.contains("hidden") && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"; }, sel);

  try {
    // ---------------- 1. the rack's toast, every size ----------------
    const KIMJO = board({ players: [{ name: "Kim", playing: true }, { name: "Jo", playing: true }], race: 5 });
    for (const size of ["phone", "tablet", "desktop"]) {
      const page = await open(size, KIMJO);
      check(`[${size}] (Kim v Jo, 8-Ball, race to 5 - no toast yet)`, (await toast(page)) === null && (await cards(page)).join() === "Kim,Jo", await cards(page));
      await score(page, "Kim");
      const t = await toast(page);
      check(`[${size}] 🧾 Kim's rack: a toast "Kim won rack 1 · 1–0" with ↩ Undo, More and ✕`, !!t && /Kim won rack 1 · 1–0/.test(t.text) && /Undo/.test(t.text) && /More/.test(t.text), t);
      check(`[${size}] ...at the foot of the screen` + (size === "phone" ? " - over the bottom bar" : ""), !!t && (size === "phone" ? t.footTop !== null && t.top >= t.footTop - 6 && t.bottom <= t.ih : t.bottom >= t.ih - 30 && t.bottom <= t.ih), t);
      check(`[${size}] ...over no card's name nor ⇄ Switch Player`, !!t && t.covered.length === 0, t && t.covered);
      check(`[${size}] ...every button in it 44 px or more`, !!t && !small(t).length, t && t.buttons);
      await shot(page, `toast_${size}`);
      // More: what the panel had
      await click(page, "#btn-win-banner-more");
      await sleep(300);
      const m = await toast(page);
      const moreWords = m ? m.text : "";
      check(`[${size}] More: 🔄 Change winner, 🎱 Balls left with its − + and ✔ OK - every button 44 px or more`, !!m && m.more && /Change winner/.test(moreWords) && /Balls left/.test(moreWords) && /OK/.test(moreWords) && !small(m).length, m);
      check(`[${size}] ...still over no name nor ⇄`, !!m && m.covered.length === 0, m && m.covered);
      await shot(page, `toast_more_${size}`);
      await click(page, "#win-banner .balls-left-btn.plus");
      await click(page, "#win-banner .balls-left-btn.plus");
      await click(page, "#win-banner .balls-left-btn.plus");
      await sleep(200);
      const balls = (await st(page)).gameHistory[0].ballsLeftOnTable;
      check(`[${size}] ...🎱 + + + : 2 balls left, saved with the rack`, balls === 2, balls);
      await click(page, "#btn-win-banner-change");
      await sleep(200);
      await page.evaluate(() => { const b = [...document.querySelectorAll("#win-banner .win-banner-winner")].find((x) => x.textContent === "Jo"); if (b) b.click(); });
      await sleep(700);
      const changed = await st(page);
      check(`[${size}] ...🔄 Change winner › Jo: the rack is Jo's (Kim 0, Jo 1), its toast says so`, winsOf(changed, "Jo") === 1 && winsOf(changed, "Kim") === 0 && /Jo won rack 1/.test(((await toast(page)) || {}).text || ""), { wins: changed.playerWins, t: await toast(page) });
      await click(page, "#btn-win-banner-undo");
      await sleep(600);
      const undone = await st(page);
      const ut = await toast(page);
      check(`[${size}] ↩ Undo in the toast: the rack taken back (0–0), said in it`, winsOf(undone, "Jo") === 0 && winsOf(undone, "Kim") === 0 && undone.gameHistory.length === 0 && !!ut && /undone|Undone|taken back/i.test(ut.text), { wins: undone.playerWins, ut });
      if (size === "phone") {
        // gone after 6 s; the bottom bar under it again
        await sleep(RACK_GAP);
        await score(page, "Jo");
        check(`[phone] (Jo's rack: its toast)`, /Jo won rack/.test(((await toast(page)) || {}).text || ""));
        await sleep(6400);
        check(`[phone] ...gone by itself after 6 s`, (await toast(page)) === null);
      }
      await page.ctx.close();
    }

    // the next score puts it away; the keyboard types the balls left (desktop)
    {
      const page = await open("desktop", board({ players: [{ name: "Kim", playing: true }, { name: "Jo", playing: true }], game: { gameType: "straight", target: 2, unit: "points" } }));
      await score(page, "Kim");
      await score(page, "Kim");
      check("[desktop] Straight Pool to 2: Kim's game - its toast", /Kim won/.test(((await toast(page)) || {}).text || ""), await toast(page));
      await score(page, "Jo");
      check("[desktop] ...Jo's next point: the toast put away (the next score)", (await toast(page)) === null, await toast(page));
      await page.ctx.close();
      const kb = await open("desktop", KIMJO);
      await score(kb, "Kim");
      check("[desktop] (8-Ball: the toast closed - More not open)", !!(await toast(kb)) && !(await toast(kb)).more);
      await kb.keyboard.press("3");
      await sleep(250);
      const typed = await toast(kb);
      check("[desktop] ⌨️ a digit types the balls left: More opens, the stepper says 3", !!typed && typed.more && (await kb.evaluate(() => (document.getElementById("win-banner-balls-value") || {}).textContent)) === "3", typed);
      await kb.keyboard.press("Enter");
      await sleep(300);
      check("[desktop] ...Enter keeps it (3, saved) and closes the toast", (await toast(kb)) === null && (await st(kb)).gameHistory[0].ballsLeftOnTable === 3, (await st(kb)).gameHistory[0]);
      await kb.ctx.close();
    }

    // ---------------- 2. on the hill: a ribbon; a race won: its screen, never the toast too ----------------
    for (const size of ["phone", "desktop"]) {
      const page = await open(size, board({ players: [{ name: "Kim", playing: true }, { name: "Jo", playing: true }], race: 5, wins: { kim: 3, jo: 1 } }));
      await score(page, "Kim");
      await sleep(1200);
      const hill = await page.evaluate(() => {
        const card = [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Kim/.test(c.querySelector(".player-name").textContent));
        const rib = card && card.querySelector(".card-hill-ribbon");
        const name = card && (card.querySelector(".player-name-text") || card.querySelector(".player-name"));
        const rr = rib && rib.getBoundingClientRect(), nr = name && name.getBoundingClientRect(), cr = card.getBoundingClientRect();
        return { ribbon: rib ? rib.textContent : null, onCard: !!rr && rr.left >= cr.left - 1 && rr.right <= cr.right + 1 && Math.abs(rr.top + rr.height / 2 - cr.top) < 20,
          overName: !!(rr && nr) && rr.bottom - nr.top > nr.height * 0.2, badge: (() => { const k = card.querySelector(".keypad-number-badge"); if (!k || !rr || !k.getClientRects().length) return false; const kr = k.getBoundingClientRect(); return !(rr.right <= kr.left || rr.left >= kr.right || rr.bottom <= kr.top + 3 || rr.top >= kr.bottom); })(), popup: !document.getElementById("onhill-overlay").classList.contains("hidden") };
      });
      const ht = await toast(page);
      check(`[${size}] ⛰️ Kim 4 of 5: "On the hill" a ribbon across his card's top edge, clear of his name and seat badge`, /on the hill/i.test(hill.ribbon || "") && hill.onCard && !hill.overName && !hill.badge, hill);
      check(`[${size}] ...no popup, and the toast doesn't say it again`, !hill.popup && !!ht && !/on the hill/i.test(ht.text), { hill, ht });
      await shot(page, `hill_${size}`);
      await sleep(RACK_GAP);
      await score(page, "Kim");
      await sleep(1000);
      const won = await page.evaluate(() => !document.getElementById("milestone-overlay").classList.contains("hidden"));
      check(`[${size}] 🏆 Kim's 5th: the race-won screen - and no toast with it`, won && (await toast(page)) === null, { won, t: await toast(page) });
      await page.ctx.close();
    }
    {
      const page = await open("phone", board({ players: [{ name: "Kim", playing: true }, { name: "Jo", playing: true }], race: 2, wins: { kim: 1 } }), { "poolMasterCounter.celebrations.v1": "off" });
      await score(page, "Kim");
      await sleep(900);
      const t = await toast(page);
      check("[phone] Celebrations Off: a race won is said in the toast (no full screen)", !!t && /race/i.test(t.text) && !(await page.evaluate(() => !document.getElementById("milestone-overlay").classList.contains("hidden"))), t);
      await page.ctx.close();
    }
    // a team on the hill
    {
      const page = await open("tablet", board({ players: [{ name: "Ann", playing: true, teamId: "A" }, { name: "Bob", playing: true, teamId: "A" }, { name: "Cy", playing: true, teamId: "B" }, { name: "Dee", playing: true, teamId: "B" }], game: { mode: "teams" }, race: 5, teamWins: { A: 3, B: 1 } }));
      await page.evaluate(() => { const plus = document.querySelector('#scoreboard .team-card[data-team-id="A"] .card-plus-zone .btn-ball.plus'); if (plus) plus.click(); });
      await sleep(1200);
      const teamHill = await page.evaluate(() => ({ a: !!document.querySelector('#scoreboard .team-card[data-team-id="A"] .card-hill-ribbon'), b: !!document.querySelector('#scoreboard .team-card[data-team-id="B"] .card-hill-ribbon'), popup: !document.getElementById("onhill-overlay").classList.contains("hidden") }));
      check("[tablet] ⛰️ Teams: Ann & Bob 4 of 5 - the ribbon on their card (not the other), no popup", teamHill.a && !teamHill.b && !teamHill.popup, teamHill);
      await shot(page, "hill_team_tablet");
      await page.ctx.close();
    }

    // ---------------- 3. players keep their seat (Winner Stays) ----------------
    const WS = board({ players: [{ name: "Ann", playing: true }, { name: "Bob", playing: true }, { name: "Cy" }, { name: "Dee" }], game: { queueEnabled: true }, queue: ["cy", "dee"] });
    for (const [size, bar] of [["phone", false], ["tablet", false], ["desktop", false], ["phone", true]]) {
      const where = `[${size}${bar ? " 🍺 bar board" : ""}]`;
      const page = await open(size, WS, bar ? { "poolMasterCounter.barMode.v1": "1" } : {});
      const seen = [(await cards(page)).join()];
      await score(page, "Bob");
      seen.push((await cards(page)).join());
      check(`${where} 💺 Bob (the 2nd seat) beats Ann: Cy takes Ann's seat, Bob stays where he sits - Cy,Bob`, seen[1] === "Cy,Bob", seen);
      await sleep(RACK_GAP);
      await score(page, "Bob");
      seen.push((await cards(page)).join());
      await sleep(RACK_GAP);
      await score(page, "Dee");
      seen.push((await cards(page)).join());
      check(`${where} ...Bob beats Cy: Dee in Cy's seat (Dee,Bob); Dee beats Bob: Ann in Bob's (Dee,Ann)`, seen[2] === "Dee,Bob" && seen[3] === "Dee,Ann", seen);
      if (bar) await shot(page, "seats_bar_phone");
      await click(page, bar ? "#btn-bar-undo" : "#btn-board-undo");
      await sleep(600);
      check(`${where} ...↩ Undo: Bob back in his seat - Dee,Bob`, (await cards(page)).join() === "Dee,Bob", await cards(page));
      if (bar) {
        // ---------------- 4. 🍺 "Next: …" on the bar board ----------------
        const next = await page.evaluate(() => { const el = document.getElementById("bar-next"); const r = el.getBoundingClientRect(); return { text: el.textContent, shown: !el.classList.contains("hidden") && r.height > 0, h: Math.round(r.height),
          cards: [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].map((c) => Math.round(c.getBoundingClientRect().height)) }; });
        check(`${where} 🍺 "Next: Ann, then Cy" - one short line (under 30 px), the two cards still 300+ px tall`, next.shown && next.text === "Next: Ann, then Cy" && next.h <= 30 && next.cards.every((h) => h >= 300), next);
        await shot(page, "next_bar_phone");
      }
      await page.ctx.close();
    }
    {
      const page = await open("phone", board({ players: [{ name: "Ann", playing: true }, { name: "Bob", playing: true }, { name: "Cy" }, { name: "Dee" }, { name: "Eve" }], game: { queueEnabled: true }, queue: ["cy", "dee", "eve"] }), { "poolMasterCounter.barMode.v1": "1" });
      check("[phone 🍺] three waiting: \"Next: Cy, then Dee +1\"", (await page.evaluate(() => document.getElementById("bar-next").textContent)) === "Next: Cy, then Dee +1", await page.evaluate(() => document.getElementById("bar-next").textContent));
      await page.ctx.close();
      const two = await open("phone", KIMJO, { "poolMasterCounter.barMode.v1": "1" });
      check("[phone 🍺] nobody waiting: no line", !(await visible(two, "#bar-next")));
      await two.ctx.close();
    }
    // the Teams board
    {
      const TEAMS = board({ players: [{ name: "Ann", playing: true, teamId: "A" }, { name: "Bob", playing: true, teamId: "A" }, { name: "Cy", playing: true, teamId: "B" }, { name: "Dee", playing: true, teamId: "B" }, { name: "Eve", teamId: "C" }, { name: "Fay", teamId: "C" }], game: { mode: "teams", queueEnabled: true }, teamQueue: ["C"] });
      for (const bar of [false, true]) {
        const page = await open("phone", TEAMS, bar ? { "poolMasterCounter.barMode.v1": "1" } : {});
        const order = () => page.evaluate(() => [...document.querySelectorAll("#scoreboard .team-card")].map((c) => c.dataset.teamId).join());
        const before = await order();
        await page.evaluate(() => { const plus = document.querySelector('#scoreboard .team-card[data-team-id="B"] .card-plus-zone .btn-ball.plus'); if (plus) plus.click(); });
        await sleep(800);
        const after = await order();
        check(`[phone${bar ? " 🍺" : ""}] 💺 Teams: Cy & Dee (B, 2nd) beat Ann & Bob: Eve & Fay (C) take A's place, B stays - A,B then C,B`, before === "A,B" && after === "C,B", { before, after });
        if (!bar) await shot(page, "seats_teams_phone");
        if (bar) {
          const n = await page.evaluate(() => document.getElementById("bar-next").textContent);
          check("[phone 🍺] ...Teams: \"Next: Ann & Bob\"", /^Next: (Ann & Bob|Bob & Ann)$/.test(n), n);
        }
        await page.ctx.close();
      }
    }

    // ---------------- 5. 📱 the phone's bottom bar; 👤 / 🔑 signed out ----------------
    for (const size of ["phone", "tablet", "desktop"]) {
      const page = await open(size, KIMJO);
      const bar = await page.evaluate(() => {
        const el = document.getElementById("board-bottom-bar");
        if (!el.getClientRects().length || getComputedStyle(el).display === "none") return null;
        const r = el.getBoundingClientRect();
        return { bottom: Math.round(r.bottom), ih: innerHeight, buttons: [...el.querySelectorAll("button")].map((b) => ({ t: b.textContent.trim(), w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height), off: b.disabled })) };
      });
      if (size === "phone") {
        check("[phone] 📱 the bottom bar: ↩ Undo · 👥 Players · ☰ Menu at the foot, each 44 px or more, ↩ greyed with nothing to undo", !!bar && bar.bottom >= bar.ih - 2 && bar.buttons.map((b) => b.t).join("|") === "↩Undo|👥Players|☰Menu" && bar.buttons.every((b) => b.w >= 44 && b.h >= 44) && bar.buttons[0].off, bar);
        const fits = await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1);
        check("[phone] ...the board still fits the screen (no scroll)", fits);
        await shot(page, "bottom_bar_phone");
        await score(page, "Jo");
        await click(page, "#win-banner .win-banner-close");
        await sleep(300);
        check("[phone] ...after a rack: its ↩ takes it back", !(await page.evaluate(() => document.getElementById("btn-bottom-undo").disabled)) && (await click(page, "#btn-bottom-undo")) && (await sleep(500), (await st(page)).gameHistory.length === 0));
        await click(page, "#win-banner .win-banner-close");
        await click(page, "#btn-bottom-players");
        await sleep(400);
        const players = await page.evaluate(() => [...document.querySelectorAll(".board-sheet-overlay, [id$='-overlay']")].filter((o) => !o.classList.contains("hidden") && o.getClientRects().length).map((o) => o.id));
        check("[phone] ...👥 Players opens the Players sheet", players.some((id) => /players/i.test(id)), players);
        await page.keyboard.press("Escape");
        await sleep(300);
        await page.evaluate(() => document.querySelectorAll("[id$='-overlay']:not(.hidden) [data-close], [id$='-overlay']:not(.hidden) .board-sheet-close").forEach((b) => b.click()));
        await sleep(300);
        await click(page, "#btn-bottom-menu");
        await sleep(400);
        const menu = await page.evaluate(() => [...document.querySelectorAll("[id$='-overlay']")].filter((o) => !o.classList.contains("hidden") && o.getClientRects().length).map((o) => o.id));
        check("[phone] ...☰ Menu opens the menu", menu.some((id) => /menu/i.test(id)), menu);
      } else {
        check(`[${size}] no bottom bar (a phone's alone)`, bar === null, bar);
      }
      await page.ctx.close();
    }
    {
      const barPhone = await open("phone", KIMJO, { "poolMasterCounter.barMode.v1": "1" });
      check("[phone 🍺] the bar board: no bottom bar (its own strip)", !(await visible(barPhone, "#board-bottom-bar")));
      await barPhone.ctx.close();
    }
    accounts = "out";
    // the board's upper-right corner: 🔑 Sign in signed out, 👤 My account signed in - every size, compact (2026-12-09, the owner)
    const corner = (page) => page.evaluate(() => {
      const box = (el) => { if (!el || el.classList.contains("hidden") || !el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), text: el.innerText.replace(/\s+/g, " ").trim(), label: el.getAttribute("aria-label"), href: el.getAttribute("href") }; };
      const qs = document.getElementById("btn-quick-settings").getBoundingClientRect(), sa = document.getElementById("btn-board-show-all").getBoundingClientRect();
      return { signin: box(document.getElementById("board-signin")), account: box(document.getElementById("btn-board-account")), iw: innerWidth, qsTop: Math.round(qs.top), qsRight: Math.round(Math.max(qs.right, sa.right)),
        fits: document.documentElement.scrollHeight <= innerHeight + 1, sideways: document.documentElement.scrollWidth > innerWidth };
    });
    for (const size of ["phone", "tablet", "desktop"]) {
      const page = await open(size, KIMJO);
      await sleep(800);
      const c = await corner(page);
      check(`[${size}] signed out: 🔑 Sign in in the board's upper-right corner (the first row, the right edge, clear of ⚙️ and 🔍), 44 px tall` + (size === "phone" ? ", its icon alone" : "") + " - no 👤 My account; the board still fits",
        !!c.signin && !c.account && c.signin.right >= c.iw - 40 && Math.abs(c.signin.top - c.qsTop) < 12 && c.signin.left > c.qsRight && c.signin.h >= 44 && c.signin.label === "Sign in" && /^\/signin\?next=/.test(c.signin.href || "") &&
        (size === "phone" ? c.signin.text === "🔑" && c.signin.w <= 60 : /Sign in/.test(c.signin.text)) && c.fits && !c.sideways, c);
      await shot(page, `corner_signin_${size}`);
      await page.ctx.close();
    }
    {
      const bar = await open("phone", KIMJO, { "poolMasterCounter.barMode.v1": "1" });
      await sleep(800);
      const key = await bar.evaluate(() => { const a = document.getElementById("bar-signin"); const r = a.getBoundingClientRect(); return { shown: !a.classList.contains("hidden") && r.width > 0, w: Math.round(r.width), h: Math.round(r.height), text: a.textContent.trim(), label: a.getAttribute("aria-label"),
        corner: !!document.querySelector("#board-signin:not(.hidden)") && document.getElementById("board-signin").getClientRects().length > 0,
        widest: Math.max(...[...document.querySelectorAll("#bar-tools > *")].filter((x) => x.getClientRects().length && x.id !== "bar-next").map((x) => Math.round(x.getBoundingClientRect().width))) }; });
      check("[phone 🍺] the bar board's 🔑 Sign in: a small icon (44 px tall, no wider than the other buttons), \"Sign in\" for a screen reader - the usual board's corner not shown there",
        key.shown && key.text === "🔑" && key.label === "Sign in" && key.h >= 44 && key.w <= 60 && key.w < key.widest + 1 && !key.corner, key);
      await shot(bar, "signin_icon_bar_phone");
      await bar.ctx.close();
    }
    accounts = "in";
    for (const size of ["phone", "tablet", "desktop"]) {
      const page = await open(size, KIMJO);
      await sleep(800);
      const c = await corner(page);
      check(`[${size}] signed in: 👤 My account in the same corner` + (size === "phone" ? " (its icon alone, \"My account\" for a screen reader)" : "") + ", no 🔑; the board still fits",
        !!c.account && !c.signin && c.account.right >= c.iw - 40 && Math.abs(c.account.top - c.qsTop) < 12 && c.account.left > c.qsRight && c.account.label === "My account" &&
        (size === "phone" ? c.account.w <= 60 : /My account/.test(c.account.text)) && c.fits && !c.sideways, c);
      if (size === "phone") {
        await click(page, "#btn-board-account");
        await sleep(300);
        const panel = await page.evaluate(() => { const p = document.getElementById("account-menu-panel"); const r = p.getBoundingClientRect(); return { open: !p.classList.contains("hidden"), left: Math.round(r.left), right: Math.round(r.right), iw: innerWidth }; });
        check("[phone] ...its drop-down opens on the screen", panel.open && panel.left >= 0 && panel.right <= panel.iw, panel);
        await shot(page, "corner_account_open_phone");
      }
      await shot(page, `corner_account_${size}`);
      await page.ctx.close();
    }
    accounts = "none";

    // ---------------- 6. ❔ explained on a tap, quiet otherwise ----------------
    {
      const GUESTS = "poolMasterCounter.barGuests.v1";
      const page = await open("phone", board({ players: [{ name: "Ann", playing: true }, { name: "Zed", playing: true }, { name: "Bob" }] }), {
        "poolMasterCounter.barMode.v1": "1", [GUESTS]: JSON.stringify({ zed: { name: "Zed", day: new Date().toISOString().slice(0, 10), at: new Date().toISOString() } }),
        "poolMasterCounter.ratings.v1": JSON.stringify({ Bob: { rating: 418, gamesPlayed: 12, history: [] } })
      });
      const quiet = await page.evaluate(() => ({ tag: (document.querySelector(".bar-guest-tag") || {}).textContent, bubble: !!document.querySelector("#explain-bubble:not(.hidden)") }));
      check("[phone 🍺] (Zed, a guest: \"🕐 Guest · 0/3 games\" on his card - nothing more said)", quiet.tag === "🕐 Guest · 0/3 games" && !quiet.bubble, quiet);
      const at = await page.evaluate(() => { const r = document.querySelector(".bar-guest-tag").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.touchscreen.tap(at.x, at.y);
      await sleep(400);
      const said = await page.evaluate(() => { const b = document.getElementById("explain-bubble"); return { text: b && !b.classList.contains("hidden") ? b.textContent : null, editing: !!document.querySelector(".player-name.is-editing"), games: JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).gameHistory.length }; });
      check("[phone 🍺] ❔ a tap on 🕐 0/3: \"Zed is a guest tonight: 0 of 3 games against regulars. After 3 they join the Club's list…\" - no name box, no rack", !!said.text && /Zed is a guest tonight: 0 of 3 games against regulars\. After 3 they join the Club's list/.test(said.text) && !said.editing && said.games === 0, said);
      await shot(page, "explain_guest_phone");
      await page.touchscreen.tap(200, 500);
      await sleep(300);
      check("[phone 🍺] ...gone at the next tap", !(await visible(page, "#explain-bubble")));
      // a rating number in ⇄ Switch Player
      await page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel.card-v2")].find((c) => /Ann/.test(c.querySelector(".player-name").textContent)).querySelector(".card-swap-btn").click());
      await sleep(400);
      const badge = await page.evaluate(() => { const row = [...document.querySelectorAll("#bench-list .bench-row")].find((r) => /Bob/.test(r.textContent)); const b = row && row.querySelector(".rating-badge"); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: b.textContent }; });
      if (badge) { await page.touchscreen.tap(badge.x, badge.y); await sleep(400); }
      const rating = await page.evaluate(() => { const b = document.getElementById("explain-bubble"); return { text: b && !b.classList.contains("hidden") ? b.textContent : null, sheet: !document.getElementById("bench-sheet-overlay").classList.contains("hidden"),
        seated: JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).players.filter((p) => p.playing).map((p) => p.name).join() }; });
      check("[phone 🍺] ❔ a tap on Bob's rating (418) in ⇄ Switch Player: \"Bob's rating: 418, this app's own skill score…\" - the list stays, nobody sits in", !!badge && !!rating.text && /^Bob's rating: 418, this app's own skill score/.test(rating.text) && rating.sheet && rating.seated === "Ann,Zed", { badge, rating });
      await shot(page, "explain_rating_phone");
      await page.ctx.close();
    }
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
