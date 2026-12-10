// js/lib/name-lookalikes.js
// Look-alike player names, and names a slip of the keyboard apart (2026-12-09, the signed-in night test: "Zое" - with a
// Cyrillic о and е - sat next to "Zoe" at #3 on the Leaderboard, and searching "Zo" didn't find it; "BigEd" went on next
// to "Big Ed" without a question). One set of rules for the accounts server (accounts/src/name-lookalikes.ts), /manage
// and /admin (js/spaces-client.js) and the app (js/app.js), so a name refused or asked about in one is refused or asked
// about in all. Pure: no page, no storage - a page has it as PMCLib.nameLookalikes, Node and the server's bundle as a
// module (the way js/lib/rating.js is loaded).
//
// The functions:
//   skeleton(name)        what a name looks like: NFKC (full-width, ligatures, 𝐙𝐨𝐞 made plain), then the letters of
//                         other scripts that look like Latin ones - Cyrillic, Greek, Armenian, a few Cherokee and Latin
//                         oddities - as those Latin letters, lower case, invisible marks gone, one space: "Zое" and
//                         "Zoe" are both "zoe". A comparison only - what's stored as a name's key stays js/lib/rating.js
//                         nameKey, so stored keys and their unique indexes mean what they always meant.
//   mixedScriptWord(name) the first word that mixes Latin letters with Cyrillic or Greek ones ("Zое"), or null: nobody's
//                         name is written that way - a look-alike is.
//   looksAlike(a, b)      the same skeleton but not the same name (nameKey): "Zое" / "Zoe" - refused next to each other.
//   nearKey(name)         the skeleton with accents, spaces, hyphens, apostrophes and dots left out: "BigEd" and
//                         "Big Ed", "Marc Andre" and "Marc-André", "Zое" and "Zoe" have one.
//   isNear(a, b)          the same nearKey but not the same name - asked about: "Did you mean Big Ed?".
//   nearest(name, names)  the first of `names` near this one (isNear), or null.
//   lookalikeOf(name, names)  the first of `names` that looks like this one (looksAlike), or null.
//   nameKey(name)         a name folded the way js/lib/rating.js folds it (NFC, one space, lower case) - "the same name".
(function (root) {
  "use strict";

  // Characters a name shows nothing of: the soft hyphen, the combining grapheme joiner, the Arabic letter mark, the
  // Mongolian vowel separator, zero-width spaces and joiners, direction marks and overrides, word joiners and invisible
  // operators, the Hangul fillers, the variation selectors, the BOM.
  var INVISIBLE = /[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]/g;

  // The look-alikes, each folded into the Latin letter it passes for (a compact pick from Unicode's confusables: the
  // ones a keyboard or a copy-paste brings, in the fonts phones and browsers use). After lower case the lower-case
  // ones are folded again, so a capital whose small letter is here is caught either way.
  var FOLD = {
    // Cyrillic
    "\u0430": "a", "\u0435": "e", "\u0451": "\u00eb", "\u043e": "o", "\u0440": "p", "\u0441": "c", "\u0443": "y", "\u0445": "x",
    "\u0455": "s", "\u0456": "i", "\u0457": "\u00ef", "\u0458": "j", "\u0501": "d", "\u04bb": "h", "\u051b": "q", "\u051d": "w",
    "\u04cf": "l", "\u04af": "y", "\u0475": "v", "\u0461": "w",
    "\u0410": "A", "\u0412": "B", "\u0415": "E", "\u0401": "\u00cb", "\u041a": "K", "\u041c": "M", "\u041d": "H", "\u041e": "O",
    "\u0420": "P", "\u0421": "C", "\u0422": "T", "\u0423": "Y", "\u0425": "X", "\u0405": "S", "\u0406": "I", "\u0407": "\u00cf",
    "\u0408": "J", "\u04ae": "Y", "\u04ba": "H", "\u051a": "Q", "\u051c": "W", "\u04c0": "I", "\u0474": "V",
    // Greek
    "\u03b1": "a", "\u03bf": "o", "\u03bd": "v", "\u03c1": "p", "\u03c4": "t", "\u03b9": "i", "\u03ba": "k", "\u03c5": "u",
    "\u03c7": "x", "\u03b3": "y", "\u03f2": "c", "\u03f3": "j", "\u03ac": "\u00e1", "\u03cc": "\u00f3", "\u03af": "\u00ed",
    "\u0391": "A", "\u0392": "B", "\u0395": "E", "\u0396": "Z", "\u0397": "H", "\u0399": "I", "\u039a": "K", "\u039c": "M",
    "\u039d": "N", "\u039f": "O", "\u03a1": "P", "\u03a4": "T", "\u03a5": "Y", "\u03a7": "X", "\u03f9": "C", "\u037f": "J",
    // Armenian
    "\u0585": "o", "\u057d": "u", "\u0581": "g", "\u0570": "h", "\u0578": "n", "\u0566": "q", "\u0555": "O", "\u054d": "U",
    // Cherokee (capitals that pass for Latin ones)
    "\u13aa": "A", "\u13f4": "B", "\u13df": "C", "\u13ac": "E", "\u13bb": "H", "\u13de": "L", "\u13b7": "M", "\u13e2": "P",
    "\u13da": "S", "\u13a2": "T", "\u13d4": "W", "\u13c3": "Z",
    // Latin oddities: script g, Latin alpha and iota
    "\u0261": "g", "\u0251": "a", "\u0269": "i"
  };
  var FOLD_RE = new RegExp("[" + Object.keys(FOLD).join("") + "]", "g");
  function fold(text) {
    return text.replace(FOLD_RE, function (ch) { return FOLD[ch]; });
  }

  // (a few hundred names compared on every key press in the app: their skeletons kept, a bounded few)
  var memo = Object.create(null), memoSize = 0;
  function skeleton(name) {
    var text = String(name == null ? "" : name);
    if (memo[text] !== undefined) return memo[text];
    var out = text.replace(INVISIBLE, "");
    if (out.normalize) out = out.normalize("NFKC");
    out = fold(fold(out).toLowerCase()).replace(/\s+/g, " ").trim();
    if (memoSize > 5000) { memo = Object.create(null); memoSize = 0; }
    memo[text] = out;
    memoSize++;
    return out;
  }

  // ---------- one word, two alphabets ----------

  var LATIN = /[A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u02af\u1d00-\u1dbf\u1e00-\u1eff\u2c60-\u2c7f\ua720-\ua7ff\uab30-\uab6f]/;
  var CYRILLIC = /[\u0400-\u052f\u1c80-\u1c8f\u2de0-\u2dff\ua640-\ua69f]/;
  var GREEK = /[\u0370-\u03ff\u1f00-\u1fff]/;
  // what separates words: spaces, dashes, apostrophes and quotes, dots, digits and the like - letters of any script and
  // their accents are a word
  var BETWEEN = /[\s\-\u2010-\u2015'\u2018\u2019\u02bc"\u201c\u201d.,\u00b7_()\[\]&\/+0-9]+/;
  function mixedScriptWord(name) {
    var text = String(name == null ? "" : name).replace(INVISIBLE, "");
    if (text.normalize) text = text.normalize("NFKC");
    var words = text.split(BETWEEN);
    for (var i = 0; i < words.length; i++) {
      var w = words[i], latin = false, other = false;
      for (var j = 0; j < w.length; j++) {
        var ch = w.charAt(j);
        if (LATIN.test(ch)) latin = true;
        else if (CYRILLIC.test(ch) || GREEK.test(ch)) other = true;
      }
      if (latin && other) return w;
    }
    return null;
  }

  // ---------- the same name, a look-alike, a near one ----------

  // (the same as js/lib/rating.js nameKey: "Bob" = "bob" = "  bob ", "José" typed either way)
  function nameKey(name) {
    var text = String(name == null ? "" : name);
    if (text.normalize) text = text.normalize("NFC");
    return text.replace(/\s+/g, " ").trim().toLowerCase();
  }

  function looksAlike(a, b) {
    var s = skeleton(a);
    return s !== "" && s === skeleton(b) && nameKey(a) !== nameKey(b);
  }

  // the letters an accent isn't the difference of (as /manage's contact find box has them)
  var PLAIN = { "\u00f8": "o", "\u0142": "l", "\u0111": "d", "\u00f0": "d", "\u00fe": "th", "\u00df": "ss", "\u00e6": "ae", "\u0153": "oe", "\u0131": "i", "\u0140": "l" };
  var PLAIN_RE = /[\u00f8\u0142\u0111\u00f0\u00fe\u00df\u00e6\u0153\u0131\u0140]/g;
  var MARKS = /[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]/g;
  var GAPS = /[\s\-\u2010-\u2015'\u2018\u2019\u02bc`\u00b4".\u00b7_]+/g;
  function nearKey(name) {
    var s = skeleton(name);
    if (s.normalize) s = s.normalize("NFD");
    return s.replace(MARKS, "").replace(PLAIN_RE, function (ch) { return PLAIN[ch]; }).replace(GAPS, "");
  }

  function isNear(a, b) {
    var k = nearKey(a);
    return k !== "" && k === nearKey(b) && nameKey(a) !== nameKey(b);
  }

  function firstOf(name, names, test) {
    var list = Array.isArray(names) ? names : [];
    for (var i = 0; i < list.length; i++) {
      if (typeof list[i] === "string" && test(name, list[i])) return list[i];
    }
    return null;
  }
  function nearest(name, names) { return firstOf(name, names, isNear); }
  function lookalikeOf(name, names) { return firstOf(name, names, looksAlike); }

  var api = {
    skeleton: skeleton,
    mixedScriptWord: mixedScriptWord,
    looksAlike: looksAlike,
    nearKey: nearKey,
    isNear: isNear,
    nearest: nearest,
    lookalikeOf: lookalikeOf,
    nameKey: nameKey
  };
  // (a module - Node, the server's bundle: exported, no global; a page: PMCLib.nameLookalikes)
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else {
    root.PMCLib = root.PMCLib || {};
    root.PMCLib.nameLookalikes = api;
  }
})(typeof window !== "undefined" ? window : typeof self !== "undefined" ? self : this);
