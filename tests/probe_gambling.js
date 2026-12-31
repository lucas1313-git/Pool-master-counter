// 💰 Gambling (2026-12-29 - index.html #gambling-panel in 🏁 After the game, js/app.js renderGamblingNow, the money
// rules js/lib/gambling.js; the owner: "we count how many balls are left on the table to account of money own ... we
// also count a win for one point ... a separate section called gambling"). Luc, Bob, Cid and Dee over two nights:
//   night 1: 8-Ball Luc beats Bob (3 balls left) · 8-Ball Bob beats Luc (2) · 9-Ball Luc beats Bob (4 - never counted
//            at 9-Ball) · 8-Ball Luc beats Dee (5 - Dee doesn't play for money)
//   night 2: 8-Ball Luc & Cid beat Bob & Dee (2) · 10-Ball Cid beats Luc · 8-Ball Bob beats Cid (0)
// With Luc, Bob and Cid marked 💰, from night 1: Bob owes Luc 4 - 3 + 5 + 1.50 = $7.50, Luc owes Cid $5, Bob owes Cid
// 1.50 - 1 = $0.50. The checks:
// - ☰ Menu › 💰 Gambling opens the panel, in 🏁 After the game; the defaults: ✓ balls counted at $1, a win $1 - $5 at
//   9- and 10-Ball -, every game (no day picked); nobody marked, or one: "Tick at least two players...";
// - marked: every game between them at once; a day picked (today): no debts, and why; ↺ All games: the three
//   debts again, the largest first; a device saved by the first 💰 version ("from today" set by itself): dropped once;
// - a debt picked: its history (4 games, newest first, no balls at 9-Ball), ⚪ a game's balls left put right (+1:
//   $8.50, in both players' saved copies), a game left out and back;
// - 💵 Paid amount $2.50 (into the history, off the debt), more than owed: asked first (Cancel: nothing), ✅ Debt paid:
//   asked, then even; 🗑️ a payment removed: the debt back up;
// - 📈 the graph: a dot for each row; a win at 9-Ball made $10, balls not counted: the debt again;
// - 🔎 the fuzzy search: "ci" finds Cid (the chips, the debts, a tap picks who owes), "lc" finds Luc; € for $;
// - reloaded: all of it kept; 💾 Back up now: the backup has it;
// - a live game with 🧩 Balls left off: a rack between two players marked 💰 still offers the balls left (not between
//   two who aren't); its debt in the panel;
// - 🌱 Basic: no panel, no ☰ Menu row; a phone: no sideways scroll; French; no page errors.
// Its own file server on 4367.   usage: node tests/probe_gambling.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4367, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const G = "poolMasterCounter.gambling.v1";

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
  let nights = [], ts = {};
  try {
    const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    const LAPTOP = { width: 1280, height: 900 };
    // a device of its own (opts: features, lang, gambling, games: false for none)
    async function device(viewport, opts) {
      opts = opts || {};
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push("console: " + m.text()); });
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      const seeded = await page.evaluate((opts) => {
        localStorage.clear();
        const out = {}, now = new Date(), days = [], stamps = {};
        const dayOf = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        // (one game in each of its players' logs: winners, losers, a team's partners)
        const game = (key, t, type, winners, losers, balls) => {
          const iso = new Date(t).toISOString(), team = winners.length > 1 || losers.length > 1, day = dayOf(new Date(t));
          stamps[key] = iso;
          winners.concat(losers).forEach((name) => {
            const won = winners.includes(name), side = won ? winners : losers, other = won ? losers : winners;
            const log = (out[name] = out[name] || { name, sessions: [] });
            let s = log.sessions.find((x) => x.date === day);
            if (!s) log.sessions.push((s = { date: day, wins: 0, gamesWon: [], opponents: [], games: [] }));
            other.forEach((o) => { if (!s.opponents.includes(o)) s.opponents.push(o); });
            s.games.push({ ts: iso, gameType: type, gameLabel: type, target: 1, unit: "rack", result: won ? "won" : "lost", winnerNames: winners.slice(), opponentNames: other.slice(), teammateNames: side.filter((n) => n !== name), isTeam: team, ballsLeftOnTable: balls });
            if (won) s.wins += 1;
          });
        };
        // (from the pool day - before 5 a.m. it's still yesterday's - so "today" is always after the second night)
        const pool = new Date(now);
        if (pool.getHours() < 5) pool.setDate(pool.getDate() - 1);
        const start = (ago) => new Date(pool.getFullYear(), pool.getMonth(), pool.getDate() - ago, 20, 0).getTime();
        if (opts.games !== false) {
          const a = start(3), b = start(1);
          days.push(dayOf(new Date(a)), dayOf(new Date(b)));
          game("g1", a, "8ball", ["Luc"], ["Bob"], 3);
          game("g2", a + 600000, "8ball", ["Bob"], ["Luc"], 2);
          game("g3", a + 1200000, "9ball", ["Luc"], ["Bob"], 4);
          game("g4", a + 1800000, "8ball", ["Luc"], ["Dee"], 5);
          game("g5", b, "8ball", ["Luc", "Cid"], ["Bob", "Dee"], 2);
          game("g6", b + 600000, "10ball", ["Cid"], ["Luc"], null);
          game("g7", b + 1200000, "8ball", ["Bob"], ["Cid"], 0);
          localStorage.setItem("poolMasterCounter.playerStats.v1", JSON.stringify(out));
        }
        localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
        localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
        localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify(opts.features || { preset: "full", off: [] }));
        if (opts.lang) localStorage.setItem("poolMasterCounter.language.v1", opts.lang);
        if (opts.gambling) localStorage.setItem("poolMasterCounter.gambling.v1", JSON.stringify(opts.gambling));
        Object.keys(opts.extra || {}).forEach((k) => localStorage.setItem(k, opts.extra[k]));
        return { days, stamps };
      }, opts);
      if (opts.games !== false) { nights = seeded.days; ts = seeded.stamps; }
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1000);
      return page;
    }
    // ☰ Menu › 💰 Gambling
    const openPanel = async (page) => {
      await page.evaluate(() => document.getElementById("btn-board-menu").click());
      await sleep(400);
      const found = await page.evaluate(() => {
        const b = [...document.querySelectorAll("#board-menu-overlay button")].find((x) => x.offsetParent !== null && /💰/.test(x.textContent));
        if (b) b.click();
        return !!b;
      });
      await sleep(700);
      return found;
    };
    const look = (page) => page.evaluate(() => {
      const p = document.getElementById("gambling-panel");
      const txt = (id) => (document.getElementById(id) || {}).textContent || "";
      return {
        open: !p.classList.contains("collapsed") && !!p.getClientRects().length,
        zone: p.dataset.zone,
        summary: txt("gambling-panel-summary"),
        owed: txt("gambling-owed"),
        owes: document.getElementById("gambling-owes").value,
        to: document.getElementById("gambling-to").value,
        balances: [...document.querySelectorAll("#gambling-balances .gambling-balance-who")].map((e) => e.textContent),
        whys: [...document.querySelectorAll("#gambling-balances .gambling-balance-why")].map((e) => e.textContent),
        empty: [...document.querySelectorAll("#gambling-balances .empty-hint")].map((e) => e.textContent).join(),
        chips: [...document.querySelectorAll("#gambling-players .gs-chip")].map((c) => (c.querySelector("input").checked ? "✓" : "") + c.textContent.trim()),
        found: [...document.querySelectorAll("#gambling-search-results button")].map((b) => b.textContent),
        history: [...document.querySelectorAll("#gambling-history .gambling-history-row")].map((li) => ({ ts: li.dataset.ts, kind: li.classList.contains("is-payment") ? "payment" : "game", out: li.classList.contains("is-left-out"), what: li.querySelector(".gambling-history-what").textContent, balls: li.querySelector(".gambling-balls-value") ? li.querySelector(".gambling-balls-value").textContent : null, price: (li.querySelector(".gambling-history-price") || {}).textContent || "", after: li.querySelector(".gambling-history-balance").textContent })),
        countBalls: document.getElementById("gambling-count-balls").checked,
        ballPrice: document.getElementById("gambling-ball-price").value,
        ballPriceOff: document.getElementById("gambling-ball-price").disabled,
        prices: Object.fromEntries([...document.querySelectorAll("#gambling-win-prices input, #gambling-win-prices-more input")].map((i) => [i.dataset.gameType, i.value])),
        from: document.getElementById("gambling-from").value,
        graph: !document.getElementById("gambling-graph").classList.contains("hidden"),
        dots: document.querySelectorAll("#gambling-graph circle").length,
        allGames: !document.getElementById("btn-gambling-all-games").classList.contains("hidden"),
        fromNote: txt("gambling-from-note"),
        facts: txt("gambling-facts")
      };
    });
    const setInput = async (page, sel, value) => { await page.evaluate((sel, value) => { const el = document.querySelector(sel); el.value = value; el.dispatchEvent(new Event("change", { bubbles: true })); }, sel, value); await sleep(300); };
    const mark = (page, name) => page.evaluate((name) => { const box = document.querySelector('#gambling-players input[data-name="' + name + '"]'); box.click(); }, name);
    const rowOf = (page, key) => '#gambling-history li[data-ts="' + ts[key] + '"]';
    const confirmBox = (page) => page.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o.classList.contains("hidden") ? null : document.getElementById("confirm-modal-message").textContent; });
    const toast = (page) => page.evaluate(() => { const t = document.getElementById("page-toast"); return t && !t.classList.contains("hidden") ? t.textContent : ""; });
    const stored = (page) => page.evaluate((G) => JSON.parse(localStorage.getItem(G) || "null"), G);

    // ---- a laptop ----
    const lap = await device(LAPTOP);
    check("☰ Menu has 💰 Gambling", await openPanel(lap));
    let s = await look(lap);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await lap.screenshot({ path: path.join(OUT, "gambling_empty.png"), fullPage: false }); }
    check("...it opens the panel, in 🏁 After the game", s.open && s.zone === "post", s);
    const today = await lap.evaluate(() => { const d = new Date(); if (d.getHours() < 5) d.setDate(d.getDate() - 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); });
    const inView = await lap.evaluate(() => ({ main: [...document.querySelectorAll("#gambling-win-prices input")].map((i) => i.dataset.gameType).join(), folded: !document.querySelector(".gambling-more-prices").open, order: [...document.querySelectorAll("#gambling-panel-body > h3")].map((h) => h.textContent).join(" | ") }));
    check("the order: 💰 who plays, 💸 debts, 📜 history, ⚙️ prices - 8-, 9- and 10-Ball in view, the other games folded", inView.order === "💰 Who plays for money | 💸 Debts | 📜 History | ⚙️ The prices" && inView.main === "8ball,9ball,10ball" && inView.folded, inView);
    const NEED_TWO = "Tick at least two players under 💰 Who plays for money: the games between them show here, with their balls left.";
    check("the defaults: ✓ count balls left hanging at $1, a win $1 - 9-Ball and 10-Ball $5 -, every game counted (no day picked, no ↺)", s.countBalls && s.ballPrice === "1" && s.prices["8ball"] === "1" && s.prices["9ball"] === "5" && s.prices["10ball"] === "5" && s.prices.straight === "1" && s.from === "" && !s.allGames && /^Every game counts, from the first one\./.test(s.fromNote), s);
    check("nobody marked: the four players to pick, “Mark the players who play for money.”, and why nothing shows", s.chips.join() === "Bob,Cid,Dee,Luc" && s.summary === "Mark the players who play for money." && s.empty === NEED_TWO, s);
    await mark(lap, "Luc");
    await sleep(250);
    check("...Luc alone: still “Tick at least two players…”", (await look(lap)).empty === NEED_TWO);
    for (const n of ["Bob", "Cid"]) { await mark(lap, n); await sleep(250); }
    s = await look(lap);
    if (OUT) await lap.screenshot({ path: path.join(OUT, "gambling_debts.png") });
    check("Luc, Bob and Cid marked 💰 (first in the list): every game between them counts at once - the three debts", s.chips.slice(0, 3).join() === "✓Luc,✓Bob,✓Cid" && s.balances.length === 3, s);
    await setInput(lap, "#gambling-from", today);
    s = await look(lap);
    check("a day picked (today): only the games from then - no debts, and why: “(Counting only from … - ↺ All games shows every game.)”, ↺ there", s.balances.length === 0 && /^No debts\. \(Counting only from .+ - ↺ All games shows every game\.\)$/.test(s.empty) && s.allGames && /^Only the games from .+ on count\.$/.test(s.fromNote), s);
    await lap.click("#btn-gambling-all-games");
    await sleep(300);
    s = await look(lap);
    check("↺ All games: every game again (back in time) - the three debts, the largest first", s.balances.join(" | ") === "Bob owes Luc $7.50 | Luc owes Cid $5 | Bob owes Cid $0.50", s.balances);
    check("...why, under each: “Luc: 3 wins, 5 balls · Bob: 1 win” (9-Ball's balls not counted)", s.whys[0] === "Luc: 3 wins, 5 balls · Bob: 1 win", s.whys);
    check("...the folded panel's line: the largest, and 2 more", s.summary === "Bob owes Luc $7.50 and 2 more debts", s.summary);
    check("...nothing picked yet: the two lists on the largest debt - “Bob owes Luc $7.50”", s.owes === "Bob" && s.to === "Luc" && s.owed === "Bob owes Luc $7.50", s);
    await setInput(lap, "#gambling-to", "");
    s = await look(lap);
    check("...“to” Everyone: “Bob owes $8 in all”", s.owes === "Bob" && s.to === "" && s.owed === "Bob owes $8 in all", s);
    await lap.evaluate(() => document.querySelector("#gambling-balances .gambling-balance-btn").click());
    await sleep(300);
    s = await look(lap);
    check("a tap on Bob → Luc: the two lists say so, “Bob owes Luc $7.50”", s.owes === "Bob" && s.to === "Luc" && s.owed === "Bob owes Luc $7.50", s);
    const order = s.history.map((h) => h.ts);
    check("...their history: the 4 games between them, newest first (the team game, 9-Ball, 8-Ball, 8-Ball)", order.join() === [ts.g5, ts.g3, ts.g2, ts.g1].join(), s.history);
    check("...over it: “4 games · 7 balls left on the table · since …” (the balls counted - none at 9-Ball)", /^4 games · 7 balls left on the table · since .+/.test(s.facts), s.facts);
    const h3 = s.history.find((h) => h.ts === ts.g3), h1 = s.history.find((h) => h.ts === ts.g1), h5 = s.history.find((h) => h.ts === ts.g5);
    check("...9-Ball: no balls to count, “A win = $5”; 8-Ball: ⚪ 3, “A win + 3 balls = $4”; the team game: +$1.50 (half of $3)", h3.balls === null && h3.price === "A win = $5" && h1.balls === "3" && h1.price === "A win + 3 balls = $4" && /^\+\$1\.50 · Bob owes Luc \$7\.50$/.test(h5.after), { h3, h1, h5 });
    // ⚪ go back in time: a game's balls left put right
    await lap.evaluate((sel) => document.querySelector(sel + " .gambling-balls-step:last-of-type").click(), rowOf(lap, "g1"));
    await sleep(400);
    s = await look(lap);
    await sleep(300);
    const copies = await lap.evaluate(async (t) => { const st = await window.PMCBigStore.load("playerStats", null); return ["Luc", "Bob"].map((n) => st[n].sessions.flatMap((x) => x.games).find((g) => g.ts === t).ballsLeftOnTable); }, ts.g1);
    check("⚪ + on that game: 4 balls - $8.50, saved in Luc's and Bob's copies of it", s.owed === "Bob owes Luc $8.50" && s.history.find((h) => h.ts === ts.g1).balls === "4" && copies.join() === "4,4", { owed: s.owed, copies });
    await lap.evaluate((sel) => document.querySelector(sel + " .gambling-counts input").click(), rowOf(lap, "g2"));
    await sleep(300);
    s = await look(lap);
    check("a game left out (Bob's win, $3): “Left out: no money”, Bob owes Luc $11.50", s.owed === "Bob owes Luc $11.50" && s.history.find((h) => h.ts === ts.g2).out && s.history.find((h) => h.ts === ts.g2).price === "Left out: no money", s);
    await lap.evaluate((sel) => document.querySelector(sel + " .gambling-counts input").click(), rowOf(lap, "g2"));
    await sleep(300);
    check("...and back in: $8.50", (await look(lap)).owed === "Bob owes Luc $8.50");
    // 💵 Paid amount
    await setInput(lap, "#gambling-paid-amount", "2.5");
    await lap.click("#btn-gambling-paid");
    await sleep(300);
    s = await look(lap);
    check("💵 Paid amount $2.50: “Saved: Bob paid Luc $2.50.”, first in the history, Bob owes Luc $6", /Saved: Bob paid Luc \$2\.50\./.test(await toast(lap)) && s.owed === "Bob owes Luc $6" && s.history[0].kind === "payment" && s.history[0].what === "💵 Bob paid Luc $2.50" && s.history[0].after === "−$2.50 · Bob owes Luc $6", { toast: await toast(lap), s: s.history[0], owed: s.owed });
    await setInput(lap, "#gambling-paid-amount", "10");
    await lap.click("#btn-gambling-paid");
    await sleep(300);
    const more = await confirmBox(lap);
    if (more) { await lap.click("#btn-confirm-modal-cancel"); await sleep(300); }
    check("$10, more than the $6 owed: asked first - Cancel saves nothing", /more than the \$6 owed/.test(more || "") && (await stored(lap)).payments.length === 1, more);
    // ✅ Debt paid
    await lap.click("#btn-gambling-debt-paid");
    await sleep(300);
    const all = await confirmBox(lap);
    if (all) { await lap.click("#btn-confirm-modal-ok"); await sleep(400); }
    s = await look(lap);
    check("✅ Debt paid: asked (“Bob paid Luc all of it, $6?”), then “Bob and Luc are even.”, ✅ greyed", all === "Bob paid Luc all of it, $6?" && s.owed === "Bob and Luc are even." && (await lap.$eval("#btn-gambling-debt-paid", (b) => b.disabled)) && s.history[0].what === "💵 Bob paid Luc all of it: $6", { all, s: s.owed, h: s.history[0] });
    check("...the debts left: Luc → Cid $5, Bob → Cid $0.50", s.balances.join(" | ") === "Luc owes Cid $5 | Bob owes Cid $0.50", s.balances);
    // 🗑️ a payment removed
    await lap.evaluate(() => [...document.querySelectorAll("#gambling-history .gambling-history-row.is-payment")].find((li) => /\$2\.50/.test(li.textContent)).querySelector(".gambling-payment-delete").click());
    await sleep(300);
    const del = await confirmBox(lap);
    if (del) { await lap.click("#btn-confirm-modal-ok"); await sleep(400); }
    s = await look(lap);
    check("🗑️ the $2.50 payment removed (asked first): Bob owes Luc $2.50 again", /Remove this payment - Bob paid Luc \$2\.50\?/.test(del || "") && s.owed === "Bob owes Luc $2.50", { del, owed: s.owed });
    // 📈
    await lap.evaluate(() => document.getElementById("gambling-graph-on").click());
    await sleep(300);
    s = await look(lap);
    if (OUT) { const el = await lap.$("#gambling-panel"); await el.screenshot({ path: path.join(OUT, "gambling_panel.png") }); }
    check("📈 Show it as a graph: a dot for each of the history's 5 rows (4 games, 1 payment)", s.graph && s.dots === 5 && s.history.length === 5, { graph: s.graph, dots: s.dots, rows: s.history.length });
    // the prices
    await setInput(lap, '#gambling-win-prices input[data-game-type="9ball"]', "10");
    check("a win at 9-Ball made $10: Bob owes Luc $7.50", (await look(lap)).owed === "Bob owes Luc $7.50");
    await lap.evaluate(() => document.getElementById("gambling-count-balls").click());
    await sleep(300);
    s = await look(lap);
    check("balls left not counted: Bob owes Luc $4.50 (wins alone), the ball's price greyed", s.owed === "Bob owes Luc $4.50" && s.ballPriceOff && !s.countBalls, s);
    await lap.evaluate(() => document.getElementById("gambling-count-balls").click());
    await sleep(300);
    // 🔎
    await lap.evaluate(() => { const i = document.getElementById("gambling-search"); i.value = "ci"; i.dispatchEvent(new Event("input", { bubbles: true })); });
    await sleep(300);
    s = await look(lap);
    check("🔎 “ci”: Cid found - the chips Cid alone, the debts with him, a button to pick", s.found.join() === "Cid" && s.chips.join() === "✓Cid" && s.balances.join(" | ") === "Luc owes Cid $5 | Bob owes Cid $0.50", s);
    await lap.evaluate(() => document.querySelector("#gambling-search-results button").click());
    await sleep(300);
    s = await look(lap);
    check("...tapped: Cid picked, against everyone: “Cid is owed $5.50 in all”", s.owes === "Cid" && s.to === "" && s.owed === "Cid is owed $5.50 in all", s);
    await lap.evaluate(() => { const i = document.getElementById("gambling-search"); i.value = "lc"; i.dispatchEvent(new Event("input", { bubbles: true })); });
    await sleep(300);
    check("...“lc” (the letters in order): Luc", (await look(lap)).found.join() === "Luc");
    await lap.evaluate(() => { const i = document.getElementById("gambling-search"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); });
    await setInput(lap, "#gambling-currency", "€");
    check("€ for $: “Cid is owed €5.50 in all”", (await look(lap)).owed === "Cid is owed €5.50 in all");
    // kept
    await lap.reload({ waitUntil: "networkidle2" });
    await sleep(900);
    await openPanel(lap);
    s = await look(lap);
    const st = await stored(lap);
    check("reloaded: kept - the three marked, every game, 9-Ball $10, €, one payment", st.players.join() === "Luc,Bob,Cid" && st.from === "" && st.winPrices["9ball"] === 10 && st.currency === "€" && st.payments.length === 1 && s.balances[0] === "Bob owes Luc €7.50", { st, b: s.balances });
    // 💾 in a backup
    const dl = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-gambling-"));
    const cdp = await lap.target().createCDPSession();
    await cdp.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dl });
    await lap.evaluate(() => { const p = document.getElementById("backup-panel"); if (p.classList.contains("collapsed")) document.getElementById("btn-toggle-backup-panel").click(); });
    await sleep(300);
    await lap.click("#btn-backup-now");
    for (let i = 0; i < 20 && !(await confirmBox(lap)); i++) await sleep(100);
    if (await confirmBox(lap)) await lap.click("#btn-confirm-modal-ok");
    await sleep(400);
    await lap.evaluate(() => { const b = document.getElementById("btn-bk-to-downloads"); if (b) b.click(); });
    let backup = null;
    for (let i = 0; i < 30 && !backup; i++) { await sleep(200); const f = fs.readdirSync(dl).find((x) => x.endsWith(".json")); if (f) try { backup = JSON.parse(fs.readFileSync(path.join(dl, f), "utf8")); } catch (e) {} }
    check("💾 Back up now: the backup carries 💰 - the players, the prices, the payment", !!backup && backup.gambling && backup.gambling.players.length === 3 && backup.gambling.payments.length === 1 && backup.gambling.winPrices["9ball"] === 10, backup && backup.gambling);
    fs.rmSync(dl, { recursive: true, force: true });

    // ---- a live game, 🧩 Balls left off ----
    const quickGame = async (page, a, b) => {
      await page.evaluate(() => document.getElementById("btn-quick-game").click());
      await sleep(300);
      await page.click("#quick-game-race-to");
      await sleep(150);
      await page.keyboard.type("3");
      await page.type("#quick-game-player1", a);
      await page.type("#quick-game-player2", b);
      await page.click("#btn-quick-game-start");
      await sleep(800);
    };
    const winRack = async (page, name) => {
      await page.evaluate((name) => [...document.querySelectorAll("#scoreboard button.btn-ball.plus")].find((x) => x.getAttribute("aria-label").endsWith(" for " + name)).click(), name);
      await sleep(1300);
      await page.evaluate(() => { const m = document.getElementById("btn-win-banner-more"); if (m) m.click(); });
      await sleep(250);
      return page.evaluate(() => !!document.getElementById("win-banner-balls-value"));
    };
    const live = await device(LAPTOP, { games: false, features: { preset: "custom", off: ["ballsLeft"] }, gambling: { players: ["Kim", "Jo"] } });
    await quickGame(live, "Kim", "Jo");
    const asked = await winRack(live, "Kim");
    if (asked) { await live.evaluate(() => document.querySelector("#win-banner .balls-left-btn.plus").click()); await sleep(200); await live.evaluate(() => document.querySelector("#win-banner .balls-left-btn.plus").click()); await sleep(300); }
    check("🧩 Balls left off, Kim and Jo marked 💰: Kim's rack still offers the balls left", asked);
    await openPanel(live);
    s = await look(live);
    check("...its debt in the panel, from today's open session: “Jo owes Kim $2” (a win + 1 ball)", s.owed === "Jo owes Kim $2" || s.balances[0] === "Jo owes Kim $2", s);
    const plain = await device(LAPTOP, { games: false, features: { preset: "custom", off: ["ballsLeft"] } });
    await quickGame(plain, "Kim", "Jo");
    check("...not marked: no balls left offered (🧩 Balls left off, as before)", !(await winRack(plain, "Kim")));

    // ---- a device saved by the first 💰 version, 2026-12-29 (it counted from the day the panel was first used, by itself) ----
    const old = await device(LAPTOP, { gambling: { players: ["Luc", "Bob", "Cid"], from: today } });
    await openPanel(old);
    s = await look(old);
    check("saved by the first 💰 version with “from today” set by itself: dropped once - every game, the three debts", s.from === "" && s.balances.length === 3 && !(await stored(old)).from && !(await old.evaluate(() => localStorage.getItem("undefined"))), { from: s.from, b: s.balances });
    const picked = await device(LAPTOP, { gambling: { players: ["Luc", "Bob", "Cid"], from: nights[1] }, extra: { "poolMasterCounter.gamblingFromFix.v1": "1" } });
    await openPanel(picked);
    check("...a day picked since: kept (the second night - Bob owes Luc $1.50 for its team game, Cid's 10-Ball…)", (await look(picked)).from === nights[1] && (await look(picked)).balances.join(" | ") === "Luc owes Cid $5 | Bob owes Luc $1.50 | Bob owes Cid $0.50", (await look(picked)).balances);

    // ---- 🌱 Basic ----
    const basic = await device(LAPTOP, { features: { preset: "basic", off: [] } });
    const basicLook = await basic.evaluate(() => ({ panel: !!document.getElementById("gambling-panel").getClientRects().length }));
    check("🌱 Basic: no 💰 panel, no ☰ Menu row", !basicLook.panel && !(await openPanel(basic)), basicLook);

    // ---- a phone, French ----
    const ph = await device(PHONE, { lang: "french", gambling: { players: ["Luc", "Bob", "Cid"], from: "2000-01-01" } });
    await openPanel(ph);
    s = await look(ph);
    const wide = await ph.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth, heading: document.querySelector("#gambling-panel h2").textContent }));
    if (OUT) await ph.screenshot({ path: path.join(OUT, "gambling_phone_fr.png") });
    check("a phone, French: “💰 Paris d'argent”, “Bob doit 7,50 $ à Luc” (the sign after, the French way), no sideways scroll", wide.heading === "💰 Paris d'argent" && /^Bob doit 7,50\u00a0\$ à Luc$/.test(s.balances[0]) && wide.scroll <= wide.inner, { wide, b: s.balances });

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
