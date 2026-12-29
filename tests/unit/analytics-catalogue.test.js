// 📊 docs/analytics-events.md against the code (2026-12-07, the owner: "i need you to generate events for
// everything the app does ... I will need you to setup Analytic with goals and custom events reporting"):
// the catalogue is what Tag Manager and GA4 are set up from, so it has to say exactly what the code sends.
// Read without a browser - the calls that send an event (trackAction, trackActionSoon, the recorders' ga,
// voice.js's A.track, trackGame's window.PMCAnalytics.track) and js/analytics.js's own:
// - every event the code sends is in the catalogue's JSON, and every event there is sent;
// - each event's parameters exactly as the code gives them (its object's keys, analyticsGameParams' and
//   trackGame's `about` words added, and 🎭 each code's made-up name beside it - js/analytics.js ALIASES);
// - js/analytics.js's OWN list (what Tag Manager clears between pushes) is every event's own parameter;
// - every parameter registered once - a dimension or a metric - within GA4's limits; names in GA4's form;
// - the tables say the same as the JSON: each event in one row, with the same parameters; the voice
//   commands' kinds all listed.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const REPO = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(REPO, f), "utf8");
const DOC = read("docs/analytics-events.md");
const jsonBlock = /```json\n([\s\S]*?)\n```\s*$/.exec(DOC);
const CAT = JSON.parse(jsonBlock ? jsonBlock[1] : "{}");
const GA4_OWN = ["page_location", "page_title", "page_referrer"]; // (GA4's own parameters - no custom definition)
const NAME = /^[a-z][a-z0-9_]{0,39}$/;
const sorted = (xs) => Array.from(new Set(xs)).sort();

