// A league captain's night on a tablet (1180x820, touch), from the review of 2026-12-09:
// - a reloaded League page (/play#league) opens without the "Let's play" popup over it, and the
//   popup (on a real first launch) has a ✕;
// - a team's add-a-player field: the suggestion list never sits over Add once the name is typed in
//   full (a tap on Add adds), a tapped suggestion adds straight away, ↵ adds, "Ann, Bob" adds both,
//   and a name that isn't a league member is asked about first (no silent junk member);
// - the League page's and the wizard's Add Member fields take several names and ↵;
// - the wizard says how many are here tonight, and shows no "SL" with the handicap off;
// - no page errors.
// Its own file server on 4781.
// usage: node tests/probe_league_captain.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4781, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 700) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LKEY = "poolMasterCounter.leagues.v1";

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
  const page = await browser.newPage();
  await page.setViewport({ width: 1180, height: 820, isMobile: true, hasTouch: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (n) => { if (OUT) await page.screenshot({ path: path.join(OUT, n + ".png") }); };
  const stored = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "[]")[0], LKEY);
  const firstRunOpen = () => page.evaluate(() => !document.getElementById("first-run-overlay").classList.contains("hidden"));
  const tapEl = async (sel) => {
    const r = await page.evaluate((sel) => { const e = typeof sel === "string" ? document.querySelector(sel) : null; if (!e) return null; e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, sel);
    if (!r) throw new Error("no " + sel);
    await page.touchscreen.tap(r.x, r.y); await sleep(350);
  };
  const confirmShown = () => page.evaluate(() => { const b = document.getElementById("btn-confirm-modal-ok"); return !!b && b.getBoundingClientRect().width > 0 ? b.closest(".confirm-modal-card").innerText : null; });

  // 1. A real first launch: the popup, with its ✕
  await page.goto(BASE + "manifest.json");
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await sleep(800);
  check("first launch: the Let's play popup", await firstRunOpen());
  check("the popup has a ✕", await page.evaluate(() => { const b = document.getElementById("btn-first-run-close"); return !!b && b.getBoundingClientRect().width > 0; }));
  await tapEl("#btn-first-run-close");
  check("✕ closes it", !(await firstRunOpen()));

  // 2. A reloaded League page: no popup over it (fresh device, no league yet)
  await page.evaluate(() => localStorage.clear());
  await page.goto(BASE + "#league", { waitUntil: "networkidle2" });
  await sleep(900);
  check("/#league on a fresh device: no popup over the League page", !(await firstRunOpen()));

  // 3. A league with members and two teams
  const member = (name) => ({ name, skillLevel: 4, leaguePoints: 0, matchesPlayed: 0, matchesWon: 0 });
  const names = ["Marc", "Julie", "Patrice", "Mathieu", "Martine", "Ben", "Karim"];
  const league = { id: "lgc", name: "Mercredi", isOrganizer: true, format: "apa8ball", handicapSystem: "apa", useHandicap: false, handicapBaseGames: 2, queueMode: "perTable", tableCount: 1,
    members: names.map(member), teams: [{ id: "t1", name: "Les Requins", memberNames: [], captainName: null }, { id: "t2", name: "Cue Brothers", memberNames: [], captainName: null }], matches: [], activeMatches: [] };
  await page.goto(BASE + "manifest.json");
  await page.evaluate((k, l) => { localStorage.clear(); localStorage.setItem(k, JSON.stringify([l])); }, LKEY, league);
  await page.goto(BASE + "#league", { waitUntil: "networkidle2" });
  await sleep(900);
  check("a reloaded League page with a league: no popup", !(await firstRunOpen()));
  await page.evaluate(() => { const s = document.getElementById("league-select"); if (s && s.value !== "lgc") { s.value = "lgc"; s.dispatchEvent(new Event("change")); } });
  await sleep(400);

  const teamField = (teamId) => page.evaluate((teamId) => {
    const row = document.querySelector('.league-team-row[data-team-id="' + teamId + '"]');
    const inp = row.querySelector(".league-team-add-player-select input");
    const btn = [...row.querySelectorAll("button")].find((b) => b.textContent.indexOf("+") === 0);
    inp.scrollIntoView({ block: "center" });
    const a = inp.getBoundingClientRect(), b = btn.getBoundingClientRect();
    const list = row.querySelector(".name-autocomplete-list");
    return { ix: a.x + a.width / 2, iy: a.y + a.height / 2, bx: b.x + b.width / 2, by: b.y + b.height / 2, listOpen: !list.classList.contains("hidden"), items: [...list.querySelectorAll("li")].map((li) => li.textContent), value: inp.value };
  }, teamId);
  const typeInTeam = async (teamId, text) => {
    const f = await teamField(teamId);
    await page.touchscreen.tap(f.ix, f.iy); await sleep(150);
    await page.keyboard.type(text); await sleep(300);
    return teamField(teamId);
  };
  const teamMembers = async (teamId) => ((await stored()).teams.find((t) => t.id === teamId) || {}).memberNames;

  // a name typed in full: no list over Add, and one tap on Add adds
  let f = await typeInTeam("t1", "Julie");
  check("a full name typed: no suggestion list (it would cover Add)", !f.listOpen, f);
  await page.touchscreen.tap(f.bx, f.by); await sleep(500);
  check("one tap on Add adds Julie", JSON.stringify(await teamMembers("t1")) === JSON.stringify(["Julie"]), await teamMembers("t1"));
  check("the field is empty again", (await teamField("t1")).value === "");

  // a tapped suggestion adds at once
  f = await typeInTeam("t1", "Ma");
  check("'Ma': the list offers Marc, Mathieu, Martine", f.listOpen && f.items.join() === "Marc,Mathieu,Martine", f.items);
  await shot("cap-01-suggestions");
  const li = await page.evaluate(() => { const row = document.querySelector('.league-team-row[data-team-id="t1"]'); const li = [...row.querySelectorAll(".name-autocomplete-list li")].find((x) => x.textContent === "Mathieu"); const b = li.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  await page.touchscreen.tap(li.x, li.y); await sleep(500);
  check("a tapped suggestion adds straight away", (await teamMembers("t1")).indexOf("Mathieu") !== -1, await teamMembers("t1"));

  // ↵ adds
  f = await typeInTeam("t2", "Ben");
  await page.keyboard.press("Enter"); await sleep(500);
  check("↵ adds Ben", (await teamMembers("t2")).indexOf("Ben") !== -1, await teamMembers("t2"));

  // two names at once
  f = await typeInTeam("t2", "Karim, Martine");
  await page.touchscreen.tap(f.bx, f.by); await sleep(500);
  check("'Karim, Martine' adds both", (await teamMembers("t2")).join() === "Ben,Karim,Martine", await teamMembers("t2"));

  // two names run together: asked first, nothing added on Cancel
  f = await typeInTeam("t1", "PatriceMarc");
  await page.touchscreen.tap(f.bx, f.by); await sleep(500);
  const asked = await confirmShown();
  check("an unknown name is asked about first", !!asked && asked.indexOf("PatriceMarc") !== -1, asked);
  await shot("cap-02-asked");
  await tapEl("#btn-confirm-modal-cancel");
  check("Cancel: no new member, nobody added", !(await stored()).members.some((m) => m.name === "PatriceMarc") && (await teamMembers("t1")).indexOf("PatriceMarc") === -1);
  const kept = await page.evaluate(() => { const inp = document.querySelector('.league-team-row[data-team-id="t1"] .league-team-add-player-select input'); return { v: inp.value, sel: inp.selectionEnd - inp.selectionStart, focused: document.activeElement === inp }; });
  check("… the name stays in the field, selected to fix or type over", kept.v === "PatriceMarc" && kept.sel === 11 && kept.focused, kept);
  await page.keyboard.press("Backspace");
  // ... and OK adds a genuinely new player
  f = await typeInTeam("t1", "Nadia");
  await page.touchscreen.tap(f.bx, f.by); await sleep(500);
  await tapEl("#btn-confirm-modal-ok"); await sleep(300);
  check("OK: Nadia joins the league and the team", (await stored()).members.some((m) => m.name === "Nadia") && (await teamMembers("t1")).indexOf("Nadia") !== -1);

  // 4. The League page's Add Member: several names, and ↵
  const memberInput = "#league-add-member-wrap input";
  await tapEl(memberInput);
  await page.keyboard.type("Sylvain, Anne; Luc"); await sleep(200);
  await tapEl("#btn-league-add-member"); await sleep(400);
  let ms = (await stored()).members.map((m) => m.name);
  check("Add Member: 'Sylvain, Anne; Luc' adds three", ["Sylvain", "Anne", "Luc"].every((n) => ms.indexOf(n) !== -1), ms);
  await tapEl(memberInput);
  await page.keyboard.type("Sophie"); await page.keyboard.press("Enter"); await sleep(400);
  ms = (await stored()).members.map((m) => m.name);
  check("Add Member: ↵ adds Sophie", ms.indexOf("Sophie") !== -1, ms);
  check("the placeholder says several names work", (await page.evaluate((s) => document.querySelector(s).placeholder, memberInput)).indexOf(",") !== -1);

  // 5. The wizard: the count, no SL with the handicap off, ↵ adds
  await page.evaluate(() => window.scrollTo(0, 0));
  await tapEl("#btn-open-league-wizard"); await sleep(500);
  const roster = await page.evaluate(() => document.getElementById("league-wizard-roster-list").innerText);
  check("wizard: '… of … here tonight' at the top", /\d+ of \d+ here tonight/.test(roster), roster.slice(0, 200));
  check("wizard: no 'SL' with the handicap off", roster.indexOf("SL ") === -1, roster.slice(0, 200));
  await tapEl("#league-wizard-add-contact-wrap input");
  await page.keyboard.type("Celine, Kevin"); await page.keyboard.press("Enter"); await sleep(500);
  ms = (await stored()).members.map((m) => m.name);
  check("wizard: ↵ adds 'Celine, Kevin'", ["Celine", "Kevin"].every((n) => ms.indexOf(n) !== -1), ms);
  const present = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0].tonightRoster, LKEY);
  check("… and marked present", ["Celine", "Kevin"].every((n) => present.indexOf(n) !== -1), present);
  await shot("cap-03-wizard");

  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "ALL PASS");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
