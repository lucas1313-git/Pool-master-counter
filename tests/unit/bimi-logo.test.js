// 🐓 The logo mail apps show beside the app's emails in the inbox list (icons/bimi-logo.svg - 2026-12-16, the owner: "I
// need it in the list of emails on the left like a marketing logo"): BIMI takes an SVG of the "Tiny PS" profile only -
// square, with a title, nothing scripted, nothing loaded from elsewhere, small. docs/email-logo.md says where it goes.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "..", "icons", "bimi-logo.svg");
const svg = fs.readFileSync(file, "utf8");

test("the BIMI logo is an SVG Tiny PS file", () => {
  const root = /<svg\b[^>]*>/.exec(svg)[0];
  assert.match(root, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(root, /version="1\.2"/);
  assert.match(root, /baseProfile="tiny-ps"/);
  assert.doesNotMatch(root, /\s(x|y|width|height)="/, "no x, y, width or height on the root");
  assert.match(svg, /<title>[^<]+<\/title>/);
});

test("...square, small, and with nothing a mail provider refuses", () => {
  const box = /viewBox="([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg).slice(1).map(Number);
  assert.equal(box[2], box[3], "a square");
  assert.ok(fs.statSync(file).size < 32 * 1024, "under 32 KB");
  for (const no of [/<script/i, /<image\b/i, /<foreignObject/i, /<style/i, /\sstyle=/i, /<animate/i, /<a\b/i, /href=/i, /https?:\/\/(?!www\.w3\.org\/2000\/svg)/i, /<text\b/i, /\son[a-z]+=/i]) {
    assert.doesNotMatch(svg, no);
  }
});

test("...the same rooster as the app's own logo (index.html)", () => {
  const page = fs.readFileSync(path.join(__dirname, "..", "..", "index.html"), "utf8");
  const shapes = [...page.matchAll(/<path class="logo-[a-z0-9 -]+" d="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(shapes.length >= 7);
  shapes.forEach((d) => assert.ok(svg.includes('d="' + d + '"'), "missing " + d));
});
