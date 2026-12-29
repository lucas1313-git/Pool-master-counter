// 🎭 Made-up names for Google Analytics (js/lib/fake-names.js - 2026-12-28, the owner: "could you please use fake names
// for the players, the fake names should be representing the country where they are from"):
// - every country's lists whole: 10 men's and 10 women's first names, 20 family names (and their 20 feminine forms
//   where the language has them), none twice;
// - the country: the time zone first - Canada, Belgium and Switzerland by the language - the app in Tagalog or
//   Cantonese wins, then the language's region, then the language, then the United States';
// - a name: from its country's lists, the family name first where the country says it so, a woman's family name in
//   its feminine form; never a word of a name known, never one given already, nothing when every name is a player's.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../../js/lib/fake-names.js");

const list = (s) => (s ? s.split("|") : []);
// (a fixed sequence instead of chance: the same names each run)
function seq(seed) { let x = seed >>> 0; return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; }; }
const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

test("every country's lists whole, none twice", () => {
  const keys = Object.keys(F.POOLS);
  assert.ok(keys.length >= 50, keys.length + " countries");
  keys.forEach((k) => {
    const P = F.POOLS[k], m = list(P.m), f = list(P.f), last = list(P.last), lastF = list(P.lastF);
    assert.equal(m.length, 10, k + " men's");
    assert.equal(f.length, 10, k + " women's");
    assert.equal(last.length, 20, k + " family names");
    if (P.lastF) assert.equal(lastF.length, 20, k + " feminine forms");
    assert.equal(new Set(m.concat(f)).size, 20, k + " a first name twice");
    assert.equal(new Set(last).size, 20, k + " a family name twice");
    m.concat(f, last, lastF).forEach((n) => assert.match(n, /^[^\d|,]{2,24}$/u, k + ": " + n));
  });
});

test("the country: the time zone, Canada / Belgium / Switzerland by the language", () => {
  const c = (timeZone, languages, appLanguage) => F.countryOf({ timeZone, languages, appLanguage });
  assert.equal(c("Europe/Rome", ["en-US"]), "it");
  assert.equal(c("America/Toronto", ["en-CA"]), "ca_en");
  assert.equal(c("America/Toronto", ["fr-CA"]), "ca_fr");
  assert.equal(c("America/Toronto", ["en-US"], "french"), "ca_fr", "the app in French in Montréal: Québec's names");
  assert.equal(c("America/Vancouver", ["en-US"], "english"), "ca_en");
  assert.equal(c("Europe/Brussels", ["fr-BE"]), "be_fr");
  assert.equal(c("Europe/Brussels", ["nl-BE"]), "be_nl");
  assert.equal(c("Europe/Zurich", ["de-CH"]), "ch");
  assert.equal(c("Europe/Zurich", ["fr-CH"]), "fr");
  assert.equal(c("Europe/Zurich", ["it-CH"]), "it");
  assert.equal(c("America/Indiana/Indianapolis", ["en-US"]), "us");
  assert.equal(c("America/Argentina/Cordoba", ["es-AR"]), "ar");
  assert.equal(c("Australia/Sydney", ["en-AU"]), "au");
  assert.equal(c("America/Lima", ["es-PE"]), "latam");
  assert.equal(c("Asia/Taipei", ["zh-TW"]), "tw");
  assert.equal(c("Asia/Hong_Kong", ["en-HK"]), "hk");
  assert.equal(c("Asia/Dubai", ["en-US"]), "gulf");
  assert.equal(c("Europe/London", ["en-US"]), "gb", "the clock says where the table is, not the browser's English");
});

test("the app in Tagalog or Cantonese: the players' own names, wherever the device is", () => {
  assert.equal(F.countryOf({ timeZone: "Asia/Dubai", languages: ["en-US"], appLanguage: "tagalog" }), "ph");
  assert.equal(F.countryOf({ timeZone: "America/Vancouver", languages: ["en-CA"], appLanguage: "cantonese" }), "hk");
});

test("no time zone known: the language's region, then the language, then the United States'", () => {
  const c = (languages) => F.countryOf({ timeZone: "", languages, appLanguage: "" });
  assert.equal(c(["pt-BR"]), "br");
  assert.equal(c(["zh-Hant-TW"]), "tw", "the region after the script");
  assert.equal(c(["fr-CA"]), "ca_fr");
  assert.equal(c(["de"]), "de");
  assert.equal(c(["xx", "ja"]), "jp", "the next language when one says nothing");
  assert.equal(c([]), "us");
  assert.equal(F.countryOf({ timeZone: "Etc/UTC", languages: ["en"], appLanguage: "" }), "us");
});

test("a name from its country's lists, in its country's order, a woman's family name feminine", () => {
  const rnd = seq(7);
  for (let i = 0; i < 300; i++) {
    const n = F.pick({ pool: "it", rnd });
    const [first, last] = [n.split(" ")[0], n.split(" ").slice(1).join(" ")];
    assert.ok(list(F.POOLS.it.m).concat(list(F.POOLS.it.f)).includes(first) && list(F.POOLS.it.last).includes(last), n);
  }
  // (Korea: the family name first)
  for (let i = 0; i < 100; i++) {
    const n = F.pick({ pool: "kr", rnd });
    assert.ok(list(F.POOLS.kr.last).includes(n.split(" ")[0]), n);
  }
  // (Greece: Maria Papadopoulou, Giorgos Papadopoulos - never Maria Papadopoulos)
  const women = new Set(list(F.POOLS.gr.f)), menLast = new Set(list(F.POOLS.gr.last)), womenLast = new Set(list(F.POOLS.gr.lastF));
  for (let i = 0; i < 300; i++) {
    const n = F.pick({ pool: "gr", rnd }), [first, last] = n.split(" ");
    assert.ok(women.has(first) ? womenLast.has(last) : menLast.has(last), n);
  }
});

test("never a word of a name known, never one given already, never first name = family name", () => {
  const rnd = seq(42);
  const known = ["Marco", "Giulia Rossi", "Luca de Luca", "Andréa Bianchi"];
  const avoidWords = new Set(["marco", "giulia", "rossi", "luca", "de", "andrea", "bianchi"]);
  const given = [];
  for (let i = 0; i < 250; i++) {
    const n = F.pick({ pool: "it", taken: given, avoid: known, rnd });
    assert.ok(n, "a name each time");
    fold(n).split(/[\s\-']+/).forEach((w) => assert.ok(!avoidWords.has(w), n + " has " + w));
    assert.ok(!given.includes(n), n + " twice");
    given.push(n);
  }
  assert.equal(F.clashes("Kevin Moore", ["kevin"]), true);
  assert.equal(F.clashes("Étienne Côté", ["etienne"]), true, "accents and case don't matter");
  assert.equal(F.clashes("Kevin Moore", ["Kevina"]), false, "whole words only");
});

test("every name given: the first allowed with a number; every name a player's: another country's", () => {
  const rnd = seq(3);
  const P = F.POOLS.sg, every = [];
  ["m", "f"].forEach((g) => list(P[g]).forEach((first) => list(P.last).forEach((last) => every.push(last + " " + first))));
  const n = F.pick({ pool: "sg", taken: every, rnd });
  assert.match(n, / \d+$/, n);
  // (a device whose players have every family name of Singapore's lists)
  const m = F.pick({ pool: "sg", avoid: list(P.last), rnd });
  assert.ok(m && list(F.POOLS.us.last).includes(m.split(" ").slice(1).join(" ")), m);
});
