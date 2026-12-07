// Builds the public, minified copy of the web app from the source repo.
// usage: node build-public.js <repo root> <out dir> [--website]
// - JS (app, camera client, camera page, osnet loader, inline <script>s) and
//   CSS (stylesheet, inline <style>s) minified with esbuild; no source maps.
// - HTML comments and indentation dropped (not inside <pre>/<textarea>).
// - Language/data JSON compacted.
// - Vendor files (TensorFlow.js, pose detection, models) copied as they are.
// - Source-only things (server, installer, iOS, tooling, READMEs) left out.
const fs = require("fs");
const path = require("path");

const repo = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
const esbuild = require(path.join(repo, "installer/node_modules/esbuild"));

// 👤 the account pages (js/account-client.js; the backend in accounts/ answers /api/account/* on the
// same site) - on the website since 2026-12-06, the backend deployed (accounts/wrangler.jsonc); with them
// 👥 manage.html (my shared sessions) and 🛡 admin.html (the site manager's), js/spaces-client.js - the same
// headers (never framed, the Referer only the bare site)
const ACCOUNTS_LIVE = true;
const ACCOUNT_PAGES = ["signup.html", "signin.html", "forgot-password.html", "reset-password.html", "verify-email.html", "account.html",
  "manage.html", "admin.html"];
const ROOT_FILES = ["index.html", "camera.html", "record.html", "cues.html", "overlay.html", "follow.html", "manifest.json", "sw.js",
  "about.html", "about.fr.html", "about.es.html", "about.tl.html", "about.zh-yue.html",
  // for search engines on poolmastercounter.com (the Mac app's own file lists don't need them)
  "robots.txt", "sitemap.xml"].concat(ACCOUNTS_LIVE ? ACCOUNT_PAGES : []);
// 🏠 poolmastercounter.com (--website: the Cloudflare build, wrangler.jsonc): its home page is a welcome page
// (welcome.html) and the scoreboard is at /play (2026-12-06, the owner: "move the play in
// https://poolmastercounter.com/play ... i will have a welcome page at https://poolmastercounter.com/") - the
// links back to the scoreboard go there, the service worker keeps that page, an installed app opens there;
// the Mac app's builds keep the scoreboard as index.html
const WEBSITE = process.argv.indexOf("--website") !== -1;
const AS = WEBSITE ? { "index.html": "play.html", "welcome.html": "index.html" } : {};
if (WEBSITE) ROOT_FILES.push("welcome.html");
function swap(code, from, to, label) {
  if (code.indexOf(from) === -1) throw new Error(label + ": " + JSON.stringify(from) + " not found");
  return code.split(from).join(to);
}
function forWebsite(rel, code) {
  if (rel === "sw.js") return swap(code, 'var PAGE = "index.html";', 'var PAGE = "play";', rel);
  if (rel === "manifest.json") {
    // (the app's id kept as it was - index.html - so an app added before the move still takes this manifest)
    const m = JSON.parse(code);
    m.id = "/index.html";
    m.start_url = "play";
    return JSON.stringify(m, null, 2) + "\n";
  }
  // (rack-em/'s own index.html is its story page, not the scoreboard)
  if (path.extname(rel) === ".html" && rel !== "welcome.html" && rel.indexOf("rack-em/") !== 0) return code.split('href="index.html"').join('href="play"');
  return code;
}
const DIRS = ["css", "js", "languages", "icons", "camera", "data", "settings", "rules", "docs/screenshots",
  // 🎱 the marketing pages, at poolmastercounter.com/rack-em/ (2026-12-07, the owner: "publish these pages in the main repository, under a folder"; then "rename the url ... use a more fun name for the link")
  "rack-em"];
