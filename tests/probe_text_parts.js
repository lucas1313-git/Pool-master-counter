// 💬 A text written on the 📇 Contact sheet and sent in parts (2026-12-15, the owner: "I need to see the whole number in
// the input also I need to be able to send the sms in parts, never more than 9 phones, so if there are 12 people, send
// 2 sms to 6 person. I would also like to be able to write the sms text in the contact sheet"), js/app.js sendTextTo,
// js/lib/address-book.js inParts - an iPad, twelve players with a number:
// - every phone box shows its whole number ("+1 (514) 555-1210"), at 1180 and 820 wide;
// - "💬 The text's message" on the sheet: typed, kept after a reload;
// - everyone selected, 💬 Text Selected: "💬 12 people: 2 texts" - Text 1 of 2 · 6 people, Text 2 of 2 · 6 people, each
//   with its names; a part tapped opens Messages with its six numbers and the message, and is marked ✓;
// - three people's 💬 Gets texts unticked: nine left - one text, straight to Messages, the message in it;
// - no page errors.
// Its own file server on 5243.   usage: node tests/probe_text_parts.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5243, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NAMES = ["Ann", "Bob", "Cyd", "Dee", "Eli", "Fay", "Gus", "Hal", "Ivy", "Jon", "Kim", "Luc"];
const num = (i) => "51455512" + String(10 + i);
const MESSAGE = "Pool tonight at 8 - who's in? 🎱";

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
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setBypassServiceWorker(true);
    await page.setViewport({ width: 1180, height: 900 });
    await page.setUserAgent("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, "languages", { get: () => ["en-CA", "en"] });
      Object.defineProperty(navigator, "language", { get: () => "en-CA" });
    });
    const navs = [];
    const cdp = await page.target().createCDPSession();
    await cdp.send("Page.enable");
    cdp.on("Page.frameRequestedNavigation", (e) => navs.push(e.url));
    await page.goto(BASE + "manifest.json");
    await page.evaluate((names) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({
        players: names.map((n) => ({ id: n.toLowerCase(), name: n, playing: false, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
        currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
      }));
      const c = {};
      names.forEach((n, i) => { c[n] = { phone: "+1 (514) 555-12" + String(10 + i) }; });
      localStorage.setItem("poolMasterCounter.contacts.v1", JSON.stringify(c));
      ["onboardingSeen", "boardTipsSeen", "migratedFromRepo"].forEach((k) => localStorage.setItem("poolMasterCounter." + k + ".v1", "1"));
      localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
    }, NAMES);
    // (the browser takes one such link per page load from a test: the page again before each)
    const openSheet = async () => {
      await page.goto("about:blank");
      await page.goto(BASE + "index.html#contact-sheet", { waitUntil: "networkidle2" });
      await sleep(1500);
      await page.evaluate(() => { const m = document.getElementById("contact-sheet-more"); if (m) m.open = true; });
      await sleep(200);
    };
    const selectAllAndText = async () => {
      await page.evaluate(() => { const m = document.getElementById("contact-sheet-more"); if (m) m.open = true; });
      await page.click("#btn-contact-sheet-select-all");
      await sleep(200);
      navs.length = 0;
      await page.click("#btn-contact-sheet-sms");
      await sleep(500);
    };
    // (the browser reports the link with its apostrophe as %27: read as the app wrote it)
    const lastSms = () => (navs.filter((u) => u.startsWith("sms:")).pop() || "").replace(/%27/g, "'");
    const partsSheet = () => page.evaluate(() => {
      const c = document.querySelector(".sms-parts-overlay .confirm-modal-card");
      return c ? { title: c.querySelector("h3").textContent, message: (c.querySelector(".sms-parts-message") || {}).textContent || "", parts: [...c.querySelectorAll(".sms-part-btn")].map((b) => b.querySelector(".sms-part-title").textContent + " | " + b.querySelector(".sms-part-names").textContent) } : null;
    });

    // ---- the whole number in its box ----
    await openSheet();
    const fits = async () => page.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row input[type=tel]")].map((t) => ({ v: t.value, box: t.clientWidth, text: t.scrollWidth })).filter((t) => t.text > t.box));
    let cut = await fits();
    check("every phone box shows its whole number (“+1 (514) 555-1210”…) at 1180 wide", cut.length === 0 && (await page.$$eval("#contact-sheet-list input[type=tel]", (l) => l.length)) === 12, cut);
    await page.setViewport({ width: 820, height: 1180 });
    await sleep(400);
    cut = await fits();
    check("...and at 820 wide (an iPad upright), the page not scrolling sideways", cut.length === 0 && !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), cut);
    await page.setViewport({ width: 1180, height: 900 });
    await sleep(300);

    // ---- the message, written on the sheet ----
    const boxThere = await page.evaluate(() => { const t = document.getElementById("contact-sheet-sms-text"); return !!t && t.getClientRects().length > 0 && t.closest("label").textContent.includes("The text's message"); });
    await page.type("#contact-sheet-sms-text", MESSAGE);
    await openSheet();
    check("“💬 The text's message” on the 📇 Contact sheet: typed, still there after a reload", boxThere && (await page.$eval("#contact-sheet-sms-text", (t) => t.value)) === MESSAGE);

    // ---- twelve people: two texts of six ----
    await selectAllAndText();
    let sheet = await partsSheet();
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, "text_parts.png") }); }
    check("everyone selected, 💬 Text Selected: “💬 12 people: 2 texts” - the message shown, Text 1 of 2 · 6 people (Ann … Fay), Text 2 of 2 · 6 people (Gus … Luc) - nothing sent yet",
      !!sheet && sheet.title === "💬 12 people: 2 texts" && sheet.message === MESSAGE && sheet.parts.join(" / ") === "Text 1 of 2 · 6 people | Ann, Bob, Cyd, Dee, Eli, Fay / Text 2 of 2 · 6 people | Gus, Hal, Ivy, Jon, Kim, Luc" && lastSms() === "", { sheet, navs });
    await page.evaluate(() => document.querySelectorAll(".sms-parts-overlay .sms-part-btn")[0].click());
    await sleep(500);
    const first = lastSms();
    sheet = await partsSheet();
    check("Text 1 of 2 tapped: Messages opens with its six numbers - no +1 - and the message; the part marked ✓, the other still to send",
      first === "sms://open?addresses=" + [0, 1, 2, 3, 4, 5].map(num).join(",") + "&body=" + encodeURIComponent(MESSAGE) && /^✓ Text 1 of 2/.test(sheet.parts[0]) && /^Text 2 of 2/.test(sheet.parts[1]), { first, sheet });
    await openSheet();
    await selectAllAndText();
    await page.evaluate(() => document.querySelectorAll(".sms-parts-overlay .sms-part-btn")[1].click());
    await sleep(500);
    const second = lastSms();
    check("Text 2 of 2: the other six, the same message", second === "sms://open?addresses=" + [6, 7, 8, 9, 10, 11].map(num).join(",") + "&body=" + encodeURIComponent(MESSAGE), second);

    // ---- nine people: one text, straight to Messages ----
    await openSheet();
    await page.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].filter((li) => ["Jon", "Kim", "Luc"].includes(li.dataset.name)).forEach((li) => li.querySelector(".contact-sheet-texts input").click()));
    await sleep(200);
    await selectAllAndText();
    const nine = lastSms();
    check("three people's 💬 Gets texts unticked - nine left: one text, straight to Messages with the message, no parts", nine === "sms://open?addresses=" + [0, 1, 2, 3, 4, 5, 6, 7, 8].map(num).join(",") + "&body=" + encodeURIComponent(MESSAGE) && !(await partsSheet()), { nine });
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
