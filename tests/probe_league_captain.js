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
  // (sel: scrolled to the top of the screen first)
  const shot = async (n, sel) => {
    if (!OUT) return;
    if (sel) { await page.evaluate((sel) => { const e = document.querySelector(sel); if (e) e.scrollIntoView({ block: "start" }); }, sel); await sleep(250); }
    await page.screenshot({ path: path.join(OUT, n + ".png") });
  };
  const stored = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "[]")[0], LKEY);
  const firstRunOpen = () => page.evaluate(() => !document.getElementById("first-run-overlay").classList.contains("hidden"));
  const tapEl = async (sel) => {
    const r = await page.evaluate((sel) => { const e = typeof sel === "string" ? document.querySelector(sel) : null; if (!e) return null; e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, sel);
    if (!r) throw new Error("no " + sel);
    await page.touchscreen.tap(r.x, r.y); await sleep(350);
  };
  // (a navigation can be cut short by the page's own location change - tried again)
  const goto0 = page.goto.bind(page);
  page.goto = async (url, opts) => {
    for (let i = 0; ; i++) {
      try { return await goto0(url, opts); } catch (e) { if (i >= 2 || !/ERR_ABORTED/.test(e.message)) throw e; await sleep(500); }
    }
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

  // 6. A team match: Les Requins v Cue Brothers on table 1, 3 a side, race to 2
  await tapEl("#btn-league-wizard-cancel").catch(() => {});
  await page.evaluate(() => { const c = document.getElementById("btn-league-wizard-cancel") || document.querySelector("#league-wizard-overlay .board-sheet-close"); if (c && c.offsetParent) c.click(); });
  const tm = { id: "lgt", name: "Mercredi", isOrganizer: true, format: "apa8ball", handicapSystem: "apa", useHandicap: false, handicapBaseGames: 2, queueMode: "perTable", tableCount: 1, teamRotationMode: "rotatingLines",
    members: ["Marc", "Julie", "Patrice", "Ben", "Karim", "Sophie"].map(member),
    teams: [{ id: "t1", name: "Les Requins", memberNames: ["Marc", "Julie", "Patrice"], captainName: "Marc" }, { id: "t2", name: "Cue Brothers", memberNames: ["Ben", "Karim", "Sophie"], captainName: null }],
    matches: [], activeMatches: [] };
  await page.goto(BASE + "manifest.json");
  await page.evaluate((k, l) => { localStorage.clear(); localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1"); localStorage.setItem(k, JSON.stringify([l])); }, LKEY, tm);
  await page.goto(BASE + "#league", { waitUntil: "networkidle2" });
  await sleep(900);
  const tableSelects = () => page.evaluate(() => { const card = document.querySelector(".league-table-slot"); return [...card.querySelectorAll(".league-team-slots-row select")].map((s) => "#" + (s.id || "")); });
  await page.evaluate(() => { const sels = document.querySelectorAll(".league-table-slot .league-team-slots-row select"); sels[0].value = "t1"; sels[0].dispatchEvent(new Event("change")); });
  await sleep(300);
  await page.evaluate(() => { const sels = document.querySelectorAll(".league-table-slot .league-team-slots-row select"); sels[1].value = "t2"; sels[1].dispatchEvent(new Event("change")); });
  await sleep(400);
  let card = await page.evaluate(() => document.querySelector(".league-table-slot").innerText);
  check("the table card: the team match, 0 – 0, played 0 of 3", /Les Requins 0 – 0 Cue Brothers/.test(card) && /Played: 0 of 3/.test(card), card.slice(0, 300));
  // ↑: Patrice up the lineup, before Julie
  await page.evaluate(() => { const li = [...document.querySelectorAll(".league-table-slot .league-queue-list li")].find((x) => x.querySelector("span").textContent === "Patrice"); li.querySelector(".league-line-up").click(); });
  await sleep(300);
  let lineA = (await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0].tableTeamQueues["1"].a, LKEY));
  check("↑ moves Patrice up the lineup", lineA.join() === "Marc,Patrice,Julie", lineA);
  await shot("cap-04-table-card", ".league-table-slot");
  const startNext = async () => {
    await page.evaluate(() => { const b = [...document.querySelectorAll(".league-table-slot button")].find((x) => /Start Next|Extra match/.test(x.textContent)); b.click(); });
    await sleep(400);
    await page.evaluate(() => document.getElementById("btn-confirm-modal-ok").click());
    await sleep(500);
  };
  const plusFor = async (name) => {
    await page.evaluate((name) => { const panel = [...document.querySelectorAll("#league-current-match-panel .player-panel")].find((p) => p.querySelector(".player-name").textContent === name); panel.querySelector(".btn-ball.plus").click(); }, name);
    await sleep(350);
  };
  await startNext();
  const boardTop = await page.evaluate(() => ({ score: (document.querySelector("#league-current-match-panel .league-board-team-score") || {}).textContent, names: [...document.querySelectorAll("#league-current-match-panel .player-name")].map((x) => x.textContent), subs: [...document.querySelectorAll("#league-current-match-panel .league-board-sub")].map((x) => x.textContent) }));
  check("the board: the team score above, 'match 1 of 3'", /Les Requins 0 – 0 Cue Brothers · match 1 of 3/.test(boardTop.score || ""), boardTop);
  check("the board: the name alone, big; the team small under it, no SL with the handicap off", boardTop.names.join() === "Marc,Ben" && boardTop.subs.join() === "Les Requins,Cue Brothers", boardTop);
  await shot("cap-05-board", "#league-current-match-panel");
  // Marc beats Ben 2-1
  await plusFor("Marc"); await plusFor("Ben"); await plusFor("Marc");
  let proposed = await confirmShown();
  check("after match 1: the next pair proposed (Patrice v Karim)", !!proposed && /Patrice.*Karim/.test(proposed), proposed);
  await page.evaluate(() => document.getElementById("btn-confirm-modal-ok").click()); await sleep(500);
  // Karim beats Patrice 2-0
  await plusFor("Karim"); await plusFor("Karim");
  await page.evaluate(() => document.getElementById("btn-confirm-modal-ok").click()); await sleep(500);
  card = await page.evaluate(() => document.querySelector(".league-table-slot").innerText);
  check("the live table card shows the team score 1 – 1, match 3 of 3", /Les Requins 1 – 1 Cue Brothers · match 3 of 3/.test(card), card.slice(0, 300));
  // Julie beats Sophie 2-0: the team match is over, Les Requins 2-1
  await plusFor("Julie"); await plusFor("Julie");
  const over = await page.evaluate(() => { const b = document.getElementById("btn-confirm-modal-ok"); return b && b.getBoundingClientRect().width > 0 ? b.closest(".confirm-modal-card").innerText : null; });
  check("the last match: '🏆 Les Requins win the team match 2–1 over Cue Brothers', no next pair", !!over && /Les Requins win the team match 2–1 over Cue Brothers/.test(over) && !/Next up/.test(over), over);
  await shot("cap-06-team-match-won");
  await page.evaluate(() => document.getElementById("btn-confirm-modal-ok").click()); await sleep(500);
  check("nothing proposed after it", !(await confirmShown()));
  card = await page.evaluate(() => document.querySelector(".league-table-slot").innerText);
  check("the table card: the result, and an extra match (players only)", /win the team match 2–1/.test(card) && /Extra match/.test(card), card.slice(0, 400));
  const teamTable = await page.evaluate(() => [...document.querySelectorAll("#league-team-standings-body tr")].map((tr) => [...tr.children].map((td) => td.textContent).join("|")));
  check("team standings: Les Requins 1–0 (team matches), 2–1 matches, 4–3 racks", teamTable[0] === "1|Les Requins|1–0|2–1|4–3|" + teamTable[0].split("|")[5] && teamTable[1].indexOf("|Cue Brothers|0–1|1–2|3–4|") === 1, teamTable);
  const teamsFirst = await page.evaluate(() => { const t = document.getElementById("league-team-standings-wrap"), p = document.getElementById("league-standings-table"); return !t.classList.contains("hidden") && !!(t.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING); });
  check("the teams' table comes before the players'", teamsFirst);
  const weekOpt = await page.evaluate(() => [...document.getElementById("league-season-select").options].map((o) => o.value + "=" + o.textContent));
  check("Show offers 'Season 1 · Week 1'", weekOpt.indexOf("1:1=Season 1 · Week 1") !== -1, weekOpt);
  await shot("cap-07-team-standings", "#league-team-standings-wrap");
  // ➕ Next week asks first
  await page.evaluate(() => document.getElementById("btn-league-next-week").click()); await sleep(300);
  const nw = await confirmShown();
  check("➕ Next week asks first", !!nw && /Start week 2/.test(nw), nw);
  await page.evaluate(() => document.getElementById("btn-confirm-modal-cancel").click()); await sleep(300);
  check("… Cancel: still week 1", (await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0].week, LKEY)) === 1);
  // a typed-in forfeit in a team match still going counts for it: a new team match next week
  await page.evaluate(() => document.getElementById("btn-league-next-week").click()); await sleep(300);
  await page.evaluate(() => document.getElementById("btn-confirm-modal-ok").click()); await sleep(500);
  const tms = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0].teamMatches.map((t) => t.week + ":" + (t.endedAt ? "over" : "on")), LKEY);
  check("week 2: week 1's team match over, a new one for the same two teams", tms.join() === "1:over,2:on", tms);
  await page.evaluate(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change")); }; set("league-result-kind", "forfeit"); set("league-result-a", "Ben"); set("league-result-b", "Marc"); });
  await sleep(200);
  await page.evaluate(() => { const w = document.getElementById("league-result-winner"); w.value = "Ben"; document.getElementById("btn-league-result-save").click(); });
  await sleep(500);
  const tm2 = await page.evaluate((k) => { const l = JSON.parse(localStorage.getItem(k))[0]; const m = l.matches[l.matches.length - 1]; return { tmId: m.teamMatchId, open: l.teamMatches.filter((t) => !t.endedAt).map((t) => t.id) }; }, LKEY);
  check("a typed-in forfeit between the two teams counts for their team match", tm2.tmId && tm2.open.indexOf(tm2.tmId) !== -1, tm2);

  // 7. 📤 The night report, 🌙 End night and the Day Report: a league night tonight, nothing else
  const now = new Date().toISOString();
  const pm = (id, a, b, sa, sb, pa, pb, tmId, extra) => Object.assign({ id, ts: now, playerA: a, playerB: b, scoreA: sa, scoreB: sb, targetA: 2, targetB: 2, winner: sa > sb ? a : b, leaguePointsA: pa, leaguePointsB: pb, season: 1, week: 1, teamMatchId: tmId }, extra || {});
  const night = Object.assign({}, tm, {
    id: "lgn", name: "Ligue du Mercredi", queueMode: "perTable", tableTeamAssignment: {}, week: 1,
    teamMatches: [{ id: "tmA", season: 1, week: 1, table: "1", teamA: "t1", teamB: "t2", planned: 3, startedAt: now, endedAt: now }],
    matches: [pm("m1", "Marc", "Ben", 2, 1, 2, 1, "tmA"), pm("m2", "Patrice", "Karim", 0, 2, 0, 3, "tmA"), pm("m3", "Julie", "Sophie", 2, 0, 3, 0, "tmA"), pm("m4", "Julie", "Ben", 2, 0, 3, 0, undefined, { kind: "forfeit" })]
  });
  await page.goto(BASE + "manifest.json");
  await page.evaluate((k, l) => { localStorage.clear(); localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1"); localStorage.setItem(k, JSON.stringify([l])); }, LKEY, night);
  await page.goto(BASE + "#league", { waitUntil: "networkidle2" });
  await sleep(900);
  await page.evaluate(() => { window.__shares = []; navigator.share = (d) => { window.__shares.push(d.text || ""); return Promise.resolve(); }; });
  await tapEl("#btn-league-report"); await sleep(400);
  const sheet = await page.evaluate(() => ({ open: !document.getElementById("league-report-overlay").classList.contains("hidden"), week: document.getElementById("league-report-week").value, text: document.getElementById("league-report-body").innerText }));
  check("📤 Night report opens on this week", sheet.open && sheet.week === "1:1", sheet);
  check("… the team match's score first", /TEAM MATCHES\s+Les Requins 2 – 1 Cue Brothers/.test(sheet.text), sheet.text.slice(0, 300));
  check("… every match under its team match, the winner first", /Les Requins v Cue Brothers \(table 1\)\s+Marc 2–1 Ben\s+Karim 2–0 Patrice\s+Julie 2–0 Sophie/.test(sheet.text), sheet.text);
  check("… a forfeit outside it, said", /Other matches\s+Julie 2–0 Ben \(Forfeit\)/.test(sheet.text), sheet.text);
  check("… the teams' standings and tonight's best", /TEAM STANDINGS — SEASON 1/.test(sheet.text) && /BEST TONIGHT\s+Julie — 2–0 · points 6/.test(sheet.text), sheet.text);
  await shot("cap-08-night-report");
  await tapEl("#btn-league-report-share"); await sleep(300);
  let shared = await page.evaluate(() => window.__shares[window.__shares.length - 1] || "");
  check("📤 Share sends the report as text", /🏅 Ligue du Mercredi — Season 1 · Week 1/.test(shared) && /• Marc 2–1 Ben/.test(shared) && /1\. Les Requins — team matches 1–0 · matches 3–1 · racks 6–3 · points 8/.test(shared), shared);
  await tapEl("#btn-league-report-done");
  // 🌙 End night: no "no games" - the league night, its score, and its report shared
  await page.goto(BASE, { waitUntil: "networkidle2" });
  await sleep(800);
  await page.evaluate(() => { window.__shares = []; navigator.share = (d) => { window.__shares.push(d.text || ""); return Promise.resolve(); }; });
  await page.click("#btn-quick-settings");
  await page.click("#btn-board-menu"); await sleep(250);
  await page.evaluate(() => [...document.querySelectorAll("#board-menu-list .board-menu-row")].find((b) => b.dataset.menuKey === "menu.endNight").click());
  await sleep(600);
  const en = await page.evaluate(() => ({ text: [...document.getElementById("end-night-body").children].map((e) => e.textContent).join("\n"), shareOff: document.getElementById("btn-end-night-share").disabled }));
  check("🌙 End night: the league night instead of 'No games tonight'", !/No games tonight/.test(en.text) && /Ligue du Mercredi — Season 1 · Week 1/.test(en.text) && /4 league matches tonight/.test(en.text) && /Les Requins 2 – 1 Cue Brothers/.test(en.text) && !en.shareOff, en);
  await shot("cap-09-end-night");
  await page.click("#btn-end-night-share"); await sleep(400);
  shared = await page.evaluate(() => window.__shares[window.__shares.length - 1] || "");
  check("… its 📤 Share: the league night, not an empty day", /Les Requins 2 – 1 Cue Brothers/.test(shared) && !/No games/.test(shared), shared.slice(0, 400));
  await page.click("#btn-end-night-done");
  // 8. 📅 The schedule: 6 teams (one player each), 2 tables
  const six = ["Requins", "Brothers", "Bandits", "Ballers", "Snookes", "Chalk"];
  const sched = { id: "lgs", name: "Mercredi", isOrganizer: true, format: "apa8ball", handicapSystem: "apa", useHandicap: false, handicapBaseGames: 2, queueMode: "none", tableCount: 2, teamRotationMode: "rotatingLines",
    members: six.map((t) => member("P" + t)), teams: six.map((t, i) => ({ id: "T" + i, name: t, memberNames: ["P" + t], captainName: null })), matches: [], activeMatches: [] };
  await page.goto(BASE + "manifest.json");
  await page.evaluate((k, l) => { localStorage.clear(); localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1"); localStorage.setItem(k, JSON.stringify([l])); }, LKEY, sched);
  await page.goto(BASE + "#league", { waitUntil: "networkidle2" });
  await sleep(900);
  check("📅 Schedule shows for a team league", await page.evaluate(() => !document.getElementById("league-schedule-section").classList.contains("hidden")));
  await tapEl("#btn-league-make-schedule"); await sleep(400);
  const weeksShown = await page.evaluate(() => [...document.querySelectorAll(".league-schedule-week")].map((w) => w.innerText.replace(/\n+/g, " | ")));
  check("6 teams: 5 weeks, 3 meetings each, week 1 'this week'", weeksShown.length === 5 && /Week 1 · this week/.test(weeksShown[0]) && weeksShown.every((w) => (w.match(/ vs /g) || []).length === 3), weeksShown);
  await shot("cap-10-schedule", "#league-schedule-section");
  await page.evaluate(() => document.querySelector(".league-schedule-setup").click()); await sleep(500);
  let lg = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], LKEY);
  const week1 = lg.schedule.weeks[0].map((p) => p.join("-"));
  const onTables = ["1", "2"].map((k) => lg.tableTeamAssignment[k] && lg.tableTeamAssignment[k].a + "-" + lg.tableTeamAssignment[k].b);
  check("▶ Set up week 1: the first two meetings on tables 1 and 2, per-table queues", lg.queueMode === "perTable" && onTables[0] === week1[0] && onTables[1] === week1[1], { onTables, week1 });
  const toast = await page.evaluate(() => ["page-toast", "win-toast"].map((id) => (document.getElementById(id) || {}).textContent || "").join(" "));
  check("… and says one meeting waits for a table", /waiting for a table: 1/.test(toast), toast);
  // table 1's meeting played (1 match, race to 2), then Set up again: the third meeting goes on table 1
  const t1 = lg.tableTeamAssignment["1"];
  const pa = "P" + six[+t1.a.slice(1)], pb = "P" + six[+t1.b.slice(1)];
  await page.evaluate(() => { const card = [...document.querySelectorAll(".league-table-slot")][0]; [...card.querySelectorAll("button")].find((x) => /Start Next/.test(x.textContent)).click(); });
  await sleep(400); await page.evaluate(() => document.getElementById("btn-confirm-modal-ok").click()); await sleep(500);
  await plusFor(pa); await plusFor(pa);
  await page.evaluate(() => { const b = document.getElementById("btn-confirm-modal-ok"); if (b && b.getBoundingClientRect().width) b.click(); }); await sleep(400);
  await page.evaluate(() => document.querySelector(".league-schedule-setup").click()); await sleep(500);
  lg = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], LKEY);
  const t1now = lg.tableTeamAssignment["1"] && lg.tableTeamAssignment["1"].a + "-" + lg.tableTeamAssignment["1"].b;
  check("Set up again once table 1's meeting is over: the third meeting goes on table 1", t1now === week1[2], { t1now, week1 });
  const card1 = await page.evaluate(() => document.querySelector(".league-schedule-week.is-current").innerText);
  check("the week's card shows the meeting played with its result", /win the team match 1–0/.test(card1), card1);
  // the night report ends with next week's meetings
  await tapEl("#btn-league-report"); await sleep(400);
  const rep2 = await page.evaluate(() => document.getElementById("league-report-body").innerText);
  check("the night report ends with week 2's meetings", /WEEK 2\s+\S+ vs \S+ · \S+ vs \S+ · \S+ vs \S+/.test(rep2), rep2.slice(-300));
  await tapEl("#btn-league-report-done");

  // 9. A league with no handicap and its own points; 🔎 Focus This Table: a big board
  await page.goto(BASE + "manifest.json");
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1"); });
  await page.goto(BASE + "#league", { waitUntil: "networkidle2" });
  await sleep(900);
  await page.evaluate(() => { const s = document.getElementById("league-new-handicap-system"); s.value = "none"; s.dispatchEvent(new Event("change")); });
  await sleep(200);
  const labels = await page.evaluate(() => [...document.querySelectorAll('input[name="league-new-format"], #league-new-format-8ball, #league-new-format-9ball')].length ? [...document.querySelectorAll("label")].filter((l) => /8-Ball|9-Ball/.test(l.textContent) && l.offsetParent).map((l) => l.textContent.trim()).slice(0, 2) : []);
  check("create form, No handicap: '8-Ball · no handicap', no APA in sight", labels.length && labels.every((l) => /no handicap/.test(l) && !/APA/.test(l)), labels);
  await page.evaluate(() => { document.getElementById("league-new-name").value = "Mercredi"; document.getElementById("btn-league-create").click(); });
  await sleep(600);
  await page.evaluate(() => { const c = document.getElementById("btn-league-wizard-cancel"); if (c && c.offsetParent) c.click(); });
  await sleep(300);
  let nh = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], LKEY);
  const head = await page.evaluate(() => ({ name: document.getElementById("league-detail-name").textContent, chart: !document.getElementById("btn-league-handicap-chart-open").classList.contains("hidden") }));
  check("created with the handicap off; the heading says so, no 📊 APA table", nh.useHandicap === false && /8-Ball · no handicap/.test(head.name) && !head.chart, { useHandicap: nh.useHandicap, head });
  // members, a match 2-0 typed in, then "our own" points: 2 a win, 1 a loss, +1 a shutout
  await tapEl("#league-add-member-wrap input");
  await page.keyboard.type("Marc, Ben"); await page.keyboard.press("Enter"); await sleep(400);
  await page.evaluate(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change")); }; set("league-result-kind", "played"); set("league-result-a", "Marc"); set("league-result-b", "Ben"); document.getElementById("league-result-score-a").value = "5"; document.getElementById("league-result-score-b").value = "0"; document.getElementById("btn-league-result-save").click(); });
  await sleep(500);
  const slHidden = await page.evaluate(() => getComputedStyle(document.querySelector("#league-standings-table th:nth-child(2)")).display === "none");
  check("no SL column in the standings with the handicap off", slHidden);
  await page.evaluate(() => { const s = document.getElementById("league-points-rule-select"); s.value = "custom"; s.dispatchEvent(new Event("change")); });
  await sleep(300);
  await page.evaluate(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change")); }; set("league-points-win", "2"); set("league-points-loss", "1"); set("league-points-bonus", "1"); });
  await sleep(400);
  nh = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], LKEY);
  const marc = nh.members.find((m) => m.name === "Marc"), ben = nh.members.find((m) => m.name === "Ben");
  check("our own points: the match recounted - Marc 3 (2 + shutout), Ben 1", marc.leaguePoints === 3 && ben.leaguePoints === 1, { marc: marc.leaguePoints, ben: ben.leaguePoints, rule: nh.pointsRule });
  const explain = await page.evaluate(() => document.getElementById("league-points-explain").textContent);
  check("the standings say how points work", /2 for a win, 1 for a loss, \+1 for a shutout/.test(explain), explain);
  await page.evaluate(() => { const s = document.getElementById("league-points-rule-select"); s.value = "win"; s.dispatchEvent(new Event("change")); });
  await sleep(300);
  nh = await page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], LKEY);
  check("'1 for a win': recounted to 1 and 0", nh.members.find((m) => m.name === "Marc").leaguePoints === 1 && nh.members.find((m) => m.name === "Ben").leaguePoints === 0);
  // 🔎 a big board: start a match on table 1 (manual), Focus This Table
  await page.evaluate(() => { const card = document.querySelector(".league-table-slot"); const sels = card.querySelectorAll("select"); sels[0].value = "Marc"; sels[0].dispatchEvent(new Event("change")); sels[1].value = "Ben"; sels[1].dispatchEvent(new Event("change")); [...card.querySelectorAll("button")].find((b) => b.classList.contains("btn-primary")).click(); });
  await sleep(500);
  const before = await page.evaluate(() => ({ name: parseFloat(getComputedStyle(document.querySelector("#league-current-match-panel .player-name")).fontSize), score: parseFloat(getComputedStyle(document.querySelector("#league-current-match-panel .stat-value")).fontSize) }));
  await page.evaluate(() => document.querySelector("#league-current-match-panel .league-board-focus-btn").click());
  await sleep(500);
  const after = await page.evaluate(() => ({ name: parseFloat(getComputedStyle(document.querySelector("#league-current-match-panel .player-name")).fontSize), score: parseFloat(getComputedStyle(document.querySelector("#league-current-match-panel .stat-value")).fontSize) }));
  check("🔎 Focus This Table: the names and score bigger, never smaller", after.name > before.name && after.score > before.score * 1.4, { before, after });
  await shot("cap-11-big-board", "#league-current-match-panel");

  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "ALL PASS");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
