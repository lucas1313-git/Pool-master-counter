// Look-alike and near player names (js/lib/name-lookalikes.js - 2026-12-09, the signed-in night test: "Zое", a Cyrillic
// о and е, next to "Zoe"; "BigEd" next to "Big Ed"). The server's own tests: accounts/test/name-lookalikes.test.ts.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/lib/name-lookalikes.js");
// (the look-alike letters spelled out: they look exactly like Latin ones)
const cp = (...codes) => String.fromCodePoint(...codes);
const ZOE_CYRILLIC = "Z" + cp(0x43e, 0x435);
const ZOE_GREEK = cp(0x396, 0x39f, 0x395);

test("a skeleton folds the look-alikes into Latin, lower case", () => {
  assert.equal(L.skeleton(ZOE_CYRILLIC), "zoe");
  assert.equal(L.skeleton(ZOE_GREEK), "zoe");
  assert.equal(L.skeleton("Zoe"), "zoe");
});
test("a skeleton makes full-width and mathematical letters plain, and drops invisible marks", () => {
  assert.equal(L.skeleton(cp(0xff3a, 0xff4f, 0xff45)), "zoe");
  assert.equal(L.skeleton(cp(0x1d419, 0x1d428, 0x1d41e)), "zoe");
  assert.equal(L.skeleton("Z" + cp(0x200b) + "o" + cp(0xad) + "e"), "zoe");
  assert.equal(L.skeleton("  Big   Ed "), "big ed");
});
test("a word mixing Latin with Cyrillic or Greek letters is found; one alphabet a word is fine", () => {
  assert.equal(L.mixedScriptWord(ZOE_CYRILLIC), ZOE_CYRILLIC);
  assert.equal(L.mixedScriptWord("Jean-" + ZOE_CYRILLIC), ZOE_CYRILLIC);
  assert.equal(L.mixedScriptWord(cp(0x394) + "ave"), cp(0x394) + "ave");
  for (const ok of ["Zoe", "José Núñez", "O'Neil", "Big Ed 2", cp(0x41e, 0x43b, 0x435, 0x433) + " Smith", ZOE_GREEK]) assert.equal(L.mixedScriptWord(ok), null, ok);
});
test("look-alikes: the same skeleton, not the same name", () => {
  assert.equal(L.looksAlike(ZOE_CYRILLIC, "Zoe"), true);
  assert.equal(L.looksAlike(ZOE_GREEK, "zoe"), true);
  assert.equal(L.looksAlike("ZOE", "Zoe"), false);
  assert.equal(L.lookalikeOf(ZOE_CYRILLIC, ["Bob", "Zoe"]), "Zoe");
  assert.equal(L.lookalikeOf("Zoe", ["Zoe", "Bob"]), null);
});
test("near: case, spaces, hyphens, apostrophes, dots and accents aside - a letter more is someone else", () => {
  assert.equal(L.isNear("BigEd", "Big Ed"), true);
  assert.equal(L.isNear("Marc Andre", "Marc-André"), true);
  assert.equal(L.isNear("Oneil", "O’Neil"), true);
  assert.equal(L.isNear("J.P.", "JP"), true);
  assert.equal(L.isNear("Zoë", "Zoe"), true);
  assert.equal(L.isNear(ZOE_CYRILLIC, "Zoe"), true);
  assert.equal(L.isNear("Ana", "Anna"), false);
  assert.equal(L.isNear("Bob", "BOB"), false);
  assert.equal(L.nearest("biged", ["Bob", "Big Ed", "Big Eddie"]), "Big Ed");
  assert.equal(L.nearest("Cy", ["Bob"]), null);
});
test("nameKey folds names as js/lib/rating.js does", () => {
  const R = require("../../js/lib/rating.js");
  for (const n of ["Bob", "  jo   BOB ", "Jose" + cp(0x301), ZOE_CYRILLIC]) assert.equal(L.nameKey(n), R.nameKey(n), n);
});
