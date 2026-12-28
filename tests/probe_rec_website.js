// 🎬 Recording on the website (js/rec-store.js - 2026-12-06, the user: "if I run it all from the
// website, could it run in a second tab and can we keep the same functionnality?"): the site from a
// plain file server (no /api - Cloudflare's or GitHub's), a fake camera (a moving test picture).
// The folder: this browser's own storage handed to the page as if picked (a probe can't use the
// folder picker) - the same calls as a real folder.
// Checks: the scoreboard's 🎬 Record opens the recording page (Chrome on a computer), not the in-app
// panel; no folder yet: the 📁 line asks, the cues list says why it's empty; a folder: the line says
// where; recording with a new file every 8 s, a ⭐ mark and its finish, ⏸ and ▶: the Mac's own files
// in the folder (session.json with its parts, pauses and end, each part's file its noted size, cues.json
// with the cue), nothing left in the browser's pieces; the part being recorded plays while it records;
// the files decode (ffprobe); the scoreboard heard (who's playing, for the cue's name); the cues list
// lists the recording, plays a cue from the folder's file; ⬇ Export cuts it (Clips/, downloaded, decodes);
// 🏆 a game won while recording: its clip joined across two files; 📁 the day's cue folder; 🎞 One
// video made in the browser (cards, captions, 3D scenes - an MP4 with sound that decodes);
// the tab closed mid-recording: its pieces written out when the page opens again; 🗑 Delete: to
// "Deleted recordings", its cues gone; the cues page (cues.html) sees the same.
// usage: node tests/probe_rec_website.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { spawnSync, execFileSync } = require("child_process");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.join(__dirname, "..");
// (PMC_BASE: the live site instead - PMC_RESOLVE "host ip" if this computer's DNS doesn't know it yet)
const PORT = 4519, BASE = process.env.PMC_BASE || "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
const TMP = path.join(__dirname, "tmphome", "rec-website");
const FF = fs.existsSync("/opt/homebrew/bin/ffprobe") ? "/opt/homebrew/bin/" : "";
function makeY4m(file) {
  const W = 320, H = 180, N = 30, parts = [Buffer.from("YUV4MPEG2 W" + W + " H" + H + " F10:1 Ip A1:1 C420jpeg\n")];
  for (let f = 0; f < N; f++) {
    const Y = Buffer.alloc(W * H), U = Buffer.alloc(W * H / 4, 128), V = Buffer.alloc(W * H / 4, 128);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) Y[y * W + x] = ((x + f * 8) % 64 < 32) ^ ((y + f * 3) % 48 < 24) ? 200 : 40;
    parts.push(Buffer.from("FRAME\n"), Y, U, V);
  }
  fs.writeFileSync(file, Buffer.concat(parts));
}
// (in the page: the test folder - this browser's storage, "Test/Pool Master Counter")
const FOLDER = async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle("Test", { create: true })).getDirectoryHandle("Pool Master Counter", { create: true });
// what's in it: { name: { kind, size, files } }
async function listing(pg) {
  return pg.evaluate(async (folderSrc) => {
    const folder = await eval("(" + folderSrc + ")")();
    const walk = async (dir) => {
      const out = {};
      for await (const [n, h] of dir.entries()) out[n] = h.kind === "file" ? { kind: "file", size: (await h.getFile()).size } : { kind: "dir", files: await walk(h) };
      return out;
    };
    return walk(folder);
  }, FOLDER.toString());
}
async function readText(pg, parts) {
  return pg.evaluate(async (folderSrc, parts) => {
    let d = await eval("(" + folderSrc + ")")();
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    return (await (await d.getFileHandle(parts[parts.length - 1])).getFile()).text();
  }, FOLDER.toString(), parts);
}
async function readBytes(pg, parts) {
  const b64 = await pg.evaluate(async (folderSrc, parts) => {
    let d = await eval("(" + folderSrc + ")")();
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    const buf = new Uint8Array(await (await (await d.getFileHandle(parts[parts.length - 1])).getFile()).arrayBuffer());
    let s = ""; for (let i = 0; i < buf.length; i += 32768) s += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));
    return btoa(s);
  }, FOLDER.toString(), parts);
  return Buffer.from(b64, "base64");
}
const piecesLeft = (pg) => pg.evaluate(() => new Promise((ok) => {
  const r = indexedDB.open("pmc-rec-store");
  r.onsuccess = () => { const t = r.result.transaction("pieces").objectStore("pieces").count(); t.onsuccess = () => ok(t.result); t.onerror = () => ok(-1); };
  r.onerror = () => ok(-1);
}));

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  const y4m = path.join(TMP, "moving.y4m");
  makeY4m(y4m);
  // (the website: files only - /api/... answers the 404 page, as Cloudflare does)
  const site = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, BASE).pathname);
    if (p.endsWith("/")) p += "index.html";
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || p.startsWith("/api/") || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>404</title>Not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  });
  if (!process.env.PMC_BASE) await new Promise((ok) => site.listen(PORT, ok));
  const browser = await puppeteer.launch({
    executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 },
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + y4m, "--autoplay-policy=no-user-gesture-required"].concat(process.env.PMC_RESOLVE ? ["--host-resolver-rules=MAP " + process.env.PMC_RESOLVE] : [])
  });
  const errors = [];
  try {
    // ---- the scoreboard: 🎬 Record opens the recording page in a tab of its own ----
    const board = await browser.newPage();
    board.on("pageerror", (e) => errors.push("board: " + e.message));
    await board.goto(BASE + "manifest.json");
    await board.evaluate(() => { localStorage.clear(); localStorage.setItem("poolMasterCounter.onboardingSeen.v1", "1"); localStorage.setItem("poolMasterCounter.migratedFromRepo.v1", "1"); localStorage.setItem("poolMasterCounter.recordingConsent.v1", "probe"); });
    await board.goto(BASE, { waitUntil: "networkidle2" });
    await sleep(1500);
    const opened = await board.evaluate(() => {
      const was = window.open, got = [];
      window.open = (u, n) => { got.push([u, n]); return null; };
      document.getElementById("btn-open-recorder").click();
      window.open = was;
      return { got, panelHidden: document.getElementById("local-record-panel").classList.contains("hidden") };
    });
    check("on the website in Chrome: 🎬 Record opens the recording page (record.html), not the in-app panel", opened.got.length === 1 && opened.got[0][0] === "record.html" && opened.panelHidden, opened);
    // a game for the recording to name its cues by: Luigi against Luc, 8-ball, race to 5
    await board.evaluate(async () => {
      for (const n of ["Luigi", "Luc"]) {
        const input = document.getElementById("new-player-name"), btn = document.getElementById("btn-add-player");
        input.value = n; input.dispatchEvent(new Event("input", { bubbles: true })); btn.disabled = false; btn.click();
        await new Promise((r) => setTimeout(r, 200));
      }
    });
    for (const t of ["Luigi plays against Luc", "play 8-ball", "race to 5", "Luigi wins the game", "nice game"]) { await board.evaluate((t) => window.PMCVoice.handleText(t), t); await sleep(400); }
    await board.evaluate(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true })); });

    // ---- the recording page, no folder yet ----
    let rec = await browser.newPage();
    rec.on("pageerror", (e) => errors.push("record: " + e.message));
    await rec.goto(BASE + "record.html", { waitUntil: "domcontentloaded" });
    for (let i = 0; i < 40; i++) { if (await rec.evaluate(() => document.getElementById("out").videoWidth > 0)) break; await sleep(250); }
    await sleep(1500);
    const none = await rec.evaluate(() => ({ local: window.PMCRecStore.isLocal(), bar: !document.getElementById("folderBar").hidden && document.getElementById("folderBar").classList.contains("ask"), button: (document.querySelector("#folderBar button.go") || {}).textContent || "", pill: document.getElementById("folderText").textContent, info: document.querySelector(".cv-info").textContent }));
    check("no server: the page knows it's on its own (js/rec-store.js answers)", none.local, none);
    check("no folder yet: the 📁 line asks for one (📁 Choose a folder)", none.bar && /Choose a folder/.test(none.button) && /No folder chosen/.test(none.pill), none);
    check("no folder yet: the cues list says why it's empty", /Choose a folder for the recordings/.test(none.info), none);
    if (OUT) await rec.screenshot({ path: path.join(OUT, "rec_website_1_no_folder.png") });

    // ---- a folder (as if picked) ----
    await rec.evaluate(async (folderSrc) => { await window.PMCRecStore._useDirectory(await eval("(" + folderSrc + ")")(), "Test › Pool Master Counter"); }, FOLDER.toString());
    await sleep(800);
    const set = await rec.evaluate(() => ({ bar: document.getElementById("folderBar").textContent, ask: document.getElementById("folderBar").classList.contains("ask"), pill: document.getElementById("folderText").textContent }));
    check("a folder: the line says where (“Test › Pool Master Counter” on this computer)", /Saving to “Test › Pool Master Counter” on this computer/.test(set.bar) && !set.ask && /Saved to Test › Pool Master Counter by this browser/.test(set.pill), set);

    // ---- recording: a new file every 8 s; a mark and its finish; ⏸ and ▶; ⏹ ----
    // (Chrome hands over its MP4 a fragment at a time - every 4 s or so, not every 2: waited for)
    const firstPiece = async () => { for (let i = 0; i < 40 && !((await piecesLeft(rec)) > 0); i++) await sleep(250); };
    await rec.evaluate(() => window.PMCRecorder.setPartMs(8000));
    await rec.click("#recordBtn");
    await firstPiece();
    const boardSeen = await rec.evaluate(() => document.getElementById("boardText").textContent);
    check("the recording tab hears the website's scoreboard (same site): Luigi-vs-Luc · 8-Ball", /Luigi-vs-Luc · 8-Ball/.test(boardSeen), boardSeen);
    const id = await rec.evaluate(() => window.PMCRecorder.state().id);
    // the part being recorded, played from what's recorded so far
    const livePlay = await rec.evaluate(async (id) => {
      const u = await window.PMCRecStore.src("/api/rec/" + encodeURIComponent(id) + "/file/part-001.mp4?live=1");
      const v = document.createElement("video"); v.muted = true; v.src = u;
      return new Promise((ok) => { v.onloadedmetadata = () => ok({ url: u.slice(0, 5), duration: v.duration }); v.onerror = () => ok({ error: v.error && v.error.message }); setTimeout(() => ok({ timeout: true }), 5000); });
    }, id);
    check("while it records: the file being recorded plays (from this browser's pieces)", livePlay.url === "blob:" && livePlay.duration > 0.5, livePlay);
    await rec.evaluate(() => window.PMCRecorder.mark("probe"));
    await sleep(2000);
    await rec.evaluate(() => window.PMCRecorder.finish());
    // (a game won on the scoreboard while it records: 🏆 its winning shot later - its clip runs past
    // the end of part 1, into part 2)
    await board.evaluate(() => window.PMCVoice.handleText("Luc wins the game"));
    await sleep(4000); // (part 1 ends at 8 s)
    await rec.evaluate(() => window.PMCRecorder.pause());
    await sleep(2000);
    await rec.evaluate(() => window.PMCRecorder.resume());
    await sleep(3500);
    await rec.evaluate(() => window.PMCRecorder.stop());
    await sleep(2500);
    const files = await listing(rec);
    const sess = JSON.parse(await readText(rec, [id, "session.json"]));
    const partsOk = sess.parts.length >= 3 && sess.parts.every((p) => p.endedAt && p.bytes > 0 && files[id].files[p.file] && files[id].files[p.file].size === p.bytes);
    check("⏹: the recording's folder as the Mac makes it - " + id + "/session.json, part-001.mp4... (" + sess.parts.length + " files, each its noted size)", partsOk, { parts: sess.parts, files: files[id] });
    check("session.json: its start, end, ⏸ pause (from - to)", sess.startedAt && sess.endedAt > sess.startedAt && sess.pauses && sess.pauses.length === 1 && sess.pauses[0].to > sess.pauses[0].from && !sess.pausedAt, sess);
    const cues = JSON.parse(await readText(rec, ["cues.json"]));
    const cue = cues.filter((c) => c.session === id && c.kind !== "game")[0];
    check("cues.json: the ⭐ mark, finished, named from the scoreboard (Luigi-vs-Luc-8-Ball...)", cue && cue.endedAt > cue.startedAt && /^Luigi-vs-Luc-8-Ball/.test(cue.name), cues);
    check("nothing left in the browser's own pieces once the files are written", (await piecesLeft(rec)) === 0, await piecesLeft(rec));
    if (FF) {
      const f1 = path.join(TMP, "part-001.mp4");
      fs.writeFileSync(f1, await readBytes(rec, [id, sess.parts[0].file]));
      let dur = 0, err = "";
      try { dur = parseFloat(execFileSync(FF + "ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f1]).toString()); execFileSync(FF + "ffmpeg", ["-v", "error", "-i", f1, "-f", "null", "-"]); } catch (e) { err = String(e.stderr || e.message).slice(0, 300); }
      check("part-001.mp4 is a video that decodes (ffprobe: about 8 s)", !err && dur > 5 && dur < 11, { dur, err });
    }

    // ---- the cues list: the recording, a cue played from the folder's file ----
    await rec.evaluate(() => window.PMCRecorder.viewer.refresh());
    await sleep(800);
    const vst = await rec.evaluate(() => { const s = window.PMCRecorder.viewer.state(); return { sessions: s.sessions.map((x) => x.id), cues: s.cues.length }; });
    check("the cues list lists the recording and its cue", vst.sessions.indexOf(id) !== -1 && vst.cues >= 1, vst);
    const played = await rec.evaluate(async (cueId) => {
      window.PMCRecorder.viewer.select(cueId, false);
      const v = document.querySelector(".cv-video");
      for (let i = 0; i < 40 && !(v.readyState >= 1); i++) await new Promise((r) => setTimeout(r, 100));
      return { src: (v.getAttribute("src") || "").slice(0, 5), ready: v.readyState, at: v.currentTime };
    }, cue && cue.id);
    check("a cue picked: played from the folder's file (blob:), at the cue's start", played.src === "blob:" && played.ready >= 1, played);
    // ⬇ Export: cut out here (js/mp4-clip.js), kept in Clips/, downloaded
    const exp = await rec.evaluate(async () => {
      window.__downloads = [];
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__downloads.push({ name: this.download, url: this.href.slice(0, 5) }); return; } return click.call(this); };
      const b = document.querySelector('.cv-edit [data-a="export"]'), was = { disabled: b.disabled, title: b.title };
      await window.PMCRecorder.viewer.exportClip();
      for (let i = 0; i < 30 && !window.__downloads.length; i++) await new Promise((r) => setTimeout(r, 100));
      return { was, downloads: window.__downloads, said: document.querySelector(".cv-status").textContent };
    });
    const clipName = cue && cue.name + ".mp4", clipsNow = (await listing(rec)).Clips;
    check("⬇ Export works on the website: \"" + exp.said + "\" - in Clips/, downloaded (blob:)", !exp.was.disabled && /cut it out/.test(exp.was.title) && clipsNow && clipsNow.files[clipName] && exp.downloads.length === 1 && exp.downloads[0].name === clipName && exp.downloads[0].url === "blob:" && /Test › Pool Master Counter › Clips/.test(exp.said), { exp, clips: clipsNow && Object.keys(clipsNow.files) });
    const probe = async (parts) => {
      const f = path.join(TMP, "clip.mp4");
      fs.writeFileSync(f, await readBytes(rec, parts));
      let dur = 0, err = "";
      try { dur = parseFloat(execFileSync(FF + "ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString()); execFileSync(FF + "ffmpeg", ["-v", "error", "-i", f, "-f", "null", "-"]); } catch (e) { err = String(e.stderr || e.message).slice(0, 300); }
      return { dur, err };
    };
    if (FF && clipsNow && clipsNow.files[clipName]) {
      const pr = await probe(["Clips", clipName]), want = (cue.endedAt - cue.startedAt) / 1000;
      check("the clip: an ordinary MP4 about as long as the cue (" + pr.dur.toFixed(1) + " s, the cue " + want.toFixed(1) + " s - from the key frame before), it decodes", !pr.err && pr.dur >= want - 0.5 && pr.dur < want + 6, { pr, want });
    }
    // 🏆 Winning shots: the game won while it recorded, its clip cut across part 1 and part 2
    // (its ☐, then the one 🏆 above the recordings - 2026-12-21)
    await rec.evaluate((id) => { const box = document.querySelector('.cv-sess-box[data-id="' + id + '"]'); if (!box.checked) box.click(); document.querySelector(".cv-sess-group .cv-wins").click(); }, id);
    let win = null;
    for (let i = 0; i < 60 && !(win && win.clip); i++) { await sleep(250); win = JSON.parse(await readText(rec, ["cues.json"])).filter((c) => c.kind === "win" && c.session === id)[0]; }
    const winSaid = await rec.evaluate(() => document.querySelector('.cv-status[data-sec="after"]').textContent);
    check("🏆 Winning shots on the website: \"" + winSaid + "\" - a win cue with its clip (" + (win && win.clip) + ")", win && win.clip && /^winning shot Luc vs Luigi/.test(win.clip) && (await listing(rec)).Clips.files[win.clip], { win, winSaid });
    if (FF && win && win.clip) {
      const p1 = sess.parts[0], pr = await probe(["Clips", win.clip]), into2 = (Math.min(win.endedAt, sess.parts[1].endedAt) - p1.endedAt) / 1000;
      check("...its clip joined across two files: " + pr.dur.toFixed(1) + " s, past part 1's " + ((p1.endedAt - p1.startedAt) / 1000).toFixed(1) + " s (" + into2.toFixed(1) + " s of part 2), it decodes", !pr.err && into2 > 0.5 && pr.dur > (Math.min(win.endedAt, p1.endedAt) - Math.max(win.startedAt, p1.startedAt)) / 1000 + into2 - 1.5, { pr, into2, win, parts: sess.parts });
    }
    // 📁 the day's cue folder, made now: every cue of the day (not 🎱 game marks) cut into it
    const madeFolder = await rec.evaluate(async () => {
      const b = [...document.querySelectorAll(".cv-folder-make")][0];
      if (!b) return { none: document.querySelector(".cv-folders").textContent };
      b.click();
      for (let i = 0; i < 60 && !/📁 Pool Master Cues/.test(document.querySelector('.cv-status[data-sec="after"]').textContent); i++) await new Promise((r) => setTimeout(r, 250));
      return { said: document.querySelector('.cv-status[data-sec="after"]').textContent };
    });
    const dayDir = Object.keys(await listing(rec)).filter((n) => n.indexOf("Pool Master Cues ") === 0)[0], dayFiles = dayDir ? Object.keys((await listing(rec))[dayDir].files) : [];
    check("📁 the day's cue folder on the website: \"" + dayDir + "\" with both cues cut (" + dayFiles.length + ")", /^Pool Master Cues \d{4}-\d{2}-\d{2} .*Luc.*Luigi/.test(dayDir || "") && dayFiles.length === 2 && /📁 Pool Master Cues/.test(madeFolder.said || ""), { madeFolder, dayDir, dayFiles });
    // 🎞 One video, made in the browser (js/reel-worker.js): both cues checked, score cards, captions,
    // 🧊 3D scenes - into Highlights/, downloaded
    // (after 🏆 the list shows the day's winning shots: that one - its score card, its 3D scene)
    const pickIds = JSON.parse(await readText(rec, ["cues.json"])).filter((c) => c.session === id && c.kind === "win").map((c) => c.id);
    const one = await rec.evaluate(async (ids) => {
      // (each box looked up afresh: a click draws the list again)
      document.querySelectorAll("input.cv-pick:checked").forEach((x) => x.click());
      ids.forEach((cid) => { const x = document.querySelector('input.cv-pick[data-id="' + cid + '"]'); if (x && !x.checked) x.click(); });
      const d3 = document.querySelector(".cv-one-3d");
      if (d3 && !d3.checked) d3.click();
      window.__downloads = [];
      const btn = document.querySelector('.cv-group [data-g="one"]'), was = { disabled: btn.disabled, info: document.querySelector(".cv-info").textContent };
      btn.click();
      const t = Date.now();
      let said = "";
      for (let i = 0; i < 600; i++) { said = document.querySelector('.cv-status[data-sec="after"]').textContent; if (/^🎞 (One video:|Couldn't)/.test(said)) break; await new Promise((r) => setTimeout(r, 250)); }
      return { was, said, ms: Date.now() - t, downloads: window.__downloads };
    }, pickIds);
    const hl = (await listing(rec)).Highlights, reelName = hl && Object.keys(hl.files).filter((n) => /\.mp4$/.test(n))[0];
    check("🎞 One video on the website: \"" + one.said.slice(0, 160) + "\" (" + Math.round(one.ms / 1000) + " s) - in Highlights/, downloaded", !one.was.disabled && !/One video isn't on the website/.test(one.was.info) && /^🎞 One video: 1 clips/.test(one.said) && /3D scenes: \d/.test(one.said) && reelName && one.downloads.length === 1 && one.downloads[0].url === "blob:", { one, hl });
    if (FF && reelName) {
      const f = path.join(TMP, "reel.mp4");
      fs.writeFileSync(f, await readBytes(rec, ["Highlights", reelName]));
      let info = null, err = "";
      try {
        info = JSON.parse(execFileSync(FF + "ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height:format=duration", "-of", "json", f]).toString());
        execFileSync(FF + "ffmpeg", ["-v", "error", "-i", f, "-f", "null", "-"]);
      } catch (e) { err = String(e.stderr || e.message).slice(0, 300); }
      const v = info && info.streams.filter((x) => x.codec_type === "video")[0], a = info && info.streams.filter((x) => x.codec_type === "audio")[0], dur = info ? parseFloat(info.format.duration) : 0;
      const clipsLen = (JSON.parse(await readText(rec, ["cues.json"])).filter((c) => c.session === id && c.kind === "win").reduce((t, c) => t + (c.endedAt - c.startedAt) / 1000, 0));
      check("...an ordinary MP4: H.264 1920x1080" + (a ? " + AAC sound" : "") + ", " + dur.toFixed(1) + " s (the clip " + clipsLen.toFixed(1) + " s, a 3 s score card, the 3D scene), it decodes", !err && v && v.codec_name === "h264" && v.width === 1920 && v.height === 1080 && a && a.codec_name === "aac" && dur > clipsLen + 3 + 2, { err, info, clipsLen });
      if (OUT) for (const [n, at] of [["start", 1], ["mid", dur / 2], ["card", dur - 1.5]]) try { execFileSync(FF + "ffmpeg", ["-v", "error", "-y", "-ss", String(at), "-i", f, "-frames:v", "1", path.join(OUT, "rec_website_one_" + n + ".png")]); } catch (e) {}
    }
    // 🎵 the music, made on the website too (2026-12-21): two songs chosen (A 880 Hz, B 1760 Hz - 5 s
    // each), the One video again without its 3D scene, Table sound off - the songs one after the other in
    // its sound, decoded and mixed in the browser
    if (FF && reelName) {
      const SONGS = path.join(TMP, "songs"), songA = path.join(SONGS, "Song A.m4a"), songB = path.join(SONGS, "Song B.wav");
      fs.mkdirSync(SONGS, { recursive: true });
      execFileSync(FF + "ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=880:duration=5:sample_rate=44100", "-ac", "2", "-c:a", "aac", songA]);
      execFileSync(FF + "ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=1760:duration=5:sample_rate=44100", "-ac", "2", songB]);
      await (await rec.$(".cv-music-file")).uploadFile(songA, songB);
      for (let i = 0; i < 40 && (await rec.evaluate(() => document.querySelectorAll(".cv-song").length)) < 2; i++) await sleep(250);
      await rec.select(".cv-one-table", "off");
      const withMusic = await rec.evaluate(async (ids) => {
        document.querySelectorAll("input.cv-pick:checked").forEach((x) => x.click());
        ids.forEach((cid) => { const x = document.querySelector('input.cv-pick[data-id="' + cid + '"]'); if (x && !x.checked) x.click(); });
        const d3 = document.querySelector(".cv-one-3d");
        if (d3 && d3.checked) d3.click();
        document.querySelector('.cv-status[data-sec="after"]').textContent = "";
        document.querySelector('.cv-group [data-g="one"]').click();
        let said = "";
        for (let i = 0; i < 600; i++) { said = document.querySelector('.cv-status[data-sec="after"]').textContent; if (/^🎞 (One video:|Couldn't)/.test(said)) break; await new Promise((r) => setTimeout(r, 250)); }
        return { said, songs: [...document.querySelectorAll(".cv-song .nm")].map((x) => x.textContent) };
      }, pickIds);
      const mName = (/\(([^()]+\.mp4)\)\./.exec(withMusic.said) || [])[1], mf = path.join(TMP, "reel-music.mp4");
      if (mName) fs.writeFileSync(mf, await readBytes(rec, ["Highlights", mName]));
      const bandDb = (from, secs, hz) => {
        const r = spawnSync(FF + "ffmpeg", ["-hide_banner", "-ss", String(from), "-t", String(secs), "-i", mf, "-af", "bandpass=f=" + hz + ":width_type=q:w=8,astats=measure_overall=RMS_level:measure_perchannel=none", "-f", "null", "-"]);
        const m = String(r.stderr).match(/RMS level dB: (-?[0-9.]+|-inf)/g);
        return m ? parseFloat(m[m.length - 1].split(": ")[1]) || -120 : null;
      };
      const lv = mName ? { a: bandDb(0.8, 3, 880), aB: bandDb(0.8, 3, 1760), b: bandDb(5.5, 3, 1760), bA: bandDb(5.5, 3, 880) } : null;
      check("🎵 One video with music on the website: \"" + withMusic.said.slice(-60) + "\" - Song A (880 Hz) first " + (lv && lv.a) + " dB (1760: " + (lv && lv.aB) + "), Song B after 5 s " + (lv && lv.b) + " dB (880: " + (lv && lv.bA) + ")",
        /🎵 With the music: Song A, Song B\.$/.test(withMusic.said) && lv && lv.a > -30 && lv.aB < lv.a - 15 && lv.b > -30 && lv.bA < lv.b - 15, { withMusic, lv });
    }
    if (OUT) await rec.screenshot({ path: path.join(OUT, "rec_website_2_recorded.png"), fullPage: true });

    // ---- the tab closed mid-recording: its pieces written out next time ----
    // (a long file this time: the tab closes before it ends - the first piece waited for, up to 25 s)
    await rec.evaluate(() => window.PMCRecorder.setPartMs(60000));
    await rec.click("#recordBtn");
    await sleep(500);
    for (let i = 0; i < 100 && !((await piecesLeft(rec)) > 0); i++) await sleep(250);
    const id2 = await rec.evaluate(() => window.PMCRecorder.state().id);
    const before = await piecesLeft(rec);
    await rec.close({ runBeforeUnload: false });
    rec = await browser.newPage();
    rec.on("pageerror", (e) => errors.push("record 2: " + e.message));
    await rec.goto(BASE + "record.html", { waitUntil: "domcontentloaded" });
    await sleep(3500);
    const s2 = JSON.parse(await readText(rec, [id2, "session.json"]));
    const f2 = (await listing(rec))[id2].files;
    const p1 = s2.parts[0] || {};
    check("the tab closed mid-recording: its pieces (" + before + ") written out as " + id2 + "/" + p1.file + " when the page opens again, the recording ended there", before > 0 && p1.bytes > 0 && p1.endedAt > p1.startedAt && f2[p1.file] && f2[p1.file].size === p1.bytes && s2.endedAt === p1.endedAt && (await piecesLeft(rec)) === 0, { s2, f2, before });

    // ---- 🗑 Delete: to "Deleted recordings", its cues with it ----
    await rec.evaluate((id) => { window.PMCRecorder.viewer.deleteSession(id); window.PMCRecorder.viewer.deleteSession(id); }, id);
    await sleep(1500);
    const after = await listing(rec), cuesAfter = JSON.parse(await readText(rec, ["cues.json"]));
    const status = await rec.evaluate(() => document.querySelector('.cv-status[data-sec="after"]').textContent);
    check("🗑 Delete: the recording moved to “Deleted recordings” (put back or emptied by hand), its cues gone", !after[id] && after["Deleted recordings"] && after["Deleted recordings"].files[id] && !cuesAfter.some((c) => c.session === id) && /Deleted recordings/.test(status), { after: Object.keys(after), status });

    // ---- the cues page: the same folder, the same list ----
    const cp = await browser.newPage();
    cp.on("pageerror", (e) => errors.push("cues: " + e.message));
    await cp.goto(BASE + "cues.html", { waitUntil: "domcontentloaded" });
    await sleep(2000);
    const cst = await cp.evaluate(() => ({ sessions: window.PMCCues.state().sessions.map((s) => s.id), bar: document.getElementById("folderBar").textContent }));
    check("cues.html: the same folder (📁 line) and the recording left in it", cst.sessions.length === 1 && cst.sessions[0] === id2 && /Test › Pool Master Counter/.test(cst.bar), cst);
    const fold = await cp.evaluate(() => document.querySelector(".cv-folders").textContent);
    check("📁 Daily cue folders: listed there too (no \"not on the website yet\")", !/isn't on the website yet/.test(fold), fold);
    if (OUT) await cp.screenshot({ path: path.join(OUT, "rec_website_3_cues.png"), fullPage: true });
  } catch (e) {
    check("probe ran to the end", false, e.stack || e.message);
  }
  check("no page errors", errors.length === 0, errors);
  await browser.close();
  if (!process.env.PMC_BASE) site.close();
  console.log(fails ? fails + " FAILED" : "ALL PASSED");
  process.exit(fails ? 1 : 0);
})();
