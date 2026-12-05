// 🎞 One video with 🧊 3D scenes (2026-12-04, the user: "i would like to have the option to use the
// animation on the 3d rendering of the games and insert the 3d representation in between the winning
// shots so the final result would show the 3d timeline when players are matched, they start the play,
// then we see the real winning shot, then the score card"). Its own server (4477, a throwaway HOME), a
// recording of 3 minutes with sound, the night's games in this browser's storage - Kim v Jo, 8-Ball,
// a race to 3 (Kim, Jo, Kim, Kim: 20, 50, 80, 110 s in), Bob v Luc at 9-Ball (one rack, 140 s), Kim v
// Bob (one rack, 170 s) - and five checked cues: the winning shots of Kim v Jo's 2nd and 3rd games, a
// clicked ⭐ cue (Bob's), Bob v Luc's and Kim v Bob's winning shots, 6 s each:
// - the choice: ☐ 🧊 3D scenes, off at first, its view (🗺️ Map / 🧵 The whole night) greyed; the
//   night's scripts not loaded on the page (cues.html, record.html) until a video asks for them, then
//   with the page's ?v= tag;
// - ☑ and 🎞 One video: "Drawing 3D scene i of 4 · N%" with a bar before the clips' own progress;
//   four scenes sent to the computer (H.264), one before every checked winning shot (later the same
//   day, the user: "every one") - the whole scene (4.7 s) before Kim v Jo's 2nd game, Bob v Luc's and
//   Kim v Bob's, the close-up only (2.5 s) before Kim v Jo's 3rd game - none before the clicked cue;
// - each scene drawn as ▶ Play draws the match: "Match 1 of 3 · 8-Ball" over "Kim  v  Jo", then the
//   score as that game starts ("  1 – 0  " - Kim had won the first; "  1 – 1  " before the 3rd; the
//   others "  0 – 0  "); no winners ("🏆 ... won") drawn; every frame of it there (141 - 4.7 s at
//   30 fps) with the tab in the background;
// - the video: 58.6 s - the clips (5 x 6 s), their score cards (4 x 3 s) and the scenes (3 x 4.7 s,
//   1 x 2.5 s);
//   1920 x 1080, sound all along (silent under the scenes, the recording's tone in the clips); it
//   decodes without an error; the scenes dark (the night's picture) at their times, the recording
//   right after each (its test picture), Bob v Luc's score card fading off over Kim v Bob's scene;
//   frames kept in the screenshot dir to look at;
// - "🧊 3D scenes: 4." said when done; the scenes gone from the computer's temporary folder;
// - 🧵 The whole night: four scenes too; no VideoEncoder (Safari before 16.4, a page not on the
//   computer itself): drawn as JPEG pictures instead ("mjpeg"), the video made all the same;
// - no page errors.
// usage: node tests/probe_one_video_3d.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync, spawnSync } = require("child_process");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const PORT = 4477, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const FF = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"].find((f) => fs.existsSync(f));
const FFPROBE = FF && FF.replace(/ffmpeg$/, "ffprobe");
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad2 = (n) => String(n).padStart(2, "0");
const folderId = (t) => { const d = new Date(t); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + "h" + pad2(d.getMinutes()); };
const SCENES = path.join(os.tmpdir(), "pmc-reel-scenes");
// the average colour of a w x h box at (x, y) of the frame at t seconds
const colourAt = (f, t, x, y, w, h) => {
  const raw = execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-ss", String(t), "-i", f, "-frames:v", "1", "-vf", "crop=" + w + ":" + h + ":" + x + ":" + y, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 64 * 1024 * 1024 });
  const sum = [0, 0, 0];
  for (let i = 0; i < raw.length; i += 3) { sum[0] += raw[i]; sum[1] += raw[i + 1]; sum[2] += raw[i + 2]; }
  return sum.map((v) => Math.round(v / (raw.length / 3)));
};
const lum = (c) => c[0] + c[1] + c[2];
const loudness = (f, t, d) => {
  const r = spawnSync(FF, ["-hide_banner", "-ss", String(t), "-t", String(d), "-i", f, "-af", "volumedetect", "-f", "null", "-"]);
  const m = /mean_volume: (-?[\d.]+) dB/.exec(String(r.stderr));
  return m ? Number(m[1]) : -91;
};
const frame = (f, t, name) => { if (OUT) execFileSync(FF, ["-v", "error", "-y", "-ss", String(t), "-i", f, "-frames:v", "1", path.join(OUT, name)]); };

