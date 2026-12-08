// ✏️ Names typed over on the board (2026-12-08, the owner: "make player 1 and player 2 names editable in the counter
// page, use drop list if there are already players in the club and of course text input, as usual we do for names.
// Keep the font!"; the UX test that day: everyone tapped "Player 1" to rename it and nothing happened).
// - a new device, Play 8-Ball: tap "Player 1" - a box in the card's own font (family, size, weight), empty with
//   "Player 1" faint in it;
//   "Maya" + Enter: the same seat renamed - no "Player 1" left on the roster, "Player 1 is Maya now.";
// - "Player 2" → "Jordan", kept by a tap elsewhere;
// - a number key while typing types (no rack scored); Escape puts the name back;
// - a rack for Maya, then "Maia" over her: someone new sits in, Maya waits with her win;
// - the usual name list under the box: those waiting (Maya), not those at the table; a pick sits Maya in for Jordan;
// - a name already at the table: "… is already playing", nothing changes;
// - 📋 Standings: "Maia and Maya are tied on 1 win.", each row's wins and losses ("Maya 1 W · 1 L");
// - 🏆 Leaderboard with two games played: a provisional ranking, said so - not "Nobody has played enough games";
// - 👥 Teams: two brought in from the Players sheet go one each to A and B (both went to A before);
// - a double tap on + (two real taps 300 ms apart) wins one rack; a tap a second later, another;
// - 🔍 Show all › 🏆 Leaderboard › ▶️ Back to the Game: the board, not the full page;
// - no page errors.
// Its own file server on 5512 (never 4173/4174).
// usage: node tests/probe_board_names.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 5512, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p === "/play") p = "/index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setBypassServiceWorker(true);
    await page.setViewport({ width: 1180, height: 820, hasTouch: true });
    await page.goto(BASE + "manifest.json");
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
    });
    await page.goto(BASE + "play?start=8ball", { waitUntil: "networkidle2" });
    await sleep(1500);
    const board = () => page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "{}");
      return {
        cards: [...document.querySelectorAll("#scoreboard .player-panel.card-v2 .player-name")].map((n) => (n.querySelector(".player-name-text") || n).textContent.trim()),
        roster: (s.players || []).map((p) => p.name + (p.playing ? "*" : "")),
        wins: Object.fromEntries((s.players || []).map((p) => [p.name, (s.playerWins || {})[p.id] || 0])),
        games: (s.gameHistory || []).length,
        banner: (document.getElementById("win-banner") || {}).textContent || "",
        toast: (document.getElementById("page-toast") || {}).textContent || ""
      };
    });
    const nameText = (i) => "#scoreboard .player-panel.card-v2:nth-of-type(" + (i + 1) + ") .player-name-text";
    const cardSel = async (i) => {
      const handles = await page.$$("#scoreboard .player-panel.card-v2 .player-name-text");
      return handles[i];
    };
    const editing = () => page.evaluate(() => {
      const box = document.querySelector("#scoreboard .player-name-input");
      if (!box) return null;
      const name = box.closest(".player-name"), cs = getComputedStyle(box), ns = getComputedStyle(name);
      const list = name.querySelector(".name-autocomplete-list");
      return { value: box.value, placeholder: box.placeholder, focused: document.activeElement === box, font: [cs.fontFamily, cs.fontSize, cs.fontWeight].join(" | "), nameFont: [ns.fontFamily, ns.fontSize, ns.fontWeight].join(" | "),
        list: list && !list.classList.contains("hidden") ? [...list.querySelectorAll("li")].map((li) => li.textContent) : [] };
    });
    const typeOver = (text) => page.keyboard.type(text);

    let b = await board();
    check("a new device, Play 8-Ball: Player 1 v Player 2 on the board", b.cards.join() === "Player 1,Player 2", b);
    const fontBefore = await page.evaluate(() => { const n = document.querySelector("#scoreboard .player-panel.card-v2 .player-name"), cs = getComputedStyle(n); return [cs.fontFamily, cs.fontSize, cs.fontWeight].join(" | "); });
    await (await cardSel(0)).click();
    await sleep(300);
    let ed = await editing();
    if (OUT) await page.screenshot({ path: path.join(OUT, "board_name_editing.png") });
    check("tap “Player 1”: a box over the name, in the card's own font (" + (ed && ed.font) + "), empty with “Player 1” faint in it, ready to type",
      !!ed && ed.value === "" && ed.placeholder === "Player 1" && ed.focused && ed.font === ed.nameFont && ed.font === fontBefore, { ed, fontBefore });
    await typeOver("Maya");
    await page.keyboard.press("Enter");
    await sleep(500);
    b = await board();
    check("...“Maya” + Enter: the same seat renamed - " + b.cards.join(" v ") + ", roster " + b.roster.join(", ") + ", “" + b.banner.trim().slice(0, 60) + "”",
      b.cards[0] === "Maya" && b.roster.join() === "Maya*,Player 2*" && /Player 1 is Maya now\./.test(b.banner), b);

    await (await cardSel(1)).click();
    await sleep(300);
    await typeOver("Jordan");
    await page.mouse.click(600, 40); // (a tap elsewhere keeps it)
    await sleep(600);
    b = await board();
    check("“Player 2” → “Jordan”, kept by a tap elsewhere: " + b.cards.join(" v ") + " (roster " + b.roster.join(", ") + ")", b.cards.join() === "Maya,Jordan" && b.roster.join() === "Maya*,Jordan*", b);

    await (await cardSel(0)).click();
    await sleep(300);
    await page.keyboard.press("1");
    await sleep(300);
    ed = await editing();
    await page.keyboard.press("Escape");
    await sleep(400);
    b = await board();
    check("a number key while typing types (“" + (ed && ed.value) + "”, no rack scored); Escape puts the name back: " + b.cards.join(" v "), !!ed && ed.value === "1" && b.games === 0 && b.cards.join() === "Maya,Jordan", { ed, b });

    // a rack for Maya, then a new name over her: someone new sits in
    await page.evaluate(() => { const plus = document.querySelectorAll("#scoreboard .player-panel.card-v2 .card-plus-zone .btn-ball.plus")[0]; plus.click(); });
    await sleep(800);
    await page.evaluate(() => { const x = document.querySelector("#win-banner .win-banner-close, #win-banner [data-close]"); if (x) x.click(); });
    b = await board();
    check("(a rack for Maya: " + b.games + " game, Maya " + b.wins.Maya + ")", b.games === 1 && b.wins.Maya === 1, b);
    await (await cardSel(0)).click();
    await sleep(300);
    await typeOver("Maia");
    await page.keyboard.press("Enter");
    await sleep(600);
    b = await board();
    check("...“Maia” over Maya (she has a game now): someone new sits in, Maya waits with her win - " + b.cards.join(" v ") + ", roster " + b.roster.join(", "),
      b.cards.join() === "Maia,Jordan" && b.roster.indexOf("Maya") !== -1 && b.wins.Maya === 1 && b.roster.indexOf("Maia*") !== -1, b);

    // the usual name list: those waiting, not those at the table; a pick sits them in
    await (await cardSel(1)).click();
    await sleep(400);
    ed = await editing();
    check("tap “Jordan”: the name list under the box - " + JSON.stringify(ed && ed.list) + " (Maya waiting; not Maia or Jordan, at the table)",
      !!ed && ed.list.indexOf("Maya") !== -1 && ed.list.indexOf("Maia") === -1 && ed.list.indexOf("Jordan") === -1, ed);
    await page.evaluate(() => {
      const li = [...document.querySelectorAll("#scoreboard .player-name .name-autocomplete-list li")].find((x) => x.textContent === "Maya");
      li.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    await sleep(600);
    b = await board();
    check("...Maya picked from it: she sits in for Jordan - " + b.cards.join(" v ") + ", roster " + b.roster.join(", "), b.cards.join() === "Maia,Maya" && b.roster.indexOf("Jordan") !== -1, b);

    if (OUT) await page.screenshot({ path: path.join(OUT, "board_before_already_playing.png") });
    const covered = await page.evaluate(() => {
      const t = document.querySelector("#scoreboard .player-panel.card-v2 .player-name-text"), r = t.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit && !t.contains(hit) ? (hit.id || hit.className || hit.tagName) : null;
    });
    check("(a tap on Maia's name reaches it, the banner over it or not: " + (covered || "nothing over it") + ")", covered === null, covered);
    // (the notices' banner may lie over the names - a tap on its words goes through to the name)
    await (await cardSel(0)).click();
    await sleep(300);
    await typeOver("maya");
    await page.keyboard.press("Enter");
    await sleep(500);
    b = await board();
    check("a name already at the table (“maya” over Maia): “" + b.toast.trim() + "”, nothing changes", /Maya is already playing/.test(b.toast) && b.cards.join() === "Maia,Maya", b);

    // ---- 📋 standings: a tie said as one, wins and losses; 🏆 the Leaderboard provisional before anyone has its games
    await page.evaluate(() => { const plus = document.querySelectorAll("#scoreboard .player-panel.card-v2 .card-plus-zone .btn-ball.plus")[0]; plus.click(); }); // (Maia beats Maya)
    await sleep(800);
    const standings = await page.evaluate(() => ({
      summary: (document.getElementById("standings-panel-summary") || {}).textContent || "",
      rows: [...document.querySelectorAll("#player-standings-list .standings-row")].map((li) => li.querySelector(".standings-name").firstChild.textContent + " " + li.querySelector(".standings-count").textContent)
    }));
    check("📋 Standings: “" + standings.summary + "” - " + standings.rows.join(" | "),
      standings.summary === "Maia and Maya are tied on 1 win." && standings.rows.indexOf("Maya 1 W · 1 L") !== -1 && standings.rows.indexOf("Maia 1 W · 0 L") !== -1 && standings.rows.indexOf("Jordan 0 W · 1 L") !== -1, standings);
    await page.goto(BASE + "play#leaderboard", { waitUntil: "networkidle2" });
    await sleep(1200);
    const lb = await page.evaluate(() => ({
      note: (document.getElementById("leaderboard-onboarding-note") || {}).textContent || "",
      noteShown: !document.getElementById("leaderboard-onboarding-note").classList.contains("hidden"),
      empty: !document.getElementById("leaderboard-empty-hint").classList.contains("hidden"),
      rows: [...document.querySelectorAll("#leaderboard-list .leaderboard-row .leaderboard-name-btn")].map((b) => b.firstChild.textContent)
    }));
    if (OUT) await page.screenshot({ path: path.join(OUT, "leaderboard_provisional.png") });
    check("🏆 Leaderboard, All Time, 2 games played: a provisional ranking (" + lb.rows.join(", ") + "), “" + lb.note.trim() + "”, not empty",
      !lb.empty && lb.rows.length === 3 && lb.noteShown && /^Provisional: nobody has \d+ games yet in this period/.test(lb.note), lb);

    // ---- 👥 doubles: two brought in from the Players sheet go one each to A and B (it was A, A) ----
    await page.goto(BASE + "play", { waitUntil: "networkidle2" });
    await sleep(800);
    await page.click("#btn-quick-settings"); await page.click("#btn-board-players");
    await sleep(300);
    await page.evaluate(() => [...document.getElementsByName("players-sheet-mode")].find((x) => x.value === "teams").click());
    await sleep(400);
    for (const n of ["Ann", "Bob"]) {
      await page.type("#players-sheet-add-name", n);
      await page.click("#players-sheet-add-form button[type=submit]");
      await sleep(300);
      await page.evaluate((n) => { const li = [...document.querySelectorAll("#players-sheet-list .players-sheet-row")].find((x) => x.querySelector(".players-sheet-name").firstChild.textContent === n); li.querySelector(".btn-playing").click(); }, n);
      await sleep(300);
    }
    const sides = await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")); const t = { A: [], B: [] }; s.players.filter((p) => p.playing).forEach((p) => { if (t[p.teamId]) t[p.teamId].push(p.name); }); return t; });
    check("👥 Teams, Ann then Bob brought in: one each to A and B - A " + sides.A.join(" & ") + " v B " + sides.B.join(" & "), sides.A.length === 2 && sides.B.length === 2, sides);

    // ---- a double tap on + (two real taps 300 ms apart): one rack; another a second later: a second rack ----
    await page.click("#btn-players-sheet-done").catch(() => {});
    await sleep(400);
    const gamesNow = () => page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).gameHistory.length);
    const g0 = await gamesNow();
    const pt = await page.evaluate(() => { const b = document.querySelector("#scoreboard .card-plus-zone .btn-ball.plus"), r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.click(pt.x, pt.y);
    await sleep(300);
    await page.mouse.click(pt.x, pt.y);
    await sleep(900);
    const g1 = await gamesNow();
    await page.evaluate(() => { const x = document.querySelector("#milestone-overlay:not(.hidden) #btn-milestone-close"); if (x) x.click(); });
    await page.mouse.click(pt.x, pt.y);
    await sleep(900);
    const g2 = await gamesNow();
    check("a double tap on + (300 ms apart): one rack (" + g0 + " → " + g1 + "); a tap a second later: another (" + g2 + ")", g1 === g0 + 1 && g2 === g1 + 1, { g0, g1, g2 });

    // ---- 🔍 Show all › 🏆 Leaderboard › ▶️ Back to the Game: the board, not the full page ----
    await page.evaluate(() => document.querySelectorAll("#milestone-overlay:not(.hidden) #btn-milestone-close").forEach((b) => b.click()));
    await page.click("#btn-board-show-all");
    await sleep(500);
    await page.evaluate(() => document.getElementById("btn-open-leaderboard").click());
    await sleep(700);
    await page.click("#btn-leaderboard-play-top");
    await sleep(900);
    const where = await page.evaluate(() => ({ board: document.getElementById("app").classList.contains("focus-mode") && !document.getElementById("app").classList.contains("hidden"), lb: !document.getElementById("view-leaderboard-page").classList.contains("hidden"), hash: location.hash }));
    check("🔍 Show all › 🏆 Leaderboard › ▶️ Back to the Game: the board (not the full page) - " + JSON.stringify(where), where.board && !where.lb, where);
  } catch (e) {
    check("the probe stopped: " + (e && e.stack || e), false);
  }
  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
