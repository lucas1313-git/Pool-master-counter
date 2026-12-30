// 🖱️ A 📇 Contact sheet row's menu (2026-12-30 - js/app.js contactRowContextMenu on js/context-menu.js; the owner: "if
// we use right click and 2 finger, it should open a menu like all the apps do never do an action directly"). Contacts
// Luc { email, phone }, Bob { phone }, Ana {}; 🧩 Full, English, a laptop:
// - a right click on Luc's row surface: 📊 his page, 💬 Text Luc, ✉️ Email Luc, 📋 the email, 📋 the phone, 🔔 the
//   report (☐), 💬 gets texts (✓ - ticked by default with a phone), ✅ Select Luc, 🪦 Remove Luc last in red; no 🔀
//   (nothing ticked), no 🏛 (not in a Club); opening it changed nothing;
// - Ana's row: no 💬 / ✉️ / 📋 (and no 🔔, 💬 box - nothing to send by);
// - a right click in Luc's email box: no menu of ours (the browser's); on his ✅ box: the row's menu;
// - ✅ Select Luc from the menu: his box ticked, "1 selected"; then "Unselect Luc";
// - 🔔 from the menu: his row's report box ticked, saved (reportOptIn); 💬 from the menu: unticked (textsOff) and the
//   row drawn again with its box unticked; 📋: the email on the clipboard, "Line copied.";
// - Bob ticked: Luc's menu has "Merge with Bob…" - picked: the merge prompt with both names;
// - 🪦 Remove Luc: asked first (the confirm box), Cancel - still there;
// - the row's own 🔔 box still works (the hoisted setReportFor): ticked → saved, unticked → saved;
// - a phone: a two-finger tap on Luc's "Name" label opens the menu; one on his phone box doesn't; no page errors.
// Its own file server on 4368.   usage: node tests/probe_context_menu_contacts.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4368, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CONTACTS = "poolMasterCounter.contacts.v1";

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
    const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    const LAPTOP = { width: 1280, height: 900 };
    async function device(viewport) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push("console: " + m.text()); });
      page.on("dialog", (d) => d.dismiss());
      await page.setBypassServiceWorker(true);
      await page.setViewport(viewport);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((CONTACTS) => {
        localStorage.clear();
        localStorage.setItem(CONTACTS, JSON.stringify({ Luc: { email: "luc@example.com", phone: "+1 514 555 0123" }, Bob: { email: "", phone: "+1 514 555 0199" }, Ana: { email: "", phone: "" } }));
        localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.boardTipsSeen.v1", "1");
        localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
        localStorage.setItem("poolMasterCounter.features.v1", JSON.stringify({ preset: "full", off: [] }));
      }, CONTACTS);
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(900);
      // (📋 what's copied, kept to read back)
      await page.evaluate(() => { window.__copied = null; try { Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } }); } catch (e) {} });
      await page.evaluate(() => document.getElementById("btn-open-contact-sheet").click());
      await sleep(700);
      return page;
    }
    const row = (who) => '#contact-sheet-list li.contact-sheet-row[data-name="' + who + '"]';
    const menu = (page) => page.evaluate(() => {
      const m = document.getElementById("pmc-context-menu");
      if (!m || !m.getClientRects().length) return null;
      const t = m.querySelector(".pmc-ctx-title");
      return { title: t ? t.textContent.trim() : "", ids: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.id), words: [...m.querySelectorAll(".pmc-ctx-item")].map((b) => b.textContent.replace(/\s+/g, " ").trim()), checked: [...m.querySelectorAll(".pmc-ctx-item[aria-checked]")].map((b) => b.id + ":" + b.getAttribute("aria-checked")), danger: [...m.querySelectorAll(".pmc-ctx-item.is-danger")].map((b) => b.id) };
    });
    // (a spot on the row itself - its padding, under nothing else)
    const surface = (page, who) => page.evaluate((sel) => { const li = document.querySelector(sel); li.scrollIntoView({ block: "center" }); const r = li.getBoundingClientRect(); return { x: r.left + 4, y: r.top + 4, hit: document.elementFromPoint(r.left + 4, r.top + 4) === li }; }, row(who));
    const spotOf = (page, sel) => page.evaluate((sel) => { const el = document.querySelector(sel); el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + Math.min(8, r.width / 2), y: r.top + r.height / 2 }; }, sel);
    const rightClick = async (page, at) => { await page.mouse.click(at.x, at.y, { button: "right" }); await sleep(300); };
    const close = async (page) => { await page.keyboard.press("Escape"); await sleep(550); };
    const pick = async (page, id) => { await page.click("#" + id); await sleep(500); };
    const contacts = (page) => page.evaluate((C) => JSON.parse(localStorage.getItem(C) || "{}"), CONTACTS);
    const LUC = ["ctx-cs-player-page", "ctx-cs-text", "ctx-cs-email", "ctx-cs-copy-email", "ctx-cs-copy-phone", "ctx-cs-report", "ctx-cs-texts", "ctx-cs-select", "ctx-cs-remove"];

    const lap = await device(LAPTOP);
    const where = await surface(lap, "Luc");
    check("📇 the sheet: Luc's row, its surface under the pointer", where.hit, where);
    const before = JSON.stringify(await contacts(lap));
    await rightClick(lap, where);
    let m = await menu(lap);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await lap.screenshot({ path: path.join(OUT, "contact_row_menu.png") }); }
    check("a right click on Luc's row: 📊 💬 ✉️ 📋 📋 🔔 💬 ✅ … 🪦 - no 🔀 (nothing ticked), no 🏛 (no Club)", !!m && m.title === "Luc" && m.ids.join() === LUC.join(), m);
    check("...the words: “Text Luc”, “Email Luc”, “Copy the email”, “Copy the phone number”, “Select Luc”, “Remove Luc” (red, last)", !!m && m.words[1] === "💬Text Luc" && m.words[2] === "✉️Email Luc" && /Copy the email$/.test(m.words[3]) && /Copy the phone number$/.test(m.words[4]) && /Select Luc$/.test(m.words[7]) && /Remove Luc$/.test(m.words[8]) && m.danger.join() === "ctx-cs-remove", m && m.words);
    check("...🔔 the report ☐ and 💬 gets texts ✓, as their boxes are", !!m && m.checked.join() === "ctx-cs-report:false,ctx-cs-texts:true", m && m.checked);
    check("...opening it changed nothing", JSON.stringify(await contacts(lap)) === before);
    await close(lap);
    await rightClick(lap, await surface(lap, "Ana"));
    m = await menu(lap);
    check("Ana's row (no email, no phone): no 💬 / ✉️ / 📋 - nor 🔔 / 💬 boxes: 📊, ✅, 🪦", !!m && m.ids.join() === "ctx-cs-player-page,ctx-cs-select,ctx-cs-remove", m && m.ids);
    await close(lap);
    // the email box: the browser's own menu
    await lap.evaluate(() => { window.__cm = null; window.addEventListener("contextmenu", (e) => { window.__cm = e.defaultPrevented; }, { once: true }); });
    await rightClick(lap, await spotOf(lap, row("Luc") + ' input[type="email"]'));
    check("a right click in Luc's email box: no menu of ours (the browser's, not prevented)", !(await menu(lap)) && !(await lap.evaluate(() => document.querySelector(".pmc-context-menu, #pmc-context-menu:not([hidden])") && document.getElementById("pmc-context-menu") && document.getElementById("pmc-context-menu").getClientRects().length)) && (await lap.evaluate(() => window.__cm)) === false, await lap.evaluate(() => window.__cm));
    await close(lap);
    await rightClick(lap, await spotOf(lap, row("Luc") + " > input[type=checkbox]"));
    m = await menu(lap);
    check("...on his ✅ box: the row's menu", !!m && m.title === "Luc", m);
    // ✅ from the menu
    await pick(lap, "ctx-cs-select");
    const ticked = await lap.evaluate((sel) => ({ box: document.querySelector(sel + " > input[type=checkbox]").checked, summary: document.getElementById("contact-sheet-selected-summary").textContent }), row("Luc"));
    check("✅ Select Luc: his box ticked, the summary says 1 selected", ticked.box && /1/.test(ticked.summary), ticked);
    await sleep(300);
    await rightClick(lap, await surface(lap, "Luc"));
    m = await menu(lap);
    check("...then the menu says “Unselect Luc”", !!m && /Unselect Luc$/.test(m.words[m.ids.indexOf("ctx-cs-select")]), m && m.words);
    await pick(lap, "ctx-cs-select");
    // 🔔 from the menu
    await rightClick(lap, await surface(lap, "Luc"));
    await pick(lap, "ctx-cs-report");
    let c = await contacts(lap);
    const reportBox = await lap.evaluate((sel) => document.querySelector(sel + " .contact-sheet-report-check").checked, row("Luc"));
    check("🔔 from the menu: Luc gets the report - saved (reportOptIn, by email) and his row's box ticked", c.Luc.reportOptIn === true && c.Luc.notifyMethod === "email" && reportBox, { c: c.Luc, reportBox });
    // 💬 from the menu
    await rightClick(lap, await surface(lap, "Luc"));
    await pick(lap, "ctx-cs-texts");
    c = await contacts(lap);
    const textsBox = await lap.evaluate((sel) => document.querySelector(sel + " .contact-sheet-texts input").checked, row("Luc"));
    check("💬 from the menu: no more texts for Luc - saved (textsOff), the row drawn again with its box unticked", c.Luc.textsOff === true && textsBox === false, { c: c.Luc, textsBox });
    await rightClick(lap, await surface(lap, "Luc"));
    m = await menu(lap);
    check("...and now no 💬 Text Luc in his menu (he doesn't get texts)", !!m && m.ids.indexOf("ctx-cs-text") === -1 && m.checked.indexOf("ctx-cs-texts:false") !== -1, m);
    await pick(lap, "ctx-cs-copy-email");
    const toast = await lap.evaluate(() => { const t = document.getElementById("page-toast"); return t && !t.classList.contains("hidden") ? t.textContent : ""; });
    check("📋 Copy the email: luc@example.com on the clipboard, “Line copied.”", (await lap.evaluate(() => window.__copied)) === "luc@example.com" && /Line copied\./.test(toast), { copied: await lap.evaluate(() => window.__copied), toast });
    // 🔀
    await lap.evaluate((sel) => document.querySelector(sel + " > input[type=checkbox]").click(), row("Bob"));
    await sleep(300);
    await rightClick(lap, await surface(lap, "Luc"));
    m = await menu(lap);
    check("Bob ticked: Luc's menu has “Merge with Bob…”", !!m && m.ids.indexOf("ctx-cs-merge") !== -1 && /Merge with Bob…$/.test(m.words[m.ids.indexOf("ctx-cs-merge")]), m && m.words);
    await pick(lap, "ctx-cs-merge");
    const prompt = await lap.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o.classList.contains("hidden") ? null : document.getElementById("confirm-modal-message").textContent; });
    check("...picked: the merge prompt, with both names", !!prompt && /Luc/.test(prompt) && /Bob/.test(prompt), prompt);
    if (prompt) { await lap.click("#btn-confirm-modal-cancel"); await sleep(400); }
    // 🪦
    await rightClick(lap, await surface(lap, "Luc"));
    await pick(lap, "ctx-cs-remove");
    const ask = await lap.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o.classList.contains("hidden") ? null : document.getElementById("confirm-modal-message").textContent; });
    if (ask) { await lap.click("#btn-confirm-modal-cancel"); await sleep(400); }
    check("🪦 Remove Luc: asked first (the confirm box) - Cancel: still on the sheet", !!ask && /Luc/.test(ask) && (await lap.evaluate((sel) => !!document.querySelector(sel), row("Luc"))), ask);
    // the row's own 🔔 box (setReportFor, hoisted)
    await lap.evaluate((sel) => document.querySelector(sel + " .contact-sheet-report-check").click(), row("Luc"));
    await sleep(400);
    c = await contacts(lap);
    check("the row's own 🔔 box still works: unticked - saved (reportOptIn false)", c.Luc.reportOptIn === false, c.Luc);
    await lap.evaluate((sel) => document.querySelector(sel + " .contact-sheet-report-check").click(), row("Luc"));
    await sleep(400);
    c = await contacts(lap);
    check("...ticked again - saved", c.Luc.reportOptIn === true, c.Luc);
    await lap.evaluate((sel) => document.querySelector(sel + " .contact-sheet-texts input").click(), row("Luc"));
    await sleep(300);
    check("...and its 💬 box (setTextsFor): ticked - saved (textsOff false)", (await contacts(lap)).Luc.textsOff === false);
    // the keyboard
    await lap.mouse.move(4, 4);
    await lap.focus(row("Luc") + " > input[type=checkbox]");
    await lap.keyboard.down("Shift"); await lap.keyboard.press("F10"); await lap.keyboard.up("Shift");
    await sleep(300);
    m = await menu(lap);
    check("Shift+F10 on Luc's ✅ box: his menu, focus on its first item", !!m && m.title === "Luc" && (await lap.evaluate(() => document.activeElement && document.activeElement.id)) === "ctx-cs-player-page", m);
    await close(lap);

    // ---- a phone ----
    const ph = await device(PHONE);
    const cdp = await ph.target().createCDPSession();
    const tap2 = async (at) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: Math.round(at.x), y: Math.round(at.y), id: 1 }, { x: Math.round(at.x + 4), y: Math.round(at.y), id: 2 }] });
      await sleep(80);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(400);
    };
    const nameLabel = await ph.evaluate((sel) => { const span = [...document.querySelectorAll(sel + " label > span")].find((s) => s.textContent.trim() === "Name"); span.scrollIntoView({ block: "center" }); const r = span.getBoundingClientRect(); return { x: r.left + Math.min(10, r.width / 3), y: r.top + r.height / 2 }; }, row("Luc"));
    await tap2(nameLabel);
    m = await menu(ph);
    if (OUT) await ph.screenshot({ path: path.join(OUT, "contact_row_menu_phone.png") });
    check("a phone: a two-finger tap on Luc's “Name” label opens his menu", !!m && m.title === "Luc", m);
    await ph.evaluate(() => { const m = document.getElementById("pmc-context-menu"); if (m) document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await ph.keyboard.press("Escape");
    await sleep(600);
    await tap2(await spotOf(ph, row("Luc") + ' input[type="tel"]'));
    check("...a two-finger tap on his phone box: no menu", !(await menu(ph)));

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " failed" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
