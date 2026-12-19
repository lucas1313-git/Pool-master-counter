// Tier 3 of the 2026-12-09 review, "language and readability" (Gérard, 71, French, weak eyes, an iPad; Sofía,
// Spanish, a phone; Tony's End night):
// - 🌐 a first start follows the device's language: fr-CA French (the front page, the app, <html lang>), es-ES
//   Spanish, zh-HK Cantonese, fil-PH Tagalog, de-DE English - nothing saved until someone picks; a pick wins
//   (English picked on a French device stays English);
// - 🌐 the pickers: on the front page and the first "Let's play" window, on screen without any menu, the five
//   languages with flags and native names; ☰ Menu's 🌐 Language and 🔠 Text size there in 🧩 Basic too;
// - 🔊 the score spoken in the language's own voice (a mocked voice list): es-ES Mónica, fr-CA Amélie (the
//   device's region first), English Daniel; no French voice - French still asked for, 🔊 Audio Score says how
//   to add one;
// - 🔠 A++ from ☰ Menu at phone 390x844 and iPad 820x1180: the page's size 130 %, Help's text 19 px+, the board
//   still fits (no sideways scroll, the cards on the screen, each name above its score), kept after a reload;
//   screenshots to look at;
// - contrast from getComputedStyle in all 20 themes: the Leaderboard's Hall of Fame and its subtitle, Help's
//   title, intro, headings and text - 4.5:1 or better (a gradient: its worst stop);
// - 🏆 one "who won tonight" rule: Tony's night - Deb won the tournament, Big Ed most wins 9-2: 🌙 End night,
//   the Day Report's panel, its text (📋 Copy), the End night share and the picture report all name Deb first,
//   "🏅 Most wins: Big Ed" beside, the rule said; Gérard's afternoon (Gérard 5-3, Marcel 5-2): Marcel everywhere,
//   first in every standings;
// - 🎮 no raw key in 🎤 Voice Control's clicker line, and no key missing at load;
// - no page errors.
// Its own file server on 4830.
// usage: node tests/probe_language_readability.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4830, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const THEMES = ["crimson-felt", "emerald-rail", "neon-arcade", "midnight-ivory", "sunset-chalk", "obsidian-break", "sunset-blaze", "red-and-pink", "gold-mine", "rock-and-roll", "copper-shine",
  "daybreak-chalk", "pearl-lounge", "sunrise-glow", "stainless-steel", "opal-shimmer", "flowery-forest", "water-glass", "blackout-contrast", "paper-contrast"];
const SEEN = { "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.leaderboardLastShown.v1": String(Date.now()) };

// in the page: the contrast of el's text against what it sits on - every layer of background under it, each
// gradient's worst stop (WCAG 2 ratio)
function contrastOf(el) {
  function parse(str) {
    const out = [], re = /rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/g;
    let m;
    while ((m = re.exec(str))) {
      if (m[1]) { const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); out.push({ r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }); }
      else { const p = m[2].split(/[ \/]+/).filter(Boolean).map(Number); out.push({ r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 }); }
    }
    return out;
  }
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const blend = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const layers = [];
  let node = el, opacity = 1;
  while (node && node.nodeType === 1) {
    const cs = getComputedStyle(node);
    opacity *= parseFloat(cs.opacity);
    const bgc = parse(cs.backgroundColor)[0];
    const grads = cs.backgroundImage && cs.backgroundImage !== "none" ? cs.backgroundImage.split(/,\s*(?=(?:repeating-)?(?:linear|radial|conic)-gradient\()/).map(parse).filter((g) => g.length) : [];
    let opaque = false;
    for (const g of grads) { layers.push(g); if (g.every((c) => c.a >= 1)) { opaque = true; break; } }
    if (!opaque && bgc && bgc.a > 0) layers.push([bgc]);
    if (opaque || (bgc && bgc.a >= 1)) break;
    node = node.parentElement;
  }
  layers.push([{ r: 255, g: 255, b: 255, a: 1 }]);
  let bases = layers[layers.length - 1];
  for (let i = layers.length - 2; i >= 0; i--) {
    const next = [];
    layers[i].forEach((c) => bases.forEach((b) => next.push(blend(c, b))));
    bases = next.slice(0, 64);
  }
  const fg0 = parse(getComputedStyle(el).color)[0], fg = { r: fg0.r, g: fg0.g, b: fg0.b, a: fg0.a * opacity };
  let worst = Infinity;
  bases.forEach((b) => { worst = Math.min(worst, ratio(blend(fg, b), b)); });
  return Math.round(worst * 100) / 100;
}

