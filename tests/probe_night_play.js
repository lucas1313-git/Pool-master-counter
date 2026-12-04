// ▶ Play, in 🧊 The night in 3D (2026-12-04, the user: "the 3 d animation is not really what we need
// ... what we need is the actual visualisations to be drawn progressively and animated"). The 🎬 Replay
// cartoon is gone; 🗺️ Map and 🧵 The whole night draw themselves match by match instead.
// A saved night of four matches - Kim v Jo (8-Ball, race to 3, Kim 3-1), Kim & Jo v Bob & Luc (a team
// race to 2 at 9-Ball, Bob & Luc 2-1), Ann v Bob (one rack), Kim v Ann (Straight Pool, 50-32):
// - no 🎬 Replay: no third chip, no #night3d-show, no night-show.js / night-show.css;
// - 🗺️ Map at rest: the whole map, ▶ Play, a tick per match on the timeline, 1× 2× 4×, 🔇, 🎞️ Save as
//   video, the caption saying what ▶ does; no sound made yet (no AudioContext before ▶);
// - drawn in steps: through the night, more of the map at every match (its balls), the caption
//   "Match 2 of 4 · <time> · Kim & Jo v Bob & Luc", then "🏆 Bob & Luc won 2–1" once the result is in;
//   the chips: the ratings, games played and won of the night so far, who plays lit, the winners gold;
// - ▶ plays (the sound made in that tap, on at the app's volume, cues heard), 🔇 mutes it, ⏸ stops it;
//   4× is faster; the timeline: a tap jumps, a drag goes along, → goes to the next match;
// - played to its end: the whole map again - the very same drawing as before ▶ (every canvas call);
//   turning it, following a player and tapping a match still work;
// - 🧵 The whole night: the same - a block more at every match, the same end, a phone-width braid
//   scrolling along with the drawing;
// - 🎞️ Save as video at 4×, each view: played into a 1280x720 frame in place of the picture, then a
//   non-empty MP4 or WebM with a video and an audio track (the sounds heard while it was made) handed to
//   the app (a download here, pool-master-counter-night-<day>-map|braid.<ext>, with a toast); the view
//   back as it was; Cancel saves nothing; no MediaRecorder - said in words; a tablet: the share sheet
//   refused after the wait - a download, 📤 shares it from a tap;
// - 🖼️ Save as picture halfway: the whole map all the same; a light theme; no page errors.
// Its own file server on 4462.
// usage: node tests/probe_night_play.js [screenshot dir]   (with a dir it keeps the videos too, and
//   checks them with ffprobe when there is one)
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
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// a saved night (20 November 2026, local time): the open session's entries, newest first as the app keeps them
const DAY = "2026-11-20";
function at(h, m) { return new Date(2026, 10, 20, h, m, 0).toISOString(); }
function nightState() {
  const ID = { Kim: "k", Jo: "j", Bob: "b", Luc: "l", Ann: "a" };
  const g = (ts, w, l, extra) => Object.assign({ ts, gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: w, winnerIds: w.map((n) => ID[n]), opponentNames: l, isTeam: false, summary: w.join(" & ") + " won", scores: null }, extra || {});
  const team = (ts, w, l, wt, extra) => g(ts, w, l, Object.assign({ gameType: "9ball", gameLabel: "9-Ball", isTeam: true, teamRated: true, teamId: wt, raceId: "r2", raceTarget: 2 }, extra || {}));
  const history = [
    g(at(20, 0), ["Kim"], ["Jo"], { raceId: "r1", raceTarget: 3, raceTally: { Kim: 1, Jo: 0 } }),
    g(at(20, 8), ["Jo"], ["Kim"], { raceId: "r1", raceTarget: 3, raceTally: { Kim: 1, Jo: 1 } }),
    g(at(20, 15), ["Kim"], ["Jo"], { raceId: "r1", raceTarget: 3, raceTally: { Kim: 2, Jo: 1 } }),
    g(at(20, 22), ["Kim"], ["Jo"], { raceId: "r1", raceTarget: 3, raceTally: { Kim: 3, Jo: 1 }, wonRace: true }),
    team(at(20, 35), ["Kim", "Jo"], ["Bob", "Luc"], "B"),
    team(at(20, 44), ["Bob", "Luc"], ["Kim", "Jo"], "A"),
    team(at(20, 52), ["Bob", "Luc"], ["Kim", "Jo"], "A", { wonRace: true }),
    g(at(21, 5), ["Ann"], ["Bob"]),
    g(at(21, 40), ["Kim"], ["Ann"], { gameType: "straight", gameLabel: "Straight Pool", target: 50, unit: "points", scores: { Kim: 50, Ann: 32 } })
  ].reverse();
  const player = (n, playing) => ({ id: ID[n], name: n, playing: !!playing, balls: 0 });
  return JSON.stringify({
    players: [player("Kim", true), player("Ann", true), player("Jo"), player("Bob"), player("Luc")],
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
    // ☰ Menu › 📝 Day Report › 🧊 The night in 3D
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
  // (the time at which p matches are drawn: js/night-play.js's start and step)
  const total = (await st("map")).play.total, step = (total - 0.7 - 1.6) / 4, tAt = (p) => 0.7 + p * step;
  const chips = (view) => page.evaluate((v) => [...document.querySelectorAll("#night3d-" + v + (v === "map" ? " .pmc-nm-chip" : " .pmc-nb-chip"))].map((c) => ({
    name: (v === "map" ? c.querySelector("b") : c.querySelector(".pmc-nb-nm").firstChild).textContent.trim(),
    rating: Number(((c.querySelector(".pmc-nm-q strong") || c.querySelector(".pmc-nb-r")) || {}).textContent),
    stats: (c.querySelector("small") || c.querySelector(".pmc-nb-st")).textContent, now: c.classList.contains("pmc-np-now"), won: c.classList.contains("pmc-np-won") })), view);
  const ui = (view) => page.evaluate((v) => {
    const r = document.getElementById("night3d-" + v), q = (s) => r.querySelector(s);
    return { play: q(".pmc-np-play").textContent, speeds: [...r.querySelectorAll(".pmc-np-speed")].map((b) => b.textContent), ticks: r.querySelectorAll(".pmc-np-ticks i").length,
      sound: q(".pmc-np-sound").textContent, save: q(".pmc-np-save").textContent, caption: q(".pmc-np-cap").textContent, stage: getComputedStyle(q(v === "map" ? ".pmc-nm-view" : ".pmc-nb-stage")).display, video: !q(".pmc-np-video").hidden };
  }, view);

  // ---- 🎬 Replay is gone ----
  const gone = await page.evaluate(() => ({
    chips: [...document.querySelectorAll('input[name="night3d-view"]')].map((i) => i.value), show: !!document.getElementById("night3d-show"), module: typeof window.PMCNightShow,
    files: [...document.querySelectorAll("script[src],link[href]")].map((e) => e.getAttribute("src") || e.getAttribute("href")).filter((s) => /night-(show|play)/.test(s))
  }));
  check("🎬 Replay is gone: two views (" + gone.chips.join(", ") + "), no #night3d-show, no night-show.js or .css - night-play.js loaded", gone.chips.join() === "map,braid" && !gone.show && gone.module === "undefined" && gone.files.length === 1 && /^js\/night-play\.js/.test(gone.files[0]), gone);

  // ---- 🗺️ Map at rest ----
  let s = await st("map"), u = await ui("map");
  check("🗺️ Map at rest: the whole map (" + s.drawn + " balls), " + u.play + ", a tick per match (" + u.ticks + "), " + u.speeds.join(" ") + ", " + u.sound + ", " + u.save + " - " + u.caption,
    s.reveal === null && s.drawn === s.nodes && s.nodes === 26 && /▶ Play/.test(u.play) && u.ticks === 4 && u.speeds.join() === "1×,2×,4×" && u.sound === "🔇" && /Save as video/.test(u.save) && /Play draws the night match by match/.test(u.caption) && s.play.rest && !s.play.playing, { s, u });
  check("...no sound made yet: no AudioContext before ▶ (" + s.play.audio + ")", s.play.audio === "none" && s.play.sounds === 0 && !s.play.sound, s.play);
  // the drawing at rest, call by call
  await page.evaluate(() => { window.__mapLog = window.__watch(document.querySelector("#night3d-map canvas")); window.__mapLog.on = true; window.PMCNight3d.map().highlight(null); window.__mapLog.on = false; });
  const restCalls = await page.evaluate(() => window.__mapLog.calls.slice());

  // ---- drawn in steps ----
  const steps = [];
  for (const p of [-0.2, 0.35, 1.3, 2.3, 3.3]) {
    await play("map", "seek", tAt(p));
    const x = await st("map");
    steps.push({ p, drawn: x.drawn, reveal: x.reveal, caption: x.play.caption });
  }
  check("drawn in steps: balls drawn " + steps.map((x) => x.drawn).join(" → ") + " of " + s.nodes + " as the night goes on",
    steps.every((x, i) => Math.abs(x.reveal - x.p) < 1e-6 && (i === 0 ? x.drawn === 0 : x.drawn > steps[i - 1].drawn) && x.drawn <= s.nodes) && steps[3].drawn < s.nodes && steps[0].caption === "", steps);
  await play("map", "seek", tAt(1.3));
  const c13 = await st("map"), ch13 = await chips("map");
  await shot("night_play_map_match2.png");
  await play("map", "seek", tAt(1.97));
  const c17 = await st("map"), ch17 = await chips("map");
  await shot("night_play_map_won.png");
  check("the caption: " + c13.play.caption + ", then " + c17.play.caption.split(" · ").pop(),
    /^Match 2 of 4 · \d{1,2}:\d\d\s?[AP]M · Kim & Jo v Bob & Luc$/.test(c13.play.caption) && c17.play.caption === c13.play.caption + " · 🏆 Bob & Luc won 2–1", { c13: c13.play.caption, c17: c17.play.caption });
  const by = (list, n) => list.find((c) => c.name === n);
  const r0 = night.matches[0].ratings, r1 = night.matches[1].ratings;
  check("the chips, match 2 on show: the night so far (Kim " + by(ch13, "Kim").rating + ", " + by(ch13, "Kim").stats + "; Bob " + by(ch13, "Bob").stats + "), Kim & Jo lit; its result in: Kim " + by(ch17, "Kim").rating + ", Bob " + by(ch17, "Bob").rating + " in gold",
    by(ch13, "Kim").rating === r0[idOf("Kim")] && by(ch13, "Kim").stats === "4 played · 3 won" && by(ch13, "Bob").stats === "0 played · 0 won" && by(ch13, "Bob").rating === 400 && by(ch13, "Kim").now && by(ch13, "Bob").now && !by(ch13, "Bob").won && !by(ch13, "Ann").now
    && by(ch17, "Kim").rating === r1[idOf("Kim")] && by(ch17, "Bob").rating === r1[idOf("Bob")] && by(ch17, "Bob").stats === "3 played · 2 won" && by(ch17, "Bob").won && by(ch17, "Luc").won && !by(ch17, "Kim").won && by(ch17, "Kim").now, { ch13, ch17, r0, r1 });

  // ---- ▶ / 🔇 / ⏸, 4×, the timeline ----
  await play("map", "seek", 0);
  await page.click("#night3d-map .pmc-np-play");
  await sleep(1700);
  const playing = await st("map"), pu = await ui("map");
  check("▶ plays (t " + playing.play.t.toFixed(2) + "): the sound made in that tap (" + playing.play.audio + "), on at the app's volume (" + pu.sound + "), " + playing.play.sounds + " sound heard; " + pu.play,
    playing.play.playing && playing.play.t > 1 && playing.play.audio === "running" && playing.play.sound && pu.sound === "🔊" && playing.play.sounds >= 1 && /Pause/.test(pu.play) && /^Match 1 of 4/.test(pu.caption), { playing, pu });
  await page.click("#night3d-map .pmc-np-sound");
  const muted = await st("map");
  await page.click("#night3d-map .pmc-np-play");
  const paused = await st("map");
  await sleep(500);
  const still = await st("map");
  check("🔇 mutes it; ⏸ stops it where it is (t " + paused.play.t.toFixed(2) + ")", !muted.play.sound && (await ui("map")).sound === "🔇" && !paused.play.playing && Math.abs(still.play.t - paused.play.t) < 1e-6 && !paused.play.rest, { muted: muted.play, paused: paused.play });
  await page.click("#night3d-map .pmc-np-sound"); // (on again)
  await page.evaluate(() => [...document.querySelectorAll("#night3d-map .pmc-np-speed")].find((b) => b.textContent === "4×").click());
  const t0 = (await st("map")).play.t;
  await page.click("#night3d-map .pmc-np-play");
  await sleep(600);
  await page.click("#night3d-map .pmc-np-play");
  const fast = await st("map");
  check("4×: faster (" + (fast.play.t - t0).toFixed(2) + " s of the night in 0.6 s)", fast.play.speed === 4 && fast.play.t - t0 > 1.4, fast.play);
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
    Math.abs(tapped.play.t - total / 2) < 0.4 && !tapped.play.rest && tapped.reveal !== null && Math.abs(dragging.play.t - total * 0.55) < 0.5 && Math.abs(dragged.play.t - total * 0.8) < 0.5, { tapped: tapped.play, dragging: dragging.play, dragged: dragged.play });
  await play("map", "seek", tAt(1.2));
  await page.focus("#night3d-map .pmc-np-track");
  await page.keyboard.press("ArrowRight");
  const keyed = await st("map");
  check("...→ on it: on to match 2 with its result in (" + keyed.play.caption + ")", keyed.reveal > 1.58 && keyed.reveal < 2 && /🏆 Bob & Luc won 2–1$/.test(keyed.play.caption), keyed);

  // ---- 🖼️ halfway: the whole map all the same ----
  const halfPic = await page.evaluate(() => { const before = window.PMCNight3d.state().map.reveal, url = window.PMCNight3d.map().pictureDataUrl(), after = window.PMCNight3d.state().map; return { png: /^data:image\/png/.test(url), bytes: url.length, before, after: after.reveal, drawn: after.drawn }; });
  check("🖼️ Save as picture halfway: the whole map (" + Math.round(halfPic.bytes / 1024) + " KB) - and the drawing goes on where it was", halfPic.png && halfPic.bytes > 20000 && halfPic.after === halfPic.before && halfPic.before !== null, halfPic);

  // ---- played to its end ----
  await play("map", "seek", total - 2);
  await page.evaluate(() => { window.__mapLog.calls = []; window.__mapLog.on = true; });
  await page.click("#night3d-map .pmc-np-play");
  const endBy = Date.now() + 4000;
  while (Date.now() < endBy && (await st("map")).play.playing) await sleep(100);
  const endCalls = await page.evaluate(() => { window.__mapLog.on = false; const c = window.__mapLog.calls, i = c.map((x) => x.indexOf("setTransform(")).lastIndexOf(0); return c.slice(i); });
  const ended = await st("map"), eu = await ui("map");
  const firstDiff = endCalls.findIndex((x, i) => x !== restCalls[i]);
  check("played to its end: at rest, the whole map again (" + ended.drawn + " balls), " + eu.caption.slice(0, 40) + "…", ended.reveal === null && ended.play.rest && !ended.play.playing && ended.drawn === 26 && /Play draws/.test(eu.caption), { ended, eu });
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
  const spot = await page.evaluate(() => window.PMCNight3d.map().spots().find((x) => x.match === 1));
  await page.mouse.click(box2.x + spot.x, box2.y + spot.y);
  await sleep(300);
  const info = await page.evaluate(() => document.querySelector("#night3d-map .pmc-nm-info").textContent);
  check("...turned by a drag, a player followed from their chip, match 2's ball tapped for its words", turned.yaw !== before.yaw && turned.highlight === night.players[0].id && (await st("map")).selected === 1 && /Match 2/.test(info) && /Won by Bob & Luc/.test(info), { before: before.yaw, turned, info });
  await page.click("#night3d-map .pmc-nm-chip");

  // ---- 🧵 The whole night ----
  await page.evaluate(() => document.querySelector('input[name="night3d-view"][value="braid"]').click());
  await sleep(800);
  let b = await st("braid");
  check("🧵 The whole night at rest: every block (" + b.blocks + "), its own ▶ Play, " + (await ui("braid")).caption.slice(0, 30) + "…", b.reveal === null && b.blocks === 4 && b.play.rest && /Play draws/.test((await ui("braid")).caption), b);
  await page.evaluate(() => { window.__braidLog = window.__watch(document.querySelector("#night3d-braid canvas")); window.__braidLog.on = true; window.PMCNight3d.braid().highlight(null); window.__braidLog.on = false; });
  const braidRest = await page.evaluate(() => window.__braidLog.calls.slice());
  const bsteps = [];
  for (const p of [-0.2, 0.35, 1.35, 2.35, 3.35]) {
    await play("braid", "seek", tAt(p));
    const x = await st("braid");
    bsteps.push({ p, blocks: x.blocks, caption: x.play.caption });
  }
  check("...drawn in steps: blocks " + bsteps.map((x) => x.blocks).join(" → ") + ", the caption with them (" + bsteps[2].caption + ")",
    bsteps.map((x) => x.blocks).join() === "0,1,2,3,4" && /^Match 2 of 4 · .* · Kim & Jo v Bob & Luc$/.test(bsteps[2].caption) && /^Match 4 of 4 · .* · Kim v Ann$/.test(bsteps[4].caption), bsteps);
  await play("braid", "seek", tAt(2.9));
  const bch = await chips("braid");
  await shot("night_play_braid_match3.png");
  check("...its chips: Ann " + by(bch, "Ann").rating + " (" + by(bch, "Ann").stats + ") in gold, Bob lit", by(bch, "Ann").rating === night.matches[2].ratings[idOf("Ann")] && by(bch, "Ann").stats === "1 played · 1 won" && by(bch, "Ann").won && by(bch, "Bob").now && !by(bch, "Kim").now, bch);
  await play("braid", "seek", total - 1.2);
  await page.evaluate(() => { window.__braidLog.calls = []; window.__braidLog.on = true; });
  await page.click("#night3d-braid .pmc-np-play");
  const bEndBy = Date.now() + 4000;
  while (Date.now() < bEndBy && (await st("braid")).play.playing) await sleep(100);
  const braidEnd = await page.evaluate(() => { window.__braidLog.on = false; const c = window.__braidLog.calls, i = c.map((x) => x.indexOf("setTransform(")).lastIndexOf(0); return c.slice(i); });
  b = await st("braid");
  const bDiff = braidEnd.findIndex((x, i) => x !== braidRest[i]);
  check("...played to its end: the whole braid again, the very same drawing as before ▶ (" + braidEnd.length + " canvas calls)", b.reveal === null && b.blocks === 4 && b.play.rest && braidEnd.length > 300 && braidEnd.length === braidRest.length && bDiff === -1, { lengths: [braidEnd.length, braidRest.length], bDiff, a: braidRest[bDiff], b: braidEnd[bDiff] });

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
    try { return execFileSync("/opt/homebrew/bin/ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height", "-of", "csv=p=0", file], { encoding: "utf8" }).trim().split("\n").join(" / "); } catch (e) { return "no ffprobe"; }
  };
  for (const view of ["map", "braid"]) {
    await page.evaluate((v) => { document.querySelector('input[name="night3d-view"][value="' + v + '"]').click(); window.__downloads.length = 0; window.__blobs.length = 0; }, view);
    await sleep(600);
    await page.evaluate((v) => [...document.querySelectorAll("#night3d-" + v + " .pmc-np-speed")].find((x) => x.textContent === "4×").click(), view);
    await page.click("#night3d-" + view + " .pmc-np-save");
    await sleep(1300);
    const mid = await st(view), mu = await ui(view);
    const midMsg = await page.evaluate((v) => ({ msg: document.querySelector("#night3d-" + v + " .pmc-np-msg").textContent, btn: document.querySelector("#night3d-" + v + " .pmc-np-xbtn").textContent, playOff: document.querySelector("#night3d-" + v + " .pmc-np-play").disabled }), view);
    if (OUT) await shot("night_play_" + view + "_recording.png");
    check("🎞️ Save as video (" + view + "): played from the start into a 1280x720 frame in place of the picture - " + midMsg.msg,
      mid.play.exporting && mid.play.playing && mid.play.progress > 0 && mid.play.videoSize.join("x") === "1280x720" && mu.stage === "none" && mu.video && /Recording the video… \d+%/.test(midMsg.msg) && midMsg.btn === "Cancel" && midMsg.playOff, { mid: mid.play, mu, midMsg });
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline && !(await page.evaluate(() => window.__downloads.length))) await sleep(300);
    const saved = await page.evaluate((v) => ({ downloads: window.__downloads.slice(), blobs: window.__blobs.slice(), toast: (document.getElementById("page-toast") || {}).textContent || "", msg: document.querySelector("#night3d-" + v + " .pmc-np-msg").textContent }), view);
    const after = await st(view), au = await ui(view), file = saved.downloads.length ? await fileCheck(page) : {};
    const probe = saved.downloads.length ? await keep(page, saved.downloads[0].name) : null;
    check("...then a video handed to the app: " + JSON.stringify(saved.blobs[0]) + " as " + (saved.downloads[0] || {}).name + " - a video track and an audio track" + (probe ? " (ffprobe: " + probe + ")" : ""),
      saved.downloads.length === 1 && saved.blobs.length === 1 && saved.blobs[0].size > 20000 && /^video\/(mp4|webm)/.test(saved.blobs[0].type) && new RegExp("^pool-master-counter-night-" + DAY + "-" + view + "\\.(mp4|webm)$").test(saved.downloads[0].name)
      && file.video && file.audio && after.play.video && after.play.video.audio && (!probe || probe === "no ffprobe" || /audio/.test(probe)), { saved, file, probe });
    check("...with its sounds (" + (after.play.video || {}).sounds + " made while it played), said so (" + saved.toast + " / " + saved.msg + "), the view back at rest", after.play.video && after.play.video.sounds >= 8 && /Video saved: pool-master-counter-night-/.test(saved.toast) && /Video ready: [\d.]+ MB/.test(saved.msg)
      && !after.play.exporting && after.play.rest && after.reveal === null && au.stage !== "none" && !au.video, { after: after.play, au, saved });
  }
  // Cancel midway: nothing saved
  await page.click("#night3d-braid .pmc-np-save");
  await sleep(900);
  await page.click("#night3d-braid .pmc-np-xbtn");
  await sleep(900);
  const cancelled = await page.evaluate(() => ({ downloads: window.__downloads.length, msg: document.querySelector("#night3d-braid .pmc-np-msg").textContent }));
  const afterCancel = await st("braid");
  check("...Cancel midway: stopped, nothing saved (" + cancelled.msg + "), the whole braid back", cancelled.downloads === 1 && /Video cancelled/.test(cancelled.msg) && !afterCancel.play.exporting && !afterCancel.play.playing && afterCancel.reveal === null, { cancelled, afterCancel: afterCancel.play });

  // ---- a light theme ----
  await page.evaluate(() => { const s = document.getElementById("theme-select"); s.value = "paper-contrast"; s.dispatchEvent(new Event("change", { bubbles: true })); });
  await sleep(500);
  await play("braid", "seek", tAt(1.8));
  const light = await page.evaluate(() => {
    const c = document.querySelector("#night3d-braid canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, seen = {};
    for (let i = 0; i < d.length; i += 4 * 211) seen[(d[i] >> 4) + "," + (d[i + 1] >> 4) + "," + (d[i + 2] >> 4)] = 1;
    return { colours: Object.keys(seen).length, s: window.PMCNight3d.state().braid, cap: document.querySelector("#night3d-braid .pmc-np-cap").textContent };
  });
  check("a light theme (Paper Contrast): halfway, still drawn (" + light.colours + " colours), " + light.cap, light.colours > 20 && light.s.blocks === 2 && /🏆 Bob & Luc won 2–1/.test(light.cap), { colours: light.colours, cap: light.cap });
  await shot("night_play_light.png");

  // ---- a phone: the braid scrolls along with the drawing ----
  const phone = await open({ width: 390, view: "braid" });
  const scrolls = [];
  for (const p of [0.5, 2.5, 3.8]) {
    await play("braid", "seek", tAt(p), phone);
    scrolls.push(await phone.evaluate(() => { const f = document.querySelector("#night3d-braid .pmc-nb-frame"); return { left: Math.round(f.scrollLeft), room: f.scrollWidth - f.clientWidth }; }));
  }
  check("a phone: the braid wider than the screen scrolls along with the drawing (" + scrolls.map((x) => x.left).join(" → ") + " of " + scrolls[0].room + ")", scrolls[0].room > 100 && scrolls[0].left < scrolls[1].left && scrolls[1].left < scrolls[2].left, scrolls);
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
  const tabDeadline = Date.now() + 20000;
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
