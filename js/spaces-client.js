// 👥 Shared sessions (2026-12-06, the owner: "...the capability to create names sessions, these should be able
// to permit access to players, the session creator should be the session manager or can name sub managers for
// helping manage session ... permission to be manager should be requested to either session owner or to me
// lucas1313@gmail.com site manager. I would like to have a special page to manage all managers and sessions,
// the session manager needs a player management access for their own players"): what manage.html (my
// sessions) and admin.html (the site manager's page) share, on top of js/account-client.js. The backend says
// "space" (/api/account/spaces/*, /api/account/admin/*); these pages say "session". The contract:
// docs/sessions-api.md.
// - Everything shown here was typed by somebody else - session names, user names, emails, player names,
//   email hints: it goes into the page as text only (textContent, createElement, option.value), never
//   innerHTML, never into an address, a selector or a style. A name inside a sentence is its own <bdi>
//   (bold), so a right-to-left name can't turn the sentence round and a name can't pass for the sentence's
//   own words.
// - Nothing goes into the page's address: no session id, no email, no invite code. Back and Forward between
//   the list and a session go through history.state (the address stays /manage or /admin).
// - Who may do what is the backend's to decide, on every request: the buttons a role can't use aren't drawn,
//   and a 403 that comes anyway is said in words and the session read again (the role may have changed).
// - No polling: read when the page opens, after each change, and on 🔄 Refresh.
// - Anything that takes something away (remove, leave, deny, revoke, decline, a new code, hand over,
//   delete) asks first, in the page (never window.confirm): delete has the session's name typed.
//
// window.PMCSpaces: {
//   el(tag, cls, text), add(parent, ...children), who(name) (a name for sentence()), say(el, key, english, vars),
//   sentence(el, key, english, vars) (who() values in <bdi>), sayAttr(el, attr, key, english, vars),
//   words(err, ctx) → [key, english, vars], note(statusEl, kind, words), busy(btn, on), day(ms), moment(ms),
//   roleBadge(role), stateBadge(status), personName(p), eventLine(event) → <li>, confirm(placeAfter, opts),
//   closeConfirm(), toSignIn(), spaceId(id) → id|null, path(...segments), onLanguage (a page's own, after the words),
//   panel(card, opts) → { open(id, note), reload(), note(kind, words), view(), id() }
// }
(function () {
  "use strict";
  var A = window.PMCAccount;
  var STATE_KEY = "poolMasterCounter.state.v2"; // the scoreboard's own state (js/app.js) - its players[].name
  var LOCALES = { english: "en", french: "fr", spanish: "es", tagalog: "fil", cantonese: "zh-HK" };
  var seq = 0;

  function T(key, english, vars) { return key ? A.T(key, english, vars) : String(english).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : m; }); }

  // ---- the page, as text only ----
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function add(parent) {
    for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]);
    return parent;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function button(cls, key, english) {
    var b = say(el("button", cls), key, english);
    b.type = "button";
    return b;
  }
  // a name to go into a sentence (drawn bold, in its own <bdi>)
  function who(name) { return { who: name === null || name === undefined ? "" : String(name) }; }
  // words of these pages' own to go into a sentence (translated as it's drawn)
  function words_(key, english) { return { t: [key, english] }; }
  function plain(vars) {
    if (!vars) return vars;
    var out = {};
    Object.keys(vars).forEach(function (k) { var v = vars[k]; out[k] = v && typeof v === "object" ? (v.t ? T(v.t[0], v.t[1]) : v.who) : v; });
    return out;
  }
  function draw(node) {
    var m = node.__mt;
    if (!m) return;
    if (!m[3]) { node.textContent = T(m[0], m[1], plain(m[2])); return; }
    // (the sentence with its {{blanks}} - each name its own element, the words around it text)
    var tpl = T(m[0], m[1]), re = /\{\{(\w+)\}\}/g, last = 0, x;
    clear(node);
    while ((x = re.exec(tpl))) {
      if (x.index > last) node.appendChild(document.createTextNode(tpl.slice(last, x.index)));
      var v = m[2] && Object.prototype.hasOwnProperty.call(m[2], x[1]) ? m[2][x[1]] : undefined;
      if (v && typeof v === "object" && v.t) node.appendChild(document.createTextNode(T(v.t[0], v.t[1])));
      else if (v && typeof v === "object") node.appendChild(el("bdi", "who", v.who));
      else node.appendChild(document.createTextNode(v === undefined || v === null ? x[0] : String(v)));
      last = re.lastIndex;
    }
    if (last < tpl.length) node.appendChild(document.createTextNode(tpl.slice(last)));
  }
  function say(node, key, english, vars) { node.__mt = [key, english, vars, false]; draw(node); return node; }
  function sentence(node, key, english, vars) {
    if (Array.isArray(key)) { vars = key[2]; english = key[1]; key = key[0]; }
    node.__mt = [key, english, vars, true];
    draw(node);
    return node;
  }
  function sayAttr(node, attr, key, english, vars) {
    (node.__mtAttr = node.__mtAttr || {})[attr] = [key, english, vars];
    node.setAttribute(attr, T(key, english, plain(vars)));
    return node;
  }
  // the words again in the user's language once its file is in (js/camera-i18n.js → account-client.js)
  function relabel() {
    Array.prototype.forEach.call(document.querySelectorAll("*"), function (n) {
      if (n.__mt) draw(n);
      if (n.__mtAttr) Object.keys(n.__mtAttr).forEach(function (a) { var m = n.__mtAttr[a]; n.setAttribute(a, T(m[0], m[1], plain(m[2]))); });
    });
    if (typeof window.PMCSpaces.onLanguage === "function") window.PMCSpaces.onLanguage();
  }
  A.onLanguage = relabel;

  // ---- dates (the browser's own way of writing them, in the page's language) ----
  function locale() { return LOCALES[window.PMCCameraI18n && window.PMCCameraI18n.code] || "en"; }
  function fmt(ms, o) {
    if (typeof ms !== "number" || !isFinite(ms)) return "";
    try { return new Date(ms).toLocaleString(locale(), o); } catch (e) { return new Date(ms).toISOString().slice(0, 10); }
  }
  function day(ms) { return fmt(ms, { year: "numeric", month: "short", day: "numeric" }); }
  function moment(ms) { return fmt(ms, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }

  // ---- roles, states ----
  var ROLES = {
    owner: ["manage.roleOwner", "Owner"],
    manager: ["manage.roleManager", "Manager"],
    player: ["manage.rolePlayer", "Player"]
  };
  function roleBadge(role) {
    var w = Object.prototype.hasOwnProperty.call(ROLES, role) ? ROLES[role] : null;
    return w ? say(el("span", "badge role-" + role), w[0], w[1]) : null;
  }
  var STATES = {
    pending: ["manage.statePending", "Waiting", "pending"],
    approved: ["manage.stateApproved", "Approved", "approved"],
    denied: ["manage.stateDenied", "Turned down", "denied"],
    cancelled: ["manage.stateCancelled", "Taken back", "other"],
    superseded: ["manage.stateSuperseded", "No longer needed", "other"],
    // (✉️ an invitation asked of a manager by email)
    accepted: ["manage.stateAccepted", "Added", "approved"],
    declined: ["manage.stateDenied", "Turned down", "denied"],
    expired: ["manage.stateExpired", "Expired", "other"]
  };
  function stateBadge(status) {
    var w = Object.prototype.hasOwnProperty.call(STATES, status) ? STATES[status] : null;
    return w ? say(el("span", "badge state-" + w[2]), w[0], w[1]) : null;
  }
  // a person as the backend has them ({ name, email }): their name, else their email
  function personName(p) {
    if (!p || typeof p !== "object") return "";
    return typeof p.name === "string" && p.name ? p.name : typeof p.email === "string" ? p.email : "";
  }

  // ---- the backend's answers in words ----
  var WORDS = {
    forbidden: ["manage.errForbidden", "Your role in this Club doesn't allow that."],
    cannot_decide_own_request: ["manage.errOwnRequest", "Someone else has to answer your own request."],
    not_found: ["manage.errNotFound", "That isn't there any more - it may have been answered, removed or deleted."],
    conflict: ["manage.errConflict", "Something changed in the meantime. Here's how it stands now - please try again."],
    not_pending: ["manage.errNotPending", "That was already answered."],
    already_member: ["manage.errAlreadyMember", "You're already in this Club."],
    owner_must_transfer: ["manage.errOwnerMustTransfer", "You own this Club: hand it over to another member, or delete it, before leaving."],
    limit_reached: ["manage.errLimit", "That goes over a limit (Clubs, members or requests waiting). Take something away first, or try again later."],
    origin_not_allowed: ["manage.errOrigin", "Changes can only be made from Pool Master Counter's own pages."],
    busy: ["manage.errBusy", "Busy right now. Please try again in a moment."],
    storage_full: ["manage.errStorageFull", "The online database is full. Please tell the site manager."]
  };
  function words(err, ctx) {
    var code = err && err.error;
    if (code === "already_member" && ctx === "manager") return ["manage.errAlreadyManager", "You already manage this Club."];
    if (code === "not_found" && (ctx === "code" || err.field === "inviteCode")) return ["manage.errNoSuchCode", "No Club has this invite code. Check it, or ask for a new one."];
    if (code === "conflict" && err.field === "playerName") return ["manage.errPlayerTaken", "That player name is already linked to another member."];
    if (code === "invalid_input") {
      if (err.field === "name") return ["manage.errName", "Use 1 to 80 characters for the name (letters, numbers, spaces and emoji)."];
      if (err.field === "playerName") return ["manage.errPlayerName", "Use 1 to 80 characters for the player name."];
      if (err.field === "email" || err.field === "managerEmail") return ["acct.errEmailInvalid", "Enter an email address like name@example.com."];
      if (err.field === "inviteCode") return ["manage.errCodeFormat", "Type the invite code as you were given it."];
    }
    if (code && Object.prototype.hasOwnProperty.call(WORDS, code)) return WORDS[code];
    return A.message(err); // (network, too many tries, server error, no accounts here...)
  }
  // a status line: kind "ok", "error" or "info"; nothing to say: emptied
  function note(statusEl, kind, w) {
    if (!statusEl) return;
    if (!w) { statusEl.__mt = null; statusEl.textContent = ""; statusEl.className = "status"; return; }
    statusEl.className = "status " + kind;
    sentence(statusEl, w[0], w[1], w[2]);
  }
  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = !!on;
    if (on) btn.setAttribute("aria-busy", "true"); else btn.removeAttribute("aria-busy");
  }
  function signedOut(r) { return r.status === 401 || (r.error && (r.error.error === "not_signed_in" || r.error.error === "email_not_verified")); }
  // not signed in (or signed out meanwhile): sign in, then back here - the path alone, never a query
  function toSignIn() { location.replace(A.page("signin") + "?next=" + encodeURIComponent(location.pathname)); }
  // an id the backend gave, checked before it goes into a request's path
  function spaceId(id) { return typeof id === "string" && /^[A-Za-z0-9_-]{24}$/.test(id) ? id : null; }
  function isId(id) { return typeof id === "string" && /^[0-9a-f-]{36}$/.test(id); }
  function path() { return Array.prototype.map.call(arguments, function (s) { return encodeURIComponent(String(s)); }).join("/"); }
  function norm(s) { return String(s || "").normalize("NFC").trim().replace(/\s+/g, " "); }
  function chars(s) { return Array.from(s).length; }

  // ---- "are you sure?", in the page, right after placeAfter (one at a time) ----
  // opts: { words: [key, english, vars], yes: [key, english], danger (true unless false), typeName (the text to
  //   type first), onYes() → Promise }
  var openBox = null;
  function closeConfirm() {
    if (openBox && openBox.parentNode) openBox.parentNode.removeChild(openBox);
    openBox = null;
  }
  function confirmBox(placeAfter, o) {
    var back = document.activeElement;
    closeConfirm();
    var box = el("form", "confirm" + (o.danger === false ? " calm" : ""));
    box.method = "post";
    box.noValidate = true;
    var id = "confirm" + (++seq);
    var q = sentence(el("p"), o.words);
    q.id = id;
    box.setAttribute("role", "group");
    box.setAttribute("aria-labelledby", id);
    box.appendChild(q);
    var input = null;
    if (o.typeName !== undefined) {
      var f = el("div", "field");
      var lab = say(el("label"), "manage.typeNameLabel", "Type the Club's name to confirm");
      input = el("input");
      input.type = "text";
      input.id = id + "-name";
      input.autocomplete = "off";
      input.spellcheck = false;
      lab.htmlFor = input.id;
      add(f, lab, input);
      box.appendChild(f);
    }
    var row = el("div", "row-actions");
    var yes = say(el("button", o.danger === false ? "small-btn go" : "danger-solid"), o.yes[0], o.yes[1]);
    yes.type = "submit";
    var no = button("small-btn", "manage.cancel", "Cancel");
    add(row, yes, no);
    box.appendChild(row);
    var matches = function () { return !input || norm(input.value).toLowerCase() === norm(o.typeName).toLowerCase(); };
    if (input) {
      yes.disabled = true;
      input.addEventListener("input", function () { yes.disabled = !matches(); });
    }
    var done = function () {
      closeConfirm();
      if (back && back.isConnected && back.focus) back.focus();
    };
    no.addEventListener("click", done);
    box.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { ev.preventDefault(); done(); } });
    box.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (yes.disabled || !matches()) return;
      busy(yes, true);
      no.disabled = true;
      Promise.resolve().then(o.onYes).then(function () { if (openBox === box) closeConfirm(); }, function (e) {
        closeConfirm();
        setTimeout(function () { throw e; });
      });
    });
    placeAfter.parentNode.insertBefore(box, placeAfter.nextSibling);
    openBox = box;
    (input || yes).focus();
    return box;
  }

  // ---- an audit event, in words ----
  var EVENTS = {
    space_created: ["manage.evCreated", "{{actor}} created the Club"],
    space_renamed: ["manage.evRenamed", "{{actor}} renamed the Club"],
    space_deleted: ["manage.evDeleted", "{{actor}} deleted the Club"],
    space_restored: ["manage.evRestored", "{{actor}} restored the Club"],
    space_purged: ["manage.evPurged", "The Club was removed for good"],
    invite_code_regenerated: ["manage.evNewCode", "{{actor}} made a new invite code"],
    owner_transferred: ["manage.evTransferred", "{{actor}} handed the Club over to {{target}}"],
    member_removed: ["manage.evRemoved", "{{actor}} removed {{target}}"],
    member_left: ["manage.evLeft", "{{actor}} left the Club"],
    request_cancelled: ["manage.evRequestCancelled", "{{actor}} took back a request"],
    invite_accepted: ["manage.evInviteAccepted", "{{actor}} accepted an invitation"],
    invite_declined: ["manage.evInviteDeclined", "{{actor}} declined an invitation"],
    invite_revoked: ["manage.evInviteRevoked", "{{actor}} took back an email invitation"],
    player_linked: ["manage.evLinked", "{{actor}} linked {{target}} to a player name"],
    player_unlinked: ["manage.evUnlinked", "{{actor}} took away {{target}}'s player name"],
    // (2026-12-07: in with the code at once; "add me" asked of a manager by email)
    member_joined: ["manage.evJoined", "{{actor}} joined with the invite code"],
    invite_request_created: ["manage.evRequestAsked", "{{actor}} asked a manager by email to be added"],
    invite_request_accepted: ["manage.evRequestAdded", "{{actor}} added {{target}}, who asked by email"],
    invite_request_declined: ["manage.evRequestDeclined", "{{actor}} turned down {{target}}'s request by email"],
    invite_request_cancelled: ["manage.evRequestTakenBack", "{{actor}} took back a request sent by email"]
  };
  var BY_DETAIL = {
    member_role_changed: { "player->manager": ["manage.evMadeManager", "{{actor}} made {{target}} a manager"], "manager->player": ["manage.evMadePlayer", "{{actor}} made {{target}} a player"] },
    request_created: { join: ["manage.evAskedJoin", "{{actor}} asked to join"], manager: ["manage.evAskedManager", "{{actor}} asked to be a manager"] },
    request_approved: { join: ["manage.evApprovedJoin", "{{actor}} let {{target}} join"], manager: ["manage.evApprovedManager", "{{actor}} made {{target}} a manager, as asked"] },
    request_denied: { join: ["manage.evDeniedJoin", "{{actor}} turned down {{target}}'s request to join"], manager: ["manage.evDeniedManager", "{{actor}} turned down {{target}}'s request to be a manager"] },
    invite_created: { player: ["manage.evInvitedPlayer", "{{actor}} invited someone by email as a player"], manager: ["manage.evInvitedManager", "{{actor}} invited someone by email as a manager"] }
  };
  function eventLine(ev) {
    var li = el("li");
    var type = ev && typeof ev.type === "string" ? ev.type : "";
    var detail = ev && typeof ev.detail === "string" ? ev.detail : "";
    var w = Object.prototype.hasOwnProperty.call(EVENTS, type) ? EVENTS[type]
      : Object.prototype.hasOwnProperty.call(BY_DETAIL, type) && Object.prototype.hasOwnProperty.call(BY_DETAIL[type], detail) ? BY_DETAIL[type][detail] : null;
    var someone = function (p) { var n = personName(p); return n ? who(n) : words_("manage.someone", "Someone"); };
    var line = el("span");
    if (w) sentence(line, w[0], w[1], { actor: someone(ev.actor), target: someone(ev.target) });
    else line.textContent = type; // (a kind this page doesn't know yet: its name, as text)
    li.appendChild(line);
    if (ev && ev.viaSiteManager) li.appendChild(say(el("span", "muted small"), "manage.evViaSite", "(as the site manager)"));
    var t = el("time", null, moment(ev && ev.at));
    if (ev && typeof ev.at === "number") t.dateTime = new Date(ev.at).toISOString();
    li.appendChild(t);
    return li;
  }

  // ---- what a session's players are called on its scoreboard: the "players" of its state document ----
  // (a value written by another manager's app: only its players' names are read, checked one by one)
  function rosterNames(value) {
    var state = value;
    for (var i = 0; i < 2 && typeof state === "string"; i++) {
      try { state = JSON.parse(state); } catch (e) { return []; }
    }
    if (!state || typeof state !== "object" || Array.isArray(state) || !Object.prototype.hasOwnProperty.call(state, "players")) return [];
    var list = state.players, seen = Object.create(null), out = [];
    if (!Array.isArray(list)) return [];
    list.slice(0, 2000).forEach(function (p) {
      var n = p && typeof p === "object" && typeof p.name === "string" ? norm(p.name) : "";
      if (!n || chars(n) > 80 || /[\u0000-\u001f\u007f]/.test(n)) return;
      var k = n.toLowerCase();
      if (seen[k]) return;
      seen[k] = true;
      out.push(n);
    });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }
  // ---- a session's contacts: the managers-only document the app keeps them in (js/app.js CONTACTS_KEY under
  // cloud-sync's "private:"), name → { email, phone, … } - another manager's app wrote it: each entry checked, only a
  // plain name and a plausible address kept ----
  var CONTACTS_DOC = "private:poolMasterCounter.contacts.v1";
  var EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]+$/;
  function contactList(value) {
    var map = value;
    for (var i = 0; i < 2 && typeof map === "string"; i++) {
      try { map = JSON.parse(map); } catch (e) { return []; }
    }
    if (!map || typeof map !== "object" || Array.isArray(map)) return [];
    var seen = Object.create(null), out = [];
    Object.keys(map).slice(0, 2000).forEach(function (raw) {
      if (/^(__proto__|constructor|prototype)$/.test(raw)) return;
      var entry = map[raw], name = norm(raw);
      var email = entry && typeof entry === "object" && typeof entry.email === "string" ? entry.email.trim() : "";
      var phone = entry && typeof entry === "object" && typeof entry.phone === "string" ? norm(entry.phone) : "";
      if (!name || chars(name) > 80 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(name)) return;
      // (2026-12-07: a contact with no email, or one that isn't an address, is still a player to add - by name)
      if (!email || email.length > 254 || !EMAIL_RE.test(email)) email = "";
      if (!/^[0-9+().\- ]{3,30}$/.test(phone)) phone = "";
      if (seen[name.toLowerCase()]) return;
      seen[name.toLowerCase()] = true;
      out.push({ name: name, email: email, phone: phone });
    });
    return out.sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  // a document's value; a big one written in parts (the contract's $pmcParts) put back together
  function readDoc(id, key) {
    return A.api("POST", path("spaces", id, "docs", "get"), { keys: [key] }).then(function (r) {
      if (!r.ok) return null;
      var d = Array.isArray(r.data.docs) ? r.data.docs[0] : null;
      if (!d || d.key !== key || d.deleted) return null;
      var v = d.value, parts = v && typeof v === "object" && !Array.isArray(v) ? v.$pmcParts : null;
      if (!parts) return v;
      if (!parts || parts.v !== 1 || typeof parts.gen !== "string" || !/^[A-Za-z0-9]{8,64}$/.test(parts.gen) ||
          !(parts.count >= 1 && parts.count <= 40 && Math.floor(parts.count) === parts.count) || typeof parts.length !== "number") return null;
      var keys = [];
      for (var i = 0; i < parts.count; i++) keys.push(key + ":part:" + parts.gen + ":" + i);
      var got = Object.create(null);
      var ask = function (left, tries) {
        if (!left.length) return Promise.resolve(true);
        if (tries > parts.count) return Promise.resolve(false);
        return A.api("POST", path("spaces", id, "docs", "get"), { keys: left }).then(function (pr) {
          if (!pr.ok || !Array.isArray(pr.data.docs)) return false;
          pr.data.docs.forEach(function (doc) { if (doc && typeof doc.key === "string" && typeof doc.value === "string" && !doc.deleted) got[doc.key] = doc.value; });
          return ask(left.filter(function (k) { return got[k] === undefined && (pr.data.omitted || []).indexOf(k) !== -1; }), tries + 1);
        });
      };
      return ask(keys, 0).then(function () {
        if (!keys.every(function (k) { return got[k] !== undefined; })) return null;
        var text = keys.map(function (k) { return got[k]; }).join("");
        if (text.length !== parts.length) return null;
        try { return JSON.parse(text); } catch (e) { return null; }
      });
    });
  }

  // ---- ➕ players put straight on a Club's list (2026-12-07, the owner: "As a club manager i need to be able to add
  // players to the club, either from the contact list, even if they don't have email or phone number, or just type
  // their name in the add player"): the Club's list is the "players" of its scoreboard state document, so a name
  // goes there as the app's own Add would put it (js/app.js addPlayer: off the table, no team) - with the day it
  // was added, and out of the removed and hidden names - in one all-or-nothing write on the versions just read.
  // A scoreboard open in the Club takes it in like any other device's change (js/cloud-sync.js merges players
  // one by one). Nobody needs an account, an email or a phone number to be on the list. ----
  var ADDED_KEY = "poolMasterCounter.playerAdded.v1", REMOVED_KEY = "poolMasterCounter.removedPlayers.v1", HIDDEN_KEY = "poolMasterCounter.graveyardPlayers.v1";
  var MAX_DOC_BYTES = 1400000, PART_CHARS = 400000, PLAYER_NAME_MAX = 40, ROSTER_MAX = 2000;
  // a name as the scoreboard writes it: one space between words, each word's first letter a capital
  function playerNameOf(text) {
    return norm(text).replace(/\S+/g, function (w) { return w.charAt(0).toUpperCase() + w.slice(1); });
  }
  function nameKey(n) { return norm(n).toLowerCase(); }
  function utf8Length(text) {
    try { return new TextEncoder().encode(text).length; } catch (e) { return text.length * 3; }
  }
  // → Promise<{ key: { there, version, value (parsed), asText, parts: [{ key, version }] } } | { error: r }>
  function readDocsForWrite(id, keys) {
    return A.api("POST", path("spaces", id, "docs", "get"), { keys: keys }).then(function (r) {
      if (!r.ok || !Array.isArray(r.data.docs)) return { error: r };
      var out = Object.create(null), jobs = [];
      keys.forEach(function (k) { out[k] = { there: false, version: 0, value: null, asText: true, parts: [] }; });
      r.data.docs.forEach(function (d) {
        if (!d || typeof d.key !== "string" || !out[d.key]) return;
        var o = out[d.key];
        o.version = typeof d.version === "number" ? d.version : 0;
        if (d.deleted) return;
        var v = d.value, m = v && typeof v === "object" && !Array.isArray(v) ? v.$pmcParts : null;
        var take = function (value) {
          o.asText = typeof value === "string";
          if (o.asText) { try { value = JSON.parse(value); } catch (e) { value = null; } }
          if (value && typeof value === "object") { o.there = true; o.value = value; }
          else o.bad = true;
        };
        if (!m) { take(v); return; }
        if (m.v !== 1 || typeof m.gen !== "string" || !/^[A-Za-z0-9]{8,64}$/.test(m.gen) || !(m.count >= 1 && m.count <= 40 && Math.floor(m.count) === m.count) || typeof m.length !== "number") { o.bad = true; return; }
        var partKeys = [];
        for (var i = 0; i < m.count; i++) partKeys.push(d.key + ":part:" + m.gen + ":" + i);
        jobs.push(A.api("POST", path("spaces", id, "docs", "get"), { keys: partKeys }).then(function (pr) {
          var got = Object.create(null);
          if (pr.ok && Array.isArray(pr.data.docs)) pr.data.docs.forEach(function (doc) {
            if (doc && typeof doc.key === "string" && typeof doc.value === "string" && !doc.deleted) { got[doc.key] = doc.value; o.parts.push({ key: doc.key, version: doc.version }); }
          });
          var text = partKeys.map(function (k) { return got[k] === undefined ? "" : got[k]; }).join("");
          if (!partKeys.every(function (k) { return got[k] !== undefined; }) || text.length !== m.length) { o.bad = true; return; }
          var whole = null;
          try { whole = JSON.parse(text); } catch (e) { o.bad = true; return; }
          take(whole);
        }));
      });
      return Promise.all(jobs).then(function () { return out; });
    });
  }
  // the ops that write a document's new value the way it was kept (a JSON text or an object; in parts when big)
  function opsForDoc(key, doc, value) {
    var send = doc.asText ? JSON.stringify(value) : value;
    var text = JSON.stringify(send);
    var old = doc.parts.map(function (p) { return { key: p.key, baseVersion: p.version, delete: true }; });
    if (utf8Length(text) <= MAX_DOC_BYTES) return [{ key: key, baseVersion: doc.version, value: send }].concat(old);
    var gen = "", ops = [], at = 0, i = 0;
    while (gen.length < 16) gen += Math.random().toString(36).slice(2);
    gen = gen.slice(0, 16);
    while (at < text.length) {
      var end = Math.min(text.length, at + PART_CHARS), c = text.charCodeAt(end - 1);
      if (end < text.length && c >= 0xd800 && c <= 0xdbff) end--; // (never between a surrogate pair's halves)
      ops.push({ key: key + ":part:" + gen + ":" + i, baseVersion: 0, value: text.slice(at, end) });
      at = end;
      i++;
    }
    return ops.concat([{ key: key, baseVersion: doc.version, value: { $pmcParts: { v: 1, gen: gen, count: i, length: text.length } } }], old);
  }
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function playerId() {
    var now = new Date(), two = function (n) { return (n < 10 ? "0" : "") + n; };
    return now.getFullYear() + "-" + two(now.getMonth() + 1) + "-" + two(now.getDate()) + "-" + Math.floor(now.getTime() / 1000) + "-" + (Math.random().toString(36) + "0000").slice(2, 6);
  }
  // names → Promise<{ ok: true, added: [name], already: [name] } | { ok: false, why: "full"|"shape"|"busy", r? }>
  function addToRoster(id, names) {
    var keys = [STATE_KEY, ADDED_KEY, REMOVED_KEY, HIDDEN_KEY];
    var attempt = function (left) {
      return readDocsForWrite(id, keys).then(function (docs) {
        if (docs.error) return { ok: false, why: "error", r: docs.error };
        var st = docs[STATE_KEY];
        // (a state this page can't read as the app's - not written over)
        if (st.bad || (st.there && (Array.isArray(st.value) || !hasOwn(st.value, "players") || !Array.isArray(st.value.players)))) return { ok: false, why: "shape" };
        var state = st.there ? st.value : { players: [] };
        var have = Object.create(null), added = [], already = [];
        state.players.forEach(function (p) { if (p && typeof p === "object" && typeof p.name === "string" && !have[nameKey(p.name)]) have[nameKey(p.name)] = norm(p.name); });
        names.forEach(function (n) {
          var k = nameKey(n);
          if (have[k]) { already.push(have[k]); return; } // (as the list has them: "Pete" for a typed "PETE")
          have[k] = n;
          added.push(n);
        });
        if (!added.length) return { ok: true, added: [], already: already };
        if (state.players.length + added.length > ROSTER_MAX) return { ok: false, why: "full" };
        added.forEach(function (n) {
          state.players.push({ id: playerId(), name: n, voice: state.players.length % 6, playing: false, teamId: null, balls: 0 });
        });
        var ops = opsForDoc(STATE_KEY, st, state);
        // the day each was added, when the Club keeps none for the name yet
        var ad = docs[ADDED_KEY];
        if (!ad.bad && !(ad.there && Array.isArray(ad.value))) {
          var map = ad.there ? ad.value : {}, known = Object.create(null), changed = false;
          Object.keys(map).forEach(function (k) { known[nameKey(k)] = true; });
          added.forEach(function (n) {
            if (known[nameKey(n)] || /^(__proto__|constructor|prototype)$/.test(n)) return;
            map[n] = new Date().toISOString();
            changed = true;
          });
          if (changed) ops = ops.concat(opsForDoc(ADDED_KEY, ad, map));
        }
        // a name taken off or hidden before is a player again
        [REMOVED_KEY, HIDDEN_KEY].forEach(function (key) {
          var d = docs[key];
          if (!d.there || d.bad || Array.isArray(d.value)) return;
          var gone = Object.keys(d.value).filter(function (k) { return added.some(function (n) { return nameKey(n) === nameKey(k); }); });
          if (!gone.length) return;
          gone.forEach(function (k) { delete d.value[k]; });
          ops = ops.concat(opsForDoc(key, d, d.value));
        });
        if (ops.length > 100) return { ok: false, why: "shape" };
        return A.api("POST", path("spaces", id, "docs", "write"), { ops: ops }).then(function (w) {
          if (w.ok) return { ok: true, added: added, already: already };
          // (a scoreboard saved meanwhile: read again, add again)
          if (w.status === 409 && left > 0) return attempt(left - 1);
          return { ok: false, why: w.status === 409 ? "busy" : "error", r: w };
        });
      });
    };
    return attempt(3);
  }

  // ---- one session: its people, requests, invitations, code, settings and activity ----
  // opts: { prefix, back: [key, english], viewPath(id), eventsPath(id, before), restorePath(id) (admin),
  //   onBack(), onGone(), onLeft(name), onDeleted(name) }
  function panel(card, opts) {
    var view = null, id = null, roster = null, rosterId = null;
    var events = [], eventsBefore = null, eventsOpen = false;
    var contacts = null, contactsOpen = false;

    var head = el("div", "space-head");
    var nav = el("div", "toolbar");
    var back = button("link-btn", opts.back[0], opts.back[1]);
    back.addEventListener("click", function () { closeConfirm(); opts.onBack(); });
    var again = button("secondary", "manage.refresh", "🔄 Refresh");
    again.addEventListener("click", function () {
      closeConfirm();
      busy(again, true);
      load().then(function () { busy(again, false); });
    });
    add(nav, back, again);
    var title = el("h2");
    title.id = opts.prefix + "-name";
    title.tabIndex = -1;
    title.dir = "auto";
    var facts = el("p", "facts");
    add(head, nav, title, facts);
    var top = el("p", "status");
    top.setAttribute("role", "status");
    top.setAttribute("aria-live", "polite");
    top.tabIndex = -1;
    add(card, head, top);
    var B = {};
    function block(name, key, english) {
      var sec = el("section", "block");
      sec.hidden = true;
      sec.setAttribute("data-block", name);
      var h = say(el("h3"), key, english);
      h.id = opts.prefix + "-" + name + "-title";
      sec.setAttribute("aria-labelledby", h.id);
      var st = el("p", "status");
      st.setAttribute("role", "status");
      st.setAttribute("aria-live", "polite");
      var body = el("div");
      add(sec, h, st, body);
      card.appendChild(sec);
      B[name] = { sec: sec, h: h, status: st, body: body };
    }
    block("you", "manage.youTitle", "Your role");
    block("requests", "manage.requestsTitle", "Waiting for an answer");
    block("members", "manage.membersTitle", "Members");
    block("code", "manage.codeTitle", "Invite code");
    block("invite", "manage.inviteTitle", "Invite by email");
    block("contacts", "manage.addPlayersTitle", "➕ Add players");
    block("settings", "manage.settingsTitle", "The Club itself");
    block("activity", "manage.activityTitle", "Activity");

    function notes(blockName, kind, w) {
      Object.keys(B).forEach(function (k) { note(B[k].status, "", null); });
      note(top, "", null);
      if (w) note(blockName === "top" ? top : B[blockName].status, kind, w);
      if (blockName === "top" && w) { top.focus({ preventScroll: true }); top.scrollIntoView({ block: "center" }); }
    }
    function caps(v) {
      var site = v.siteManager === true, dead = typeof v.deletedAt === "number";
      var owner = v.role === "owner", manager = v.role === "manager";
      return {
        site: site, dead: dead, role: v.role,
        members: !dead && (site || owner || manager),
        managers: !dead && (site || owner),
        owner: !dead && (site || owner),
        me: v.me && typeof v.me.userId === "string" ? v.me.userId : null
      };
    }

    // (only the newest read is drawn: one for another session, or overtaken by a later one, is dropped)
    var loadTicket = 0, eventsTicket = 0;
    function load() {
      var mine = ++loadTicket;
      return A.api("GET", opts.viewPath(id)).then(function (r) {
        if (mine !== loadTicket) return true;
        if (r.ok && r.data.space && typeof r.data.space === "object") {
          render(r.data.space);
          // (the activity, when it's open, read again with it: a change just made is in it)
          return eventsOpen ? loadEvents(null, false).then(function () { return true; }) : true;
        }
        if (signedOut(r)) { toSignIn(); return false; }
        if (r.status === 404) { opts.onGone(); return false; }
        notes("top", "error", words(r.error));
        return false;
      });
    }
    // an answer that didn't go through: said where it was asked; the session read again when it may have changed
    function failed(blockName, r, ctx) {
      if (signedOut(r)) { toSignIn(); return; }
      notes(blockName, "error", words(r.error, ctx));
      if (r.status === 403 || r.status === 404 || (r.error && (r.error.error === "conflict" || r.error.error === "not_pending"))) {
        return load().then(function () { if (B[blockName] && B[blockName].sec.hidden) notes("top", "error", words(r.error, ctx)); });
      }
    }
    // a change: the button off while it's sent; done → said in its block and the session read again
    function change(btn, blockName, method, p, body, okWords, ctx) {
      notes(blockName, "", null);
      busy(btn, true);
      return A.api(method, p, body).then(function (r) {
        if (!r.ok) { busy(btn, false); return failed(blockName, r, ctx); }
        return load().then(function () { notes(blockName, "ok", typeof okWords === "function" ? okWords(r) : okWords); return r; });
      });
    }

    function render(v) {
      view = v;
      var c = caps(v);
      title.textContent = typeof v.name === "string" ? v.name : "";
      clear(facts);
      if (c.role) add(facts, roleBadge(c.role));
      else if (c.site) add(facts, say(el("span", "badge role-owner"), "manage.siteManagerBadge", "Site manager"));
      if (c.dead) add(facts, say(el("span", "badge state-deleted"), "manage.deletedBadge", "Deleted"));
      var n = Number(v.memberCount) || 0;
      add(facts, say(el("span"), n === 1 ? "manage.memberCountOne" : "manage.memberCount", n === 1 ? "1 member" : "{{n}} members", { n: n }));
      if (typeof v.createdAt === "number") add(facts, say(el("span"), "manage.createdOn", "Started {{date}}", { date: day(v.createdAt) }));
      renderYou(v, c);
      renderRequests(v, c);
      renderMembers(v, c);
      renderCode(v, c);
      renderInvite(v, c);
      renderContacts(v, c);
      renderSettings(v, c);
      renderActivity(v, c);
    }

    // -- you: what your role lets you do; ask to be a manager; leave --
    function renderYou(v, c) {
      var b = B.you, body = clear(b.body);
      b.sec.hidden = false;
      var line = el("p", "help");
      if (c.role === "owner") say(line, "manage.youOwner", "You own this Club: you manage everything in it, and you name its managers.");
      else if (c.role === "manager") say(line, "manage.youManager", "You help manage this Club: its players, requests, invitations and invite code.");
      else if (c.role === "player") say(line, "manage.youPlayer", "You can see this Club's games and scores, but not change them.");
      else say(line, "manage.youSite", "You see this Club as the site manager.");
      body.appendChild(line);
      if (v.me && typeof v.me.playerName === "string" && v.me.playerName) {
        body.appendChild(sentence(el("p", "help"), "manage.yourPlayerName", "On the scoreboard you're {{name}}.", { name: who(v.me.playerName) }));
      }
      if (c.dead) return;
      var row = el("div", "row-actions");
      if (c.role === "player") {
        var ask = button("small-btn", "manage.askManager", "Ask to be a manager");
        ask.addEventListener("click", function () {
          change(ask, "you", "POST", path("spaces", id, "request-manager"), {}, ["manage.askedManager", "Your request is waiting for the owner or the site manager."], "manager");
        });
        row.appendChild(ask);
      }
      if (c.role === "player" || c.role === "manager") {
        var leave = button("small-btn danger", "manage.leave", "Leave this Club…");
        leave.addEventListener("click", function () {
          confirmBox(row, {
            words: ["manage.leaveConfirm", "Leave {{name}}? To come back you'll need the invite code or a new invitation.", { name: who(v.name) }],
            yes: ["manage.leaveYes", "Leave"],
            onYes: function () {
              return A.api("POST", path("spaces", id, "leave"), {}).then(function (r) {
                if (r.ok) { opts.onLeft(v.name); return; }
                return failed("you", r);
              });
            }
          });
        });
        row.appendChild(leave);
      }
      if (row.firstChild) body.appendChild(row);
    }

    // -- requests to join or to manage: approve, deny --
    function renderRequests(v, c) {
      var b = B.requests, body = clear(b.body);
      b.sec.hidden = !c.members;
      if (!c.members) return;
      var list = Array.isArray(v.requests) ? v.requests : [];
      if (!list.length) { body.appendChild(say(el("p", "empty"), "manage.noRequests", "Nobody is waiting for an answer.")); return; }
      var ul = el("ul", "rows");
      list.forEach(function (rq) {
        if (!rq || !isId(rq.id)) return;
        var li = el("li"), u = rq.user || {}, name = personName(u);
        var main = el("div", "row-main");
        add(main, el("bdi", "row-title", name),
          rq.kind === "manager" ? say(el("span", "badge role-manager"), "manage.wantsManager", "Wants to be a manager") : say(el("span", "badge role-player"), "manage.wantsJoin", "Wants to join"));
        var sub = el("div", "row-sub");
        if (u.name && u.email) add(sub, el("bdi", null, u.email), document.createTextNode(" · "));
        sub.appendChild(say(el("span"), "manage.askedOn", "asked {{date}}", { date: day(rq.createdAt) }));
        add(li, main, sub);
        var row = el("div", "row-actions");
        if (rq.canDecide) {
          var yes = button("small-btn go", "manage.approve", "Approve");
          var no = button("small-btn danger", "manage.deny", "Deny…");
          yes.addEventListener("click", function () {
            change(yes, "requests", "POST", path("spaces", id, "requests", rq.id, "approve"), {},
              rq.kind === "manager" ? ["manage.approvedManager", "{{name}} is a manager now.", { name: who(name) }] : ["manage.approvedJoin", "{{name}} is in the Club now.", { name: who(name) }]);
          });
          no.addEventListener("click", function () {
            confirmBox(row, {
              words: rq.kind === "manager" ? ["manage.denyManagerConfirm", "Turn down {{name}}'s request to be a manager?", { name: who(name) }] : ["manage.denyJoinConfirm", "Turn down {{name}}'s request to join?", { name: who(name) }],
              yes: ["manage.denyYes", "Turn it down"],
              onYes: function () { return change(no, "requests", "POST", path("spaces", id, "requests", rq.id, "deny"), {}, ["manage.denied", "Turned down."]); }
            });
          });
          add(row, yes, no);
        } else {
          row.appendChild(rq.user && rq.user.id === c.me ? say(el("p", "muted small"), "manage.ownRequestNote", "Your own request: someone else answers it.") : say(el("p", "muted small"), "manage.ownerAnswersNote", "Only the owner or the site manager can answer this one."));
        }
        li.appendChild(row);
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }

    // -- members: roles, removing, the player name each is on the scoreboard --
    function renderMembers(v, c) {
      var b = B.members, body = clear(b.body);
      var list = Array.isArray(v.members) ? v.members : null;
      b.sec.hidden = !list;
      if (!list) return;
      if (c.members) body.appendChild(say(el("p", "help"), "manage.membersHelp", "Link each member to their name on the scoreboard, so the app knows which player they are."));
      var datalist = el("datalist");
      datalist.id = opts.prefix + "-roster";
      body.appendChild(datalist);
      var ul = el("ul", "rows");
      list.forEach(function (m) {
        if (!m || !isId(m.userId)) return;
        var li = el("li"), self = m.userId === c.me, name = personName(m);
        var main = el("div", "row-main");
        add(main, el("bdi", "row-title", name), roleBadge(m.role), self ? say(el("span", "muted"), "manage.you", "(you)") : null);
        var sub = el("div", "row-sub");
        if (m.name && m.email) add(sub, el("bdi", null, m.email), document.createTextNode(" · "));
        if (m.playerName) sub.appendChild(sentence(el("span"), "manage.linkedAs", "on the scoreboard: {{player}}", { player: who(m.playerName) }));
        else sub.appendChild(say(el("span"), "manage.notLinked", "not linked to a player yet"));
        add(li, main, sub);
        if (!c.dead) {
          var row = el("div", "row-actions");
          if (c.members) {
            var link = button("small-btn", "manage.linkPlayer", "Player name…");
            link.addEventListener("click", function () { linkEditor(row, m, name, list); });
            row.appendChild(link);
          }
          if (c.managers && !self && m.role !== "owner") {
            var toManager = m.role === "player";
            var role = button("small-btn", toManager ? "manage.makeManager" : "manage.makePlayer", toManager ? "Make manager" : "Make player");
            role.addEventListener("click", function () {
              change(role, "members", "POST", path("spaces", id, "members", m.userId, "role"), { role: toManager ? "manager" : "player" },
                toManager ? ["manage.nowManager", "{{name}} is a manager now.", { name: who(name) }] : ["manage.nowPlayer", "{{name}} is a player now.", { name: who(name) }]);
            });
            row.appendChild(role);
          }
          if (!self && m.role !== "owner" && (m.role === "manager" ? c.managers : c.members)) {
            var remove = button("small-btn danger", "manage.remove", "Remove…");
            remove.addEventListener("click", function () {
              confirmBox(row, {
                words: ["manage.removeConfirm", "Remove {{name}} from this Club? They lose access at once.", { name: who(name) }],
                yes: ["manage.removeYes", "Remove"],
                onYes: function () { return change(remove, "members", "POST", path("spaces", id, "members", m.userId, "remove"), {}, ["manage.removed", "{{name}} was removed.", { name: who(name) }]); }
              });
            });
            row.appendChild(remove);
          }
          if (row.firstChild) li.appendChild(row);
        }
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }
    // the player name a member is on the scoreboard - suggestions from this session's own players
    function linkEditor(row, m, name, members) {
      closeConfirm();
      var f = el("form", "inline confirm calm");
      f.method = "post";
      f.noValidate = true;
      var fid = opts.prefix + "-link-" + (++seq);
      var field = el("div", "field");
      var lab = sentence(el("label"), "manage.linkLabel", "{{name}} on the scoreboard", { name: who(name) });
      var input = el("input");
      input.type = "text";
      input.id = fid;
      input.name = "playerName";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.maxLength = 320;
      input.value = m.playerName || "";
      input.setAttribute("list", opts.prefix + "-roster");
      input.setAttribute("aria-describedby", fid + "-hint " + fid + "-error");
      lab.htmlFor = fid;
      var hint = say(el("p", "hint"), "manage.linkHint", "Pick one of this Club's players, or type the name as the scoreboard writes it.");
      hint.id = fid + "-hint";
      var err = el("p", "field-error");
      err.id = fid + "-error";
      err.hidden = true;
      add(field, lab, input, hint, err);
      var actions = el("div", "row-actions");
      var save = say(el("button", "small-btn go"), "manage.linkSave", "Save");
      save.type = "submit";
      var unlink = m.playerName ? button("small-btn", "manage.unlink", "Unlink") : null;
      var cancel = button("small-btn", "manage.cancel", "Cancel");
      add(actions, save, unlink, cancel);
      add(f, field, actions);
      var showErr = function (w) {
        input.setAttribute("aria-invalid", "true");
        sentence(err, w);
        err.hidden = false;
        input.focus();
      };
      input.addEventListener("input", function () { input.removeAttribute("aria-invalid"); err.hidden = true; });
      cancel.addEventListener("click", function () { closeConfirm(); });
      f.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { ev.preventDefault(); closeConfirm(); } });
      var send = function (btn, value, ok) {
        busy(btn, true);
        return A.api("POST", path("spaces", id, "members", m.userId, "player"), { playerName: value }).then(function (r) {
          busy(btn, false);
          if (r.ok) { closeConfirm(); return load().then(function () { notes("members", "ok", ok); }); }
          if (signedOut(r)) return toSignIn();
          if (r.error.field === "playerName") return showErr(words(r.error));
          closeConfirm();
          return failed("members", r);
        });
      };
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (save.disabled) return;
        notes("members", "", null);
        var v = norm(input.value);
        if (!v || chars(v) > 80) return showErr(["manage.errPlayerName", "Use 1 to 80 characters for the player name."]);
        send(save, v, ["manage.linked", "{{name}} is {{player}} on the scoreboard now.", { name: who(name), player: who(v) }]);
      });
      if (unlink) unlink.addEventListener("click", function () { send(unlink, null, ["manage.unlinked", "{{name}} isn't linked to a player any more.", { name: who(name) }]); });
      row.parentNode.insertBefore(f, row.nextSibling);
      openBox = f;
      input.focus();
      // (the session's players, read once per session: names other members have are left out)
      var taken = Object.create(null);
      members.forEach(function (x) { if (x && x.playerName && x.userId !== m.userId) taken[norm(x.playerName).toLowerCase()] = true; });
      // (read again each time: a scoreboard, or ➕ Add players, may have changed the list since)
      readDoc(id, STATE_KEY).then(function (value) { roster = rosterNames(value); rosterId = id; return roster; }).then(function (names) {
        var dl = document.getElementById(opts.prefix + "-roster");
        if (!dl) return;
        clear(dl);
        names.forEach(function (n) {
          if (taken[n.toLowerCase()]) return;
          var o = document.createElement("option");
          o.value = n;
          dl.appendChild(o);
        });
      });
    }

    // -- the invite code: show, copy, a new one --
    function renderCode(v, c) {
      var b = B.code, body = clear(b.body);
      b.sec.hidden = !c.members || typeof v.inviteCode !== "string";
      if (b.sec.hidden) return;
      body.appendChild(say(el("p", "help"), "manage.codeHelpOpen", "Anyone with this code can join as a player right away. Share it with your players only; a new code shuts out a leaked one."));
      var code = el("p", "code", v.inviteCode);
      code.id = opts.prefix + "-code";
      body.appendChild(code);
      var row = el("div", "row-actions");
      var copy = button("small-btn", "manage.copy", "Copy");
      var fresh = button("small-btn danger", "manage.newCode", "New code…");
      copy.addEventListener("click", function () {
        var ok = function () { notes("code", "ok", ["manage.copied", "Copied."]); };
        var pick = function () {
          var sel = window.getSelection(), range = document.createRange();
          range.selectNodeContents(code);
          sel.removeAllRanges();
          sel.addRange(range);
          notes("code", "info", ["manage.copySelect", "The code is selected: copy it with your device's Copy."]);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v.inviteCode).then(ok, pick);
        else pick();
      });
      fresh.addEventListener("click", function () {
        confirmBox(row, {
          words: ["manage.newCodeAsk", "Make a new code? The old one stops working at once. Everyone already in stays."],
          yes: ["manage.newCodeYes", "Make a new code"],
          onYes: function () { return change(fresh, "code", "POST", path("spaces", id, "invite-code"), {}, ["manage.newCodeDone", "Here's the new code. The old one doesn't work any more."]); }
        });
      });
      add(row, copy, fresh);
      body.appendChild(row);
    }

    // -- invitations by email: send, the ones waiting, take one back --
    function renderInvite(v, c) {
      var b = B.invite, body = clear(b.body);
      b.sec.hidden = !c.members;
      if (!c.members) return;
      body.appendChild(say(el("p", "help"), "manage.inviteHelpAuto", "We email them a link. They're in as soon as they sign in with that address."));
      var f = el("form", "inline");
      f.method = "post";
      f.noValidate = true;
      var fid = opts.prefix + "-invite-email";
      var field = el("div", "field");
      var lab = say(el("label"), "acct.email", "Email");
      var input = el("input");
      input.type = "email";
      input.id = fid;
      input.name = "email";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.setAttribute("autocapitalize", "none");
      input.maxLength = 254;
      input.setAttribute("aria-describedby", fid + "-error");
      lab.htmlFor = fid;
      var err = el("p", "field-error");
      err.id = fid + "-error";
      err.hidden = true;
      add(field, lab, input, err);
      f.appendChild(field);
      var roleFor = null;
      if (c.managers) {
        var set = el("fieldset", "choice");
        set.appendChild(say(el("legend"), "manage.inviteAs", "Invite as"));
        roleFor = opts.prefix + "-invite-role";
        [["player", "manage.asPlayer", "a player"], ["manager", "manage.asManager", "a manager"]].forEach(function (o, i) {
          var l = el("label"), r = el("input");
          r.type = "radio";
          r.name = roleFor;
          r.value = o[0];
          r.checked = i === 0;
          add(l, r, say(el("span"), o[1], o[2]));
          set.appendChild(l);
        });
        f.appendChild(set);
      }
      var send = say(el("button", "primary"), "manage.inviteSend", "Send the invitation");
      send.type = "submit";
      f.appendChild(send);
      var showErr = function (w) { input.setAttribute("aria-invalid", "true"); sentence(err, w); err.hidden = false; input.focus(); };
      input.addEventListener("input", function () { input.removeAttribute("aria-invalid"); err.hidden = true; });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (send.disabled) return;
        var email = input.value.trim();
        if (!email) return showErr(["manage.errInviteEmail", "Enter the email address to invite."]);
        if (!input.checkValidity() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr(["acct.errEmailInvalid", "Enter an email address like name@example.com."]);
        var picked = roleFor ? f.querySelector("input[name='" + roleFor + "']:checked") : null;
        var payload = { email: email };
        if (picked && picked.value === "manager") payload.role = "manager";
        notes("invite", "", null);
        busy(send, true);
        A.api("POST", path("spaces", id, "invites"), payload).then(function (r) {
          busy(send, false);
          if (r.ok) {
            input.value = "";
            // (the same words for every address: whether it has an account, or is in the session already, isn't said)
            return load().then(function () { notes("invite", "ok", ["manage.inviteSavedAuto", "Invitation saved for 14 days. We'll email that address; whoever signs in with it is in the Club."]); });
          }
          if (signedOut(r)) return toSignIn();
          if (r.error.field === "email") return showErr(words(r.error));
          return failed("invite", r);
        });
      });
      body.appendChild(f);
      var list = Array.isArray(v.invites) ? v.invites : [];
      var h = say(el("h3"), "manage.pendingInvites", "Invitations waiting");
      h.style.marginTop = "20px";
      body.appendChild(h);
      if (!list.length) { body.appendChild(say(el("p", "empty"), "manage.noInvites", "No invitations waiting.")); return; }
      var ul = el("ul", "rows");
      list.forEach(function (inv) {
        if (!inv || !isId(inv.id)) return;
        var li = el("li");
        var main = el("div", "row-main");
        add(main, el("bdi", "row-title", inv.emailHint || ""), roleBadge(inv.role));
        var sub = say(el("div", "row-sub"), "manage.inviteUntil", "until {{date}}", { date: day(inv.expiresAt) });
        add(li, main, sub);
        if (typeof inv.playerName === "string" && inv.playerName) li.appendChild(sentence(el("div", "row-sub"), "manage.inviteAsName", "as {{player}} on the scoreboard", { player: who(inv.playerName) }));
        if (inv.role === "manager" ? c.managers : c.members) {
          var row = el("div", "row-actions");
          var revoke = button("small-btn danger", "manage.revoke", "Take back…");
          revoke.addEventListener("click", function () {
            confirmBox(row, {
              words: ["manage.revokeConfirm", "Take back the invitation for {{hint}}? Its link stops working.", { hint: who(inv.emailHint || "") }],
              yes: ["manage.revokeYes", "Take it back"],
              onYes: function () { return change(revoke, "invite", "POST", path("spaces", id, "invites", inv.id, "revoke"), {}, ["manage.revoked", "Invitation taken back."]); }
            });
          });
          row.appendChild(revoke);
          li.appendChild(row);
        }
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }

    // -- ➕ Add players (2026-12-07, the owner: "the manager should be able to add directly players from the contact
    // list to the session"; then: "As a club manager i need to be able to add players to the club, either from the
    // contact list, even if they don't have email or phone number, or just type their name in the add player"):
    // a name typed here, or the Club's contacts ticked - its managers-only contacts document (name → { email,
    // phone, … }, written by its managers' apps - checked one by one, drawn as text) - go on the Club's list of
    // players (addToRoster: the scoreboard's own list). A contact with an email who isn't a member or invited yet
    // also gets the email invitation, as a player under their contact name - in as soon as they sign in --
    function renderContacts(v, c) {
      var b = B.contacts, body = clear(b.body);
      b.sec.hidden = !c.members || c.dead;
      if (b.sec.hidden) return;
      if (rosterId !== id || !roster) loadRoster();
      body.appendChild(say(el("p", "help"), "manage.addPlayersHelp", "Players on this Club's list show on its scoreboard. A name is enough - no email or phone number needed."));

      // a name, typed
      var f1 = el("form", "inline add-player-form");
      f1.method = "post";
      f1.noValidate = true;
      var fid = opts.prefix + "-add-player";
      var field = el("div", "field");
      var lab = say(el("label"), "manage.addPlayerName", "Player's name");
      var input = el("input");
      input.type = "text";
      input.id = fid;
      input.name = "playerName";
      input.autocomplete = "off";
      input.maxLength = PLAYER_NAME_MAX;
      input.dir = "auto";
      input.setAttribute("aria-describedby", fid + "-error");
      lab.htmlFor = fid;
      var err = el("p", "field-error");
      err.id = fid + "-error";
      err.hidden = true;
      add(field, lab, input, err);
      var addOne = say(el("button", "primary"), "manage.addPlayerButton", "Add player");
      addOne.type = "submit";
      add(f1, field, addOne);
      var showErr = function (w) { input.setAttribute("aria-invalid", "true"); sentence(err, w[0], w[1], w[2]); err.hidden = false; input.focus(); };
      input.addEventListener("input", function () { input.removeAttribute("aria-invalid"); err.hidden = true; });
      f1.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (addOne.disabled) return;
        var name = playerNameOf(input.value);
        if (!name) return showErr(["manage.errPlayerName", "Type the player's name."]);
        if (chars(name) > PLAYER_NAME_MAX || /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(name)) return showErr(["manage.errPlayerNameBad", "That name can't be used. Keep it to {{n}} characters.", { n: PLAYER_NAME_MAX }]);
        notes("contacts", "", null);
        busy(addOne, true);
        addToRoster(id, [name]).then(function (r) {
          busy(addOne, false);
          if (!r.ok) return rosterFailed(r);
          roster = null;
          if (!r.added.length) { renderContacts(view, caps(view)); return showErrLater(["manage.errPlayerThere", "{{name}} is already on this Club's list.", { name: who(r.already[0] || name) }]); }
          renderContacts(view, caps(view));
          notes("contacts", "ok", ["manage.playerAdded", "{{name}} is on this Club's list.", { name: who(name) }]);
          var again = document.getElementById(fid);
          if (again) again.focus();
        });
      });
      // (after the block is drawn again: the words under the new box)
      var showErrLater = function (w) { notes("contacts", "error", w); var again = document.getElementById(fid); if (again) again.focus(); };
      body.appendChild(f1);

      // who's on the list now
      var listLine = el("p", "help roster-line");
      listLine.id = opts.prefix + "-roster-line";
      if (rosterId === id && roster) drawRosterLine(listLine);
      body.appendChild(listLine);

      // the Club's contacts
      body.appendChild(say(el("h4", "sub"), "manage.contactsSub", "From your contacts"));
      body.appendChild(say(el("p", "help"), "manage.contactsHelp2", "This Club's contacts who aren't on its list yet - with or without an email or a phone number. A contact with an email is also invited: they're a member as soon as they sign in with that address."));
      if (!contactsOpen) {
        var show = button("small-btn", "manage.contactsShow", "Show the contacts");
        show.addEventListener("click", function () {
          busy(show, true);
          Promise.all([loadContacts(), loadRoster()]).then(function (got) {
            busy(show, false);
            if (!got[0]) { notes("contacts", "error", ["manage.contactsCantRead", "Couldn't read this Club's contacts. Please try again."]); return; }
            contactsOpen = true;
            renderContacts(view, caps(view));
          });
        });
        body.appendChild(add(el("div", "row-actions"), show));
        return;
      }
      // (who's a member already, or invited: by their address, or the name they're linked to or invited as)
      var inEmails = Object.create(null), inNames = Object.create(null), onList = Object.create(null);
      (Array.isArray(v.members) ? v.members : []).forEach(function (m) {
        if (m && typeof m.email === "string") inEmails[m.email.toLowerCase()] = true;
        if (m && typeof m.playerName === "string") inNames[norm(m.playerName).toLowerCase()] = true;
      });
      (Array.isArray(v.invites) ? v.invites : []).forEach(function (i) {
        if (i && typeof i.playerName === "string") inNames[norm(i.playerName).toLowerCase()] = true;
      });
      (rosterId === id && roster ? roster : []).forEach(function (n) { onList[nameKey(n)] = true; });
      // what's left to do for each: put on the list, invite by email, or both
      var list = (contacts || []).map(function (x) {
        var name = playerNameOf(x.name);
        return { name: name, email: x.email, phone: x.phone, contactName: x.name,
          listed: !!onList[nameKey(name)], toList: !onList[nameKey(name)] && chars(name) <= PLAYER_NAME_MAX,
          toInvite: !!x.email && !inEmails[x.email.toLowerCase()] && !inNames[x.name.toLowerCase()] };
      }).filter(function (x) { return x.toList || x.toInvite; });
      if (!list.length) { body.appendChild(say(el("p", "empty"), "manage.contactsNone2", "No contacts left to add.")); return; }
      var f = el("form", "contacts-form");
      f.method = "post";
      f.noValidate = true;
      var allId = opts.prefix + "-contacts-all";
      var allLabel = el("label", "check-line select-all"), all = el("input");
      all.type = "checkbox";
      all.id = allId;
      add(allLabel, all, say(el("span"), "manage.contactsSelectAll", "Select all"));
      f.appendChild(allLabel);
      var ul = el("ul", "contact-list"), boxes = [];
      list.forEach(function (x, i) {
        var li = el("li"), lab = el("label", "check-line"), box = el("input");
        box.type = "checkbox";
        box.id = opts.prefix + "-contact-" + i;
        boxes.push({ box: box, contact: x });
        var wordsOf = add(el("span", "contact-words"), el("bdi", "who", x.contactName));
        if (x.email) wordsOf.appendChild(el("bdi", "muted contact-email", x.email));
        else if (x.phone) wordsOf.appendChild(el("bdi", "muted contact-phone", x.phone));
        else wordsOf.appendChild(say(el("span", "muted contact-none"), "manage.contactNameOnly", "name only"));
        if (x.listed) wordsOf.appendChild(say(el("span", "muted contact-onlist"), "manage.contactOnList", "on the list - to invite"));
        add(lab, box, wordsOf);
        ul.appendChild(add(li, lab));
      });
      f.appendChild(ul);
      all.addEventListener("change", function () { boxes.forEach(function (o) { o.box.checked = all.checked; }); });
      boxes.forEach(function (o) { o.box.addEventListener("change", function () { all.checked = boxes.every(function (p) { return p.box.checked; }); }); });
      var go = say(el("button", "small-btn go"), "manage.contactsAdd", "Add selected");
      go.type = "submit";
      f.appendChild(add(el("div", "row-actions"), go));
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (go.disabled) return;
        var chosen = boxes.filter(function (o) { return o.box.checked; }).map(function (o) { return o.contact; });
        if (!chosen.length) { notes("contacts", "error", ["manage.contactsNoneChosen", "Tick at least one contact first."]); return; }
        notes("contacts", "", null);
        busy(go, true);
        var names = chosen.filter(function (x) { return x.toList; }).map(function (x) { return x.name; });
        // (the list first, in one write; then the invitations one at a time: each like "Invite by email", rate
        // limits and all - the first refusal stops them)
        (names.length ? addToRoster(id, names) : Promise.resolve({ ok: true, added: [], already: [] })).then(function (r) {
          if (!r.ok) { busy(go, false); return rosterFailed(r); }
          roster = null;
          var listed = r.added.length, toInvite = chosen.filter(function (x) { return x.toInvite; });
          var done = 0, stopped = null;
          return toInvite.reduce(function (p, x) {
            return p.then(function () {
              if (stopped) return;
              return A.api("POST", path("spaces", id, "invites"), { email: x.email, playerName: x.contactName }).then(function (ir) {
                if (ir.ok) done++;
                else stopped = ir;
              });
            });
          }, Promise.resolve()).then(function () {
            busy(go, false);
            if (stopped && signedOut(stopped)) return toSignIn();
            return Promise.all([load(), loadRoster()]).then(function () {
              renderContacts(view, caps(view));
              if (!stopped) {
                notes("contacts", "ok", done
                  ? ["manage.contactsAddedBoth", "On the list: {{n}}. Invited by email: {{m}} - each is a member as soon as they sign in with that address.", { n: listed, m: done }]
                  : ["manage.contactsListed", "On the list: {{n}}.", { n: listed }]);
              } else {
                var why = words(stopped.error);
                notes("contacts", "error", ["manage.contactsPartly2", "On the list: {{n}}. Invited: {{m}}. Not invited: {{failed}}. {{reason}}", { n: listed, m: done, failed: toInvite.length - done, reason: T(why[0], why[1], why[2]) }]);
              }
            });
          });
        });
      });
      body.appendChild(f);
    }
    function rosterFailed(r) {
      if (r.r && signedOut(r.r)) return toSignIn();
      if (r.why === "full") return notes("contacts", "error", ["manage.errRosterFull", "This Club's list is full."]);
      if (r.why === "shape") return notes("contacts", "error", ["manage.errRosterShape", "This Club's list can't be changed from this page. Add the player on the scoreboard instead."]);
      if (r.why === "busy") return notes("contacts", "error", ["manage.errRosterBusy", "The scoreboard was saving at the same moment. Please try again."]);
      var why = r.r && r.r.error ? words(r.r.error) : ["manage.errRosterBusy", "The scoreboard was saving at the same moment. Please try again."];
      notes("contacts", "error", why);
    }
    // the names on the Club's list (its scoreboard's players), kept for this Club until something changes them
    function loadRoster() {
      var space = id;
      return readDoc(space, STATE_KEY).then(function (value) {
        if (space !== id) return false;
        roster = rosterNames(value);
        rosterId = space;
        var line = document.getElementById(opts.prefix + "-roster-line");
        if (line) drawRosterLine(line);
        return true;
      }, function () { return false; });
    }
    function drawRosterLine(line) {
      clear(line);
      if (!roster) return;
      if (!roster.length) { say(line, "manage.rosterEmpty", "Nobody is on this Club's list yet."); return; }
      line.__mt = null;
      add(line, say(el("span"), roster.length === 1 ? "manage.rosterCountOne" : "manage.rosterCount", roster.length === 1 ? "On the list (1):" : "On the list ({{n}}):", { n: roster.length }), document.createTextNode(" "));
      roster.forEach(function (n, i) {
        if (i) line.appendChild(document.createTextNode(", "));
        line.appendChild(el("bdi", null, n));
      });
    }
    // the contacts document (a big one put back together from its parts), checked entry by entry
    function loadContacts() {
      var space = id;
      return readDoc(space, CONTACTS_DOC).then(function (value) {
        return value === null ? readDoc(space, CONTACTS_DOC.slice("private:".length)) : value;
      }).then(function (value) {
        if (space !== id) return false;
        contacts = contactList(value);
        return true;
      }, function () { return false; });
    }

    // -- the session itself: rename, hand over, delete - and, deleted, restore (the site manager) --
    function renderSettings(v, c) {
      var b = B.settings, body = clear(b.body);
      b.sec.hidden = !(c.owner || (c.dead && c.site && opts.restorePath));
      if (b.sec.hidden) return;
      if (c.dead) {
        body.appendChild(say(el("p", "help"), "manage.deletedHelp", "Deleted {{date}}. It goes for good on {{purge}}.", { date: day(v.deletedAt), purge: day(v.purgeAt) }));
        var restore = button("small-btn go", "manage.restore", "Restore this Club");
        restore.addEventListener("click", function () {
          notes("settings", "", null);
          busy(restore, true);
          A.api("POST", opts.restorePath(id), {}).then(function (r) {
            busy(restore, false);
            if (r.ok) return load().then(function () { notes("top", "ok", ["manage.restored", "Restored: its members see it again."]); });
            return failed("settings", r);
          });
        });
        body.appendChild(add(el("div", "row-actions"), restore));
        return;
      }
      // rename
      var f = el("form", "inline");
      f.method = "post";
      f.noValidate = true;
      var fid = opts.prefix + "-rename";
      var field = el("div", "field");
      var lab = say(el("label"), "manage.renameLabel", "Club name");
      var input = el("input");
      input.type = "text";
      input.id = fid;
      input.name = "name";
      input.autocomplete = "off";
      input.maxLength = 320;
      input.value = v.name || "";
      input.dir = "auto";
      input.setAttribute("aria-describedby", fid + "-error");
      lab.htmlFor = fid;
      var err = el("p", "field-error");
      err.id = fid + "-error";
      err.hidden = true;
      add(field, lab, input, err);
      var save = say(el("button", "primary"), "manage.renameSave", "Save the name");
      save.type = "submit";
      add(f, field, save);
      var showErr = function (w) { input.setAttribute("aria-invalid", "true"); sentence(err, w); err.hidden = false; input.focus(); };
      input.addEventListener("input", function () { input.removeAttribute("aria-invalid"); err.hidden = true; });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (save.disabled) return;
        var name = norm(input.value);
        if (!name || chars(name) > 80) return showErr(["manage.errName", "Use 1 to 80 characters for the name (letters, numbers, spaces and emoji)."]);
        if (name === v.name) return;
        notes("settings", "", null);
        busy(save, true);
        A.api("POST", path("spaces", id, "rename"), { name: name }).then(function (r) {
          busy(save, false);
          if (r.ok) return load().then(function () { notes("settings", "ok", ["manage.renamed", "Renamed."]); });
          if (signedOut(r)) return toSignIn();
          if (r.error.field === "name") return showErr(words(r.error));
          return failed("settings", r);
        });
      });
      body.appendChild(f);

      // hand over
      body.appendChild(add(el("h3"), say(el("span"), "manage.transferTitle", "Hand it over")));
      var others = (Array.isArray(v.members) ? v.members : []).filter(function (m) { return m && isId(m.userId) && m.role !== "owner"; });
      if (!others.length) {
        body.appendChild(say(el("p", "help"), "manage.transferNobody", "Once someone else is a member, you can hand the Club over to them."));
      } else {
        body.appendChild(say(el("p", "help"), c.role === "owner" ? "manage.transferHelp" : "manage.transferHelpSite", c.role === "owner" ? "The member you choose becomes the owner; you become a manager." : "The member you choose becomes the owner; the owner now becomes a manager."));
        var tf = el("div", "field");
        var sid = opts.prefix + "-transfer";
        var tlab = say(el("label"), "manage.transferTo", "New owner");
        var select = el("select");
        select.id = sid;
        tlab.htmlFor = sid;
        others.forEach(function (m) {
          var o = document.createElement("option");
          o.value = m.userId;
          o.textContent = m.name && m.email ? m.name + " - " + m.email : personName(m);
          select.appendChild(o);
        });
        add(tf, tlab, select);
        body.appendChild(tf);
        var trow = el("div", "row-actions");
        var hand = button("small-btn danger", "manage.transfer", "Hand over…");
        trow.appendChild(hand);
        body.appendChild(trow);
        hand.addEventListener("click", function () {
          var target = others.filter(function (m) { return m.userId === select.value; })[0];
          if (!target) return;
          var tname = personName(target);
          confirmBox(trow, {
            words: ["manage.transferConfirm", "Hand {{session}} over to {{name}}? Only they or the site manager can hand it back.", { session: who(v.name), name: who(tname) }],
            yes: ["manage.transferYes", "Hand it over"],
            onYes: function () {
              notes("settings", "", null);
              return A.api("POST", path("spaces", id, "transfer"), { userId: target.userId }).then(function (r) {
                if (!r.ok) return failed("settings", r);
                return load().then(function () { notes("top", "ok", ["manage.transferred", "{{name}} owns the Club now.", { name: who(tname) }]); });
              });
            }
          });
        });
      }

      // delete
      body.appendChild(add(el("h3"), say(el("span"), "manage.deleteTitle", "Delete it")));
      body.appendChild(say(el("p", "help"), "manage.deleteHelp", "It disappears for everyone at once. The site manager can bring it back within 30 days."));
      var drow = el("div", "row-actions");
      var del = button("small-btn danger", "manage.delete", "Delete this Club…");
      drow.appendChild(del);
      body.appendChild(drow);
      del.addEventListener("click", function () {
        confirmBox(drow, {
          words: ["manage.deleteConfirm", "Delete {{name}} for everyone? Type its name below to confirm.", { name: who(v.name) }],
          yes: ["manage.deleteYes", "Delete the Club"],
          typeName: v.name,
          onYes: function () {
            notes("settings", "", null);
            return A.api("POST", path("spaces", id, "delete"), {}).then(function (r) {
              if (r.ok) return opts.onDeleted(v.name);
              return failed("settings", r);
            });
          }
        });
      });
      if (c.role === "owner") body.appendChild(say(el("p", "help"), "manage.ownerLeaveHelp", "To leave a Club you own, hand it over first."));
    }

    // -- activity: the audit trail, newest first, read when asked for --
    function renderActivity(v, c) {
      var b = B.activity, body = clear(b.body);
      b.sec.hidden = !(c.members || c.site);
      if (b.sec.hidden) return;
      if (!eventsOpen) {
        var show = button("small-btn", "manage.showActivity", "Show the activity");
        show.addEventListener("click", function () { eventsOpen = true; loadEvents(show, false); });
        body.appendChild(show);
        return;
      }
      drawEvents();
    }
    function drawEvents() {
      var body = clear(B.activity.body);
      if (!events.length) { body.appendChild(say(el("p", "empty"), "manage.noActivity", "Nothing yet.")); return; }
      var ul = el("ul", "events");
      events.forEach(function (ev) { ul.appendChild(eventLine(ev)); });
      body.appendChild(ul);
      if (eventsBefore) {
        var more = button("small-btn", "manage.showMore", "Show more");
        more.addEventListener("click", function () { loadEvents(more, true); });
        body.appendChild(add(el("div", "row-actions"), more));
      }
    }
    function loadEvents(btn, more) {
      var mine = ++eventsTicket;
      busy(btn, true);
      return A.api("GET", opts.eventsPath(id, more ? eventsBefore : null)).then(function (r) {
        busy(btn, false);
        if (mine !== eventsTicket) return;
        if (!r.ok) return failed("activity", r);
        var got = Array.isArray(r.data.events) ? r.data.events : [];
        events = more ? events.concat(got) : got;
        eventsBefore = typeof r.data.before === "number" || typeof r.data.before === "string" ? r.data.before : null;
        drawEvents();
      });
    }

    return {
      open: function (spaceIdValue, firstNote) {
        closeConfirm();
        id = spaceIdValue;
        view = null;
        events = [];
        eventsBefore = null;
        eventsOpen = false;
        contacts = null;
        contactsOpen = false;
        if (rosterId !== id) { roster = null; rosterId = null; }
        title.textContent = "";
        clear(facts);
        Object.keys(B).forEach(function (k) { B[k].sec.hidden = true; });
        notes("top", "", null);
        say(top, "acct.loading", "Loading…");
        top.className = "status info";
        return load().then(function (ok) {
          if (!ok) return false;
          notes("top", "", null);
          if (firstNote) notes("top", "ok", firstNote);
          else title.focus({ preventScroll: true });
          return true;
        });
      },
      reload: function () {
        if (!id) return Promise.resolve(false);
        closeConfirm();
        return load();
      },
      note: function (kind, w) { notes("top", kind, w); },
      view: function () { return view; },
      id: function () { return id; }
    };
  }

  window.PMCSpaces = {
    el: el, add: add, clear: clear, button: button, who: who, say: say, sentence: sentence, sayAttr: sayAttr,
    words: words, note: note, busy: busy, day: day, moment: moment, roleBadge: roleBadge, stateBadge: stateBadge,
    personName: personName, eventLine: eventLine, confirm: confirmBox, closeConfirm: closeConfirm,
    toSignIn: toSignIn, signedOut: signedOut, spaceId: spaceId, isId: isId, path: path, norm: norm, chars: chars,
    panel: panel, onLanguage: null
  };
})();
