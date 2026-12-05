// ▶ Play, in 🧊 The night in 3D (2026-12-04, the user: "the 3 d animation is not really what we need
// ... what we need is the actual visualisations to be drawn progressively and animated"; the same day:
// "the 3d animation is going too fast we need time to read who is playing"; then, 2026-12-05: "the 3d
// animation should show every game, not only when a player is switching. also it should show the game
// number ... in a rack game there is no need to show 0-0 we need to see 0 of 5 1 of 5 ... the animation
// should not show who wins before we see the winning shot", and "we need to see the players being
// matched, the game starts, then there is a winner, the winning moment should be obvious, and we need to
// read "Luc Win!" then we need to read "Bob sits, Bill is now playing Luc" then the match, then the win
// and so on"). 🗺️ Map and 🧵 The whole night draw themselves game by game.
// A saved night of five matches, ten games - Luc v Bob, 8-Ball, a race to 7 (Luc, Bob, Luc - not over);
// Luc v Bob again at 9-Ball, two single games (Bob, Luc); Winner Stays: Bob sits, Bill plays Luc (9-Ball,
// Luc); Kim & Jo v Luc & Bill, a team race to 2 at 9-Ball (Kim & Jo, Luc & Bill, Kim & Jo); Kim v Ann,
// Straight Pool 50-32:
// - no 🎬 Replay: no third chip, no #night3d-show, no night-show.js / night-show.css;
// - 🗺️ Map at rest: the whole map, ▶ Play, a tick per game on the timeline (and a taller one where who
//   plays is said), 1× 2× 4×, 🔇, 🎞️ Save as video, the caption saying what ▶ does; no AudioContext yet;
// - the pacing: a scene per match - zoom in 1.2 s, who plays 3 s (9 s with teams; none for the same
//   players again), each game 2 s starting + 1.2 s of play + 2.5 s its winners, zoom out 1 s: 22.3, 13.6,
//   10.9, 28.3, 10.9 s, the night 88.4 s at 1×; the team match's who plays in steps - the rings, then one
//   team (its players' lines, its join ball, its line and arrow to the game), then the other;
// - 👑 a crown on each game's winners as it's won, gone as the next starts; 💨 who sits after the match
//   before shrinking and popping out as who plays is said;
// - drawn in steps (more balls at every match); the card through the whole night, step by step: "Luc  v
//   Bob" (the night's first), "Game 1" with "Luc 0 of 7  ·  Bob 0 of 7", "Luc wins!" with "Luc 1 of 7 ·
//   Bob 0 of 7", "Game 2", "Bob wins!" with "Luc 1 of 7  ·  Bob 1 of 7"...; the same players at 9-Ball:
//   no who-plays, straight to "Game 1" with "Luc 0  ·  Bob 0" (no "of", the sides in the same order),
//   "Game 2"; "Bob sits, Bill is now playing Luc"; "Kim & Jo are now playing Luc & Bill", "Luc & Bill
//   win!", "Kim & Jo win the race to 2!"; "Jo & Luc & Bill sit, Ann is now playing Kim", "Kim wins 50–32!";
//   never "0 – 0", never a winner before the game's winning moment (every moment of the night looked at);
// - the caption: "Game 2 · 8-Ball · <that game's time> · Luc v Bob", then "🏆 Bob wins!";
// - the chips: the night so far game by game - Ratings moving at each game's winning moment, who plays
//   lit, the game's winners gold while they're up;
// - the zoom: the camera glides in on the match, stays there through all its games, glides back out;
// - the card's holds (match 3): who plays 3 s from the end of the zoom, "Game 1" 2 s, its play 1.2 s (a
//   bar filling), "Luc wins!" 2.5 s, fading as the zoom goes back out; drawn on the canvas ("Bob wins!",
//   the score's pieces, "Rating: ", "▲n"), a gold flash and rays as it's won;
// - ▶ plays (the sound made in that tap, on at the app's volume), a click as each game starts and the
//   bells as each is won (6 through match 1's three), 🔇 mutes it, ⏸ stops it; 4× is faster; the
//   timeline: a tap jumps, a drag goes along, → and ← go from game to game (and to who plays);
// - a drag while it plays: the camera taken from where it was (no jump back), ▶ goes on, the card too;
//   ⟲ gives the guidance back;
// - played to its end: the whole map again - the very same drawing as before ▶ (every canvas call);
//   turning it, following a player and tapping a match still work; 🖼️ halfway: the same picture as at
//   rest;
// - 🧵 The whole night: the same - a block more at every match, each block close up with the card over
//   it, the plate's score counting, the same end, a phone-width braid scrolling along with the drawing;
// - 🎞️ Save as video at 4×, each view: played into a 1280x720 frame in place of the picture - each
//   match close up with its card - then a non-empty MP4 or WebM with a video and an audio track (the
//   sounds heard while it was made) handed to the app (a download here, pool-master-counter-night-
//   <day>-map|braid.<ext>, with a toast); the view back as it was; Cancel saves nothing; no
//   MediaRecorder - said in words; a tablet: the share sheet refused after the wait - a download, 📤
//   shares it from a tap;
// - 👥 a ring colour for each side of the team race (two different, not gold) and its letter (A, B as the
//   board had them), none for one player a side;
//   the key says "Coloured ring, A or B: their team";
// - a light theme; a phone: the card readable over the map; no page errors.
// Its own file server on 4462.
// usage: node tests/probe_night_play.js [screenshot dir]   (with a dir it keeps the videos and the
//   cards' pictures too, and checks the videos with ffprobe when there is one)
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4462, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (a, b, e) => Math.abs(a - b) <= (e === undefined ? 0.01 : e);

