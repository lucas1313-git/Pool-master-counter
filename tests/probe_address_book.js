// 📒 The address book (2026-12-15, the owner: "When I try to sms people, the system adds the country code to the phone
// numbers, this breaks the connection with my address book. I would also like to match the names in my address book
// with the names I have in the game, if they are not in the address book add them"), js/lib/address-book.js and
// js/app.js textNumberFor / openAddressBookMatch - an iPad in Canada (en-CA), five players on the 📇 Contact sheet:
// - "Texts leave out my country code: Automatic (+1)"; 💬 Text Selected goes to the numbers the way they're dialled at
//   home (+1 (514) 555-1234 → 5145551234), France's number keeping its +33; "Keep numbers as saved" sends them as saved;
// - 📒 Match with my address book: a contacts file (.vcf) read - Ann found by her number and Bob by his name (ticked),
//   Luc a guess to confirm (the only Luc there, not ticked), Gérard and Zed not in it;
// - "Use the address book's numbers": the matches kept on this device only - the saved contacts untouched - and a
//   text then goes to the address book's own number (its mobile one), digit for digit;
// - "➕ Add these 2 to my address book": one contacts file with Gérard (his name) and Zed (his number without +1);
// - a reload keeps the matches;
// - 💬 Gets texts ("a registered to receive sms checkmark"): a box on every row, ticked for whoever has a number; unticked,
//   that player is left out of 💬 Text Selected and named in the toast; kept after a reload; nobody ticked: no text;
// - a number edited in its box: the cursor stays where the change is made ("I cannot remove the 1, it goes to the end
//   and removes the last number"); 🧹 Take it off the saved numbers: the country code off them all at once, asked first;
// - no page errors.
// Its own file server on 5242.   usage: node tests/probe_address_book.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5242, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const CONTACTS = "poolMasterCounter.contacts.v1", LINKS = "poolMasterCounter.addressBookLinks.v1";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const VCF = [
  "BEGIN:VCARD", "VERSION:3.0", "N:Archer;Ann;;;", "FN:Ann Archer", "TEL;type=HOME;type=VOICE:514-555-1234", "TEL;type=CELL;type=VOICE;type=pref:514 555 9999", "END:VCARD",
  "BEGIN:VCARD", "VERSION:3.0", "N:;Bob;;;", "FN:Bob", "item1.TEL:(438) 555-0002", "item1.X-ABLabel:pool", "END:VCARD",
  "BEGIN:VCARD", "VERSION:3.0", "N:Martin;Luc;;;", "FN:Luc Martin", "TEL;type=CELL:06 12 34 56 78", "EMAIL;type=INTERNET:luc@example.com", "END:VCARD",
  "BEGIN:VCARD", "VERSION:3.0", "N:;;;;", "FN:Dentist", "ORG:Dentist;", "TEL:514 555 0000", "END:VCARD"
].join("\r\n");

