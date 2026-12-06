// Cutting a clip out of a recording, in the browser - for recording on a
// device with no local server (an iPad on the GitHub site), where there's
// no ffmpeg to do it. A browser's MediaRecorder writes a fragmented MP4
// (ftyp, moov, then moof+mdat pairs as it goes). This reads one and writes
// the stretch asked for as an ordinary MP4 (ftyp, moov, mdat - the index
// first, so it opens and shares anywhere), copying the frames as they are:
// no re-encoding, like `ffmpeg -c copy`. The clip starts on the last key
// frame at or before the start asked for.
//
//   new Mp4Clip.Indexer()         fed the recording's bytes as they come
//     .push(bytes)                (any sizes) - notes where each fragment
//     .fragments                  starts and when: [{ offset, size, time }]
//     .initEnd                    (time: the video's decode time, seconds);
//                                 initEnd: where ftyp+moov end
//   Mp4Clip.cut(init, frags, startSec, endSec) -> { bytes, start, end }
//     init: the ftyp+moov bytes; frags: the bytes of whole moof+mdat
//     fragments covering the stretch (from Indexer offsets)
//   Mp4Clip.pick(fragments, startSec, endSec) -> { from, to } byte range to read
//   Mp4Clip.indexBlob(blob) -> Promise<{ init, fragments }> - a whole file (a Blob) indexed without
//     reading its video: the boxes' heads, moov and each moof read, the rest passed by (the website's
//     recordings - js/rec-store.js); a last fragment cut short (still being written) left out
//   Mp4Clip.join(pieces) -> { bytes, start, end, joined } - stretches of several files (a clip across
//     a new part) as one MP4: pieces [{ init, bytes, start, end }] as cut() takes them; files that
//     don't match (another size, another camera) can't be: the longest stretch alone (joined: false)
//   indexBlob also reads an ordinary MP4 (the Mac's parts, made "faststart" by ffmpeg): { progressive,
//     tracks (each sample's place) }; start: the file's first frame's (decode) time (s); shift: how
//     much later it's shown (B-frames - what a player's edit list takes off; a browser's: 0)
//   Mp4Clip.stretch(blob, index, startSec, endSec, only) -> Promise<{ keep, t0, end }> - either kind,
//     only the bytes needed read ("vide": the video alone); Mp4Clip.write([stretches]) -> as join
//   Mp4Clip.videoConfig(index) -> a VideoDecoder's config for its H.264 (🔍 on the website);
//     audioConfig(index) -> an AudioDecoder's for its AAC
//   new Mp4Clip.Writer() - an MP4 written as it's made, its index last (🎞 One video on the website);
//     stsdAvc(w, h, avcC), stsdAac(rate, channels, asc) - its tracks' descriptions
// Works in a browser (window.Mp4Clip) and in Node (require) for tests.
(function (root) {
  "use strict";

  // ---- reading boxes ----
  function u32(b, o) { return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]; }
  function u64(b, o) { return u32(b, o) * 4294967296 + u32(b, o + 4); }
  function i32(b, o) { var v = u32(b, o); return v > 0x7fffffff ? v - 0x100000000 : v; }
  function type(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }
  // boxes within [start, end): [{ type, start, end, body }] (body: where the content begins)
  function boxes(b, start, end) {
    var out = [], o = start;
    while (o + 8 <= end) {
      var size = u32(b, o), t = type(b, o + 4), head = 8;
      if (size === 1) { size = u64(b, o + 8); head = 16; }
      else if (size === 0) size = end - o;
      if (size < head || o + size > end) break;
      out.push({ type: t, start: o, end: o + size, body: o + head });
      o += size;
    }
    return out;
  }
  function child(b, box, t) { var list = boxes(b, box.body, box.end); for (var i = 0; i < list.length; i++) if (list[i].type === t) return list[i]; return null; }
  function path(b, box, types) { var x = box; for (var i = 0; i < types.length && x; i++) x = child(b, x, types[i]); return x; }

  // the movie's tracks, from ftyp+moov
  function readInit(b) {
    var top = boxes(b, 0, b.length), moov = null;
    top.forEach(function (x) { if (x.type === "moov") moov = x; });
    if (!moov) throw new Error("no moov");
    var tracks = [], trex = {};
    var mvex = child(b, moov, "mvex");
    if (mvex) boxes(b, mvex.body, mvex.end).forEach(function (x) {
      if (x.type !== "trex") return;
      var p = x.body + 4;
      trex[u32(b, p)] = { duration: u32(b, p + 8), size: u32(b, p + 12), flags: u32(b, p + 16) };
    });
    boxes(b, moov.body, moov.end).forEach(function (trak) {
      if (trak.type !== "trak") return;
      var tkhd = child(b, trak, "tkhd"), mdhd = path(b, trak, ["mdia", "mdhd"]), hdlr = path(b, trak, ["mdia", "hdlr"]);
      var stsd = path(b, trak, ["mdia", "minf", "stbl", "stsd"]);
      if (!tkhd || !mdhd || !hdlr || !stsd) return;
      var tv = b[tkhd.body], id = u32(b, tkhd.body + (tv === 1 ? 20 : 12));
      var mv = b[mdhd.body], timescale = u32(b, mdhd.body + (mv === 1 ? 20 : 12));
      var handler = type(b, hdlr.body + 8);
      var w = 0, h = 0;
      var wh = tkhd.body + (tv === 1 ? 88 : 76);
      if (wh + 8 <= tkhd.end) { w = u32(b, wh) / 65536; h = u32(b, wh + 4) / 65536; }
      tracks.push({ id: id, handler: handler, timescale: timescale, stsd: b.slice(stsd.start, stsd.end), width: w, height: h, trex: trex[id] || { duration: 0, size: 0, flags: 0 } });
    });
    return tracks;
  }

  // a moof+mdat: each track's samples { dts, duration, size, flags, cts, data }
  function readFragment(b, moofStart, moofEnd, tracksById, want) {
    var moof = { start: moofStart, end: moofEnd, body: moofStart + 8 };
    var out = {};
    boxes(b, moof.body, moof.end).forEach(function (traf) {
      if (traf.type !== "traf") return;
      var tfhd = child(b, traf, "tfhd");
      if (!tfhd) return;
      var tf = u32(b, tfhd.body) & 0xffffff, p = tfhd.body + 4;
      var id = u32(b, p); p += 4;
      var track = tracksById[id];
      if (!track) return;
      var base = moofStart; // (default-base-is-moof, and MediaRecorder's way)
      if (tf & 0x1) { p += 8; }
      if (tf & 0x2) p += 4;
      var defDur = track.trex.duration, defSize = track.trex.size, defFlags = track.trex.flags;
      if (tf & 0x8) { defDur = u32(b, p); p += 4; }
      if (tf & 0x10) { defSize = u32(b, p); p += 4; }
      if (tf & 0x20) { defFlags = u32(b, p); p += 4; }
      var tfdt = child(b, traf, "tfdt"), dts = 0;
      if (tfdt) dts = b[tfdt.body] === 1 ? u64(b, tfdt.body + 4) : u32(b, tfdt.body + 4);
      var samples = out[id] || (out[id] = []);
      boxes(b, traf.body, traf.end).forEach(function (trun) {
        if (trun.type !== "trun") return;
        var ver = b[trun.body], fl = u32(b, trun.body) & 0xffffff, q = trun.body + 4;
        var count = u32(b, q); q += 4;
        var dataOffset = 0;
        if (fl & 0x1) { dataOffset = i32(b, q); q += 4; }
        var firstFlags = null;
        if (fl & 0x4) { firstFlags = u32(b, q); q += 4; }
        var off = base + dataOffset;
        for (var i = 0; i < count; i++) {
          var dur = defDur, size = defSize, flags = i === 0 && firstFlags !== null ? firstFlags : defFlags, cts = 0;
          if (fl & 0x100) { dur = u32(b, q); q += 4; }
          if (fl & 0x200) { size = u32(b, q); q += 4; }
          if (fl & 0x400) { flags = u32(b, q); q += 4; if (i === 0 && firstFlags !== null) flags = firstFlags; }
          if (fl & 0x800) { cts = ver === 0 ? u32(b, q) : i32(b, q); q += 4; }
          var s = { dts: dts, duration: dur, size: size, sync: !(flags & 0x10000), cts: cts };
          if (want) s.data = b.subarray(off, off + size);
          samples.push(s);
          dts += dur;
          off += size;
        }
      });
    });
    return out;
  }

  // ---- the indexer: fed the recording as it comes ----
  function Indexer() {
    this.pos = 0;          // where the next top-level box starts
    this.tail = null;      // bytes from pos on, not yet looked at
    this.skip = 0;         // bytes of a big box (mdat) still to pass
    this.initEnd = 0;      // where ftyp+moov end (the first moof's offset)
    this.init = null;      // the ftyp+moov bytes
    this.tracks = null;
    this.videoId = null;
    this.fragments = [];   // { offset, size, time } - the video's decode time at its start (seconds)
    this.received = 0;
    this._head = [];       // ftyp+moov bytes, gathered until the first moof
  }
  Indexer.prototype.push = function (bytes) {
    bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    this.received += bytes.length;
    if (!this.tracks) this._head.push(bytes);
    if (this.skip) {
      if (bytes.length <= this.skip) { this.skip -= bytes.length; return; }
      bytes = bytes.subarray(this.skip);
      this.skip = 0;
    }
    var buf = this.tail ? concat([this.tail, bytes]) : bytes, o = 0;
    while (buf.length - o >= 8) {
      var size = u32(buf, o), t = type(buf, o + 4), head = 8;
      if (size === 1) { if (buf.length - o < 16) break; size = u64(buf, o + 8); head = 16; }
      if (size < head) throw new Error("bad box");
      if (t === "moof" || t === "moov" || t === "ftyp") {
        if (buf.length - o < size) break; // (wait for the whole box)
        if (t === "moof") {
          if (!this.tracks) this._readInit(this.pos);
          var frag = readFragment(buf.subarray(o, o + size), 0, size, this._byId, false);
          var v = frag[this.videoId] || [];
          var track = this._byId[this.videoId];
          var start = v.length ? v[0].dts / track.timescale : (this.fragments.length ? this.fragments[this.fragments.length - 1].time : 0);
          this.fragments.push({ offset: this.pos, size: size, time: start, sync: v.length ? v[0].sync : false });
        }
        o += size; this.pos += size;
        continue;
      }
      // mdat (or anything else): its size is enough - its bytes go by
      if (t === "mdat" && this.fragments.length) this.fragments[this.fragments.length - 1].size += size;
      if (buf.length - o >= size) { o += size; this.pos += size; continue; }
      this.skip = size - (buf.length - o);
      this.pos += size;
      o = buf.length;
    }
    this.tail = o < buf.length ? buf.slice(o) : null;
  };
  Indexer.prototype._readInit = function (end) {
    var all = concat(this._head).subarray(0, end);
    this.init = all.slice(0, end);
    this.initEnd = end;
    this._head = null;
    this.tracks = readInit(this.init);
    this._byId = {};
    var self = this;
    this.tracks.forEach(function (t) { self._byId[t.id] = t; if (t.handler === "vide" && self.videoId === null) self.videoId = t.id; });
    if (this.videoId === null && this.tracks.length) this.videoId = this.tracks[0].id;
  };
  // the recording's length so far (seconds) - the last fragment's start
  Indexer.prototype.duration = function () { return this.fragments.length ? this.fragments[this.fragments.length - 1].time : 0; };

  // which bytes to read for [startSec, endSec]: from the last fragment
  // starting on a key frame at or before the start, to the end of the
  // last fragment starting before the end
  // (a recording whose fragments don't start on key frames: never read from
  // further back than a minute - cut() then starts on a key frame inside)
  function pick(fragments, startSec, endSec) {
    if (!fragments.length) return null;
    var keyed = -1, any = 0, last = -1;
    for (var i = 0; i < fragments.length; i++) {
      if (fragments[i].time <= startSec + 0.001) { any = i; if (fragments[i].sync) keyed = i; }
      if (fragments[i].time < endSec) last = i;
    }
    var first = keyed;
    if (first < 0 || startSec - fragments[first].time > 60) {
      first = any;
      for (var k = any; k >= 0 && startSec - fragments[k].time <= 10; k--) first = k;
    }
    if (last < first) last = first;
    return { from: fragments[first].offset, to: fragments[last].offset + fragments[last].size, first: first, last: last };
  }

  // ---- cutting: the samples in [startSec, endSec] -> an ordinary MP4 ----
  function cut(initBytes, fragBytes, startSec, endSec) {
    var k = samplesOf(initBytes, fragBytes, startSec, endSec);
    return { bytes: writeMp4(k.keep, k.t0), start: k.t0, end: k.end };
  }
  // (the samples kept: { keep [{ track, samples }], t0 (the first key frame's time), end })
  function samplesOf(initBytes, fragBytes, startSec, endSec) {
    var init = initBytes instanceof Uint8Array ? initBytes : new Uint8Array(initBytes);
    var b = fragBytes instanceof Uint8Array ? fragBytes : new Uint8Array(fragBytes);
    var tracks = readInit(init), byId = {};
    tracks.forEach(function (t) { byId[t.id] = t; t.samples = []; });
    boxes(b, 0, b.length).forEach(function (x) {
      if (x.type !== "moof") return;
      var frag = readFragment(b, x.start, x.end, byId, true);
      Object.keys(frag).forEach(function (id) { Array.prototype.push.apply(byId[id].samples, frag[id]); });
    });
    return choose(tracks, startSec, endSec);
  }
  // (tracks with their samples -> the ones in [startSec, endSec]; only: "vide" - the video alone)
  function choose(tracks, startSec, endSec, only) {
    var video = tracks.filter(function (t) { return t.handler === "vide"; })[0] || tracks[0];
    if (!video || !video.samples.length) throw new Error("no video in that stretch");
    // the video: from the last key frame at or before the start
    // (no key frame at or before the start in what was read: the first one after it)
    var vs = video.samples, from = -1;
    for (var i = 0; i < vs.length; i++) { if (vs[i].sync && vs[i].dts / video.timescale <= startSec + 0.001) from = i; }
    if (from < 0) for (var j = 0; j < vs.length; j++) { if (vs[j].sync) { from = j; break; } }
    if (from < 0) throw new Error("no key frame in that stretch");
    var t0 = vs[from].dts / video.timescale;
    var keep = [];
    tracks.forEach(function (t) {
      if (only && t !== video) return;
      var list = t.samples.filter(function (s, k) {
        var sec = s.dts / t.timescale;
        if (t === video) return k >= from && sec < endSec;
        return sec >= t0 - 0.0001 && sec < endSec;
      });
      if (list.length) keep.push({ track: t, samples: list });
    });
    var endAt = 0;
    keep.forEach(function (k) { var s = k.samples[k.samples.length - 1]; endAt = Math.max(endAt, (s.dts + s.duration) / k.track.timescale); });
    return { keep: keep, t0: t0, end: endAt };
  }

  // ---- several files' stretches, one after the other, as one MP4 ----
  function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  function join(pieces) {
    return write(pieces.map(function (p) { return samplesOf(p.init, p.bytes, p.start, p.end); }));
  }
  // stretches (as stretch() gives them), one after the other -> { bytes, start, end, joined }
  function write(kept) {
    var a = kept[0];
    if (kept.length === 1) return { bytes: writeMp4(a.keep, a.t0), start: a.t0, end: a.end, joined: true };
    // (the same tracks, each described the same way: the samples follow on as they are)
    var fits = kept.every(function (k) {
      return k.keep.length === a.keep.length && k.keep.every(function (x, i) { var y = a.keep[i].track; return x.track.handler === y.handler && x.track.timescale === y.timescale && sameBytes(x.track.stsd, y.stsd); });
    });
    var len = function (k) { return k.end - k.t0; };
    if (!fits) {
      var best = kept.slice().sort(function (x, y) { return len(y) - len(x); })[0];
      return { bytes: writeMp4(best.keep, best.t0), start: best.t0, end: best.end, joined: false };
    }
    var keep = a.keep.map(function (x, i) { return { track: x.track, samples: [].concat.apply([], kept.map(function (k) { return k.keep[i].samples; })) }; });
    var total = 0; kept.forEach(function (k) { total += len(k); });
    return { bytes: writeMp4(keep, a.t0), start: a.t0, end: a.t0 + total, joined: true };
  }

  // ---- an ordinary MP4 (ftyp, moov with every sample's place, mdat - as ffmpeg leaves the Mac's
  // parts, "faststart"): the samples from the moov's tables ----
  function readTables(b) {
    var top = boxes(b, 0, b.length), moov = null, byId = {};
    top.forEach(function (x) { if (x.type === "moov") moov = x; });
    if (!moov) throw new Error("no moov");
    var tracks = readInit(b);
    tracks.forEach(function (t) { byId[t.id] = t; t.samples = []; });
    boxes(b, moov.body, moov.end).forEach(function (trak) {
      if (trak.type !== "trak") return;
      var tkhd = child(b, trak, "tkhd"), stbl = path(b, trak, ["mdia", "minf", "stbl"]);
      if (!tkhd || !stbl) return;
      var t = byId[u32(b, tkhd.body + (b[tkhd.body] === 1 ? 20 : 12))];
      if (!t) return;
      var get = function (n) { return child(b, stbl, n); };
      var stts = get("stts"), ctts = get("ctts"), stss = get("stss"), stsz = get("stsz"), stsc = get("stsc"), stco = get("stco"), co64 = get("co64");
      if (!stts || !stsz || !stsc || !(stco || co64)) return;
      var n = u32(b, stsz.body + 8), fixed = u32(b, stsz.body + 4), i, k, o;
      var sizes = new Array(n);
      for (i = 0; i < n; i++) sizes[i] = fixed || u32(b, stsz.body + 12 + i * 4);
      var durs = [];
      for (k = 0, o = stts.body + 8; k < u32(b, stts.body + 4); k++, o += 8) for (i = 0; i < u32(b, o); i++) durs.push(u32(b, o + 4));
      var ctss = null;
      if (ctts) { ctss = []; var v1 = b[ctts.body] === 1; for (k = 0, o = ctts.body + 8; k < u32(b, ctts.body + 4); k++, o += 8) for (i = 0; i < u32(b, o); i++) ctss.push(v1 ? i32(b, o + 4) : u32(b, o + 4)); }
      var sync = null;
      if (stss) { sync = {}; for (k = 0; k < u32(b, stss.body + 4); k++) sync[u32(b, stss.body + 8 + k * 4)] = true; }
      var chunks = [], cn = co64 ? u32(b, co64.body + 4) : u32(b, stco.body + 4);
      for (k = 0; k < cn; k++) chunks.push(co64 ? u64(b, co64.body + 8 + k * 8) : u32(b, stco.body + 8 + k * 4));
      var runs = [];
      for (k = 0, o = stsc.body + 8; k < u32(b, stsc.body + 4); k++, o += 12) runs.push({ first: u32(b, o), per: u32(b, o + 4) });
      var dts = 0, si = 0;
      for (var c = 0; c < chunks.length && si < n; c++) {
        var per = 0;
        for (k = 0; k < runs.length; k++) if (runs[k].first <= c + 1) per = runs[k].per;
        var off = chunks[c];
        for (i = 0; i < per && si < n; i++, si++) {
          var d = durs[si] || 0;
          t.samples.push({ dts: dts, duration: d, size: sizes[si], sync: sync ? !!sync[si + 1] : true, cts: ctss ? ctss[si] || 0 : 0, offset: off });
          off += sizes[si];
          dts += d;
        }
      }
    });
    return tracks;
  }

  // ---- a whole file, indexed without reading its video ----
  function indexBlob(blob) {
    var size = blob.size, pos = 0, head = [], init = null, byId = null, videoId = null, fragments = [], shift = 0;
    function read(from, to) { return blob.slice(from, to).arrayBuffer().then(function (x) { return new Uint8Array(x); }); }
    function done() {
      // (an ordinary MP4 - no fragments, its samples in the moov: the Mac's parts)
      if (!init && head.length) {
        var all = concat(head), tracks = readTables(all), v = tracks.filter(function (t) { return t.handler === "vide"; })[0] || tracks[0];
        return { init: all, progressive: true, tracks: tracks, fragments: [], start: v && v.samples.length ? v.samples[0].dts / v.timescale : 0, shift: v && v.samples.length ? v.samples[0].cts / v.timescale : 0 };
      }
      // (a fragment whose video didn't all come - the file still being written: left out)
      while (fragments.length && !fragments[fragments.length - 1].whole) fragments.pop();
      fragments.forEach(function (f) { delete f.whole; });
      return { init: init, fragments: fragments, start: fragments.length ? fragments[0].time : 0, shift: shift };
    }
    function step() {
      if (pos + 8 > size) return Promise.resolve(done());
      return read(pos, Math.min(size, pos + 16)).then(function (h) {
        var bsize = u32(h, 0), t = type(h, 4), hd = 8, at = pos;
        if (bsize === 1) { if (h.length < 16) return done(); bsize = u64(h, 8); hd = 16; }
        else if (bsize === 0) bsize = size - pos;
        if (bsize < hd || pos + bsize > size) return done();
        pos += bsize;
        if (t === "ftyp" || t === "moov") return init ? step() : read(at, at + bsize).then(function (b) { head.push(b); return step(); });
        if (t === "moof") {
          return read(at, at + bsize).then(function (b) {
            if (!init) {
              init = concat(head);
              byId = {};
              readInit(init).forEach(function (tr) { byId[tr.id] = tr; if (tr.handler === "vide" && videoId === null) videoId = tr.id; });
              if (videoId === null) videoId = Object.keys(byId).map(Number)[0];
            }
            var v = readFragment(b, 0, b.length, byId, false)[videoId] || [], track = byId[videoId];
            var time = v.length ? v[0].dts / track.timescale : (fragments.length ? fragments[fragments.length - 1].time : 0);
            if (!fragments.length && v.length) shift = v[0].cts / track.timescale;
            fragments.push({ offset: at, size: bsize, time: time, sync: v.length ? v[0].sync : false, whole: false });
            return step();
          });
        }
        var last = fragments[fragments.length - 1];
        if (t === "mdat" && last && last.offset + last.size === at) { last.size += bsize; last.whole = true; }
        return step();
      });
    }
    return step();
  }

  // ---- writing an ordinary MP4 ----
  function concat(list) {
    var n = 0; list.forEach(function (a) { n += a.length; });
    var out = new Uint8Array(n), o = 0;
    list.forEach(function (a) { out.set(a, o); o += a.length; });
    return out;
  }
  function be32(v) { return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; }
  function str(s) { return [s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(2), s.charCodeAt(3)]; }
  function box(t, parts) {
    var body = concat(parts.map(function (p) { return p instanceof Uint8Array ? p : new Uint8Array(p); }));
    return concat([new Uint8Array(be32(body.length + 8).concat(str(t))), body]);
  }
  function full(t, version, flags, parts) { return box(t, [new Uint8Array([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255])].concat(parts)); }
  var MATRIX = [].concat(be32(0x10000), be32(0), be32(0), be32(0), be32(0x10000), be32(0), be32(0), be32(0), be32(0x40000000));
  function writeMp4(keep, t0) {
    var MOVIE_TS = 1000, trakBoxes = [], mdatParts = [], chunkOffsetPatches = [], movieDur = 0;
    keep.forEach(function (k, n) {
      var t = k.track, s = k.samples, ts = t.timescale;
      var base = s[0].dts;
      var dur = 0; s.forEach(function (x) { dur += x.duration; });
      var movieTrackDur = Math.round(dur / ts * MOVIE_TS);
      movieDur = Math.max(movieDur, movieTrackDur);
      // stts: runs of equal durations
      var stts = [], last = null;
      s.forEach(function (x) { if (last && last[1] === x.duration) last[0]++; else { last = [1, x.duration]; stts.push(last); } });
      var anyCts = s.some(function (x) { return x.cts !== 0; }), negCts = s.some(function (x) { return x.cts < 0; });
      var ctts = [], lc = null;
      if (anyCts) s.forEach(function (x) { if (lc && lc[1] === x.cts) lc[0]++; else { lc = [1, x.cts]; ctts.push(lc); } });
      var allSync = s.every(function (x) { return x.sync; });
      var stssList = []; if (!allSync) s.forEach(function (x, i) { if (x.sync) stssList.push(i + 1); });
      var bytes = 0; s.forEach(function (x) { bytes += x.size; });
      var stbl = box("stbl", [
        t.stsd,
        full("stts", 0, 0, [new Uint8Array(be32(stts.length))].concat(stts.map(function (r) { return new Uint8Array(be32(r[0]).concat(be32(r[1]))); }))),
        anyCts ? full("ctts", negCts ? 1 : 0, 0, [new Uint8Array(be32(ctts.length))].concat(ctts.map(function (r) { return new Uint8Array(be32(r[0]).concat(be32(r[1] >>> 0))); }))) : new Uint8Array(0),
        allSync ? new Uint8Array(0) : full("stss", 0, 0, [new Uint8Array(be32(stssList.length))].concat(stssList.map(function (v) { return new Uint8Array(be32(v)); }))),
        full("stsc", 0, 0, [new Uint8Array(be32(1).concat(be32(1), be32(s.length), be32(1)))]),
        full("stsz", 0, 0, [new Uint8Array(be32(0).concat(be32(s.length)))].concat(s.map(function (x) { return new Uint8Array(be32(x.size)); }))),
        full("stco", 0, 0, [new Uint8Array(be32(1).concat(be32(0)))])
      ]);
      var vide = t.handler === "vide";
      var minf = box("minf", [
        vide ? full("vmhd", 0, 1, [new Uint8Array(8)]) : full("smhd", 0, 0, [new Uint8Array(4)]),
        box("dinf", [full("dref", 0, 0, [new Uint8Array(be32(1)), full("url ", 0, 1, [])])]),
        stbl
      ]);
      var mdia = box("mdia", [
        full("mdhd", 0, 0, [new Uint8Array([].concat(be32(0), be32(0), be32(ts), be32(dur), [0x55, 0xc4, 0, 0]))]),
        full("hdlr", 0, 0, [new Uint8Array([].concat(be32(0), str(t.handler), be32(0), be32(0), be32(0), [80, 77, 67, 0]))]),
        minf
      ]);
      var tkhd = full("tkhd", 0, 3, [new Uint8Array([].concat(be32(0), be32(0), be32(n + 1), be32(0), be32(movieTrackDur), be32(0), be32(0), [0, 0, 0, 0], [vide ? 0 : 1, 0, 0, 0], MATRIX, be32(Math.round(t.width * 65536)), be32(Math.round(t.height * 65536))))]);
      // the first frame shown at its composition time (B-frames): an edit list
      var first = s[0].cts;
      var edts = vide && first > 0 ? box("edts", [full("elst", 0, 0, [new Uint8Array([].concat(be32(1), be32(movieTrackDur), be32(first), [0, 1, 0, 0]))])]) : new Uint8Array(0);
      trakBoxes.push({ box: box("trak", [tkhd, edts, mdia]), bytes: bytes });
      mdatParts.push(s.map(function (x) { return x.data; }));
    });
    var ftyp = box("ftyp", [new Uint8Array([].concat(str("isom"), be32(0x200), str("isom"), str("iso2"), str("avc1"), str("mp41")))]);
    var mvhd = full("mvhd", 0, 0, [new Uint8Array([].concat(be32(0), be32(0), be32(MOVIE_TS), be32(movieDur), be32(0x10000), [1, 0], [0, 0], be32(0), be32(0), MATRIX, be32(0), be32(0), be32(0), be32(0), be32(0), be32(0), be32(keep.length + 1)))]);
    var moov = box("moov", [mvhd].concat(trakBoxes.map(function (x) { return x.box; })));
    // the chunk offsets: each track's samples one after the other in mdat
    var mdatBody = 0; trakBoxes.forEach(function (x) { mdatBody += x.bytes; });
    var mdatHead = mdatBody + 8 > 0xffffffff ? 16 : 8;
    var offset = ftyp.length + moov.length + mdatHead;
    var found = 0;
    for (var i = 0; i + 8 <= moov.length; i++) {
      if (moov[i + 4] === 0x73 && moov[i + 5] === 0x74 && moov[i + 6] === 0x63 && moov[i + 7] === 0x6f && u32(moov, i) === 20) { // "stco", 20 bytes
        moov.set(be32(offset), i + 16);
        offset += trakBoxes[found].bytes;
        found++;
      }
    }
    var mdatHeader = mdatHead === 8 ? new Uint8Array(be32(mdatBody + 8).concat(str("mdat"))) : new Uint8Array(be32(1).concat(str("mdat"), be32(Math.floor((mdatBody + 16) / 4294967296)), be32((mdatBody + 16) >>> 0)));
    var parts = [ftyp, moov, mdatHeader];
    mdatParts.forEach(function (list) { list.forEach(function (d) { parts.push(d); }); });
    return concat(parts);
  }

  // The stretch [startSec, endSec] of a file indexed by indexBlob - only its bytes read ->
  // Promise<{ keep, t0, end }> (null: nothing there); only: "vide" - the video alone (🔍 looking)
  function stretch(blob, index, startSec, endSec, only) {
    if (!index.progressive) {
      var r = pick(index.fragments, startSec, endSec);
      if (!r) return Promise.resolve(null);
      return blob.slice(r.from, r.to).arrayBuffer().then(function (x) {
        var k = samplesOf(index.init, new Uint8Array(x), startSec, endSec);
        if (only) k.keep = k.keep.filter(function (e) { return e.track.handler === "vide"; });
        return k;
      });
    }
    var k = choose(index.tracks, startSec, endSec, only), lo = Infinity, hi = 0;
    k.keep.forEach(function (e) { e.samples.forEach(function (s) { lo = Math.min(lo, s.offset); hi = Math.max(hi, s.offset + s.size); }); });
    if (!(hi > lo)) return Promise.resolve(null);
    return blob.slice(lo, hi).arrayBuffer().then(function (x) {
      var b = new Uint8Array(x);
      k.keep = k.keep.map(function (e) {
        return { track: e.track, samples: e.samples.map(function (s) { return { dts: s.dts, duration: s.duration, size: s.size, sync: s.sync, cts: s.cts, data: b.subarray(s.offset - lo, s.offset - lo + s.size) }; }) };
      });
      return k;
    });
  }
  // What a VideoDecoder needs for the video (H.264 - avc1/avc3): { codec, description, codedWidth,
  // codedHeight, timescale } or null
  function videoConfig(index) {
    var tracks = index.tracks || readInit(index.init), v = tracks.filter(function (t) { return t.handler === "vide"; })[0];
    if (!v) return null;
    var st = v.stsd, entry = boxes(st, 16, st.length)[0];
    if (!entry || !/^avc[13]$/.test(entry.type)) return null;
    var avcC = boxes(st, entry.body + 78, entry.end).filter(function (x) { return x.type === "avcC"; })[0];
    var hex = function (n) { return (n < 16 ? "0" : "") + n.toString(16); };
    var cfg = { codec: entry.type + (avcC ? "." + hex(st[avcC.body + 1]) + hex(st[avcC.body + 2]) + hex(st[avcC.body + 3]) : ""), codedWidth: Math.round(v.width), codedHeight: Math.round(v.height), timescale: v.timescale };
    if (avcC && entry.type === "avc1") cfg.description = st.slice(avcC.body, avcC.end);
    return cfg;
  }

  // What an AudioDecoder needs for the sound (AAC - mp4a): { codec, sampleRate, numberOfChannels,
  // description (the AudioSpecificConfig) } or null
  function audioConfig(index) {
    var tracks = index.tracks || readInit(index.init), a = tracks.filter(function (t) { return t.handler === "soun"; })[0];
    if (!a) return null;
    var st = a.stsd, entry = boxes(st, 16, st.length)[0];
    if (!entry || entry.type !== "mp4a") return null;
    var b = entry.body, channels = (st[b + 16] << 8) | st[b + 17], rate = u32(st, b + 24) >>> 16;
    var esds = boxes(st, b + 28, entry.end).filter(function (x) { return x.type === "esds"; })[0];
    if (!esds) return null;
    // (its descriptors: ES 3 > DecoderConfig 4 > DecoderSpecificInfo 5 - the AudioSpecificConfig)
    var o = esds.body + 4, end = esds.end, asc = null;
    while (o < end && !asc) {
      var tag = st[o++], len = 0, c;
      do { c = st[o++]; len = (len << 7) | (c & 0x7f); } while (c & 0x80 && o < end);
      if (tag === 3) { var fl = st[o + 2]; o += 3 + (fl & 0x80 ? 2 : 0) + (fl & 0x40 ? 1 + st[o + 3] : 0) + (fl & 0x20 ? 2 : 0); }
      else if (tag === 4) o += 13;
      else if (tag === 5) asc = st.slice(o, o + len);
      else o += len;
    }
    if (!asc || !asc.length) return null;
    return { codec: "mp4a.40." + (asc[0] >> 3), sampleRate: rate, numberOfChannels: channels || 2, description: asc };
  }

  // ---- an MP4 written as it's made (🎞 One video on the website - js/reel-worker.js): ftyp and the
  // mdat's head first, each sample appended as it comes (whatever track), the index (moov) last, the
  // mdat's size put in at the end - an ordinary MP4, its index at the end ----
  //   var w = new Mp4Clip.Writer(); out(w.head())
  //   var v = w.track({ handler: "vide", timescale, width, height, stsd: Mp4Clip.stsdAvc(w, h, avcC) })
  //   out(bytes) with w.sample(v, bytes.length, duration, sync)  ...  var end = w.tail()
  //   out(end.moov); then end.size (8 bytes) at end.sizeAt
  function Writer() { this.tracks = []; this.pos = 0; this.mdatAt = 0; }
  Writer.prototype.head = function () {
    var ftyp = box("ftyp", [new Uint8Array([].concat(str("isom"), be32(0x200), str("isom"), str("iso2"), str("avc1"), str("mp41")))]);
    this.mdatAt = ftyp.length;
    var mdat = new Uint8Array([].concat(be32(1), str("mdat"), be32(0), be32(0)));
    this.pos = ftyp.length + mdat.length;
    return concat([ftyp, mdat]);
  };
  Writer.prototype.track = function (t) { t.samples = []; this.tracks.push(t); return t; };
  Writer.prototype.sample = function (t, size, duration, sync) {
    t.samples.push({ offset: this.pos, size: size, duration: duration, sync: sync !== false });
    this.pos += size;
  };
  Writer.prototype.tail = function () {
    var MOVIE_TS = 1000, movieDur = 0, traks = [];
    this.tracks.forEach(function (t, n) {
      var s = t.samples, dur = 0;
      if (!s.length) return;
      s.forEach(function (x) { dur += x.duration; });
      var mdur = Math.round(dur / t.timescale * MOVIE_TS);
      movieDur = Math.max(movieDur, mdur);
      var stts = [], last = null;
      s.forEach(function (x) { if (last && last[1] === x.duration) last[0]++; else { last = [1, x.duration]; stts.push(last); } });
      var allSync = s.every(function (x) { return x.sync; }), stss = [];
      if (!allSync) s.forEach(function (x, i) { if (x.sync) stss.push(i + 1); });
      var off = [];
      s.forEach(function (x) { off = off.concat(be32(Math.floor(x.offset / 4294967296)), be32(x.offset >>> 0)); });
      var stbl = box("stbl", [
        t.stsd,
        full("stts", 0, 0, [new Uint8Array(be32(stts.length))].concat(stts.map(function (r) { return new Uint8Array(be32(r[0]).concat(be32(r[1]))); }))),
        allSync ? new Uint8Array(0) : full("stss", 0, 0, [new Uint8Array(be32(stss.length))].concat(stss.map(function (v) { return new Uint8Array(be32(v)); }))),
        // (a chunk per sample: each one's place on its own)
        full("stsc", 0, 0, [new Uint8Array(be32(1).concat(be32(1), be32(1), be32(1)))]),
        full("stsz", 0, 0, [new Uint8Array(be32(0).concat(be32(s.length)))].concat(s.map(function (x) { return new Uint8Array(be32(x.size)); }))),
        full("co64", 0, 0, [new Uint8Array(be32(s.length)), new Uint8Array(off)])
      ]);
      var vide = t.handler === "vide";
      var minf = box("minf", [vide ? full("vmhd", 0, 1, [new Uint8Array(8)]) : full("smhd", 0, 0, [new Uint8Array(4)]), box("dinf", [full("dref", 0, 0, [new Uint8Array(be32(1)), full("url ", 0, 1, [])])]), stbl]);
      var mdia = box("mdia", [
        full("mdhd", 0, 0, [new Uint8Array([].concat(be32(0), be32(0), be32(t.timescale), be32(dur), [0x55, 0xc4, 0, 0]))]),
        full("hdlr", 0, 0, [new Uint8Array([].concat(be32(0), str(t.handler), be32(0), be32(0), be32(0), [80, 77, 67, 0]))]),
        minf
      ]);
      var tkhd = full("tkhd", 0, 3, [new Uint8Array([].concat(be32(0), be32(0), be32(n + 1), be32(0), be32(mdur), be32(0), be32(0), [0, 0, 0, 0], [vide ? 0 : 1, 0, 0, 0], MATRIX, be32(Math.round((t.width || 0) * 65536)), be32(Math.round((t.height || 0) * 65536))))]);
      traks.push(box("trak", [tkhd, mdia]));
    });
    var mvhd = full("mvhd", 0, 0, [new Uint8Array([].concat(be32(0), be32(0), be32(MOVIE_TS), be32(movieDur), be32(0x10000), [1, 0], [0, 0], be32(0), be32(0), MATRIX, be32(0), be32(0), be32(0), be32(0), be32(0), be32(0), be32(this.tracks.length + 1)))]);
    var size = this.pos - this.mdatAt;
    return { moov: box("moov", [mvhd].concat(traks)), sizeAt: this.mdatAt + 8, size: new Uint8Array(be32(Math.floor(size / 4294967296)).concat(be32(size >>> 0))) };
  };
  // (the sample descriptions: H.264 with its avcC - the encoder's description; AAC with its
  // AudioSpecificConfig, in an esds)
  function stsdAvc(w, h, avcC) {
    var entry = box("avc1", [new Uint8Array([].concat([0, 0, 0, 0, 0, 0], [0, 1], [0, 0, 0, 0], be32(0), be32(0), be32(0), [(w >> 8) & 255, w & 255, (h >> 8) & 255, h & 255], be32(0x480000), be32(0x480000), be32(0), [0, 1], new Array(32).fill(0), [0, 0x18], [0xff, 0xff])), box("avcC", [new Uint8Array(avcC)])]);
    return full("stsd", 0, 0, [new Uint8Array(be32(1)), entry]);
  }
  function stsdAac(rate, channels, asc) {
    asc = new Uint8Array(asc);
    var dsi = [5, asc.length].concat(Array.prototype.slice.call(asc));
    var dcd = [4, 13 + dsi.length, 0x40, 0x15, 0, 0, 0].concat(be32(128000), be32(128000), dsi);
    var es = [3, 3 + dcd.length + 3, 0, 1, 0].concat(dcd, [6, 1, 2]);
    var entry = box("mp4a", [new Uint8Array([].concat([0, 0, 0, 0, 0, 0], [0, 1], be32(0), be32(0), [0, channels], [0, 16], [0, 0], [0, 0], be32((rate << 16) >>> 0))), full("esds", 0, 0, [new Uint8Array(es)])]);
    return full("stsd", 0, 0, [new Uint8Array(be32(1)), entry]);
  }

  var api = { Indexer: Indexer, pick: pick, cut: cut, join: join, write: write, indexBlob: indexBlob, stretch: stretch, videoConfig: videoConfig, audioConfig: audioConfig, Writer: Writer, stsdAvc: stsdAvc, stsdAac: stsdAac, readInit: readInit };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Mp4Clip = api;
})(typeof window !== "undefined" ? window : this);
