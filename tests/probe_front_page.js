// 🏠 The website's front page and where its buttons take the app (2026-12-07, the owner: "i need it very
// simple "Play" "Just a counter" "play 8 ball" "Tournament" "League" I also need a login sign in top right ...
// if a player has already visited and used the section of the app where the selected button goes, do not
// show the wizard, autherwise do show the wizard, or if "Just a counter" is clicked just start a basic counter
// with player 1 and player 2 (rack game), same with 8 ball"). Served the way poolmastercounter.com serves it:
// welcome.html at /, the scoreboard (index.html) at /play, /api/account/me stubbed.
// - the page: ▶ Play, Just a counter, Play 8-Ball, 🏆 Tournament, 🏅 League in that order (play, play?start=
//   counter, 8ball, tournament, league), then "What is Pool Master Counter?" (rack-em/); Sign in and Create an
//   account at the top right - 👤 Your account there instead when /api/account/me says signed in; no accounts
//   backend (a page, a 404): Sign in stays; no sideways scroll at 390x844 and 1280x800; all 5 languages; each
//   button its own named click (click_welcome_counter...), the page view "home";
// - a new device: Just a counter - the board, Player 1 v Player 2, a rack game (Custom, open play), no
//   first-launch screen or wizard, the ?start= gone from the address; a rack scored, then a reload, Back and
//   Forward start nothing again; Play 8-Ball - the same at 8-Ball; ▶ Play - the first-launch screen;
//   🏆 Tournament - the tournament page at its setup's step 1 (Back: the board); 🏅 League - the "new
//   league" form, and creating it opens the 🧙 Setup Tonight wizard;
// - 🧩 Features hiding Tournaments (Basic) or Leagues (Only tournament): the button still opens it, the
//   feature back on;
// - a device in use: ▶ Play - the board at once (and with games but nobody on the roster too);
//   🏆 Tournament with a bracket kept - the bracket, not the setup; 🏅 League with a league - its page,
//   no wizard;
// - kept: Kim and Jo with two games tonight, then Just a counter - asked first (▶ Continue / 🆕 New game, since
//   2026-12-09 - tests/probe_front_continue.js has the rest), then on 🆕 New game the games filed into their stats,
//   and the group going on seated again (the last game's two, Jo v Kim - since 2026-12-08, not Player 1 and Player 2);
// - offline with the website's service worker (PAGE "play"): play?start=8ball still opens the app and starts;
// - no page errors.
// Its own file server on 5217.
// usage: node tests/probe_front_page.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 5217, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LANGS = ["english", "french", "spanish", "tagalog", "cantonese"];
const DICT = {};
LANGS.forEach((l) => { DICT[l] = JSON.parse(fs.readFileSync(path.join(REPO, "languages", l + ".json"), "utf8")); });
const BUTTONS = [["welcome-play", "play", "welcome.play"], ["welcome-bar", "play?start=bar", "welcome.bar"], ["welcome-counter", "play?start=counter", "welcome.counter"], ["welcome-eight-ball", "play?start=8ball", "welcome.eightBall"],
  ["welcome-tournament", "play?start=tournament", "welcome.tournament"], ["welcome-league", "play?start=league", "welcome.league"]];