// a pool night in the players' logs (playerStats.v1): [winner, loser, "HH:MM"] on the day of `date` (local)
function nightLogs(date, racks) {
  const logs = {};
  racks.forEach(([w, l, hm]) => {
    const ts = new Date(date + "T" + hm + ":00").toISOString();
    [w, l].forEach((name) => {
      const won = name === w;
      const log = (logs[name] = logs[name] || { name, sessions: [{ date, wins: 0, gamesWon: [], opponents: [], games: [] }] });
      log.sessions[0].games.push({ ts, gameType: "9ball", gameLabel: "9-Ball", target: 1, unit: "rack", result: won ? "won" : "lost", winnerNames: [w], opponentNames: won ? [l] : [w], teammateNames: [], isTeam: false });
      if (won) log.sessions[0].wins += 1;
    });
  });
  return logs;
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
  const errors = [], missing = [];
  const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };
  // a fresh page on a device speaking `langs` (navigator.languages), storage set to `items`; opts.voices: a
  // mocked speech voice list; opts.date: the clock set to this local time
  const open = async (langs, items, url, view, opts) => {
    opts = opts || {};
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { const t = m.text(); if (/Missing translation key/.test(t)) missing.push(t); });
    await page.setViewport(view || { width: 1180, height: 820 });
    await page.evaluateOnNewDocument((langs, voices, fakeNow) => {
      Object.defineProperty(Navigator.prototype, "languages", { get: () => langs, configurable: true });
      Object.defineProperty(Navigator.prototype, "language", { get: () => langs[0], configurable: true });
      if (fakeNow) {
        const RealDate = Date, offset = fakeNow - RealDate.now();
        class FakeDate extends RealDate {
          constructor(...a) { if (a.length === 0) super(RealDate.now() + offset); else super(...a); }
          static now() { return RealDate.now() + offset; }
        }
        window.Date = FakeDate;
      }
      window.__shares = [];
      navigator.canShare = () => true;
      navigator.share = (data) => { window.__shares.push({ text: data.text || "", files: (data.files || []).map((f) => f.name) }); return Promise.resolve(); };
      window.__copied = [];
      try { Object.defineProperty(navigator, "clipboard", { value: { writeText: (t) => { window.__copied.push(t); return Promise.resolve(); } }, configurable: true }); } catch (e) {}
      window.__opened = [];
      window.open = (u) => { window.__opened.push(u); return null; };
      if (voices) {
        window.__spoken = [];
        window.SpeechSynthesisUtterance = function (t) { this.text = t; this.lang = ""; this.voice = null; this.rate = 1; this.pitch = 1; };
        const synth = { getVoices: () => voices, speak: (u) => window.__spoken.push({ text: u.text, lang: u.lang, voice: u.voice && u.voice.name }), cancel() {}, speaking: false, pending: false, addEventListener() {}, removeEventListener() {} };
        Object.defineProperty(window, "speechSynthesis", { get: () => synth, configurable: true });
      }
    }, langs, opts.voices || null, opts.date ? Date.parse(opts.date) : 0);
    await page.goto(BASE + "manifest.json");
    await page.evaluate((items) => { localStorage.clear(); Object.keys(items || {}).forEach((k) => localStorage.setItem(k, typeof items[k] === "string" ? items[k] : JSON.stringify(items[k]))); }, items);
    await page.goto(BASE + (url || ""), { waitUntil: "networkidle2" });
    await sleep(1200);
    return page;
  };

  // ---- 🌐 the device's language ----
  let page = await open(["fr-CA", "fr"], {}, "welcome.html", { width: 390, height: 844, hasTouch: true, isMobile: true });
  const welcomeFr = await page.evaluate(() => {
    const pick = document.getElementById("welcome-language"), r = pick.getBoundingClientRect();
    return { lang: document.documentElement.lang, play: document.getElementById("welcome-play").textContent, value: pick.value, options: [...pick.options].map((o) => o.textContent), onScreen: r.top >= 0 && r.bottom <= innerHeight && r.height >= 44, saved: localStorage.getItem("poolMasterCounter.language.v1") };
  });
  check("an fr-CA device, the front page: in French (▶ Jouer, <html lang=fr>), nothing saved; 🌐 on screen with no menu (44 px+), Français picked, 5 languages with flags and native names",
    welcomeFr.lang === "fr" && /Jouer/.test(welcomeFr.play) && welcomeFr.saved === null && welcomeFr.onScreen && welcomeFr.value === "french" && welcomeFr.options.length === 5 &&
    ["🇬🇧 English", "🇫🇷 Français", "🇪🇸 Español", "🇭🇰 廣東話"].every((o) => welcomeFr.options.indexOf(o) !== -1) && welcomeFr.options.some((o) => /^🇵🇭 Tagalog/.test(o)), welcomeFr);
  await shot(page, "lang_front_frCA_phone");
  await page.goto(BASE + "play", { waitUntil: "networkidle2" }).catch(() => {});
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await sleep(1200);
  const appFr = await page.evaluate(() => {
    const pick = document.getElementById("first-run-language"), r = pick.getBoundingClientRect();
    return { lang: document.documentElement.lang, first: !document.getElementById("first-run-overlay").classList.contains("hidden"), title: document.getElementById("first-run-title").textContent, value: pick.value, onScreen: r.top >= 0 && r.bottom <= innerHeight && r.height >= 44, options: pick.options.length, sizes: [...document.querySelectorAll("#first-run-overlay .text-size-btn")].map((b) => b.textContent).join(" "), saved: localStorage.getItem("poolMasterCounter.language.v1") };
  });
  check("...the app's first start: the \"Let's play\" window in French (🎱 On joue), <html lang=fr>, nothing saved; its 🌐 on screen (Français, 5 languages) and A / A+ / A++ beside it",
    appFr.first && /On joue/.test(appFr.title) && appFr.lang === "fr" && appFr.saved === null && appFr.value === "french" && appFr.onScreen && appFr.options === 5 && appFr.sizes === "A A+ A++", appFr);
  await shot(page, "lang_first_window_frCA_phone");
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2" }), page.select("#first-run-language", "english")]);
  await sleep(1200);
  const picked = await page.evaluate(() => ({ title: document.getElementById("first-run-title").textContent, saved: localStorage.getItem("poolMasterCounter.language.v1"), lang: document.documentElement.lang }));
  await page.goto(BASE + "welcome.html", { waitUntil: "networkidle2" });
  await sleep(600);
  const pickedFront = await page.evaluate(() => ({ play: document.getElementById("welcome-play").textContent, value: document.getElementById("welcome-language").value }));
  check("...English picked on the first window: kept, the window again in English - and the front page too, on this French device (a pick wins)", /Let's play/.test(picked.title) && picked.saved === "english" && picked.lang === "en" && /▶ Play/.test(pickedFront.play) && pickedFront.value === "english", { picked, pickedFront });
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle2" }), page.select("#welcome-language", "spanish")]);
  await sleep(600);
  const toSpanish = await page.evaluate(() => ({ play: document.getElementById("welcome-play").textContent, saved: localStorage.getItem("poolMasterCounter.language.v1") }));
  check("...🌐 Español on the front page: kept, the page again in Spanish", /Jugar/.test(toSpanish.play) && toSpanish.saved === "spanish", toSpanish);
  await page.close();

  const firstWords = {};
  for (const [langs, want, word] of [[["es-ES"], "es", /A jugar/], [["zh-HK"], "yue", /開波/], [["de-DE", "fil-PH"], "tl", /./], [["de-DE"], "en", /Let's play/], [["zh-TW", "en"], "en", /Let's play/]]) {
    page = await open(langs, {}, "", { width: 820, height: 1180, hasTouch: true });
    const r = await page.evaluate(() => ({ lang: document.documentElement.lang, title: document.getElementById("first-run-title").textContent, pick: document.getElementById("first-run-language").value }));
    firstWords[langs.join(",")] = r;
    check("a " + langs.join(", ") + " device: the first start in " + want + " (" + r.title + ")", r.lang === want && word.test(r.title), r);
    await page.close();
  }

  // ---- 🔊 the language's own voice ----
  const V = (name, lang, def) => ({ name, lang, voiceURI: "uri:" + name, localService: true, default: !!def });
  const VOICES = [V("Daniel", "en-GB", true), V("Samantha", "en-US"), V("Thomas", "fr-FR"), V("Amélie", "fr-CA"), V("Mónica", "es-ES"), V("Paulina", "es-MX"), V("Sinji", "zh-HK"), V("Tingting", "zh-CN")];
  const twoPlayers = (a, b) => ({ players: [{ id: "p0", name: a, playing: true, balls: 0 }, { id: "p1", name: b, playing: true, balls: 0 }], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } });
  const spoken = async (langs, voices) => {
    const p = await open(langs, Object.assign({ "poolMasterCounter.keypadSpeechEnabled.v1": "1", "poolMasterCounter.state.v2": twoPlayers("Sofía", "Mateo") }, SEEN), "", { width: 1440, height: 900 }, { voices });
    await p.click("#scoreboard .player-panel .btn-ball.plus");
    // (the voice waits for the rack's sound to end)
    await p.waitForFunction(() => window.__spoken.length > 0, { timeout: 9000 }).catch(() => {});
    const r = await p.evaluate(() => ({ said: window.__spoken[0] || null, options: [...document.getElementById("keypad-speech-voice-select").options].map((o) => o.textContent), note: document.getElementById("keypad-speech-voice-note").classList.contains("hidden") ? "" : document.getElementById("keypad-speech-voice-note").textContent }));
    await p.close();
    return r;
  };
  const es = await spoken(["es-ES"], VOICES);
  check("🔊 an es-ES device, a rack won: \"Sofía gana, 1 a 0\" in Mónica's es-ES voice (not Daniel); 🔊 Audio Score's Voice lists the Spanish voices", es.said && /Sofía gana/.test(es.said.text) && es.said.voice === "Mónica" && es.said.lang === "es-ES" && es.options.join() === "Mónica · es-ES,Paulina · es-MX", es);
  const fr = await spoken(["fr-CA", "fr"], VOICES);
  check("...an fr-CA device: in French, in Amélie's fr-CA voice (the device's region first)", fr.said && /Sofía gagne/.test(fr.said.text) && fr.said.voice === "Amélie" && fr.said.lang === "fr-CA", fr);
  const en = await spoken(["en-US"], VOICES);
  check("...an English device: Daniel, as before", en.said && /Sofía wins/.test(en.said.text) && en.said.voice === "Daniel" && en.said.lang === "en-GB", en);
  const noFr = await spoken(["fr-FR"], VOICES.filter((v) => !/^fr/.test(v.lang)));
  check("...a French device with no French voice: French still asked for (fr-FR, no English voice forced), 🔊 Audio Score says how to add one", noFr.said && noFr.said.lang === "fr-FR" && noFr.said.voice === null && /pas encore de voix pour Français/.test(noFr.note), noFr);

  // ---- 🔠 A++ (and the board still fits) ----
  const board3 = { players: [{ id: "g", name: "Gérard", playing: true, balls: 0 }, { id: "m", name: "Marcel", playing: true, balls: 0 }, { id: "r", name: "Roger", playing: false, balls: 0 }], playerWins: { g: 3, m: 2 }, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 5, currentGame: { gameType: "9ball", target: 1, unit: "rack", mode: "individual", queueEnabled: true }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } };
  for (const view of [{ width: 390, height: 844, hasTouch: true, isMobile: true }, { width: 820, height: 1180, hasTouch: true }]) {
    const tag = view.width + "x" + view.height;
    page = await open(["fr-CA", "fr"], Object.assign({ "poolMasterCounter.state.v2": board3, "poolMasterCounter.features.v1": { preset: "basic", off: [] } }, SEEN), "", view);
    await page.click("#btn-quick-settings"); await sleep(250);
    await page.click("#btn-board-menu"); await sleep(400);
    const menu = await page.evaluate(() => ({ lang: !!document.getElementById("menu-language-select"), size: !!document.querySelector('#board-menu-list .text-size-btn[data-text-size="larger"]'), every: [...document.querySelectorAll("#board-menu-list .board-menu-row")].some((b) => b.dataset.menuKey === "menu.showEverything") }));
    await page.evaluate(() => document.querySelector('#board-menu-list .text-size-btn[data-text-size="larger"]').scrollIntoView({ block: "center" }));
    await page.click('#board-menu-list .text-size-btn[data-text-size="larger"]');
    await sleep(400);
    await shot(page, "size_menu_App_" + tag);
    // (opened again at the board's own address - not #menu, which reopens ☰ Menu)
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await sleep(1200);
    const fit = await page.evaluate(() => {
      const W = innerWidth, inCard = [], out = [];
      document.querySelectorAll("body *").forEach((el) => {
        const b = el.getBoundingClientRect();
        if (!b.width || el.offsetParent === null || el.closest(".hidden") || getComputedStyle(el).visibility === "hidden") return;
        if (b.right > W + 1 || b.left < -1) out.push((el.id || el.className.toString().split(" ")[0]) + " " + Math.round(b.left) + "-" + Math.round(b.right));
      });
      document.querySelectorAll("#scoreboard .player-panel").forEach((card) => {
        const cb = card.getBoundingClientRect();
        card.querySelectorAll(".player-name, .stat-block, .card-plus-zone").forEach((el) => { const b = el.getBoundingClientRect(); if (b.height && (b.bottom > cb.bottom + 1 || b.top < cb.top - 1)) inCard.push(el.className.split(" ")[0]); });
        const name = card.querySelector(".player-name"), score = card.querySelector(".stat-value");
        if (name && score && name.getBoundingClientRect().bottom > score.getBoundingClientRect().top + 2) inCard.push("the name over the score");
      });
      return { size: document.documentElement.getAttribute("data-text-size"), root: getComputedStyle(document.documentElement).fontSize, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, ih: innerHeight, out: out.slice(0, 4), inCard: inCard.slice(0, 4) };
    });
    await shot(page, "size_board_App_" + tag);
    check("🔠 " + tag + ", 🧩 Basic: ☰ Menu has 🌐 Language, 🔠 Text size and ✨ Show everything; A++ - kept after a reload, the page at 130 % (20.8 px), the board still fits (no sideways scroll, the cards on the screen, each name above its score)",
      menu.lang && menu.size && menu.every && fit.size === "larger" && fit.root === "20.8px" && fit.sw <= view.width && !fit.out.length && fit.sh <= fit.ih + 1 && !fit.inCard.length, { menu, fit });
    await page.evaluate(() => document.getElementById("btn-open-help").click());
    await sleep(500);
    const help = await page.evaluate(() => ({ p: parseFloat(getComputedStyle(document.querySelector(".help-section p")).fontSize), pressed: document.querySelector('.help-text-size .text-size-btn[aria-pressed="true"]').textContent, sw: document.documentElement.scrollWidth }));
    await shot(page, "size_help_App_" + tag);
    check("...Help at A++: its text 19 px+ (" + help.p + " px), A++ pressed in its own A / A+ / A++, nothing past the edge", help.p >= 19 && help.pressed === "A++" && help.sw <= view.width, help);
    await page.click('.help-text-size .text-size-btn[data-text-size="normal"]');
    await sleep(300);
    const back = await page.evaluate(() => ({ attr: document.documentElement.getAttribute("data-text-size"), root: getComputedStyle(document.documentElement).fontSize, saved: localStorage.getItem("poolMasterCounter.textSize.v1") }));
    check("...A in Help: back to 16 px, kept", back.attr === null && back.root === "16px" && back.saved === "normal", back);
    await page.close();
  }

  // ---- contrast, every theme ----
  page = await open(["en-US"], SEEN, "", { width: 820, height: 1180 });
  await page.evaluate("window.__contrastOf = " + contrastOf.toString());
  await page.addStyleTag({ content: "*, *::before, *::after { animation: none !important; transition: none !important; }" });
  const low = [], worst = {};
  for (const th of THEMES) {
    const r = await page.evaluate((th) => {
      document.documentElement.setAttribute("data-theme", th);
      const out = {}, m = (k, el) => { if (el) out[k] = window.__contrastOf(el); };
      const lb = document.getElementById("view-leaderboard-page"), hid = lb.classList.contains("hidden");
      lb.classList.remove("hidden");
      m("Hall of Fame", document.querySelector(".leaderboard-banner-title"));
      m("its subtitle", document.querySelector(".leaderboard-banner-sub"));
      if (hid) lb.classList.add("hidden");
      const help = document.getElementById("help-overlay");
      help.classList.remove("hidden");
      m("Help's title", help.querySelector(".help-title"));
      m("Help's intro", help.querySelector(".help-intro"));
      m("Help's heading", help.querySelector(".help-section h3"));
      m("Help's text", help.querySelector(".help-section p"));
      m("Help's bold", help.querySelector(".help-section strong"));
      m("Help's link", help.querySelector(".help-nav-link"));
      help.classList.add("hidden");
      return out;
    }, th);
    Object.keys(r).forEach((k) => { if (r[k] < 4.5) low.push(th + " " + k + " " + r[k]); worst[k] = Math.min(worst[k] || 99, r[k]); });
  }
  check("contrast in all 20 themes (getComputedStyle, a gradient's worst stop): Hall of Fame, its subtitle, Help's title, intro, headings, text, bold and links all 4.5:1+ (lowest: " + Object.keys(worst).map((k) => k + " " + worst[k]).join(", ") + ")", !low.length && Object.keys(worst).length === 8, low);
  // 🎮 the clicker's line in words
  const clicker = await page.evaluate(() => document.getElementById("voice-clicker-status").textContent);
  check("🎤 Voice Control's clicker line in words, not the raw key voice.clickerNone", /Bluetooth/.test(clicker) && !/voice\./.test(clicker), clicker);
  await page.close();

  // ---- 🏆 one "who won tonight" rule ----
  // Tony's night: a double elimination won by Deb; Big Ed won the most racks, 9-2
  const DAY = "2026-11-12";
  const tonyRacks = [];
  let minute = 0;
  const hm = () => { const t = 19 * 60 + minute++ * 3; return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"); };
  [["Big Ed", "Al", 5], ["Al", "Big Ed", 1], ["Big Ed", "Cy", 4], ["Cy", "Big Ed", 1], ["Deb", "Cy", 3], ["Cy", "Deb", 1], ["Deb", "Al", 3], ["Al", "Deb", 2]].forEach(([w, l, n]) => { for (let i = 0; i < n; i++) tonyRacks.push([w, l, hm()]); });
  const tournament = [{ ts: new Date(DAY + "T21:30:00").toISOString(), tournamentId: "t1", championNames: ["Deb"], format: "double", players: ["Deb", "Big Ed", "Al", "Cy"], entrantMembers: {}, gameType: "9ball", target: 1, raceTo: 3, matches: [], placings: [] }];
  const nightItems = (logs, extra) => Object.assign({
    "poolMasterCounter.playerStats.v1": logs,
    "poolMasterCounter.state.v2": { players: Object.keys(logs).map((n, i) => ({ id: "p" + i, name: n, playing: i < 2, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0, currentGame: { gameType: "9ball", target: 1, unit: "rack", mode: "individual" }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 } }
  }, SEEN, extra || {});
  const night = async (items) => {
    const p = await open(["en-US"], items, "", { width: 1180, height: 820 }, { date: DAY + "T22:15:00" });
    await p.click("#btn-quick-settings"); await p.click("#btn-board-menu"); await sleep(250);
    await p.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((b) => b.dataset.menuKey === "menu.endNight").click());
    await sleep(600);
    const sheet = await p.evaluate(() => ({ lines: [...document.getElementById("end-night-body").children].map((e) => e.className + "|" + e.textContent), rows: [...document.querySelectorAll("#end-night-body .end-night-table tr")].map((tr) => tr.children[0].textContent) }));
    await shot(p, "endnight_" + (items["poolMasterCounter.tournamentResults.v1"] ? "tournament" : "afternoon"));
    await p.click("#btn-end-night-share");
    await sleep(900);
    const share = await p.evaluate(() => (window.__shares[0] || {}).text || "");
    await p.click("#btn-end-night-done");
    await p.evaluate(() => { document.getElementById("app").classList.remove("focus-mode"); });
    await p.evaluate(() => document.getElementById("btn-toggle-day-notes-panel").click());
    await sleep(500);
    const panel = await p.evaluate(() => ({ shown: !document.getElementById("day-report-winner").classList.contains("hidden"), text: document.getElementById("day-report-winner").textContent }));
    await p.evaluate(() => document.getElementById("btn-day-report-copy").click());
    await sleep(300);
    const copied = await p.evaluate(() => window.__copied[0] || "");
    await p.evaluate(() => document.getElementById("btn-day-report-colorful").click());
    await sleep(800);
    const colorful = await p.evaluate(async () => { const u = window.__opened[0]; if (!u) return ""; const html = await (await fetch(u)).text(); const d = new DOMParser().parseFromString(html, "text/html"); return d.body ? d.body.innerText || d.body.textContent : html; });
    await p.close();
    return { sheet, share, panel, copied, colorful };
  };
  const tony = await night(nightItems(nightLogs(DAY, tonyRacks), { "poolMasterCounter.tournamentResults.v1": tournament }));
  const deb = /Winner of the night: Deb - champion of the Double Elimination tournament \(4 players\)/;
  const firstLines = (t) => t.split("\n").filter((l) => l.trim()).slice(0, 5).join(" / ");
  check("🏆 Tony's night (Deb won the tournament, Big Ed most wins 9-2), 🌙 End night: \"Winner of the night: Deb - champion of the Double Elimination tournament\" first, then \"🏅 Most wins: Big Ed (9–2)\", the rule said; standings Big Ed, Deb…",
    deb.test(tony.sheet.lines.find((l) => /end-night-winner/.test(l)) || "") && tony.sheet.lines.some((l) => /end-night-most-wins\|🏅 Most wins: Big Ed \(9–2\)/.test(l)) &&
    tony.sheet.lines.findIndex((l) => /Winner of the night/.test(l)) < tony.sheet.lines.findIndex((l) => /Most wins/.test(l)) && tony.sheet.lines.some((l) => /end-night-rule\|Who wins the night: tonight's tournament champion/.test(l)) &&
    tony.sheet.rows.slice(0, 2).join() === "Big Ed,Deb" && !tony.sheet.lines.some((l) => /MVP/.test(l)), tony.sheet);
  check("...the End night share leads with Deb, then Big Ed's most wins", deb.test(firstLines(tony.share)) && /Most wins: Big Ed/.test(firstLines(tony.share)), firstLines(tony.share));
  check("...the Day Report's panel: Deb, Big Ed's most wins and the rule; 📋 Copy Report leads with Deb too", tony.panel.shown && deb.test(tony.panel.text) && /Most wins: Big Ed/.test(tony.panel.text) && /Who wins the night/.test(tony.panel.text) && deb.test(firstLines(tony.copied)), { panel: tony.panel, copied: firstLines(tony.copied) });
  check("...the 🎨 colourful report: Deb named winner, above Big Ed's most wins", deb.test(tony.colorful) && tony.colorful.indexOf("Winner of the night") < tony.colorful.indexOf("Most wins: Big Ed"), tony.colorful.slice(0, 600));
  // Gérard's afternoon: Gérard 5-3, Marcel 5-2 - Marcel, everywhere, first everywhere
  const gerardRacks = [];
  minute = 0;
  [["Gérard", "Roger", 5], ["Roger", "Gérard", 1], ["Marcel", "Gérard", 2], ["Marcel", "Roger", 3], ["Roger", "Marcel", 2]].forEach(([w, l, n]) => { for (let i = 0; i < n; i++) gerardRacks.push([w, l, hm()]); });
  const gerard = await night(nightItems(nightLogs(DAY, gerardRacks)));
  const marcel = /Winner of the night: Marcel - the most wins \(5–2\)/;
  check("🏆 Gérard's afternoon (Gérard 5-3, Marcel 5-2): End night - \"Winner of the night: Marcel - the most wins (5–2)\", no separate MVP, standings Marcel, Gérard, Roger",
    gerard.sheet.lines.some((l) => marcel.test(l)) && !gerard.sheet.lines.some((l) => /Most wins:|MVP/.test(l)) && gerard.sheet.rows.join() === "Marcel,Gérard,Roger", gerard.sheet);
  const tableOrder = (t) => (t.match(/\| (Marcel|Gérard|Roger) +\|/g) || []).map((s) => s.replace(/[| ]/g, "")).join();
  check("...the share, 📋 Copy (its table Marcel, Gérard, Roger) and the colourful report (🥇 Marcel) agree", marcel.test(gerard.share) && marcel.test(firstLines(gerard.copied)) && tableOrder(gerard.copied) === "Marcel,Gérard,Roger" && marcel.test(gerard.colorful) && /🥇\s*Marcel/.test(gerard.colorful),
    { share: firstLines(gerard.share), copied: gerard.copied.slice(0, 700), colorful: gerard.colorful.slice(0, 500) });

  check("no translation key missing at load (" + missing.length + ")", !missing.length, missing.slice(0, 5));
  check("no page errors", !errors.length, errors.slice(0, 5));
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack)); process.exit(1); });