// a saved night (20 November 2026, local time): the open session's entries, newest first as the app keeps them
const DAY = "2026-11-20";
function at(h, m) { return new Date(2026, 10, 20, h, m, 0).toISOString(); }
function nightState() {
  const ID = { Kim: "k", Jo: "j", Bob: "b", Luc: "l", Ann: "a", Bill: "i" };
  const g = (ts, w, l, extra) => Object.assign({ ts, gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: w, winnerIds: w.map((n) => ID[n]), opponentNames: l, isTeam: false, summary: w.join(" & ") + " won", scores: null }, extra || {});
  const race = (ts, w, l, tally) => g(ts, w, l, { raceId: "r1", raceTarget: 7, raceTally: tally });
  const nine = (ts, w, l) => g(ts, w, l, { gameType: "9ball", gameLabel: "9-Ball" });
  const team = (ts, w, l, wt, extra) => g(ts, w, l, Object.assign({ gameType: "9ball", gameLabel: "9-Ball", isTeam: true, teamRated: true, teamId: wt, raceId: "r2", raceTarget: 2 }, extra || {}));
  const history = [
    race(at(20, 0), ["Luc"], ["Bob"], { Luc: 1, Bob: 0 }),
    race(at(20, 8), ["Bob"], ["Luc"], { Luc: 1, Bob: 1 }),
    race(at(20, 15), ["Luc"], ["Bob"], { Luc: 2, Bob: 1 }),
    nine(at(20, 25), ["Bob"], ["Luc"]),
    nine(at(20, 32), ["Luc"], ["Bob"]),
    nine(at(20, 41), ["Luc"], ["Bill"]),
    team(at(20, 55), ["Kim", "Jo"], ["Luc", "Bill"], "A"),
    team(at(21, 4), ["Luc", "Bill"], ["Kim", "Jo"], "B"),
    team(at(21, 12), ["Kim", "Jo"], ["Luc", "Bill"], "A", { wonRace: true }),
    g(at(21, 40), ["Kim"], ["Ann"], { gameType: "straight", gameLabel: "Straight Pool", target: 50, unit: "points", scores: { Kim: 50, Ann: 32 } })
  ].reverse();
  const player = (n, playing) => ({ id: ID[n], name: n, playing: !!playing, balls: 0 });
  return JSON.stringify({
    players: [player("Kim", true), player("Ann", true), player("Jo"), player("Bob"), player("Luc"), player("Bill")],
    queue: [], playerWins: {}, teamWins: {}, teamMvpWins: {}, gameHistory: history, gamesPlayedCount: history.length,
    currentGame: { gameType: "8ball", target: 1, unit: "rack", mode: "individual", queueEnabled: false }, raceToWinsTarget: 1, rotation: { enabled: false, order: [], every: 1 }
  });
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
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", args: ["--autoplay-policy=no-user-gesture-required"] });
  const errors = [];
  const open = async (opts) => {
    opts = opts || {};
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewport({ width: opts.width || 1180, height: 860 });
    await page.evaluateOnNewDocument((noRecorder, tablet) => {
      // (the app's download: an anchor's click with a blob URL - recorded, not followed)
      window.__downloads = []; window.__blobs = []; window.__shares = [];
      if (tablet) {
        // a tablet's share sheet, as Safari's: it opens only from inside a tap
        window.__tap = false;
        window.addEventListener("click", () => { window.__tap = true; }, true);
        window.addEventListener("click", () => { window.__tap = false; }, false);
        Object.defineProperty(navigator, "maxTouchPoints", { get: () => 5 });
        navigator.canShare = (d) => !!(d && d.files && d.files.length);
        navigator.share = (d) => {
          window.__shares.push({ duringTap: window.__tap, name: d.files[0].name, type: d.files[0].type, size: d.files[0].size });
          return window.__tap ? Promise.resolve() : Promise.reject(Object.assign(new Error("not allowed"), { name: "NotAllowedError" }));
        };
      }
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__downloads.push({ name: this.download }); return; } return click.call(this); };
      const make = URL.createObjectURL;
      URL.createObjectURL = function (b) { if (b && /^video\//.test(b.type || "")) { window.__blobs.push({ size: b.size, type: b.type, name: b.name || "" }); window.__video = b; } return make.call(URL, b); };
      if (noRecorder) { try { delete window.MediaRecorder; } catch (e) {} window.MediaRecorder = undefined; }
      // every call a canvas makes, with the state it draws in - to tell two drawings apart exactly
      window.__watch = function (canvas) {
        const ctx = canvas.getContext("2d"), log = { on: false, calls: [] };
        ["fill", "stroke", "fillText", "strokeText", "arc", "ellipse", "moveTo", "lineTo", "quadraticCurveTo", "arcTo", "rect", "fillRect", "clearRect", "setTransform", "translate", "scale", "clip", "drawImage", "createRadialGradient", "createLinearGradient"].forEach((m) => {
          const f = ctx[m];
          ctx[m] = function () {
            if (log.on) log.calls.push(m + "(" + Array.prototype.map.call(arguments, (x) => typeof x === "number" ? Math.round(x * 100) / 100 : typeof x === "string" ? x : "·").join(",") + ")" +
              [ctx.globalAlpha.toFixed(4), typeof ctx.fillStyle === "string" ? ctx.fillStyle : "g", typeof ctx.strokeStyle === "string" ? ctx.strokeStyle : "g", ctx.lineWidth.toFixed(3), ctx.lineCap, ctx.lineJoin, ctx.font, ctx.textAlign].join("|"));
            return f.apply(ctx, arguments);
          };
        });
        return log;
      };
    }, !!opts.noRecorder, !!opts.tablet);
    await page.goto(BASE + "manifest.json");
    await page.evaluate((state) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1");
      localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1");
      localStorage.setItem("poolMasterCounter.state.v2", state);
    }, nightState());
    await page.goto(BASE, { waitUntil: "networkidle2" });
    await sleep(900);
    await page.evaluate(() => { const b = document.getElementById("win-banner"); if (b) b.classList.add("hidden"); });
    // ☰ Menu (in ⚙️ Quick settings) › 📝 Day Report › 🧊 The night in 3D
    await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
    await sleep(300);
    await page.evaluate(() => document.querySelector('#board-menu-list button[data-menu-key="menu.dayReport"]').click());
    await sleep(300);
    await page.evaluate(() => document.querySelector('#board-menu-list button[data-menu-key="menu.night3d"]').click());
    await sleep(900);
    if (opts.view === "braid") { await page.evaluate(() => document.querySelector('input[name="night3d-view"][value="braid"]').click()); await sleep(700); }
    return page;
  };
  const page = await open();
  const st = (view, pg) => (pg || page).evaluate((v) => window.PMCNight3d.state()[v], view);
  const play = (view, fn, arg, pg) => (pg || page).evaluate((v, fn, arg) => window.PMCNight3d[v]().player()[fn](arg), view, fn, arg);
  const shot = async (name) => { if (OUT) await (await page.$("#night-3d-panel")).screenshot({ path: path.join(OUT, name) }); };
  const night = await page.evaluate(() => window.PMCNight3d.state().night);
  const idOf = (n) => night.players.find((p) => p.name === n).id;
  // (when p is: js/night-play.js's own time - a scene per match, each part at its own pace; U: where in a
  // scene each part starts - zoom in, who plays, the games, the winners, zoom out)
  const U = await page.evaluate(() => window.PMCNightPlay.U);
  const tAt = (p, view) => play(view || "map", "timeAt", p);
  const seekP = async (view, p, pg) => play(view, "seek", await play(view, "timeAt", p, pg), pg);
  const chips = (view) => page.evaluate((v) => [...document.querySelectorAll("#night3d-" + v + (v === "map" ? " .pmc-nm-chip" : " .pmc-nb-chip"))].map((c) => ({
    name: (v === "map" ? c.querySelector("b") : c.querySelector(".pmc-nb-nm").firstChild).textContent.trim(),
    rating: Number(((c.querySelector(".pmc-nm-q strong") || c.querySelector(".pmc-nb-r")) || {}).textContent),
    stats: (c.querySelector("small") || c.querySelector(".pmc-nb-st")).textContent, now: c.classList.contains("pmc-np-now"), won: c.classList.contains("pmc-np-won") })), view);
  const ui = (view) => page.evaluate((v) => {
    const r = document.getElementById("night3d-" + v), q = (s) => r.querySelector(s);
    return { play: q(".pmc-np-play").textContent, speeds: [...r.querySelectorAll(".pmc-np-speed")].map((b) => b.textContent), ticks: [...r.querySelectorAll(".pmc-np-ticks i")].map((i) => parseFloat(i.style.left)),
      sound: q(".pmc-np-sound").textContent, save: q(".pmc-np-save").textContent, caption: q(".pmc-np-cap").textContent, time: q(".pmc-np-time").textContent, stage: getComputedStyle(q(v === "map" ? ".pmc-nm-view" : ".pmc-nb-stage")).display, video: !q(".pmc-np-video").hidden };
  }, view);
  const by = (list, n) => list.find((c) => c.name === n);
  const cardNow = async (view) => { const x = await st(view || "map"); return x.card ? { a: +x.card.alpha.toFixed(2), k: x.card.k, g: x.card.g, step: x.card.step, title: x.card.title, head: x.card.headline, score: x.card.score, res: x.card.result, rates: x.card.ratings } : null; };
  const cardAt = async (t, view) => { await play(view || "map", "seek", t); return cardNow(view); };

  // ---- 🎬 Replay is gone ----
  const gone = await page.evaluate(() => ({
    chips: [...document.querySelectorAll('input[name="night3d-view"]')].map((i) => i.value), show: !!document.getElementById("night3d-show"), module: typeof window.PMCNightShow,
    files: [...document.querySelectorAll("script[src],link[href]")].map((e) => e.getAttribute("src") || e.getAttribute("href")).filter((s) => /night-(show|play)/.test(s))
  }));
  check("🎬 Replay is gone: two views (" + gone.chips.join(", ") + "), no #night3d-show, no night-show.js or .css - night-play.js loaded", gone.chips.join() === "map,braid" && !gone.show && gone.module === "undefined" && gone.files.length === 1 && /^js\/night-play\.js/.test(gone.files[0]), gone);
  // 👥 the teams' rings (2026-12-05, "each of the player in the same team should share around their id circle a fat border the same color"):
  // a colour per side for the team race (two, not gold), none for one player a side; the key says what the ring is
  // (and its letter - the board's seat as saved: Kim & Jo won as team A, Luc & Bill as B)
  const teamsAt = await page.evaluate(() => ({ teams: window.PMCNight3d.state().map.teams, letters: window.PMCNight3d.state().map.letters, key: [...document.querySelectorAll("#night3d-map .pmc-nm-key span")].map((s) => s.textContent) }));
  check("👥 a ring colour per team - " + JSON.stringify(teamsAt.teams) + ", its letter " + JSON.stringify(teamsAt.letters[3]) + "; the key: \"Coloured ring, A or B: their team\"",
    teamsAt.teams && teamsAt.teams.length === 5 && teamsAt.teams.every((cols, k) => k === 3 ? cols.length === 2 && cols.every((c) => /^#[0-9a-f]{6}$/.test(c) && c !== "#e8b923") && cols[0] !== cols[1] : cols.every((c) => c === null)) &&
    JSON.stringify(teamsAt.letters[3]) === JSON.stringify(night.matches[3].sides.map((s) => s.players.indexOf(idOf("Kim")) !== -1 ? "A" : "B")) &&
    teamsAt.key.indexOf("Coloured ring, A or B: their team") !== -1, teamsAt);
  check("the night: " + night.matches.map((m) => m.game + " " + m.racks.length).join(", ") + " - every game's Ratings kept (" + night.matches.map((m) => m.racks.filter((r) => r.ratings && Object.keys(r.ratings).length).length).join(",") + ")",
    night.matches.length === 5 && night.matches.map((m) => m.racks.length).join() === "3,2,1,3,1" && night.matches.every((m) => m.racks.every((r) => r.ratings && Object.keys(r.ratings).length >= 2)), night.matches.map((m) => ({ game: m.game, racks: m.racks.length, sides: m.sides })));

  // ---- 🗺️ Map at rest ----
  let s = await st("map"), u = await ui("map");
  const scenes = s.play.scenes, marks = s.play.marks, total = s.play.total;
  const games = marks.filter((mk) => mk.g >= 0), pairs = marks.filter((mk) => mk.g < 0);
  const tickEls = await page.evaluate(() => [...document.querySelectorAll("#night3d-map .pmc-np-ticks i")].map((i) => ({ left: parseFloat(i.style.left), pair: i.classList.contains("pmc-np-pair") })));
  const tickOk = tickEls.length === marks.length && tickEls.every((x, i) => near(x.left, 100 * marks[i].t / total, 0.05) && x.pair === (marks[i].g < 0));
  check("🗺️ Map at rest: the whole map (" + s.drawn + " balls), " + u.play + ", a tick per game (" + games.length + ") and a taller one where who plays is said (" + pairs.length + " - not for the same players again), " + u.speeds.join(" ") + ", " + u.sound + ", " + u.save + " - " + u.caption,
    s.reveal === null && s.drawn === s.nodes && /▶ Play/.test(u.play) && tickOk && games.length === 10 && pairs.length === 4 && pairs.map((mk) => mk.k).join() === "0,2,3,4" && u.speeds.join() === "1×,2×,4×" && u.sound === "🔇" && /Save as video/.test(u.save) && u.caption === "▶ Play shows the night game by game, as it happened." && s.play.rest && !s.play.playing && s.shot === null && s.card === null, { s: { drawn: s.drawn, nodes: s.nodes, reveal: s.reveal }, u, tickEls, marks });
  check("...no sound made yet: no AudioContext before ▶ (" + s.play.audio + ")", s.play.audio === "none" && s.play.sounds === 0 && !s.play.sound, s.play.audio);
  // the pacing
  const lens = scenes.map((sc) => sc.end - sc.t), wantD = [[1.2, 3, 14.6, 2.5, 1], [1.2, 0, 8.9, 2.5, 1], [1.2, 3, 3.2, 2.5, 1], [1.2, 9, 14.6, 2.5, 1], [1.2, 3, 3.2, 2.5, 1]];
  const gameLens = games.map((mk, i) => +((i + 1 < games.length && games[i + 1].k === mk.k ? games[i + 1].t : null) - mk.t).toFixed(2)).filter((x) => x > 0);
  check("the pacing: a scene per match - zoom in, who plays (3 s, 9 s with teams, none for the same players again), its games, the last one's winners, zoom out (" + scenes.map((sc) => sc.d.map((d) => d.toFixed(1)).join("+")).join(" | ") + "): " + lens.map((x) => x.toFixed(1)).join(", ") + " s; a game to the next " + [...new Set(gameLens)].join("/") + " s; the night " + total.toFixed(1) + " s at 1× (" + u.time + ")",
    scenes.every((sc, k) => sc.d.every((d, i) => near(d, wantD[k][i]))) && near(scenes[0].t, 0.8) && scenes.every((sc, k) => !k || near(sc.t, scenes[k - 1].end)) && gameLens.every((x) => near(x, 5.7)) && games.every((mk) => near(mk.win - mk.t, 3.2)) && near(total, 88.4) && u.time === "0:00 / 1:28", { scenes, total, time: u.time, gameLens });
  // 👥 the team match's who plays in steps (2026-12-05, "first team players meet in the meeting node, first the winning team, then
  // the new team ... then the nodes draw their arrow to the play ball"): the rings first, then one team, then the other - each its
  // players' lines (line), its join ball (node), its line and arrow to the game (arrow)
  const ins = await page.evaluate(() => { const NP = window.PMCNightPlay, U = NP.U; return [0.1, 0.3, 0.45, 0.57, 0.7, 0.85, 1].map((b) => { const P = NP.phase(3 + U[1] + (U[2] - U[1]) * b, 3); return { b, ring: +P.ring.toFixed(2), ins: P.ins.map((t) => [t.line, t.node, t.arrow].map((x) => +x.toFixed(2))) }; }); });
  const stepOk = (i, a, b) => JSON.stringify(ins[i].ins) === JSON.stringify([a, b]);
  check("👥 the teams come in one at a time: " + ins.map((x) => "b " + x.b + " " + JSON.stringify(x.ins)).join(" · "),
    ins[0].ring > 0 && ins[0].ring < 1 && stepOk(0, [0, 0, 0], [0, 0, 0]) && ins[1].ring === 1 && ins[1].ins[0][0] > 0 && ins[1].ins[0][0] < 1 && stepOk(1, ins[1].ins[0], [0, 0, 0]) &&
    ins[2].ins[0][0] === 1 && ins[2].ins[0][1] === 1 && ins[2].ins[0][2] > 0 && ins[2].ins[0][2] < 1 && stepOk(2, ins[2].ins[0], [0, 0, 0]) &&
    stepOk(3, [1, 1, 1], [0, 0, 0]) && ins[4].ins[1][0] > 0 && ins[4].ins[1][1] === 0 && ins[5].ins[1][1] === 1 && ins[5].ins[1][2] > 0 && stepOk(6, [1, 1, 1], [1, 1, 1]), ins);
  // the drawing at rest, call by call; its picture
  await page.evaluate(() => { window.__mapLog = window.__watch(document.querySelector("#night3d-map canvas")); window.__mapLog.on = true; window.PMCNight3d.map().highlight(null); window.__mapLog.on = false; });
  const restCalls = await page.evaluate(() => window.__mapLog.calls.slice());
  const restPic = await page.evaluate(() => window.PMCNight3d.map().pictureDataUrl());
  const restBalls = s.balls.slice(), restZoom = s.zoom;

  // ---- drawn in steps ----
  const steps = [];
  for (const p of [-0.2, 0.35, 1.3, 2.3, 3.3, 4.3]) {
    await seekP("map", p);
    const x = await st("map");
    steps.push({ p, drawn: x.drawn, reveal: x.reveal, caption: x.play.caption });
  }
  check("drawn in steps: balls drawn " + steps.map((x) => x.drawn).join(" → ") + " of " + s.nodes + " as the night goes on",
    steps.every((x, i) => Math.abs(x.reveal - x.p) < 1e-6 && (i === 0 ? x.drawn === 0 : x.drawn > steps[i - 1].drawn) && x.drawn <= s.nodes) && steps[4].drawn < s.nodes && steps[0].caption === "", steps);

  // ---- the card, step by step through the whole night ----
  const G = (k, g) => games.find((mk) => mk.k === k && mk.g === g), P = (k) => pairs.find((mk) => mk.k === k);
  const seen = [];
  const want = [
    [P(0).t + 0.5, "matched", "Luc  v  Bob", "", "8-Ball · Race to 7"],
    [G(0, 0).t + 0.5, "start", "Game 1", "Luc 0 of 7  ·  Bob 0 of 7"],
    [G(0, 0).t + 2.6, "play", "Game 1", "Luc 0 of 7  ·  Bob 0 of 7"],
    [G(0, 0).win + 0.5, "win", "Luc wins!", "Luc 1 of 7  ·  Bob 0 of 7"],
    [G(0, 1).t + 0.5, "start", "Game 2", "Luc 1 of 7  ·  Bob 0 of 7"],
    [G(0, 1).win + 0.5, "win", "Bob wins!", "Luc 1 of 7  ·  Bob 1 of 7"],
    [G(0, 2).t + 0.5, "start", "Game 3", "Luc 1 of 7  ·  Bob 1 of 7"],
    [G(0, 2).win + 0.5, "win", "Luc wins!", "Luc 2 of 7  ·  Bob 1 of 7"],
    [scenes[1].t + 1.6, "start", "Game 1", "Luc 0  ·  Bob 0", "9-Ball"],
    [G(1, 0).win + 0.5, "win", "Bob wins!", "Luc 0  ·  Bob 1"],
    [G(1, 1).t + 0.5, "start", "Game 2", "Luc 0  ·  Bob 1"],
    [G(1, 1).win + 0.5, "win", "Luc wins!", "Luc 1  ·  Bob 1"],
    [P(2).t + 0.5, "matched", "Bob sits, Bill is now playing Luc", "", "9-Ball"],
    [G(2, 0).t + 0.5, "start", "Game 1", "Luc 0  ·  Bill 0"],
    [G(2, 0).win + 0.5, "win", "Luc wins!", "Luc 1  ·  Bill 0"],
    [P(3).t + 0.5, "matched", "Kim & Jo are now playing Luc & Bill", "", "9-Ball · Race to 2"],
    [G(3, 0).t + 0.5, "start", "Game 1", "Kim & Jo 0 of 2  ·  Luc & Bill 0 of 2"],
    [G(3, 0).win + 0.5, "win", "Kim & Jo win!", "Kim & Jo 1 of 2  ·  Luc & Bill 0 of 2"],
    [G(3, 1).win + 0.5, "win", "Luc & Bill win!", "Kim & Jo 1 of 2  ·  Luc & Bill 1 of 2"],
    [G(3, 2).t + 0.5, "start", "Game 3", "Kim & Jo 1 of 2  ·  Luc & Bill 1 of 2"],
    [G(3, 2).win + 0.5, "win", "Kim & Jo win the race to 2!", "Kim & Jo 2 of 2  ·  Luc & Bill 1 of 2"],
    [P(4).t + 0.5, "matched", "Jo & Luc & Bill sit, Ann is now playing Kim", "", "Straight Pool"],
    [G(4, 0).t + 0.5, "start", "Game 1", "Kim 0  ·  Ann 0"],
    [G(4, 0).win + 0.5, "win", "Kim wins 50–32!", "Kim 1  ·  Ann 0"]
  ];
  for (const w of want) {
    const cd = await cardAt(w[0]);
    seen.push(cd);
    if (OUT && w === want[0]) await shot("night_play_card_matched.png");
    if (OUT && w === want[4]) await shot("night_play_card_game2_start.png");
    if (OUT && w === want[12]) await shot("night_play_card_bob_sits.png");
  }
  const bad = want.map((w, i) => ({ w, c: seen[i] })).filter((x) => !x.c || x.c.step !== x.w[1] || x.c.head !== x.w[2] || x.c.score !== x.w[3] || (x.w[4] !== undefined && x.c.title !== x.w[4]) || x.c.a < 0.99 || (x.w[1] === "win") !== (x.c.res === x.w[2]));
  check("the card, game by game (" + want.length + " moments): " + seen.slice(0, 8).map((c) => c && (c.head + (c.score ? " / " + c.score : ""))).join(" → ") + " … " + seen.slice(12).map((c) => c && c.head).filter((h, i, a) => a.indexOf(h) === i).join(" → "), bad.length === 0, bad);
  // 👑 the winners crowned as each game is won (2026-12-05, "a little crown on the head of the winners in the animation"), gone as
  // the next one starts; 💨 who sits after the match before shrinking and popping out as who plays is said (the same day: "the
  // loser who goes to standby shrink and pop out")
  const mapAt = async (t) => { await play("map", "seek", t); return page.evaluate(() => { const x = window.PMCNight3d.map().state(); return { crown: x.crown, sitting: x.sitting }; }); };
  const g0 = games[0], m0 = night.matches[g0.k], won0 = m0.sides[m0.racks[0].winner].players;
  const crownWin = await mapAt(g0.win + 0.6), crownPlay = await mapAt(g0.t + 2.4), crownNext = await mapAt(games[1].t + 0.3);
  check("👑 the crown: on " + JSON.stringify(crownWin.crown && crownWin.crown.ids) + " as game 1 is won (its winners " + JSON.stringify(won0) + "), none as it's played (" + JSON.stringify(crownPlay.crown) + ") or as game 2 starts (" + JSON.stringify(crownNext.crown) + ")",
    crownWin.crown && crownWin.crown.k === g0.k && JSON.stringify(crownWin.crown.ids.slice().sort()) === JSON.stringify(won0.slice().sort()) && crownPlay.crown === null && crownNext.crown === null, { crownWin, crownPlay, crownNext });
  const kSit = night.matches.findIndex((m, k) => k > 0 && scenes[k].d[1] > 0 && night.matches[k - 1].sides.some((sd) => sd.players.some((id) => !m.sides.some((x) => x.players.indexOf(id) !== -1))));
  const sat = kSit > 0 ? [].concat(...night.matches[kSit - 1].sides.map((sd) => sd.players)).filter((id) => !night.matches[kSit].sides.some((x) => x.players.indexOf(id) !== -1)) : [];
  const sitAt = kSit > 0 ? await mapAt(scenes[kSit].t + scenes[kSit].d[0] + 0.4) : null, sitDone = kSit > 0 ? await mapAt(scenes[kSit].t + scenes[kSit].d[0] + scenes[kSit].d[1] * 0.8) : null;
  check("💨 match " + (kSit + 1) + ": " + JSON.stringify(sitAt && sitAt.sitting) + " going to sit as who plays is said (" + JSON.stringify(sat) + "), done by its end (" + JSON.stringify(sitDone && sitDone.sitting) + ")",
    kSit > 0 && sat.length > 0 && sitAt.sitting && sitAt.sitting.k === kSit && JSON.stringify(sitAt.sitting.ids.slice().sort()) === JSON.stringify(sat.slice().sort()) && sitAt.sitting.s > 0 && sitAt.sitting.s < 1 && sitDone.sitting === null, { kSit, sat, sitAt, sitDone });
  // a winning moment: the screenshot, the gold
  await play("map", "seek", G(0, 0).win + 0.25);
  await shot("night_play_card_luc_wins.png");
  // every moment of the night: no winner before its game is won, never "0 – 0", "of" only in a race
  const sweep = await page.evaluate(() => {
    const NP = window.PMCNightPlay, night = window.PMCNight3d.state().night, pl = window.PMCNight3d.map().player(), st = pl.state(), c = document.createElement("canvas").getContext("2d");
    const out = { looked: 0, early: [], dash: [], ofWrong: [], capEarly: [] };
    for (let p = 0.0007; p < night.matches.length; p += 0.0013) {
      const cd = NP.card(c, night, p, { x: 0, y: 0, w: 1100, h: 520 }, {}), cap = NP.caption(night, p), t = pl.timeAt(p);
      if (!cd) continue;
      out.looked++;
      const mk = st.marks.find((m) => m.k === cd.k && m.g === cd.g), race = night.matches[cd.k].racks[cd.g].raceTarget > 1;
      if ((cd.result || /wins?!|wins? .*!/.test(cd.headline)) && !(mk && t >= mk.win - 1e-6)) out.early.push({ p, t, k: cd.k, g: cd.g, head: cd.headline });
      if (cap && cap.won && !(mk && t >= mk.win - 1e-6)) out.capEarly.push({ p, t, won: cap.won });
      if (/\d\s*[–-]\s*\d/.test(cd.score)) out.dash.push({ p, score: cd.score });
      if (cd.score && race !== / of \d/.test(cd.score)) out.ofWrong.push({ p, score: cd.score, race });
    }
    return out;
  });
  check("every moment of the night looked at (" + sweep.looked + "): no winner on the card or in the caption before the game's winning moment, never \"0 – 0\", \"N of 7\" in a race and plain wins otherwise",
    sweep.looked > 3000 && !sweep.early.length && !sweep.capEarly.length && !sweep.dash.length && !sweep.ofWrong.length, { early: sweep.early.slice(0, 5), capEarly: sweep.capEarly.slice(0, 5), dash: sweep.dash.slice(0, 5), ofWrong: sweep.ofWrong.slice(0, 5) });

  // ---- the caption ----
  await play("map", "seek", G(0, 1).t + 0.5);
  const c1 = await st("map");
  await play("map", "seek", G(0, 1).win + 0.4);
  const c2 = await st("map");
  const time2 = await page.evaluate((iso) => new Date(iso).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" }), night.matches[0].racks[1].endedAt);
  check("the caption: " + c1.play.caption + ", then … " + c2.play.caption.split(" · ").pop() + " (game 2's own time, " + time2 + ")",
    c1.play.caption === "Game 2 · 8-Ball · " + time2 + " · Luc v Bob" && c2.play.caption === c1.play.caption + " · 🏆 Bob wins!", { c1: c1.play.caption, c2: c2.play.caption, time2 });

  // ---- the chips: game by game ----
  const rk = (k, g, n) => night.matches[k].racks[g].ratings[idOf(n)];
  await play("map", "seek", G(0, 1).t + 0.5);
  const chStart = await chips("map");
  await play("map", "seek", G(0, 1).win + 1.6);
  const chWon = await chips("map");
  await play("map", "seek", G(0, 2).t + 0.5);
  const chNext = await chips("map");
  check("the chips, game by game: game 2 starting - Luc " + by(chStart, "Luc").rating + " (" + by(chStart, "Luc").stats + "), Bob " + by(chStart, "Bob").rating + ", both lit; Bob's win - Bob " + by(chWon, "Bob").rating + " in gold (" + by(chWon, "Bob").stats + "), Luc " + by(chWon, "Luc").rating + "; game 3 starting - nobody gold",
    by(chStart, "Luc").rating === rk(0, 0, "Luc") && by(chStart, "Bob").rating === rk(0, 0, "Bob") && by(chStart, "Luc").stats === "1 played · 1 won" && by(chStart, "Bob").stats === "1 played · 0 won" && by(chStart, "Luc").now && by(chStart, "Bob").now && !by(chStart, "Kim").now && !by(chStart, "Luc").won
    && by(chWon, "Bob").rating === rk(0, 1, "Bob") && by(chWon, "Luc").rating === rk(0, 1, "Luc") && by(chWon, "Bob").won && !by(chWon, "Luc").won && by(chWon, "Bob").stats === "2 played · 1 won"
    && !by(chNext, "Bob").won && !by(chNext, "Luc").won && by(chNext, "Bob").now && rk(0, 1, "Bob") !== rk(0, 0, "Bob"), { chStart, chWon, chNext, r: [rk(0, 0, "Luc"), rk(0, 0, "Bob"), rk(0, 1, "Luc"), rk(0, 1, "Bob")] });
  // the card's Ratings line: before the game, then moving to its own with + / −
  const rStart = (await cardAt(G(0, 1).t + 0.5)).rates, rWon = (await cardAt(G(0, 1).win + 1.6)).rates, dB = rk(0, 1, "Bob") - rk(0, 0, "Bob");
  check("...and on the card: \"" + rStart + "\" as game 2 starts, \"" + rWon + "\" once Bob has won it",
    rStart === "Rating: Luc " + rk(0, 0, "Luc") + "  ·  Bob " + rk(0, 0, "Bob") && rWon.indexOf("Bob " + rk(0, 1, "Bob") + " " + (dB > 0 ? "▲" + dB : "▼" + -dB)) !== -1, { rStart, rWon });

  // ---- the zoom (match 3) ----
  const sc2 = scenes[2], zs = [];
  for (const t of [sc2.t - 0.01, sc2.t + 0.6, sc2.t + 1.25, sc2.t + 6, sc2.end - 0.5, sc2.end - 0.02]) {
    await play("map", "seek", t);
    const x = await st("map");
    zs.push({ t: +t.toFixed(2), w: x.shot ? +x.shot.w.toFixed(3) : 0, zoom: x.shot ? +x.shot.zoom.toFixed(2) : restZoom, ball: x.balls[2] ? +x.balls[2].toFixed(1) : 0, yaw: x.yaw, z: x.zoom });
  }
  await play("map", "seek", sc2.t + 2);
  await shot("night_play_map_close.png");
  check("the zoom (match 3): the camera glides in (w " + zs.map((z) => z.w).join(" → ") + ", zoom " + zs.map((z) => z.zoom).join(" → ") + "), its ball drawn " + (zs[2].ball / restBalls[2]).toFixed(1) + "× as large as at rest (" + restBalls[2].toFixed(1) + " → " + zs[2].ball + " px) and held there, then back out (" + zs[4].ball + ", " + zs[5].ball + ") - the map's own camera left as it was",
    zs[0].w === 0 && zs[1].w > 0.05 && zs[1].w < 0.95 && zs[2].w === 1 && zs[3].w === 1 && zs[4].w > 0.05 && zs[4].w < 0.95 && zs[5].w < 0.02 && zs[1].zoom > restZoom && zs[1].zoom < zs[2].zoom
    && zs[2].ball > 1.5 * restBalls[2] && zs[3].ball === zs[2].ball && zs[4].ball < zs[2].ball && zs[4].ball > restBalls[2] && near(zs[5].ball, restBalls[2], 0.3)
    && zs.every((z) => z.yaw === s.yaw && z.z === restZoom), { zs, restBalls, restZoom });
  // the same match close up all through its games (match 1: from its first game to its last's winners)
  const held = [];
  for (const t of [G(0, 0).t + 0.3, G(0, 1).win + 0.3, G(0, 2).t + 1, G(0, 2).win + 2]) { await play("map", "seek", t); const x = await st("map"); held.push(x.shot ? +x.shot.w.toFixed(3) : 0); }
  check("...and held close up from a match's first game to its last one's winners (match 1: " + held.join(", ") + ")", held.every((w) => w === 1), held);

  // ---- the card's holds (match 3: Bob sits, Bill plays Luc) ----
  const hold = [];
  for (const dt of [1.22, 4.15, 4.25, 6.3, 7.45, 9.8, sc2.end - sc2.t - 0.4, sc2.end - sc2.t + 0.01]) hold.push(Object.assign({ dt }, await cardAt(sc2.t + dt)));
  check("the card's holds (match 3): \"" + hold[0].head + "\" up from the end of the zoom (" + hold[0].a + ") for 3 s, \"" + hold[2].head + "\" " + hold[2].score + " for 2 s, its play (" + hold[3].step + ") 1.2 s, \"" + hold[4].head + "\" for 2.5 s, fading as it zooms out (" + hold[6].a + ")",
    hold[0].k === 2 && hold[0].a >= 0.99 && hold[0].step === "matched" && hold[1].step === "matched" && hold[1].a === 1 && hold[2].step === "start" && hold[2].head === "Game 1" && hold[3].step === "play"
    && hold[4].step === "win" && hold[4].head === "Luc wins!" && hold[5].step === "win" && hold[5].a === 1 && hold[6].a < 0.5 && hold[7].k === 3 && hold[7].a === 0, hold);
  // drawn on the canvas
  await play("map", "seek", G(0, 1).win + 0.3);
  const wonCalls = await page.evaluate(() => { window.__mapLog.calls = []; window.__mapLog.on = true; window.PMCNight3d.map().highlight(null); window.__mapLog.on = false; return window.__mapLog.calls.slice(); });
  const texts = wonCalls.filter((c) => /^fillText/.test(c)).map((c) => c.slice(9, c.indexOf(",")));
  const goldRays = wonCalls.filter((c) => /^stroke\(\)/.test(c) && /\|#e8b923\|/.test(c)).length, flash = wonCalls.filter((c) => /^createRadialGradient/.test(c)).length;
  check("...drawn on the canvas as Bob wins game 2: " + ["8-Ball · Race to 7", "Bob wins!", "Luc", " 1 of 7", "  ·  ", "Bob", "Rating: "].map((x) => JSON.stringify(x)).join(" ") + " and a ▲ / ▼; a gold flash and rays (" + goldRays + " gold strokes)",
    ["8-Ball · Race to 7", "Bob wins!", "Luc", " 1 of 7", "  ·  ", "Bob", "Rating: "].every((x) => texts.includes(x)) && texts.some((x) => /^[▲▼]\d+$/.test(x)) && goldRays >= 18 && flash >= 1, { texts: texts.filter((x) => !/^\d+$/.test(x)).slice(-40), goldRays, flash });

  // ---- ▶ / 🔇 / ⏸, the sounds, 4×, the timeline ----
  await play("map", "seek", 0);
  await page.click("#night3d-map .pmc-np-play");
  await sleep(1700);
  const playing = await st("map"), pu = await ui("map");
  check("▶ plays (t " + playing.play.t.toFixed(2) + "): the sound made in that tap (" + playing.play.audio + "), on at the app's volume (" + pu.sound + "), " + playing.play.sounds + " sound heard; " + pu.play + " - " + pu.caption,
    playing.play.playing && playing.play.t > 1 && playing.play.audio === "running" && playing.play.sound && pu.sound === "🔊" && playing.play.sounds >= 1 && /Pause/.test(pu.play) && /^Game 1 · 8-Ball · .* · Luc v Bob$/.test(pu.caption), { playing: playing.play, pu });
  await page.click("#night3d-map .pmc-np-sound");
  const muted = await st("map");
  await page.click("#night3d-map .pmc-np-play");
  const paused = await st("map");
  await sleep(500);
  const still = await st("map");
  check("🔇 mutes it; ⏸ stops it where it is (t " + paused.play.t.toFixed(2) + ")", !muted.play.sound && (await ui("map")).sound === "🔇" && !paused.play.playing && Math.abs(still.play.t - paused.play.t) < 1e-6 && !paused.play.rest, { muted: muted.play.sound, paused: paused.play.t });
  await page.click("#night3d-map .pmc-np-sound"); // (on again)
  // match 1's three games, played through at 4×: a click as each starts, the bells as each is won
  await page.evaluate(() => [...document.querySelectorAll("#night3d-map .pmc-np-speed")].find((b) => b.textContent === "4×").click());
  await play("map", "seek", G(0, 0).t - 0.1);
  const before6 = (await st("map")).play.sounds;
  await page.click("#night3d-map .pmc-np-play");
  const by6 = Date.now() + 9000;
  while (Date.now() < by6 && (await st("map")).play.t < G(0, 2).win + 0.4) await sleep(25);
  await page.click("#night3d-map .pmc-np-play");
  const after6 = await st("map");
  check("...a click as each game starts and the bells as each is won: " + (after6.play.sounds - before6) + " heard through match 1's three games (t " + (G(0, 0).t - 0.1).toFixed(2) + " → " + after6.play.t.toFixed(2) + ")", after6.play.sounds - before6 === 6 && after6.play.t < G(0, 2).win + 2, { before6, after: after6.play.t, sounds: after6.play.sounds });
  const t0 = (await st("map")).play.t;
  await page.click("#night3d-map .pmc-np-play");
  await sleep(600);
  await page.click("#night3d-map .pmc-np-play");
  const fast = await st("map");
  check("4×: faster (" + (fast.play.t - t0).toFixed(2) + " s of the night in 0.6 s)", fast.play.speed === 4 && fast.play.t - t0 > 1.4, fast.play.t);
  await page.evaluate(() => [...document.querySelectorAll("#night3d-map .pmc-np-speed")].find((b) => b.textContent === "1×").click());
  const track = await page.evaluate(() => { const r = document.querySelector("#night3d-map .pmc-np-track").getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; });
  await page.mouse.click(track.x + track.w * 0.5, track.y);
  const tapped = await st("map");
  await page.mouse.move(track.x + track.w * 0.2, track.y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.w * 0.55, track.y, { steps: 5 });
  const dragging = await st("map");
  await page.mouse.move(track.x + track.w * 0.8, track.y, { steps: 5 });
  await page.mouse.up();
  const dragged = await st("map");
  check("the timeline: a tap at half way jumps there (t " + tapped.play.t.toFixed(2) + " of " + total.toFixed(1) + "), a drag goes along with it (" + dragging.play.t.toFixed(2) + " → " + dragged.play.t.toFixed(2) + ")",
    Math.abs(tapped.play.t - total / 2) < 1.2 && !tapped.play.rest && tapped.reveal !== null && Math.abs(dragging.play.t - total * 0.55) < 1.5 && Math.abs(dragged.play.t - total * 0.8) < 1.5, { tapped: tapped.play.t, dragging: dragging.play.t, dragged: dragged.play.t });
  await play("map", "seek", G(0, 0).t + 1);
  await page.focus("#night3d-map .pmc-np-track");
  const keys = [];
  for (const k of ["ArrowRight", "ArrowRight", "ArrowLeft"]) { await page.keyboard.press(k); keys.push(await cardNow()); }
  await play("map", "seek", G(1, 1).win + 1);
  await page.keyboard.press("ArrowRight");
  keys.push(await cardNow());
  check("...→ / ← go game to game: " + keys.map((c) => c.head).join(" → ") + " (→ from match 2's last game: who plays next)",
    keys[0].head === "Game 2" && keys[0].k === 0 && keys[0].step === "start" && keys[1].head === "Game 3" && keys[2].head === "Game 2" && keys[3].step === "matched" && keys[3].head === "Bob sits, Bill is now playing Luc", keys);

  // ---- 🖼️ halfway: the whole map all the same ----
  await seekP("map", 1.5);
  const halfPic = await page.evaluate(() => { const before = window.PMCNight3d.state().map.reveal, url = window.PMCNight3d.map().pictureDataUrl(), after = window.PMCNight3d.state().map; return { url, before, after: after.reveal, card: !!after.card }; });
  check("🖼️ Save as picture halfway (a match close up): the whole map, the very same picture as at rest (" + Math.round(halfPic.url.length / 1024) + " KB) - and the drawing goes on where it was", /^data:image\/png/.test(halfPic.url) && halfPic.url === restPic && halfPic.after === halfPic.before && halfPic.before !== null && halfPic.card, { before: halfPic.before, after: halfPic.after, same: halfPic.url === restPic });

  // ---- a drag while it plays: the camera taken where it is ----
  await play("map", "seek", sc2.t + 2);
  const guided = await st("map");
  await page.click("#night3d-map .pmc-np-play");
  await sleep(150);
  const box0 = await page.evaluate(() => { const c = document.querySelector("#night3d-map canvas"); c.scrollIntoView({ block: "center" }); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await page.mouse.move(box0.x + box0.w * 0.7, box0.y + box0.h * 0.8);
  await page.mouse.down();
  await page.mouse.move(box0.x + box0.w * 0.7 + 100, box0.y + box0.h * 0.8, { steps: 5 });
  await page.mouse.up();
  const took = await st("map");
  await sleep(500);
  const goesOn = await st("map");
  await page.click("#night3d-map .pmc-np-play"); // ⏸
  check("a drag while it plays: the camera taken from the close-up (zoom " + guided.shot.zoom.toFixed(2) + " → " + took.zoom.toFixed(2) + ", turned " + (took.yaw - guided.shot.yaw).toFixed(2) + "), no guidance after it, ▶ going on (t " + took.play.t.toFixed(2) + " → " + goesOn.play.t.toFixed(2) + ") with its card",
    guided.shot.w === 1 && took.guide === false && took.shot === null && near(took.zoom, guided.shot.zoom, 0.02) && took.zoom > restZoom * 1.3 && Math.abs(took.yaw - (guided.shot.yaw - 0.8)) < 0.2 && took.view === ""
    && goesOn.play.playing && goesOn.play.t > took.play.t + 0.3 && goesOn.card && goesOn.card.alpha === 1 && goesOn.shot === null, { guided: guided.shot, took: { zoom: took.zoom, yaw: took.yaw, guide: took.guide }, goesOn: { t: goesOn.play.t, card: goesOn.card, shot: goesOn.shot } });
  await page.click("#night3d-map .pmc-nm-tools button:last-child"); // ⟲
  const regained = await st("map");
  check("...⟲: the ready view again, ▶ guiding the camera again (w " + (regained.shot ? regained.shot.w : 0) + ")", regained.guide === true && regained.view === "3d" && regained.shot && regained.shot.w === 1 && near(regained.zoom, restZoom, 1e-6), { guide: regained.guide, view: regained.view, shot: regained.shot });

  // ---- played to its end ----
  await play("map", "seek", total - 2);
  await page.evaluate(() => { window.__mapLog.calls = []; window.__mapLog.on = true; });
  await page.click("#night3d-map .pmc-np-play");
  const endBy = Date.now() + 4000;
  while (Date.now() < endBy && (await st("map")).play.playing) await sleep(100);
  const endCalls = await page.evaluate(() => { window.__mapLog.on = false; const c = window.__mapLog.calls, i = c.map((x) => x.indexOf("setTransform(")).lastIndexOf(0); return c.slice(i); });
  const ended = await st("map"), eu = await ui("map");
  const firstDiff = endCalls.findIndex((x, i) => x !== restCalls[i]);
  check("played to its end: at rest, the whole map again (" + ended.drawn + " balls, no close-up, no card), " + eu.caption.slice(0, 40) + "…", ended.reveal === null && ended.play.rest && !ended.play.playing && ended.drawn === s.nodes && ended.shot === null && ended.card === null && /Play shows/.test(eu.caption), { ended: { reveal: ended.reveal, drawn: ended.drawn }, eu });
  check("...the very same drawing as before ▶: " + endCalls.length + " canvas calls, every one alike", endCalls.length > 300 && endCalls.length === restCalls.length && firstDiff === -1, { lengths: [endCalls.length, restCalls.length], firstDiff, a: restCalls[firstDiff], b: endCalls[firstDiff] });
  const endChips = await chips("map");
  check("...the chips as the day ended (" + endChips.map((c) => c.name + " " + c.rating).join(", ") + ")", night.players.every((p) => { const c = by(endChips, p.name); return c.rating === p.rating && c.stats === p.played + " played · " + p.won + " won" && !c.now && !c.won; }), endChips);
  // still a map to turn, follow and tap
  const box = await page.evaluate(() => { const c = document.querySelector("#night3d-map canvas"); c.scrollIntoView({ block: "center" }); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  const before = await st("map");
  await page.mouse.move(box.x + box.w * 0.5, box.y + box.h * 0.75);
  await page.mouse.down();
  await page.mouse.move(box.x + box.w * 0.5 + 120, box.y + box.h * 0.75 - 40, { steps: 6 });
  await page.mouse.up();
  await sleep(400);
  await page.click("#night3d-map .pmc-nm-chip");
  const turned = await st("map");
  const box2 = await page.evaluate(() => { const c = document.querySelector("#night3d-map canvas"); c.scrollIntoView({ block: "center" }); const r = c.getBoundingClientRect(); return { x: r.left, y: r.top }; });
  const spot = await page.evaluate(() => window.PMCNight3d.map().spots().find((x) => x.match === 3));
  await page.mouse.click(box2.x + spot.x, box2.y + spot.y);
  await sleep(300);
  const info = await page.evaluate(() => document.querySelector("#night3d-map .pmc-nm-info").textContent);
  check("...turned by a drag, a player followed from their chip, match 4's ball tapped for its words", turned.yaw !== before.yaw && turned.highlight === night.players[0].id && (await st("map")).selected === 3 && /Match 4/.test(info) && /Won by Kim & Jo/.test(info) && turned.shot === null, { before: before.yaw, turned: { yaw: turned.yaw, highlight: turned.highlight }, info });
  await page.click("#night3d-map .pmc-nm-chip");

  // ---- 🧵 The whole night ----
  await page.evaluate(() => document.querySelector('input[name="night3d-view"][value="braid"]').click());
  await sleep(800);
  let b = await st("braid");
  check("🧵 The whole night at rest: every block (" + b.blocks + "), its own ▶ Play, " + (await ui("braid")).caption.slice(0, 30) + "…", b.reveal === null && b.blocks === 5 && b.play.rest && b.look === null && /Play shows/.test((await ui("braid")).caption), { reveal: b.reveal, blocks: b.blocks });
  await page.evaluate(() => { window.__braidLog = window.__watch(document.querySelector("#night3d-braid canvas")); window.__braidLog.on = true; window.PMCNight3d.braid().highlight(null); window.__braidLog.on = false; });
  const braidRest = await page.evaluate(() => window.__braidLog.calls.slice());
  const bsteps = [];
  for (const p of [-0.2, 0.35, 1.35, 2.35, 3.35, 4.35]) {
    await seekP("braid", p);
    const x = await st("braid");
    bsteps.push({ p, blocks: x.blocks, caption: x.play.caption });
  }
  check("...drawn in steps: blocks " + bsteps.map((x) => x.blocks).join(" → ") + ", the caption with them (" + bsteps[3].caption + ")",
    bsteps.map((x) => x.blocks).join() === "0,1,2,3,4,5" && /^Game 1 · 9-Ball · .* · Luc v Bill/.test(bsteps[3].caption) && /^Game 1 · Straight Pool · .* · Kim v Ann/.test(bsteps[5].caption), bsteps);
  const bz = [];
  for (const t of [sc2.t - 0.01, sc2.t + 0.6, sc2.t + 3, sc2.end - 0.02]) { await play("braid", "seek", t); const x = await st("braid"); bz.push(x.look ? +x.look.s.toFixed(2) : 1); }
  await play("braid", "seek", G(0, 1).win + 0.6);
  const bMid = await st("braid");
  await page.evaluate(() => { window.__braidLog.calls = []; window.__braidLog.on = true; window.PMCNight3d.braid().highlight(null); window.__braidLog.on = false; });
  const bCalls = await page.evaluate(() => window.__braidLog.calls.filter((c) => /^fillText/.test(c)).map((c) => c.slice(9, c.indexOf(","))));
  await play("braid", "seek", G(0, 1).win + 0.3);
  await shot("night_play_braid_win.png");
  check("...each block close up (match 3 drawn " + bz.join(" → ") + "× its size), the card over it (match 1, Bob's win: \"" + bMid.card.headline + "\" / \"" + bMid.card.score + "\"), its plate counting (1 1)",
    bz[0] === 1 && bz[1] > 1.05 && bz[1] < bz[2] && bz[2] >= 1.4 && bz[3] < 1.02 && bMid.look.k === 0 && bMid.card.headline === "Bob wins!" && bMid.card.score === "Luc 1 of 7  ·  Bob 1 of 7" && bCalls.includes("Bob wins!") && bCalls.filter((x) => x === "1").length >= 2, { bz, card: bMid.card, look: bMid.look, bCalls: bCalls.slice(-30) });
  await play("braid", "seek", G(2, 0).win + 1.6);
  const bch = await chips("braid");
  check("...its chips: Luc " + by(bch, "Luc").rating + " (" + by(bch, "Luc").stats + ") in gold, Bill lit", by(bch, "Luc").rating === rk(2, 0, "Luc") && by(bch, "Luc").stats === "6 played · 4 won" && by(bch, "Luc").won && by(bch, "Bill").now && !by(bch, "Kim").now, bch);
  await play("braid", "seek", total - 1.2);
  await page.evaluate(() => { window.__braidLog.calls = []; window.__braidLog.on = true; });
  await page.click("#night3d-braid .pmc-np-play");
  const bEndBy = Date.now() + 4000;
  while (Date.now() < bEndBy && (await st("braid")).play.playing) await sleep(100);
  const braidEnd = await page.evaluate(() => { window.__braidLog.on = false; const c = window.__braidLog.calls, i = c.map((x) => x.indexOf("setTransform(")).lastIndexOf(0); return c.slice(i); });
  b = await st("braid");
  const bDiff = braidEnd.findIndex((x, i) => x !== braidRest[i]);
  check("...played to its end: the whole braid again, the very same drawing as before ▶ (" + braidEnd.length + " canvas calls)", b.reveal === null && b.blocks === 5 && b.play.rest && b.look === null && braidEnd.length > 300 && braidEnd.length === braidRest.length && bDiff === -1, { lengths: [braidEnd.length, braidRest.length], bDiff, a: braidRest[bDiff], b: braidEnd[bDiff] });

  // ---- 🎞️ Save as video, each view ----
  const fileCheck = (pg) => pg.evaluate(async () => {
    const buf = new Uint8Array(await window.__video.arrayBuffer()), head = buf.subarray(0, Math.min(buf.length, 262144));
    let s = "";
    for (let i = 0; i < head.length; i += 32768) s += String.fromCharCode.apply(null, head.subarray(i, i + 32768));
    return { size: buf.length, video: /vide|V_VP8|V_VP9|V_MPEG4|avc1/.test(s), audio: /soun|A_OPUS|A_AAC|mp4a|Opus/.test(s) };
  });
  const keep = async (pg, name) => {
    if (!OUT) return null;
    const b64 = await pg.evaluate(async () => { const buf = new Uint8Array(await window.__video.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode.apply(null, buf.subarray(i, i + 32768)); return btoa(s); });
    const file = path.join(OUT, name);
    fs.writeFileSync(file, Buffer.from(b64, "base64"));
    try { return execFileSync("/opt/homebrew/bin/ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim().split("\n").join(" / "); } catch (e) { return "no ffprobe"; }
  };
  for (const view of ["map", "braid"]) {
    await page.evaluate((v) => { document.querySelector('input[name="night3d-view"][value="' + v + '"]').click(); window.__downloads.length = 0; window.__blobs.length = 0; }, view);
    await sleep(600);
    const film0 = (await st(view)).filmed;
    await page.evaluate((v) => [...document.querySelectorAll("#night3d-" + v + " .pmc-np-speed")].find((x) => x.textContent === "4×").click(), view);
    await page.click("#night3d-" + view + " .pmc-np-save");
    await sleep(1300);
    const mid = await st(view), mu = await ui(view);
    const midMsg = await page.evaluate((v) => ({ msg: document.querySelector("#night3d-" + v + " .pmc-np-msg").textContent, btn: document.querySelector("#night3d-" + v + " .pmc-np-xbtn").textContent, playOff: document.querySelector("#night3d-" + v + " .pmc-np-play").disabled }), view);
    if (OUT) await shot("night_play_" + view + "_recording.png");
    check("🎞️ Save as video (" + view + "): played from the start into a 1280x720 frame in place of the picture - " + midMsg.msg,
      mid.play.exporting && mid.play.playing && mid.play.progress > 0 && mid.play.videoSize.join("x") === "1280x720" && mu.stage === "none" && mu.video && /Recording the video… \d+%/.test(midMsg.msg) && midMsg.btn === "Cancel" && midMsg.playOff, { mid: mid.play.exporting, mu, midMsg });
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline && !(await page.evaluate(() => window.__downloads.length))) await sleep(300);
    const saved = await page.evaluate((v) => ({ downloads: window.__downloads.slice(), blobs: window.__blobs.slice(), toast: (document.getElementById("page-toast") || {}).textContent || "", msg: document.querySelector("#night3d-" + v + " .pmc-np-msg").textContent }), view);
    const after = await st(view), au = await ui(view), file = saved.downloads.length ? await fileCheck(page) : {};
    const probe = saved.downloads.length ? await keep(page, saved.downloads[0].name) : null;
    const film = { frames: after.filmed.frames - film0.frames, close: after.filmed.close - film0.close, cards: after.filmed.cards - film0.cards };
    check("...each match close up with its card as it plays (" + film.close + " of " + film.frames + " frames close up, " + film.cards + " with the card up)", film.frames > 200 && film.close > film.frames * 0.5 && film.cards > film.frames * 0.5, film);
    check("...then a video handed to the app: " + JSON.stringify(saved.blobs[0]) + " as " + (saved.downloads[0] || {}).name + " - a video track and an audio track" + (probe ? " (ffprobe: " + probe + ")" : ""),
      saved.downloads.length === 1 && saved.blobs.length === 1 && saved.blobs[0].size > 20000 && /^video\/(mp4|webm)/.test(saved.blobs[0].type) && new RegExp("^pool-master-counter-night-" + DAY + "-" + view + "\\.(mp4|webm)$").test(saved.downloads[0].name)
      && file.video && file.audio && after.play.video && after.play.video.audio && (!probe || probe === "no ffprobe" || /audio/.test(probe)), { saved, file, probe });
    check("...with its sounds (" + (after.play.video || {}).sounds + " made while it played: 5 matches, 10 games starting, 10 won, the end), said so (" + saved.toast + " / " + saved.msg + "), the view back at rest", after.play.video && after.play.video.sounds >= 24 && /Video saved: pool-master-counter-night-/.test(saved.toast) && /Video ready: [\d.]+ MB/.test(saved.msg)
      && !after.play.exporting && after.play.rest && after.reveal === null && au.stage !== "none" && !au.video, { after: after.play.video, au, saved });
  }
  // Cancel midway: nothing saved
  await page.click("#night3d-braid .pmc-np-save");
  await sleep(900);
  await page.click("#night3d-braid .pmc-np-xbtn");
  await sleep(900);
  const cancelled = await page.evaluate(() => ({ downloads: window.__downloads.length, msg: document.querySelector("#night3d-braid .pmc-np-msg").textContent }));
  const afterCancel = await st("braid");
  check("...Cancel midway: stopped, nothing saved (" + cancelled.msg + "), the whole braid back", cancelled.downloads === 1 && /Video cancelled/.test(cancelled.msg) && !afterCancel.play.exporting && !afterCancel.play.playing && afterCancel.reveal === null && afterCancel.look === null, { cancelled, afterCancel: afterCancel.play.exporting });

  // ---- a light theme ----
  await page.evaluate(() => { const s = document.getElementById("theme-select"); s.value = "paper-contrast"; s.dispatchEvent(new Event("change", { bubbles: true })); });
  await sleep(500);
  await play("braid", "seek", G(1, 0).win + 0.5);
  const light = await page.evaluate(() => {
    const c = document.querySelector("#night3d-braid canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, seen = {};
    for (let i = 0; i < d.length; i += 4 * 211) seen[(d[i] >> 4) + "," + (d[i + 1] >> 4) + "," + (d[i + 2] >> 4)] = 1;
    return { colours: Object.keys(seen).length, s: window.PMCNight3d.state().braid, cap: document.querySelector("#night3d-braid .pmc-np-cap").textContent };
  });
  check("a light theme (Paper Contrast): halfway, still drawn (" + light.colours + " colours), " + light.cap, light.colours > 20 && light.s.blocks === 2 && /🏆 Bob wins!/.test(light.cap), { colours: light.colours, cap: light.cap });
  await shot("night_play_light.png");

  // ---- a phone: the card readable over the map, the braid scrolls along with the drawing ----
  const phone = await open({ width: 390 });
  await seekP("map", 0.2, phone);
  const ph = await phone.evaluate((t) => { window.PMCNight3d.map().player().seek(t); const s = window.PMCNight3d.state().map; return { card: s.card, w: document.querySelector("#night3d-map canvas").clientWidth }; }, (await play("map", "timeAt", 0.2, phone)));
  const phWin = await phone.evaluate(() => { const pl = window.PMCNight3d.map().player(), mk = pl.state().marks.find((m) => m.g === 1 && m.k === 0); pl.seek(mk.win + 0.3); return window.PMCNight3d.state().map.card; });
  if (OUT) await (await phone.$("#night-3d-panel")).screenshot({ path: path.join(OUT, "night_play_phone_win.png") });
  check("a phone (390 px): the card across the top, its words fitting - \"" + phWin.headline + "\" / \"" + phWin.score + "\" in a box " + Math.round(phWin.box.w) + " px wide (the picture " + ph.w + ")", phWin.headline === "Bob wins!" && phWin.box.w <= ph.w - 20 && phWin.box.x >= 0, { ph, phWin });
  await phone.evaluate(() => document.querySelector('input[name="night3d-view"][value="braid"]').click());
  await sleep(700);
  const scrolls = [];
  for (const p of [0.5, 2.5, 4.6]) {
    await seekP("braid", p, phone);
    scrolls.push(await phone.evaluate(() => { const f = document.querySelector("#night3d-braid .pmc-nb-frame"), s = window.PMCNight3d.state().braid; return { left: Math.round(f.scrollLeft), room: f.scrollWidth - f.clientWidth, card: !!s.card }; }));
  }
  check("...the braid wider than the screen scrolls along with the drawing (" + scrolls.map((x) => x.left).join(" → ") + " of " + scrolls[0].room + "), the card over it", scrolls[0].room > 100 && scrolls[0].left < scrolls[1].left && scrolls[1].left < scrolls[2].left && scrolls.every((x) => x.card), scrolls);
  if (OUT) await (await phone.$("#night-3d-panel")).screenshot({ path: path.join(OUT, "night_play_phone.png") });
  await phone.close();

  // ---- no MediaRecorder: said so ----
  const old = await open({ noRecorder: true });
  await old.click("#night3d-map .pmc-np-save");
  await sleep(300);
  const none = await old.evaluate(() => ({ msg: document.querySelector("#night3d-map .pmc-np-msg").textContent, shown: !document.querySelector("#night3d-map .pmc-np-export").hidden, recorder: window.PMCNight3d.state().map.play.recorder, downloads: window.__downloads.length }));
  check("no MediaRecorder (an old browser): 🎞️ Save as video says so in words - " + none.msg, none.shown && /can't record video/.test(none.msg) && none.recorder === false && none.downloads === 0, none);
  await old.close();

  // ---- a tablet: the share sheet refuses so long after the tap - a download; 📤 shares it from a tap ----
  const tab = await open({ tablet: true });
  await tab.evaluate(() => [...document.querySelectorAll("#night3d-map .pmc-np-speed")].find((x) => x.textContent === "4×").click());
  await tab.click("#night3d-map .pmc-np-save");
  const tabDeadline = Date.now() + 45000;
  while (Date.now() < tabDeadline && !(await tab.evaluate(() => window.__downloads.length))) await sleep(300);
  const auto = await tab.evaluate(() => ({ shares: window.__shares.slice(), downloads: window.__downloads.slice() }));
  await tab.click("#night3d-map .pmc-np-xbtn");
  await sleep(400);
  const again = await tab.evaluate(() => ({ shares: window.__shares.slice(), downloads: window.__downloads.length }));
  check("a tablet: the video made, the share sheet tried and refused (not in a tap) - downloaded instead; 📤 Save it again opens the share sheet from that tap",
    auto.shares.length === 1 && !auto.shares[0].duringTap && auto.downloads.length === 1 && /^pool-master-counter-night-/.test(auto.downloads[0].name)
    && again.shares.length === 2 && again.shares[1].duringTap && /^video\//.test(again.shares[1].type) && again.shares[1].size > 20000 && again.downloads === 1, { auto, again });
  await tab.close();

  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack || e)); process.exit(1); });
