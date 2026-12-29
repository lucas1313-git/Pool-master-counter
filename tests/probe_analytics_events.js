// 📊 Usage tracking's own events (js/analytics.js, js/app.js trackAction / trackGame - 2026-12-07, the owner:
// "i need you to generate events for everything the app does, also custom events for wins, registrations,
// losses, the events need to have a parameter that would le Analytic to know who win against who").
// docs/analytics-events.md lists them all. Google's scripts are never fetched (answered empty); what would
// go is read from the dataLayer and PMCAnalytics.sent, with a Tag Manager ID set on the device
// (GTM-TEST123 - a test's browser sends nothing by itself). Checks:
// - the account pages load no analytics; a sign-up, an address confirmed and a sign-in there each leave a
//   note (js/account-client.js) - no address in it;
// - the scoreboard then sends sign_up (method email), email_confirmed and login (method email) once each,
//   after its one page_view, and takes the note away: a reload sends none of them again; a note older
//   than a week is dropped;
// - a 1-on-1 rack: match_result with winner_ref and loser_ref (the two players' codes) and 🎱 games_played 1 (GA4's
//   Games played, 2026-12-28), player_win with the loser's code in opponent_refs, player_loss with the winner's in
//   winner_refs;
// - ↩ Undo on the board: game_undone (game, board);
// - a race won: race_won (race_target 2, race_score "2-0"), then session_started and race_started (race_won);
// - a sample of the rest: player_added / player_removed (the same code), night_ended, backup_made and
//   reset_done (Reset All Player Stats), features_preset (basic, then full), game_started (a quick game:
//   quick, 2 players), winner_stays_on, voice_command (its kind only - never what was said);
// - 📊 Usage tracking › Show player codes: each player, their code and 🎭 made-up name - the same as in the
//   events - shown here only;
// - 🎭 made-up names (2026-12-28, "use fake names for the players, the fake names should be representing the country
//   where they are from"): the browser in Rome - each code's name beside it (winner_alias, loser_alias, player_alias,
//   opponent_aliases, winner_aliases), from Italy's lists (js/lib/fake-names.js), two players two names, the same
//   player the same name the next rack, and on player_added / player_removed;
// - 🙋 app_used (2026-12-28, "see if someone has actuallly used the app and what was the use of it ... if these
//   are from the same user or a new user"): the first rack - use_kind single_game, new_user yes, use_day 1, and the
//   user properties pushed (user_ref u + 8, user_type new, use_days 1, this month); a second rack that day: none
//   again; a returning browser (first used 3 pool days ago, 4 days of use): Tag Manager's start says so, and the
//   race won - use_kind race (race_target 2), new_user no, use_day 5;
// - every event's name in GA4's form, every word in it a number or a code;
// - nowhere in what went: a player's name, an email, anything typed;
// - no page errors.
// Its own file server on 5160.
// usage: node tests/probe_analytics_events.js
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 5160, BASE = "http://localhost:" + PORT + "/";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const NAME = "Zanzibar Quill", OTHER = "Jocasta Brightwater", NEWP = "Orla Nightingale", QG1 = "Quentin Marshwood", QG2 = "Ysolde Fenwicke";
const EMAIL = "zq.secret@example.com";
const PENDING_KEY = "poolMasterCounter.analyticsPending.v1";
const REF = /^p[a-z0-9]{8}$/;
const ALIAS_KEYS = ["player_alias", "winner_alias", "loser_alias", "opponent_aliases", "winner_aliases"];
// (a made-up name, or several: letters - accents too - spaces, ' and -, ", " between)
const ALIAS = /^[A-Za-z\u00C0-\u024F\u1E00-\u1EFF' \-]+(, [A-Za-z\u00C0-\u024F\u1E00-\u1EFF' \-]+)*$/;

