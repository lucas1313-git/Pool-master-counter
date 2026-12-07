// 📊 Usage tracking (js/analytics.js, 2026-12-05 - the user: "keep track of my interactions in google tag
// manager or analytics, so we can figure out what to offer to a player that don't want all the bells and
// wisles this app offers"). Google's scripts are never fetched: the browser's requests to
// googletagmanager.com are answered with an empty script and noted; what would go is read from the
// dataLayer and PMCAnalytics.sent.
// - nothing chosen on the device: on with the app's own Tag Manager container GTM-TCHN9LWS (gtm.js; its GA4 tags send to G-NJD8BS0WKW) - but not in a
//   browser a test drives (navigator.webdriver: no request at all - the probes never count);
// - turned off on the device: no request to Google, no dataLayer, nothing sent - clicks or not;
// - Backup & Restore › 📊 Usage tracking: "nope" isn't an ID (the message says so); "gtm-test123" turns it on
//   (upper case: GTM-TEST123) - the summary says so, gtm.js?id=GTM-TEST123 is fetched, "gtm.js" and a
//   page_view pushed;
// - a panel's toggle: ui_click with its id, its area and opening "yes";
// - a player's 📊 page: page_view "player", its address ending #player while the browser's has their name -
//   back: page_view "main"; nowhere in what went is the player's name;
// - 🎨 Theme: setting_change, theme-select, choice "emerald-rail"; the click after it carries no choice;
// - a rack won on the board ("1" "+"): game_recorded - 8ball, rack, not a team, by the board;
// - the ID is never in a backup (Backup's device settings leave it out);
// - Turn off: "off" kept on the device, nothing more sent; Turn on with nothing typed: the app's own ID;
// - a G- ID: gtag.js?id=G-TEST1234, config without its own page view, no Google signals, every event sent
//   to it; 🎞️ Cues (cues.html) fetches it too;
// - one page opened, one page_view (2026-12-07): the scoreboard - with Google's own page view turned off
//   by a `set` before gtm.js -, an address that opens a screen as the page starts (#leaderboard: its
//   page_view says "leaderboard", no "main" before it), the welcome page; the app's own events' words
//   cleared between pushes (match_result's winner_ref not on the app_error after it);
// - no page errors.
// (the app's own events - match_result, sign_up, game_started... - are tests/probe_analytics_events.js's)
// Its own file server on 5150.
// usage: node tests/probe_analytics.js
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 5150, BASE = "http://localhost:" + PORT + "/";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1500) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const events1 = (S, name) => S.filter((x) => x.event === name).length;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const NAME = "Zanzibar Quill";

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
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1180, height: 820 } });
  const errors = [], google = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      if (/googletagmanager\.com|google-analytics\.com/.test(r.url())) { google.push(r.url()); r.respond({ status: 200, contentType: "text/javascript", body: "" }); }
      else r.continue();
    });
    const load = async (id, file) => {
      await page.goto(BASE + "manifest.json");
      await page.evaluate((id, name) => {
        localStorage.clear();
        ["onboardingSeen.v1", "boardTipsSeen.v1", "homeScreenTipSeen.v1", "migratedFromRepo.v1"].forEach((k) => localStorage.setItem("poolMasterCounter." + k, "1"));
        if (id) localStorage.setItem("poolMasterCounter.analyticsId.v1", id); // ("off", or an ID)
        localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({ players: [name, "Jo"].map((n, i) => ({ id: "2026-12-05-17000000" + i + "-ab1" + i, name: n, playing: true, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
          currentGame: { mode: "individual", gameType: "8ball", target: 1, unit: "rack" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } }));
      }, id, NAME);
      await page.goto(BASE + (file || ""), { waitUntil: "networkidle2" });
      await sleep(900);
    };
    const sent = () => page.evaluate(() => (window.PMCAnalytics ? window.PMCAnalytics.sent : []).map((x) => x));
    const layer = () => page.evaluate(() => JSON.stringify((window.dataLayer || []).map((x) => (x && typeof x.length === "number" && !Array.isArray(x) ? Array.prototype.slice.call(x) : x))));
    const click = async (sel) => { await page.evaluate((s) => document.querySelector(s).click(), sel); await sleep(250); };

    // ---- nothing chosen: the app's own ID - not in a test's browser ----
    await load(null);
    const testOwn = await page.evaluate(() => ({ id: window.PMCAnalytics.id(), webdriver: navigator.webdriver, layer: typeof window.dataLayer }));
    check("nothing chosen, in a test's browser (webdriver " + testOwn.webdriver + "): off, no request to Google", testOwn.webdriver === true && testOwn.id === "" && testOwn.layer === "undefined" && google.length === 0, { testOwn, google });
    const human = await browser.newPage();
    await human.evaluateOnNewDocument(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
    await human.setRequestInterception(true);
    human.on("request", (r) => {
      if (/googletagmanager\.com|google-analytics\.com/.test(r.url())) { google.push(r.url()); r.respond({ status: 200, contentType: "text/javascript", body: "" }); }
      else r.continue();
    });
    await human.goto(BASE + "manifest.json");
    await human.evaluate(() => { localStorage.clear(); localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1"); });
    await human.goto(BASE, { waitUntil: "networkidle2" });
    await sleep(700);
    const own = await human.evaluate(() => ({ id: window.PMCAnalytics.id(), builtIn: window.PMCAnalytics.builtIn, sent: window.PMCAnalytics.sent.map((x) => x.event), summary: document.getElementById("usage-panel-summary").textContent }));
    check("nothing chosen, anyone's browser: on with the app's own " + own.id + " - gtm.js fetched (" + google.join(", ") + "), " + own.sent.join(", ") + "; \"" + own.summary + "\"",
      own.id === "GTM-TCHN9LWS" && own.builtIn === "GTM-TCHN9LWS" && google.some((u) => /gtm\.js\?id=GTM-TCHN9LWS$/.test(u)) && !google.some((u) => /gtag\/js/.test(u)) && own.sent.join() === "page_view" && own.summary === "On: GTM-TCHN9LWS, on this device.", { own, google });
    // (the container takes each event by its name - the only way in: no gtag.js event beside it)
    await human.evaluate(() => document.getElementById("btn-toggle-players-panel").click());
    await sleep(300);
    const tm = await human.evaluate(() => ({
      objects: window.dataLayer.filter((x) => Object.prototype.toString.call(x) === "[object Object]" && typeof x.event === "string").map((x) => x.event),
      gtagEvents: window.dataLayer.filter((x) => Object.prototype.toString.call(x) === "[object Arguments]" && x[0] === "event").length
    }));
    check("…the container takes the events by name (" + tm.objects.join(", ") + "), and nothing goes beside it (" + tm.gtagEvents + " gtag events)",
      tm.objects.indexOf("gtm.js") !== -1 && tm.objects.indexOf("page_view") !== -1 && tm.objects.indexOf("click_toggle_players_panel") !== -1 && tm.gtagEvents === 0, tm);
    // (a device that kept the old built-in GA4 ID takes the container)
    await human.evaluate(() => localStorage.setItem("poolMasterCounter.analyticsId.v1", "G-NJD8BS0WKW"));
    await human.reload({ waitUntil: "networkidle2" });
    await sleep(500);
    const legacy = await human.evaluate(() => window.PMCAnalytics.id());
    check("a device that kept the old built-in G-NJD8BS0WKW: the container instead (" + legacy + ")", legacy === "GTM-TCHN9LWS", legacy);
    await human.close();
    google.length = 0;

    // ---- turned off on the device ----
    await load("off");
    await click("#btn-toggle-players-panel");
    await click("#btn-toggle-players-panel");
    const off = await page.evaluate(() => ({ module: typeof window.PMCAnalytics, id: window.PMCAnalytics && window.PMCAnalytics.id(), layer: typeof window.dataLayer, summary: document.getElementById("usage-panel-summary").textContent }));
    check("turned off: no ID, no dataLayer, nothing sent, no request to Google - \"" + off.summary + "\"",
      off.module === "object" && off.id === "" && off.layer === "undefined" && (await sent()).length === 0 && google.length === 0 && off.summary === "Off: nothing is sent.", { off, google });

    // ---- turned on in Backup & Restore ----
    await click("#btn-toggle-backup-panel");
    await click("#btn-toggle-usage-panel");
    await page.evaluate(() => { document.getElementById("usage-id-input").value = "nope"; });
    await click("#btn-usage-on");
    const bad = await page.evaluate(() => ({ status: document.getElementById("usage-status").textContent, id: window.PMCAnalytics.id() }));
    check("\"nope\": " + JSON.stringify(bad.status) + ", still off", bad.status === "That isn't an ID: it starts with G- or GTM-." && bad.id === "" && google.length === 0, bad);
    await page.evaluate(() => { document.getElementById("usage-id-input").value = " gtm-test123 "; });
    await click("#btn-usage-on");
    await sleep(300);
    const on = await page.evaluate(() => ({ status: document.getElementById("usage-status").textContent, summary: document.getElementById("usage-panel-summary").textContent, id: window.PMCAnalytics.id(), kept: localStorage.getItem("poolMasterCounter.analyticsId.v1") }));
    let L = JSON.parse(await layer()), S = await sent();
    check("\"gtm-test123\": on - \"" + on.summary + "\", gtm.js fetched (" + google.join(", ") + "), gtm.js and a page_view pushed",
      on.id === "GTM-TEST123" && on.kept === "GTM-TEST123" && on.summary === "On: GTM-TEST123, on this device." && google.some((u) => /gtm\.js\?id=GTM-TEST123$/.test(u)) && L.some((x) => x.event === "gtm.js") && L.some((x) => x.event === "page_view" && x.page_location === BASE + "index.html" || x.event === "page_view" && x.page_location === BASE.replace(/\/$/, "/")) && S.length === 1, { on, google, L, S });

    // ---- a panel's toggle ----
    await click("#btn-toggle-players-panel");
    S = await sent();
    const tog = S[S.length - 1];
    check("a panel's toggle: its own event, " + tog.event + " " + JSON.stringify(tog.params && { control: tog.params.control, area: tog.params.area, opening: tog.params.opening }),
      tog.event === "click_toggle_players_panel" && tog.params.control === "btn-toggle-players-panel" && tog.params.area === "players-panel" && tog.params.opening === "yes", tog);

    // ---- a player's page: its name, never theirs ----
    await page.evaluate((name) => [...document.querySelectorAll(".roster-stats-btn")].find((b) => b.getAttribute("aria-label").indexOf(name) !== -1).click(), NAME);
    await sleep(500);
    const hash = await page.evaluate(() => location.hash);
    S = await sent();
    const pv = S.filter((x) => x.event === "page_view").pop(), statsClick = S.filter((x) => x.event === "ui_click").pop();
    await page.evaluate(() => history.back());
    await sleep(500);
    S = await sent();
    const pvBack = S.filter((x) => x.event === "page_view").pop();
    check("a player's page: page_view \"" + (pv && pv.params.screen) + "\" at " + (pv && pv.params.page_location) + " (the browser's: " + hash + "), its button " + (statsClick && statsClick.params.control) + "; back: \"" + (pvBack && pvBack.params.screen) + "\"",
      /^#player\//.test(hash) && pv.params.screen === "player" && pv.params.page_location === BASE + "#player" && statsClick.params.control === "roster-stats-btn@players-panel" && pvBack.params.screen === "main" && pvBack.params.page_location === BASE, { pv, statsClick, pvBack, hash });

    // ---- a setting ----
    await page.select("#theme-select", "emerald-rail");
    await sleep(300);
    await click("#btn-toggle-players-panel");
    S = await sent();
    const setc = S.filter((x) => x.event === "setting_change").pop();
    L = JSON.parse(await layer());
    const lastClick = L.filter((x) => x.event === "click_toggle_players_panel").pop();
    check("🎨 Theme: " + JSON.stringify(setc && setc.params && { control: setc.params.control, choice: setc.params.choice }) + "; the click after it carries no choice (" + JSON.stringify(lastClick && lastClick.choice) + ")",
      setc && setc.params.control === "theme-select" && setc.params.choice === "emerald-rail" && (await page.evaluate(() => { const l = window.dataLayer.filter((x) => x.event === "click_toggle_players_panel"), o = l[l.length - 1]; return "choice" in o && o.choice === undefined; })), { setc, lastClick });

    // ---- a game recorded ----
    await page.keyboard.press("1"); await sleep(250);
    await page.keyboard.press("NumpadAdd"); await sleep(600);
    S = await sent();
    const game = S.filter((x) => x.event === "game_recorded").pop(), hist = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).gameHistory.length);
    check("a rack won on the board: " + JSON.stringify(game && game.params && { game_type: game.params.game_type, unit: game.params.unit, target: game.params.target, team: game.params.team, via: game.params.via, mode: game.params.mode }) + " (" + hist + " in the history)",
      hist === 1 && game && game.params.game_type === "8ball" && game.params.unit === "rack" && game.params.target === 1 && game.params.team === "no" && game.params.via === "board" && game.params.mode === "individual", game);
    // (the players in it: a code each, never a name - 2026-12-07, the owner: "GTM events for players and their win")
    const pw = S.filter((x) => x.event === "player_win"), pl = S.filter((x) => x.event === "player_loss");
    check("...its players: player_win " + JSON.stringify(pw.map((x) => x.params.player_ref)) + ", player_loss " + JSON.stringify(pl.map((x) => x.params.player_ref)) + " - codes with the game's type, never names",
      pw.length === 1 && /^p[a-z0-9]{8}$/.test(pw[0].params.player_ref) && pw[0].params.game_type === "8ball" && pw[0].params.won_race === "no" &&
      pl.length >= 1 && pl.every((x) => /^p[a-z0-9]{8}$/.test(x.params.player_ref) && x.params.player_ref !== pw[0].params.player_ref), { pw, pl });
    await page.keyboard.press("1"); await sleep(250);
    await page.keyboard.press("NumpadAdd"); await sleep(600);
    S = await sent();
    const pw2 = S.filter((x) => x.event === "player_win");
    check("...the same player winning again: the same code (" + (pw2[pw2.length - 1] || {}).params.player_ref + ")", pw2.length === 2 && pw2[1].params.player_ref === pw2[0].params.player_ref, pw2);
    // (one joins the roster: player_added, their code and how many are on it)
    await page.evaluate(() => { const i = document.getElementById("new-player-name"); i.value = "Orla Nightingale"; i.dispatchEvent(new Event("input", { bubbles: true })); });
    await sleep(150);
    await page.evaluate(() => document.getElementById("btn-add-player").click());
    await sleep(500);
    S = await sent();
    const added = S.filter((x) => x.event === "player_added").pop();
    check("a player added: player_added " + JSON.stringify(added && added.params && { player_ref: added.params.player_ref, players_now: added.params.players_now }), added && /^p[a-z0-9]{8}$/.test(added.params.player_ref) && added.params.players_now >= 3, added);

    // ---- never a name ----
    const all = await layer() + JSON.stringify(await sent());
    const leaks = [NAME, "Zanzibar", "Quill", "17000000", "Orla", "Nightingale"].filter((w) => all.indexOf(w) !== -1);
    check("nowhere in what went (" + (await sent()).length + " events): the player's name or id", leaks.length === 0, leaks);

    // ---- never in a backup ----
    const app = fs.readFileSync(path.join(REPO, "js/app.js"), "utf8"), keys = (app.match(/function deviceSettingKeys\(\) \{[\s\S]*?\n  \}/) || [""])[0];
    check("never in a backup: Backup's device settings (" + (keys.match(/"[^"]+"/g) || []).length + " keys) leave it out", keys.length > 100 && keys.indexOf("analyticsId") === -1);

    // ---- turned off ----
    await click("#btn-usage-off");
    const n0 = (await sent()).length;
    await click("#btn-toggle-players-panel");
    const offAgain = await page.evaluate(() => ({ id: window.PMCAnalytics.id(), kept: localStorage.getItem("poolMasterCounter.analyticsId.v1"), summary: document.getElementById("usage-panel-summary").textContent }));
    check("Turn off: \"" + offAgain.summary + "\", \"off\" kept, nothing more sent", offAgain.id === "" && offAgain.kept === "off" && offAgain.summary === "Off: nothing is sent." && (await sent()).length === n0, offAgain);
    await page.evaluate(() => { document.getElementById("usage-id-input").value = ""; });
    await click("#btn-usage-on");
    const back = await page.evaluate(() => ({ id: window.PMCAnalytics.id(), kept: localStorage.getItem("poolMasterCounter.analyticsId.v1") }));
    check("Turn on with nothing typed: the app's own " + back.id, back.id === "GTM-TCHN9LWS" && back.kept === "GTM-TCHN9LWS", back);

    // ---- a Google Analytics ID ----
    google.length = 0;
    await load("G-TEST1234");
    await click("#btn-toggle-players-panel");
    L = JSON.parse(await layer());
    const cfg = L.find((x) => Array.isArray(x) && x[0] === "config"), evs = L.filter((x) => Array.isArray(x) && x[0] === "event");
    check("G-TEST1234: gtag.js fetched, config " + JSON.stringify(cfg && cfg[2]) + ", events " + evs.map((x) => x[1]).join(", ") + " - each to G-TEST1234",
      google.some((u) => /gtag\/js\?id=G-TEST1234$/.test(u)) && cfg && cfg[1] === "G-TEST1234" && cfg[2].send_page_view === false && cfg[2].allow_google_signals === false && cfg[2].allow_ad_personalization_signals === false && cfg[2].page_referrer === "" &&
      evs.map((x) => x[1]).join() === "page_view,click_toggle_players_panel" && evs.every((x) => x[2].send_to === "G-TEST1234") && evs[1][2].control === "btn-toggle-players-panel", { google, L });
    google.length = 0;
    await page.goto(BASE + "cues.html", { waitUntil: "networkidle2" });
    await sleep(600);
    check("🎞️ Cues: gtag.js fetched there too (" + google.join(", ") + ")", google.some((u) => /gtag\/js\?id=G-TEST1234$/.test(u)), google);

    // ---- the welcome page (poolmastercounter.com/): its page view as "home", ▶ Play its own named click ----
    await page.goto(BASE + "welcome.html", { waitUntil: "networkidle2" });
    await sleep(400);
    // (▶ Play leaves the page once its hit is on its way, LEAVE_WAIT_MS at most: what went, read in the same moment)
    S = await page.evaluate(() => { document.getElementById("welcome-play").click(); return JSON.parse(JSON.stringify(window.PMCAnalytics.sent)); });
    await page.waitForFunction(() => /\/play$/.test(location.pathname), { timeout: 3000 }).catch(() => {});
    const leftTo = await page.evaluate(() => location.pathname);
    const home = S.find((x) => x.event === "page_view"), play = S.filter((x) => x.event === "click_welcome_play").pop();
    check("the welcome page: page_view as \"" + (home && home.params.page) + "\", ▶ Play sent as " + (play && play.event) + " (control " + (play && play.params.control) + ")",
      home && home.params.page === "home" && play && play.params.control === "welcome-play" && play.params.page === "home", S);
    check("...and then ▶ Play goes on to play (" + leftTo + ")", /\/play$/.test(leftTo), leftTo);
    await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
    // (the event names: an id's or a menu key's, GA4's form - what has digits or comes from the code stays ui_click)
    const names = await page.evaluate(() => ["btn-board-menu", "menu:menu.newGame", "menu:menu.manageSessions", "roster-stats-btn@players-panel", "highlights-ok-#", "words:board.menu"].map((c) => {
      const m = /^menu:menu\.([A-Za-z]+)$/.exec(c); let b; if (m) b = "menu_" + m[1]; else if (/^[A-Za-z][\w-]*$/.test(c)) b = c.replace(/^btn-/, ""); else return "ui_click";
      b = b.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, ""); return ("click_" + b).slice(0, 40).replace(/_+$/, "");
    }));
    check("click event names: " + names.join(", "), names.join() === "click_board_menu,click_menu_new_game,click_menu_manage_sessions,ui_click,ui_click,ui_click", names);

    // ---- one page opened, one page_view (2026-12-07, the owner: two went for each page) ----
    // (Google's own page view: the property drops a page's `config` - its send_page_view: false with it -
    // when its Google tag configured itself, so the page says it first, as a `set`, before Google's script)
    await load("GTM-TEST123");
    L = JSON.parse(await layer());
    S = await sent();
    const setAt = L.findIndex((x) => Array.isArray(x) && x[0] === "set" && x[1] && x[1].send_page_view === false), gtmAt = L.findIndex((x) => x && x.event === "gtm.js");
    check("the scoreboard opened: one page_view (" + S.map((x) => x.event).join(", ") + "); Google's own page view, signals and ad personalisation off - a `set` before gtm.js (" + setAt + " < " + gtmAt + ")",
      events1(S, "page_view") === 1 && L.filter((x) => x && x.event === "page_view").length === 1 && setAt !== -1 && setAt < gtmAt && L[setAt][1].allow_google_signals === false && L[setAt][1].allow_ad_personalization_signals === false, { S, L });
    // (an address that opens a screen as the page starts: one page_view, with that screen's name)
    await page.goto(BASE + "index.html#leaderboard", { waitUntil: "networkidle2" });
    await sleep(900);
    S = await sent();
    const deep = S.filter((x) => x.event === "page_view");
    check("index.html#leaderboard opened: one page_view, \"" + deep.map((x) => x.params.screen).join("\", \"") + "\" (the app's start opens the screen first)", deep.length === 1 && deep[0].params.screen === "leaderboard" && deep[0].params.page_location === BASE + "index.html#leaderboard", S);
    await page.goto(BASE + "welcome.html", { waitUntil: "networkidle2" });
    await sleep(500);
    S = await sent();
    L = JSON.parse(await layer());
    check("the welcome page opened: one page_view (" + S.map((x) => x.event).join(", ") + ", " + L.filter((x) => x && x.event === "page_view").length + " in the dataLayer)", events1(S, "page_view") === 1 && L.filter((x) => x && x.event === "page_view").length === 1, { S, L });
    // (the app's own events' words, cleared between pushes like the clicks' - analytics.js OWN)
    const ownWords = await page.evaluate(() => { window.PMCAnalytics.track("match_result", { winner_ref: "pabcdefgh", loser_ref: "pijklmnop", race_score: "5-3" }); window.PMCAnalytics.track("app_error", { kind: "storage_full" }); const l = window.dataLayer, o = l[l.length - 1]; return { cleared: "winner_ref" in o && o.winner_ref === undefined && "race_score" in o && o.race_score === undefined, kind: o.kind }; });
    check("the app's own words cleared between pushes: app_error after match_result carries no winner_ref or race_score", ownWords.cleared && ownWords.kind === "storage_full", ownWords);
    await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });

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
