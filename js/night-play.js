// js/night-play.js
// ▶ Play, in 🧊 The night in 3D (2026-12-04, the user: "the 3 d animation is
// not really what we need ... what we need is the actual visualisations to be
// drawn progressively and animated"): 🗺️ Map (js/night-map.js) and 🧵 The
// whole night (js/night-braid.js) draw themselves match by match, in time
// order - each match's ball or block coming in, the players' paths running
// into it, its winners marked, the Ratings moving on the chips. What the two
// share is here:
// - the time: a short start, a step per match, a pause on the end; within a
//   step the same moments for both (phase): the paths grow, the match pops
//   in, its players join, its winners are marked, a glow fades;
// - the night so far (standings: each player's Rating, games played and won,
//   as each match's result comes in) and the caption under the picture
//   ("Match 3 of 12 · 9:41 PM · Bob & Luc v Kim & Jo", then "🏆 Bob & Luc
//   won 2–1");
// - the controls under it: ▶ / ⏸, a timeline to tap or drag (a tick per
//   match; ← → go from match to match), 1× 2× 4×, 🔊 / 🔇, 🎞️ Save as video;
// - soft sounds made on the spot (Web Audio, no files): a tock as a match
//   comes in (its pitch walking up a scale), two bell notes for its winners,
//   a chord when the whole picture is there. Off until ▶ is tapped (a
//   browser's rule), then at the app's volume (☰ Menu › Sounds); 🔇 any time;
// - 🎞️ the video: the view drawn into a 1280x720 frame with the night, the
//   caption and everyone's Rating round it, played from the start into a
//   MediaRecorder with its sounds (MP4 where the browser makes one - Chrome,
//   Safari - else WebM) and handed to onSaveVideo.
// Everything drawn is a function of the time alone: a jump, a pause or the
// video shows what playing through shows. At rest - before ▶, and once it has
// played to the end - a view draws exactly its full static picture.
// (The sounds, the video's recorder and the controls came from the 🎬 Replay
// show this replaced.)
//
// PMCNightPlay.mount(host, { t(key, vars), tp(key, n, vars), clock(localIso),
//   volume() (0-1), night() (the night on show), stage (the view's picture:
//   hidden while a video is made), frame(p, onScreen) (draw p: the matches
//   drawn so far, or null - the full picture; onScreen false while a video is
//   made: only the words round it), picture(ctx, rect, p) (the view in a
//   rectangle of the video's frame), fileName(ext), onSaveVideo(blob, name),
//   afterVideo() }) -> { reset(), refresh(), play(), pause(), toggle(),
//   seek(seconds), speed(1 | 2 | 4), sound(on), saveVideo(), cancelVideo(),
//   progress(), exporting(), state(), destroy() }
//   - p: match k grows from p = k to p = k + 1 (below 0 the start, above the
//     match count the pause on the end).
//   - reset(): a new night - back at rest; pause(): another view is shown (a
//     video being made goes on to its end).
//   - state(): { t, total, p, rest, playing, speed, sound, audio, sounds,
//     caption, exporting, progress, recorder, video } (tests).
// PMCNightPlay.phase(p, k), .standings(night, p), .caption(night, p): what the
// views draw from. Words: every one through T (keys nightPlay.*) - the app's
// when given, else the English below (the same keys as languages/english.json).
(function () {
  "use strict";

  var STR = {
    "nightPlay.play": "▶ Play",
    "nightPlay.pause": "⏸ Pause",
    "nightPlay.playAria": "Play the night, match by match",
    "nightPlay.hint": "▶ Play draws the night match by match, as it happened.",
    "nightPlay.timeline": "Timeline",
    "nightPlay.speedAria": "Speed",
    "nightPlay.soundOn": "Sound on",
    "nightPlay.soundOff": "Sound off",
    "nightPlay.caption": "Match {{n}} of {{total}} · {{time}} · {{versus}}",
    "nightPlay.versus": "{{a}} v {{b}}",
    "nightPlay.won": "🏆 {{names}} won",
    "nightPlay.wonScore": "🏆 {{names}} won {{score}}",
    "nightPlay.noWinner": "No winner",
    "nightPlay.saveVideo": "🎞️ Save as video",
    "nightPlay.recording": "Recording the video… {{pct}}%",
    "nightPlay.keepOnScreen": "Keep this page on screen until it's done.",
    "nightPlay.cancel": "Cancel",
    "nightPlay.cancelled": "Video cancelled.",
    "nightPlay.videoReady": "Video ready: {{size}}",
    "nightPlay.saveAgain": "📤 Save it again",
    "nightPlay.noRecorder": "This browser can't record video. Try Chrome, Edge or a recent Safari.",
    "nightPlay.videoFailed": "The video couldn't be made on this device.",
    "nightPlay.videoSaved": "Video saved: {{file}}"
  };
  var words = null;
  function fill(s, vars) { return String(s).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; }); }
  function T(key, vars) { return words && words.t ? String(words.t(key, vars)) : fill(STR[key] || key, vars); }
  function clockOf(iso) {
    if (iso && words && typeof words.clock === "function") { try { var own = words.clock(iso); if (own) return own; } catch (e) {} }
    var m = /T(\d\d):(\d\d)/.exec(iso || "");
    return m ? m[1] + ":" + m[2] : "";
  }

  // ---- numbers ----
  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function at(u, a, d) { return c01((u - a) / d); } // (0 before a, 1 after a + d)
  function ease(u) { u = c01(u); return u * u * (3 - 2 * u); }
  function easeOut(u) { u = c01(u); return 1 - Math.pow(1 - u, 3); }
  function mmss(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60); }

  // ---- the time ----
  // A short start, then a step per match (shorter on a long night), then a pause on the end. In a
  // match's step (u, 0 to 1): the paths grow into it (grow), it pops in (pop), its players join their
  // side (join), its winners are marked at WIN_AT (win), and a glow spreads and fades after (after).
  var INTRO = 0.7, OUTRO = 1.6, WIN_AT = 0.58;
  function stepOf(n) { return clamp(42 / Math.max(1, n), 1.6, 2.6); }
  function timeline(night) {
    var n = night && night.matches ? night.matches.length : 0, step = stepOf(n), cues = [], k;
    for (k = 0; k < n; k++) {
      cues.push({ t: INTRO + (k + 0.2) * step, s: "appear", v: k });
      cues.push({ t: INTRO + (k + WIN_AT) * step, s: night.matches[k].winner === null ? "level" : "win", v: k });
    }
    if (n) cues.push({ t: INTRO + n * step + 0.15, s: "done", v: 0 });
    return {
      n: n, step: step, total: n ? INTRO + n * step + OUTRO : 0, cues: cues,
      p: function (t) { return (t - INTRO) / step; },
      at: function (p) { return INTRO + p * step; }
    };
  }
  function phase(p, k) {
    var u = c01(p - k);
    return { u: u, on: p > k, now: p > k && p < k + 1, grow: ease(at(u, 0, 0.42)), pop: at(u, 0.18, 0.3), join: ease(at(u, 0.34, 0.22)), win: easeOut(at(u, WIN_AT, 0.12)), after: at(u, WIN_AT, 1 - WIN_AT) };
  }

  // ---- the night so far ----
  // Each player's Rating, games played and won, as the matches' results come in (a Rating counts up or
  // down to its new value just after the result); who plays the match on show (now) and who won it.
  // moved: what that match did to their Rating.
  function standings(night, p) {
    var of = {}, k = -1;
    (night.players || []).forEach(function (pl) {
      of[pl.id] = { rating: typeof pl.ratingBefore === "number" ? pl.ratingBefore : null, change: 0, played: 0, won: 0, now: false, winner: false, moved: 0 };
    });
    (night.matches || []).forEach(function (m, i) {
      var ph = phase(p, i);
      if (!ph.on) return;
      k = i;
      var done = ph.u >= WIN_AT, tw = ease(at(ph.u, WIN_AT, 0.24));
      m.sides.forEach(function (s, si) {
        s.players.forEach(function (id) {
          var o = of[id];
          if (!o) return;
          if (ph.now) { o.now = true; o.winner = done && m.winner === si; }
          if (!done) return;
          o.played += m.racks ? m.racks.length : 1;
          o.won += s.score || 0;
          var after = m.ratings ? m.ratings[id] : undefined;
          if (typeof after !== "number") return;
          var from = o.rating === null ? after : o.rating;
          o.rating = from + (after - from) * tw;
          if (ph.now) o.moved = Math.round(after - from);
        });
      });
    });
    (night.players || []).forEach(function (pl) {
      var o = of[pl.id];
      if (o.rating === null) return;
      o.rating = Math.round(o.rating);
      o.change = typeof pl.ratingBefore === "number" ? o.rating - pl.ratingBefore : 0;
    });
    return { k: k, of: of };
  }
  // "2–1", "50–32", winner first - a single rack with no points is just a win: no score
  function scoreOf(m) {
    var order = m.sides.map(function (s, i) { return i; });
    if (m.winner !== null) order.sort(function (a, b) { return (b === m.winner) - (a === m.winner); });
    if (m.sides.some(function (s) { return typeof s.points === "number"; })) return order.map(function (i) { return m.sides[i].points; }).join("–");
    if (m.racks && m.racks.length > 1) return order.map(function (i) { return m.sides[i].score; }).join("–");
    return "";
  }
  // The match on show in words: "Match 3 of 12 · 9:41 PM · Bob & Luc v Kim & Jo", and once its result
  // is in, "🏆 Bob & Luc won 2–1". null before the first match.
  function caption(night, p) {
    var N = night && night.matches ? night.matches.length : 0, k = -1, i;
    for (i = 0; i < N; i++) if (p > i) k = i;
    if (k < 0) return null;
    var m = night.matches[k], byId = {};
    night.players.forEach(function (pl) { byId[pl.id] = pl; });
    function names(ids) { return ids.map(function (id) { var pl = byId[id]; return pl ? pl.short || pl.name : id; }).join(" & "); }
    var sides = m.sides.filter(function (s) { return s.players.length; }).map(function (s) { return names(s.players); }), versus = sides[0] || "";
    for (i = 1; i < sides.length; i++) versus = T("nightPlay.versus", { a: versus, b: sides[i] });
    var known = m.startedAt && !m.startEstimated, done = phase(p, k).u >= WIN_AT, won = "";
    if (done) {
      if (m.winner === null || !m.sides[m.winner]) won = T("nightPlay.noWinner");
      else {
        var sc = scoreOf(m), who = names(m.sides[m.winner].players);
        won = sc ? T("nightPlay.wonScore", { names: who, score: sc }) : T("nightPlay.won", { names: who });
      }
    }
    return { k: k, text: T("nightPlay.caption", { n: m.n, total: N, time: clockOf(known ? m.startedAt : m.endedAt), versus: versus }), won: won };
  }

  // ---- sounds, made on the spot ----
  function env(g, t0, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
  function gainTo(ctx, out) { var g = ctx.createGain(); g.connect(out); return g; }
  function filterTo(ctx, type, f, q, out) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(out); return b; }
  function osc(ctx, type, f, t0, dur, out) { var o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); o.connect(out); o.start(t0); o.stop(t0 + dur + 0.05); return o; }
  function hiss(ctx, buf, t0, dur, out) { var s = ctx.createBufferSource(); s.buffer = buf; s.connect(out); s.start(t0, Math.random() * 1.2); s.stop(t0 + dur + 0.05); return s; }
  var SCALE = [0, 2, 4, 7, 9, 12, 14, 16]; // (a pentatonic walk, up and back)
  var SFX = {
    // a match comes in: a soft wooden tock, a step higher each match
    appear: function (ctx, out, nz, t0, v) {
      var f = 392 * Math.pow(2, SCALE[v % SCALE.length] / 12);
      var g = gainTo(ctx, out);
      env(g, t0, 0.004, 0.16, 0.24);
      osc(ctx, "sine", f, t0, 0.28, g);
      var g2 = gainTo(ctx, out);
      env(g2, t0, 0.002, 0.05, 0.08);
      osc(ctx, "triangle", f * 2, t0, 0.1, g2);
      var g3 = gainTo(ctx, out), bp = filterTo(ctx, "bandpass", 1900, 1.4, g3);
      env(g3, t0, 0.001, 0.07, 0.03);
      hiss(ctx, nz, t0, 0.05, bp);
    },
    // its winners: two bell notes going up
    win: function (ctx, out, nz, t0) {
      [[659.25, 0], [987.77, 0.11]].forEach(function (nt) {
        var t1 = t0 + nt[1], g = gainTo(ctx, out);
        env(g, t1, 0.006, 0.12, 0.6);
        osc(ctx, "triangle", nt[0], t1, 0.65, g);
        var g2 = gainTo(ctx, out);
        env(g2, t1, 0.004, 0.035, 0.32);
        osc(ctx, "sine", nt[0] * 2.01, t1, 0.36, g2);
      });
    },
    // no winner: one lower note
    level: function (ctx, out, nz, t0) {
      var g = gainTo(ctx, out);
      env(g, t0, 0.01, 0.1, 0.42);
      osc(ctx, "triangle", 440, t0, 0.46, g);
    },
    // the whole picture there: a soft chord, rolled up
    done: function (ctx, out, nz, t0) {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
        var t1 = t0 + i * 0.07, g = gainTo(ctx, out);
        env(g, t1, 0.012, 0.07, 1.1);
        osc(ctx, "sine", f, t1, 1.15, g);
      });
    }
  };
  // One AudioContext for the page, made in a tap: everything into a limiter, then the speakers (🔊 /
  // 🔇, at the app's volume) and, while a video is made, the recording too (whatever 🔊 says).
  var soundsOnce = null;
  function sounds() {
    if (soundsOnce) return soundsOnce;
    var AC = window.AudioContext || window.webkitAudioContext;
    var ctx = null, bus = null, lim = null, speaker = null, rec = null, noise = null, on = false, count = 0;
    var level = function () { return 0.6; };
    function apply() { if (speaker) speaker.gain.value = on ? level() : 0; }
    function ensure() {
      if (!AC) return null;
      if (!ctx) {
        try { ctx = new AC(); } catch (e) { AC = null; return null; }
        bus = ctx.createGain(); bus.gain.value = 0.7;
        lim = ctx.createDynamicsCompressor(); lim.threshold.value = -16; lim.ratio.value = 6;
        speaker = ctx.createGain();
        bus.connect(lim); lim.connect(speaker); speaker.connect(ctx.destination);
        var len = Math.floor(ctx.sampleRate * 2), data, i;
        noise = ctx.createBuffer(1, len, ctx.sampleRate);
        data = noise.getChannelData(0);
        for (i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        apply();
      }
      if (ctx.state === "suspended" && ctx.resume) { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    soundsOnce = {
      ensure: ensure,
      level: function (fn) { level = fn; apply(); },
      speaker: function (o) { on = !!o; apply(); },
      record: function () {
        if (!ensure() || !ctx.createMediaStreamDestination) return null;
        var dest = ctx.createMediaStreamDestination();
        rec = ctx.createGain(); rec.gain.value = 0.9;
        lim.connect(rec); rec.connect(dest);
        return dest.stream;
      },
      unrecord: function () {
        if (!rec) return;
        try { lim.disconnect(rec); } catch (e) {}
        try { rec.disconnect(); } catch (e) {}
        rec = null;
      },
      play: function (name, v) {
        if (!ctx || (!on && !rec) || !SFX[name]) return;
        try { SFX[name](ctx, bus, noise, ctx.currentTime + 0.01, v || 0); count++; } catch (e) {}
      },
      state: function () { return ctx ? ctx.state : "none"; },
      count: function () { return count; }
    };
    return soundsOnce;
  }

  // ---- 🎞️ the video ----
  // its format: MP4 where the browser makes one (Chrome, Safari), else WebM
  var TYPES = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  function videoType() {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    for (var i = 0; i < TYPES.length; i++) { try { if (MediaRecorder.isTypeSupported(TYPES[i])) return TYPES[i]; } catch (e) {} }
    return "";
  }
  var VIDEO_W = 1280, VIDEO_H = 720, VIDEO_TOP = 100, VIDEO_BOTTOM = 86;
  var INK = "#f6efe9", DIM = "#c9a2a2", GOLD = "#e8b923", UP = "#5fd98a", DOWN = "#ff7a76";
  function rrect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r);
    c.closePath();
  }
  // words that fit: the size made smaller until they do
  function fitFont(c, s, size, weight, fam, maxW) {
    c.font = weight + " " + size + "px " + fam;
    var w = c.measureText(s).width;
    if (w > maxW) { size = Math.max(10, Math.floor(size * maxW / w)); c.font = weight + " " + size + "px " + fam; }
    return size;
  }
  // The frame round the picture: the night and the match on show over it, everyone's Rating under it -
  // the chips of who plays it lit, its winners' in gold as the result comes in.
  function frameWords(c, night, p, fam) {
    var W = VIDEO_W, H = VIDEO_H, q = p === null ? night.matches.length + 1 : p;
    var g = c.createLinearGradient(0, 0, 0, VIDEO_TOP + 6);
    g.addColorStop(0, "rgba(13,4,4,0.97)"); g.addColorStop(0.82, "rgba(13,4,4,0.88)"); g.addColorStop(1, "rgba(13,4,4,0)");
    c.fillStyle = g; c.fillRect(0, 0, W, VIDEO_TOP + 6);
    c.textBaseline = "middle"; c.textAlign = "right"; c.fillStyle = DIM; c.font = "600 15px " + fam;
    c.fillText("Pool Master Counter", W - 24, 30);
    var brandW = c.measureText("Pool Master Counter").width;
    c.textAlign = "left";
    fitFont(c, night.title || night.day || "", 20, 700, fam, W - 72 - brandW);
    c.fillStyle = DIM; c.fillText(night.title || night.day || "", 24, 30);
    var cp = caption(night, q);
    if (cp) {
      var room = W - 48, wonW = 0, size = 30;
      c.font = "800 " + size + "px " + fam;
      var textW = c.measureText(cp.text).width;
      if (cp.won) wonW = c.measureText("   " + cp.won).width;
      if (textW + wonW > room) { size = Math.max(14, Math.floor(size * room / (textW + wonW))); c.font = "800 " + size + "px " + fam; textW = c.measureText(cp.text).width; }
      c.fillStyle = INK; c.fillText(cp.text, 24, 70);
      if (cp.won) { c.fillStyle = GOLD; c.fillText("   " + cp.won, 24 + textW, 70); }
    }
    // the players
    var sd = standings(night, q), list = night.players.map(function (pl) { return { pl: pl, o: sd.of[pl.id] }; });
    var g2 = c.createLinearGradient(0, H - VIDEO_BOTTOM - 8, 0, H);
    g2.addColorStop(0, "rgba(13,4,4,0)"); g2.addColorStop(0.16, "rgba(13,4,4,0.9)"); g2.addColorStop(1, "rgba(13,4,4,0.97)");
    c.fillStyle = g2; c.fillRect(0, H - VIDEO_BOTTOM - 8, W, VIDEO_BOTTOM + 8);
    var k = 1, rows, h;
    // (as large as fits in two rows)
    for (; k > 0.55; k -= 0.05) {
      rows = chipRows(c, list, k, fam, W - 32);
      h = rows.length * 38 * k + (rows.length - 1) * 6;
      if (rows.length <= 2 && h <= VIDEO_BOTTOM - 10) break;
    }
    var y = H - VIDEO_BOTTOM / 2 - h / 2;
    rows.forEach(function (row) {
      var x = (W - row.w) / 2;
      row.chips.forEach(function (ch) { drawChip(c, ch, x, y, k, fam); x += ch.w + 8; });
      y += 38 * k + 6;
    });
  }
  function chipRows(c, list, k, fam, maxW) {
    var rows = [{ chips: [], w: 0 }];
    list.forEach(function (it) {
      var name = it.pl.short || it.pl.name, r = it.o.rating, w = 22 * k;
      c.font = "800 " + Math.round(17 * k) + "px " + fam; w += c.measureText(name).width;
      if (r !== null) {
        w += 10 * k + c.measureText(String(r)).width;
        c.font = "800 " + Math.round(13 * k) + "px " + fam; w += 6 * k + c.measureText(signed(it.o.change)).width;
      }
      w += 12 * k;
      var ch = { it: it, name: name, w: w }, row = rows[rows.length - 1];
      if (row.chips.length && row.w + 8 + w > maxW) { row = { chips: [], w: 0 }; rows.push(row); }
      row.w += (row.chips.length ? 8 : 0) + w;
      row.chips.push(ch);
    });
    return rows;
  }
  function signed(n) { return n > 0 ? "▲" + n : n < 0 ? "▼" + -n : "±0"; }
  function drawChip(c, ch, x, y, k, fam) {
    var o = ch.it.o, pl = ch.it.pl, h = 38 * k, col = /^#[0-9a-f]{6}$/i.test(pl.color || "") ? pl.color : "#5aa9ff";
    c.save();
    rrect(c, x, y, ch.w, h, 10 * k);
    c.fillStyle = o.now ? "rgba(74,34,30,0.96)" : "rgba(46,20,20,0.92)";
    if (o.winner) { c.shadowColor = "rgba(232,185,35,0.75)"; c.shadowBlur = 16 * k; }
    c.fill();
    c.shadowColor = "transparent";
    c.lineWidth = o.winner || o.now ? 2.5 : 1; c.strokeStyle = o.winner ? GOLD : o.now ? col : "#4a1e1e"; c.stroke();
    rrect(c, x + 8 * k, y + 8 * k, 6 * k, h - 16 * k, 3 * k); c.fillStyle = col; c.fill();
    c.textBaseline = "middle"; c.textAlign = "left";
    var tx = x + 22 * k, ty = y + h / 2 + 0.5;
    c.font = "800 " + Math.round(17 * k) + "px " + fam; c.fillStyle = INK; c.fillText(ch.name, tx, ty);
    tx += c.measureText(ch.name).width + 10 * k;
    if (o.rating !== null) {
      c.fillStyle = o.now && o.moved > 0 ? UP : o.now && o.moved < 0 ? DOWN : INK;
      c.fillText(String(o.rating), tx, ty);
      tx += c.measureText(String(o.rating)).width + 6 * k;
      c.font = "800 " + Math.round(13 * k) + "px " + fam;
      c.fillStyle = o.change > 0 ? UP : o.change < 0 ? DOWN : DIM;
      c.fillText(signed(o.change), tx, ty);
    }
    c.restore();
  }

  // ---- the controls ----
  var STYLE_ID = "pmc-night-play-style";
  var CSS = [
    ".pmc-np{display:block;margin-top:8px;color:var(--text,#f6efe9)}",
    ".pmc-np-video{border-radius:var(--radius,14px);overflow:hidden;border:1px solid #4a1e1e;background:#140707;margin-bottom:8px}.pmc-np-video canvas{display:block;width:100%;height:auto}",
    ".pmc-np-video[hidden],.pmc-np-export[hidden],.pmc-np-export [hidden]{display:none}",
    ".pmc-np-cap{margin:0 0 8px;min-height:1.4em;font-weight:800;font-size:1.08rem;line-height:1.35;color:var(--text,#f6efe9);font-variant-numeric:tabular-nums}",
    ".pmc-np-cap span{display:inline-block;color:var(--accent,#e8b923)}.pmc-np-cap.pmc-np-rest{font-weight:600;font-size:.9rem;color:var(--text-dim,#c9a2a2)}",
    ".pmc-np-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}",
    ".pmc-np-btn{font:inherit;font-weight:800;min-height:44px;min-width:44px;padding:0 12px;border-radius:12px;border:1px solid var(--border,#4a1e1e);background:var(--bg-card,#2e1414);color:var(--text,#f6efe9);cursor:pointer;box-shadow:none;white-space:nowrap}",
    ".pmc-np-btn:disabled{opacity:.45;cursor:default}",
    ".pmc-np-play,.pmc-np-save{background:var(--accent,#e8b923);border-color:var(--accent,#e8b923);color:var(--on-accent,#241a00)}.pmc-np-play{min-width:112px}",
    ".pmc-np-track{position:relative;flex:1 1 160px;min-width:140px;height:44px;cursor:pointer;touch-action:none}",
    ".pmc-np-track::before{content:\"\";position:absolute;left:0;right:0;top:18px;height:8px;border-radius:4px;background:var(--bg-card,#2e1414);border:1px solid var(--border,#4a1e1e)}",
    ".pmc-np-ticks{position:absolute;inset:0;pointer-events:none}.pmc-np-ticks i{position:absolute;top:13px;width:2px;height:18px;margin-left:-1px;border-radius:1px;background:var(--text-dim,#c9a2a2);opacity:.55}",
    ".pmc-np-fill{position:absolute;left:0;top:18px;height:8px;border-radius:4px;background:var(--accent,#e8b923);pointer-events:none}",
    ".pmc-np-knob{position:absolute;top:12px;width:20px;height:20px;margin-left:-10px;border-radius:50%;background:var(--accent,#e8b923);border:3px solid var(--bg-panel,#241010);box-shadow:0 1px 6px rgba(0,0,0,.45);pointer-events:none}",
    ".pmc-np-busy{opacity:.6;pointer-events:none}",
    ".pmc-np-time{font-weight:800;font-variant-numeric:tabular-nums;color:var(--text-dim,#c9a2a2);min-width:84px;text-align:center}",
    ".pmc-np-speeds{display:inline-flex}.pmc-np-speed{border-radius:0;min-width:46px;margin-left:-1px}",
    ".pmc-np-speed:first-child{border-radius:12px 0 0 12px;margin-left:0}.pmc-np-speed:last-child{border-radius:0 12px 12px 0}",
    ".pmc-np-speed.pmc-np-on{background:var(--accent,#e8b923);border-color:var(--accent,#e8b923);color:var(--on-accent,#241a00)}",
    ".pmc-np-sound{font-size:1.15rem;padding:0 8px}",
    ".pmc-np-btn:focus-visible,.pmc-np-track:focus-visible{outline:3px solid var(--accent,#e8b923);outline-offset:2px}",
    ".pmc-np-export{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-top:10px;padding:10px 12px;border-radius:12px;border:1px solid var(--border,#4a1e1e);background:var(--bg-card,#2e1414)}",
    ".pmc-np-x-busy,.pmc-np-x-done{border-color:var(--accent,#e8b923)}",
    ".pmc-np-prog{flex:1 1 100%;height:10px;border-radius:5px;overflow:hidden;background:var(--bg-panel,#241010);border:1px solid var(--border,#4a1e1e)}.pmc-np-prog i{display:block;height:100%;width:0;background:var(--accent,#e8b923)}",
    ".pmc-np-msg{flex:1 1 220px;font-weight:700}",
    // (the chips of the views, while it plays: who plays the match on show, who just won it, a Rating going up or down)
    ".pmc-np-now{outline:2px solid var(--text,#f6efe9);outline-offset:1px}.pmc-np-won{outline:2px solid #e8b923;outline-offset:1px;box-shadow:0 0 14px rgba(232,185,35,.6)}",
    ".pmc-np-up{color:#3fbf6b}.pmc-np-down{color:#f0605d}",
    "@media (max-width:560px){.pmc-np-track{flex:1 1 100%;order:9}.pmc-np-save{flex:1 1 100%;order:10}}"
  ].join("\n");
  function el(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }
  function btn(cls, parent) { var b = el("button", "pmc-np-btn" + (cls ? " " + cls : ""), parent); b.type = "button"; return b; }

  function mount(host, opts) {
    opts = opts || {};
    if (!document.getElementById(STYLE_ID)) {
      var style = document.createElement("style");
      style.id = STYLE_ID; style.textContent = CSS;
      document.head.appendChild(style);
    }
    var dead = false, night = null, line = timeline(null), t = 0, rest = true, playing = false, rate = 1, raf = 0, lastNow = 0;
    var soundOn = false, soundTouched = false, job = null, lastVideo = null, shownCap = null, shownTime = "", shownUi = "", dragging = false;
    var sfx = sounds();
    function use() { words = opts; }
    function volume() { var v = typeof opts.volume === "function" ? Number(opts.volume()) : 0.8; return isFinite(v) ? c01(v) : 0.8; }
    // (soft: under the app's own sounds; 🔊 tapped on while those are off - a moderate level all the same)
    function level() { return (volume() || 0.6) * 0.7; }

    host.innerHTML = "";
    host.classList.add("pmc-np");
    var vbox = el("div", "pmc-np-video", host);
    vbox.hidden = true;
    var vcanvas = el("canvas", "", vbox), vctx = null;
    var cap = el("p", "pmc-np-cap", host);
    cap.setAttribute("aria-live", "polite");
    var bar = el("div", "pmc-np-bar", host);
    var playB = btn("pmc-np-play", bar);
    var track = el("div", "pmc-np-track", bar);
    track.tabIndex = 0;
    track.setAttribute("role", "slider");
    track.setAttribute("aria-valuemin", "0");
    var ticks = el("div", "pmc-np-ticks", track), fillEl = el("div", "pmc-np-fill", track), knob = el("div", "pmc-np-knob", track);
    var timeEl = el("span", "pmc-np-time", bar);
    var speeds = el("span", "pmc-np-speeds", bar);
    speeds.setAttribute("role", "group");
    var speedBtns = [1, 2, 4].map(function (n) {
      var b = btn("pmc-np-speed", speeds);
      b.textContent = n + "×";
      b.addEventListener("click", function () { setSpeed(n); });
      return { n: n, b: b };
    });
    var soundB = btn("pmc-np-sound", bar);
    var saveB = btn("pmc-np-save", bar);
    var xbox = el("div", "pmc-np-export", host);
    xbox.hidden = true;
    xbox.setAttribute("role", "status");
    var xprog = el("div", "pmc-np-prog", xbox), xfill = el("i", "", xprog);
    var xmsg = el("span", "pmc-np-msg", xbox);
    var xbtn = btn("pmc-np-xbtn", xbox);

    function renderChrome() {
      use();
      track.setAttribute("aria-label", T("nightPlay.timeline"));
      speeds.setAttribute("aria-label", T("nightPlay.speedAria"));
      saveB.textContent = T("nightPlay.saveVideo");
      ticks.innerHTML = "";
      for (var k = 0; k < line.n; k++) el("i", "", ticks).style.left = (100 * line.at(k) / line.total) + "%";
      shownCap = null; shownTime = ""; shownUi = "";
      updateUI();
    }
    function updateUI() {
      var total = line.total, pct = total ? 100 * t / total : 0;
      fillEl.style.width = pct + "%";
      knob.style.left = pct + "%";
      var tt = mmss(t) + " / " + mmss(total);
      if (tt !== shownTime) {
        shownTime = tt;
        timeEl.textContent = tt;
        track.setAttribute("aria-valuemax", String(Math.round(total)));
        track.setAttribute("aria-valuenow", String(Math.round(t)));
        track.setAttribute("aria-valuetext", tt);
      }
      // (the buttons: only when something about them changed - this runs every frame)
      var busy = !!job, ui = [playing, soundOn, rate, busy, !!night].join();
      if (ui !== shownUi) {
        shownUi = ui;
        playB.textContent = playing ? T("nightPlay.pause") : T("nightPlay.play");
        playB.title = playing ? T("nightPlay.pause") : T("nightPlay.playAria");
        soundB.textContent = soundOn ? "🔊" : "🔇";
        var sl = soundOn ? T("nightPlay.soundOn") : T("nightPlay.soundOff");
        soundB.setAttribute("aria-label", sl); soundB.title = sl;
        soundB.setAttribute("aria-pressed", soundOn ? "true" : "false");
        speedBtns.forEach(function (s) { s.b.classList.toggle("pmc-np-on", s.n === rate); s.b.setAttribute("aria-pressed", s.n === rate ? "true" : "false"); });
        [playB, saveB].concat(speedBtns.map(function (s) { return s.b; })).forEach(function (b) { b.disabled = busy || !night; });
        track.classList.toggle("pmc-np-busy", busy);
      }
      // the caption: the match on show (its winners once the result is in), or what ▶ does
      var c = rest || !night ? null : caption(night, line.p(t)), key = rest ? "rest" : c ? c.text + "|" + c.won : "";
      if (key !== shownCap) {
        shownCap = key;
        cap.className = "pmc-np-cap" + (rest ? " pmc-np-rest" : "");
        cap.textContent = rest ? T("nightPlay.hint") : c ? c.text : "";
        if (c && c.won) { cap.appendChild(document.createTextNode(" · ")); el("span", "", cap).textContent = c.won; }
      }
      if (job) {
        var p = Math.round(100 * Math.min(1, t / Math.max(0.001, total)));
        xfill.style.width = p + "%";
        xmsg.textContent = T("nightPlay.recording", { pct: p }) + " " + T("nightPlay.keepOnScreen");
      }
    }
    function say(kind, message, button) {
      xbox.hidden = false;
      xbox.className = "pmc-np-export pmc-np-x-" + kind;
      xprog.hidden = kind !== "busy";
      xmsg.textContent = message;
      xbtn.hidden = !button;
      if (button) xbtn.textContent = button;
    }

    // ---- a frame: the view (or the video's), then the controls ----
    function progress() { return rest || !night ? null : line.p(t); }
    function render() {
      if (dead) return;
      use();
      var p = progress();
      if (job && vctx) drawVideoFrame(p);
      if (opts.frame) opts.frame(p, !job);
      use();
      updateUI();
    }
    function drawVideoFrame(p) {
      var c = vctx, fam = getComputedStyle(host).fontFamily || "sans-serif";
      c.setTransform(1, 0, 0, 1, 0, 0);
      var g = c.createRadialGradient(VIDEO_W / 2, VIDEO_H * 0.42, 0, VIDEO_W / 2, VIDEO_H * 0.42, VIDEO_W * 0.72);
      g.addColorStop(0, "#2a1010"); g.addColorStop(0.7, "#140707"); g.addColorStop(1, "#0d0404");
      c.fillStyle = g; c.fillRect(0, 0, VIDEO_W, VIDEO_H);
      var rect = { x: 16, y: VIDEO_TOP, w: VIDEO_W - 32, h: VIDEO_H - VIDEO_TOP - VIDEO_BOTTOM };
      c.save();
      c.beginPath(); c.rect(0, rect.y - 10, VIDEO_W, rect.h + 20); c.clip();
      // (a picture that fails doesn't stop the recording - it's reported after)
      try { if (opts.picture) opts.picture(c, rect, p); } catch (e) { setTimeout(function () { throw e; }, 0); }
      c.restore();
      c.setTransform(1, 0, 0, 1, 0, 0);
      use();
      frameWords(c, night, p, fam);
    }
    function kick() { if (!raf && !dead) { lastNow = 0; raf = requestAnimationFrame(frame); } }
    function fireCues(a, b) {
      if (b <= a || b - a > 0.6) return; // (a jump plays nothing)
      line.cues.forEach(function (q) { if (q.t > a && q.t <= b) sfx.play(q.s, q.v); });
    }
    function frame(now) {
      raf = 0;
      if (dead) return;
      var dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
      lastNow = now;
      if (playing && night) {
        // (out of sight - a folded panel - it stops; a video being made goes on)
        if (!job && !(host.clientWidth > 0)) { playing = false; render(); return; }
        var t1 = Math.min(line.total, t + dt * rate);
        fireCues(t, t1);
        t = t1;
        if (t >= line.total) {
          rest = true;
          if (!job) playing = false;
          // (the video holds the whole picture a moment before it stops)
          else if (!job.endAt) job.endAt = now + 900;
          else if (now >= job.endAt) stopVideo(false);
        }
      }
      render();
      if (playing) raf = requestAnimationFrame(frame);
    }

    // ---- playing ----
    function play() {
      if (!night || job) return;
      use();
      sfx.ensure(); // (in the tap: a browser lets sound start only from one)
      if (!soundTouched) soundOn = volume() > 0;
      sfx.level(level); sfx.speaker(soundOn);
      if (rest) t = 0;
      rest = false;
      playing = true;
      kick();
      render();
    }
    function pause() {
      if (job || !playing) return;
      playing = false;
      render();
    }
    function toggle() { if (playing) pause(); else play(); }
    // (the end is the whole picture, at rest)
    function seek(x) {
      if (!night || job) return;
      t = clamp(+x || 0, 0, line.total);
      rest = t >= line.total;
      if (rest) playing = false;
      render();
    }
    function setSpeed(n) {
      if (job) return;
      rate = n === 2 || n === 4 ? n : 1;
      updateUI();
    }
    function setSound(on) {
      soundTouched = true;
      soundOn = !!on;
      if (soundOn) sfx.ensure();
      sfx.level(level); sfx.speaker(soundOn);
      updateUI();
    }
    // a match's start before / after now (← →), the end last
    function stepTo(dir) {
      if (!night || job) return;
      var marks = [], k;
      for (k = 0; k <= line.n; k++) marks.push(k < line.n ? line.at(k + WIN_AT + 0.3) : line.total);
      if (dir > 0) { for (k = 0; k < marks.length; k++) if (marks[k] > t + 0.05) return seek(marks[k]); seek(line.total); }
      else { for (k = marks.length - 1; k >= 0; k--) if (marks[k] < t - 0.05) return seek(marks[k]); seek(0); }
    }

    // ---- 🎞️ the video ----
    function recorderMissing() { return typeof MediaRecorder === "undefined" || !vcanvas.captureStream; }
    function showStage(on) {
      if (opts.stage) opts.stage.style.display = on ? "" : "none";
      vbox.hidden = on;
    }
    function saveVideo() {
      use();
      if (!night || job) return;
      if (recorderMissing()) { say("msg", T("nightPlay.noRecorder")); return; }
      sfx.ensure(); // (in the tap)
      sfx.level(level); sfx.speaker(soundOn);
      // what's on screen is what's recorded: the frame in place of the view, from the start
      vcanvas.width = VIDEO_W; vcanvas.height = VIDEO_H;
      vctx = vcanvas.getContext("2d");
      showStage(false);
      playing = false; rest = false; t = 0;
      job = { cancelled: false, endAt: 0, audio: false, sounds: sfx.count() };
      render();
      var type = videoType(), stream = null, rec = null, audio = null;
      try {
        stream = vcanvas.captureStream(30);
        audio = sfx.record();
        if (audio) audio.getAudioTracks().forEach(function (tr) { stream.addTrack(tr); });
        rec = type ? new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 4000000 }) : new MediaRecorder(stream);
      } catch (e) {
        sfx.unrecord();
        if (stream) stream.getTracks().forEach(function (tr) { tr.stop(); });
        job = null; rest = true; t = 0;
        showStage(true);
        render();
        say("msg", T("nightPlay.videoFailed"));
        return;
      }
      var chunks = [], mine = job;
      mine.rec = rec; mine.stream = stream; mine.audio = !!(audio && audio.getAudioTracks().length);
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () { finish(mine, new Blob(chunks, { type: (rec.mimeType || type || "video/webm").split(";")[0] })); };
      say("busy", "", T("nightPlay.cancel"));
      rec.start(500);
      playing = true;
      kick();
    }
    function stopVideo(cancelled) {
      var j = job;
      if (!j || j.stopping) return;
      j.stopping = true;
      j.cancelled = !!cancelled;
      playing = false;
      try { j.rec.stop(); } catch (e) { finish(j, null); }
    }
    function finish(j, blob) {
      if (j.done) return;
      j.done = true;
      sfx.unrecord();
      if (j.stream) j.stream.getTracks().forEach(function (tr) { tr.stop(); });
      job = null; playing = false; rest = true; t = line.total;
      if (dead) return;
      use();
      showStage(true);
      render();
      if (opts.afterVideo) opts.afterVideo();
      use();
      if (j.cancelled) { say("msg", T("nightPlay.cancelled")); return; }
      if (!blob || !blob.size) { say("msg", T("nightPlay.videoFailed")); return; }
      var ext = /mp4/.test(blob.type) ? ".mp4" : ".webm";
      lastVideo = { blob: blob, name: opts.fileName ? opts.fileName(ext) : "pool-master-counter-night" + ext, audio: j.audio, sounds: sfx.count() - j.sounds };
      say("done", T("nightPlay.videoReady", { size: (blob.size / 1048576).toFixed(1) + " MB" }), T("nightPlay.saveAgain"));
      hand();
    }
    function hand() {
      if (!lastVideo) return;
      if (opts.onSaveVideo) { opts.onSaveVideo(lastVideo.blob, lastVideo.name); return; }
      var a = document.createElement("a"), url = URL.createObjectURL(lastVideo.blob);
      a.href = url; a.download = lastVideo.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
    xbtn.addEventListener("click", function () {
      if (job) stopVideo(true);
      else hand(); // (📤 again, from a tap: a share sheet opens from one)
    });

    // ---- taps, keys ----
    playB.addEventListener("click", toggle);
    soundB.addEventListener("click", function () { setSound(!soundOn); });
    saveB.addEventListener("click", saveVideo);
    function seekAt(e) {
      var r = track.getBoundingClientRect();
      if (r.width) seek(line.total * c01((e.clientX - r.left) / r.width));
    }
    function onTrackDown(e) {
      if (job || !night) return;
      dragging = true;
      if (track.setPointerCapture) { try { track.setPointerCapture(e.pointerId); } catch (x) {} }
      seekAt(e);
    }
    function onTrackMove(e) { if (dragging) seekAt(e); }
    function onTrackUp() { dragging = false; }
    track.addEventListener("pointerdown", onTrackDown);
    track.addEventListener("pointermove", onTrackMove);
    track.addEventListener("pointerup", onTrackUp);
    track.addEventListener("pointercancel", onTrackUp);
    track.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") stepTo(1);
      else if (e.key === "ArrowLeft") stepTo(-1);
      else if (e.key === "Home") seek(0);
      else if (e.key === "End") seek(line.total);
      else if (e.key === " " || e.key === "Spacebar" || e.key === "Enter") toggle();
      else return;
      e.preventDefault();
    });

    // a new night: at rest, the whole picture
    function reset() {
      if (job) return;
      night = typeof opts.night === "function" ? opts.night() : null;
      if (night && !(night.matches && night.matches.length)) night = null;
      line = timeline(night);
      playing = false; rest = true; t = 0;
      renderChrome();
      render();
    }
    reset();

    return {
      reset: reset,
      refresh: function () { renderChrome(); render(); },
      play: play,
      pause: pause,
      toggle: toggle,
      seek: seek,
      speed: setSpeed,
      sound: setSound,
      saveVideo: saveVideo,
      cancelVideo: function () { stopVideo(true); },
      progress: progress,
      exporting: function () { return !!job; },
      destroy: function () {
        dead = true;
        if (raf) cancelAnimationFrame(raf);
        if (job) { job.cancelled = true; try { job.rec.stop(); } catch (e) {} }
        showStage(true);
        host.innerHTML = "";
        host.classList.remove("pmc-np");
      },
      state: function () {
        return {
          t: t, total: line.total, p: progress(), rest: rest, playing: playing, speed: rate, sound: soundOn, audio: sfx.state(), sounds: sfx.count(),
          caption: cap.textContent, exporting: !!job, progress: job ? t / Math.max(0.001, line.total) : 0, recorder: !recorderMissing(),
          video: lastVideo ? { name: lastVideo.name, size: lastVideo.blob.size, type: lastVideo.blob.type, audio: lastVideo.audio, sounds: lastVideo.sounds } : null,
          videoSize: job ? [vcanvas.width, vcanvas.height] : null
        };
      }
    };
  }

  window.PMCNightPlay = { mount: mount, phase: phase, standings: standings, caption: caption, WIN_AT: WIN_AT };
})();
