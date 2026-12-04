// 🎬 Replay, in 🧊 The night in 3D (2026-12-04, the user: "the night in 3d right now it is not very
// fun ... I need to be able to see clearly who is playing against whom ... then show the winner(s)
// then move to the next event ... I would like to be able to export it as an animation on demande").
// A saved night of four matches - Kim v Jo (8-Ball, race to 3, Kim 3-1), Kim & Jo v Bob & Luc (a team
// race to 2 at 9-Ball, Bob & Luc 2-1), Ann v Bob (one rack), Kim v Ann (Straight Pool, 50-32):
// - 🎬 Replay mounts in place of the map: an intro, the four matches, the end - a mark for each on
//   the timeline; the canvas drawn;
// - match 1's face-off names both sides (Kim VS Jo, 8-Ball, Race to 3);
// - ▶ Play the night plays (into match 1 from just before it), ⏸ stops it where it is;
// - ⏭ / ⏮ jump from event to event, and ← / → and Space do the same from the keyboard;
// - who came in before the team match (Bob, Luc) and who sat down before the one after;
// - the team match's winners: Bob & Luc, said so ("Bob & Luc win! 2 – 1");
// - 🎞️ Save as video at 4×: it records to the end, then hands a non-empty video Blob to the app
//   (a download here, named pool-master-counter-replay-<day>.mp4 / .webm, with a toast); Cancel
//   stops one midway with nothing saved; with no MediaRecorder the button says so in words;
// - a light theme: still drawn; no page errors.
// Its own file server on 4360.
// usage: node tests/probe_night_show.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
const PORT = 4360, BASE = "http://localhost:" + PORT + "/";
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
    await page.setViewport({ width: 1180, height: 860 });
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
    // ☰ Menu › 📝 Day Report › 🧊 The night in 3D, then 🎬 Replay
    await page.click("#btn-quick-settings"); await page.click("#btn-board-menu");
    await sleep(300);
    await page.evaluate(() => document.querySelector('#board-menu-list button[data-menu-key="menu.dayReport"]').click());
    await sleep(300);
    await page.evaluate(() => document.querySelector('#board-menu-list button[data-menu-key="menu.night3d"]').click());
    await sleep(900);
    await page.evaluate(() => document.querySelector('input[name="night3d-view"][value="show"]').click());
    await sleep(700);
    return page;
  };
  const page = await open();
  const st = (pg) => (pg || page).evaluate(() => window.PMCNight3d.state().show);
  const call = (fn, arg) => page.evaluate((fn, arg) => window.PMCNight3d.show()[fn](arg), fn, arg);
  const shot = async (name) => { if (OUT) await (await page.$("#night3d-show")).screenshot({ path: path.join(OUT, name) }); };
  const inked = () => page.evaluate(() => {
    const c = document.querySelector("#night3d-show canvas"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, seen = {};
    for (let i = 0; i < d.length; i += 4 * 211) seen[(d[i] >> 4) + "," + (d[i + 1] >> 4) + "," + (d[i + 2] >> 4)] = 1;
    return Object.keys(seen).length;
  });

  // ---- the view ----
  const ui = await page.evaluate(() => ({
    chip: !!document.querySelector('input[name="night3d-view"][value="show"]'), chipText: document.querySelector('input[name="night3d-view"][value="show"]').parentElement.textContent.trim(),
    show: !document.getElementById("night3d-show").classList.contains("hidden"), map: !document.getElementById("night3d-map").classList.contains("hidden"),
    day: document.getElementById("night3d-day").value, marks: document.querySelectorAll("#night3d-show .pmc-ns-mark").length,
    big: (() => { const b = document.querySelector("#night3d-show .pmc-ns-big"); return b && !b.hidden ? b.textContent : ""; })(),
    save: (document.querySelector("#night3d-show .pmc-ns-save") || {}).textContent
  }));
  let s = await st();
  check("🎬 Replay: the chip (" + ui.chipText + ") shows the replay in place of the map, the saved night (" + ui.day + ")", ui.chip && ui.show && !ui.map && ui.day === DAY && s && s.matches === 4 && s.players === 5, { ui, s });
  check("...an intro, 4 matches, the end: " + (s && s.events.map((e) => e.kind).join(", ")) + " - a mark for each on the timeline, ▶ Play the night, 🎞️ Save as video",
    s.events.length === 6 && s.events[0].kind === "intro" && s.events[5].kind === "finale" && s.events.slice(1, 5).every((e, i) => e.kind === "match" && e.m === i) && ui.marks === 6 && /Play the night/.test(ui.big) && /Save as video/.test(ui.save) && s.total > 30 && !s.playing && s.t === 0, { s, ui });
  await page.evaluate(() => window.PMCNight3d.show().seek(4.5)); // (the intro: the day, then the players by name)
  const ink0 = await inked();
  const introCap = (await st()).caption;
  check("...the canvas drawn (" + s.width + "x" + s.height + ", " + ink0 + " colours): " + introCap, s.width > 600 && s.height > 300 && ink0 > 20 && /November 20, 2026 · Kim, Jo, Bob, Luc, Ann/.test(introCap), { width: s.width, height: s.height, ink0, introCap });
  await shot("night_show_intro.png");

  // ---- match 1's face-off ----
  const scene = (kind, m) => s.scenes.find((x) => x.kind === kind && x.m === m);
  const f1 = scene("faceoff", 0);
  await call("seek", f1.start + 2.2);
  s = await st();
  check("match 1's face-off names both sides: " + s.caption, s.phase === "faceoff" && s.match === 0 && JSON.stringify(s.sides) === JSON.stringify([["Kim"], ["Jo"]]) && /Match 1 of 4: Kim VS Jo · 8-Ball · Race to 3/.test(s.caption), s);
  await shot("night_show_faceoff.png");

  // ---- ▶ / ⏸ ----
  await call("seek", s.events[1].t - 0.6);
  await page.click("#night3d-show .pmc-ns-play");
  await sleep(1400);
  const playing = await st();
  await page.click("#night3d-show .pmc-ns-play");
  await sleep(100);
  const paused = await st();
  await sleep(700);
  const still = await st();
  check("▶ plays: from before match 1 into its face-off (t " + playing.t.toFixed(2) + ", event " + playing.event + ", " + playing.phase + ")", playing.playing && playing.t > s.events[1].t + 0.3 && playing.event === 1 && playing.phase === "faceoff", playing);
  check("⏸ stops it where it is (t " + paused.t.toFixed(2) + " = " + still.t.toFixed(2) + ")", !paused.playing && !still.playing && Math.abs(still.t - paused.t) < 1e-6 && paused.t >= playing.t, { paused, still });

  // ---- ⏭ / ⏮ ----
  await call("seek", 0);
  await page.click("#night3d-show .pmc-ns-next");
  const n1 = await st();
  await page.click("#night3d-show .pmc-ns-next");
  const n2 = await st();
  await page.click("#night3d-show .pmc-ns-prev");
  const p1 = await st();
  check("⏭ jumps to match 1, again to match 2 (" + n2.phase + "); ⏮ back to match 1", n1.event === 1 && n1.t === s.events[1].t && n2.event === 2 && n2.t === s.events[2].t && n2.match === 1 && p1.event === 1 && p1.t === s.events[1].t, { n1, n2, p1 });
  // the keyboard: → and ←, Space plays and pauses
  await page.focus("#night3d-show .pmc-ns-stage");
  await page.keyboard.press("ArrowRight");
  const k1 = await st();
  await page.keyboard.press("ArrowLeft");
  const k2 = await st();
  await page.keyboard.press("Space");
  await sleep(500);
  const k3 = await st();
  await page.keyboard.press("Space");
  const k4 = await st();
  check("the keyboard: → match 2, ← match 1, Space plays and Space pauses", k1.event === 2 && k2.event === 1 && k3.playing && k3.t > k2.t && !k4.playing, { k1, k2, k3, k4 });

  // ---- who came in, who sat down ----
  const ch2 = scene("changes", 1), ch3 = scene("changes", 2);
  await call("seek", ch2.start + 1.2);
  const c2 = await st();
  await call("seek", ch3.start + 1.2);
  const c3 = await st();
  check("before the team match: " + c2.caption, c2.phase === "changes" && /In: Bob, Luc/.test(c2.caption), c2);
  check("...and before the one after: " + c3.caption, c3.phase === "changes" && /In: Ann/.test(c3.caption) && /Out: Kim, Jo, Luc|Out: Luc, Kim, Jo|Out: [A-Za-z, ]*Luc/.test(c3.caption), c3);
  await call("seek", ch2.start + 1.2);
  await shot("night_show_changes.png");

  // ---- the team match: the fight, its winners ----
  const fight2 = scene("fight", 1), w2 = scene("winner", 1);
  await call("seek", fight2.start + fight2.dur * 0.6);
  const fi = await st();
  check("the team match: Kim & Jo VS Bob & Luc at 9-Ball (" + fi.caption + ")", fi.phase === "fight" && JSON.stringify(fi.sides) === JSON.stringify([["Kim", "Jo"], ["Bob", "Luc"]]) && /Kim & Jo VS Bob & Luc · 9-Ball · Race to 2/.test(fi.caption), fi);
  await shot("night_show_fight.png");
  await call("seek", fight2.start + 0.75);
  await shot("night_show_break.png");
  await call("seek", w2.start + 2.0);
  const wi = await st();
  check("...the winner phase: " + wi.caption, wi.phase === "winner" && wi.match === 1 && JSON.stringify(wi.winners) === JSON.stringify(["Bob", "Luc"]) && /^Bob & Luc win! 2 – 1/.test(wi.caption), wi);
  await shot("night_show_winner.png");
  await call("seek", scene("winner", 0).start + 2.0);
  const w1 = await st();
  check("...match 1's: " + w1.caption, w1.phase === "winner" && w1.match === 0 && w1.winners.join() === "Kim" && /^Kim wins! 3 – 1/.test(w1.caption), w1);
  await call("seek", scene("winner", 3).start + 2.0);
  const w4 = await st();
  check("...the Straight Pool match's, in points: " + w4.caption, w4.winners.join() === "Kim" && /^Kim wins! 50 – 32/.test(w4.caption), w4);
  await call("seek", s.events[5].t + 6);
  const fin = await st();
  check("the end: " + fin.caption.slice(0, 160), fin.phase === "finale" && /That's the night!/.test(fin.caption) && /Most matches won: Kim \(2\)/.test(fin.caption), fin);
  await shot("night_show_finale.png");

  // ---- 🎞️ Save as video ----
  await call("seek", 0);
  await page.evaluate(() => [...document.querySelectorAll("#night3d-show .pmc-ns-speed")].find((b) => b.textContent === "4×").click());
  const total4 = (await st()).total / 4;
  const rec = await page.evaluate(() => ({ mr: typeof MediaRecorder, mp4: typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("video/mp4"), webm: typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("video/webm") }));
  await page.click("#night3d-show .pmc-ns-save");
  await sleep(1500);
  const mid = await st();
  const midUi = await page.evaluate(() => ({ msg: document.querySelector("#night3d-show .pmc-ns-msg").textContent, shown: !document.querySelector("#night3d-show .pmc-ns-export").hidden, btn: document.querySelector("#night3d-show .pmc-ns-xbtn").textContent, prevOff: document.querySelector("#night3d-show .pmc-ns-prev").disabled }));
  check("🎞️ Save as video (" + JSON.stringify(rec) + "): it plays from the start at 1280x720, recording - " + midUi.msg, mid.exporting && mid.playing && mid.progress > 0 && mid.width === 1280 && mid.height === 720 && midUi.shown && /Recording the video… \d+%/.test(midUi.msg) && midUi.btn === "Cancel" && midUi.prevOff, { mid, midUi });
  if (OUT) await shot("night_show_recording.png");
  const deadline = Date.now() + (total4 + 25) * 1000;
  while (Date.now() < deadline && !(await page.evaluate(() => window.__downloads.length))) await sleep(500);
  const saved = await page.evaluate(() => ({ downloads: window.__downloads.slice(), blobs: window.__blobs.slice(), toast: (document.getElementById("page-toast") || {}).textContent || "", msg: document.querySelector("#night3d-show .pmc-ns-msg").textContent, again: document.querySelector("#night3d-show .pmc-ns-xbtn").textContent }));
  const after = await st();
  check("...to the end (" + total4.toFixed(1) + " s at 4×), then the video handed to the app: " + JSON.stringify(saved.blobs[0]) + " as " + (saved.downloads[0] || {}).name,
    saved.downloads.length === 1 && saved.blobs.length === 1 && saved.blobs[0].size > 20000 && /^video\/(mp4|webm)/.test(saved.blobs[0].type) && new RegExp("^pool-master-counter-replay-" + DAY + "\\.(mp4|webm)$").test(saved.downloads[0].name) && saved.blobs[0].name === saved.downloads[0].name, saved);
  if (OUT && saved.downloads.length) {
    // (the file itself, to look at: ffprobe <dir>/<name> shows its video and audio)
    const b64 = await page.evaluate(async () => { const buf = new Uint8Array(await window.__video.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode.apply(null, buf.subarray(i, i + 32768)); return btoa(s); });
    fs.writeFileSync(path.join(OUT, saved.downloads[0].name), Buffer.from(b64, "base64"));
  }
  check("...said so (" + saved.toast + " / " + saved.msg + "), 📤 to save it again; the view back as it was", /Video saved: pool-master-counter-replay-/.test(saved.toast) && /Video ready: [\d.]+ MB/.test(saved.msg) && /Save it again/.test(saved.again) && !after.exporting && after.video && after.video.size === saved.blobs[0].size && after.width > 600 && after.width !== 1280, { saved, after });
  // Cancel midway: nothing saved
  await page.click("#night3d-show .pmc-ns-save");
  await sleep(1200);
  await page.click("#night3d-show .pmc-ns-xbtn");
  await sleep(1200);
  const cancelled = await page.evaluate(() => ({ downloads: window.__downloads.length, msg: document.querySelector("#night3d-show .pmc-ns-msg").textContent }));
  const afterCancel = await st();
  check("...Cancel midway: stopped, nothing saved (" + cancelled.msg + ")", cancelled.downloads === 1 && /Video cancelled/.test(cancelled.msg) && !afterCancel.exporting && !afterCancel.playing, { cancelled, afterCancel });

  // ---- a light theme ----
  await page.evaluate(() => { const s = document.getElementById("theme-select"); s.value = "paper-contrast"; s.dispatchEvent(new Event("change", { bubbles: true })); });
  await sleep(500);
  await call("seek", w2.start + 2.0);
  const light = { s: await st(), ink: await inked() };
  check("a light theme (Paper Contrast): still drawn, the same place in the show", light.s.phase === "winner" && light.s.match === 1 && light.ink > 20, light);
  await shot("night_show_light.png");

  // ---- no MediaRecorder: the button says so ----
  const old = await open({ noRecorder: true });
  await old.click("#night3d-show .pmc-ns-save");
  await sleep(300);
  const none = await old.evaluate(() => ({ msg: document.querySelector("#night3d-show .pmc-ns-msg").textContent, shown: !document.querySelector("#night3d-show .pmc-ns-export").hidden, recorder: window.PMCNight3d.state().show.recorder, downloads: window.__downloads.length }));
  check("no MediaRecorder (an old browser): 🎞️ Save as video says so in words - " + none.msg, none.shown && /can't record video/.test(none.msg) && none.recorder === false && none.downloads === 0, none);

  // ---- a tablet: the share sheet refuses so long after the tap - a download; 📤 shares it from a tap ----
  const tab = await open({ tablet: true });
  await tab.evaluate(() => [...document.querySelectorAll("#night3d-show .pmc-ns-speed")].find((b) => b.textContent === "4×").click());
  await tab.click("#night3d-show .pmc-ns-save");
  const tabDeadline = Date.now() + (total4 + 25) * 1000;
  while (Date.now() < tabDeadline && !(await tab.evaluate(() => window.__downloads.length))) await sleep(500);
  const auto = await tab.evaluate(() => ({ shares: window.__shares.slice(), downloads: window.__downloads.slice() }));
  await tab.click("#night3d-show .pmc-ns-xbtn");
  await sleep(400);
  const again = await tab.evaluate(() => ({ shares: window.__shares.slice(), downloads: window.__downloads.length }));
  check("a tablet: the video made, the share sheet tried and refused (not in a tap) - downloaded instead; 📤 Save it again opens the share sheet from that tap",
    auto.shares.length === 1 && !auto.shares[0].duringTap && auto.downloads.length === 1 && /^pool-master-counter-replay-/.test(auto.downloads[0].name)
    && again.shares.length === 2 && again.shares[1].duringTap && /^video\//.test(again.shares[1].type) && again.shares[1].size > 20000 && again.downloads === 1, { auto, again });

  check("no page errors", errors.length === 0, errors);
  await browser.close();
  site.close();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack || e)); process.exit(1); });
