// 🏷️ A nickname beside every name (2026-12-17, the owner: "create an input beside every name that I can add a nickname
// to that person. So when this person plays, I can choose either his nickname or his name. So preferably, by default,
// that will be the nickname. If there is no nickname, use the name."), js/app.js buildNicknameBox / shownNickname:
// - 👥 Players: a Nickname box beside every name; no nickname - the card shows the name, and there's nothing to choose;
// - "Bobby" typed beside Robert Smith: his card shows "Bobby" alone (the default), "Shows: Nickname | Name" appears;
// - Name picked: the card shows "Robert Smith"; Nickname picked again: "Bobby"; it's still so after a reload;
// - a rack he wins is recorded under his name (the history, the stats: never the nickname);
// - the nickname emptied: the name again, the choice gone;
// - teams: a team's card says "Bobby & Ann Lee";
// - the 📇 Contact sheet: the same box and choice on his row, every row still on one line at 1180 wide;
// - no page errors.
// Its own file server on 5245.   usage: node tests/probe_nickname.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(__dirname, "..");
const PORT = 5245, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const STATE = "poolMasterCounter.state.v2", CONTACTS = "poolMasterCounter.contacts.v1";
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1200) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function board(teams) {
  return JSON.stringify({
    players: ["Robert Smith", "Ann Lee", "Maximilian Longname", "Cy"].map((n, i) => ({ id: "p" + i, name: n, playing: teams ? true : i < 2, balls: 0, teamId: teams ? (i < 2 ? "A" : "B") : null })),
    playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: [], gamesPlayedCount: 0,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: teams ? "teams" : "individual", queueEnabled: false }, raceToWinsTarget: 5, rotation: { enabled: false, order: [], every: 1 }
  });
}

