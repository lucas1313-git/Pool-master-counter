// A highlight reel from three cued clips on the Mac (P35), no browser - the server's own recorder
// in this process with a throwaway HOME (its recordings folder there): one recording (30 s of
// test picture and a tone), three cues; server/reel.js through the recorder
// (_buildHighlightReel - what POST /api/rec/reel runs):
// - 9:16, sound off: 1080 x 1920, no sound, as long as the three clips; the score bug burned in
//   (a red PNG here: the bottom left of a frame is red - and isn't in the same reel without it);
// - 16:9, sound on: 1920 x 1080 with sound;
// - a clip no recording covers is skipped, the rest still made;
// - a score card after a clip (🎞 One video's winning shots, 2026-11-26 - a yellow PNG here): 3 s
//   more of the recording under it, darker, the card in the middle; then straight to the next
//   clip, no black between ("make sure that the transition from the score card goes straight to
//   the next clip"), the card fading off it; a card past the end of the recording: the last
//   picture held under it; a card after the last clip: to black, the sound fading out;
// - the fade as asked ("the length of the fadein fade out"): 0 - the card there at once, gone at
//   the cut, the video ending on it; 1 s - half there half a second in, still going a moment into
//   the next clip;
// - the old score rolling into the new ("I would like to see the score board change from old
//   score to new score with a visual effect when the score card show" - a strip, red over green
//   here, and a white glow): red once the card's in, half and half rolling, green once landed,
//   the glow flashing as it lands, green still as the card fades off the next clip; the winners' Q-Scores
//   ("with a similar animation the q-score of the winners going up" - blue over magenta) rolling
//   once the score has landed, first when no score rolls;
// - 🧊 3D scenes before clips (🎞 One video's, 2026-12-04: "insert the 3d representation in between
//   the winning shots" - a blue raw H.264 film and a green one of JPEG pictures, as the page sends
//   them): each joined in before its clip, as long as it is, silent, the reel still 1920 x 1080 with
//   sound and decoding cleanly; the card before fading off over its start; its last picture fading
//   off the clip after it (fade 0: a cut); a scene whose clip no recording covers: neither made; the
//   progress still counted per clip; the scenes deleted once the reel is made.
// usage: node tests/test_highlight_reel.js
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const FF = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"].find((f) => fs.existsSync(f));
if (!FF) { console.log("SKIP no ffmpeg"); process.exit(0); }
const FP = path.join(path.dirname(FF), "ffprobe");
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "pmc-reel-"));
process.env.HOME = HOME;
const recorder = require("../server/recorder.js");
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra).slice(0, 900) : "")); if (!ok) fails++; }
const ff = (args) => cp.execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-y"].concat(args));

