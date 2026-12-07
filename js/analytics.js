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
//   (js/app.js - analyticsPlayerRef), never a name or the app's own id.
// Every hit's address is the page's own and its screen's name - never the part after # as it stands (a
// player's page has their name there) - with no referrer, no Google signals, no ad personalisation.
//
// window.PMCAnalytics: { id() (the ID on now, or ""), set(id) (true - "" turns it off - or false: not an
//   ID), builtIn, track(name, params), screen(name), sent (tests: what went, newest last) }
(function () {
  "use strict";
  // The built-in: the site's own Tag Manager container since 2026-12-07 (the owner: "i need you to access my
  // GTM and set it up for me" - its tag "GTM-TCHN9LWS"). Its Google tag sends to the GA4 property
  // G-NJD8BS0WKW, and one GA4 event tag sends every event below with its words - the only way in, so
  // nothing is counted twice. A device that kept the old built-in GA4 ID takes the container instead.
  var KEY = "poolMasterCounter.analyticsId.v1", ID_RE = /^(G|GTM)-[A-Z0-9]{4,14}$/, BUILT_IN = "GTM-TCHN9LWS", OLD_BUILT_IN = "G-NJD8BS0WKW";
  var ver = ((document.currentScript && document.currentScript.src || "").match(/[?&]v=([\w-]+)/) || [])[1] || "";
  var id = "", started = [], screenNow = "main", sent = [];
  var OWN = ["control", "area", "opening", "choice", "game_type", "unit", "target", "team", "rotating_teams", "via", "mode", "player_ref", "won_race", "players_now"];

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
    if (gtm()) {
      window.dataLayer.push({ app_version: ver, ui_language: lang(), "gtm.start": Date.now(), event: "gtm.js" });
      s = "https://www.googletagmanager.com/gtm.js?id=" + encodeURIComponent(id);
    } else {
      if (first) gtag("js", new Date());
      gtag("config", id, { send_page_view: false, page_location: here(), page_referrer: "", page_title: page(), allow_google_signals: false, allow_ad_personalization_signals: false });
      gtag("set", "user_properties", { app_version: ver, ui_language: lang() });
      s = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    }
    var el = document.createElement("script");
    el.async = true; el.src = s;
    (document.head || document.documentElement).appendChild(el);
  }

  // (done: called once the hit is on its way - a link that leaves the page waits for it, see the clicks)
  function track(name, params, done) {
    if (!id) return;
    start();
    var p = { page: page(), screen: screenNow, page_location: here(), page_referrer: "", page_title: screenNow === "main" ? page() : screenNow }, k;
    for (k in params || {}) if (Object.prototype.hasOwnProperty.call(params, k)) p[k] = params[k];
    sent.push({ event: name, params: p });
    if (sent.length > 300) sent.shift();
    // (Tag Manager keeps what each push says until a later one changes it: every event's own words cleared
    // first, so a click doesn't carry the last setting's choice)
    if (gtm()) { layerPush(name, p, done); return; }
    p.send_to = id;
    if (done) { p.event_callback = done; p.event_timeout = LEAVE_WAIT_MS; }
    gtag("event", name, p);
  }
  // (an event as Tag Manager takes it: its name as `event`, its words beside)
  function layerPush(name, p, done) {
    var o = { event: name }, k;
    OWN.forEach(function (x) { o[x] = undefined; });
    for (k in p) if (Object.prototype.hasOwnProperty.call(p, k)) o[k] = p[k];
    if (done) { o.eventCallback = done; o.eventTimeout = LEAVE_WAIT_MS; }
    window.dataLayer.push(o);
  }
  function screen(name) {
    name = String(name || "main").replace(/[^\w-]/g, "").slice(0, 40) || "main";
    if (name === screenNow) return;
    screenNow = name;
    track("page_view", {});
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
    if (id && id !== was) track("page_view", {});
    return true;
  }

  id = read();
  if (id) track("page_view", {});
  window.PMCAnalytics = { id: function () { return id; }, set: set, builtIn: BUILT_IN, track: track, screen: screen, sent: sent };
})();
