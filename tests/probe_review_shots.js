// 🎯 Review shots and 🏁 After the game (2026-12-28, the owner: "in the video page I need the music and all the export
// (winning shots and video making to be in one collapsable section) i need the title of the sections to be bigger font
// animate the collapse expand ad it is in the main page the export functions should be in a section called "After the
// game" I need a section called review shots so it is clear that we keep recordint while we review shots, also add
// (will keep recording) in smaller font in the title. also I need the review speed to be in that section. I need also
// there a button that goes directly 5 seconds before the last shot, use shot detection for this. also an imput to go
// back X seconds so we can review doubtful shots"). Its own server (4319, a throwaway HOME), the recording page with a
// fake camera:
// - the sections: 🎯 Review shots (the player, 🐢 its speed, ⏪ the whole recording, ⏮, ⏪ back X s - 10 at first), "(will keep
//   recording)" smaller in its title while it records; 🏁 After the game (🏆 Winning shots, 🎞 One video and its
//   choices, 🎵 Music, ⬇ Export, the list); ⚙️ More settings, ❓ How it works, 📋 the log folded at first; the
//   titles big (1.2rem, upper case);
// - a tap on a bar: the body shrinks (an animation), then folded - aria-expanded, kept (the 🎞️ Cues page opened beside
//   it: folded too); again: it grows;
// - ⏮ with no shot yet: says so; the camera's shots kept (two, and a ball in a pocket with no shot): ⏮ plays from 5 s
//   before the last one, again: the one before, again: "No shot before that one"; said in 🎯's own line, not 🏁's;
// - ⏪ Back 7 s from 🔴 Live: 7 s earlier, the 7 kept; Enter in the box does it too;
// - stopped: no "(will keep recording)"; a phone's width: nothing wider than the screen; no page errors.
// usage: node tests/probe_review_shots.js [screenshot dir]
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const PORT = 4319, BASE = "http://localhost:" + PORT + "/";
const OUT = process.argv[2];
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 1400) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = 640, H = 360;
function makeY4m(file) {
  const Y = Buffer.alloc(W * H, 120), U = Buffer.alloc(W * H / 4, 90), V = Buffer.alloc(W * H / 4, 160);
  fs.writeFileSync(file, Buffer.concat([Buffer.from("YUV4MPEG2 W" + W + " H" + H + " F30:1 Ip A1:1 C420jpeg\nFRAME\n"), Y, U, V]));
}

