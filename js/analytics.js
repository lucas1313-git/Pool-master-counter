// 📊 Usage tracking (2026-12-05, the user: "i need to be able to offer a stream down version of this app, I
// would like to keep track of my interactions in google tag manager or analytics, so we can figure out what
// to offer to a player that don't want all the bells and wisles this app offers").
//
// On with the app's own Google Analytics 4 property, BUILT_IN (the user pasted its tag the same day, twice:
// "G-NJD8BS0WKW"), unless turned off on this device (Backup & Restore › 📊 Usage tracking) - or another
// ID pasted there: a GA4 one (G-…, loads gtag.js) or a Tag Manager container (GTM-…, loads gtm.js - its
// tags then pick up the events below from the dataLayer). Off or another ID: kept in this browser only,
// never in a backup. Never on by itself in a browser a test drives (navigator.webdriver): the probes
// don't count. It sends:
// - page_view: the page as it opens, then each screen (Leaderboard, a player's page...) by its name only -
//   never whose page it is;
// - a click: each button, link, tab or menu item used - by its id, its menu key or its words' key, never
//   what it says (a chip says a name) - where it was (the panel, page or sheet round it), and for a
//   panel's toggle whether it opened. Each has an event of its own name (2026-12-07, the owner: "add
//   event to all clicks name the event, so GTM can folow"): click_<its id> (btn- left off) or
//   click_menu_<its menu key> - e.g. click_board_menu, click_menu_new_game; the controls the code makes
//   without an id (chips, rows - numbered ids too) stay ui_click, as GA4 keeps 500 event names at most;
// - setting_change: a checkbox, a choice, a slider - its value only when it's a code (a theme, a
//   language, a game), never anything typed, never a player;
// - game_recorded: each game as it's saved - its type, its unit and target, a team or not, how it came in
//   (js/app.js - trackGame) - with player_win for each winner and player_loss for each player beaten, and
//   player_added when one joins the roster: who, as player_ref - a random code this device keeps for them
//   (js/app.js - analyticsPlayerRef), never a name or the app's own id;
// - who beat whom (2026-12-07, the owner: "custom events for wins, registrations, losses, the events need
//   to have a parameter that would le Analytic to know who win against who"): match_result for each game
//   (winner_ref, loser_ref - the codes), race_won for a game that wins a race (its score "5-3"), and on
//   player_win the beaten players' codes, on player_loss the winners'; with each code its made-up name (🎭
//   2026-12-28: player_alias, winner_alias, loser_alias, opponent_aliases, winner_aliases - a name from this
//   device's country, never the player's own: js/lib/fake-names.js, js/app.js analyticsPlayerAlias);
// - an event for each thing the app does (a game started, a player removed, a backup made, a club
//   joined...: js/app.js - trackAction, and record.html, js/voice.js, js/local-recorder.js,
//   js/cue-viewer.js) - every word in them a code, a number or a fixed word. docs/analytics-events.md
//   lists them all, with their words - what Tag Manager and GA4 are set up from;
// - sign_up, login and email_confirmed: the account pages load none of this (passwords are typed there) -
//   js/account-client.js leaves a note in this browser instead, and the next page with this sends it
//   once (takePending);
// - app_error: an error of this site's own code, once a page - its kind only, never its words;
// - 🙋 app_used (2026-12-28, the owner: "i need to be able in Google analytics to see if someone has actuallly used
//   the app and what was the use of it. (tourney, race to, simgle game, bar mode ect) i need to be able to know if
//   these are from the same user or a new user but also add tags for the actual use of the app, not just page
//   visit"): the first time each kind of real use happens on a pool day (5 a.m. to 5 a.m.) - use_kind (a game
//   saved: single_game, race, points; tournament, league, winner_stays, bar, teams, rotating_teams, club, camera;
//   recording - record.html), new_user (yes: this device's first day of real use), use_day (which day of use it
//   is: 1, 2, 3...) - and from then on the user properties every hit carries: user_ref (this browser's own random
//   code, u + 8 letters or digits - the same person on the same browser, never the app's ids), user_type (new /
//   returning), use_days (days of real use so far), first_use_month (2026-12). Kept in this browser only - never
//   in a backup - and only while tracking is on (used).
// Every hit's address is the page's own and its screen's name - never the part after # as it stands (a
// player's page has their name there) - with no referrer, no Google signals, no ad personalisation.
// One page opened, one page_view (2026-12-07, the owner: two went for each page): Google's own tag sent
// one of its own as it loaded, whatever the page's configuration said - the property ignores a page's
// own `config` when its Google tag has configured itself ("Ignore duplicate instances of on-page
// configuration"), and with it send_page_view: false - so the page says it first, as a `set` (start);
// and the page's own page_view waits for the page to be in (sendLoadView), so an address that opens a
// screen (#leaderboard) is one page_view with that screen's name, not "main" and then the screen.
//
// window.PMCAnalytics: { id() (the ID on now, or ""), set(id) (true - "" turns it off - or false: not an
//   ID), builtIn, track(name, params), screen(name), holdLoadView() (-> release(): the page's own page
//   view waits for it - 5 s at most), used(kind, { game_type, race_target, via }) (🙋 app_used, once a kind a
//   pool day), sent (tests: what went, newest last) }
(function () {
  "use strict";
  // The built-in: the site's own Tag Manager container since 2026-12-07 (the owner: "i need you to access my
  // GTM and set it up for me" - its tag "GTM-TCHN9LWS"). Its Google tag sends to the GA4 property
  // G-NJD8BS0WKW, and one GA4 event tag sends every event below with its words - the only way in, so
  // nothing is counted twice. A device that kept the old built-in GA4 ID takes the container instead.
  var KEY = "poolMasterCounter.analyticsId.v1", ID_RE = /^(G|GTM)-[A-Z0-9]{4,14}$/, BUILT_IN = "GTM-TCHN9LWS", OLD_BUILT_IN = "G-NJD8BS0WKW";
  var ver = ((document.currentScript && document.currentScript.src || "").match(/[?&]v=([\w-]+)/) || [])[1] || "";
  var id = "", started = [], screenNow = "main", sent = [], loadSent = false;
  // (every event's own words - Tag Manager clears them between pushes; docs/analytics-events.md lists
  // what each means and which events carry it)
  var OWN = ["control", "area", "opening", "choice", "game_type", "unit", "target", "team", "rotating_teams", "via", "mode", "player_ref", "won_race", "players_now",
    "opponent_refs", "opponents_count", "winner_refs", "winner_ref", "loser_ref", "players_count", "duration_s", "skunk", "race_target", "race_score",
    "method", "kind", "count", "use_kind", "new_user", "use_day", "player_alias", "winner_alias", "loser_alias", "opponent_aliases", "winner_aliases",
    "games_played"];
  // 🎭 Each code's made-up name beside it (2026-12-28, the owner: "could you please use fake names for the players, the
  // fake names should be representing the country where they are from"): js/app.js analyticsPlayerAlias keeps them,
  // by the code, on this device only (js/lib/fake-names.js picks them - this device's country's)
  var ALIASES_KEY = "poolMasterCounter.analyticsPlayerAliases.v1";
  var ALIASES = [["player_ref", "player_alias"], ["winner_ref", "winner_alias"], ["loser_ref", "loser_alias"], ["opponent_refs", "opponent_aliases"], ["winner_refs", "winner_aliases"]];

  // (this device's: an ID, "off" - or nothing chosen: the built-in one, but not for a test's browser)
  function read() {
    var v = null;
    try { v = localStorage.getItem(KEY); } catch (e) {}
    if (v === "off") return "";
    if (v === OLD_BUILT_IN) return BUILT_IN;
    if (v && ID_RE.test(v)) return v;
    return navigator.webdriver ? "" : BUILT_IN;
  }
  // (the page's name - the welcome page at poolmastercounter.com/ says its own: "home")
  function page() { return window.PMC_PAGE || (location.pathname.split("/").pop() || "index.html").replace(/\.html?$/, "") || "index"; }
  function here() { return location.origin + location.pathname + (screenNow !== "main" ? "#" + screenNow : ""); }
  function lang() { try { return localStorage.getItem("poolMasterCounter.language.v1") || ""; } catch (e) { return ""; } }
  function gtm() { return /^GTM-/.test(id); }
  function gtag() { window.dataLayer.push(arguments); }

  // (its script, once an ID is on: gtag.js for G-, gtm.js for GTM-; a G- ID set after another one this
  // session is configured too - each hit goes to the one on now, send_to)
  function start() {
    if (!id || started.indexOf(id) !== -1) return;
    window.dataLayer = window.dataLayer || [];
    var first = !started.length, s;
    started.push(id);
    // (no page view of Google's own, no Google signals, no ad personalisation - said as a `set` before
    // Google's script is in: its own configuration comes first and the property drops a page's `config`
    // as a duplicate - the container's Google tag's settings and the config below with it - but takes
    // this. Seen with the real tags, 2026-12-07: without it, two page views for each page.)
    if (first) gtag("set", { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
    if (gtm()) {
      window.dataLayer.push(Object.assign({ app_version: ver, ui_language: lang() }, useProps(useRecord()), { "gtm.start": Date.now(), event: "gtm.js" }));
      s = "https://www.googletagmanager.com/gtm.js?id=" + encodeURIComponent(id);
    } else {
      if (first) gtag("js", new Date());
      gtag("config", id, { send_page_view: false, page_location: here(), page_referrer: "", page_title: page(), allow_google_signals: false, allow_ad_personalization_signals: false });
      gtag("set", "user_properties", Object.assign({ app_version: ver, ui_language: lang() }, useProps(useRecord())));
      s = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    }
    var el = document.createElement("script");
    el.async = true; el.src = s;
    (document.head || document.documentElement).appendChild(el);
  }

  // (done: called once the hit is on its way - a link that leaves the page waits for it, see the clicks)
  // (never in the app's way: whatever goes wrong here stays here - a link waiting for its hit goes on)
  function track(name, params, done) {
    try {
      if (!id) return;
      // (the page's own page view first - a tap before the page is in waits for nothing)
      if (!loadSent && name !== "page_view") sendLoadView();
      start();
      var p = { page: page(), screen: screenNow, page_location: here(), page_referrer: "", page_title: screenNow === "main" ? page() : screenNow }, k, v;
      // (a word with nothing in it isn't sent - a score that couldn't be read: "(not set)" in the reports)
      for (k in params || {}) {
        if (!Object.prototype.hasOwnProperty.call(params, k)) continue;
        v = params[k];
        if (v === undefined || v === null || v === "") continue;
        p[k] = v;
      }
      addAliases(p);
      sent.push({ event: name, params: p });
      if (sent.length > 300) sent.shift();
      // (Tag Manager keeps what each push says until a later one changes it: every event's own words cleared
      // first, so a click doesn't carry the last setting's choice)
      if (gtm()) { layerPush(name, p, done); return; }
      p.send_to = id;
      if (done) { p.event_callback = done; p.event_timeout = LEAVE_WAIT_MS; }
      gtag("event", name, p);
    } catch (e) {
      if (done) setTimeout(done, 0);
    }
  }
  // (🎭 the made-up names for the codes an event carries: one code - its name; several - their names, ", " between,
  // whole names, 100 characters at most (what GA4 keeps of a word); a code with no name here - none for that word:
  // fewer names than codes would say the wrong ones)
  function addAliases(p) {
    var all = null;
    ALIASES.forEach(function (pair) {
      var refs = p[pair[0]];
      if (typeof refs !== "string" || !refs) return;
      if (all === null) {
        try { all = JSON.parse(localStorage.getItem(ALIASES_KEY) || "{}") || {}; } catch (e) { all = {}; }
        if (typeof all !== "object" || Array.isArray(all)) all = {};
      }
      var codes = refs.split(","), out = "";
      for (var i = 0; i < codes.length; i++) {
        var n = Object.prototype.hasOwnProperty.call(all, codes[i]) && typeof all[codes[i]] === "string" ? all[codes[i]] : "";
        if (!n) return;
        var next = out ? out + ", " + n : n;
        if (next.length > 100) break;
        out = next;
      }
      if (out) p[pair[1]] = out;
    });
  }
  // (an event as Tag Manager takes it: its name as `event`, its words beside)
  function layerPush(name, p, done) {
    var o = { event: name }, k;
    OWN.forEach(function (x) { o[x] = undefined; });
    for (k in p) if (Object.prototype.hasOwnProperty.call(p, k)) o[k] = p[k];
    if (done) { o.eventCallback = done; o.eventTimeout = LEAVE_WAIT_MS; }
    window.dataLayer.push(o);
  }
  // (a screen opened before the page's own page view went - an address like #leaderboard, opened as the
  // page starts: that page view says it, no second one)
  function screen(name) {
    name = String(name || "main").replace(/[^\w-]/g, "").slice(0, 40) || "main";
    if (name === screenNow) return;
    screenNow = name;
    if (loadSent) track("page_view", {});
  }
  // The page's own page view: once the page is in - its scripts run, the screen its address opens known -
  // then what an account page left to say (takePending). The scoreboard starts after its words are in
  // (js/app.js - boot), and opens the address's screen then: it holds the page view till it has
  // (holdLoadView - the release it returns), HOLD_MAX_MS at most.
  var HOLD_MAX_MS = 5000, holds = 0, domIn = false;
  function sendLoadView() {
    if (loadSent) return;
    loadSent = true;
    if (id) track("page_view", {});
    takePending();
  }
  function loadViewWhenReady() {
    if (domIn && !holds) sendLoadView();
  }
  function holdLoadView() {
    if (loadSent) return function () {};
    holds++;
    var released = false;
    var release = function () {
      if (released) return;
      released = true;
      holds--;
      loadViewWhenReady();
    };
    setTimeout(release, HOLD_MAX_MS);
    return release;
  }
  // 📊 sign_up, login, email_confirmed - left by js/account-client.js (its pages load no analytics:
  // passwords are typed there) in this browser's storage, not this tab's: an email's link opens the
  // address's confirmation in a new tab, and the scoreboard may be opened in another. Taken out before it's
  // sent - a reload, another tab, finds nothing - and sent once, if this device sends anything; a note
  // older than a week is dropped. Only which it was and when - never the address or the account.
  var PENDING_KEY = "poolMasterCounter.analyticsPending.v1", PENDING_MAX_MS = 7 * 24 * 3600 * 1000;
  var PENDING = [["sign_up", { method: "email" }], ["email_confirmed", {}], ["login", { method: "email" }]];
  function takePending() {
    var raw = null, notes = null;
    try {
      raw = localStorage.getItem(PENDING_KEY);
      if (raw === null) return;
      localStorage.removeItem(PENDING_KEY);
      notes = JSON.parse(raw);
    } catch (e) { return; }
    if (!notes || typeof notes !== "object" || !id) return;
    PENDING.forEach(function (ev) {
      var at = notes[ev[0]];
      if (typeof at === "number" && Date.now() - at >= 0 && Date.now() - at < PENDING_MAX_MS) track(ev[0], ev[1]);
    });
  }

  // ---- what a control is called, and where it is ----
  function norm(s) { return String(s).replace(/\d+/g, "#").slice(0, 100); }
  function classOf(el) { var c = el.getAttribute("class"); return typeof c === "string" ? c : ""; }
  // (the panel, page, sheet or dialog round it - by its id)
  function areaOf(el) {
    for (var e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (e.id && (/^(SECTION|DIALOG|HEADER|ASIDE|NAV|MAIN|FOOTER)$/.test(e.tagName) || /(^|[\s-])(panel|page|modal|overlay|sheet|dialog|popup|menu)(\s|$)/.test(classOf(e)))) return norm(e.id); // (not a panel's body)
    }
    return page();
  }
  // (its words' key - on it, or on what's inside it)
  function wordsOf(el) {
    var k = el.getAttribute("data-i18n") || el.getAttribute("data-i18n-html") || el.getAttribute("data-i18n-aria-label");
    if (k) return k;
    var c = el.querySelector && el.querySelector("[data-i18n],[data-i18n-html]");
    return c ? c.getAttribute("data-i18n") || c.getAttribute("data-i18n-html") : "";
  }
  var PLAIN = /^(btn|btn-[a-z]+|small|large|active|selected|hidden|on|off|open|primary|secondary|ghost|danger|is-[\w-]+|has-[\w-]+)$/;
  function controlOf(el) {
    if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return norm(el.id);
    var mk = el.getAttribute("data-menu-key");
    if (mk) return "menu:" + norm(mk);
    if (el.type === "radio" && el.name) return "radio:" + norm(el.name);
    var w = wordsOf(el);
    if (w) return "words:" + norm(w);
    var cls = classOf(el).split(/\s+/).filter(function (c) { return c && !PLAIN.test(c); })[0];
    return (cls ? norm(cls) : el.tagName.toLowerCase()) + "@" + areaOf(el);
  }
  // (a click's own event name, in GA4's form: a letter first, then letters, digits and _, 40 at most -
  // only for an id or a menu key, whatever has digits in it ("#" by now) or comes from the code is ui_click)
  function clickName(control) {
    var m = /^menu:menu\.([A-Za-z]+)$/.exec(control), base;
    if (m) base = "menu_" + m[1];
    else if (/^[A-Za-z][\w-]*$/.test(control)) base = control.replace(/^btn-/, "");
    else return "ui_click";
    base = base.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    return base ? ("click_" + base).slice(0, 40).replace(/_+$/, "") : "ui_click";
  }

  var CLICKS = "button, a[href], [role=button], [role=tab], [role=menuitem], [role=switch], summary, .panel-summary, [data-menu-key], canvas";
  // A link that leaves the page in this tab (the welcome page's ▶ Play, 👤 Your account): the page would be
  // gone before Google's batch goes, so the click waits for its hit - LEAVE_WAIT_MS at most (a blocker
  // that keeps gtag.js out never answers) - then goes. A new tab, a download, a modifier key, a # link: as ever.
  var LEAVE_WAIT_MS = 600;
  function leavesPage(a, ev) {
    if (ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return false;
    if ((a.getAttribute("target") || "_self") !== "_self" || a.hasAttribute("download")) return false;
    var u;
    try { u = new URL(a.href, location.href); } catch (e) { return false; }
    if (!/^https?:$/.test(u.protocol)) return false;
    return !(u.origin === location.origin && u.pathname === location.pathname && u.search === location.search);
  }
  document.addEventListener("click", function (ev) {
    if (!id) return;
    var el = ev.target && ev.target.closest ? ev.target.closest(CLICKS) : null;
    if (!el) return;
    var p = { control: controlOf(el), area: areaOf(el) }, ex = el.getAttribute("aria-expanded");
    if (ex === "true" || ex === "false") p.opening = ex === "false" ? "yes" : "no"; // (a toggle, before it acts)
    if (el.tagName === "A" && leavesPage(el, ev)) {
      ev.preventDefault();
      var href = el.href, gone = false;
      var go = function () { if (!gone) { gone = true; location.href = href; } };
      track(clickName(p.control), p, go);
      setTimeout(go, LEAVE_WAIT_MS);
      return;
    }
    track(clickName(p.control), p);
  }, true);
  // (a value only when it's a code: lower case, no date or long number in it - a player's id has both, a
  // name a capital)
  var CODE = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
  function code(v) { v = String(v); return CODE.test(v) && !/\d{4}/.test(v) && v.length <= 40 ? v : ""; }
  document.addEventListener("change", function (ev) {
    var el = ev.target;
    if (!id || !el || !el.tagName) return;
    var t = String(el.type || "").toLowerCase(), p = { control: controlOf(el), area: areaOf(el) }, v = "";
    if (t === "radio" && !el.checked) return;
    if (t === "checkbox") v = el.checked ? "on" : "off";
    else if (t === "range") v = String(Number(el.value));
    else if (t === "radio" || el.tagName === "SELECT") v = code(el.value);
    if (v) p.choice = v;
    track("setting_change", p);
  }, true);

  function set(v) {
    v = String(v || "").trim().toUpperCase();
    if (v && !ID_RE.test(v)) return false;
    try { localStorage.setItem(KEY, v || "off"); } catch (e) { return false; }
    var was = id;
    id = v;
    // (turned on here: a page view for the new ID - before the page is in, its own page view is that)
    if (id && id !== was && loadSent) track("page_view", {});
    return true;
  }

  // ⚠️ app_error: an error in this site's own code nobody caught - once a page, its kind only (never its
  // words: they can carry what's on the screen); a browser add-on's errors aren't the app's
  var scriptErrorSent = false;
  window.addEventListener("error", function (ev) {
    try {
      if (scriptErrorSent || !id || !ev || !ev.filename || ev.filename.indexOf(location.origin + "/") !== 0) return;
      scriptErrorSent = true;
      track("app_error", { kind: "script_error" });
    } catch (e) {}
  });

  id = read();
  // (the page's own page view once the page is in - see sendLoadView)
  var domReady = function () { setTimeout(function () { domIn = true; loadViewWhenReady(); }, 0); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", domReady);
  else domReady();
  // ---- 🙋 real use: app_used, and who it is (see the top) ----
  // { ref: "u…", first: the first pool day of real use, days: how many, last: the latest, kinds: today's sent }
  var USE_KEY = "poolMasterCounter.analyticsUse.v1", POOL_DAY_HOUR = 5;
  var USE_KINDS = ["single_game", "race", "points", "tournament", "league", "winner_stays", "bar", "teams", "rotating_teams", "club", "camera", "recording"];
  var USE_PARAMS = ["game_type", "race_target", "via"];
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // (the pool day a moment is in - "2026-12-28" from 5 a.m. that day to 5 a.m. the next, as the scoreboard's)
  function poolDay(t) { var d = new Date(t - POOL_DAY_HOUR * 3600000); return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function useRecord() {
    var r = null;
    try { r = JSON.parse(localStorage.getItem(USE_KEY) || "null"); } catch (e) {}
    return r && typeof r === "object" && /^u[a-z0-9]{8}$/.test(r.ref) && /^\d{4}-\d\d-\d\d$/.test(r.first) && r.days >= 1 && Array.isArray(r.kinds) ? r : null;
  }
  function newRef() {
    var abc = "abcdefghijklmnopqrstuvwxyz0123456789", bytes = new Uint8Array(8), ref = "u", i;
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
    else for (i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
    for (i = 0; i < 8; i++) ref += abc.charAt(bytes[i] % 36);
    return ref;
  }
  function useProps(r) {
    if (!r) return {};
    return { user_ref: r.ref, user_type: r.first === poolDay(Date.now()) ? "new" : "returning", use_days: r.days, first_use_month: r.first.slice(0, 7) };
  }
  function used(kind, params) {
    try {
      if (!id || USE_KINDS.indexOf(kind) === -1) return;
      var today = poolDay(Date.now()), r = useRecord();
      if (!r) r = { ref: newRef(), first: today, days: 0, last: "", kinds: [] };
      if (r.last !== today) { r.days += 1; r.last = today; r.kinds = []; }
      if (r.kinds.indexOf(kind) !== -1) return; // (sent already today)
      r.kinds.push(kind);
      // (kept first: a browser that can't keep it would send the same use again and again)
      try { localStorage.setItem(USE_KEY, JSON.stringify(r)); } catch (e) { return; }
      start();
      var props = useProps(r);
      if (gtm()) window.dataLayer.push(props);
      else gtag("set", "user_properties", props);
      var p = { use_kind: kind, new_user: r.first === today ? "yes" : "no", use_day: r.days };
      USE_PARAMS.forEach(function (k) { if (params && params[k] !== undefined) p[k] = params[k]; });
      track("app_used", p);
    } catch (e) {}
  }

  window.PMCAnalytics = { id: function () { return id; }, set: set, builtIn: BUILT_IN, track: track, screen: screen, holdLoadView: holdLoadView, used: used, sent: sent };
})();
