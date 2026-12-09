// ✏️ Names that never glue and a typo fixed for real (2026-12-09, the review: Kayla fixed "Marco" to "Mark" after two
// racks and got a new player, the racks left with the typo; Gérard typed "Gérard", already on the list - Add greyed, the
// text left in the box - then "Roger", and "GérardRoger" was created), js/app.js commitBoardName / addTakenName - a phone:
// - a new name typed over Ana (2 racks): asked "Anna: a new name for Ana (a typo fixed), or someone else sitting in for
//   Ana?" - ✏️ Rename (Enter): Anna on the card with Ana's 2, her games and stats under Anna, no Ana left; ⇄ sits in:
//   Anna at the table, Ana waiting with her 2; Escape: nothing changes;
// - the wizard's Add Player, "Cy" (on the list, waiting): the box emptied, "Cy is already on the list: in for tonight.";
//   then "Roger": Roger added - never "CyRoger" - Cy taken in as the wizard takes Roger;
// - the Players panel's Add, "Bob": the box emptied, said why, nobody added;
// - the 👥 Players sheet, a name in the Graveyard: said in words (not "graveyard"), the box emptied;
// - no page errors.
// Its own file server on 4793.   usage: node tests/probe_names_fix.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 4793, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2", GRAVE = "poolMasterCounter.graveyardPlayers.v1";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ana (2 racks tonight) v Bob, Cy waiting
function board() {
  const g = (m) => ({ ts: new Date(Date.now() - m * 60000).toISOString(), gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: ["Ana"], winnerIds: ["ana"], opponentNames: ["Bob"], isTeam: false, summary: "Ana won 8-Ball" });
  return JSON.stringify({
    players: [{ id: "ana", name: "Ana", playing: true, balls: 0 }, { id: "bob", name: "Bob", playing: true, balls: 0 }, { id: "cy", name: "Cy", playing: false, balls: 0 }],
    playerWins: { ana: 2 }, teamWins: {}, teamMvpWins: {}, gameHistory: [g(10), g(25)], gamesPlayedCount: 2,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
  });
}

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
    async function device(extra) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setBypassServiceWorker(true);
      await page.setViewport(PHONE);
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        [STATE]: board(), "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, extra || {}));
      await page.goto(BASE + "index.html", { waitUntil: "networkidle2" });
      await sleep(1300);
      await page.evaluate(() => { const a = document.getElementById("app"); if (!a.classList.contains("focus-mode")) document.getElementById("btn-back-to-board").click(); });
      await sleep(400);
      return page;
    }
    const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, name + ".png") }); };
    const state = (page) => page.evaluate((k) => {
      const s = JSON.parse(localStorage.getItem(k));
      return {
        cards: [...document.querySelectorAll("#scoreboard .player-panel.card-v2 .player-name")].map((n) => (n.querySelector(".player-name-text") || n).textContent.trim()),
        roster: s.players.map((p) => p.name + (p.playing ? "*" : "")),
        wins: Object.fromEntries(s.players.map((p) => [p.name, s.playerWins[p.id] || 0])),
        winners: s.gameHistory.map((g) => g.winnerNames.join())
      };
    }, STATE);
    const popup = (page) => page.evaluate(() => ({ open: !document.getElementById("confirm-modal-overlay").classList.contains("hidden"), text: document.getElementById("confirm-modal-message").textContent, ok: document.getElementById("btn-confirm-modal-ok").textContent, extra: document.getElementById("btn-confirm-modal-extra").textContent }));
    const toast = (page) => page.evaluate(() => (document.getElementById("page-toast") || {}).textContent || "");
    async function typeOverAna(page, name) {
      const el = (await page.$$("#scoreboard .player-panel.card-v2 .player-name-text"))[0];
      await el.click();
      await sleep(300);
      await page.keyboard.type(name);
      await page.keyboard.press("Enter");
      await sleep(600);
    }

    // 1. ✏️ Rename
    let ph = await device();
    await typeOverAna(ph, "Anna");
    let p = await popup(ph);
    await shot(ph, "nf-01-rename-asked");
    check("“Anna” over Ana (2 racks): asked - “" + p.text + "”, ✏️ Rename to Anna / ⇄ Anna sits in",
      p.open && /Anna: a new name for Ana \(a typo fixed\), or someone else sitting in for Ana\?/.test(p.text) && p.ok === "✏️ Rename to Anna" && p.extra === "⇄ Anna sits in", p);
    await ph.keyboard.press("Enter");
    await sleep(700);
    let s = await state(ph);
    await shot(ph, "nf-02-renamed");
    check("Enter = ✏️ Rename: Anna on the card with Ana's 2, both games hers, no Ana left - " + s.cards.join(" v ") + ", " + JSON.stringify(s.wins),
      s.cards.join() === "Anna,Bob" && s.wins.Anna === 2 && s.winners.join() === "Anna,Anna" && s.roster.indexOf("Ana") === -1 && s.roster.indexOf("Ana*") === -1, s);
    await ph.browserContext().close();

    // 2. ⇄ sits in
    ph = await device();
    await typeOverAna(ph, "Anna");
    await ph.click("#btn-confirm-modal-extra");
    await sleep(700);
    s = await state(ph);
    check("⇄ Anna sits in: Anna at the table, Ana waiting with her 2 - " + s.cards.join(" v ") + ", roster " + s.roster.join(", "),
      s.cards.join() === "Anna,Bob" && s.roster.indexOf("Ana") !== -1 && s.wins.Ana === 2 && s.roster.indexOf("Anna*") !== -1, s);
    await ph.browserContext().close();

    // 3. Escape: nothing
    ph = await device();
    await typeOverAna(ph, "Anna");
    await ph.keyboard.press("Escape");
    await sleep(600);
    s = await state(ph);
    check("Escape: nothing changes - " + s.cards.join(" v "), s.cards.join() === "Ana,Bob" && s.wins.Ana === 2 && !(await popup(ph)).open, s);

    // 4. the wizard's Add Player: a name on the list, then a new one
    await ph.evaluate(() => { document.getElementById("btn-back-to-board"); document.getElementById("app").classList.remove("focus-mode"); });
    await ph.evaluate(() => document.getElementById("btn-open-wizard").click());
    await sleep(600);
    const wizardOpen = await ph.evaluate(() => { const i = document.getElementById("wizard-new-player-name"); return !!(i && i.getClientRects().length); });
    if (!wizardOpen) {
      // (the players step: Next until the add box shows)
      for (let i = 0; i < 4; i++) {
        const shown = await ph.evaluate(() => { const i = document.getElementById("wizard-new-player-name"); return !!(i && i.getClientRects().length); });
        if (shown) break;
        await ph.evaluate(() => { const n = [...document.querySelectorAll("#wizard-overlay button, .wizard button")].find((b) => b.getClientRects().length && /Next/.test(b.textContent)); if (n) n.click(); });
        await sleep(400);
      }
    }
    const addBox = await ph.$("#wizard-new-player-name");
    const addShown = await ph.evaluate(() => { const i = document.getElementById("wizard-new-player-name"); return !!(i && i.getClientRects().length); });
    check("(the wizard's Add Player box shows)", addShown, addShown);
    if (addShown) {
      await ph.evaluate(() => { const c = JSON.parse(localStorage.getItem("poolMasterCounter.state.v2")); return c; });
      // Cy is waiting (not playing): typed in, he's in for tonight
      await addBox.click({ clickCount: 3 });
      await ph.keyboard.type("Cy");
      const addEnabled = await ph.evaluate(() => !document.getElementById("wizard-btn-add-player").disabled);
      await ph.keyboard.press("Enter");
      await sleep(500);
      let box = await ph.evaluate(() => document.getElementById("wizard-new-player-name").value);
      s = await state(ph);
      const t = await toast(ph);
      await shot(ph, "nf-03-wizard-taken");
      check("the wizard, “Cy” (on the list, waiting): Add usable (" + addEnabled + "), the box emptied, “" + t.trim() + "”",
        addEnabled && box === "" && /Cy is already on the list: in for tonight\./.test(t), { box, t, s });
      await ph.keyboard.type("Roger");
      await ph.keyboard.press("Enter");
      await sleep(500);
      s = await state(ph);
      // (Cy taken in as the wizard's Add takes someone new: both seated, or - two at an 8-Ball table already - both waiting)
      const seated = (n) => s.roster.indexOf(n + "*") !== -1;
      check("...then “Roger”: Roger added, never “CyRoger”, Cy and Roger taken in alike - roster " + s.roster.join(", "),
        s.roster.some((n) => /^Roger/.test(n)) && !s.roster.some((n) => /CyRoger/i.test(n)) && seated("Cy") === seated("Roger"), s);
    }
    await ph.browserContext().close();

    // 5. the Players panel's Add, a name on the list
    ph = await device();
    const panel = await ph.evaluate(async () => {
      const input = document.getElementById("new-player-name");
      input.value = "Bob";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const enabled = !document.getElementById("btn-add-player").disabled;
      const note = document.getElementById("new-player-name-requirement").textContent;
      document.getElementById("add-player-form").requestSubmit();
      await new Promise((r) => setTimeout(r, 300));
      return { enabled, note, box: input.value, toast: (document.getElementById("page-toast") || {}).textContent || "" };
    });
    s = await state(ph);
    check("the Players panel, “Bob”: the note shows, Add usable, pressed - the box emptied, “" + panel.toast.trim().slice(0, 60) + "…”, nobody added",
      panel.enabled && /already in your roster/.test(panel.note) && panel.box === "" && /already in your roster/.test(panel.toast) && s.roster.length === 3, { panel, s });

    // 6. the 👥 Players sheet, a name in the Graveyard
    await ph.evaluate((k) => localStorage.setItem(k, JSON.stringify({ Zed: Date.now() })), GRAVE);
    await ph.reload({ waitUntil: "networkidle2" });
    await sleep(1200);
    const sheet = await ph.evaluate(async () => {
      document.getElementById("btn-board-players").click();
      await new Promise((r) => setTimeout(r, 300));
      const input = document.getElementById("players-sheet-add-name");
      input.value = "Zed";
      document.getElementById("players-sheet-add-form").requestSubmit();
      await new Promise((r) => setTimeout(r, 300));
      return { box: input.value, toast: (document.getElementById("page-toast") || {}).textContent || "" };
    });
    check("👥 Players sheet, “Zed” (in the Graveyard): said in words - “" + sheet.toast.trim().slice(0, 70) + "”, the box emptied",
      /Zed.+Graveyard/.test(sheet.toast) && !/^\W*graveyard\W*$/i.test(sheet.toast.trim()) && sheet.box === "", sheet);
    await ph.browserContext().close();

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
