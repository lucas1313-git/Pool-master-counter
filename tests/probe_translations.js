// The translation pass (2026-12-09, the review: Gérard in Quebec French, Sofía in Spanish), on a phone
// (390x844), in French and in Spanish:
// - the first window, the board, ⚙️ Quick settings and the Leaderboard: no raw key ("voice.clickerNone"),
//   no "{{placeholder}}", none of the English the review saw left ("Standby", "Focus Mode", "Mode Focus",
//   "Round Robin", "Stats", "score" in French...);
// - French: a non-breaking space before every ! ? : ; (no line starts with "!"), "pointage", not "score";
// - the full page's day notes line in the language, its plurals right: "10 parties aujourd'hui · 2 joueurs ·
//   pas encore de notes" (French: 0 and 1 singular), "10 partidas hoy · 2 jugadores · aún sin notas", and
//   Recent Games' "10 parties dans les dernières 24 heures." (both were English in every language);
// - Tagalog: 📈 History over 4 nights says "· 4 gabi" - the singular "· 1 gabi" came up for 5 (CLDR's
//   Filipino "one" takes 2, 3, 5, 7, 8...; a One sentence now means 1 alone);
// - no page errors.
// Its own file server on 4850.
// usage: node tests/probe_translations.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4850, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2] || null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1600) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EN = JSON.parse(fs.readFileSync(path.join(REPO, "languages/english.json"), "utf8"));
const KEYS = Object.keys(EN);