// ---- what the code sends ----
// (a call's whole text from its "(": strings skipped, parentheses balanced)
function callText(src, open) {
  let depth = 0, i = open, q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) break;
  }
  return src.slice(open + 1, i);
}
// (its arguments, split at the top level)
function args(text) {
  const out = [];
  let depth = 0, q = null, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if ("([{".indexOf(c) !== -1) depth++;
    else if (")]}".indexOf(c) !== -1) depth--;
    else if (c === "," && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out.map((s) => s.trim());
}
const literals = (s) => (s.match(/"([^"\\]*)"/g) || []).map((x) => x.slice(1, -1));
const keysOf = (s) => { const out = [], re = /[{,]\s*([a-z_][a-z0-9_]*)\s*:/g; let m; while ((m = re.exec(s))) out.push(m[1]); return out; };

const APP = read("js/app.js");
const GAME_WORDS = keysOf(/function analyticsGameParams\(\) \{[\s\S]*?return (\{[^\n]*\});/.exec(APP)[1]);
const ABOUT = keysOf(/var about = (\{[\s\S]*?\});/.exec(APP)[1]);
const sent = {}; // event -> parameters
function add(name, params) { (sent[name] = sent[name] || new Set()); params.forEach((p) => sent[name].add(p)); }
["js/app.js", "js/voice.js", "js/local-recorder.js", "js/cue-viewer.js", "record.html"].forEach((file) => {
  const src = read(file), re = /(?:\btrackActionSoon|\btrackAction|\bga|\bA\.track|window\.PMCAnalytics\.track)\(/g;
  let m;
  while ((m = re.exec(src))) {
    const a = args(callText(src, m.index + m[0].length - 1));
    const at = /trackActionSoon/.test(m[0]) ? 1 : 0;
    const names = literals(a[at] || "").filter((s) => NAME.test(s));
    if (!names.length) continue; // (a helper's own definition, or its pass-through)
    const rest = a.slice(at + 1).join(",");
    let params = keysOf(rest);
    if (/\banalyticsGameParams\b/.test(rest)) params = params.concat(GAME_WORDS);
    if (/\babout\b(?!\.)/.test(rest)) params = params.concat(ABOUT);
    names.forEach((n) => add(n, params));
  }
});
// js/analytics.js's own (each checked to be in its code)
const AN = read("js/analytics.js");
const OWN_EVENTS = [
  ["page_view", [], /track\("page_view", \{\}\)/],
  ["click_<id>", ["control", "area", "opening"], /return base \? \("click_" \+ base\)/],
  ["ui_click", ["control", "area", "opening"], /else return "ui_click";/],
  ["setting_change", ["control", "area", "choice"], /track\("setting_change", p\)/],
  ["sign_up", ["method"], /\["sign_up", \{ method: "email" \}\]/],
  ["email_confirmed", [], /\["email_confirmed", \{\}\]/],
  ["login", ["method"], /\["login", \{ method: "email" \}\]/],
  ["app_error", ["kind"], /track\("app_error", \{ kind: "script_error" \}\)/],
  // (🙋 its own words, and those a page passes - USE_PARAMS)
  ["app_used", ["use_kind", "new_user", "use_day", "game_type", "race_target", "via"], /track\("app_used", p\)/]
];
OWN_EVENTS.forEach((e) => add(e[0], e[1]));
// (🎭 js/analytics.js's addAliases: each code an event carries, its made-up name beside it - player_ref, player_alias)
const ALIASES = JSON.parse(/var ALIASES = (\[\[[\s\S]*?\]\]);/.exec(AN)[1]);
Object.keys(sent).forEach((n) => ALIASES.forEach(([ref, alias]) => { if (sent[n].has(ref)) sent[n].add(alias); }));

const catEvents = {};
(CAT.events || []).forEach((e) => { catEvents[e.event] = e.params; });

test("the catalogue's JSON block is there, with its events, dimensions, metrics and key events", () => {
  assert.ok(jsonBlock, "a ```json block ends docs/analytics-events.md");
  assert.ok(Array.isArray(CAT.events) && CAT.events.length > 40);
  assert.ok(Array.isArray(CAT.dimensions) && Array.isArray(CAT.metrics) && Array.isArray(CAT.keyEvents));
  assert.equal(new Set(CAT.events.map((e) => e.event)).size, CAT.events.length, "each event once");
});

test("js/analytics.js sends its own events as listed", () => {
  OWN_EVENTS.forEach((e) => assert.match(AN, e[2], e[0]));
});

test("every event the code sends is in the catalogue, and every event there is sent", () => {
  assert.deepEqual(sorted(Object.keys(catEvents)), sorted(Object.keys(sent)));
});

test("each event's parameters exactly as the code gives them", () => {
  const wrong = Object.keys(sent).filter((n) => catEvents[n] && sorted(catEvents[n]).join() !== sorted(Array.from(sent[n])).join())
    .map((n) => n + ": code " + sorted(Array.from(sent[n])).join(",") + " / catalogue " + sorted(catEvents[n]).join(","));
  assert.deepEqual(wrong, []);
});

test("js/analytics.js's OWN list is every event's own parameter (Tag Manager clears them between pushes)", () => {
  const own = JSON.parse("[" + /var OWN = \[([\s\S]*?)\];/.exec(AN)[1] + "]");
  const all = [].concat.apply([], CAT.events.map((e) => e.params));
  assert.deepEqual(sorted(own), sorted(all));
  CAT.commonParams.forEach((p) => assert.ok(own.indexOf(p) === -1, p + " goes with every event"));
});

test("every parameter registered once - a dimension or a metric - and within GA4's limits", () => {
  const eventDims = CAT.dimensions.filter((d) => d.scope === "EVENT").map((d) => d.parameterName);
  const userDims = CAT.dimensions.filter((d) => d.scope === "USER").map((d) => d.parameterName);
  const metrics = CAT.metrics.map((m) => m.parameterName);
  const registered = eventDims.concat(metrics);
  assert.equal(new Set(registered).size, registered.length, "nothing registered twice");
  const used = [].concat.apply(CAT.commonParams.filter((p) => GA4_OWN.indexOf(p) === -1), CAT.events.map((e) => e.params));
  assert.deepEqual(sorted(registered), sorted(used));
  assert.deepEqual(sorted(userDims), sorted(CAT.userProperties));
  assert.ok(eventDims.length <= 50 && userDims.length <= 25 && metrics.length <= 50, eventDims.length + " / " + userDims.length + " / " + metrics.length);
  CAT.metrics.forEach((m) => assert.ok(["STANDARD", "SECONDS"].indexOf(m.measurementUnit) !== -1 && m.scope === "EVENT", m.parameterName));
  CAT.dimensions.concat(CAT.metrics).forEach((d) => assert.ok(d.displayName && d.displayName.length <= 82, d.parameterName));
  // (GA4 takes letters, digits, spaces and _ in a display name, a letter first - "Player (made-up name)" was refused)
  CAT.dimensions.concat(CAT.metrics).forEach((d) => assert.match(d.displayName, /^[A-Za-z][A-Za-z0-9_ ]*$/, d.parameterName));
});

test("names in GA4's form; an event carries 25 parameters at most; key events are events, 30 at most", () => {
  CAT.events.forEach((e) => {
    if (e.pattern) assert.ok(new RegExp(e.pattern).test("click_board_menu") && !new RegExp(e.pattern).test("click_" + "x".repeat(35)), e.event);
    else assert.match(e.event, NAME);
    e.params.forEach((p) => assert.match(p, NAME, e.event + "." + p));
    assert.ok(e.params.length + CAT.commonParams.length <= 25, e.event);
  });
  assert.ok(CAT.keyEvents.length <= 30);
  CAT.keyEvents.forEach((k) => assert.ok(catEvents[k], k));
});

// ---- the tables ----
// (the parameters a table cell names: its `backticked` words outside any brackets - values are inside)
function cellParams(cell) {
  const out = [];
  let depth = 0;
  for (let i = 0; i < cell.length; i++) {
    const c = cell[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "`") {
      const end = cell.indexOf("`", i + 1);
      if (depth === 0) out.push(cell.slice(i + 1, end));
      i = end;
    }
  }
  return out;
}
const eventsPart = DOC.slice(DOC.indexOf("## The events"), DOC.indexOf("## Why there were two page views"));
const rows = eventsPart.split("\n").filter((l) => /^\| `[a-z0-9_<>]+` \|/.test(l)).map((l) => l.split(" | "));

test("the tables: each event in one row, naming the same parameters as the JSON", () => {
  const named = rows.map((r) => r[0].replace(/^\| `|`$/g, ""));
  assert.equal(new Set(named).size, named.length, "one row each");
  assert.deepEqual(sorted(named), sorted(Object.keys(catEvents)));
  // (a row may name another event - "a `game_recorded` follows": only the parameters count)
  const PARAMS = new Set([].concat.apply(CAT.commonParams, CAT.events.map((e) => e.params)));
  const wrong = rows.filter((r) => {
    const n = r[0].replace(/^\| `|`$/g, ""), cell = r.slice(2).join(" | ").replace(/\s*\|\s*$/, "");
    const p = cellParams(cell).filter((x) => PARAMS.has(x));
    return sorted(p).join() !== sorted(catEvents[n] || []).join();
  }).map((r) => r[0]);
  assert.deepEqual(wrong, []);
});

test("the tables: every dimension and metric in \"Every parameter\", registered as the JSON says", () => {
  const part = DOC.slice(DOC.indexOf("### Every parameter"), DOC.indexOf("### Key events"));
  const said = {};
  part.split("\n").filter((l) => /^\| `[a-z_]+` \|/.test(l)).forEach((l) => { const c = l.split(" | "); said[c[0].replace(/^\| `|`$/g, "")] = c[1]; });
  const want = {};
  CAT.dimensions.forEach((d) => { want[d.parameterName] = "dimension (" + d.scope.toLowerCase() + ")"; });
  CAT.metrics.forEach((m) => { want[m.parameterName] = "metric (" + (m.measurementUnit === "SECONDS" ? "seconds" : "standard") + ")"; });
  assert.deepEqual(said, want);
});

test("the voice commands' kinds all listed in voice_command's row", () => {
  const kinds = sorted((read("js/voice.js").match(/type: "[a-zA-Z]+"/g) || []).map((s) => s.slice(7, -1).replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase()));
  const row = rows.filter((r) => r[0] === "| `voice_command`")[0].join(" | ");
  assert.ok(kinds.length > 20);
  assert.deepEqual(kinds.filter((k) => row.indexOf("`" + k + "`") === -1), []);
});
