// 📒 The game's players and the device's address book (js/lib/address-book.js): the number a text goes to - without
// this device's own country code, so Messages ties it to the address book's entry (2026-12-15: "the system adds the
// country code to the phone numbers, this breaks the connection with my address book") - and the players matched to
// the address book's names ("match the names in my address book with the names I have in the game").
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../../js/lib/address-book.js");

test("home: the region of the device's languages, else its time zone, else the app's language", () => {
  assert.equal(A.homeCode(["fr-CA", "en"], "America/Toronto", "french"), "1");
  assert.equal(A.homeCode(["en-US"], "", "english"), "1");
  assert.equal(A.homeCode(["fr-FR"], "", "french"), "33");
  assert.equal(A.homeCode(["zh-Hant-HK"], "", "cantonese"), "852");
  assert.equal(A.homeCode(["en-PH"], "", "english"), "63");
  assert.equal(A.homeCode(["fr"], "America/Toronto", "french"), "1", "a French iPad in Montreal with no region: the time zone");
  assert.equal(A.homeCode(["en"], "Asia/Manila", "english"), "63");
  assert.equal(A.homeCode(["fr"], "", "french"), "33", "nothing else known: the app's language");
  assert.equal(A.homeCode([], "", "klingon"), "");
});

test("a number of home goes without its country code - the way it's dialled there", () => {
  assert.equal(A.forTexting("+1 (514) 555-1234", "1"), "5145551234");
  assert.equal(A.forTexting("+15145551234", "1"), "5145551234");
  assert.equal(A.forTexting("1 (514) 555-1234", "1"), "5145551234", "North America's 1 typed with no +");
  assert.equal(A.forTexting("(514) 555-1234", "1"), "5145551234");
  assert.equal(A.forTexting("+33 6 12 34 56 78", "33"), "0612345678", "France: the 0 back in front");
  assert.equal(A.forTexting("+33 (0)6 12 34 56 78", "33"), "0612345678");
  assert.equal(A.forTexting("0033 6 12 34 56 78", "33"), "0612345678");
  assert.equal(A.forTexting("06 12 34 56 78", "33"), "0612345678");
  assert.equal(A.forTexting("+63 917 123 4567", "63"), "09171234567");
  assert.equal(A.forTexting("+852 9123 4567", "852"), "91234567");
  assert.equal(A.forTexting("+34 612 345 678", "34"), "612345678");
});

test("a number of another country keeps its + and its code; no home known: as saved", () => {
  assert.equal(A.forTexting("+33 6 12 34 56 78", "1"), "+33612345678");
  assert.equal(A.forTexting("+1 514 555 1234", "33"), "+15145551234");
  assert.equal(A.forTexting("+1 514 555 1234", ""), "+15145551234");
  assert.equal(A.forTexting("5145551234", ""), "5145551234");
  assert.equal(A.forTexting("15145551234", "33"), "15145551234", "eleven digits elsewhere: not North America's 1");
  assert.equal(A.forTexting("", "1"), "");
  assert.equal(A.forTexting(null, "1"), "");
});

const BOOK = [
  { name: "Luc Martin", given: "Luc", family: "Martin", phones: ["514-555-1234"], emails: ["luc@example.com"] },
  { name: "Gérard Dupont", given: "Gérard", family: "Dupont", phones: ["(438) 555-0001"] },
  { name: "Bob", phones: ["450 555 2222"] },
  { name: "Roberta Smith", given: "Roberta", family: "Smith", nickname: "Bobbie", phones: ["+1 613 555 3333"] },
  { name: "Kim Lee", given: "Kim", family: "Lee", phones: ["5145559999"] },
  { name: "Kim Park", given: "Kim", family: "Park", phones: ["5145558888"] },
  { name: "Dentist" }
];
const how = (rows) => Object.fromEntries(rows.map((r) => [r.name, r.how + (r.entry ? ":" + r.entry.name : "")]));

test("matching: the same name - accents, capitals and the order of the names aside - or the nickname", () => {
  const m = how(A.match([{ name: "luc martin" }, { name: "Gerard Dupont" }, { name: "Martin, Luc " }, { name: "Bobbie" }, { name: "BOB" }], BOOK));
  assert.equal(m["luc martin"], "name:Luc Martin");
  assert.equal(m["Gerard Dupont"], "name:Gérard Dupont");
  assert.equal(m["Bobbie"], "name:Roberta Smith");
  assert.equal(m["BOB"], "name:Bob");
  assert.equal(m["Martin, Luc "], "none", "Luc Martin's entry is already the other player's");
});

test("matching: else the same phone (country code or not) or email; else a guess when one first name fits", () => {
  const m = A.match([{ name: "Lucky", phone: "+1 (514) 555-1234" }, { name: "Gerry", email: "nobody@example.com" }, { name: "Gérard" }, { name: "Kim" }, { name: "Kim L" }, { name: "Zed" }], BOOK);
  const h = how(m);
  assert.equal(h["Lucky"], "contact:Luc Martin");
  assert.equal(h["Gerry"], "none");
  assert.equal(h["Gérard"], "guess:Gérard Dupont");
  assert.equal(h["Kim"], "none", "two Kims: no guess");
  assert.equal(m.find((r) => r.name === "Kim").others, 2);
  assert.equal(h["Kim L"], "guess:Kim Lee", "the family initial picks one");
  assert.equal(h["Zed"], "none");
});

test("matching: an entry's numbers come back as the address book wrote them", () => {
  const m = A.match([{ name: "Luc Martin", phone: "+15145551234" }], BOOK);
  assert.deepEqual(m[0].entry.phones, ["514-555-1234"]);
  assert.deepEqual(A.match([], BOOK), []);
  assert.deepEqual(how(A.match([{ name: "Ann" }], [])), { Ann: "none" });
});

test("a text in parts: never more than 9 to one, the parts as even as they come", () => {
  const n = (k) => Array.from({ length: k }, (_, i) => i + 1);
  const sizes = (k) => A.inParts(n(k), 9).map((p) => p.length);
  assert.deepEqual(sizes(0), []);
  assert.deepEqual(sizes(1), [1]);
  assert.deepEqual(sizes(9), [9]);
  assert.deepEqual(sizes(10), [5, 5]);
  assert.deepEqual(sizes(12), [6, 6], "the owner's example: 12 people, 2 texts to 6");
  assert.deepEqual(sizes(18), [9, 9]);
  assert.deepEqual(sizes(19), [7, 6, 6]);
  assert.deepEqual(sizes(20), [7, 7, 6]);
  assert.deepEqual(A.inParts(n(12), 9).flat(), n(12), "everyone once, in order");
});
