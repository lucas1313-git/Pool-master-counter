// The link-preview picture (icons/social-card.jpg, 1200x630 - index.html's og:image, the about
// pages'): card.html, next to this script, rendered in Chrome, then made a JPEG (the PNG is too big
// for some preview tools). Made by the SEO agent on 2026-12-06.
// usage: node tests/social-card/render-card.js icons/icon-512.png /tmp/card.png
//        sips -s format jpeg -s formatOptions 88 /tmp/card.png --out icons/social-card.jpg
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const path = require("path");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";

(async () => {
  const icon = path.resolve(process.argv[2]), out = path.resolve(process.argv[3]);
  const iconData = "data:image/png;base64," + fs.readFileSync(icon).toString("base64");
  const html = fs.readFileSync(path.join(__dirname, "card.html"), "utf8").replace("ICON_URL", iconData);
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new" });
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, clip: { x: 0, y: 0, width: 1200, height: 630 } });
  await browser.close();
  console.log("wrote " + out);
})().catch((e) => { console.error(e); process.exit(1); });
