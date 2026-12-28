// 🎵 One video's music (2026-12-21, the owner: "also while making the final movie, I would like to be
// able to add a sound track of my choice to the movie by uploading multiple files of music"). Its own
// server (5253, a throwaway HOME and temporary folder), a 30-second recording whose sound is a 220 Hz
// tone (the table's), two ⭐ cues of 4 s in it, and three files chosen at once: song B (a 1760 Hz tone,
// 5 s, WAV), song A (880 Hz, 5 s, M4A) and "notes.mp3" (not music):
// - the 🎵 Music row under the One video choices: "none - the table's own sound", Table sound greyed;
// - ＋ Add music with the three: B and A listed in that order with their lengths (0:05), "This browser
//   can't play notes.mp3 - not added"; Table sound now there;
// - ↑ on A: A then B; ✕ / ↑ draw the list again; after a reload: still A then B (kept on this device);
// - 🎞 One video of the two cues, Table sound "under the music": "🎵 With the music: A, B." - the songs
//   sent first (2), the reel told table 0.3; the movie's sound: A (880 Hz) loud in its first 4 s, B
//   (1760 Hz) after 5 s, the table's 220 Hz under them (some 10 dB down), the music fading at the end;
//   the songs gone from the server's temporary folder once it's made;
// - Table sound "off": no 220 Hz left; the songs again (a second movie);
// - ✕ both: no music - "🎵" not in the words, the table's own sound as before;
// - no page errors.
// usage: node tests/probe_one_video_music.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync, spawnSync } = require("child_process");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const PORT = 5253, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
const FF = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"].find((f) => fs.existsSync(f));
const FFPROBE = FF && FF.replace(/ffmpeg$/, "ffprobe");
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad2 = (n) => String(n).padStart(2, "0");
const folderId = (t) => { const d = new Date(t); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()) + " " + pad2(d.getHours()) + "h" + pad2(d.getMinutes()); };
// (how loud a tone is in a stretch of the movie: dB, its band alone - about -42 where it isn't)
const band = (file, from, secs, hz) => {
  const r = spawnSync(FF, ["-hide_banner", "-ss", String(from), "-t", String(secs), "-i", file, "-af", "bandpass=f=" + hz + ":width_type=q:w=8,astats=measure_overall=RMS_level:measure_perchannel=none", "-f", "null", "-"]);
  const m = String(r.stderr).match(/RMS level dB: (-?[0-9.]+|-inf)/g);
  return m ? parseFloat(m[m.length - 1].split(": ")[1]) || -120 : null;
};