(async () => {
  const site = http.createServer((req, res) => {
    const u = new URL(req.url, BASE);
    let p = decodeURIComponent(u.pathname);
    // (the accounts backend, as far as js/account-client.js needs it: every POST worked)
    if (p.startsWith("/api/account/")) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(req.method === "POST" ? JSON.stringify({ user: { id: "u1", email: EMAIL } }) : JSON.stringify({ minPasswordLength: 8, turnstileSiteKey: null }));
    }
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 820 } });
  const errors = [];
  try {
    const page = await browser.newPage();
    // (🎭 a table in Rome: Italy's made-up names)
    await page.emulateTimezone("Europe/Rome");
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.dismiss().catch(() => {}));
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      if (/googletagmanager\.com|google-analytics\.com|challenges\.cloudflare\.com/.test(r.url())) r.respond({ status: 200, contentType: "text/javascript", body: "" });
      else r.continue();
    });
    const sent = () => page.evaluate(() => (window.PMCAnalytics ? JSON.parse(JSON.stringify(window.PMCAnalytics.sent)) : []));
    const layer = () => page.evaluate(() => JSON.stringify((window.dataLayer || []).map((x) => (x && typeof x.length === "number" && !Array.isArray(x) ? Array.prototype.slice.call(x) : x))));
    const events = (S, name) => S.filter((x) => x.event === name);
    const click = async (sel) => { await page.evaluate((s) => document.querySelector(s).click(), sel); await sleep(300); };
    const everything = [];
    const keep = async () => { everything.push(await layer(), JSON.stringify(await sent())); };
    // (a board with the two players seated, 8-Ball by the rack; full features; extra: more of state)
    const seed = (extra, keepPending) => page.evaluate((names, extra, keepPending, key) => {
      const pending = localStorage.getItem(key);
      localStorage.clear();
      if (keepPending && pending !== null) localStorage.setItem(key, pending);
      ["onboardingSeen.v1", "boardTipsSeen.v1", "homeScreenTipSeen.v1", "migratedFromRepo.v1"].forEach((k) => localStorage.setItem("poolMasterCounter." + k, "1"));
      localStorage.setItem("poolMasterCounter.analyticsId.v1", "GTM-TEST123");
      localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full" }));
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify(Object.assign({ players: names.map((n, i) => ({ id: "2026-12-07-17000000" + i + "-ab1" + i, name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
        currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 } }, extra || {})));
    }, [NAME, OTHER], extra || null, !!keepPending, PENDING_KEY);
    const open = async (file) => { await page.goto(BASE + (file || "index.html"), { waitUntil: "networkidle2" }); await sleep(900); };

    // ---- the account pages: no analytics there; each success leaves a note, no address in it ----
    await page.goto(BASE + "manifest.json");
    await page.evaluate(() => localStorage.clear());
    await open("signin.html");
    const acct = await page.evaluate(async (email) => {
      const A = window.PMCAccount, out = { analytics: typeof window.PMCAnalytics, layer: typeof window.dataLayer, scripts: [].map.call(document.scripts, (s) => s.src).filter((s) => /analytics|gtm|gtag/.test(s)) };
      const r1 = await A.api("POST", "signup", { email: email, phone: "+15551234567", password: "correct horse battery" });
      const r2 = await A.api("POST", "email/verify", { token: "t0k3n" });
      const r3 = await A.api("POST", "login", { email: email, password: "correct horse battery" });
      const r4 = await A.api("POST", "password/forgot", { email: email });
      out.ok = [r1.ok, r2.ok, r3.ok, r4.ok];
      out.note = localStorage.getItem("poolMasterCounter.analyticsPending.v1");
      return out;
    }, EMAIL);
    const note = JSON.parse(acct.note || "{}");
    check("the account pages: no analytics (" + acct.analytics + ", dataLayer " + acct.layer + ", " + acct.scripts.length + " scripts); a sign-up, a confirmation and a sign-in leave a note - " + Object.keys(note).join(", ") + " - with no address in it",
      acct.analytics === "undefined" && acct.layer === "undefined" && !acct.scripts.length && acct.ok.every(Boolean) && Object.keys(note).sort().join() === "email_confirmed,login,sign_up" &&
      Object.keys(note).every((k) => typeof note[k] === "number") && !/@|example|secret|horse/.test(acct.note), acct);

    // ---- the scoreboard: sent once each, after its page view - a reload sends none again ----
    await page.goto(BASE + "manifest.json");
    await seed(null, true);
    await open();
    let S = await sent();
    const firstNames = S.map((x) => x.event);
    const su = events(S, "sign_up"), li = events(S, "login"), ec = events(S, "email_confirmed");
    const noteLeft = await page.evaluate((k) => localStorage.getItem(k), PENDING_KEY);
    check("the scoreboard next: " + firstNames.join(", ") + " - sign_up and login with method \"email\", once each; the note taken away",
      firstNames[0] === "page_view" && events(S, "page_view").length === 1 && su.length === 1 && su[0].params.method === "email" && li.length === 1 && li[0].params.method === "email" && ec.length === 1 && noteLeft === null, { S, noteLeft });
    await keep();
    await page.reload({ waitUntil: "networkidle2" });
    await sleep(900);
    S = await sent();
    check("...a reload: " + S.map((x) => x.event).join(", ") + " - one page_view, none of them again", events(S, "page_view").length === 1 && !S.some((x) => /^(sign_up|login|email_confirmed)$/.test(x.event)), S);
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ sign_up: Date.now() - 8 * 24 * 3600 * 1000 })), PENDING_KEY);
    await page.reload({ waitUntil: "networkidle2" });
    await sleep(900);
    S = await sent();
    check("...a note older than a week: dropped, not sent (" + S.map((x) => x.event).join(", ") + ")", !events(S, "sign_up").length && (await page.evaluate((k) => localStorage.getItem(k), PENDING_KEY)) === null, S);

    // ---- a 1-on-1 rack: who beat whom, by their codes ----
    await page.keyboard.press("1"); await sleep(250);
    await page.keyboard.press("NumpadAdd"); await sleep(700);
    S = await sent();
    const mr = events(S, "match_result").pop(), pw = events(S, "player_win").pop(), pl = events(S, "player_loss").pop();
    check("a 1-on-1 rack: match_result " + JSON.stringify(mr && { winner_ref: mr.params.winner_ref, loser_ref: mr.params.loser_ref, players_count: mr.params.players_count, skunk: mr.params.skunk, game_type: mr.params.game_type, via: mr.params.via }),
      mr && REF.test(mr.params.winner_ref) && REF.test(mr.params.loser_ref) && mr.params.winner_ref !== mr.params.loser_ref && mr.params.players_count === 2 && /^(yes|no)$/.test(mr.params.skunk) &&
      mr.params.game_type === "8ball" && mr.params.unit === "rack" && mr.params.via === "board" && mr.params.won_race === "no", mr);
    check("🎱 ...games_played 1 on it (GA4's Games played, on the Home page): " + JSON.stringify(mr && mr.params.games_played) + "; none on player_win / player_loss",
      mr && mr.params.games_played === 1 && pw && pl && pw.params.games_played === undefined && pl.params.games_played === undefined, { mr, pw, pl });
    check("...player_win " + JSON.stringify(pw && { player_ref: pw.params.player_ref, opponent_refs: pw.params.opponent_refs, opponents_count: pw.params.opponents_count }) + ", player_loss " + JSON.stringify(pl && { player_ref: pl.params.player_ref, winner_refs: pl.params.winner_refs }) + " - the same codes",
      pw && pl && pw.params.player_ref === mr.params.winner_ref && pw.params.opponent_refs === mr.params.loser_ref && pw.params.opponents_count === 1 && pl.params.player_ref === mr.params.loser_ref && pl.params.winner_refs === mr.params.winner_ref, { pw, pl });
    const winnerRef = mr && mr.params.winner_ref, loserRef = mr && mr.params.loser_ref;
    // 🎭 the made-up names beside the codes, Italy's
    const italy = await page.evaluate(() => { const P = window.PMCFakeNames.POOLS.it; return { first: P.m.split("|").concat(P.f.split("|")), last: P.last.split("|") }; });
    const italian = (n) => typeof n === "string" && italy.first.indexOf(n.split(" ")[0]) !== -1 && italy.last.indexOf(n.split(" ").slice(1).join(" ")) !== -1;
    check("🎭 made-up names beside the codes, from Italy's lists (the browser in Rome): winner " + JSON.stringify(mr && mr.params.winner_alias) + ", loser " + JSON.stringify(mr && mr.params.loser_alias),
      mr && italian(mr.params.winner_alias) && italian(mr.params.loser_alias) && mr.params.winner_alias !== mr.params.loser_alias, mr);
    check("...the same names on player_win (" + JSON.stringify(pw && [pw.params.player_alias, pw.params.opponent_aliases]) + ") and player_loss (" + JSON.stringify(pl && [pl.params.player_alias, pl.params.winner_aliases]) + ")",
      pw && pl && pw.params.player_alias === mr.params.winner_alias && pw.params.opponent_aliases === mr.params.loser_alias && pl.params.player_alias === mr.params.loser_alias && pl.params.winner_aliases === mr.params.winner_alias, { pw, pl });
    // 🙋 the first real use: app_used, and who it is
    const USE = /^u[a-z0-9]{8}$/;
    const poolMonth = await page.evaluate(() => { const d = new Date(Date.now() - 5 * 3600000); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); });
    const used1 = events(S, "app_used");
    const props1 = JSON.parse(await layer()).filter((x) => x && x.user_ref && !x.event).pop();
    check("🙋 the first rack: app_used " + JSON.stringify(used1.map((x) => x.params.use_kind)) + " " + JSON.stringify(used1[0] && { new_user: used1[0].params.new_user, use_day: used1[0].params.use_day, game_type: used1[0].params.game_type, via: used1[0].params.via }),
      used1.length === 1 && used1[0].params.use_kind === "single_game" && used1[0].params.new_user === "yes" && used1[0].params.use_day === 1 && used1[0].params.game_type === "8ball" && used1[0].params.via === "board" && used1[0].params.race_target === undefined, used1);
    check("...the user properties pushed: " + JSON.stringify(props1), props1 && USE.test(props1.user_ref) && props1.user_type === "new" && props1.use_days === 1 && props1.first_use_month === poolMonth, props1);
    await click("#btn-board-undo");
    S = await sent();
    const undone = events(S, "game_undone").pop();
    check("↩ Undo on the board: game_undone " + JSON.stringify(undone && { kind: undone.params.kind, via: undone.params.via }), undone && undone.params.kind === "game" && undone.params.via === "board", S.slice(-4));
    await page.keyboard.press("1"); await sleep(250);
    await page.keyboard.press("NumpadAdd"); await sleep(700);
    S = await sent();
    check("...another rack the same day: no app_used again (" + events(S, "match_result").length + " match_result, " + events(S, "app_used").length + " app_used)", events(S, "match_result").length === 2 && events(S, "app_used").length === 1);
    const mrAgain = events(S, "match_result").pop();
    check("🎭 ...the same players, the same made-up names (" + JSON.stringify(mrAgain && [mrAgain.params.winner_alias, mrAgain.params.loser_alias]) + ")",
      mrAgain && mr && mrAgain.params.winner_alias === mr.params.winner_alias && mrAgain.params.loser_alias === mr.params.loser_alias, mrAgain);
    await keep();

    // ---- a race won ----
    await page.goto(BASE + "manifest.json");
    await seed({ raceToWinsTarget: 2, playerWins: { "2026-12-07-170000000-ab10": 1 } });
    // (🙋 a returning browser: first used 3 pool days ago, 4 days of use, the last yesterday)
    await page.evaluate(() => {
      const day = (ago) => { const d = new Date(Date.now() - 5 * 3600000 - ago * 86400000); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
      localStorage.setItem("poolMasterCounter.analyticsUse.v1", JSON.stringify({ ref: "ureturn42", first: day(3), days: 4, last: day(1), kinds: ["single_game"] }));
    });
    await open();
    await page.keyboard.press("1"); await sleep(250);
    await page.keyboard.press("NumpadAdd"); await sleep(900);
    S = await sent();
    const rw = events(S, "race_won").pop(), ss = events(S, "session_started").pop(), rs = events(S, "race_started").pop();
    const startPush = JSON.parse(await layer()).filter((x) => x && x.event === "gtm.js")[0] || {};
    const used2 = events(S, "app_used");
    check("🙋 a returning browser: Tag Manager's start says so " + JSON.stringify({ user_ref: startPush.user_ref, user_type: startPush.user_type, use_days: startPush.use_days }) + "; the race won: app_used " + JSON.stringify(used2.map((x) => x.params)),
      startPush.user_ref === "ureturn42" && startPush.user_type === "returning" && startPush.use_days === 4 && used2.length === 1 && used2[0].params.use_kind === "race" && used2[0].params.race_target === 2 && used2[0].params.new_user === "no" && used2[0].params.use_day === 5, { startPush, used2 });
    check("a race to 2 won: race_won " + JSON.stringify(rw && rw.params && { winner_ref: rw.params.winner_ref, loser_ref: rw.params.loser_ref, race_target: rw.params.race_target, race_score: rw.params.race_score, game_type: rw.params.game_type }),
      rw && REF.test(rw.params.winner_ref) && REF.test(rw.params.loser_ref) && rw.params.race_target === 2 && rw.params.race_score === "2-0" && rw.params.game_type === "8ball" && events(S, "match_result").pop().params.won_race === "yes", S.map((x) => x.event));
    check("...then a fresh one: session_started " + JSON.stringify(ss && ss.params.via) + ", race_started " + JSON.stringify(rs && { via: rs.params.via, race_target: rs.params.race_target }),
      ss && ss.params.via === "race_won" && ss.params.players_count === 2 && rs && rs.params.via === "race_won" && rs.params.race_target === 2, { ss, rs });
    await keep();

    // ---- a sample of the rest ----
    await page.goto(BASE + "manifest.json");
    await seed();
    await open();
    // (one joins the roster, then leaves it)
    await page.evaluate((name) => { const i = document.getElementById("new-player-name"); i.value = name; i.dispatchEvent(new Event("input", { bubbles: true })); }, NEWP);
    await sleep(150);
    await click("#btn-add-player");
    await page.evaluate((name) => [...document.querySelectorAll(".roster-remove")].find((b) => b.getAttribute("aria-label").indexOf(name) !== -1).click(), NEWP);
    await sleep(400);
    S = await sent();
    const added = events(S, "player_added").pop(), removed = events(S, "player_removed").pop();
    check("a player added, then removed: player_added " + (added && added.params.player_ref) + ", player_removed " + JSON.stringify(removed && removed.params),
      added && removed && REF.test(removed.params.player_ref) && removed.params.player_ref === added.params.player_ref && removed.params.players_now === 2, { added, removed });
    check("🎭 ...with their made-up name, the same both times: " + JSON.stringify(added && added.params.player_alias),
      added && removed && ALIAS.test(added.params.player_alias || "") && removed.params.player_alias === added.params.player_alias, { added, removed });
    // (Winner Stays switched on)
    await page.evaluate(() => { const c = document.getElementById("queue-mode-checkbox"); c.checked = !c.checked; c.dispatchEvent(new Event("change", { bubbles: true })); });
    await sleep(400);
    S = await sent();
    const ws = events(S, "winner_stays_on").pop();
    check("Winner Stays switched on: winner_stays_on " + JSON.stringify(ws && ws.params && { players_count: ws.params.players_count, game_type: ws.params.game_type }), ws && ws.params.game_type === "8ball" && typeof ws.params.players_count === "number", S.slice(-3).map((x) => x.event));
    // (a voice command: its kind, never what was said)
    await page.evaluate((name) => window.PMCVoice && window.PMCVoice.handleText(name + " wins the game"), NAME);
    await sleep(700);
    S = await sent();
    const vc = events(S, "voice_command").pop();
    check("a voice command (\"" + NAME + " wins the game\"): voice_command " + JSON.stringify(vc && vc.params && { kind: vc.params.kind, via: vc.params.via, choice: vc.params.choice }) + " - what was said nowhere",
      vc && vc.params.kind === "win" && vc.params.via === "microphone" && /^(done|refused)$/.test(vc.params.choice) && JSON.stringify(S).indexOf("wins the game") === -1, vc);
    // (🌙 End night)
    await page.evaluate(() => { location.hash = "#end-night"; });
    await sleep(700);
    S = await sent();
    const ne = events(S, "night_ended").pop();
    check("🌙 End night: night_ended " + JSON.stringify(ne && ne.params && { count: ne.params.count, players_count: ne.params.players_count }), ne && typeof ne.params.count === "number" && typeof ne.params.players_count === "number", S.slice(-3).map((x) => x.event));
    await page.evaluate(() => history.back());
    await sleep(500);
    // (Reset All Player Stats: its backup first, then the reset)
    await click("#btn-reset-all-player-stats");
    await click("#btn-confirm-modal-ok");
    await sleep(600);
    S = await sent();
    const bm = events(S, "backup_made").pop(), rd = events(S, "reset_done").pop();
    check("Reset All Player Stats: backup_made " + JSON.stringify(bm && bm.params.method) + ", reset_done " + JSON.stringify(rd && rd.params.kind), bm && bm.params.method === "file" && rd && rd.params.kind === "all_player_stats", S.slice(-4).map((x) => x.event));
    // (🧩 Features: Basic, then Full again)
    await page.evaluate(() => { const r = document.querySelector('input[name="features-preset"][value="basic"]'); r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); });
    await sleep(300);
    await page.evaluate(() => { const r = document.querySelector('input[name="features-preset"][value="full"]'); r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true })); });
    await sleep(300);
    S = await sent();
    const fp = events(S, "features_preset").map((x) => x.params.kind);
    check("🧩 Features: features_preset " + fp.join(", "), fp.slice(-2).join() === "basic,full", fp);
    // (▶ New game: a quick game between two names typed in)
    await page.evaluate(() => { location.hash = "#new-game"; });
    await sleep(600);
    await page.evaluate((a, b) => {
      [["quick-game-player1", a], ["quick-game-player2", b]].forEach(([id, v]) => { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); });
      document.getElementById("btn-quick-game-start").click();
    }, QG1, QG2);
    await sleep(800);
    S = await sent();
    const gs = events(S, "game_started").pop(), ss2 = events(S, "session_started").pop();
    check("▶ New game (two names typed): game_started " + JSON.stringify(gs && gs.params && { kind: gs.params.kind, game_type: gs.params.game_type, unit: gs.params.unit, target: gs.params.target, mode: gs.params.mode, players_count: gs.params.players_count }) + ", session_started " + JSON.stringify(ss2 && ss2.params.via),
      gs && gs.params.kind === "quick" && gs.params.game_type === "8ball" && gs.params.mode === "individual" && gs.params.players_count === 2 && typeof gs.params.target === "number" && ss2 && ss2.params.via === "new_game", { gs, ss2 });
    await keep();

    // ---- 📊 Usage tracking › Show player codes ----
    await page.goto(BASE + "manifest.json");
    await seed(null);
    await open();
    await page.keyboard.press("1"); await sleep(250);
    await page.keyboard.press("NumpadAdd"); await sleep(700);
    S = await sent();
    const mr2 = events(S, "match_result").pop();
    await click("#btn-toggle-backup-panel");
    await click("#btn-toggle-usage-panel");
    const before = (await sent()).length;
    await click("#btn-usage-codes");
    const codes = await page.evaluate(() => ({
      shown: !document.getElementById("usage-codes").classList.contains("hidden"),
      expanded: document.getElementById("btn-usage-codes").getAttribute("aria-expanded"),
      label: document.getElementById("btn-usage-codes").textContent,
      rows: [...document.querySelectorAll("#usage-codes-list li")].map((li) => [li.querySelector(".usage-codes-name").textContent, li.querySelector(".usage-codes-code").textContent, li.querySelector(".usage-codes-alias").textContent])
    }));
    const byName = {}, aliasOf = {};
    codes.rows.forEach((r) => { byName[r[0]] = r[1]; aliasOf[r[0]] = r[2]; });
    const afterClick = (await sent()).slice(before);
    check("Show player codes: " + JSON.stringify(codes.rows) + " - the winner's and the loser's as in the events (" + (mr2 && mr2.params.winner_ref) + ", " + (mr2 && mr2.params.loser_ref) + ")",
      codes.shown && codes.expanded === "true" && codes.label === "Hide player codes" && codes.rows.length === 2 && byName[NAME] === mr2.params.winner_ref && byName[OTHER] === mr2.params.loser_ref && codes.rows.every((r) => REF.test(r[1])), { codes, mr2 });
    check("🎭 ...and each one's made-up name, as in the events (" + JSON.stringify(aliasOf) + ")",
      mr2 && aliasOf[NAME] === mr2.params.winner_alias && aliasOf[OTHER] === mr2.params.loser_alias, { aliasOf, mr2 });
    check("...shown here only: what went with the tap (" + afterClick.map((x) => x.event).join(", ") + ") carries no code or name", afterClick.every((x) => !/p[a-z0-9]{8}/.test(JSON.stringify(x.params)) && JSON.stringify(x).indexOf("Zanzibar") === -1), afterClick);
    await click("#btn-usage-codes");
    const hidden = await page.evaluate(() => document.getElementById("usage-codes").classList.contains("hidden") && document.getElementById("btn-usage-codes").textContent === "Show player codes");
    check("...tapped again: hidden, \"Show player codes\"", hidden);
    await keep();

    // ---- what went, all of it ----
    const all = everything.join("\n");
    const leaks = [NAME, "Zanzibar", "Quill", OTHER, "Jocasta", "Brightwater", "Orla", "Nightingale", "Quentin", "Marshwood", "Ysolde", "Fenwicke", EMAIL, "example.com", "secret", "horse", "t0k3n", "17000000", "+1555"].filter((w) => all.indexOf(w) !== -1);
    check("nowhere in what went: a player's name, an email, a password, a link's code, the app's ids", leaks.length === 0, leaks);
    const sentAll = [];
    everything.forEach((chunk) => { try { const v = JSON.parse(chunk); if (Array.isArray(v)) v.forEach((x) => { if (x && x.event && x.params) sentAll.push(x); }); } catch (e) {} });
    const badNames = sentAll.filter((x) => !/^[a-z][a-z0-9_]{0,39}$/.test(x.event)).map((x) => x.event);
    const FREE = { control: 1, area: 1, page_location: 1, page_title: 1, page_referrer: 1, page: 1, screen: 1 };
    const badValues = [];
    const badAliases = [];
    sentAll.forEach((x) => Object.keys(x.params).forEach((k) => {
      if (FREE[k]) return;
      const v = x.params[k];
      // (🎭 a made-up name: letters and spaces, never a word of a player's own name)
      if (ALIAS_KEYS.indexOf(k) !== -1) {
        const real = (NAME + " " + OTHER + " " + NEWP + " " + QG1 + " " + QG2).toLowerCase().split(" ");
        if (typeof v !== "string" || !ALIAS.test(v) || v.length > 100 || v.toLowerCase().split(/[ ,]+/).some((w) => real.indexOf(w) !== -1)) badAliases.push(x.event + "." + k + "=" + JSON.stringify(v));
        return;
      }
      if (!(typeof v === "number" && isFinite(v)) && !(typeof v === "string" && /^[a-z0-9_.,\-]{0,100}$/.test(v))) badValues.push(x.event + "." + k + "=" + JSON.stringify(v));
    }));
    const names = Array.from(new Set(sentAll.map((x) => x.event))).sort();
    check("every event's name in GA4's form, every word a number or a code (" + names.length + " names: " + names.join(", ") + ")", !badNames.length && !badValues.length, { badNames, badValues });
    const aliasesSent = sentAll.filter((x) => ALIAS_KEYS.some((k) => x.params[k] !== undefined)).length;
    check("🎭 every made-up name sent (" + aliasesSent + " events) letters only, no word of a player's real name", aliasesSent > 0 && !badAliases.length, badAliases);
    // (docs/analytics-events.md's JSON: what Tag Manager and GA4 are set up from - each event sent is there,
    // with no parameter it doesn't list)
    const doc = fs.readFileSync(path.join(REPO, "docs", "analytics-events.md"), "utf8");
    const cat = JSON.parse(/```json\n([\s\S]*?)\n```\s*$/.exec(doc)[1]);
    const listed = (name) => cat.events.filter((e) => (e.pattern ? new RegExp(e.pattern).test(name) : e.event === name))[0];
    const offList = [];
    sentAll.forEach((x) => {
      const e = listed(x.event);
      if (!e) { offList.push(x.event + " (not in the catalogue)"); return; }
      Object.keys(x.params).forEach((k) => { if (cat.commonParams.indexOf(k) === -1 && e.params.indexOf(k) === -1) offList.push(x.event + "." + k); });
    });
    check("every event sent is in docs/analytics-events.md, with only the parameters it lists", offList.length === 0, Array.from(new Set(offList)));

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("crashed: " + (e && e.stack || e), false);
  } finally {
    await browser.close();
    site.close();
    console.log(fails ? fails + " FAILED" : "all passed");
    process.exit(fails ? 1 : 0);
  }
})();