(async () => {
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-review-shots-"));
  const HOME = path.join(TMP, "home");
  fs.mkdirSync(path.join(HOME, "Movies", "Pool Master Counter"), { recursive: true });
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server", "server.js")], { env: Object.assign({}, process.env, { HOME, PORT: String(PORT) }), stdio: "ignore" });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(BASE + "manifest.json")).ok) break; } catch (e) {} await sleep(250); }
  const y4m = path.join(TMP, "cam.y4m");
  makeY4m(y4m);
  const browser = await puppeteer.launch({
    executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 1000 },
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + y4m, "--autoplay-policy=no-user-gesture-required"]
  });
  const errors = [];
  const api = async (p, body) => (await fetch(BASE + p, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined)).json();
  try {
    const rec = await browser.newPage();
    rec.on("pageerror", (e) => errors.push("record: " + e.message));
    await rec.goto(BASE + "manifest.json");
    await rec.evaluate(() => localStorage.setItem("poolMasterCounter.recordingConsent.v1", "probe"));
    await rec.goto(BASE + "record.html", { waitUntil: "domcontentloaded" });
    for (let i = 0; i < 40; i++) { if (await rec.evaluate(() => document.getElementById("out").videoWidth > 0)) break; await sleep(250); }
    await sleep(600);
    await rec.evaluate(() => window.PMCRecorder.setPartMs(8000));
    await rec.click("#recordBtn");
    await sleep(1500);
    const live = ((await api("api/rec/sessions")).sessions || []).find((s) => !s.endedAt);
    const t0 = live.startedAt;
    await sleep(20000);
    await rec.evaluate(() => window.PMCRecorder.viewer.refresh());
    await sleep(1200);

    // the sections
    const look = () => rec.evaluate(() => {
      const sec = (k) => document.querySelector('.cv-sec[data-sec="' + k + '"]');
      const bar = (s) => s && s.querySelector(":scope > .fold-bar");
      const title = (s) => { const t = s && s.querySelector(".fold-title"); return t ? { text: t.textContent.replace(/\s+/g, " ").trim(), size: parseFloat(getComputedStyle(t).fontSize), upper: getComputedStyle(t).textTransform } : null; };
      const note = document.querySelector(".cv-keeps");
      const page = [...document.querySelectorAll("main > .fold-sec")].map((s) => ({ key: s.getAttribute("data-fold"), title: s.querySelector(".fold-title").textContent, folded: s.classList.contains("folded"), expanded: bar(s).getAttribute("aria-expanded") }));
      const r = sec("review"), a = sec("after");
      return {
        review: title(r), after: title(a), reviewFolded: r.classList.contains("folded"), afterFolded: a.classList.contains("folded"), afterExpanded: bar(a).getAttribute("aria-expanded"),
        note: note && !note.hidden ? { text: note.textContent, size: parseFloat(getComputedStyle(note).fontSize) } : null,
        inReview: [".cv-video", ".cv-speed", ".cv-whole", ".cv-jump .cv-lastshot", ".cv-jump .cv-back-secs", ".cv-edit", '.cv-status[data-sec="review"]'].filter((x) => !r.querySelector(x)),
        inAfter: [".cv-wins", ".cv-win-opts", ".cv-one-music", ".cv-music-file", '.cv-group [data-g="one"]', '.cv-group [data-g="export"]', ".cv-one-opts", ".cv-rows", ".cv-folders", '.cv-status[data-sec="after"]'].filter((x) => !a.querySelector(x)),
        speedInAfter: !!a.querySelector(".cv-speed"), jumpShown: !r.querySelector(".cv-jump").hidden, back: r.querySelector(".cv-back-secs").value, page,
        kept: localStorage.getItem("pmc-folds.v1")
      };
    });
    let l = await look();
    if (OUT) await rec.screenshot({ path: path.join(OUT, "review_shots.png"), fullPage: true });
    check("🎯 \"" + (l.review && l.review.text) + "\" - the player, 🐢 its speed, ⏪ the whole recording, ⏮, ⏪ back X s, the cue being set right", l.review && /^🎯 Review shots/.test(l.review.text) && !l.inReview.length && !l.speedInAfter && l.jumpShown && !l.reviewFolded && l.back === "10", l);
    check("...\"(will keep recording)\" in its title while it records, smaller (" + (l.note && l.note.size) + " px against " + (l.review && l.review.size) + ")", l.note && l.note.text === "(will keep recording)" && l.note.size < l.review.size * 0.75, l.note);
    check("🏁 \"" + (l.after && l.after.text) + "\" - 🏆 Winning shots, 🎞 One video and its choices, 🎵 Music, ⬇ Export, the list, the folders", l.after && l.after.text === "🏁 After the game" && !l.inAfter.length && !l.afterFolded, l.inAfter);
    check("the titles big: " + (l.review && l.review.size) + " px, upper case", l.review && l.review.size >= 19 && l.review.upper === "uppercase" && l.after.size >= 19, l.review);
    check("⚙️ More settings, ❓ How it works, 📋 the log: sections of their own, folded at first", l.page.length === 3 && l.page.every((s) => s.folded && s.expanded === "false") && /More settings/.test(l.page[0].title) && /How Mark/.test(l.page[1].title) && /What happened/.test(l.page[2].title), l.page);

    // a tap on 🏁's bar: it shrinks, then it's folded - kept; again: it grows
    const tap = async (k) => rec.evaluate(async (k) => {
      const s = document.querySelector('.cv-sec[data-sec="' + k + '"]'), body = s.querySelector(":scope > .fold-body");
      s.querySelector(":scope > .fold-bar").click();
      await new Promise((r) => setTimeout(r, 60));
      const moving = body.getAnimations().length > 0, mid = getComputedStyle(body).height;
      await new Promise((r) => setTimeout(r, 600));
      return { moving, mid, folded: s.classList.contains("folded"), expanded: s.querySelector(":scope > .fold-bar").getAttribute("aria-expanded"), display: getComputedStyle(body).display };
    }, k);
    let f = await tap("after");
    l = await look();
    check("a tap on 🏁's bar: it shrinks (" + f.mid + " on the way), then folded - kept on this device", f.moving && f.folded && f.expanded === "false" && f.display === "none" && JSON.parse(l.kept || "{}")["cv-after"] === 0, { f, kept: l.kept });
    // (the recording page isn't reloaded while it records: the 🎞️ Cues page, the same sections, opened beside it)
    const cp = await browser.newPage();
    cp.on("pageerror", (e) => errors.push("cues: " + e.message));
    await cp.goto(BASE + "cues.html", { waitUntil: "domcontentloaded" });
    await sleep(1500);
    const there = await cp.evaluate(() => { const a = document.querySelector('.cv-sec[data-sec="after"]'), r = document.querySelector('.cv-sec[data-sec="review"]'); return { after: a.classList.contains("folded"), expanded: a.querySelector(":scope > .fold-bar").getAttribute("aria-expanded"), review: r.classList.contains("folded"), keeps: !document.querySelector(".cv-keeps").hidden }; });
    check("...kept: the 🎞️ Cues page opened beside it has 🏁 folded too (🎯 open, \"(will keep recording)\" - it records)", there.after && there.expanded === "false" && !there.review && there.keeps, there);
    await cp.close();
    await rec.bringToFront();
    f = await tap("after");
    check("...a tap again: it grows open", f.moving && !f.folded && f.expanded === "true" && f.display !== "none", f);
    const sid = live.id, s0 = t0;

    // ⏮ with no shot yet
    const status = (k) => rec.evaluate((k) => document.querySelector('.cv-status[data-sec="' + k + '"]').textContent, k);
    await rec.evaluate(() => document.querySelector(".cv-lastshot").click());
    await sleep(800);
    check("⏮ with no shot yet: \"" + (await status("review")) + "\"", /^⏮ No shot seen in this recording yet/.test(await status("review")));
    // the camera's shots kept with the recording, as record.html sends them: two shots, a ball in a pocket with none
    await sleep(Math.max(0, s0 + 20000 - Date.now()));
    const A = s0 + 9000, B = s0 + 16000;
    await api("api/rec/" + encodeURIComponent(sid) + "/shots", { beganAt: A - 1500, aimAt: A, endedAt: A + 3000, shot: true, moved: 40, shooter: "", pockets: [] });
    await api("api/rec/" + encodeURIComponent(sid) + "/shots", { beganAt: B - 1500, aimAt: B, endedAt: B + 2500, shot: true, moved: 30, shooter: "", pockets: [B + 2000] });
    await api("api/rec/" + encodeURIComponent(sid) + "/shots", { beganAt: B + 3000, aimAt: null, endedAt: B + 3500, shot: false, moved: 2, shooter: "", pockets: [B + 3200] });
    await rec.evaluate(() => window.PMCRecorder.viewer.refresh());
    await sleep(800);
    const wall = () => rec.evaluate(() => window.PMCRecorder.viewer.wallTime());
    const jump = async () => { await rec.evaluate(() => document.querySelector(".cv-lastshot").click()); for (let i = 0; i < 30; i++) { await sleep(200); const w = await wall(); if (w !== null) break; } await sleep(1200); return wall(); };
    let w = await jump();
    const said1 = await status("review");
    check("⏮ the last shot: from 5 s before the player got down on it (" + ((w - (B - 5000)) / 1000).toFixed(1) + " s off) - \"" + said1 + "\"", w !== null && Math.abs(w - (B - 5000)) < 2500 && /^⏮ The last shot \([^)]+\), from 5 s before it/.test(said1), { w, B, said1 });
    check("...said in 🎯's own line, not 🏁's", (await status("after")) === "");
    w = await jump();
    const said2 = await status("review");
    check("...again: the shot before (" + ((w - (A - 5000)) / 1000).toFixed(1) + " s off) - \"" + said2 + "\"", Math.abs(w - (A - 5000)) < 2500 && /^⏮ 2 shots back/.test(said2), { w, A, said2 });
    await rec.evaluate(() => document.querySelector(".cv-lastshot").click());
    await sleep(800);
    check("...again: \"" + (await status("review")) + "\"", /^⏮ No shot before that one/.test(await status("review")));

    // ⏪ back X s, from 🔴 Live
    await rec.evaluate(() => document.querySelector('.cv-whole [data-w="live"]').click());
    await sleep(2500);
    await rec.evaluate(() => { const v = document.querySelector(".cv-video"); v.pause(); });
    await sleep(300);
    const w1 = await wall();
    await rec.evaluate(() => { const i = document.querySelector(".cv-back-secs"); i.value = "7"; i.dispatchEvent(new Event("change", { bubbles: true })); });
    await rec.evaluate(() => document.querySelector('.cv-jump [data-j="back"]').click());
    await sleep(1500);
    const w2 = await wall();
    check("⏪ Back 7 s from 🔴 Live: " + ((w1 - w2) / 1000).toFixed(1) + " s earlier, the 7 kept", w1 !== null && Math.abs(w1 - w2 - 7000) < 1200 && (await rec.evaluate(() => localStorage.getItem("pmc-cv-back-secs"))) === "7", { w1, w2 });
    await rec.focus(".cv-back-secs");
    await rec.keyboard.press("Enter");
    await sleep(1500);
    const w3 = await wall();
    check("...Enter in the box: 7 s more", Math.abs(w2 - w3 - 7000) < 1200, { w2, w3 });

    // stopped: no "(will keep recording)"
    await rec.click("#recordBtn");
    await sleep(2500);
    await rec.evaluate(() => window.PMCRecorder.viewer.refresh());
    await sleep(1200);
    l = await look();
    check("stopped: no \"(will keep recording)\"", !l.note, l.note);
    // a phone's width
    await rec.setViewport({ width: 390, height: 844 });
    await sleep(600);
    const wide = await rec.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: window.innerWidth,
      over: [...document.querySelectorAll("body *")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 8).map((e) => e.tagName + "." + String(e.className).slice(0, 40) + " " + Math.round(e.getBoundingClientRect().right)) }));
    if (OUT) await rec.screenshot({ path: path.join(OUT, "review_shots_phone.png"), fullPage: true });
    check("a phone's width: nothing wider than the screen (" + wide.page + " / " + wide.screen + ")", wide.page <= wide.screen, wide);
  } catch (e) {
    check("ran to the end", false, e.stack || String(e));
  }
  check("no page errors", errors.length === 0, errors);
  await browser.close();
  server.kill();
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