(async () => {
  if (!FF) { console.log("SKIP no ffmpeg"); process.exit(0); }
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-one-video-3d-"));
  const HOME = path.join(TMP, "home"), ROOT = path.join(HOME, "Movies", "Pool Master Counter");
  fs.mkdirSync(ROOT, { recursive: true });
  // a recording of 3 minutes, an hour ago (on a whole minute - the games are kept to the second), a test picture and a tone
  const s0 = Math.floor((Date.now() - 3600000) / 60000) * 60000, id = folderId(s0);
  fs.mkdirSync(path.join(ROOT, id));
  execFileSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=180:size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440:duration=180", "-c:v", "libx264", "-g", "15", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(ROOT, id, "part-001.mp4")]);
  fs.writeFileSync(path.join(ROOT, id, "session.json"), JSON.stringify({ id, startedAt: s0, endedAt: s0 + 180000, mime: "video/mp4", ext: "mp4", parts: [{ n: 1, file: "part-001.mp4", startedAt: s0, endedAt: s0 + 180000 }] }));
  // the night's games (the open session's, newest first)
  const game = (sec, w, l, o) => Object.assign({ ts: new Date(s0 + sec * 1000).toISOString(), gameType: "8ball", gameLabel: "8-Ball", target: 1, unit: "rack", winnerNames: [w], opponentNames: [l], isTeam: false, raceTarget: 1, wonRace: false, scores: null }, o || {});
  const race = (sec, w, l, tally, won) => game(sec, w, l, { raceId: "r1", raceTarget: 3, raceTally: tally, wonRace: !!won });
  const games = [
    race(20, "Kim", "Jo", { Kim: 1, Jo: 0 }), race(50, "Jo", "Kim", { Kim: 1, Jo: 1 }), race(80, "Kim", "Jo", { Kim: 2, Jo: 1 }), race(110, "Kim", "Jo", { Kim: 3, Jo: 1 }, true),
    game(140, "Bob", "Luc", { gameType: "9ball", gameLabel: "9-Ball" }), game(170, "Kim", "Bob")
  ];
  const ratings = {};
  [["Kim", 430], ["Jo", 410], ["Bob", 450], ["Luc", 400]].forEach(([n, r]) => { ratings[n] = { name: n, rating: r, history: [{ ts: new Date(s0 - 86400000).toISOString(), rating: r, delta: 0 }] }; });
  games.forEach((g) => { const w = g.winnerNames[0], l = g.opponentNames[0]; ratings[w].rating += 6; ratings[l].rating -= 6; ratings[w].history.push({ ts: g.ts, rating: ratings[w].rating, delta: 6 }); ratings[l].history.push({ ts: g.ts, rating: ratings[l].rating, delta: -6 }); });
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server", "server.js")], { env: Object.assign({}, process.env, { HOME, PORT: String(PORT) }), stdio: "ignore" });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(BASE + "manifest.json")).ok) break; } catch (e) {} await sleep(250); }
  // the cues: four winning shots (6 s each, ending as the win was entered) and a clicked cue
  const post = (body) => fetch(BASE + "api/rec/cues", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const win = (g) => { const at = Date.parse(g.ts), w = g.winnerNames[0], l = g.opponentNames[0]; return post({ kind: "win", winAt: at, name: "winning shot " + w + " vs " + l + " " + (at - s0) / 1000, startedAt: at - 6000, endedAt: at, duration: 6000, markedAt: at, player: w, opponent: l, matchup: w + " v " + l, gameType: g.gameType, gameLabel: g.gameLabel, source: "winning shot", session: id }); };
  const picks = [await win(games[1]), await win(games[2]), await post({ name: "great shot", startedAt: s0 + 95000, endedAt: s0 + 101000, markedAt: s0 + 95000, player: "Bob", session: id }), await win(games[4]), await win(games[5])];
  const other = await win(games[3]); // (not checked)
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 1000 } });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push("cues: " + e.message));
    // (a file or a call that failed - not the progress asked for before the computer has started the job: it says so, and the page
    // asks again; not the browser's own favicon.ico)
    page.on("response", (r) => { if (r.status() >= 400 && !/\/api\/rec\/(reel|scan)\/progress\/|\/favicon\.ico$/.test(r.url())) errors.push("cues: " + r.status() + " " + r.url()); });
    // (the words drawn; each scene sent - kept to look at; how long each frame took)
    await page.evaluateOnNewDocument(() => {
      window.__drawn = []; window.__scenes = [];
      const f = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (t) { window.__drawn.push(String(t)); return f.apply(this, arguments); };
      const fetch0 = window.fetch;
      window.fetch = function (url, o) { if (/\/api\/rec\/reel\/scene$/.test(String(url))) window.__scenes.push({ format: o.headers["X-Scene-Format"], blob: o.body, hidden: document.visibilityState }); return fetch0.apply(this, arguments); };
    });
    await page.goto(BASE + "manifest.json");
    await page.evaluate((st, rt) => {
      localStorage.clear();
      localStorage.setItem("poolMasterCounter.state.v2", JSON.stringify({ players: [], gameHistory: st }));
      localStorage.setItem("poolMasterCounter.ratings.v1", JSON.stringify(rt));
    }, games.slice().reverse(), ratings);
    await page.goto(BASE + "cues.html", { waitUntil: "networkidle2" });
    await sleep(1000);

    // the choice, at first
    const look = () => page.evaluate(() => {
      const r = document.querySelector(".cv-one-opts"), box = r.querySelector(".cv-one-3d"), sel = r.querySelector(".cv-one-3d-view");
      return { text: box.closest("label").textContent.trim(), title: box.closest("label").title, on: box.checked, view: sel.value, greyed: sel.disabled, options: [...sel.options].map((o) => o.textContent), kept: localStorage.getItem("pmc-one-video"),
        scripts: [...document.scripts].map((s) => s.getAttribute("src") || "").filter((s) => /night-(play|map|braid)/.test(s)), np: !!window.PMCNightPlay };
    });
    let o = await look();
    check("☐ \"" + o.text + "\" off at first, its view " + JSON.stringify(o.options) + " greyed; the night's scripts not on the page (" + JSON.stringify(o.scripts) + ")",
      o.text === "🧊 3D scenes" && !o.on && o.view === "map" && o.greyed && JSON.stringify(o.options) === JSON.stringify(["🗺️ Map", "🧵 The whole night"]) && /^Before every winning shot/.test(o.title) && !o.scripts.length && !o.np, o);
    const rec = await page.browser().newPage();
    await rec.goto(BASE + "record.html", { waitUntil: "domcontentloaded" });
    await sleep(800);
    const recScripts = await rec.evaluate(() => ({ np: !!window.PMCNightPlay, map: !!window.PMCNightMap, scripts: [...document.scripts].map((s) => s.getAttribute("src") || "").filter((s) => /night-(play|map|braid)/.test(s)), box: !!document.querySelector(".cv-one-3d") }));
    check("record.html: the box there, the night's scripts not loaded while it records - " + JSON.stringify(recScripts), recScripts.box && !recScripts.np && !recScripts.map && !recScripts.scripts.length, recScripts);
    await rec.close();
    await page.evaluate(() => { const b = document.querySelector(".cv-one-3d"); b.checked = true; b.dispatchEvent(new Event("change", { bubbles: true })); });
    o = await look();
    check("☑: the view to pick from, kept on this device - " + o.kept, o.on && !o.greyed && JSON.parse(o.kept).scenes3d === true && JSON.parse(o.kept).scenesView === "map", o);

    // check the five
    const pick = (ids) => page.evaluate((ids) => {
      document.querySelectorAll("input.cv-pick:checked").forEach((b) => b.click());
      ids.forEach((cid) => document.querySelector('input.cv-pick[data-id="' + cid + '"]').click());
      return document.querySelector(".cv-picked").textContent;
    }, ids);
    const picked = await pick(picks.map((c) => c.id));
    check("☑ " + picked, picked === "5 checked", picked);
    let reelBody = null;
    const sceneHeads = [];
    page.on("request", (r) => {
      if (/\/api\/rec\/reel$/.test(r.url())) reelBody = JSON.parse(r.postData());
      if (/\/api\/rec\/reel\/scene$/.test(r.url())) sceneHeads.push(r.headers()["x-scene-format"]);
    });
    // 🎞 One video - the tab in the background while the scenes are drawn
    const make = async (bg) => {
      reelBody = null; sceneHeads.length = 0;
      await page.evaluate(() => { window.__drawn = []; window.__scenes = []; document.querySelector('.cv-group [data-g="one"]').click(); });
      let other = null;
      if (bg) { other = await browser.newPage(); await other.goto(BASE + "manifest.json"); await other.bringToFront(); }
      const seen = [];
      let said = "";
      const began = Date.now();
      for (let i = 0; i < 1200; i++) {
        const st = await page.evaluate(() => { const el = document.querySelector(".cv-status"), bar = el.querySelector(".cv-prog-bar"), sub = el.querySelector(".cv-prog-sub"), txt = el.querySelector(".cv-prog-text");
          return { text: el.textContent, bar: bar ? parseFloat(bar.style.width) : null, sub: sub && sub.textContent, words: txt && txt.textContent, hidden: document.visibilityState }; });
        said = st.text;
        if (st.words) seen.push(st);
        if (/^🎞 (One video|Couldn't)/.test(said)) break;
        await sleep(200);
      }
      if (other) { await other.close(); await page.bringToFront(); }
      return { seen, said, ms: Date.now() - began };
    };
    const run1 = await make(true);
    const sceneWords = run1.seen.filter((x) => /Drawing the 3D scenes/.test(x.words)), clipWords = run1.seen.filter((x) => /Making one video/.test(x.words));
    const subs = [...new Set(sceneWords.map((x) => x.sub))], sb = sceneWords.map((x) => x.bar);
    check("🧊 while it draws (the tab in the background: " + JSON.stringify([...new Set(sceneWords.map((x) => x.hidden))]) + "): \"" + (sceneWords[0] && sceneWords[0].words) + "\", the bar " + JSON.stringify([...new Set(sb)].slice(0, 12)) + "%, " + JSON.stringify(subs.slice(0, 8)) + " - then the clips' (" + JSON.stringify([...new Set(clipWords.map((x) => x.sub))].slice(0, 4)) + ")",
      sceneWords.length >= 4 && sceneWords[0].words === "🧊 Drawing the 3D scenes..." && sb.every((b, k) => k === 0 || b >= sb[k - 1]) && [1, 2, 3, 4].every((n) => subs.some((t) => new RegExp("^Drawing 3D scene " + n + " of 4 · \\d+%").test(t))) &&
      clipWords.length >= 1 && run1.seen.indexOf(clipWords[0]) > run1.seen.indexOf(sceneWords[sceneWords.length - 1]), { sceneWords: sceneWords.slice(-5), clipWords: clipWords.slice(0, 3) });
    const scenesAt = reelBody ? reelBody.clips.map((c) => (c.scene ? c.scene.secs : 0)) : null;
    check("four scenes sent (" + JSON.stringify(sceneHeads) + "), one before every checked winning shot - the whole one before Kim v Jo's 2nd game, Bob v Luc's, Kim v Bob's, the close-up before Kim v Jo's 3rd, none before the clicked cue: " + JSON.stringify(scenesAt),
      JSON.stringify(sceneHeads) === JSON.stringify(["h264", "h264", "h264", "h264"]) && JSON.stringify(scenesAt) === JSON.stringify([4.7, 2.5, 0, 4.7, 4.7]) && reelBody.clips.every((c) => !c.scene || /^s[a-z0-9]+$/.test(c.scene.id)), { sceneHeads, scenesAt });
    const drawn = await page.evaluate(() => window.__drawn);
    const has = (s) => drawn.indexOf(s) !== -1;
    check("each scene drawn as ▶ Play draws its match: \"Match 1 of 3 · 8-Ball\", \"Kim\" \"  v  \" \"Jo\", then \"  1 – 0  \" (Kim won the first), \"  1 – 1  \" before the 3rd; \"Match 2 of 3 · 9-Ball\" and \"Match 3 of 3 · 8-Ball\" at \"  0 – 0  \"; the caption \"Match 1 of 3 · ... · Kim v Jo\"",
      has("Match 1 of 3 · 8-Ball") && has("Match 2 of 3 · 9-Ball") && has("Match 3 of 3 · 8-Ball") && has("  v  ") && has("  1 – 0  ") && has("  0 – 0  ") && drawn.some((t) => /^Match 1 of 3 · .+ · Kim v Jo$/.test(t)) && has("  1 – 1  ") && !has("  2 – 0  ") && !has("  2 – 1  "),
      drawn.filter((t) => /Match|–|  v  /.test(t)).slice(0, 40));
    const winners = drawn.filter((t) => /🏆.* won/.test(t));
    check("...no winners drawn in a scene (the real shot and its card say that): " + JSON.stringify(winners), winners.length === 0, winners);
    // a scene as it was sent: every frame there
    const sent = await page.evaluate(async () => {
      const s = window.__scenes[0];
      if (!s) return null;
      const buf = new Uint8Array(await s.blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));
      return { format: s.format, b64: btoa(bin), n: window.__scenes.length, hidden: window.__scenes.map((x) => x.hidden) };
    });
    let frames = null;
    if (sent) {
      const f = path.join(TMP, "scene1.h264");
      fs.writeFileSync(f, Buffer.from(sent.b64, "base64"));
      try { frames = +execFileSync(FFPROBE, ["-v", "error", "-f", "h264", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames,width,height", "-of", "csv=p=0", f]).toString().trim().split(",").pop(); } catch (e) { frames = String(e.message).slice(0, 200); }
      if (OUT) fs.copyFileSync(f, path.join(OUT, "scene1.h264"));
    }
    check("...each drawn frame by frame: the first one sent is " + frames + " frames of H.264 (4.7 s at 30 fps), drawn with the tab " + JSON.stringify(sent && sent.hidden), frames === 141, { frames, sent: sent && { format: sent.format, n: sent.n, hidden: sent.hidden } });

    // the video
    const hl = path.join(ROOT, "Highlights");
    const reelFile = fs.existsSync(hl) ? fs.readdirSync(hl).filter((f) => /\.mp4$/.test(f)).map((f) => path.join(hl, f))[0] : null;
    const info = reelFile ? JSON.parse(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", reelFile]).toString()) : null;
    const v = info && info.streams.find((s) => s.codec_type === "video"), dur = info ? Number(info.format.duration) : 0;
    check("🎞 \"" + run1.said + "\" (" + Math.round(run1.ms / 1000) + " s) - " + (reelFile && path.basename(reelFile)) + ": " + dur.toFixed(1) + " s (5 x 6 s clips, 4 x 3 s cards, 3 x 4.7 s + 2.5 s scenes = 58.6), " + (v ? v.width + " x " + v.height : "-") + ", sound " + !!(info && info.streams.some((s) => s.codec_type === "audio")),
      /^🎞 One video: 5 clips, 0:5[89] - downloaded, and kept in .+Highlights \(.+\.mp4\)\. 🧊 3D scenes: 4\.$/.test(run1.said) && Math.abs(dur - 58.6) < 0.5 && v && v.width === 1920 && v.height === 1080 && info.streams.some((s) => s.codec_type === "audio"), { said: run1.said, dur, info });
    if (reelFile) {
      const dec = spawnSync(FF, ["-v", "error", "-i", reelFile, "-f", "null", "-"]);
      check("...it decodes from start to end without an error" + (String(dec.stderr).trim() ? ": " + String(dec.stderr).trim().slice(0, 300) : ""), dec.status === 0 && !String(dec.stderr).trim(), String(dec.stderr));
      // the times: scene 1 0-4.7; Kim v Jo game 2 4.7-10.7, its card -13.7; the close-up 13.7-16.2; game 3 16.2-22.2, card -25.2;
      // the clicked cue 25.2-31.2; scene 2 31.2-35.9; Bob v Luc 35.9-41.9, card -44.9; scene 3 44.9-49.6; Kim v Bob 49.6-55.6, card -58.6
      const T = { s1a: 0.6, s1names: 3.0, s1play: 4.5, c1: 5.6, card1: 12.0, again: 15.2, c2: 17.5, cue: 28, s2: 33.5, s3start: 45.0, s3: 47.5, c3: 50.5 };
      const full = (t) => colourAt(reelFile, t, 0, 0, 1920, 1080);
      const at = {};
      Object.keys(T).forEach((k) => { at[k] = full(T[k]); });
      const dark = (c) => lum(c) < 140 && c[0] >= c[2], bright = (c) => lum(c) > 240;
      check("...the scenes dark - the night's picture - at their times (" + ["s1a", "s1names", "s1play", "again", "s2", "s3"].map((k) => k + " " + at[k].join(",")).join("; ") + "), the recording right after each (" + ["c1", "c2", "cue", "c3"].map((k) => k + " " + at[k].join(",")).join("; ") + ")",
        ["s1a", "s1names", "s1play", "again", "s2", "s3"].every((k) => dark(at[k])) && ["c1", "c2", "cue", "c3"].every((k) => bright(at[k])), at);
      // (the card before a scene - Bob v Luc's - fading off over its start: the middle of the picture lit by the card at 44.95 s, not at 45.8 s)
      const mid = (t) => colourAt(reelFile, t, 760, 400, 400, 280);
      const cardOn = mid(44.0), cardGoing = mid(44.95), cardGone = mid(45.8);
      check("...Bob v Luc's score card fading off over Kim v Bob's scene: " + cardOn.join(",") + " -> " + cardGoing.join(",") + " -> " + cardGone.join(","), lum(cardGoing) > lum(cardGone) + 20 && lum(cardOn) > lum(cardGone), { cardOn, cardGoing, cardGone });
      const quiet = loudness(reelFile, 1, 3), tone = loudness(reelFile, 6, 3), quiet2 = loudness(reelFile, 14.2, 1.6), quiet3 = loudness(reelFile, 46.0, 2.5);
      check("...silent under the scenes (" + quiet + " dB, " + quiet2 + " dB, " + quiet3 + " dB), the recording's tone in the clips (" + tone + " dB)", quiet < -60 && quiet2 < -60 && quiet3 < -60 && tone > -40, { quiet, tone, quiet2, quiet3 });
      [["s1_zoom_in", T.s1a], ["s1_who_plays", T.s1names], ["s1_play_starts", T.s1play], ["s1_into_clip", 4.85], ["clip1", T.c1], ["again_close_up", T.again], ["again_into_clip", 16.35], ["s2_who_plays", 34.0], ["s3_card_fading", 45.05], ["s3_play_starts", 49.4]].forEach(([n, t]) => frame(reelFile, t, "one_video_3d_" + n + ".png"));
    }
    const left = fs.existsSync(SCENES) ? fs.readdirSync(SCENES).filter((f) => sent && reelBody && reelBody.clips.some((c) => c.scene && f.indexOf(c.scene.id) === 0)) : [];
    check("...the scenes gone from the computer's temporary folder once it's made (" + left.length + " left)", reelBody && left.length === 0, left);

    // 🧵 The whole night; no VideoEncoder: JPEG pictures
    await page.evaluate(() => { const s = document.querySelector(".cv-one-3d-view"); s.value = "braid"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    const run2 = await make(false);
    const braid = await page.evaluate(() => ({ braid: !!window.PMCNightBraid, scripts: [...document.scripts].map((s) => s.getAttribute("src") || "").filter((s) => /night-/.test(s)) }));
    check("🧵 The whole night: \"" + run2.said + "\" - " + JSON.stringify(sceneHeads) + ", its script fetched with the page's tag " + JSON.stringify(braid.scripts),
      /🧊 3D scenes: 4\.$/.test(run2.said) && sceneHeads.length === 4 && braid.braid && braid.scripts.every((s) => /\?v=20\d{6}[a-z]$/.test(s)) && braid.scripts.some((s) => /night-braid/.test(s)) && braid.scripts.some((s) => /night-play/.test(s)), { said: run2.said, sceneHeads, braid });
    if (OUT) { const hl2 = fs.readdirSync(hl).map((f) => path.join(hl, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]; frame(hl2, 3.0, "one_video_3d_braid_who_plays.png"); }
    await page.evaluate(() => { const s = document.querySelector(".cv-one-3d-view"); s.value = "map"; s.dispatchEvent(new Event("change", { bubbles: true })); window.VideoEncoder = undefined; });
    const run3 = await make(false);
    check("no VideoEncoder: drawn as JPEG pictures (" + JSON.stringify(sceneHeads) + "), the video made all the same - \"" + run3.said + "\"", JSON.stringify(sceneHeads) === JSON.stringify(["mjpeg", "mjpeg", "mjpeg", "mjpeg"]) && /^🎞 One video: 5 clips, 0:5[89] - .+ 🧊 3D scenes: 4\.$/.test(run3.said), { sceneHeads, said: run3.said });
    if (OUT) { const hl3 = fs.readdirSync(hl).map((f) => path.join(hl, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]; frame(hl3, 3.0, "one_video_3d_mjpeg_who_plays.png"); }
    void other;
  } finally {
    check("no page errors", errors.length === 0, errors);
    await browser.close();
    server.kill();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack)); process.exit(1); });