(async () => {
  const site = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const f = path.join(REPO, p === "/" || p === "/play" ? "index.html" : p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const errors = [];
  try {
    async function device(state, extra) {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("dialog", (d) => { errors.push("a dialog: " + d.message()); d.dismiss().catch(() => {}); });
      await page.setBypassServiceWorker(true);
      await page.setViewport({ width: 1180, height: 820 });
      await page.goto(BASE + "manifest.json");
      await page.evaluate((items) => { localStorage.clear(); Object.keys(items).forEach((k) => localStorage.setItem(k, items[k])); }, Object.assign({
        [STATE]: state, "poolMasterCounter.onboardingSeen.v1": "1", "poolMasterCounter.boardTipsSeen.v1": "1", "poolMasterCounter.migratedFromRepo.v1": "1",
        "poolMasterCounter.features.v1": JSON.stringify({ preset: "full" }), "poolMasterCounter.leaderboardLastShown.v1": String(Date.now() + 86400000)
      }, extra || {}));
      return page;
    }
    const open = async (page, hash) => { await page.goto("about:blank"); await page.goto(BASE + "index.html" + (hash || ""), { waitUntil: "networkidle2" }); await sleep(1300); };
    // the names on the board's cards, as read
    const cards = (page) => page.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel .player-name")].map((n) => {
      const c = n.cloneNode(true);
      c.querySelectorAll(".rating-badge, .rating-pronostic, .player-link-icon, button").forEach((x) => x.remove());
      return c.textContent.trim();
    }));
    // 👥 Players' rows: the name, its nickname box, the choice
    const rows = (page) => page.evaluate(() => [...document.querySelectorAll("#players-panel .roster-row")].map((r) => {
      const input = r.querySelector(".nick-input"), name = r.querySelector(".roster-name"), pick = [...r.querySelectorAll(".nick-pick-btn")];
      const a = name.getBoundingClientRect(), b = input ? input.getBoundingClientRect() : null;
      return { name: name.textContent, box: !!input && b.width > 60, nick: input ? input.value : null, placeholder: input ? input.placeholder : null, beside: !!b && b.left >= a.left && Math.abs((b.top + b.bottom) / 2 - (a.top + a.bottom) / 2) < 30,
        pick: pick.map((x) => x.textContent + (x.classList.contains("is-selected") ? "*" : "")) };
    }));
    const typeNick = async (page, i, text) => {
      await page.evaluate((i) => { const x = document.querySelectorAll("#players-panel .roster-row .nick-input")[i]; x.focus(); x.select(); }, i);
      await page.keyboard.press("Backspace");
      if (text) await page.keyboard.type(text);
      await page.keyboard.press("Tab");
      await sleep(400);
    };
    const pick = async (page, i, word) => { await page.evaluate((i, word) => [...document.querySelectorAll("#players-panel .roster-row")[i].querySelectorAll(".nick-pick-btn")].find((b) => b.textContent === word).click(), i, word); await sleep(400); };

    let pg = await device(board(false));
    await open(pg, "#settings/players");
    let r = await rows(pg);
    check("👥 Players: a “Nickname” box beside every name (" + r.map((x) => x.name).join(", ") + ")", r.length === 4 && r.every((x) => x.box && x.beside && x.nick === "" && x.placeholder === "Nickname" && !x.pick.length), r);
    let c = await cards(pg);
    check("...no nickname: the cards show the names (" + c.join(" · ") + ")", c.join("|") === "Robert Smith|Ann Lee", c);

    await typeNick(pg, 0, "Bobby");
    r = await rows(pg); c = await cards(pg);
    check("“Bobby” typed beside Robert Smith: his card shows “" + c[0] + "” - the nickname, alone", c[0] === "Bobby" && c[1] === "Ann Lee", c);
    check("...his row still says Robert Smith, with “Shows: " + r[0].pick.join(" | ") + "”", r[0].name === "Robert Smith" && r[0].nick === "Bobby" && r[0].pick.join("|") === "Nickname*|Name" && !r[1].pick.length, r.slice(0, 2));
    if (OUT) await pg.screenshot({ path: path.join(OUT, "nickname-players.png") });

    await pick(pg, 0, "Name");
    r = await rows(pg); c = await cards(pg);
    check("Name picked: the card shows “" + c[0] + "”, the nickname kept in its box", c[0] === "Robert Smith" && r[0].nick === "Bobby" && r[0].pick.join("|") === "Nickname|Name*", { c, row: r[0] });
    await pick(pg, 0, "Nickname");
    c = await cards(pg);
    check("Nickname picked again: “" + c[0] + "”", c[0] === "Bobby", c);
    await pick(pg, 0, "Name");
    await typeNick(pg, 0, "Bob");
    r = await rows(pg); c = await cards(pg);
    check("another nickname typed while Name was picked: the new nickname shows (“" + c[0] + "”)", c[0] === "Bob" && r[0].pick.join("|") === "Nickname*|Name", { c, row: r[0] });
    await typeNick(pg, 0, "Bobby");

    await open(pg, "");
    c = await cards(pg);
    check("after a reload: “" + c.join(" · ") + "” on the board", c.join("|") === "Bobby|Ann Lee", c);
    if (OUT) await pg.screenshot({ path: path.join(OUT, "nickname-board.png") });
    // a rack for him: recorded under his name
    await pg.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
    await pg.keyboard.press("1"); await sleep(250);
    await pg.keyboard.press("NumpadAdd"); await sleep(600);
    const rec = await pg.evaluate((k) => { const st = JSON.parse(localStorage.getItem(k)); const g = (st.gameHistory || [])[0]; return g ? { winners: g.winnerNames, summary: g.summary, players: st.players.map((p) => p.name) } : null; }, STATE);
    check("a rack he wins is recorded under his name (“" + (rec && rec.summary) + "”)", !!rec && rec.winners.join() === "Robert Smith" && !/Bobby/.test(rec.summary) && rec.players[0] === "Robert Smith", rec);

    // 📇 the Contact sheet: the same box, the same choice
    await open(pg, "#contact-sheet");
    const sheet = await pg.evaluate(() => [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].map((li) => {
      const f = li.querySelector(".contact-sheet-fields"), inputs = [...f.querySelectorAll("input[type=text], input[type=email], input[type=tel]")];
      const tops = inputs.map((x) => Math.round(x.getBoundingClientRect().top));
      return { name: inputs[0].value, nick: (li.querySelector(".nick-input") || {}).value, pick: [...li.querySelectorAll(".nick-pick-btn")].map((x) => x.textContent + (x.classList.contains("is-selected") ? "*" : "")), oneLine: Math.max(...tops) - Math.min(...tops) < 6, boxes: inputs.length };
    }));
    const bob = sheet.find((x) => x.name === "Robert Smith");
    check("📇 Contact sheet: Robert Smith's row has “Bobby” and “" + (bob && bob.pick.join(" | ")) + "”", !!bob && bob.nick === "Bobby" && bob.pick.join("|") === "Nickname*|Name", sheet);
    check("...every row's boxes still on one line at 1180 wide (" + sheet.length + " rows)", sheet.length >= 4 && sheet.every((x) => x.oneLine && x.boxes === 4), sheet);
    if (OUT) await pg.screenshot({ path: path.join(OUT, "nickname-contacts.png") });
    await pg.evaluate(() => { const li = [...document.querySelectorAll("#contact-sheet-list > li.contact-sheet-row")].find((x) => x.querySelector(".nick-input").value === "Bobby"); [...li.querySelectorAll(".nick-pick-btn")].find((b) => b.textContent === "Name").click(); });
    await sleep(400);
    await open(pg, "");
    c = await cards(pg);
    check("...Name picked there: the board shows “" + c[0] + "”", c[0] === "Robert Smith", c);

    // the nickname emptied
    await open(pg, "#settings/players");
    await typeNick(pg, 0, "");
    r = await rows(pg); c = await cards(pg);
    check("the nickname emptied: the name again, nothing to choose", c[0] === "Robert Smith" && r[0].nick === "" && !r[0].pick.length, { c, row: r[0] });
    await pg.browserContext().close();

    // teams: a team by its players' nicknames
    pg = await device(board(true), { [CONTACTS]: JSON.stringify({ "Robert Smith": { nickname: "Bobby" }, "Maximilian Longname": { nickname: "Max", showName: true } }) });
    await open(pg, "");
    const teams = await pg.evaluate(() => [...document.querySelectorAll("#scoreboard .player-panel .player-name")].map((n) => { const x = n.cloneNode(true); x.querySelectorAll(".rating-badge, button, .player-link-icon").forEach((y) => y.remove()); return x.textContent.trim(); }));
    check("teams: “" + teams.join("” vs “") + "” - Bobby by his nickname, Maximilian by his name (Name picked for him)", /^Bobby & Ann Lee/.test(teams[0] || "") && /^Maximilian Longname & Cy/.test(teams[1] || ""), teams);
    await pg.browserContext().close();

    check("no page errors", errors.length === 0, errors);
  } finally {
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
