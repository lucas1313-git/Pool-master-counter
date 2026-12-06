// The made-up recordings 🔍 is tried on - tests/test_shot_scan.js (the Mac's ffmpeg look) and
// tests/probe_shot_scan_web.js (the website's, in the browser): make(file, cue, hand, movflags),
// makeFar(file, movflags) - movflags: how ffmpeg lays the MP4 out ("+faststart" the Mac's parts,
// "frag_keyframe+empty_moov+default_base_moof" a browser's MediaRecorder; none: the index at the end)
"use strict";
const fs = require("fs");
const cp = require("child_process");
const FF = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"].find((f) => fs.existsSync(f));
const mov = (flags) => flags ? ["-movflags", flags] : [];
// the table: 800 x 400 on a 1280 x 720 floor; pockets 36 px dark squares at its corners and the
// middles of its long sides; the white ball 22 px, rolling to the top left corner from 4 s to 5 s
const table = (cue, secs) => {
  const pockets = [[222, 102], [622, 102], [1022, 102], [222, 482], [622, 482], [1022, 482]].map(([x, y]) => "drawbox=x=" + x + ":y=" + y + ":w=36:h=36:color=0x101010:t=fill").join(",");
  return "color=c=0x6b4a2f:s=1280x720:d=" + (secs || 8) + ":r=30,drawbox=x=240:y=120:w=800:h=400:color=0x2fa05a:t=fill," + pockets +
    ",drawbox=x=830:y=400:w=22:h=22:color=0xf0d020:t=fill" + (cue ? ",drawbox=x=330:y=318:w=300:h=5:color=0xd8c08a:t=fill:enable='between(t,2,3.9)'" : "") + "[bg]";
};
const make = (file, cue, hand, movflags) => {
  const x = "if(lt(t,4),629,629-(t-4)*385)", y = "if(lt(t,4),309,309-(t-4)*185)";
  const graph = table(cue) + ";color=c=0xf4f4f4:s=22x22:d=8:r=30[ball];[bg][ball]overlay=x='" + x + "':y='" + y + "':enable='lt(t,5)'" +
    // (a hand on it, a forearm with it, carrying it in - and staying a moment)
    (hand ? "[on];color=c=0xc89070:s=150x70:d=8:r=30[hand];[on][hand]overlay=x='" + x.replace(/t,5/g, "t,5") + "+4':y='" + y + "-20':enable='between(t,3.5,5.6)'" : "") + "," +
    // (🎥 the recording zooming in a little from 6 s)
    "scale=w='1280*if(gte(t,6),1.12,1)':h=-2:eval=frame,crop=1280:720,setsar=1[v]";
  cp.execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-y", "-filter_complex", graph, "-map", "[v]", "-t", "8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "30"].concat(mov(movflags), [file]));
};
// 🎱 (2026-12-05, the user: "in the last video, the last shot got cut, again") 10 s: the white ball
// rolling into the bottom left pocket from 1.5 s (in at 2.5 s) - then, no cue, no ball in, a small red
// ball at the far end (the top) rolling from 5 s to 7 s - the other player's shot
const makeFar = (file, movflags) => {
  const graph = table(false, 10) + ";color=c=0xf4f4f4:s=22x22:d=10:r=30[ball];color=c=0xc02020:s=12x12:d=10:r=30[far];" +
    "[bg][ball]overlay=x='if(lt(t,1.5),600,600-(t-1.5)*371)':y='if(lt(t,1.5),380,380+(t-1.5)*109)':enable='lt(t,2.5)'[b1];" +
    "[b1][far]overlay=x='if(lt(t,5),330,if(lt(t,7),330+(t-5)*130,590))':y=162,setsar=1[v]";
  cp.execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-y", "-filter_complex", graph, "-map", "[v]", "-t", "10", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "30"].concat(mov(movflags), [file]));
};
const T0 = Date.parse("2026-11-28T15:00:00");
module.exports = { FF, table, make, makeFar, T0 };
