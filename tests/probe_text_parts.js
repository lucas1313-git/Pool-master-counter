// 💬 A text written on the 📇 Contact sheet and sent in parts (2026-12-15, the owner: "I need to see the whole number in
// the input also I need to be able to send the sms in parts, never more than 9 phones, so if there are 12 people, send
// 2 sms to 6 person. I would also like to be able to write the sms text in the contact sheet"), js/app.js sendTextTo,
// js/lib/address-book.js inParts - an iPad, twelve players with a number:
// - every phone box shows its whole number ("+1 (514) 555-1210"), at 1180 and 820 wide;
// - "💬 The text's message" on the sheet: typed, kept after a reload;
// - everyone selected, 💬 Text Selected: "💬 12 people: 2 texts" - Text 1 of 2 · 6 people, Text 2 of 2 · 6 people, each
//   with its names; a part tapped opens Messages with its six numbers and the message, and is marked ✓;
// - three people's 💬 Gets texts unticked: nine left - one text, straight to Messages, the message in it;
// - "Send separately: one text to each person, not a group text" (2026-12-16, "the option to send the sms separately"):
//   ticked, kept after a reload; 💬 Text Selected then lists a button per person, each opening Messages with that
//   number alone and the message, marked ✓ once opened; unticked: the group text as before;
// - a row with FargoRate on (2026-12-16, "what are these buttons not aligned", "They should be in one line"): at 1000
//   wide and more everything on ONE line and level - the boxes, 🔔 report, 💬 Gets texts, FargoRate's 🔎 Search (linked:
//   ✅ rating 📈 ✕), the row's tick and 🗑; "or enter Fargo ID" in the search sheet; an iPad upright wraps, nothing cut;
// - signed in, the account's phone one of the sheet's: that row is left out of a text to several, and named ("my name
//   got removed from the conversation and I couldn't send the sms");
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
    // ---- one text per person (2026-12-16, the owner: "i also need the option to send the sms separately") ----
    await openSheet();
    const sepRow = await page.evaluate(() => { const b = document.getElementById("contact-sheet-sms-separate"); return { shown: b.getClientRects().length > 0, checked: b.checked, words: b.closest("label").textContent.trim(), inWrite: !!b.closest("#contact-sheet-write") }; });
    check("“Send separately: one text to each person, not a group text” with the writing tools at the top - off until ticked", sepRow.shown && !sepRow.checked && sepRow.inWrite && /^Send separately: one text to each person/.test(sepRow.words), sepRow);
    await page.click("#contact-sheet-sms-separate");
    await openSheet();
    check("...ticked: kept after a reload", await page.$eval("#contact-sheet-sms-separate", (b) => b.checked));
    await selectAllAndText();
    sheet = await partsSheet();
    if (OUT) await page.screenshot({ path: path.join(OUT, "text_separate.png") });
    check("everyone selected (nine get texts): “💬 9 people: one text each” - a button per person, the name and the number it goes to, nothing sent yet",
      !!sheet && sheet.title === "💬 9 people: one text each" && sheet.parts.length === 9 && sheet.parts[0] === "Ann | " + num(0) && sheet.parts[8] === "Ivy | " + num(8) && lastSms() === "", { sheet, navs });
    await page.evaluate(() => document.querySelectorAll(".sms-parts-overlay .sms-part-btn")[1].click());
    await sleep(500);
    const one = lastSms();
    sheet = await partsSheet();
    check("Bob tapped: Messages opens with his number alone and the message (“" + one + "”); he's marked ✓, the others still to send",
      one === "sms:" + num(1) + "&body=" + encodeURIComponent(MESSAGE) && sheet.parts[1] === "✓ Bob | " + num(1) && sheet.parts[0] === "Ann | " + num(0), { one, parts: sheet.parts });
    await openSheet();
    await page.click("#contact-sheet-sms-separate");
    await selectAllAndText();
    const together = lastSms();
    check("...unticked again: one group text to the nine, as before", together === "sms://open?addresses=" + [0, 1, 2, 3, 4, 5, 6, 7, 8].map(num).join(",") + "&body=" + encodeURIComponent(MESSAGE) && !(await partsSheet()), together);
    // ---- a row with FargoRate on: one line, everything level (2026-12-16, the owner, of such a row: "The UI is ugly, what
    // are these buttons not aligned", then "They should be in one line") ----
    await page.evaluate(() => {
      localStorage.setItem("poolMasterCounter.fargoEnabled.v1", "1");
      const c = JSON.parse(localStorage.getItem("poolMasterCounter.contacts.v1"));
      Object.assign(c.Bob, { fargoId: "1000012345", fargoName: "Bob B", fargoRating: 512, fargoFetchedAt: Date.now() });
      localStorage.setItem("poolMasterCounter.contacts.v1", JSON.stringify(c));
    });
    const rowOf = (name) => page.evaluate((name) => {
      const li = [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].find((x) => x.dataset.name === name);
      const mid = (e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); };
      const tel = li.querySelector("input[type=tel]"), fargo = li.querySelector(".contact-sheet-fargo-controls");
      const kids = [...li.querySelector(".contact-sheet-fields").children].map((k) => Math.round(k.getBoundingClientRect().top));
      return { tel: mid(tel), name: mid(li.querySelector(".contact-sheet-fields input[type=text]")), report: mid(li.querySelector(".contact-sheet-report-btn")), texts: mid(li.querySelector(".contact-sheet-texts input")),
        fargo: mid(fargo), fargoWords: fargo.textContent.trim(), tick: mid(li.querySelector(":scope > input[type=checkbox]")), bin: mid(li.querySelector(".contact-sheet-remove-btn")),
        lines: Math.max(...kids) - Math.min(...kids) < 36 ? 1 : 2, height: Math.round(li.getBoundingClientRect().height), whole: tel.scrollWidth <= tel.clientWidth,
        sideways: document.documentElement.scrollWidth > innerWidth };
    }, name);
    const near = (a, b) => Math.abs(a - b) <= 6;
    for (const [w, h] of [[1180, 900], [1080, 810], [1000, 760]]) {
      await page.setViewport({ width: w, height: h });
      await openSheet();
      const row = await rowOf("Ann");
      check("a row with FargoRate on, " + w + " wide: ONE line - name, nickname, email, the whole phone number, 🔔 report, 💬 Gets texts and FargoRate's “" + row.fargoWords + "” level with one another, the row's tick and 🗑 too",
        row.lines === 1 && row.height < 110 && row.whole && !row.sideways && [row.name, row.report, row.texts, row.fargo, row.tick, row.bin].every((y) => near(y, row.tel)) && row.fargoWords === "🔎 Search", row);
    }
    const linked = await rowOf("Bob");
    check("...a player linked to FargoRate: “✅ 512”, 📈 and ✕ in its place, still one line", linked.lines === 1 && near(linked.fargo, linked.tel) && /^✅ 512\s*📈\s*✕$/.test(linked.fargoWords), linked);
    if (OUT) await (await page.$("#contact-sheet-list > li.contact-sheet-row")).screenshot({ path: path.join(OUT, "contact_row.png") });
    await page.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].find((x) => x.dataset.name === "Ann").querySelector(".contact-sheet-fargo-find").click());
    await sleep(400);
    const fargoSheet = await page.evaluate(() => { const o = document.getElementById("fargo-search-overlay"); return { open: !o.classList.contains("hidden"), idLink: (document.getElementById("btn-fargo-enter-id") || {}).textContent, name: document.getElementById("fargo-search-input").value }; });
    check("🔎 Search opens “Find a Player on FargoRate” with her name in it, “or enter Fargo ID” there now", fargoSheet.open && fargoSheet.idLink === "or enter Fargo ID" && fargoSheet.name === "Ann", fargoSheet);
    await page.click("#btn-fargo-search-close");
    await page.setViewport({ width: 820, height: 1180 });
    await openSheet();
    const upright = await rowOf("Ann");
    check("an iPad upright (820): the boxes wrap onto a second line - no sideways scroll, the whole number showing, 🔔 report and 💬 Gets texts level with each other", !upright.sideways && upright.whole && upright.lines >= 2 && near(upright.report, upright.texts), upright);
    // ---- signed in: my own number out of a group text (2026-12-16, the owner: "in my tablet ... my name got removed from
    // the conversation and I couldn't send the sms") - the account's phone is Ann's on the sheet, with its +1 ----
    await page.setViewport({ width: 1180, height: 900 });
    await page.setRequestInterception(true);
    page.on("request", (r) => {
      const u = r.url();
      if (/\/api\/account\/config$/.test(u)) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ minPasswordLength: 10 }) });
      if (/\/api\/account\/me$/.test(u)) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ user: { id: "u1", email: "me@example.com", name: "Ann", phone: "+15145551210", emailVerified: true } }) });
      if (/\/api\/account\//.test(u)) return r.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ spaces: [], requests: [], inviteRequests: [] }) });
      r.continue();
    });
    await openSheet();
    await sleep(800);
    await selectAllAndText();
    const withoutMe = lastSms();
    const meToast = await page.evaluate(() => document.getElementById("page-toast").textContent);
    check("signed in (the account's phone is Ann's): everyone selected - the group text goes to the eight others, “Your own number is left out of the group (Ann).”",
      withoutMe === "sms://open?addresses=" + [1, 2, 3, 4, 5, 6, 7, 8].map(num).join(",") + "&body=" + encodeURIComponent(MESSAGE) && /Your own number is left out of the group \(Ann\)\./.test(meToast), { withoutMe, meToast });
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