const root = path.join(HOME, "Movies", "Pool Master Counter");
const dir = path.join(root, "2026-10-29 20h00");
fs.mkdirSync(dir, { recursive: true });
const t0 = Date.parse("2026-10-29T20:00:00");
ff(["-f", "lavfi", "-i", "testsrc=duration=30:size=640x360:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:duration=30", "-c:v", "libx264", "-g", "30", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(dir, "part-001.mp4")]);
fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify({ id: "2026-10-29 20h00", startedAt: t0, endedAt: t0 + 30000, mime: "video/mp4", ext: "mp4", parts: [{ n: 1, file: "part-001.mp4", startedAt: t0, endedAt: t0 + 30000 }] }));
// three cues, as the recorder keeps them
const cues = [[2, 5, "Kim"], [10, 13, "Jo"], [20, 24, "Kim"]].map(([a, b, p], i) => ({ id: "c" + i, name: "Cue " + i, session: "2026-10-29 20h00", startedAt: t0 + a * 1000, endedAt: t0 + b * 1000, player: p, opponent: p === "Kim" ? "Jo" : "Kim" }));
fs.writeFileSync(path.join(root, "cues.json"), JSON.stringify(cues));
// the score bug: a red PNG (the app draws the real one in a canvas)
const bugFile = path.join(HOME, "bug.png");
ff(["-f", "lavfi", "-i", "color=c=red:s=700x140", "-frames:v", "1", bugFile]);
const bug = "data:image/png;base64," + fs.readFileSync(bugFile).toString("base64");
const probe = (f) => JSON.parse(cp.execFileSync(FP, ["-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", f]).toString());
// the average colour of a w x h box at (x, y) of the frame at t seconds
const colourAt = (f, t, x, y, w, h) => {
  const raw = cp.execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-ss", String(t), "-i", f, "-frames:v", "1", "-vf", "crop=" + w + ":" + h + ":" + x + ":" + y, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 64 * 1024 * 1024 });
  const sum = [0, 0, 0];
  for (let i = 0; i < raw.length; i += 3) { sum[0] += raw[i]; sum[1] += raw[i + 1]; sum[2] += raw[i + 2]; }
  return sum.map((v) => Math.round(v / (raw.length / 3)));
};
// the mean loudness (dB) from t, d seconds long
const loudness = (f, t, d) => {
  const r = cp.spawnSync(FF, ["-hide_banner", "-ss", String(t), "-t", String(d), "-i", f, "-af", "volumedetect", "-f", "null", "-"]);
  const m = /mean_volume: (-?[\d.]+) dB/.exec(String(r.stderr));
  return m ? Number(m[1]) : -91;
};
const build = (body, onProgress) => new Promise((ok) => recorder._buildHighlightReel(body, (err, r) => ok({ err, r }), onProgress));

