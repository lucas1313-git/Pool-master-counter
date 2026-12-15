// js/lib/address-book.js
// 📒 The game's players and the device's address book (2026-12-15, the owner: "When I try to sms people, the system
// adds the country code to the phone numbers, this breaks the connection with my address book. I would also like
// to match the names in my address book with the names I have in the game, if they are not in the address book add
// them").
// - A number to text: as the address book has it when the player is matched to an entry; otherwise the saved number
//   without this device's own country code ("+1 (514) 555-1234" → "5145551234", "+33 6 12 34 56 78" → "0612345678") -
//   the form a number is dialled in at home, which Messages ties to the address book's entry whichever way that entry
//   was written. A number of another country keeps its "+" and its code: that one can't be dialled without them.
// - Which country is "home": the region of the device's languages (en-CA → 1), else its time zone, else the app's
//   language - or the code the owner picked.
// - Matching: a player to the entry with the same name (letters only - no accents, capitals or punctuation; the
//   entry's full name, "given family", "family given" or nickname), else the same phone (its last digits) or email,
//   else - a guess to confirm - the one entry whose first name, or first name and family initial, is the player's.
// Pure: no page, no storage - js/app.js calls it through PMCLib.addressBook, the unit tests in Node.
(function (root) {
  "use strict";

  // country calling code → the digit put before a number dialled inside the country ("" where there's none)
  var TRUNK = {
    "1": "", "33": "0", "34": "", "44": "0", "52": "", "63": "0", "852": "", "32": "0", "41": "0", "49": "0", "39": "", "31": "0", "351": "",
    "61": "0", "64": "0", "81": "0", "82": "0", "86": "0", "91": "0", "55": "0", "54": "0", "57": "", "56": "", "51": "", "353": "0", "65": "",
    "60": "0", "62": "0", "66": "0", "84": "0", "886": "0", "853": "", "971": "0", "972": "0", "27": "0", "30": "", "46": "0", "47": "", "45": "",
    "358": "0", "48": "", "43": "0", "420": "", "36": "06", "40": "0", "90": "0", "20": "0", "212": "0", "234": "0", "254": "0", "7": "8"
  };
  var REGION_CODE = {
    US: "1", CA: "1", PR: "1", JM: "1", BS: "1", DO: "1", TT: "1", BB: "1", FR: "33", ES: "34", GB: "44", MX: "52", PH: "63", HK: "852", BE: "32", CH: "41",
    DE: "49", IT: "39", NL: "31", PT: "351", AU: "61", NZ: "64", JP: "81", KR: "82", CN: "86", IN: "91", BR: "55", AR: "54", CO: "57", CL: "56", PE: "51",
    IE: "353", SG: "65", MY: "60", ID: "62", TH: "66", VN: "84", TW: "886", MO: "853", AE: "971", IL: "972", ZA: "27", GR: "30", SE: "46", NO: "47", DK: "45",
    FI: "358", PL: "48", AT: "43", CZ: "420", HU: "36", RO: "40", TR: "90", EG: "20", MA: "212", NG: "234", KE: "254", RU: "7"
  };
  // (a time zone's country, where its name doesn't say - only the ones the app's languages are spoken in, and North America)
  var ZONE_CODE = {
    "Europe/Paris": "33", "Europe/Madrid": "34", "Atlantic/Canary": "34", "Europe/London": "44", "Asia/Manila": "63", "Asia/Hong_Kong": "852", "Europe/Brussels": "32",
    "Europe/Zurich": "41", "America/Mexico_City": "52", "America/Cancun": "52", "America/Monterrey": "52", "America/Tijuana": "52"
  };
  var NORTH_AMERICA = /^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Toronto|Montreal|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns|Moncton|Indiana|Kentucky|North_Dakota|Puerto_Rico)|^Pacific\/Honolulu/;
  var LANGUAGE_CODE = { english: "1", french: "33", spanish: "34", tagalog: "63", cantonese: "852" };

  function digitsOf(s) { return String(s === null || s === undefined ? "" : s).replace(/\D/g, ""); }
  function isCode(c) { return typeof c === "string" && Object.prototype.hasOwnProperty.call(TRUNK, c); }

  // "home": languages (["fr-CA", "en"]), a time zone ("America/Toronto"), the app's language ("french") → "1" | ...
  function homeCode(languages, timeZone, appLanguage) {
    var list = Array.isArray(languages) ? languages : languages ? [languages] : [];
    for (var i = 0; i < list.length; i++) {
      var m = /^[A-Za-z]{2,3}(?:[-_][A-Za-z]{4})?[-_]([A-Za-z]{2})\b/.exec(String(list[i] || ""));
      if (m && Object.prototype.hasOwnProperty.call(REGION_CODE, m[1].toUpperCase())) return REGION_CODE[m[1].toUpperCase()];
    }
    var zone = String(timeZone || "");
    if (Object.prototype.hasOwnProperty.call(ZONE_CODE, zone)) return ZONE_CODE[zone];
    if (NORTH_AMERICA.test(zone)) return "1";
    return Object.prototype.hasOwnProperty.call(LANGUAGE_CODE, appLanguage) ? LANGUAGE_CODE[appLanguage] : "";
  }

  // the number to hand to the texting app: digits, a "+" kept when the number is another country's
  function forTexting(phone, home) {
    var raw = String(phone === null || phone === undefined ? "" : phone).trim(), d = digitsOf(raw);
    if (!d) return "";
    var plus = raw.charAt(0) === "+" || /^00/.test(d) && raw.charAt(0) === "0";
    if (raw.charAt(0) !== "+" && /^00/.test(d)) d = d.slice(2); // ("0033 6 12..." is "+33 6 12...")
    if (!isCode(home)) return (plus ? "+" : "") + d;
    if (plus) {
      if (d.indexOf(home) !== 0) return "+" + d;
      var rest = d.slice(home.length);
      // ("+33 (0)6 12..." - the 0 written in as well)
      if (TRUNK[home] && rest.indexOf(TRUNK[home]) === 0 && home !== "7") rest = rest.slice(TRUNK[home].length);
      return rest.length >= 4 ? TRUNK[home] + rest : "+" + d;
    }
    // North America's "1" typed in front with no "+": 1 (514) 555-1234
    if (home === "1" && d.length === 11 && d.charAt(0) === "1") return d.slice(1);
    return d;
  }

  // ---- names ----
  function fold(s) {
    var t = String(s === null || s === undefined ? "" : s);
    if (t.normalize) t = t.normalize("NFD").replace(/[̀-ͯ]/g, "");
    return t.toLowerCase().replace(/[^a-z0-9À-￿]+/g, " ").trim();
  }
  function words(s) { var f = fold(s); return f ? f.split(" ") : []; }
  // an address book entry, tidied: { name, given, family, nickname, phones: [..], emails: [..] }
  function entryOf(e) {
    e = e || {};
    var list = function (v) { return (Array.isArray(v) ? v : v ? [v] : []).map(function (x) { return String(x || "").trim(); }).filter(Boolean); };
    var given = String(e.given || "").trim(), family = String(e.family || "").trim();
    var name = String(e.name || "").trim() || [given, family].filter(Boolean).join(" ");
    return { name: name, given: given, family: family, nickname: String(e.nickname || "").trim(), phones: list(e.phones || e.phone), emails: list(e.emails || e.email) };
  }
  function entryKeys(e) {
    var keys = [fold(e.name)];
    if (e.given || e.family) { keys.push(fold(e.given + " " + e.family)); keys.push(fold(e.family + " " + e.given)); }
    if (e.nickname) keys.push(fold(e.nickname));
    return keys.filter(function (k, i, a) { return k && a.indexOf(k) === i; });
  }
  function samePhone(a, b) {
    var x = digitsOf(a), y = digitsOf(b);
    if (x.length < 7 || y.length < 7) return false;
    var n = Math.min(x.length, y.length, 10);
    return x.slice(-n) === y.slice(-n) && n >= 7;
  }
  // the entry's first name, and "first name + family initial" ("luc m")
  function firstNameKeys(e) {
    var w = e.given || e.family ? words(e.given).concat(words(e.family)) : words(e.name);
    if (!w.length) return [];
    var out = [w[0]];
    if (w.length > 1) out.push(w[0] + " " + w[w.length - 1].charAt(0));
    return out;
  }

  // players: [{ name, phone?, email?, nickname? }]; entries: address book entries →
  // [{ name, how: "name" | "contact" | "guess" | "none", entry: tidied entry | null, others: n (as likely as this one) }]
  // One entry is never given to two players by name or contact; a guess is only made when one entry fits.
  function match(players, entries) {
    var book = (entries || []).map(entryOf).filter(function (e) { return e.name; });
    var byKey = Object.create(null);
    book.forEach(function (e, i) { entryKeys(e).forEach(function (k) { (byKey[k] = byKey[k] || []).push(i); }); });
    var taken = Object.create(null);
    var out = (players || []).map(function (p) { return { name: String(p.name || ""), how: "none", entry: null, others: 0 }; });
    var take = function (row, i, how, others) { row.how = how; row.entry = book[i]; row.others = others || 0; taken[i] = true; };
    // 1. the same name (or the player's nickname the entry's name)
    out.forEach(function (row, n) {
      var p = players[n], keys = [fold(p.name)];
      if (p.nickname) keys.push(fold(p.nickname));
      for (var k = 0; k < keys.length; k++) {
        var hits = (byKey[keys[k]] || []).filter(function (i) { return !taken[i]; });
        if (hits.length) { take(row, hits[0], "name", hits.length - 1); return; }
      }
    });
    // 2. the same phone or email
    out.forEach(function (row, n) {
      if (row.how !== "none") return;
      var p = players[n], mail = String(p.email || "").trim().toLowerCase();
      for (var i = 0; i < book.length; i++) {
        if (taken[i]) continue;
        var e = book[i];
        if ((p.phone && e.phones.some(function (t) { return samePhone(t, p.phone); })) || (mail && e.emails.some(function (m) { return m.toLowerCase() === mail; }))) { take(row, i, "contact", 0); return; }
      }
    });
    // 3. a guess: the only entry left whose first name (and family initial, when the player's name has one) is the player's
    out.forEach(function (row, n) {
      if (row.how !== "none") return;
      var w = words(players[n].name);
      if (!w.length || w[0].length < 2) return;
      var key = w.length > 1 && w[w.length - 1].length === 1 ? w[0] + " " + w[w.length - 1] : w.length === 1 ? w[0] : null;
      if (!key) return;
      var hits = [];
      book.forEach(function (e, i) { if (!taken[i] && firstNameKeys(e).indexOf(key) !== -1) hits.push(i); });
      if (hits.length === 1) { row.how = "guess"; row.entry = book[hits[0]]; }
      else if (hits.length > 1) row.others = hits.length;
    });
    return out;
  }

  // a list in as few parts as hold it at `max` each, the parts as even as they come: 12 at 9 → 6 + 6, 20 → 7 + 7 + 6
  // (2026-12-15, the owner: "send the sms in parts, never more than 9 phones, so if there are 12 people, send 2 sms
  // to 6 person")
  function inParts(items, max) {
    var list = Array.isArray(items) ? items : [], cap = Math.max(1, Math.floor(max) || 1);
    if (!list.length) return [];
    var count = Math.ceil(list.length / cap), base = Math.floor(list.length / count), extra = list.length % count, out = [], at = 0;
    for (var i = 0; i < count; i++) {
      var size = base + (i < extra ? 1 : 0);
      out.push(list.slice(at, at + size));
      at += size;
    }
    return out;
  }

  var api = { homeCode: homeCode, forTexting: forTexting, match: match, fold: fold, samePhone: samePhone, isCode: isCode, inParts: inParts, codes: function () { return Object.keys(TRUNK); } };
  root.PMCLib = root.PMCLib || {};
  root.PMCLib.addressBook = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