(async () => {
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const f = path.join(REPO, p === "/" ? "index.html" : p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-address-book-"));
  const vcfPath = path.join(tmp, "contacts.vcf");
  fs.writeFileSync(vcfPath, VCF);
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setBypassServiceWorker(true);
    await page.setViewport({ width: 1180, height: 900 });
    // an iPad in Canada: its Messages takes several numbers as sms://open?addresses=
    await page.setUserAgent("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
    await page.emulateTimezone("America/Toronto");
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, "languages", { get: () => ["en-CA", "en"] });
      Object.defineProperty(navigator, "language", { get: () => "en-CA" });
      // (the share sheet: the file kept to look at)
      navigator.canShare = () => true;
      navigator.share = (d) => { window.__shared = d.files[0]; return Promise.resolve(); };
    });
    const navs = [];
    const cdp = await page.target().createCDPSession();
    await cdp.send("Page.enable");
    cdp.on("Page.frameRequestedNavigation", (e) => navs.push(e.url));
    await page.goto(BASE + "manifest.json");
    const saved = { Ann: { phone: "+1 (514) 555-1234" }, Bob: { phone: "(438) 555-0002" }, "Gérard": {}, Luc: { phone: "+33 6 12 34 56 78" }, Zed: { phone: "+1 450 555 7777", email: "zed@example.com" } };
    await page.evaluate((contacts, key) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({
        players: Object.keys(contacts).map((n) => ({ id: n.toLowerCase(), name: n, playing: false, balls: 0 })), playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
        currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
      }));
      localStorage.setItem(key, JSON.stringify(contacts));
      ["onboardingSeen", "boardTipsSeen", "migratedFromRepo"].forEach((k) => localStorage.setItem("poolMasterCounter." + k + ".v1", "1"));
      localStorage.setItem("poolMasterCounter.leaderboardLastShown.v1", String(Date.now() + 86400000));
    }, saved, CONTACTS);
    const openSheet = async () => {
      await page.goto("about:blank");
      await page.goto(BASE + "index.html#contact-sheet", { waitUntil: "networkidle2" });
      await sleep(1500);
      await page.evaluate(() => { const m = document.getElementById("contact-sheet-more"); if (m) m.open = true; });
      await sleep(200);
    };
    const textAll = async () => {
      await page.evaluate(() => { const m = document.getElementById("contact-sheet-more"); if (m) m.open = true; });
      const all = await page.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row input[type=checkbox]")].every((b) => b.checked));
      if (!all) { await page.click("#btn-contact-sheet-select-all"); await sleep(200); }
      navs.length = 0;
      await page.click("#btn-contact-sheet-sms");
      await sleep(400);
      return navs.filter((u) => u.startsWith("sms:")).pop() || "";
    };
    await openSheet();
    const names = await page.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].map((li) => li.dataset.name));
    check("(the 📇 Contact sheet: Ann, Bob, Gérard, Luc, Zed)", names.join() === "Ann,Bob,Gérard,Luc,Zed", names);
    const picker = await page.evaluate(() => { const s = document.getElementById("contact-sheet-home-code"); return { shown: s.getClientRects().length > 0, value: s.value, text: s.options[s.selectedIndex].textContent, label: s.closest("label").textContent.trim().split("\n")[0] }; });
    check("“Texts leave out my country code: Automatic (+1)” - an iPad in Canada", picker.shown && picker.value === "auto" && picker.text === "Automatic (+1)" && /Texts leave out my country code/.test(picker.label), picker);
    let href = await textAll();
    check("💬 Text Selected: the numbers the way they're dialled at home - no +1 - France's keeping its +33 (“" + href + "”)", href === "sms://open?addresses=5145551234,4385550002,+33612345678,4505557777", href);
    await page.select("#contact-sheet-home-code", "off");
    await openSheet(); // (the browser takes one such link per page load from a test: the page again before each)
    href = await textAll();
    check("...“Keep numbers as saved”: as saved (“" + href + "”)", href === "sms://open?addresses=+15145551234,4385550002,+33612345678,+14505557777", href);
    await page.select("#contact-sheet-home-code", "auto");
    await openSheet();

    // ---- 📒 Match with my address book ----
    await page.click("#btn-contact-sheet-address-book");
    await sleep(400);
    const first = await page.evaluate(() => { const c = document.querySelector(".address-book-overlay .confirm-modal-card"); return c ? { text: c.textContent, buttons: [...c.querySelectorAll("button")].map((b) => b.textContent) } : null; });
    check("📒 Match with my address book: “The app can't read your address book by itself…”, 📄 Choose a contacts file (.vcf), how to make one on an iPad", !!first && /can't read your address book by itself/.test(first.text) && first.buttons.includes("📄 Choose a contacts file (.vcf)") && /press and hold All Contacts/.test(first.text), first);
    await (await page.$("#address-book-file-input")).uploadFile(vcfPath);
    await sleep(700);
    const groups = () => page.evaluate(() => {
      const card = document.querySelector(".address-book-overlay .confirm-modal-card"), out = [];
      let cur = null;
      [...card.children].forEach((n) => {
        if (n.matches("h4.address-book-group")) { cur = { title: n.textContent, rows: [] }; out.push(cur); }
        else if (n.matches("ul.address-book-list") && cur) [...n.children].forEach((li) => { const b = li.querySelector("input"); cur.rows.push((b ? (b.checked ? "[x] " : "[ ] ") : "") + li.textContent.replace(/\s+/g, " ").trim()); });
      });
      return { out, buttons: [...card.querySelectorAll("button")].map((b) => b.textContent), intro: card.querySelector("p").textContent };
    });
    let g = await groups();
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, "address_book_match.png") }); }
    check("the file read (4 contacts, 5 players): ✅ Ann by her number - the mobile one first - and Bob by his name, both ticked", /4 contacts read, 5 players/.test(g.intro) && g.out[0] && g.out[0].title === "✅ In your address book (2)" &&
      g.out[0].rows.join("|") === "[x] Ann→ Ann Archer · 514 555 9999|[x] Bob→ Bob · (438) 555-0002", g);
    check("...❓ Luc probably Luc Martin (the only Luc there) - not ticked until confirmed", g.out[1] && g.out[1].title === "❓ Probably the same person - tick to confirm (1)" && g.out[1].rows.join() === "[ ] Luc→ Luc Martin · 06 12 34 56 78", g.out[1]);
    check("...➕ Gérard (name only) and Zed (his number) aren't in it; “Use the address book's numbers”, “➕ Add these 2 to my address book”", g.out[2] && g.out[2].title === "➕ Not in your address book (2)" && g.out[2].rows.join("|") === "Gérard· name only|Zed· +1 450 555 7777" &&
      g.buttons.includes("Use the address book's numbers") && g.buttons.includes("➕ Add these 2 to my address book"), g);
    await page.evaluate(() => { const li = [...document.querySelectorAll(".address-book-overlay .address-book-list li")].find((x) => /^Luc/.test(x.textContent.trim())); li.querySelector("input").click(); });
    await page.evaluate(() => [...document.querySelectorAll(".address-book-overlay button")].find((b) => b.textContent === "Use the address book's numbers").click());
    await sleep(400);
    const kept = await page.evaluate((links, contacts) => ({ links: JSON.parse(localStorage.getItem(links) || "null"), contacts: JSON.parse(localStorage.getItem(contacts)), toast: document.getElementById("page-toast").textContent, open: !!document.querySelector(".address-book-overlay") }), LINKS, CONTACTS);
    check("Use the address book's numbers (Luc ticked): “Matched: 3…” - the three matches kept on this device, the saved contacts untouched", /Matched: 3/.test(kept.toast) && kept.links && Object.keys(kept.links).sort().join() === "ann,bob,luc" && kept.links.ann.phone === "514 555 9999" && kept.links.luc.name === "Luc Martin" &&
      kept.contacts.Ann.phone === "+1 (514) 555-1234" && kept.contacts.Luc.phone === "+33 6 12 34 56 78" && kept.open, kept);
    await page.evaluate(() => [...document.querySelectorAll(".address-book-overlay button")].find((b) => /^➕ Add these 2/.test(b.textContent)).click());
    await sleep(400);
    const shared = await page.evaluate(() => (window.__shared ? window.__shared.text().then((t) => ({ name: window.__shared.name, type: window.__shared.type, text: t })) : null));
    check("➕ Add these 2 to my address book: one contacts file - Gérard (his name) and Zed (4505557777, no +1; his address) - nobody already in it", !!shared && /\.vcf$/.test(shared.name) && shared.type === "text/vcard" && (shared.text.match(/BEGIN:VCARD/g) || []).length === 2 &&
      /FN:Gérard/.test(shared.text) && /FN:Zed\r\n[\s\S]*EMAIL;TYPE=INTERNET:zed@example.com\r\nTEL;TYPE=CELL:4505557777/.test(shared.text) && !/Ann|Bob|Luc/.test(shared.text), shared);
    await page.evaluate(() => [...document.querySelectorAll(".address-book-overlay button")].find((b) => b.textContent === "Close").click());
    await sleep(300);
    await openSheet();
    href = await textAll();
    check("a text now goes to the address book's own numbers, digit for digit - Ann's mobile, Luc's 06… (“" + href + "”)", href === "sms://open?addresses=5145559999,4385550002,0612345678,4505557777", href);
    await openSheet();
    href = await textAll();
    check("...after another reload too", href === "sms://open?addresses=5145559999,4385550002,0612345678,4505557777", href);
    // ---- 💬 Gets texts (2026-12-15, the owner: "I also need a registered to receive sms checkmark so I can choose who
    // would get a text when I select everyone, people that are not to receive it would not get one") ----
    const boxes = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].map((li) => { const b = li.querySelector(".contact-sheet-texts input"); return [li.dataset.name, b ? (b.disabled ? "off:" + li.querySelector(".contact-sheet-texts").textContent.trim() : b.checked ? "yes" : "no") : "none"]; })));
    await openSheet();
    let bx = await boxes();
    check("💬 Gets texts on every row: ticked for whoever has a number, Gérard's off until he has one (“add a phone number first”)", bx.Ann === "yes" && bx.Bob === "yes" && bx.Luc === "yes" && bx.Zed === "yes" && /^off:.*Gets texts.*add a phone number first/.test(bx["Gérard"]), bx);
    await page.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].find((li) => li.dataset.name === "Bob").querySelector(".contact-sheet-texts input").click());
    await sleep(200);
    href = await textAll();
    let toastNow = await page.evaluate(() => document.getElementById("page-toast").textContent);
    check("...Bob's unticked, everyone selected: the text goes to the others only (“" + href + "”) - “Not registered for texts, skipped: Bob.”, Gérard named apart (no phone)",
      href === "sms://open?addresses=5145559999,0612345678,4505557777" && /Not registered for texts, skipped: Bob\./.test(toastNow) && /No phone on file, skipped: Gérard\./.test(toastNow), { href, toastNow });
    await openSheet();
    bx = await boxes();
    check("...kept with the contact: still unticked after a reload", bx.Bob === "no" && bx.Ann === "yes" && (await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).Bob.textsOff, CONTACTS)) === true, bx);
    await page.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].filter((li) => ["Ann", "Luc", "Zed"].includes(li.dataset.name)).forEach((li) => li.querySelector(".contact-sheet-texts input").click()));
    await sleep(200);
    href = await textAll();
    toastNow = await page.evaluate(() => document.getElementById("page-toast").textContent);
    check("...nobody ticked: no text at all - “None of the selected players is registered to receive texts.”", href === "" && /None of the selected players is registered to receive texts/.test(toastNow), { href, toastNow });
    // ---- a number edited in its box: the cursor stays where the change is made (2026-12-15, the owner: "the input always
    // edit the last digit, so I cannot remove the 1, it goes to the end and removes the last number") ----
    await openSheet();
    const phoneBox = (name) => page.evaluateHandle((name) => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].find((li) => li.dataset.name === name).querySelector("input[type=tel]"), name);
    const boxState = (h) => h.evaluate((e) => ({ value: e.value, caret: e.selectionStart }));
    const zedBox = await phoneBox("Zed");
    const zed0 = await boxState(zedBox);
    await zedBox.evaluate((e) => { e.focus(); e.setSelectionRange(2, 2); });
    await page.keyboard.press("Backspace");
    const zed1 = await boxState(zedBox);
    await page.keyboard.press("Backspace");
    const zed2 = await boxState(zedBox);
    await page.keyboard.press("Tab");
    await sleep(300);
    const zedSaved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).Zed.phone, CONTACTS);
    check("Zed's “+1 (450) 555-7777”, the cursor after the 1: backspace takes the 1, backspace again the + - the cursor still at the front, every other digit there (“" + zed2.value + "”), saved so",
      zed0.value === "+1 (450) 555-7777" && zed1.caret === 1 && zed2.value === "(450) 555-7777" && zed2.caret === 0 && zedSaved === "(450) 555-7777", { zed0, zed1, zed2, zedSaved });
    const bobBox = await phoneBox("Bob");
    await bobBox.evaluate((e) => { e.focus(); e.setSelectionRange(3, 3); });
    await page.keyboard.press("Backspace");
    const bob1 = await boxState(bobBox);
    await page.keyboard.type("3");
    const bob2 = await boxState(bobBox);
    await page.keyboard.press("Tab");
    await sleep(300);
    check("Bob's “(438) 555-0002”: a digit in the middle taken out and typed back - the cursor stays there, the number whole again", bob1.value === "(485) 550-002" && bob1.caret === 2 && bob2.value === "(438) 555-0002" && bob2.caret === 3, { bob1, bob2 });
    // ---- 🧹 the country code off the saved numbers, all at once ----
    await page.evaluate(() => { const m = document.getElementById("contact-sheet-more"); if (m) m.open = true; });
    await page.click("#btn-contact-sheet-drop-code");
    await sleep(400);
    const dropAsk = await page.evaluate(() => { const o = document.getElementById("confirm-modal-overlay"); return o && !o.classList.contains("hidden") ? o.textContent.replace(/\s+/g, " ").trim() : ""; });
    await page.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
    await sleep(500);
    const afterDrop = await page.evaluate((k) => { const c = JSON.parse(localStorage.getItem(k)); return { Ann: c.Ann.phone, Luc: c.Luc.phone, Bob: c.Bob.phone, toast: document.getElementById("page-toast").textContent }; }, CONTACTS);
    check("🧹 Take it off the saved numbers: asks first (“…+1 off 1 saved numbers? For example +1 (514) 555-1234 becomes (514) 555-1234…”), then Ann's is (514) 555-1234 - France's number and Bob's as they were",
      /country code \+1 off 1 saved numbers\? For example \+1 \(514\) 555-1234 becomes \(514\) 555-1234/.test(dropAsk) && afterDrop.Ann === "(514) 555-1234" && afterDrop.Luc === "+33 6 12 34 56 78" && afterDrop.Bob === "(438) 555-0002" && /taken off 1 numbers/.test(afterDrop.toast), { dropAsk, afterDrop });
    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    check("the probe ran to its end", false, String(e && e.stack || e));
  } finally {
    await browser.close();
    site.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