// 4 nights of racks (as probe_history.js seeds them): 12, 8, 4 and 1 days ago
function logs() {
  const out = {};
  const now = new Date();
  const add = (name, ts, won, opp) => {
    const d = new Date(ts);
    const day = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const log = (out[name] = out[name] || { name, sessions: [] });
    let s = log.sessions.find((x) => x.date === day);
    if (!s) log.sessions.push((s = { date: day, wins: 0, gamesWon: [], opponents: [], games: [] }));
    s.games.push({ ts: new Date(ts).toISOString(), gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", result: won ? "won" : "lost", winnerNames: [won ? name : opp], opponentNames: [opp], teammates: [] });
    if (won) s.wins += 1;
  };
  const evening = (ago) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago, 20, 0).getTime();
  const night = (ago, racks) => racks.forEach(([w, l], i) => { const t = evening(ago) + i * 600000; add(w, t, true, l); add(l, t, false, w); });
  const many = (w, l, n) => Array.from({ length: n }, () => [w, l]);
  night(12, [].concat(many("Ace", "Bob", 8), many("Bob", "Ace", 4)));
  night(8, [].concat(many("Cid", "Bob", 6), many("Bob", "Cid", 4)));
  night(4, [].concat(many("Bob", "Ace", 5), many("Ace", "Bob", 4)));
  night(1, [].concat(many("Dee", "Cid", 5), many("Cid", "Dee", 5)));
  return out;
}

(async () => {
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  let page = null;
  const fresh = async (lang, seeded) => {
    if (page) await page.close();
    page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(lang + ": " + e.message));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(BASE + "manifest.json");
    await page.evaluate((lang, seeded, logs) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.language.v1", lang);
      if (!seeded) return;
      ["onboardingSeen", "boardTipsSeen", "homeScreenTipSeen", "migratedFromRepo", "newcomerRatingRules", "teamRatingRules"].forEach((k) => localStorage.setItem("poolMasterCounter." + k + ".v1", "1"));
      // (not the Leaderboard popping up over the board: shown a minute ago)
      localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now()));
      localStorage.setItem("poolMasterCounter.playerStats.v1", JSON.stringify(logs));
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({
        players: ["Ace", "Bob", "Cid", "Dee"].map((n) => ({ id: n.toLowerCase(), name: n, playing: n === "Ace" || n === "Bob", balls: 0 })),
        playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
        currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
      }));
    }, lang, seeded, logs());
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await sleep(1300);
  };
  // the words a player sees (visible elements' own text, placeholders and aria-labels left aside)
  const seen = () => page.evaluate(() => {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walk.nextNode())) {
      const el = n.parentElement;
      if (!el || !n.textContent.trim() || el.closest("script, style, .sr-only, .visually-hidden, [aria-hidden=true]")) continue;
      if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
      out.push(n.textContent.trim());
    }
    return out;
  });
  const shot = async (name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };
  const LEFT = { french: /\b(Standby|Focus Mode|Mode Focus|Round Robin|Stats|scores?|Scores?|MVP|e-mail)\b/, spanish: /\b(Standby|Focus Mode|Round Robin|Skunker|Day Report)\b/ };
  const look = (lang, where, texts) => {
    const raw = texts.filter((t) => KEYS.indexOf(t) !== -1 || /\{\{\w+\}\}/.test(t));
    check(lang + ", " + where + ": no raw key, no {{placeholder}} (" + texts.length + " texts)", raw.length === 0, raw);
    const left = texts.filter((t) => LEFT[lang].test(t));
    check(lang + ", " + where + ": none of the English the review saw left", left.length === 0, left);
    if (lang === "french") {
      const sp = texts.filter((t) => / [!?:;]/.test(t) || /« | »/.test(t));
      check("french, " + where + ": a non-breaking space before ! ? : ; and inside « »", sp.length === 0, sp);
    }
  };
  const tap = (sel) => page.evaluate((sel) => document.querySelector(sel).click(), sel);

  try {
    for (const lang of ["french", "spanish"]) {
      // ---- the first window ----
      await fresh(lang, false);
      const first = await page.evaluate(() => !document.getElementById("first-run-overlay").classList.contains("hidden"));
      check(lang + ": the first window is up", first);
      look(lang, "the first window", await seen());
      await shot(lang + "_1_first_window");

      // ---- the board, ⚙️ Quick settings, the full page, the Leaderboard ----
      await fresh(lang, true);
      look(lang, "the board", await seen());
      await shot(lang + "_2_board");
      await tap("#btn-quick-settings");
      await sleep(500);
      look(lang, "⚙️ Quick settings", await seen());
      await shot(lang + "_3_quick_settings");
      await tap("#btn-quick-settings");
      await sleep(300);
      await tap("#btn-board-show-all");
      await sleep(700);
      const lines = await page.evaluate(() => ({ notes: (document.getElementById("day-notes-panel-summary") || {}).textContent, recent: (document.getElementById("history-panel-summary") || {}).textContent }));
      // (the plurals: French 0 and 1 singular, Spanish 1 alone - "last night" is today before 5 a.m.)
      const one = (n) => (lang === "french" ? n <= 1 : n === 1);
      const m = lang === "french"
        ? (lines.notes || "").match(/^(\d+) (parties?) aujourd'hui · (\d+) (joueurs?) · pas encore de notes$/)
        : (lines.notes || "").match(/^(\d+) (partidas?) hoy · (\d+) (jugadores?|jugador) · aún sin notas$/);
      const agrees = !!m && one(+m[1]) === !/s$/.test(m[2]) && one(+m[3]) === !/s$/.test(m[4]);
      const r = lang === "french"
        ? /^(Aucune partie dans les dernières 24 heures\.|1 partie dans les dernières 24 heures\.|([2-9]|\d\d+) parties dans les dernières 24 heures\.)$/
        : /^(Ninguna partida en las últimas 24 horas\.|1 partida en las últimas 24 horas\.|([2-9]|\d\d+) partidas en las últimas 24 horas\.)$/;
      check(lang + ": the full page's day notes and Recent Games lines in the language, plurals right - \"" + lines.notes + "\", \"" + lines.recent + "\"", agrees && r.test(lines.recent || ""), lines);
      await tap("#btn-open-leaderboard");
      await sleep(900);
      look(lang, "the Leaderboard", await seen());
      await shot(lang + "_4_leaderboard");
    }

    // ---- Tagalog: a One sentence means 1 alone ----
    await fresh("tagalog", true);
    await page.setViewport({ width: 1180, height: 820 });
    await sleep(300);
    await tap("#btn-open-leaderboard");
    await sleep(700);
    await tap("#btn-leaderboard-history");
    await sleep(900);
    const range = await page.evaluate(() => document.getElementById("history-range-label").textContent);
    check("tagalog: 📈 History over 4 nights - \"" + range + "\" (not \"· 1 gabi\")", / · 4 gabi$/.test(range) && / – /.test(range), range);
  } finally {
    check("no page errors", errors.length === 0, errors);
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack)); process.exit(1); });