(async () => {
  try {
    const clips = cues.map((c) => ({ from: c.startedAt, to: c.endedAt, bug }));
    let { err, r } = await build({ clips, aspect: "9:16", sound: false, name: "Tonight's highlights test" });
    const out = r && path.join(root, "Highlights", r.file);
    const info = out && fs.existsSync(out) ? probe(out) : null;
    const v = info && info.streams.find((s) => s.codec_type === "video");
    const dur = info ? Number(info.format.duration) : 0;
    check("three cued clips, 9:16, sound off: " + (v ? v.width + " x " + v.height : "-") + ", " + dur.toFixed(1) + " s (3 + 3 + 4), no sound", !err && v && v.width === 1080 && v.height === 1920 && Math.abs(dur - 10) < 0.6 && !info.streams.some((s) => s.codec_type === "audio") && r.clips === 3, { err: err && err.message, r, info });
    if (out && fs.existsSync(out)) {
      // the bug: 700 x 140 at x 38, y 1920 - 140 - 86 = 1694 - red there; the same reel without
      // bugs isn't
      const plain = await build({ clips: clips.map((c) => ({ from: c.from, to: c.to })), aspect: "9:16", sound: false, name: "No bug" });
      const bugPx = colourAt(out, 1, 120, 1720, 60, 40), noBug = colourAt(path.join(root, "Highlights", plain.r.file), 1, 120, 1720, 60, 40);
      const red = (c) => c[0] > 180 && c[1] < 70 && c[2] < 70;
      check("...the score bug burned in at the bottom left (" + bugPx.join(",") + "; without it " + noBug.join(",") + ")", red(bugPx) && !red(noBug), { bugPx, noBug });
    }
    ({ err, r } = await build({ clips, aspect: "16:9", sound: true, name: "Tonight's highlights wide" }));
    const out2 = r && path.join(root, "Highlights", r.file);
    const info2 = out2 && fs.existsSync(out2) ? probe(out2) : null;
    const v2 = info2 && info2.streams.find((s) => s.codec_type === "video");
    check("16:9, sound on: " + (v2 ? v2.width + " x " + v2.height : "-") + " with sound", !err && v2 && v2.width === 1920 && v2.height === 1080 && info2.streams.some((s) => s.codec_type === "audio"), { err: err && err.message, info2 });
    ({ err, r } = await build({ clips: clips.concat([{ from: t0 + 100000, to: t0 + 104000, bug }]), aspect: "16:9", sound: false, name: "With a gap" }));
    check("a clip no recording covers: skipped, the other three made (" + (r && r.clips) + ")", !err && r.clips === 3 && r.skipped.length === 1, { err: err && err.message, r });

    // the score card: after the 2nd clip (10-13 s), 3 s; after one ending with the recording (26-30 s), 2 s
    const cardFile = path.join(HOME, "card.png");
    ff(["-f", "lavfi", "-i", "color=c=yellow:s=800x400", "-frames:v", "1", cardFile]);
    const card = "data:image/png;base64," + fs.readFileSync(cardFile).toString("base64");
    const carded = clips.map((c, i) => (i === 1 ? Object.assign({ card, cardSecs: 3 }, c) : c)).concat([{ from: t0 + 26000, to: t0 + 30000, bug, card, cardSecs: 2 }]);
    // (how far it's got, for the page's progress bar - 2026-11-28)
    const told = [];
    ({ err, r } = await build({ clips: carded, aspect: "16:9", sound: true, name: "With cards" }, (p) => told.push(p)));
    const dones = told.map((p) => p.done), last = told[told.length - 1] || {};
    check("...its progress told as it went (" + told.length + " times): " + JSON.stringify(told.map((p) => p.clip + ":" + p.done + (p.joining ? "j" : ""))) + " of " + (told[0] && told[0].total) + " s",
      told.length >= 9 && told.every((p) => p.total === 19 && p.clips === 4 && p.elapsed >= 0) && dones.every((d, k) => k === 0 || d >= dones[k - 1]) && told[0].done === 0 &&
      [1, 2, 3, 4].every((n) => told.some((p) => p.clip === n)) && last.joining === true && last.done === 19, told);
    // 🐞 debug (2026-11-28): the 2nd clip (10-13 s) with its card (2 s) and its debug - the panel
    // (lime, top left), its moments (blue at 11.5 s, magenta at 14 s - under the card, cyan at 40 s -
    // not in it) over the top right, one under the other; the 3rd clip without
    const pngOf = (colour, w, h) => { const f = path.join(HOME, colour + ".png"); ff(["-f", "lavfi", "-i", "color=c=" + colour + ":s=" + w + "x" + h, "-frames:v", "1", f]); return "data:image/png;base64," + fs.readFileSync(f).toString("base64"); };
    const debug = { panel: pngOf("lime", 400, 200), marks: [{ at: t0 + 11500, png: pngOf("blue", 300, 60) }, { at: t0 + 14000, png: pngOf("magenta", 300, 60) }, { at: t0 + 40000, png: pngOf("cyan", 300, 60) }] };
    const dbgRes = await build({ clips: [Object.assign({ card, cardSecs: 2, debug }, clips[1]), clips[2]], aspect: "16:9", sound: false, name: "Debug" });
    const dbg = dbgRes.r && path.join(root, "Highlights", dbgRes.r.file);
    if (dbg && fs.existsSync(dbg)) {
      const lime = (c) => c[1] > 200 && c[0] < 80 && c[2] < 80, blue = (c) => c[2] > 200 && c[0] < 80 && c[1] < 80, magenta = (c) => c[0] > 200 && c[2] > 200 && c[1] < 80, cyan = (c) => c[1] > 200 && c[2] > 200 && c[0] < 80;
      const pOn = colourAt(dbg, 0.5, 60, 60, 100, 60), pCard = colourAt(dbg, 4.0, 60, 60, 100, 60), pOff = colourAt(dbg, 6.0, 60, 60, 100, 60);
      check("🐞 debug: its panel over the top left all along (" + pOn.join(",") + "), under the card too (" + pCard.join(",") + "), not on the next clip (" + pOff.join(",") + ")", lime(pOn) && lime(pCard) && !lime(pOff), { pOn, pCard, pOff });
      const m1Before = colourAt(dbg, 1.0, 1620, 45, 100, 30), m1 = colourAt(dbg, 2.0, 1620, 45, 100, 30);
      const m2Before = colourAt(dbg, 3.6, 1620, 115, 100, 30), m2 = colourAt(dbg, 4.5, 1620, 115, 100, 30), m3 = colourAt(dbg, 4.8, 1620, 188, 100, 30);
      check("...its moments over the top right from their moment on: " + m1Before.join(",") + " -> " + m1.join(",") + "; under the card " + m2Before.join(",") + " -> " + m2.join(",") + "; one not in it left out (" + m3.join(",") + ")",
        !blue(m1Before) && blue(m1) && !magenta(m2Before) && magenta(m2) && !cyan(m3), { m1Before, m1, m2Before, m2, m3 });
    } else check("🐞 debug: made", false, { err: dbgRes.err && dbgRes.err.message });
    const out3 = r && path.join(root, "Highlights", r.file);
    const info3 = out3 && fs.existsSync(out3) ? probe(out3) : null;
    const dur3 = info3 ? Number(info3.format.duration) : 0;
    check("score cards: " + dur3.toFixed(1) + " s (3 + 3+3 + 4 + 4+2), " + (r && r.seconds) + " s said", !err && Math.abs(dur3 - 19) < 0.6 && Math.abs(r.seconds - 19) < 0.2 && r.clips === 4, { err: err && err.message, r, dur3 });
    if (info3) {
      const yellow = (c) => c[0] > 200 && c[1] > 200 && c[2] < 80;
      const lum = (c) => c[0] + c[1] + c[2];
      // the 2nd clip: 3-6 s, its card 6-9 s
      const before = colourAt(out3, 5.5, 900, 500, 120, 80), onCard = colourAt(out3, 7.5, 900, 500, 120, 80);
      check("...the card in the middle once the clip is over (" + onCard.join(",") + "), not before (" + before.join(",") + ")", yellow(onCard) && !yellow(before), { before, onCard });
      const cornerClip = colourAt(out3, 5.5, 100, 480, 200, 120), cornerCard = colourAt(out3, 7.5, 100, 480, 200, 120);
      check("...the video still there around it, darker (" + cornerCard.join(",") + " vs " + cornerClip.join(",") + ")", lum(cornerCard) > 15 && lum(cornerCard) < lum(cornerClip) * 0.6, { cornerClip, cornerCard });
      const bugOff = colourAt(out3, 7.5, 120, 920, 60, 40), red = (c) => c[0] > 180 && c[1] < 70 && c[2] < 70;
      check("...the caption gone under the card (" + bugOff.join(",") + ")", !red(bugOff), bugOff);
      // the cut at 9 s: the card on to the end, then the next clip at once under it, fading off
      const cardEnd = colourAt(out3, 8.97, 900, 500, 120, 80), aroundEnd = colourAt(out3, 8.97, 100, 480, 200, 120);
      const cardGoing = colourAt(out3, 9.04, 900, 500, 120, 80), aroundNext = colourAt(out3, 9.04, 100, 480, 200, 120);
      const cardGone = colourAt(out3, 9.6, 900, 500, 120, 80), aroundOn = colourAt(out3, 9.6, 100, 480, 200, 120);
      check("...then straight to the next clip, no black: the card till the cut (" + cardEnd.join(",") + "), the next clip under it at once (around it " + aroundEnd.join(",") + " -> " + aroundNext.join(",") + "), the card off it (" + cardGoing.join(",") + " -> " + cardGone.join(",") + ", around it " + aroundOn.join(",") + ")",
        yellow(cardEnd) && lum(aroundEnd) > 40 && lum(aroundNext) > 40 && yellow(cardGoing) && !yellow(cardGone) && lum(cardGone) > 150 && lum(aroundOn) > lum(aroundNext) * 1.6, { cardEnd, aroundEnd, cardGoing, aroundNext, cardGone, aroundOn });
      const loud = loudness(out3, 4, 1), under = loudness(out3, 7, 1), nextLoud = loudness(out3, 9.3, 0.5);
      check("...the sound going on under the card (" + under + " dB vs " + loud + " dB), the next clip's right after (" + nextLoud + " dB)", Math.abs(under - loud) < 2 && Math.abs(nextLoud - loud) < 2, { loud, under, nextLoud });
      // the last: 13-17 s, its card 17-19 s - the recording ended at 17 s
      const held = colourAt(out3, 18, 900, 500, 120, 80);
      check("...a card past the end of the recording: still there (" + held.join(",") + ")", yellow(held), held);
      const black = colourAt(out3, 18.97, 0, 0, 1920, 1080), quiet = loudness(out3, 18.86, 0.1);
      check("...the card after the last clip: the video ends to black (" + black.join(",") + "), the sound fading out (" + quiet + " dB)", lum(black) < 40 && quiet < loud - 12, { black, quiet });

      // the fade: none
      ({ err, r } = await build({ clips: carded, aspect: "16:9", sound: true, name: "No fade", fade: 0 }));
      const nf = r && path.join(root, "Highlights", r.file);
      const nfBefore = nf && colourAt(nf, 5.96, 900, 500, 120, 80), nfIn = nf && colourAt(nf, 6.04, 900, 500, 120, 80), nfCut = nf && colourAt(nf, 9.04, 900, 500, 120, 80), nfEnd = nf && colourAt(nf, 18.97, 900, 500, 120, 80);
      check("fade 0: the card there at once (" + (nfBefore && nfBefore.join(",")) + " -> " + (nfIn && nfIn.join(",")) + "), gone at the cut (" + (nfCut && nfCut.join(",")) + "), the video ending on it (" + (nfEnd && nfEnd.join(",")) + ")",
        !err && !yellow(nfBefore) && yellow(nfIn) && !yellow(nfCut) && lum(nfCut) > 150 && yellow(nfEnd), { err: err && err.message, nfBefore, nfIn, nfCut, nfEnd });
      // the fade: 1 s
      ({ err, r } = await build({ clips: carded, aspect: "16:9", sound: true, name: "Slow fade", fade: 1 }));
      const sf = r && path.join(root, "Highlights", r.file);
      const half = (c) => c[2] < 110 && c[0] > 150 && c[0] < 235;
      const sfIn = sf && colourAt(sf, 6.5, 900, 500, 120, 80), sfOn = sf && colourAt(sf, 7.5, 900, 500, 120, 80), sfOff = sf && colourAt(sf, 9.5, 900, 500, 120, 80), sfGone = sf && colourAt(sf, 10.2, 900, 500, 120, 80);
      check("fade 1 s: half there half a second in (" + (sfIn && sfIn.join(",")) + "), all there (" + (sfOn && sfOn.join(",")) + "), half gone half a second into the next clip (" + (sfOff && sfOff.join(",")) + "), then gone (" + (sfGone && sfGone.join(",")) + ")",
        !err && half(sfIn) && yellow(sfOn) && half(sfOff) && !yellow(sfGone) && sfGone[2] > 110, { err: err && err.message, sfIn, sfOn, sfOff, sfGone });

      // the roll: the card at 560, 340; its number's box at 100, 150 in it (200 x 100) -> 660-860,
      // 490-590; the glow (60 x 60) at 700, 20 in it -> 1260, 360. The 2nd clip's card: in at 6 s,
      // rolling 6.7-7.3 s
      const stripFile = path.join(HOME, "strip.png"), flashFile = path.join(HOME, "flash.png");
      ff(["-f", "lavfi", "-i", "color=c=red:s=200x100", "-f", "lavfi", "-i", "color=c=green:s=200x100", "-filter_complex", "vstack", "-frames:v", "1", stripFile]);
      ff(["-f", "lavfi", "-i", "color=c=white:s=60x60", "-frames:v", "1", flashFile]);
      const b64 = (f) => "data:image/png;base64," + fs.readFileSync(f).toString("base64");
      const roll = { strip: b64(stripFile), flash: b64(flashFile), x: 100, y: 150, w: 200, h: 100, fx: 700, fy: 20 };
      ({ err, r } = await build({ clips: carded.map((c) => (c.card ? Object.assign({ roll }, c) : c)), aspect: "16:9", sound: true, name: "Rolling" }));
      const rl = r && path.join(root, "Highlights", r.file);
      const isRed = (c) => c && c[0] > 180 && c[1] < 70 && c[2] < 70, isGreen = (c) => c && c[1] > 100 && c[0] < 70 && c[2] < 70, isWhite = (c) => c && c.every((v) => v > 220);
      const box = (t, y0, hh) => rl && colourAt(rl, t, 680, y0, 160, hh);
      const old = box(6.55, 500, 80), midTop = box(7.0, 494, 36), midLow = box(7.0, 546, 36), landed = box(7.6, 500, 80), carried = box(9.04, 500, 80);
      check("the old score rolling into the new: old once the card's in (" + (old && old.join(",")) + "), half and half rolling (" + (midTop && midTop.join(",")) + " over " + (midLow && midLow.join(",")) + "), new once landed (" + (landed && landed.join(",")) + "), still new as it fades off the next clip (" + (carried && carried.join(",")) + ")",
        !err && isRed(old) && isRed(midTop) && isGreen(midLow) && isGreen(landed) && carried && carried[1] > 90 && carried[0] < 90, { err: err && err.message, old, midTop, midLow, landed, carried });
      const glow = (t) => rl && colourAt(rl, t, 1270, 370, 40, 40);
      const glowBefore = glow(6.9), glowAt = glow(7.42), glowAfter = glow(8.4);
      check("...its panel flashing as it lands (" + (glowBefore && glowBefore.join(",")) + " -> " + (glowAt && glowAt.join(",")) + " -> " + (glowAfter && glowAfter.join(",")) + ")", yellow(glowBefore) && isWhite(glowAt) && yellow(glowAfter), { glowBefore, glowAt, glowAfter });

      // the Q-Scores going up (blue over magenta here - 120 x 60 at 300, 300 in the card -> 860-980,
      // 640-700): once the score has landed (7.3 s), 7.45-8.05 s; no score rolling: with it, 6.7-7.3 s
      const qFile = path.join(HOME, "q.png");
      ff(["-f", "lavfi", "-i", "color=c=blue:s=120x60", "-f", "lavfi", "-i", "color=c=magenta:s=120x60", "-filter_complex", "vstack", "-frames:v", "1", qFile]);
      const qroll = [{ strip: b64(qFile), x: 300, y: 300, w: 120, h: 60 }];
      const isBlue = (c) => c && c[2] > 180 && c[0] < 70 && c[1] < 70, isMagenta = (c) => c && c[0] > 180 && c[2] > 180 && c[1] < 70;
      ({ err, r } = await build({ clips: carded.map((c) => (c.card ? Object.assign({ roll, qroll }, c) : c)), aspect: "16:9", sound: true, name: "Q-Scores" }));
      const qv = r && path.join(root, "Highlights", r.file);
      const qbox = (f, t, y0, hh) => f && colourAt(f, t, 870, y0, 100, hh);
      const qOld = qbox(qv, 7.2, 645, 50), qTop = qbox(qv, 7.75, 643, 22), qLow = qbox(qv, 7.75, 675, 22), qNew = qbox(qv, 8.3, 645, 50), qCarried = qbox(qv, 9.04, 645, 50);
      check("the Q-Scores going up after the score: old while the score rolls (" + (qOld && qOld.join(",")) + "), half and half (" + (qTop && qTop.join(",")) + " over " + (qLow && qLow.join(",")) + "), new (" + (qNew && qNew.join(",")) + "), still new as it fades off the next clip (" + (qCarried && qCarried.join(",")) + ")",
        !err && isBlue(qOld) && isBlue(qTop) && isMagenta(qLow) && isMagenta(qNew) && qCarried && qCarried[0] > 120 && qCarried[2] > 120 && qCarried[1] < 90, { err: err && err.message, qOld, qTop, qLow, qNew, qCarried });
      ({ err, r } = await build({ clips: carded.map((c) => (c.card ? Object.assign({ qroll }, c) : c)), aspect: "16:9", sound: true, name: "Q-Scores alone" }));
      const qa = r && path.join(root, "Highlights", r.file);
      const qaOld = qbox(qa, 6.55, 645, 50), qaTop = qbox(qa, 7.0, 643, 22), qaLow = qbox(qa, 7.0, 675, 22), qaNew = qbox(qa, 7.6, 645, 50);
      check("...no score rolling (a points game): the Q-Scores roll first (" + [qaOld, qaTop, qaLow, qaNew].map((c) => c && c.join(",")).join(" / ") + ")",
        !err && isBlue(qaOld) && isBlue(qaTop) && isMagenta(qaLow) && isMagenta(qaNew), { err: err && err.message, qaOld, qaTop, qaLow, qaNew });

      // 🧊 3D scenes before clips (2026-12-04 - 🎞 One video's, drawn by the page: a raw H.264 stream
      // or JPEG pictures, sent first - POST /api/rec/reel/scene keeps them here): a blue one (H.264, 2 s)
      // before the 2nd clip, a green one (JPEGs, 2 s) before the 3rd; the 1st clip with its card (3 s)
      // -> 0-3 clip, 3-6 card, 6-8 blue, 8-11 clip, 11-13 green, 13-17 clip
      const scenesDir = path.join(os.tmpdir(), "pmc-reel-scenes");
      fs.mkdirSync(scenesDir, { recursive: true });
      const sceneId = (colour, format) => {
        const sid = "stest" + colour + Date.now().toString(36);
        ff(["-f", "lavfi", "-i", "color=c=" + colour + ":s=640x360:r=30", "-t", "2"].concat(format === "mjpeg" ? ["-c:v", "mjpeg", "-q:v", "3", "-f", "image2pipe"] : ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-f", "h264"], [path.join(scenesDir, sid + "." + format)]));
        return sid;
      };
      const blueId = sceneId("blue", "h264"), greenId = sceneId("green", "mjpeg");
      const sceneClips = [Object.assign({ card, cardSecs: 3 }, clips[0]), Object.assign({ scene: { id: blueId, secs: 2 } }, clips[1]), Object.assign({ scene: { id: greenId, secs: 2 } }, clips[2])];
      const told3 = [];
      ({ err, r } = await build({ clips: sceneClips, aspect: "16:9", sound: true, name: "Scenes" }, (p) => told3.push(p)));
      const sv = r && path.join(root, "Highlights", r.file);
      const sinfo = sv && fs.existsSync(sv) ? probe(sv) : null, sdur = sinfo ? Number(sinfo.format.duration) : 0;
      check("🧊 3D scenes: " + sdur.toFixed(1) + " s (3+3 + 2 + 3 + 2 + 4), " + (r && r.clips) + " clips and " + (r && r.scenes) + " scenes said, with sound; the progress still per clip (" + JSON.stringify(told3.map((p) => p.clip)) + " of " + (told3[0] && told3[0].clips) + ", " + (told3[0] && told3[0].total) + " s)",
        !err && Math.abs(sdur - 17) < 0.6 && r.clips === 3 && r.scenes === 2 && sinfo.streams.some((s) => s.codec_type === "audio") && told3.every((p) => p.clips === 3 && p.total === 17) && [1, 2, 3].every((n) => told3.some((p) => p.clip === n)) && told3[told3.length - 1].joining, { err: err && err.message, r, sdur, told3: told3.map((p) => p.clip + ":" + p.done) });
      if (sinfo) {
        const isBlueish = (c) => c[2] > 150 && c[0] < 90 && c[1] < 90, isGreenish = (c) => c[1] > 90 && c[0] < 60 && c[2] < 60;
        const sAt = (t) => colourAt(sv, t, 100, 100, 200, 120), cardMid = (t) => colourAt(sv, t, 900, 500, 120, 80);
        const blue1 = sAt(7.0), green1 = sAt(12.0), clipAfter = sAt(8.8), cardOver = cardMid(6.05), cardOff = cardMid(6.7);
        check("...the blue scene at 7 s (" + blue1.join(",") + "), the green one (JPEGs) at 12 s (" + green1.join(",") + "), the clip after the blue one its own picture at 8.8 s (" + clipAfter.join(",") + ")", isBlueish(blue1) && isGreenish(green1) && !isBlueish(clipAfter), { blue1, green1, clipAfter });
        check("...the 1st clip's card fading off over the blue scene's start (" + cardOver.join(",") + " -> " + cardOff.join(",") + ")", yellow(cardOver) && isBlueish(cardOff), { cardOver, cardOff });
        const tailOn = sAt(8.05), tailOff = sAt(8.6);
        check("...the scene's last picture fading off the clip after it (" + tailOn.join(",") + " -> " + tailOff.join(",") + ")", tailOn[2] > tailOff[2] + 40 && tailOn[2] > 150, { tailOn, tailOff });
        const sQuiet = loudness(sv, 6.3, 1.4), sLoud = loudness(sv, 9, 1.5), gQuiet = loudness(sv, 11.3, 1.4);
        check("...silent under the scenes (" + sQuiet + " dB, " + gQuiet + " dB), the clips' sound (" + sLoud + " dB)", sQuiet < -60 && gQuiet < -60 && sLoud > -40, { sQuiet, sLoud, gQuiet });
        const dec = cp.spawnSync(FF, ["-v", "error", "-i", sv, "-f", "null", "-"]);
        check("...it decodes without an error", dec.status === 0 && !String(dec.stderr).trim(), String(dec.stderr).slice(0, 300));
      }
      check("...the scenes deleted once it's made", !fs.existsSync(path.join(scenesDir, blueId + ".h264")) && !fs.existsSync(path.join(scenesDir, greenId + ".mjpeg")));
      // (fade 0: the scene cut straight to the clip; a scene whose clip no recording covers: neither made)
      const blue2 = sceneId("blue", "h264"), blue3 = sceneId("blue", "h264");
      ({ err, r } = await build({ clips: [Object.assign({ scene: { id: blue2, secs: 2 } }, clips[1]), { from: t0 + 100000, to: t0 + 104000, scene: { id: blue3, secs: 2 } }], aspect: "16:9", sound: true, name: "Scene cut", fade: 0 }));
      const sc = r && path.join(root, "Highlights", r.file);
      const cutAt = sc && colourAt(sc, 2.04, 100, 100, 200, 120), cutDur = sc ? Number(probe(sc).format.duration) : 0;
      check("fade 0: the scene cut straight to the clip (" + (cutAt && cutAt.join(",")) + " at 2.04 s); a scene before a clip no recording covers: neither made (" + (r && r.scenes) + " scene, " + cutDur.toFixed(1) + " s, skipped " + JSON.stringify(r && r.skipped) + ")",
        !err && cutAt && cutAt[2] < 150 && r.scenes === 1 && r.clips === 1 && Math.abs(cutDur - 5) < 0.5 && JSON.stringify(r.skipped) === "[1]" && !fs.existsSync(path.join(scenesDir, blue3 + ".h264")), { err: err && err.message, cutAt, r, cutDur });
    }
  } finally {
    fs.rmSync(HOME, { recursive: true, force: true });
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