// source-only files inside the copied folders
// (js/lib/rating.d.ts: the rating rules' types, for the accounts server's TypeScript only)
const SKIP = [/(^|\/)README\.md$/, /^camera\/models\/(osnet|dinov2|depth|segment)\/convert\.py$/, /(^|\/)\.DS_Store$/, /\.d\.ts$/];
// a paid build (PMC_PAID_BUILD=1) leaves OSNet out: its weights' training data (Market-1501) is
// research / non-commercial only - see camera/models/osnet/README.md
if (process.env.PMC_PAID_BUILD === "1") SKIP.push(/^camera\/models\/osnet\//, /^camera\/osnet\.js$/);
const KEEP = [/^camera\/models\/(osnet|dinov2|depth)\/README\.md$/]; // model licence notes
const VENDOR = [/^camera\/tfjs\.js$/, /^camera\/pose-detection\.js$/, /^camera\/models\//, /^js\/vendor\//];

function minJs(code, label) {
  // no "format": esbuild then keeps top-level names (other scripts and
  // inline handlers use them) and renames everything inside functions
  return esbuild.transformSync(code, { loader: "js", minify: true, legalComments: "inline", sourcefile: label }).code;
}
function minCss(code, label) {
  return esbuild.transformSync(code, { loader: "css", minify: true, sourcefile: label }).code;
}
function minHtml(html, label) {
  const parts = [];
  // keep script/style/pre/textarea bodies out of the text clean-up
  const re = /<(script|style|pre|textarea)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let last = 0, m, n = 0;
  while ((m = re.exec(html))) {
    parts.push({ text: html.slice(last, m.index) });
    const tag = m[1].toLowerCase(), attrs = m[2], body = m[3];
    let newBody = body;
    if (tag === "script" && body.trim() && !/\btype\s*=\s*["']?(?!text\/javascript|module)/i.test(attrs)) {
      newBody = minJs(body, label + "#script" + (++n)).trim();
    } else if (tag === "style" && body.trim()) {
      newBody = minCss(body, label + "#style" + (++n)).trim();
    }
    parts.push({ raw: "<" + m[1] + attrs + ">" + newBody + "</" + m[1] + ">" });
    last = re.lastIndex;
  }
  parts.push({ text: html.slice(last) });
  return parts.map((p) => p.raw !== undefined ? p.raw
    : p.text.replace(/<!--(?!\[if)[\s\S]*?-->/g, "").replace(/\n[ \t]+/g, "\n").replace(/\n{2,}/g, "\n")).join("");
}

function listFiles(rel) {
  const abs = path.join(repo, rel);
  if (fs.statSync(abs).isFile()) return [rel];
  return fs.readdirSync(abs).flatMap((name) => listFiles(rel + "/" + name));
}

fs.rmSync(out, { recursive: true, force: true });
const files = ROOT_FILES.concat(DIRS.flatMap(listFiles))
  .filter((f) => KEEP.some((r) => r.test(f)) || !SKIP.some((r) => r.test(f)));
let before = 0, after = 0;
for (const rel of files) {
  const src = path.join(repo, rel), dst = path.join(out, AS[rel] || rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const ext = path.extname(rel);
  if (VENDOR.some((r) => r.test(rel)) || ![".js", ".css", ".html", ".json"].includes(ext)) {
    fs.copyFileSync(src, dst);
    continue;
  }
  let code = fs.readFileSync(src, "utf8");
  if (WEBSITE) code = forWebsite(rel, code);
  let min;
  if (ext === ".js") min = minJs(code, rel);
  else if (ext === ".css") min = minCss(code, rel);
  else if (ext === ".html") min = minHtml(code, rel);
  else min = rel === "manifest.json" ? code : JSON.stringify(JSON.parse(code));
  fs.writeFileSync(dst, min);
  before += Buffer.byteLength(code); after += Buffer.byteLength(min);
}
// Cloudflare Pages takes no file over 25 MiB (2026-12-05, poolmastercounter.com): one that big is split
// into name.part1, name.part2... of 24 MiB - only those its loader puts back together (SPLIT_OK); any other
// stops the build
const PART = 24 * 1024 * 1024, SPLIT_OK = ["camera/models/depth/depth.bin"];
for (const rel of files) {
  const dst = path.join(out, AS[rel] || rel);
  if (!fs.existsSync(dst) || fs.statSync(dst).size <= PART) continue;
  if (SPLIT_OK.indexOf(rel) === -1) throw new Error(rel + " is over 24 MiB and nothing puts it back together from parts");
  const buf = fs.readFileSync(dst);
  for (let i = 0; i * PART < buf.length; i++) fs.writeFileSync(dst + ".part" + (i + 1), buf.subarray(i * PART, (i + 1) * PART));
  fs.rmSync(dst);
  console.log("split " + rel + " (" + (buf.length / 1024 / 1024).toFixed(1) + " MiB) into " + Math.ceil(buf.length / PART) + " parts");
}
// a missing file answers 404 (Cloudflare Pages, without a 404.html, answers every unknown address with the
// app's page and 200 - a part asked for past the last, depth.bin.part3, would come back as HTML)
fs.writeFileSync(path.join(out, "404.html"), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found</title><body style="background:#1a0a0a;color:#f6efe9;font:18px system-ui;text-align:center;padding:60px 16px"><p>Not found.</p><p><a href="/" style="color:#e8b923">🎱 Pool Master Counter</a></p>');
// GitHub Pages: serve files as they are (no Jekyll processing)
fs.writeFileSync(path.join(out, ".nojekyll"), "");
// Response headers on poolmastercounter.com (Cloudflare reads _headers; it isn't served): the whole
// site HTTPS-only and its files taken as the type they're sent as; the 👤 account pages never framed by
// another site, and their Referer only ever the bare site (a reset or confirm code in the address never
// leaves it - not "no-referrer": the pages' sign-in requests need their Origin) - the security review,
// 2026-12-06
const accountPaths = ACCOUNT_PAGES.map((f) => f.replace(/\.html$/, "")).reduce((list, p) => list.concat(["/" + p, "/" + p + ".html"]), []);
// ...and the scoreboard and its camera page framed by nothing but the site itself (the scoreboard frames
// camera.html; a ☁️ Use on this device or ⚠️ Reset everything clicked through another site's page drawn over
// it - the client-side security review, 2026-12-06)
const appPaths = (WEBSITE ? ["/play", "/play.html"] : []).concat(["/index.html", "/camera", "/camera.html"]);
fs.writeFileSync(path.join(out, "_headers"), ["/*", "  Strict-Transport-Security: max-age=31536000", "  X-Content-Type-Options: nosniff", ""].concat(
  accountPaths.reduce((lines, p) => lines.concat([p, "  X-Frame-Options: DENY", "  Content-Security-Policy: frame-ancestors 'none'", "  Referrer-Policy: strict-origin", ""]), []),
  appPaths.reduce((lines, p) => lines.concat([p, "  X-Frame-Options: SAMEORIGIN", "  Content-Security-Policy: frame-ancestors 'self'", ""]), [])).join("\n"));
// (the sign-in page's address before 2026-12-06)
// (the marketing pages' first address, before the owner asked for "a more fun name": every page of it forwards to rack-em/)
if (WEBSITE) fs.writeFileSync(path.join(out, "_redirects"), ["/login /signin 301", "/login.html /signin 301", "/marketing /rack-em/ 301", "/marketing/* /rack-em/:splat 301", ""].join("\n"));
console.log("public build: " + (WEBSITE ? "website, " : "") + files.length + " files, code " + (before / 1024 / 1024).toFixed(2) + " MB -> " + (after / 1024 / 1024).toFixed(2) + " MB, in " + out);