(async () => {
  if (!FF) { console.log("SKIP no ffmpeg"); process.exit(0); }
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-one-music-"));
  const HOME = path.join(TMP, "home"), ROOT = path.join(HOME, "Movies", "Pool Master Counter"), SERVER_TMP = path.join(TMP, "tmp");
  fs.mkdirSync(ROOT, { recursive: true });
  fs.mkdirSync(SERVER_TMP);
  // a recording of 30 s, an hour ago: a test picture, the table's sound a 220 Hz tone
  const s0 = Math.floor((Date.now() - 3600000) / 60000) * 60000, id = folderId(s0);
  fs.mkdirSync(path.join(ROOT, id));
  execFileSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=duration=30:size=160x120:rate=10", "-f", "lavfi", "-i", "sine=frequency=220:duration=30:sample_rate=48000",
    "-c:v", "libx264", "-g", "10", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ac", "2", "-shortest", path.join(ROOT, id, "part-001.mp4")]);
  fs.writeFileSync(path.join(ROOT, id, "session.json"), JSON.stringify({ id, startedAt: s0, endedAt: s0 + 30000, mime: "video/mp4", ext: "mp4", parts: [{ n: 1, file: "part-001.mp4", startedAt: s0, endedAt: s0 + 30000 }] }));
  // the songs: B 1760 Hz (WAV), A 880 Hz (M4A), 5 s each - and a file that isn't music
  const SONGS = path.join(TMP, "songs");
  fs.mkdirSync(SONGS);
  const songB = path.join(SONGS, "Song B.wav"), songA = path.join(SONGS, "Song A.m4a"), notes = path.join(SONGS, "notes.mp3");
  execFileSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=1760:duration=5:sample_rate=44100", "-ac", "2", songB]);
  execFileSync(FF, ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=880:duration=5:sample_rate=44100", "-ac", "2", "-c:a", "aac", songA]);
  fs.writeFileSync(notes, "these are notes, not music\n");

  const server = spawn(process.execPath, [path.join(__dirname, "..", "server", "server.js")], { env: Object.assign({}, process.env, { HOME, PORT: String(PORT), TMPDIR: SERVER_TMP }), stdio: "ignore" });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(BASE + "manifest.json")).ok) break; } catch (e) {} await sleep(250); }
  // two ⭐ cues of 4 s: 3-7 s and 12-16 s in
  for (const [a, b, n] of [[3000, 7000, "first"], [12000, 16000, "second"]]) {
    await fetch(BASE + "api/rec/cues", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: n, startedAt: s0 + a, endedAt: s0 + b, session: id, player: "Luc", gameLabel: "8-Ball", gameType: "8ball" }) });
  }
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 1000 } });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(BASE + "manifest.json");
    await page.evaluate(() => { localStorage.setItem("pmc-one-video", JSON.stringify({ cards: false, captions: false, qscores: false, fade: 0, cardSecs: 3, debug: false, scenes3d: false })); });
    // (a download: noted, not made)
    await page.evaluateOnNewDocument(() => { window.__downloads = []; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__downloads.push(this.download); return; } return click.call(this); }; });
    await page.goto(BASE + "cues.html", { waitUntil: "networkidle2" });
    await sleep(1000);
    const row = () => page.evaluate(() => {
      const r = document.querySelector(".cv-one-music");
      return { text: r.textContent, songs: [...r.querySelectorAll(".cv-song")].map((x) => x.querySelector("b").textContent + " " + x.querySelector(".nm").textContent + " " + x.querySelector(".dim").textContent),
        table: r.querySelector(".cv-one-table").value, tableOff: r.querySelector(".cv-one-table").disabled, status: document.querySelector('.cv-status[data-sec="after"]').textContent };
    });
    let r = await row();
    check("the 🎵 Music row: \"" + r.text + "\", Table sound greyed", /^🎵 Music:none - the table's own sound＋ Add musicTable sound /.test(r.text) && !r.songs.length && r.tableOff, r);

    // ＋ Add music: the three at once
    const input = await page.$(".cv-music-file");
    await input.uploadFile(songB, songA, notes);
    for (let i = 0; i < 40; i++) { r = await row(); if (r.songs.length === 2 && r.status) break; await sleep(250); }
    check("＋ Add music, three files: " + JSON.stringify(r.songs) + " - \"" + r.status + "\", Table sound there", JSON.stringify(r.songs) === JSON.stringify(["1 Song B 0:05", "2 Song A 0:05"]) && r.status === "🎵 This browser can't play notes.mp3 - not added." && !r.tableOff && r.table === "quiet", r);
    await page.evaluate(() => [...document.querySelectorAll(".cv-song")][1].querySelector("button[data-song-up]").click());
    await sleep(300);
    r = await row();
    check("↑ on Song A: " + JSON.stringify(r.songs), JSON.stringify(r.songs) === JSON.stringify(["1 Song A 0:05", "2 Song B 0:05"]), r);
    await page.reload({ waitUntil: "networkidle2" });
    await sleep(1200);
    r = await row();
    check("after a reload, still: " + JSON.stringify(r.songs) + " (kept on this device)", JSON.stringify(r.songs) === JSON.stringify(["1 Song A 0:05", "2 Song B 0:05"]) && !r.tableOff, r);
    if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await page.screenshot({ path: path.join(OUT, "one_video_music.png"), fullPage: true }); }

    // 🎞 One video of the two cues
    let reelBody = null, sent = 0;
    page.on("request", (q) => { if (/\/api\/rec\/reel$/.test(q.url())) reelBody = JSON.parse(q.postData()); if (/\/api\/rec\/reel\/music$/.test(q.url())) sent++; });
    const make = async () => {
      await page.evaluate(() => {
        document.querySelector('.cv-status[data-sec="after"]').textContent = ""; // (the last one's words: not this one's)
        document.querySelectorAll("input.cv-pick:checked").forEach((x) => x.click());
        [...document.querySelectorAll(".cv-rows tr[data-id]")].forEach((tr) => { const x = tr.querySelector("input.cv-pick"); if (/^(first|second)$/.test(tr.querySelector("td.n").textContent)) x.click(); });
        document.querySelector('.cv-group [data-g="one"]').click();
      });
      let said = "", mixing = false;
      for (let i = 0; i < 480; i++) {
        const st = await page.evaluate(() => ({ text: document.querySelector('.cv-status[data-sec="after"]').textContent }));
        said = st.text;
        if (/Putting the music under it/.test(said)) mixing = true;
        if (/^🎞 (One video:|Couldn't)/.test(said)) break;
        await sleep(200);
      }
      const file = (/\(([^()]+\.mp4)\)\./.exec(said) || [])[1];
      return { said, mixing, file: file && path.join(ROOT, "Highlights", file) };
    };
    const one = await make();
    const dur = one.file && fs.existsSync(one.file) ? parseFloat(execFileSync(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", one.file]).toString()) : 0;
    check("🎞 One video with Table sound under the music: \"" + one.said + "\" - " + dur.toFixed(1) + " s", /^🎞 One video: 2 clips, 0:08 - downloaded, and kept in .+Highlights \(.+\.mp4\)\. 🎵 With the music: Song A, Song B\.$/.test(one.said) && Math.abs(dur - 8) <= 0.6, one);
    check("...the songs sent first (" + sent + "), the reel told them and table 0.3: " + JSON.stringify(reelBody && { music: reelBody.music, table: reelBody.table }), sent === 2 && reelBody && reelBody.music.length === 2 && reelBody.music.every((m) => /^m[a-z0-9]+$/.test(m.id)) && reelBody.table === 0.3, reelBody && { music: reelBody.music, table: reelBody.table });
    // (Song B: in the last 3 s - the music fading out from 5 s on, so a little lower)
    if (one.file) {
      const lv = { a: band(one.file, 0.8, 3, 880), aB: band(one.file, 0.8, 3, 1760), b: band(one.file, 5.3, 1.2, 1760), bA: band(one.file, 5.3, 1.2, 880), table: band(one.file, 0.8, 3, 220), end: band(one.file, 7.6, 0.35, 1760) };
      check("...its sound: Song A (880 Hz) first " + lv.a + " dB (1760: " + lv.aB + "), Song B after 5 s " + lv.b + " dB (880: " + lv.bA + "), the table's 220 Hz under them " + lv.table + " dB, fading at the end " + lv.end + " dB",
        lv.a > -26 && lv.aB < lv.a - 15 && lv.b > -34 && lv.bA < lv.b - 15 && lv.table < lv.a - 6 && lv.table > -40 && lv.end < lv.b - 6, lv);
    }
    const leftover = fs.existsSync(path.join(SERVER_TMP, "pmc-reel-music")) ? fs.readdirSync(path.join(SERVER_TMP, "pmc-reel-music")) : [];
    check("...the songs gone from the server's temporary folder once it's made (" + leftover.length + ")", leftover.length === 0, leftover);

    // Table sound off
    await page.select(".cv-one-table", "off");
    sent = 0;
    const two = await make();
    check("Table sound off: \"" + two.said.slice(0, 60) + "...\" - the songs sent again (" + sent + "), table 0", /🎵 With the music: Song A, Song B\.$/.test(two.said) && sent === 2 && reelBody.table === 0, two);
    if (two.file) {
      const t = band(two.file, 0.8, 3, 220), a = band(two.file, 0.8, 3, 880);
      check("...no 220 Hz left: " + t + " dB (Song A " + a + " dB)", t < a - 15 && t < -38, { t, a });
    }
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("pmc-one-video") || "{}").table);
    check("...Table sound kept on this device: \"" + kept + "\"", kept === "off", kept);

    // ✕ both: the table's own sound, no music
    await page.evaluate(() => { document.querySelector(".cv-song button[data-song-out]").click(); });
    await sleep(200);
    await page.evaluate(() => { document.querySelector(".cv-song button[data-song-out]").click(); });
    await sleep(300);
    r = await row();
    sent = 0;
    const three = await make();
    check("✕ both: \"" + r.text.slice(0, 50) + "\" - the video without music: \"" + three.said.slice(0, 70) + "\", nothing sent", !r.songs.length && r.tableOff && /^🎞 One video: 2 clips/.test(three.said) && !/🎵/.test(three.said) && sent === 0 && !reelBody.music, { r, three, sent });
    if (three.file) {
      const t = band(three.file, 0.8, 3, 220), a = band(three.file, 0.8, 3, 880);
      check("...its sound the table's own: 220 Hz " + t + " dB, no 880 (" + a + ")", t > -30 && a < t - 15, { t, a });
    }
  } finally {
    check("no page errors", errors.length === 0, errors);
    await browser.close();
    server.kill();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log("FAIL crashed: " + (e && e.stack)); process.exit(1); });