(async () => {
  // /api/account/me: "in" (signed in), "out" (401), "none" (no accounts backend - the site's page instead)
  let account = "out";
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p === "/api/account/me") {
      if (account === "in") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ user: { id: "u1", name: "Sam", email: "sam@example.com" } })); }
      if (account === "out") { res.writeHead(401, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ error: "unauthorized" })); }
      res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>not here</title>");
    }
    if (p === "/") p = "/welcome.html";
    if (p === "/play" || p === "/play.html") p = "/index.html";
    // (the website's service worker: its page is "play" - tests/publicbuild/build-public.js forWebsite)
    if (p === "/sw.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      return res.end(fs.readFileSync(path.join(REPO, "sw.js"), "utf8").split('var PAGE = "index.html";').join('var PAGE = "play";'));
    }
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  const contexts = [];
  // a device of its own (storage, service workers): the service worker left out unless asked for
  const fresh = async (opts) => {
    opts = opts || {};
    const ctx = await browser.createBrowserContext();
    contexts.push(ctx);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    if (!opts.sw) await page.setBypassServiceWorker(true);
    await page.setViewport(opts.viewport || { width: 1180, height: 820, hasTouch: true });
    return page;
  };
  const seed = async (page, items) => {
    await page.goto(BASE + "manifest.json");
    await page.evaluate((items) => {
      localStorage.clear();
      Object.keys(items || {}).forEach((k) => localStorage.setItem(k, typeof items[k] === "string" ? items[k] : JSON.stringify(items[k])));
    }, items || {});
  };
  // a click on the front page's button, then the app it opens, booted
  const go = async (page, id) => {
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2" }), page.click("#" + id)]);
    await sleep(1500);
  };
  const app = (page) => page.evaluate(() => {
    const shown = (id) => { const e = document.getElementById(id); return !!(e && !e.classList.contains("hidden") && e.getClientRects().length); };
    const s = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2") || "null") || { players: [], gameHistory: [], currentGame: {} };
    return {
      path: location.pathname, search: location.search, hash: location.hash,
      board: shown("app") && document.getElementById("app").classList.contains("focus-mode"),
      // (the name's own text - since 2026-12-08 in its tappable span, ✏️ typed over on the board)
      cards: [...document.querySelectorAll("#scoreboard .player-name")].map((n) => (n.querySelector(".player-name-text") || (n.firstChild && n.firstChild.nodeType === 3 ? n.firstChild : n)).textContent.trim()),
      status: [...(document.getElementById("board-status") || { childNodes: [] }).childNodes].map(function f(n) { return n.nodeType === 3 ? n.textContent : n.tagName === "INPUT" ? n.value : [...n.childNodes].map(f).join(""); }).join("").trim(),
      firstRun: shown("first-run-overlay"), wizard: shown("wizard-overlay"), welcome: shown("onboarding-overlay"), newGame: shown("quick-game-overlay"),
      tournament: shown("view-tournament-page"), tSetup: shown("tournament-setup-panel"), tActive: shown("tournament-active-panel"),
      tStep: (document.getElementById("tournament-setup-progress") || {}).textContent, tStep1: shown("tournament-setup-step-1"),
      league: shown("view-league-page"), leagueNew: shown("league-new-form"), leagueDetail: shown("league-detail"), leagueWizard: shown("league-wizard-overlay"),
      players: s.players.map((p) => p.name + (p.playing ? "*" : "")),
      game: [s.currentGame.gameType, s.currentGame.unit, s.currentGame.target, s.currentGame.mode, s.raceToWinsTarget].join(" "),
      games: (s.gameHistory || []).length,
      wins: Object.values(s.playerWins || {}).reduce((a, b) => a + b, 0),
      onboardingSeen: localStorage.getItem("poolMasterCounter.onboardingSeen.v1")
    };
  });
  const STATE = (players, games) => ({ players, playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: games || [], gamesPlayedCount: 0,
    currentGame: { gameType: "9ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } });
  const P = (id, name, playing) => ({ id, name, playing: !!playing, balls: 0, teamId: null, voice: 0 });
  const IN_USE = { "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.leaderboardLastShown.v1": String(Date.now()) };

  try {
    // ---- the page ----
    {
      const page = await fresh({ viewport: { width: 1280, height: 800 } });
      await page.goto(BASE, { waitUntil: "networkidle2" });
      await sleep(400);
      const p = await page.evaluate(() => {
        const r = (id) => { const e = document.getElementById(id); if (!e || !e.getClientRects().length || e.closest("[hidden]")) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), text: e.textContent.trim(), href: e.getAttribute("href") }; };
        const starts = [...document.querySelectorAll(".starts a")].map((a) => ({ id: a.id, href: a.getAttribute("href"), text: a.textContent.trim(), h: Math.round(a.getBoundingClientRect().height) }));
        return { starts, what: r("welcome-what-is"), about: r("welcome-about"), signin: r("welcome-signin-top"), signup: r("welcome-signup"), account: r("welcome-account"),
          lastStart: document.querySelector(".starts a:last-child").getBoundingClientRect().bottom, width: innerWidth, scroll: document.documentElement.scrollWidth, title: document.title,
          canonical: (document.querySelector('link[rel="canonical"]') || {}).href, ld: !!document.querySelector('script[type="application/ld+json"]'), og: !!document.querySelector('meta[property="og:image"]') };
      });
      check("the page: " + p.starts.map((s) => s.text + " (" + s.href + ")").join(", ") + " - in that order, each its own id",
        JSON.stringify(p.starts.map((s) => [s.id, s.href, s.text])) === JSON.stringify(BUTTONS.map((b) => [b[0], b[1], DICT.english[b[2]]])), p.starts);
      check("...big enough to hit at the table: " + p.starts.map((s) => s.h).join(", ") + "px tall", p.starts.every((s) => s.h >= 56), p.starts);
      check("...then \"" + (p.what && p.what.text) + "\" to " + (p.what && p.what.href) + " (the marketing pages), under the six", p.what && p.what.href === "rack-em/" && p.what.text === DICT.english["welcome.whatIs"] && p.what.t > p.lastStart, p.what);
      check("...and the About page still a small link (" + (p.about && p.about.href) + ")", p.about && p.about.href === "about", p.about);
      check("Sign in and Create an account at the top right (" + JSON.stringify([p.signin, p.signup]) + "); 👤 Your account not shown",
        p.signin && p.signup && p.signin.text === "Sign in" && p.signin.href === "signin" && p.signup.href === "signup" && p.signin.r > p.width - 40 && p.signin.t < 40 && p.signup.t < 40 && p.signup.l > p.width / 2 && !p.account, p);
      check("the SEO head kept (title, canonical, Open Graph, JSON-LD)", /^Pool Master Counter/.test(p.title) && p.canonical === "https://poolmastercounter.com/" && p.ld && p.og, p);
      check("no sideways scroll at 1280x800 (" + p.scroll + " / " + p.width + ")", p.scroll <= p.width, p);
      if (OUT) await page.screenshot({ path: path.join(OUT, "front_desktop.png") });

      account = "in";
      await page.reload({ waitUntil: "networkidle2" });
      await sleep(500);
      const signed = await page.evaluate(() => { const a = document.getElementById("welcome-account"), b = a.getBoundingClientRect(); return { shown: !a.hidden && !!a.getClientRects().length, text: a.textContent.trim(), href: a.getAttribute("href"), r: Math.round(b.right), t: Math.round(b.top), signin: !!document.getElementById("welcome-signin-top").getClientRects().length, signup: !!document.getElementById("welcome-signup").getClientRects().length, width: innerWidth }; });
      check("signed in (/api/account/me answers a user): \"" + signed.text + "\" (" + signed.href + ") at the top right instead of Sign in and Create an account",
        signed.shown && signed.text === "👤 Your account" && signed.href === "account" && signed.r > signed.width - 40 && signed.t < 40 && !signed.signin && !signed.signup, signed);
      if (OUT) await page.screenshot({ path: path.join(OUT, "front_signed_in.png") });
      account = "none";
      await page.reload({ waitUntil: "networkidle2" });
      await sleep(500);
      const none = await page.evaluate(() => ({ signin: !!document.getElementById("welcome-signin-top").getClientRects().length, account: !!document.getElementById("welcome-account").getClientRects().length }));
      check("no accounts backend here (a page for /api/account/me): Sign in stays, quietly", none.signin && !none.account, none);
      account = "out";

      // (each button's own named click - the links held back here, so the page stays to be read)
      await page.setRequestInterception(true);
      page.on("request", (r) => { if (/googletagmanager\.com|google-analytics\.com/.test(r.url())) r.respond({ status: 200, contentType: "text/javascript", body: "" }); else r.continue(); });
      await page.evaluate(() => localStorage.setItem("poolMasterCounter.analyticsId.v1", "G-TEST1234"));
      await page.reload({ waitUntil: "networkidle2" });
      await sleep(400);
      const sent = await page.evaluate(() => {
        window.addEventListener("click", (e) => e.preventDefault(), true);
        ["welcome-play", "welcome-counter", "welcome-eight-ball", "welcome-tournament", "welcome-league", "welcome-what-is", "welcome-about", "welcome-signin-top", "welcome-signup"].forEach((id) => document.getElementById(id).click());
        return JSON.parse(JSON.stringify(window.PMCAnalytics.sent));
      });
      const clicks = sent.filter((x) => /^click_/.test(x.event)).map((x) => x.event);
      const home = sent.find((x) => x.event === "page_view");
      check("usage tracking: the page view as \"" + (home && home.params.page) + "\", each button its own click - " + clicks.join(", "),
        home && home.params.page === "home" && clicks.join() === "click_welcome_play,click_welcome_counter,click_welcome_eight_ball,click_welcome_tournament,click_welcome_league,click_welcome_what_is,click_welcome_about,click_welcome_signin_top,click_welcome_signup", sent);
      await page.evaluate(() => localStorage.removeItem("poolMasterCounter.analyticsId.v1"));
    }

    // ---- a phone, and the five languages ----
    {
      const page = await fresh({ viewport: { width: 390, height: 844, hasTouch: true, isMobile: true } });
      for (const lang of LANGS) {
        await page.goto(BASE + (lang === "english" ? "" : "?lang=" + lang), { waitUntil: "networkidle2" });
        await sleep(500);
        const d = DICT[lang];
        const p = await page.evaluate(() => {
          const t = (id) => document.getElementById(id).textContent.trim();
          const b = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top) }; };
          return { words: ["welcome-play", "welcome-counter", "welcome-eight-ball", "welcome-tournament", "welcome-league", "welcome-what-is", "welcome-signin-top", "welcome-signup", "welcome-about"].map(t),
            aria: document.querySelector(".starts").getAttribute("aria-label"), lang: document.documentElement.lang,
            signin: b("welcome-signin-top"), signup: b("welcome-signup"), widths: [...document.querySelectorAll(".starts a")].map((a) => Math.round(a.getBoundingClientRect().width)),
            scroll: document.documentElement.scrollWidth, width: innerWidth };
        });
        const want = ["welcome.play", "welcome.counter", "welcome.eightBall", "welcome.tournament", "welcome.league", "welcome.whatIs", "acct.signIn", "acct.createAccountLink", "welcome.about"].map((k) => d[k]);
        check(lang + " at 390x844: " + p.words.slice(0, 6).join(" | ") + " - no sideways scroll (" + p.scroll + "/" + p.width + "), Sign in top right",
          JSON.stringify(p.words) === JSON.stringify(want) && p.aria === d["welcome.startAria"] && p.scroll <= p.width && p.signin.r <= p.width && p.signin.r > p.width - 40 && p.signin.t < 40 && p.signup.t < 60 && p.widths.every((w) => w >= p.width - 40), { p, want });
        if (OUT && (lang === "english" || lang === "french")) await page.screenshot({ path: path.join(OUT, "front_phone_" + lang + ".png"), fullPage: true });
      }
      account = "in";
      await page.goto(BASE + "?lang=spanish", { waitUntil: "networkidle2" });
      await sleep(500);
      const es = await page.evaluate(() => ({ text: document.getElementById("welcome-account").textContent.trim(), scroll: document.documentElement.scrollWidth, width: innerWidth }));
      check("...signed in, in Spanish: \"" + es.text + "\", no sideways scroll", es.text === DICT.spanish["cloud.account"] && es.scroll <= es.width, es);
      account = "out";
    }

    // ---- a new device ----
    {
      const page = await fresh();
      await go(page, "welcome-counter");
      let a = await app(page);
      if (OUT) await page.screenshot({ path: path.join(OUT, "new_counter.png") });
      check("new device, Just a counter: the board, " + a.cards.join(" v ") + ", \"" + a.status + "\" (" + a.game + ") - no first-launch screen, no wizard, the address " + a.path + a.search + a.hash,
        a.board && a.cards.join() === "Player 1,Player 2" && a.players.join() === "Player 1*,Player 2*" && a.game === "custom rack 1 individual 1" && /^Custom/.test(a.status) &&
        !a.firstRun && !a.wizard && !a.welcome && !a.newGame && a.path === "/play" && a.search === "" && a.hash === "" && a.onboardingSeen === "1", a);
      await page.evaluate(() => [...document.querySelectorAll("#scoreboard .btn-ball.plus")].find((b) => / Player 1$/.test(b.getAttribute("aria-label"))).click());
      await sleep(900);
      const scored = await app(page);
      check("...+ wins Player 1 a rack: one game recorded (" + scored.games + "), " + scored.wins + " win", scored.games === 1 && scored.wins === 1, scored);
      await page.reload({ waitUntil: "networkidle2" });
      await sleep(1500);
      a = await app(page);
      check("...a reload starts nothing again: " + a.players.join(", ") + ", " + a.games + " game, " + a.wins + " win", a.players.join() === "Player 1*,Player 2*" && a.games === 1 && a.wins === 1 && a.search === "" && !a.firstRun, a);
      await page.goBack({ waitUntil: "networkidle2" });
      const back = await page.evaluate(() => location.pathname);
      await page.goForward({ waitUntil: "networkidle2" });
      await sleep(1500);
      a = await app(page);
      check("...Back (" + back + ") and Forward neither: " + a.players.join(", ") + ", " + a.games + " game", back === "/" && a.players.join() === "Player 1*,Player 2*" && a.games === 1 && a.search === "", { back, a });
    }
    {
      const page = await fresh();
      await go(page, "welcome-eight-ball");
      const a = await app(page);
      check("new device, Play 8-Ball: " + a.cards.join(" v ") + ", \"" + a.status + "\" (" + a.game + "), no first-launch screen or wizard",
        a.board && a.cards.join() === "Player 1,Player 2" && a.game === "8ball rack 1 individual 1" && /^8-Ball/.test(a.status) && !a.firstRun && !a.wizard && !a.welcome && a.search === "", a);
    }
    // 🍺 Play in a bar (2026-12-08, the owner: "super pure, no text overlap or long lines of text, i just need the score
    // and the names, and a select to what club we are playing"): 8-Ball on the bare board - on an iPhone held upright,
    // the two cards one above the other, a one-line name and the score each, only ↩ and ✕ above (signed out: no Club
    // to pick), no tips, no banner; a tap on a card wins its rack; ✕ the usual board; a reload keeps it
    {
      const page = await fresh({ viewport: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } });
      await go(page, "welcome-bar");
      const a = await app(page);
      const bare = () => page.evaluate(() => {
        const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
        const cards = [...document.querySelectorAll("#scoreboard .player-panel")].map((c) => c.getBoundingClientRect());
        const visibleText = [...document.querySelectorAll("#scoreboard .player-panel *")].filter((el) => shown(el) && el.children.length === 0 && el.textContent.trim()).map((el) => el.textContent.trim());
        const topbar = [...document.querySelectorAll("#board-topbar button, #board-topbar select, #board-topbar a")].filter(shown).map((b) => b.id);
        const names = [...document.querySelectorAll("#scoreboard .player-name")].map((n) => ({ h: Math.round(n.getBoundingClientRect().height), lh: parseFloat(getComputedStyle(n).fontSize) }));
        return { bar: document.body.classList.contains("bar-mode"), stacked: cards.length === 2 && cards[1].top >= cards[0].bottom - 1 && Math.abs(cards[0].left - cards[1].left) < 2, visibleText, topbar,
          oneLine: names.every((n) => n.h < n.lh * 1.6), tips: shown(document.getElementById("board-tips")), banner: shown(document.getElementById("win-banner")), scroll: document.documentElement.scrollWidth > innerWidth };
      });
      let b = await bare();
      if (OUT) await page.screenshot({ path: path.join(OUT, "bar_board.png") });
      // (2026-12-09, the owner: "the switch player button back ... the + and - buttons back": each card's name, score and
      // its foot ⇄ Switch Player · − · +)
      check("🍺 Play in a bar (an iPhone upright): 8-Ball, the bare board - two cards stacked, only names, scores and ⇄ − + on them (" + b.visibleText.join(" · ") + "), only 🔍 All ↩ 🌙 ✕ above (🌙 End night since 2026-12-09), no tips, no banner",
        a.game === "8ball rack 1 individual 1" && b.bar && b.stacked && b.visibleText.join() === "Player 1,0,Switch Player,−,+,Player 2,0,Switch Player,−,+" && b.topbar.join() === "btn-bar-show-all,btn-bar-undo,btn-bar-end-night,btn-bar-exit" && b.oneLine && !b.tips && !b.banner && !b.scroll, { a, b });
      const pt = await page.evaluate(() => { const r = document.querySelectorAll("#scoreboard .player-panel")[1].querySelector(".card-plus-zone .btn-ball.plus").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      // (✋ 2026-12-09: on the bar board a rack is won by a finger held half a second on the + - a quick tap wins
      // nothing, the card itself nothing; tests/probe_hold_to_score.js has the rest)
      await page.touchscreen.tap(pt.x, pt.y);
      await sleep(600);
      const tapped = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).gameHistory.length);
      await sleep(600);
      await page.touchscreen.touchStart(pt.x, pt.y);
      await sleep(750);
      await page.touchscreen.touchEnd();
      await sleep(800);
      b = await bare();
      const games = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")).gameHistory.length);
      check("...a quick tap on the bottom card's +: nothing (a pocket's brush)", tapped === 0, tapped);
      check("...a finger held half a second on the bottom card's +: its rack (" + b.visibleText.join(" · ") + "), still no banner", games === 1 && b.visibleText.join() === "Player 1,0,Switch Player,−,+,Player 2,1,Switch Player,−,+" && !b.banner, { games, b });
      await page.reload({ waitUntil: "networkidle2" });
      await sleep(1000);
      b = await bare();
      check("...a reload keeps the bar board", b.bar && b.topbar.join() === "btn-bar-show-all,btn-bar-undo,btn-bar-end-night,btn-bar-exit", b);
      await page.click("#btn-bar-exit");
      await sleep(500);
      b = await bare();
      check("...✕: the usual board again", !b.bar && b.topbar.indexOf("btn-quick-settings") !== -1, b);
    }
    {
      const page = await fresh();
      await go(page, "welcome-play");
      const a = await app(page);
      check("new device, ▶ Play: the first-launch screen (" + a.path + ")", a.firstRun && a.path === "/play" && a.players.length === 0, a);
    }
    {
      const page = await fresh();
      await go(page, "welcome-tournament");
      const a = await app(page);
      if (OUT) await page.screenshot({ path: path.join(OUT, "new_tournament.png") });
      check("new device, 🏆 Tournament: the tournament page at its setup's \"" + a.tStep + "\" (" + a.hash + "), no first-launch screen",
        a.tournament && a.tSetup && a.tStep1 && /1/.test(a.tStep) && !a.tActive && a.hash === "#tournament" && a.search === "" && !a.firstRun && !a.wizard, a);
      await page.goBack();
      await sleep(800);
      const b = await app(page);
      check("...Back: the board (" + b.path + b.hash + ")", !b.tournament && b.path === "/play" && b.hash === "" && !b.firstRun, b);
    }
    {
      const page = await fresh();
      await go(page, "welcome-league");
      let a = await app(page);
      check("new device, 🏅 League: the league page's \"new league\" form (" + a.hash + "), no first-launch screen or wizard yet",
        a.league && a.leagueNew && !a.leagueDetail && !a.leagueWizard && a.hash === "#league" && a.search === "" && !a.firstRun, a);
      await page.type("#league-new-name", "Tuesday League");
      await page.click("#btn-league-create");
      await sleep(800);
      a = await app(page);
      if (OUT) await page.screenshot({ path: path.join(OUT, "new_league_wizard.png") });
      check("...Create League: the 🧙 Setup Tonight wizard opens (" + a.hash + ")", a.leagueWizard && a.hash === "#league/wizard", a);
      // (a device with a league now)
      await page.keyboard.press("Escape");
      await sleep(1000); // (the wizard's entry stepped back over first)
      await go(page, "welcome-league");
      a = await app(page);
      check("used device, 🏅 League (a league saved): its page at once - no form, no wizard (" + a.hash + ")", a.league && a.leagueDetail && !a.leagueNew && !a.leagueWizard && a.hash === "#league", a);
    }

    // ---- 🧩 Features hiding them ----
    {
      const page = await fresh();
      await seed(page, Object.assign({ "poolMasterCounter.features.v1": { preset: "basic", off: [] } }, IN_USE));
      await go(page, "welcome-tournament");
      const a = await app(page);
      const f = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.features.v1")));
      check("🧩 Basic (Tournaments hidden), 🏆 Tournament: the page opens all the same, Tournaments back on (" + f.preset + ", " + f.off.length + " still hidden)",
        a.tournament && a.tSetup && f.off.indexOf("tournaments") === -1 && f.off.indexOf("leagues") !== -1 && f.off.length > 10, { a, f });
      await seed(page, Object.assign({ "poolMasterCounter.features.v1": { preset: "tournament", off: [] } }, IN_USE));
      await go(page, "welcome-league");
      const b = await app(page);
      const g = await page.evaluate(() => JSON.parse(localStorage.getItem("poolMasterCounter.features.v1")));
      check("🧩 Only tournament (Leagues hidden), 🏅 League: the page opens, Leagues back on (" + g.preset + ")", b.league && g.off.indexOf("leagues") === -1, { b, g });
    }

    // ---- a device in use ----
    {
      const page = await fresh();
      await seed(page, Object.assign({ "poolMasterCounter.state.v2": STATE([P("k", "Kim", true), P("j", "Jo", true)]) }, IN_USE));
      await go(page, "welcome-play");
      const a = await app(page);
      check("used device, ▶ Play: the board at once - " + a.cards.join(" v ") + ", no first-launch screen or wizard", a.board && a.cards.join() === "Kim,Jo" && !a.firstRun && !a.wizard && !a.welcome, a);
      const ts = new Date(Date.now() - 3600000).toISOString();
      await seed(page, { "poolMasterCounter.state.v2": STATE([], [{ ts, gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: ["Kim"], opponentNames: ["Jo"], isTeam: false, summary: "Kim won 8-Ball" }]),
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now()) });
      await go(page, "welcome-play");
      const b = await app(page);
      check("...games played on it but nobody on the roster: the board, not the first-launch screen", !b.firstRun && b.games === 1, b);
    }
    {
      // a bracket kept: one started from the tournament page's own setup
      const page = await fresh();
      await seed(page, Object.assign({ "poolMasterCounter.state.v2": STATE([P("a", "Ann", true), P("b", "Bob", true), P("c", "Cy", true), P("d", "Di", true)]) }, IN_USE));
      await page.goto(BASE + "play#tournament", { waitUntil: "networkidle2" });
      await sleep(1500);
      for (let i = 0; i < 3; i++) { await page.click("#btn-tournament-setup-next"); await sleep(250); }
      await page.click("#btn-tournament-start");
      await sleep(800);
      const kept = await page.evaluate(() => !!localStorage.getItem("poolMasterCounter.tournament.v1"));
      await go(page, "welcome-tournament");
      const a = await app(page);
      check("used device, 🏆 Tournament with a bracket kept (" + kept + "): the bracket at once, not the setup", kept && a.tournament && a.tActive && !a.tSetup && a.hash === "#tournament", a);
    }

    // ---- what's there is kept ----
    {
      const page = await fresh();
      const ts1 = new Date(Date.now() - 7200000).toISOString(), ts2 = new Date(Date.now() - 3600000).toISOString();
      const games = [{ ts: ts2, gameType: "9ball", gameLabel: "9-Ball", target: 1, unit: "rack", winnerNames: ["Jo"], winnerIds: ["j"], opponentNames: ["Kim"], isTeam: false, summary: "Jo won 9-Ball" },
        { ts: ts1, gameType: "9ball", gameLabel: "9-Ball", target: 1, unit: "rack", winnerNames: ["Kim"], winnerIds: ["k"], opponentNames: ["Jo"], isTeam: false, summary: "Kim won 9-Ball" }];
      const s = STATE([P("k", "Kim", true), P("j", "Jo", true), P("p1", "Player 1", false)], games);
      s.playerWins = { k: 1, j: 1 };
      await seed(page, Object.assign({ "poolMasterCounter.state.v2": s }, IN_USE));
      await go(page, "welcome-counter");
      // (2026-12-09, the review: a game on the board is asked about first - ▶ Continue or 🆕 New game; New game here)
      const asked = await page.evaluate(() => ({ open: !document.getElementById("confirm-modal-overlay").classList.contains("hidden"), text: document.getElementById("confirm-modal-message").textContent, ok: document.getElementById("btn-confirm-modal-ok").textContent, extra: document.getElementById("btn-confirm-modal-extra").textContent }));
      check("...Kim and Jo with two games tonight, Just a counter: asked first - “" + asked.text + "” ▶ Continue / 🆕 New game", asked.open && /Kim 1–1 Jo/.test(asked.text) && asked.ok === "▶ Continue" && asked.extra === "🆕 New game", asked);
      await page.click("#btn-confirm-modal-extra");
      await sleep(900);
      const a = await app(page);
      const stats = await page.evaluate(() => window.PMCBigStore.load("playerStats", null).then((all) => {
        const n = (name) => { const e = all && all[name]; return e ? e.sessions.reduce((t, x) => t + (x.games || []).length, 0) : 0; };
        return { Kim: n("Kim"), Jo: n("Jo") };
      }));
      // (2026-12-08: the group going on - the last game's two, in their roster order - not Player 1 and Player 2 again)
      check("Kim and Jo with two games tonight, then Just a counter: the games filed into their stats (Kim " + stats.Kim + ", Jo " + stats.Jo + "), Jo and Kim at the table again, roster " + a.players.join(", "),
        stats.Kim === 2 && stats.Jo === 2 && a.players.join() === "Kim*,Jo*,Player 1" && a.cards.join() === "Kim,Jo" && a.game === "custom rack 1 individual 1" && !a.firstRun && !a.newGame, { a, stats });
    }

    // ---- offline, the website's service worker ----
    {
      const page = await fresh({ sw: true });
      await seed(page, IN_USE);
      await page.goto(BASE + "play", { waitUntil: "networkidle2" });
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await page.reload({ waitUntil: "networkidle2" });
      await sleep(1500);
      const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
      await page.setOfflineMode(true);
      await page.goto(BASE + "play?start=8ball", { waitUntil: "load" });
      await sleep(2500);
      const a = await app(page);
      check("offline with the website's service worker (controlling: " + controlled + "): play?start=8ball opens the kept page and starts " + a.cards.join(" v ") + " (" + a.game + ")",
        controlled && a.board && a.cards.join() === "Player 1,Player 2" && a.game === "8ball rack 1 individual 1" && a.search === "", a);
      await page.setOfflineMode(false);
    }

    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("the probe ran through", false, String(e && e.stack || e));
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
