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
// 🏛 Clubs part 2 (2026-12-07, the owner: "Clubs should have a name but also a discreet serial number ... a super
// manager that can manage all the Clubs ... the session manager needs a player management access for their own
// players"; the contract: docs/clubs-api.md): a Club's serial (small, by its name, copyable); its players (the
// roster - one person in every Club: added by matching, the email AND the phone the same player automatically,
// otherwise the manager picks a candidate or a new player; renamed, taken off and put back, contact details where
// the server allows, two merged); its sessions (a day or an event inside the Club - the word "session" means only
// that now) and their games (taken back by a manager); its Leaderboard (the server's, read only); hand-overs that
// wait for the new owner's Accept. A player's contact details, a candidate's Clubs, a game's names: only what the
// server answers is shown - it decides who sees what (the managers of the player's own Clubs, super managers).
//
// window.PMCSpaces: {
//   el(tag, cls, text), add(parent, ...children), who(name) (a name for sentence()), say(el, key, english, vars),
//   sentence(el, key, english, vars) (who() values in <bdi>), sayAttr(el, attr, key, english, vars),
//   words(err, ctx) → [key, english, vars], note(statusEl, kind, words), busy(btn, on), day(ms), moment(ms),
//   poolDay("YYYY-MM-DD"), serial(s) → "C-000123"|null, copyText(text, node, done(ok)),
//   roleBadge(role), stateBadge(status), personName(p), eventLine(event) → <li>, confirm(placeAfter, opts),
//   closeConfirm(), toSignIn(), spaceId(id) → id|null, path(...segments), onLanguage (a page's own, after the words),
//   panel(card, opts) → { open(id, note), reload(), note(kind, words), view(), id() },
//   clubGuard(li, club, { status, reload }) → its actions row (🛡 a Club on the super managers' lists: ⏳ / 🚫, 🚩 flags,
//   ✅ / ⏳ / 🚫, Approve, 🗑 Delete…), flagToggle(list) → "Show the 🚩 flags already looked at",
//   activityLink(clubId, group, userId) → the Club's Activity filtered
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
  // words of these pages' own to go into a sentence (translated as it's drawn; vars: their own {{blanks}}, e.g. a count)
  function words_(key, english, vars) { return { t: [key, english, vars] }; }
  // nodes built here to go into a sentence as they are (a flag's people, each a link - 2026-12-09)
  function nodes_(node) { return { node: node }; }
  function plain(vars) {
    if (!vars) return vars;
    var out = {};
    Object.keys(vars).forEach(function (k) { var v = vars[k]; out[k] = v && typeof v === "object" ? (v.t ? T(v.t[0], v.t[1], v.t[2]) : v.node ? v.node.textContent : v.who) : v; });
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
      if (v && typeof v === "object" && v.t) node.appendChild(document.createTextNode(T(v.t[0], v.t[1], v.t[2])));
      else if (v && typeof v === "object" && v.node) node.appendChild(v.node);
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
  // one date per game, its pool night's (2026-12-09, the signed-in night test: "dates appear twice and disagree" - a game
  // at 3:24 AM on Dec 9 belongs to the night of Dec 8): "Night of Tue, Dec 8 · 3:24 AM" - the 5 a.m. rule, as everywhere
  function nightVars(ms) {
    if (typeof ms !== "number" || !isFinite(ms)) return null;
    var n = new Date(ms);
    if (n.getHours() < 5) n.setDate(n.getDate() - 1);
    return { day: fmt(n.getTime(), { weekday: "short", month: "short", day: "numeric" }), time: fmt(ms, { hour: "numeric", minute: "2-digit" }) };
  }
  function night(node, ms) {
    var v = nightVars(ms);
    return v ? say(node, "manage.nightOf", "Night of {{day}} · {{time}}", v) : node;
  }
  // a pool day as the server keeps it ("2026-12-05": a day session's, 5 a.m. to 5 a.m.) - that date, whatever the zone
  function poolDay(s) {
    var m = typeof s === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
    if (!m) return "";
    return fmt(Date.UTC(+m[1], +m[2] - 1, +m[3], 12), { weekday: "short", year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  }
  // a size in bytes, short (what a Club's games take)
  function bytes(n) {
    n = Number(n) || 0;
    if (n < 1024 * 1024) return Math.max(n ? 1 : 0, Math.round(n / 1024)) + " KB";
    return (Math.round(n / 1024 / 1024 * 10) / 10) + " MB";
  }
  // a Club's serial number as the server writes it (C-000123), or null
  function serial(s) { return typeof s === "string" && /^C-\d{6,9}$/.test(s) ? s : null; }
  // text to the clipboard; without one (or refused), the node's text selected for the device's own Copy
  function copyText(text, node, done) {
    var pick = function () {
      try {
        var sel = window.getSelection(), range = document.createRange();
        range.selectNodeContents(node);
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) {}
      done(false);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, pick);
    else pick();
  }

  // ---- roles, states ----
  var ROLES = {
    owner: ["manage.roleOwner", "Owner"],
    manager: ["manage.roleManager", "Manager"],
    // (🎱 2026-12-08: starts and scores the Club's games - no contacts, no members)
    starter: ["manage.roleStarter", "🎱 Game starter"],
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
  // ✏️ "(was Denis)" next to a name for a week after a rename (finding A13: the old name kept, not lost)
  function wasLine(p) {
    return p && typeof p.wasName === "string" && p.wasName ? sentence(el("span", "muted small was-name"), "manage.wasName", "(was {{name}})", { name: who(p.wasName) }) : null;
  }
  // a person as the backend has them ({ name, email }): their name, else their email
  function personName(p) {
    if (!p || typeof p !== "object") return "";
    return typeof p.name === "string" && p.name ? p.name : typeof p.email === "string" ? p.email : "";
  }

  // ---- the backend's answers in words ----
  var WORDS = {
    forbidden: ["manage.errForbidden", "Your role in this Club doesn't allow that."],
    // (2026-12-09, the night test's fixes: a played or shared player's changes are the owner's; a name kept from reuse)
    owner_only: ["manage.errOwnerOnly", "Only the Club's owner can do that here. Ask the owner."],
    name_reserved: ["manage.errNameReserved", "That name can't be used here: it's a member's scoreboard name, or a player taken off or merged in the last 30 days had it."],
    cannot_decide_own_request: ["manage.errOwnRequest", "Someone else has to answer your own request."],
    // (2026-12-08: Club admins and super managers create Clubs)
    cannot_create_club: ["manage.createAdminsOnly", "Only Club admins create Clubs. Join a Club with its invite code; its owner can make you a manager."],
    // (2026-12-09, the signed-in night test: one Club waiting for approval per account; super managers aren't disabled)
    club_waiting: ["manage.errClubWaiting", "One of your Clubs is still waiting for a super manager's approval. You can create another once it's approved."],
    cannot_disable: ["admin.errCannotDisable", "A super manager can't be disabled - not you, not another one. Remove them as a super manager first."],
    not_found: ["manage.errNotFound", "That isn't there any more - it may have been answered, removed or deleted."],
    conflict: ["manage.errConflict", "Something changed in the meantime. Here's how it stands now - please try again."],
    not_pending: ["manage.errNotPending", "That was already answered."],
    already_member: ["manage.errAlreadyMember", "You're already in this Club."],
    owner_must_transfer: ["manage.errOwnerMustTransfer", "You own this Club: hand it over to another member, or delete it, before leaving."],
    limit_reached: ["manage.errLimit", "That goes over a limit (Clubs, members or requests waiting). Take something away first, or try again later."],
    origin_not_allowed: ["manage.errOrigin", "Changes can only be made from Pool Master Counter's own pages."],
    busy: ["manage.errBusy", "Busy right now. Please try again in a moment."],
    storage_full: ["manage.errStorageFull", "The online database is full. Please tell a super manager."],
    // (2026-12-07, the security review: a Club's games have their own room - 413 quota_exceeded past it)
    quota_exceeded: ["manage.errQuota", "This Club has no room for more games. Nothing was added: a super manager can raise its limit."],
    // (🔐 2026-12-09, the signed-in night test: a ⏳ Club takes no player of another Club)
    club_pending_approval: ["manage.errClubPendingApproval", "This Club waits for a super manager's approval: until then it can't add players who play in other Clubs."]
  };
  function words(err, ctx) {
    var code = err && err.error, field = err && typeof err.field === "string" ? err.field : "";
    if (code === "already_member" && ctx === "manager") return ["manage.errAlreadyManager", "You already manage this Club."];
    if (code === "not_found" && (ctx === "code" || field === "inviteCode")) return ["manage.errNoSuchCode", "No Club has this invite code. Check it, or ask for a new one."];
    if (code === "conflict" && field === "playerName") return ["manage.errPlayerTaken", "That player name is already linked to another member."];
    // (🏛 a Club's players, games, imports and super managers - the same codes, said for what was asked)
    // (🔐 2026-12-09: a played or linked player's email and phone are the owner's of every Club they play in)
    if (code === "owner_only" && ctx === "contact") return ["manage.errContactOwnerOnly", "This player has games or an account: only the owner of every Club they play in can change their email or phone. Ask the owner."];
    if (code === "forbidden" && ctx === "contact") return ["manage.errContactForbidden", "This player also plays in Clubs you don't manage: only a super manager can change their contact details."];
    if (code === "forbidden" && ctx === "merge") return ["manage.errMergeForbidden", "One of them also plays in a Club you don't manage: only a super manager can merge them."];
    if (code === "conflict" && ctx === "merge") return ["manage.errMergeConflict", "They can't be merged: they played in the same game, or each has an account of their own."];
    // (🔀 2026-12-09, safe merges: the owner of every Club involved merges and un-merges, a linked player only a super
    // manager; a name merged away isn't made again; an un-merge's three refusals)
    if (code === "owner_only" && (ctx === "merge" || ctx === "unmerge")) return ["manage.errMergeOwnerOnly", "Only the owner of every Club these players are on, or a super manager, can merge them or undo a merge. Ask the owner."];
    if (code === "player_linked") return ["manage.errMergeLinked", "One of them is linked to an account or to a member's scoreboard name: only a super manager can merge them."];
    if (code === "merged_name") return ["manage.errMergedName", "That name was merged into {{into}} in this Club: use {{into}}.", { into: who(err.player && typeof err.player.name === "string" ? err.player.name : "") }];
    if (code === "conflict" && ctx === "unmerge" && err.reason === "undone") return ["manage.errUnmergeUndone", "This merge was already undone."];
    if (code === "conflict" && ctx === "unmerge" && err.reason === "merged_again") return ["manage.errUnmergeAgain", "The player kept was merged into another player since: un-merge that one first."];
    if (code === "conflict" && ctx === "unmerge" && err.reason === "expired") return ["manage.errUnmergeExpired", "This merge is more than 30 days old: it can't be undone any more."];
    // (🔤 2026-12-09, the signed-in night test: "Zое" - a Cyrillic о and е - next to "Zoe"; a word mixing alphabets)
    if (code === "name_lookalike") return ["manage.errNameLookalike", "That name looks just like {{like}}, already on the Club's roster: use {{like}}, or a name that looks different.", { like: who(typeof err.like === "string" ? err.like : "") }];
    if (code === "invalid_input" && err.reason === "mixed_scripts") return ["manage.errNameMixed", "A word in that name mixes alphabets - Latin letters with Cyrillic or Greek ones. Type it in one alphabet."];
    if (code === "conflict" && ctx === "void") return ["manage.errVoided", "That game was already taken back."];
    if (code === "conflict" && ctx === "super") return ["admin.errLastSuper", "This is the last super manager: name another one first."];
    if (code === "not_found" && ctx === "unlink") return ["manage.errNotLinked", "No account is linked to this player."];
    if (code === "conflict" && /^players\[\d+\]\.name$/.test(field)) return ["manage.errImportNameTaken", "Another player in that Club has this name: pick that player, or change the name."];
    if (code === "conflict" && field === "name") return ["manage.errRosterNameTaken", "Another player in this Club has that name."];
    if (code === "conflict" && ctx === "import") return ["manage.errImportFinished", "This import was merged, discarded or has expired."];
    if (code === "quota_exceeded" && ctx === "import") return ["manage.errImportQuota", "That Club has no room for more games: the merge stopped part way. Merge it again into another Club, or ask a super manager to raise the limit."];
    if ((code === "forbidden" && ctx === "import") || (code === "not_found" && ctx === "importClub")) return ["manage.errImportClub", "You can only merge into a Club you own or manage."];
    if (code === "invalid_input") {
      if (field === "name" && ctx === "player") return ["manage.errPlayerName", "Use 1 to 80 characters for the player name."];
      if (field === "name" || field === "newClubName") return ["manage.errName", "Use 1 to 80 characters for the name (letters, numbers, spaces and emoji)."];
      if (field === "playerName" || /^players\[\d+\]\.name$/.test(field)) return ["manage.errPlayerName", "Use 1 to 80 characters for the player name."];
      if (field === "email" || field === "managerEmail") return ["acct.errEmailInvalid", "Enter an email address like name@example.com."];
      if (field === "phone") return ["manage.errPhone", "Enter a phone number with its digits (a + first for another country is fine)."];
      if (field === "inviteCode") return ["manage.errCodeFormat", "Type the invite code as you were given it."];
      if (field === "label") return ["manage.errLabel", "Use up to 80 characters for the label."];
      if (field === "day") return ["manage.errDay", "Choose the session's day."];
      if (/^players\[\d+\]\.playerId$/.test(field)) return ["manage.errImportPick", "Pick one of the suggested players, or a new player."];
      if (field === "players") return ["manage.errImportMissing", "Every player with games needs a choice."];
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
  // 🔤 look-alike and near names (2026-12-09 - js/lib/name-lookalikes.js, loaded before this file; a page cached from
  // before it went without: plain text, nothing near)
  function lookalikes() { return (window.PMCLib && window.PMCLib.nameLookalikes) || null; }
  function skeletonOf(s) { var L = lookalikes(); return L ? L.skeleton(String(s || "")) : String(s || ""); }
  function chars(s) { return Array.from(s).length; }

  // ---- "are you sure?", in the page, right after placeAfter (one at a time) ----
  // opts: { words: [key, english, vars], yes: [key, english], danger (true unless false), typeName (the text to
  //   type first), body (a node under the question - e.g. what an import's merge will do), needs ({ input, ok() }: a
  //   field in the body to fill first - a take-back's reason), onYes() → Promise }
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
    if (o.body) box.appendChild(o.body);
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
    var matches = function () { return (!o.needs || o.needs.ok()) && (!input || norm(input.value).toLowerCase() === norm(o.typeName).toLowerCase()); };
    if (input) {
      yes.disabled = true;
      input.addEventListener("input", function () { yes.disabled = !matches(); });
    }
    if (o.needs) {
      yes.disabled = !matches();
      o.needs.input.addEventListener("input", function () { yes.disabled = !matches(); });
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
    (input || (o.needs && o.needs.input) || yes).focus();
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
    invite_request_cancelled: ["manage.evRequestTakenBack", "{{actor}} took back a request sent by email"],
    // (🏛 Clubs part 2 - a player only ever by id in the trail: "a player", never a name)
    handover_offered: ["manage.evHandoverOffered", "{{actor}} offered the Club to {{target}}"],
    handover_declined: ["manage.evHandoverDeclined", "{{actor}} declined the hand-over"],
    handover_cancelled: ["manage.evHandoverCancelled", "{{actor}} cancelled the hand-over"],
    game_voided: ["manage.evGameVoided", "{{actor}} took back a game"],
    import_created: ["manage.evImportCreated", "{{actor}} started importing a backup"],
    import_merged: ["manage.evImportMerged", "{{actor}} merged a backup into the Club"],
    import_discarded: ["manage.evImportDiscarded", "{{actor}} discarded a backup import"],
    players_merged: ["manage.evPlayersMerged", "{{actor}} merged two players into one"],
    players_unmerged: ["manage.evPlayersUnmerged", "{{actor}} un-merged two players"],
    player_account_linked: ["manage.evAccountLinked", "{{target}}'s account was linked to their player"],
    player_account_unlinked: ["manage.evAccountUnlinked", "{{actor}} unlinked {{target}}'s account from a player"],
    super_manager_named: ["admin.evSuperNamed", "{{actor}} named {{target}} a super manager"],
    super_manager_removed: ["admin.evSuperRemoved", "{{actor}} removed {{target}} as a super manager"],
    // (🚫 2026-12-09, the super admin's brakes - an account's, on /admin's trail)
    account_disabled: ["admin.evAccountDisabled", "{{actor}} disabled {{target}}'s account"],
    account_enabled: ["admin.evAccountEnabled", "{{actor}} enabled {{target}}'s account again"],
    account_no_new_clubs: ["admin.evNoNewClubs", "{{actor}} stopped {{target}} from creating Clubs"],
    account_new_clubs_allowed: ["admin.evNewClubsAllowed", "{{actor}} let {{target}} create Clubs again"],
    // (🔐 2026-12-09: a player of another Club asked for, and answered; a player who took herself off; "Is this you?")
    roster_request_created: ["manage.evRosterAsked", "{{actor}} asked to add a player who plays in another Club"],
    roster_request_accepted: ["manage.evRosterAccepted", "{{actor}} accepted a player's place on a roster"],
    roster_request_declined: ["manage.evRosterDeclined", "{{actor}} turned down a player's place on a roster"],
    club_player_left: ["manage.evPlayerLeftRoster", "{{actor}} took their player off the roster"],
    player_link_requested: ["manage.evLinkAsked", "{{actor}} asked to be linked to a player"],
    player_link_declined: ["manage.evLinkDeclined", "{{actor}} turned down {{target}}'s request to be linked to a player"]
  };
  var BY_DETAIL = {
    // (🎱 game starters since 2026-12-08 - said in words, never the bare "member_role_changed" / "invite_created" the
    // signed-in test of 2026-12-09 found in Activity)
    member_role_changed: { "player->manager": ["manage.evMadeManager", "{{actor}} made {{target}} a manager"], "manager->player": ["manage.evMadePlayer", "{{actor}} made {{target}} a player"],
      "player->starter": ["manage.evMadeStarter", "{{actor}} made {{target}} a 🎱 game starter"], "manager->starter": ["manage.evMadeStarter", "{{actor}} made {{target}} a 🎱 game starter"],
      "starter->manager": ["manage.evMadeManager", "{{actor}} made {{target}} a manager"], "starter->player": ["manage.evMadePlayer", "{{actor}} made {{target}} a player"] },
    // (🎱 "Ask to be a game starter" - 2026-12-09)
    request_created: { join: ["manage.evAskedJoin", "{{actor}} asked to join"], manager: ["manage.evAskedManager", "{{actor}} asked to be a manager"], starter: ["manage.evAskedStarter", "{{actor}} asked to be a 🎱 game starter"] },
    request_approved: { join: ["manage.evApprovedJoin", "{{actor}} let {{target}} join"], manager: ["manage.evApprovedManager", "{{actor}} made {{target}} a manager, as asked"], starter: ["manage.evApprovedStarter", "{{actor}} made {{target}} a 🎱 game starter, as asked"] },
    request_denied: { join: ["manage.evDeniedJoin", "{{actor}} turned down {{target}}'s request to join"], manager: ["manage.evDeniedManager", "{{actor}} turned down {{target}}'s request to be a manager"], starter: ["manage.evDeniedStarter", "{{actor}} turned down {{target}}'s request to be a 🎱 game starter"] },
    invite_created: { player: ["manage.evInvitedPlayer", "{{actor}} invited someone by email as a player"], manager: ["manage.evInvitedManager", "{{actor}} invited someone by email as a manager"], starter: ["manage.evInvitedStarter", "{{actor}} invited someone by email as a 🎱 game starter"] },
    club_player_added: { "new": ["manage.evPlayerAddedNew", "{{actor}} added a new player to the roster"], existing: ["manage.evPlayerAddedExisting", "{{actor}} added a known player to the roster"], auto: ["manage.evPlayerAddedAuto", "{{actor}} added a player matched by email and phone"] },
    // (🚪 2026-12-09: "New members by code need approval")
    join_approval_changed: { on: ["manage.evJoinApprovalOn", "{{actor}} made new members by code wait for approval"], off: ["manage.evJoinApprovalOff", "{{actor}} let new members join by code at once"] },
    club_player_updated: { name: ["manage.evPlayerRenamed", "{{actor}} renamed a player"], active: ["manage.evPlayerBack", "{{actor}} put a player back on the roster"], inactive: ["manage.evPlayerOff", "{{actor}} took a player off the roster"], contact: ["manage.evPlayerContact", "{{actor}} changed a player's contact details"] },
    // (🔤 2026-12-09: a player's name refused - a look-alike of another's on the roster, or a word mixing alphabets; the
    // name typed is never kept)
    name_lookalike_refused: { lookalike: ["manage.evNameLookalikeRefused", "{{actor}} tried a player name that looks like another player's - refused"], mixed: ["manage.evNameMixedRefused", "{{actor}} tried a player name mixing alphabets - refused"] }
  };
  // (details that carry an id after their kind - "previous:<user>", "import:<id>" - by their kind)
  var BY_PREFIX = {
    owner_transferred: { previous: ["manage.evHandoverAccepted", "{{actor}} accepted the hand-over and owns the Club now"] },
    // (🔐 since 2026-12-09 one line per email or phone changed: "contact:<change id>")
    club_player_updated: { contact: ["manage.evPlayerContact", "{{actor}} changed a player's contact details"], report: ["manage.evPlayerReport", "{{actor}} changed a player's 🔔 report"] },
    space_created: { "import": ["manage.evCreatedFromImport", "{{actor}} created the Club from a backup"] }
  };
  // (2026-12-09: events the server says more about - ev.info, accounts/src/event-extras.ts: whose game, which players,
  // who was merged into whom - in their own words. Each entry: function (ev, someone) → [key, fallback, vars] or null
  // to fall back to the plain line. One entry per kind; add yours here.)
  var EVENT_INFO = {
    // (🔎 finding A7: the player by their name in this Club, a rename old → new, an invitation's masked address and role)
    club_player_added: function (ev, someone) {
      var n = infoName(ev), w = n ? {
        "new": ["manage.evAddedNamed", "{{actor}} added {{player}} to the roster"],
        existing: ["manage.evAddedKnownNamed", "{{actor}} added {{player}}, a player known from another Club"],
        auto: ["manage.evAddedAutoNamed", "{{actor}} added {{player}}, matched by email and phone"],
        "import": ["manage.evAddedImportNamed", "{{actor}} added {{player}} from a backup"]
      }[detailKind(ev)] : null;
      return w ? [w[0], w[1], { actor: someone(ev.actor), player: who(n) }] : null;
    },
    club_player_updated: function (ev, someone) {
      var i = ev.info, kind = detailKind(ev);
      if (kind === "name" && typeof i.oldName === "string" && typeof i.newName === "string") {
        return ["manage.evRenamedNamed", "{{actor}} renamed {{old}} → {{new}}", { actor: someone(ev.actor), old: who(i.oldName), "new": who(i.newName) }];
      }
      // (🔐 2026-12-09: a contact change named - the field, both values masked: accounts/src/player-identity.ts)
      if (kind === "contact" && (i.field === "email" || i.field === "phone") && infoName(ev)) return contactWords(ev, someone);
      // (🔔 2026-12-09, D2.1: a player's report by email turned on or off - "report:on" / "report:off")
      if (kind === "report" && infoName(ev)) {
        return /:on$/.test(ev.detail) ? ["manage.evReportOnNamed", "{{actor}} turned on 🔔 report for {{player}}", { actor: someone(ev.actor), player: who(infoName(ev)) }]
          : ["manage.evReportOffNamed", "{{actor}} turned off 🔔 report for {{player}}", { actor: someone(ev.actor), player: who(infoName(ev)) }];
      }
      var n = infoName(ev), w = n ? {
        name: ["manage.evRenamedOne", "{{actor}} renamed {{player}}"],
        active: ["manage.evBackNamed", "{{actor}} put {{player}} back on the roster"],
        inactive: ["manage.evOffNamed", "{{actor}} took {{player}} off the roster"],
        contact: ["manage.evContactNamed", "{{actor}} changed {{player}}'s contact details"]
      }[kind] : null;
      return w ? [w[0], w[1], { actor: someone(ev.actor), player: who(n) }] : null;
    },
    invite_created: function (ev, someone) {
      var i = ev.info, w = typeof i.emailHint === "string" ? {
        player: ["manage.evInvitedPlayerAt", "{{actor}} invited {{email}} as a player"],
        manager: ["manage.evInvitedManagerAt", "{{actor}} invited {{email}} as a manager"],
        starter: ["manage.evInvitedStarterAt", "{{actor}} invited {{email}} as a 🎱 game starter"]
      }[i.role] : null;
      return w ? [w[0], w[1], { actor: someone(ev.actor), email: who(i.emailHint) }] : null;
    },
    player_account_linked: function (ev, someone) {
      var n = infoName(ev);
      return n ? ["manage.evAccountLinkedNamed", "{{target}}'s account was linked to {{player}}", { target: someone(ev.target), player: who(n) }] : null;
    },
    player_account_unlinked: function (ev, someone) {
      var n = infoName(ev);
      return n ? ["manage.evAccountUnlinkedNamed", "{{actor}} unlinked {{target}}'s account from {{player}}", { actor: someone(ev.actor), target: someone(ev.target), player: who(n) }] : null;
    }
  };
  function infoName(ev) { return ev.info && typeof ev.info.playerName === "string" && ev.info.playerName ? ev.info.playerName : null; }
  // (a detail's kind: "name;rename:<id>" → "name", "game:<id>" → "game")
  function detailKind(ev) { return (ev && typeof ev.detail === "string" ? ev.detail : "").split(";")[0].split(":")[0]; }
  // (🔀 2026-12-09: "Raf merged Sam (2 games) into Raf (14 games)" - each Club's own names, the counts when merged -
  // accounts/src/merge-events.ts)
  function gameCount(n) {
    n = Number(n) || 0;
    return n === 1 ? words_("manage.gamesCountOne", "1 game") : words_("manage.gamesCount", "{{n}} games", { n: n });
  }
  EVENT_INFO.players_merged = function (ev, someone) {
    var i = ev.info;
    if (typeof i.fromName !== "string" || typeof i.intoName !== "string") return null;
    var vars = { actor: someone(ev.actor), from: who(i.fromName), into: who(i.intoName), fromGames: gameCount(i.fromGames), intoGames: gameCount(i.intoGames) };
    return typeof i.undoneAt === "number"
      ? ["manage.evPlayersMergedUndone", "{{actor}} merged {{from}} ({{fromGames}}) into {{into}} ({{intoGames}}) - un-merged since", vars]
      : ["manage.evPlayersMergedInfo", "{{actor}} merged {{from}} ({{fromGames}}) into {{into}} ({{intoGames}})", vars];
  };
  EVENT_INFO.players_unmerged = function (ev, someone) {
    var i = ev.info;
    if (typeof i.fromName !== "string" || typeof i.intoName !== "string") return null;
    return ["manage.evPlayersUnmergedInfo", "{{actor}} un-merged {{from}} ({{fromGames}}) from {{into}}", { actor: someone(ev.actor), from: who(i.fromName), into: who(i.intoName), fromGames: gameCount(i.fromGames) }];
  };
  // 🔐 a player's email or phone changed, in words: "k***@example.com", "•••• 1234" - and whether a new email was confirmed
  function contactWords(ev, someone) {
    var i = ev.info, vars = { actor: someone(ev.actor), player: who(infoName(ev)), from: who(i.from || ""), to: who(i.to || "") }, email = i.field === "email";
    if (!i.to) return email ? ["manage.evEmailRemoved", "{{actor}} removed {{player}}'s email ({{from}})", vars] : ["manage.evPhoneRemoved", "{{actor}} removed {{player}}'s phone ({{from}})", vars];
    if (!i.from) return email ? ["manage.evEmailSet", "{{actor}} gave {{player}} the email {{to}}", vars] : ["manage.evPhoneSet", "{{actor}} gave {{player}} the phone {{to}}", vars];
    if (!email) return ["manage.evPhoneChanged", "{{actor}} changed {{player}}'s phone from {{from}} to {{to}}", vars];
    if (i.state === "waiting" && !(typeof i.expiresAt === "number" && i.expiresAt <= Date.now())) return ["manage.evEmailWaiting", "{{actor}} changed {{player}}'s email from {{from}} to {{to}} - waiting for its confirmation", vars];
    if (i.state === "confirmed") return ["manage.evEmailConfirmed", "{{actor}} changed {{player}}'s email from {{from}} to {{to}} - confirmed", vars];
    if (i.state === "waiting" || i.state === "replaced") return ["manage.evEmailNotConfirmed", "{{actor}} asked to change {{player}}'s email from {{from}} to {{to}} - never confirmed", vars];
    return ["manage.evEmailChanged", "{{actor}} changed {{player}}'s email from {{from}} to {{to}}", vars];
  }
  // (🔐 2026-12-09 - accounts/src/player-identity.ts: ⏳ a player of another Club asked for - in the asking Club,
  // waiting; in her own Clubs, which Club asks - and answered; one who took herself off; "Is this you?"; B5.4's own link)
  function askedLine(keys) {
    return function (ev, someone) {
      var n = infoName(ev), club = ev.info.club && typeof ev.info.club.name === "string" ? ev.info.club.name : null;
      if (!n) return null;
      return club ? [keys[0], keys[1], { actor: someone(ev.actor), player: who(n), club: who(club) }] : [keys[2], keys[3], { actor: someone(ev.actor), player: who(n) }];
    };
  }
  EVENT_INFO.roster_request_created = askedLine(["manage.evRosterAskedFrom", "{{actor}} asked to add {{player}} to {{club}}", "manage.evRosterAskedHere", "{{actor}} asked to add {{player}} - waiting for their Accept"]);
  EVENT_INFO.roster_request_accepted = askedLine(["manage.evRosterAcceptedFrom", "{{actor}} let {{player}} join {{club}}", "manage.evRosterAcceptedHere", "{{actor}} said yes: {{player}} is on the roster now"]);
  EVENT_INFO.roster_request_declined = askedLine(["manage.evRosterDeclinedFrom", "{{actor}} turned down adding {{player}} to {{club}}", "manage.evRosterDeclinedHere", "{{actor}} said no: {{player}} isn't on the roster"]);
  EVENT_INFO.club_player_left = function (ev, someone) {
    var n = infoName(ev);
    return n ? ["manage.evPlayerLeftNamed", "{{actor}} took their player {{player}} off the roster", { actor: someone(ev.actor), player: who(n) }] : null;
  };
  EVENT_INFO.player_link_requested = function (ev, someone) {
    var n = infoName(ev);
    return n ? ["manage.evLinkAskedNamed", "{{actor}} asked to be linked to {{player}}", { actor: someone(ev.actor), player: who(n) }] : null;
  };
  EVENT_INFO.player_link_declined = function (ev, someone) {
    var n = infoName(ev);
    return n ? ["manage.evLinkDeclinedNamed", "{{actor}} turned down {{target}}'s request to be linked to {{player}}", { actor: someone(ev.actor), target: someone(ev.target), player: who(n) }] : null;
  };
  EVENT_INFO.player_linked = function (ev, someone) {
    return ev.info.own === true ? ["manage.evLinkedOwn", "{{target}} was linked to their own player's name here", { target: someone(ev.target) }] : null;
  };
  // (🔤 a look-alike refused: the player it looked like, by their name here - accounts/src/name-lookalikes.ts)
  EVENT_INFO.name_lookalike_refused = function (ev, someone) {
    var n = infoName(ev);
    return n && detailKind(ev) === "lookalike" ? ["manage.evNameLookalikeNamed", "{{actor}} tried a player name that looks like {{player}} - refused", { actor: someone(ev.actor), player: who(n) }] : null;
  };
  function eventWords(type, detail) {
    detail = detail.split(";")[0]; // (what follows ";" points at the feature's own row - src/event-extras.ts)
    var has = Object.prototype.hasOwnProperty, kind = detail.split(":")[0];
    if (detail.indexOf(":") > 0 && has.call(BY_PREFIX, type) && has.call(BY_PREFIX[type], kind)) return BY_PREFIX[type][kind];
    if (has.call(EVENTS, type)) return EVENTS[type];
    if (has.call(BY_DETAIL, type) && has.call(BY_DETAIL[type], detail)) return BY_DETAIL[type][detail];
    return null;
  }
  function eventLine(ev) {
    var li = el("li");
    var type = ev && typeof ev.type === "string" ? ev.type : "";
    var detail = ev && typeof ev.detail === "string" ? ev.detail : "";
    var w = eventWords(type, detail);
    var someone = function (p) { var n = personName(p); return n ? who(n) : words_("manage.someone", "Someone"); };
    var line = el("span");
    var said = ev && ev.info && Object.prototype.hasOwnProperty.call(EVENT_INFO, type) ? EVENT_INFO[type](ev, someone) : null;
    if (said) sentence(line, said[0], said[1], said[2]);
    else if (w) sentence(line, w[0], w[1], { actor: someone(ev.actor), target: someone(ev.target) });
    else line.textContent = type; // (a kind this page doesn't know yet: its name, as text)
    li.appendChild(line);
    if (ev && ev.viaSiteManager) li.appendChild(say(el("span", "muted small"), "manage.evViaSite", "(as a super manager)"));
    var t = el("time", null, moment(ev && ev.at));
    if (ev && typeof ev.at === "number") t.dateTime = new Date(ev.at).toISOString();
    li.appendChild(t);
    return li;
  }

  // ---- ↩ a Club's games in words (2026-12-09, the signed-in night test: "Raf took back a game" - which, whose, why?
  // accounts/src/game-events.ts hangs the game's players, date, reason and role on each event as ev.info) ----
  // A take-back's reason: the scoreboard's and the owner's codes in words, anything else as typed (a name-like <bdi>).
  var REASONS = {
    "board:undo": ["manage.reasonUndo", "↩ Undo on the scoreboard"],
    "board:fix": ["manage.reasonFix", "✏️ a score fixed on the scoreboard"],
    "board:winner": ["manage.reasonWinner", "✏️ another winner on the scoreboard"],
    "board:reset": ["manage.reasonReset", "the scoreboard's games reset"],
    "held:late": ["manage.reasonHeldLate", "⏳ sent too late, not counted"],
    "held:burst": ["manage.reasonHeldBurst", "⏳ too many in an hour, not counted"],
    "held:import": ["manage.reasonHeldImport", "⏳ a backup not approved"]
  };
  function reasonWords(r) {
    if (typeof r !== "string" || !r) return words_("manage.reasonNone", "no reason given");
    return Object.prototype.hasOwnProperty.call(REASONS, r) ? words_(REASONS[r][0], REASONS[r][1]) : who(r);
  }
  // ⏳ why a game waits for the Club's owner
  var HELD = {
    late: ["manage.heldLate", "⏳ Sent late - waiting for the owner"],
    burst: ["manage.heldBurst", "⏳ Over 60 in an hour - waiting for the owner"],
    "import": ["manage.heldImport", "⏳ From a backup - waiting for the owner"]
  };
  function heldBadge(h) {
    return Object.prototype.hasOwnProperty.call(HELD, h) ? say(el("span", "badge state-pending"), HELD[h][0], HELD[h][1]) : null;
  }
  // a time of day ("3:33 AM"); another day than `sameDayAs`: with its date
  function clock(ms, sameDayAs) {
    if (typeof ms !== "number") return "";
    if (typeof sameDayAs === "number" && new Date(ms).toDateString() !== new Date(sameDayAs).toDateString()) return moment(ms);
    return fmt(ms, { hour: "numeric", minute: "2-digit" });
  }
  // an event's game: its winners, its losers (with the score after them when both are known)
  function infoGame(info) {
    var list = info && Array.isArray(info.players) ? info.players.filter(function (p) { return p && typeof p.name === "string"; }) : [];
    var w = list.filter(function (p) { return p.won === true; }), l = list.filter(function (p) { return p.won !== true; });
    if (!w.length || !l.length) return null;
    var names = function (side) { return side.map(function (p) { return p.name; }).join(", "); };
    var score = typeof w[0].score === "number" && typeof l[0].score === "number" ? " " + w[0].score + "–" + l[0].score : "";
    return { winners: who(names(w)), losers: who(names(l) + score), when: typeof info.playedAt === "number" ? moment(info.playedAt) : "" };
  }
  function gameVars(ev, someone, more) {
    var g = infoGame(ev.info);
    if (!g) return null;
    var vars = { actor: someone(ev.actor), winners: g.winners, losers: g.losers, when: g.when };
    Object.keys(more || {}).forEach(function (k) { vars[k] = more[k]; });
    return vars;
  }
  EVENT_INFO.game_recorded = function (ev, someone) {
    var v = gameVars(ev, someone);
    if (!v) return null;
    return ev.info.held ? ["manage.evGameRecordedHeld", "{{actor}} recorded a game played {{when}}: {{winners}} beat {{losers}} - ⏳ waiting for the owner", v]
      : ["manage.evGameRecordedInfo", "{{actor}} recorded a game: {{winners}} beat {{losers}}", v];
  };
  EVENT_INFO.game_voided = function (ev, someone) {
    var v = gameVars(ev, someone, { reason: reasonWords(ev.info.reason) });
    return v && ["manage.evGameVoidedInfo", "{{actor}} took back a game ({{winners}} beat {{losers}}, {{when}}) · {{reason}}", v];
  };
  EVENT_INFO.game_restored = function (ev, someone) {
    var v = gameVars(ev, someone);
    return v && ["manage.evGameRestoredInfo", "{{actor}} put back a game ({{winners}} beat {{losers}}, {{when}})", v];
  };
  EVENT_INFO.game_void_requested = function (ev, someone) {
    var v = gameVars(ev, someone, { reason: reasonWords(ev.info.reason) });
    return v && ["manage.evVoidAskedInfo", "{{actor}} asked to take back a game ({{winners}} beat {{losers}}, {{when}}) · {{reason}}", v];
  };
  EVENT_INFO.game_void_approved = function (ev, someone) {
    var v = gameVars(ev, someone, { requester: someone(ev.info.requester), reason: reasonWords(ev.info.reason) });
    return v && ["manage.evVoidApprovedInfo", "{{actor}} took back a game {{requester}} asked about ({{winners}} beat {{losers}}, {{when}}) · {{reason}}", v];
  };
  EVENT_INFO.game_void_declined = function (ev, someone) {
    var v = gameVars(ev, someone, { requester: someone(ev.info.requester) });
    return v && ["manage.evVoidDeclinedInfo", "{{actor}} kept a game {{requester}} asked to take back ({{winners}} beat {{losers}}, {{when}})", v];
  };
  // (their plain lines, when the server says no more - a game since purged, an older server)
  EVENTS.game_recorded = ["manage.evGameRecorded", "{{actor}} recorded a game"];
  EVENTS.game_restored = ["manage.evGameRestored", "{{actor}} put back a game that was taken back"];
  EVENTS.game_void_requested = ["manage.evVoidAsked", "{{actor}} asked to take back a game"];
  EVENTS.game_void_approved = ["manage.evVoidApproved", "{{actor}} took back a game, as asked"];
  EVENTS.game_void_declined = ["manage.evVoidDeclined", "{{actor}} kept a game someone asked to take back"];
  EVENTS.held_games_counted = ["manage.evHeldCounted", "{{actor}} counted games that waited for the owner"];
  EVENTS.held_games_taken_back = ["manage.evHeldTakenBack", "{{actor}} took back games that waited for the owner"];
  // (🌙 2026-12-09, the end of the evening: a night closed or opened again, its results emailed, a game's winner
  // changed, a player saying a change to their record is wrong)
  EVENTS.session_closed = ["manage.evNightClosed", "{{actor}} closed the night"];
  EVENTS.session_reopened = ["manage.evNightReopened", "{{actor}} opened the night again"];
  EVENTS.night_emailed = ["manage.evNightEmailed", "{{actor}} emailed the night's results"];
  EVENTS.night_phones_read = ["manage.evNightPhonesRead", "{{actor}} looked up the players' phones to text the night's report"];
  EVENTS.game_winner_changed = ["manage.evWinnerChanged", "{{actor}} changed a game's winner"];
  EVENTS.record_disputed = ["manage.evRecordDisputed", "A player said a change to their record is wrong"];
  EVENT_INFO.game_winner_changed = function (ev, someone) {
    var v = gameVars(ev, someone, { reason: reasonWords(ev.info.reason) });
    return v && ["manage.evWinnerChangedInfo", "{{actor}} changed a game's winner: now {{winners}} beat {{losers}} ({{when}}) · {{reason}}", v];
  };
  EVENT_INFO.session_closed = function (ev, someone) {
    if (typeof ev.info.day !== "string") return null;
    return ev.actor ? ["manage.evNightClosedDay", "{{actor}} closed the night of {{day}}", { actor: someone(ev.actor), day: who(ev.info.day) }]
      : ["manage.evNightClosedAuto", "The night of {{day}} closed at 5 a.m.", { day: who(ev.info.day) }];
  };
  EVENT_INFO.session_reopened = function (ev, someone) {
    if (typeof ev.info.day !== "string") return null;
    return ["manage.evNightReopenedDay", "{{actor}} opened the night of {{day}} again · {{reason}}", { actor: someone(ev.actor), day: who(ev.info.day), reason: reasonWords(ev.info.reason) }];
  };
  BY_DETAIL.club_player_added["import"] = ["manage.evPlayerAddedImport", "{{actor}} added a player from a backup"];
  // (🎱 virtual tables, 2026-12-09 - accounts/src/table-events.ts: the table's number, the player's name)
  EVENTS.table_taken_over = ["manage.evTableTakenOver", "{{actor}} took over a table"];
  EVENTS.table_closed = ["manage.evTableClosed", "{{actor}} closed a table"];
  EVENTS.table_player_freed = ["manage.evTablePlayerFreed", "{{actor}} freed a player at a table"];
  EVENT_INFO.table_taken_over = function (ev, someone) {
    return typeof ev.info.tableNumber === "number" ? ["manage.evTableTakenOverInfo", "{{actor}} took over Table {{n}}", { actor: someone(ev.actor), n: ev.info.tableNumber }] : null;
  };
  EVENT_INFO.table_closed = function (ev, someone) {
    return typeof ev.info.tableNumber === "number" ? ["manage.evTableClosedInfo", "{{actor}} closed Table {{n}}: its players are free", { actor: someone(ev.actor), n: ev.info.tableNumber }] : null;
  };
  EVENT_INFO.table_player_freed = function (ev, someone) {
    var n = infoName(ev);
    return n && typeof ev.info.tableNumber === "number" ? ["manage.evTablePlayerFreedInfo", "{{actor}} freed {{player}} at Table {{n}}", { actor: someone(ev.actor), player: who(n), n: ev.info.tableNumber }] : null;
  };

  // 🔎 repeats grouped (finding A7: "Sam took back 79 games · show" - not 79 lines): a run of at least 3 lines in a row by
  // the same person, of the same kind, is one line with its count and its time span; "show" opens the lines themselves
  var GROUP_WORDS = {
    game_voided: ["manage.grpVoided", "{{actor}} took back {{n}} games"],
    game_restored: ["manage.grpRestored", "{{actor}} put back {{n}} games"],
    game_recorded: ["manage.grpRecorded", "{{actor}} recorded {{n}} games"],
    club_player_added: ["manage.grpAdded", "{{actor}} added {{n}} players to the roster"],
    "club_player_updated:inactive": ["manage.grpOff", "{{actor}} took {{n}} players off the roster"],
    "club_player_updated:active": ["manage.grpBack", "{{actor}} put {{n}} players back on the roster"],
    "club_player_updated:name": ["manage.grpRenamed", "{{actor}} renamed {{n}} players"],
    "club_player_updated:contact": ["manage.grpContact", "{{actor}} changed the contact details of {{n}} players"],
    players_merged: ["manage.grpMerged", "{{actor}} merged {{n}} players into others"],
    invite_created: ["manage.grpInvited", "{{actor}} sent {{n}} invitations"]
  };
  var GROUP_MIN = 3;
  function groupKey(ev) {
    var actor = ev && ev.actor && typeof ev.actor.userId === "string" ? ev.actor.userId : "";
    return (ev && ev.type) + "|" + detailKind(ev) + "|" + actor + "|" + (ev && ev.spaceId);
  }
  // the lines in runs: [ev] alone, or [ev, ev, ev…] for a group
  function groupEvents(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (ev) {
      var last = out[out.length - 1];
      if (last && groupKey(last[0]) === groupKey(ev)) last.push(ev);
      else out.push([ev]);
    });
    // (short runs stay as they were: one line each)
    return out.reduce(function (acc, run) { return run.length >= GROUP_MIN ? acc.concat([run]) : acc.concat(run.map(function (ev) { return [ev]; })); }, []);
  }
  function eventGroupLine(run) {
    var first = run[0], li = el("li", "event-group");
    li.setAttribute("data-count", String(run.length));
    var kind = first.type + ":" + detailKind(first), w = GROUP_WORDS[kind] || GROUP_WORDS[first.type];
    var someone = personName(first.actor) ? who(personName(first.actor)) : words_("manage.someone", "Someone");
    var line = el("span");
    if (w) sentence(line, w[0], w[1], { actor: someone, n: run.length });
    else { line.appendChild(eventLine(first).firstChild); line.appendChild(sentence(el("span", "muted small"), "manage.grpTimes", " (×{{n}})", { n: run.length })); }
    li.appendChild(line);
    // (newest first: the span from the oldest of the run to the newest)
    var span = el("time", null, moment(run[run.length - 1].at) + " – " + moment(first.at));
    li.appendChild(span);
    var open = button("link-btn", "manage.grpShow", "show");
    var inner = el("ul", "events event-group-lines");
    inner.hidden = true;
    open.setAttribute("aria-expanded", "false");
    open.addEventListener("click", function () {
      if (!inner.firstChild) run.forEach(function (ev) { inner.appendChild(eventLine(ev)); });
      inner.hidden = !inner.hidden;
      open.setAttribute("aria-expanded", inner.hidden ? "false" : "true");
      say(open, inner.hidden ? "manage.grpShow" : "manage.grpHide", inner.hidden ? "show" : "hide");
    });
    add(li, document.createTextNode(" · "), open, inner);
    return li;
  }
  // a trail drawn into `ul`, its repeats grouped (decorate: what a page adds to each single line - /admin's Club)
  function eventItems(ul, list, decorate) {
    groupEvents(list).forEach(function (run) {
      var li = run.length > 1 ? eventGroupLine(run) : eventLine(run[0]);
      ul.appendChild(decorate ? decorate(li, run[0]) || li : li);
    });
    return ul;
  }

  // 🔎 the trail's filters (finding A7): a kind (src/activity.ts ACTIVITY_KINDS), a person - and on /admin, a Club.
  // filter: { kind, actor, club? }; people: [[userId, name]]; clubs: [[spaceId, name]] or null; onChange(filter).
  var ACTIVITY_KINDS = [
    ["", "manage.actAllKinds", "Everything"], ["recorded", "manage.actRecorded", "Games recorded"], ["voids", "manage.actVoids", "Games taken back"],
    ["merges", "manage.actMerges", "Merges"], ["renames", "manage.actRenames", "Renames"], ["contacts", "manage.actContacts", "Contact details and accounts"],
    ["roster", "manage.actRoster", "Roster changes"], ["imports", "manage.actImports", "Backups"], ["members", "manage.actMembers", "Members and invitations"],
    ["club", "manage.actClub", "The Club itself"], ["tables", "manage.actTables", "🎱 Tables"]
  ];
  function activityFilters(filter, people, clubs, onChange) {
    var row = el("div", "row-actions activity-filters");
    var pick = function (labelKey, labelEnglish, options, value, field) {
      var lab = el("label", "small");
      lab.appendChild(say(el("span"), labelKey, labelEnglish));
      var sel = el("select");
      options.forEach(function (o) {
        var opt = el("option");
        opt.value = o[0];
        if (o.length === 3) say(opt, o[1], o[2]); else opt.textContent = o[1];
        sel.appendChild(opt);
      });
      sel.value = value || "";
      sel.addEventListener("change", function () { var f = { kind: filter.kind, actor: filter.actor, club: filter.club }; f[field] = sel.value; onChange(f); });
      add(lab, document.createTextNode(" "), sel);
      return lab;
    };
    row.appendChild(pick("manage.actKind", "Show", ACTIVITY_KINDS, filter.kind, "kind"));
    var everyone = [["", "manage.actEveryone", "Everyone"]].concat(people || []);
    if (filter.actor && !(people || []).some(function (p) { return p[0] === filter.actor; })) everyone.push([filter.actor, "manage.actSomeone", "One person"]);
    row.appendChild(pick("manage.actBy", "By", everyone, filter.actor, "actor"));
    if (clubs) row.appendChild(pick("manage.actIn", "In", [["", "manage.actEveryClub", "Every Club"]].concat(clubs), filter.club, "club"));
    return row;
  }
  // the filter as the events route's query ("&kind=voids&actor=<id>")
  function activityQuery(filter) {
    var out = "";
    if (filter && filter.kind && ACTIVITY_KINDS.some(function (k) { return k[0] === filter.kind; })) out += "&kind=" + encodeURIComponent(filter.kind);
    if (filter && filter.actor && isId(filter.actor)) out += "&actor=" + encodeURIComponent(filter.actor);
    return out;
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
        // (on the board's list silently - 🏠 gone home, not here tonight: out of the Winner Stays line and out of the live
        // 👥 Players sheet until searched there and brought back; 2026-12-09, the signed-in night test - C8: a roster
        // player added here popped into the live Players sheet)
        added.forEach(function (n) {
          state.players.push({ id: playerId(), name: n, voice: state.players.length % 6, playing: false, teamId: null, balls: 0, away: true });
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

  // ---- ✉️ the addresses this device typed for invitations (2026-12-09, the signed-in night test: every waiting invitation
  // read "l***@gmail.com") - kept here, on the inviter's own device, by invitation, and shown under "Invitations waiting"
  // to whoever typed them (they know them already). Never sent anywhere: the database keeps only a hash and the masked
  // hint. Forgotten once the invitation isn't listed any more, or after 15 days ----
  var TYPED_KEY = "pmcSpaces.typedInvites.v1";
  function typedInvites() {
    try {
      var v = JSON.parse(localStorage.getItem(TYPED_KEY) || "{}");
      return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }
  function keepTyped(all) {
    try { localStorage.setItem(TYPED_KEY, JSON.stringify(all)); } catch (e) {}
  }
  function rememberTyped(spaceId, invite, email) {
    if (!invite || !isId(invite.id) || typeof email !== "string" || !email) return;
    var all = typedInvites(), cut = Date.now() - 15 * 86400000;
    Object.keys(all).forEach(function (k) { if (!all[k] || !(all[k].at > cut)) delete all[k]; });
    all[invite.id] = { space: spaceId, email: email.slice(0, 254), at: Date.now() };
    keepTyped(all);
  }
  // (the ones of this Club no longer waiting: forgotten)
  function forgetTypedExcept(spaceId, ids) {
    var all = typedInvites(), changed = false;
    Object.keys(all).forEach(function (k) { if (all[k] && all[k].space === spaceId && ids.indexOf(k) === -1) { delete all[k]; changed = true; } });
    if (changed) keepTyped(all);
  }

  // a game's score as a line (2026-12-09, the signed-in night test: team racks read "0–0" - a team game's players have no
  // points of their own): a team rack "1–0", or the race score at that rack ("3–1", "5–3, race won") when its race tally
  // came with it; one against one, the points as sent
  function gameScore(game) {
    var w = Array.isArray(game.winners) ? game.winners : [], l = Array.isArray(game.losers) ? game.losers : [];
    if (!w[0] || !l[0]) return "";
    if (game.isTeam) {
      var tally = game.details && game.details.raceTally && typeof game.details.raceTally === "object" ? game.details.raceTally : null;
      var most = function (side) {
        return side.reduce(function (m, p) { return Math.max(m, tally && p && typeof tally[p.name] === "number" ? tally[p.name] : -1); }, -1);
      };
      var a = most(w), b = most(l);
      if (Number(game.raceTarget) > 1 && a > 0 && b >= 0) return game.wonRace ? T("manage.scoreRaceWon", "{{score}}, race won", { score: a + "–" + b }) : a + "–" + b;
      return "1–0";
    }
    return typeof w[0].score === "number" && typeof l[0].score === "number" ? w[0].score + "–" + l[0].score : "";
  }

  // ---- one session: its people, requests, invitations, code, settings and activity ----
  // opts: { prefix, back: [key, english], viewPath(id), eventsPath(id, before), restorePath(id) (admin),
  //   onBack(), onGone(), onLeft(name), onDeleted(name) }
  function panel(card, opts) {
    var view = null, id = null, roster = null, rosterId = null;
    var events = [], eventsBefore = null, eventsOpen = false, eventsFilter = { kind: "", actor: "" };
    var contacts = null, contactsOpen = false;
    // 🏛 the Club's players (GET players?inactive=1), its sessions (page by page) and each one opened with its games,
    // its Leaderboard (read when asked for); the add-player and new-session forms kept while the Club is open
    var players = null, sessions = null, sessionsCursor = null, openGames = {}, board = null, boardOpen = false;
    var clubRatings = Object.create(null); // (player id -> the Club's own rating - read with the players: B4)
    var addForm = null, sessionForm = null, clubTicket = 0;
    // ↩ take-backs waiting for this account's answer (GET void-requests), ⏳ what waits for the owner (GET held-games),
    // the sessions with no counted game shown or not, 🧹 Clean up's form (2026-12-09)
    var voidAsks = null, held = null, showEmpty = false, cleanForm = null;
    // 🌙 Tonight: the night shown (the newest day session, or the one an emailed link names), its summary from the
    // server (GET .../sessions/:sid/night), "Email me a copy" ticked or not, and the one to bring into view once drawn
    var tonight = null, tonightFor = null, tonightCopy = false, tonightWanted = null;
    var liveTables = null; // (🎱 the Club's live tables - "Tables now", for its managers - 2026-12-09)

    var head = el("div", "space-head");
    var nav = el("div", "toolbar");
    var back = button("link-btn", opts.back[0], opts.back[1]);
    back.addEventListener("click", function () { closeConfirm(); opts.onBack(); });
    var again = button("secondary", "manage.refresh", "🔄 Refresh");
    again.addEventListener("click", function () {
      closeConfirm();
      busy(again, true);
      load().then(function (ok) { return ok ? loadClub() : null; }).then(function () { busy(again, false); });
    });
    add(nav, back, again);
    var title = el("h2");
    title.id = opts.prefix + "-name";
    title.tabIndex = -1;
    title.dir = "auto";
    // (the Club's serial number: small, under its name - the one that never changes; Copy beside it)
    var serialLine = el("p", "serial-line");
    serialLine.id = opts.prefix + "-serial";
    var serialText = el("span", "serial");
    var serialCopy = button("link-btn serial-copy", "manage.copySerial", "Copy");
    sayAttr(serialCopy, "aria-label", "manage.copySerialAria", "Copy the Club's number");
    serialCopy.addEventListener("click", function () {
      var s = view && serial(view.serial);
      if (!s) return;
      copyText(s, serialText, function (ok) {
        notes("top", ok ? "ok" : "info", ok ? ["manage.serialCopied", "Club number {{serial}} copied.", { serial: s }] : ["manage.copySelect", "The code is selected: copy it with your device's Copy."]);
      });
    });
    // (and, as discreetly, the room its games take - gamesBytes against quotaBytes: 2026-12-07)
    var serialUse = el("span", "serial-use");
    add(serialLine, serialText, serialCopy, serialUse);
    serialLine.hidden = true;
    var facts = el("p", "facts");
    add(head, nav, title, serialLine, facts);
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
    block("tonight", "manage.tonightTitle", "🌙 Tonight");
    block("roster", "manage.rosterTitle", "Players");
    block("contacts", "manage.addPlayersTitle", "➕ Add players");
    block("sessions", "manage.sessionsTitle", "Sessions and games");
    block("leaderboard", "manage.leaderboardTitle", "Leaderboard");
    block("members", "manage.membersTitle", "Members");
    block("code", "manage.codeTitle", "Invite code");
    block("invite", "manage.inviteTitle", "Invite by email");
    block("settings", "manage.settingsTitle", "The Club itself");
    block("activity", "manage.activityTitle", "Activity");
    // (🔔 who came in by the code, or asked, that I haven't marked seen: a count beside the Members title - 2026-12-09)
    var membersNew = el("span", "badge state-pending");
    membersNew.hidden = true;
    B.members.h.__mt = null;
    add(clear(B.members.h), say(el("span"), "manage.membersTitle", "Members"), document.createTextNode(" "), membersNew);

    function notes(blockName, kind, w) {
      Object.keys(B).forEach(function (k) { note(B[k].status, "", null); });
      note(top, "", null);
      if (w) note(blockName === "top" ? top : B[blockName].status, kind, w);
      if (blockName === "top" && w) { top.focus({ preventScroll: true }); top.scrollIntoView({ block: "center" }); }
    }
    function caps(v) {
      // (a super manager - GET /spaces/:id's superManager; "siteManager", the older word, says the same)
      var site = v.superManager === true, dead = typeof v.deletedAt === "number";
      var owner = v.role === "owner", manager = v.role === "manager";
      return {
        site: site, dead: dead, role: v.role,
        // (🎱 a game starter's: the Club's games - not its contacts, members or invitations)
        games: !dead && (site || owner || manager || v.role === "starter"),
        members: !dead && (site || owner || manager),
        managers: !dead && (site || owner),
        owner: !dead && (site || owner),
        me: v.me && typeof v.me.userId === "string" ? v.me.userId : null
      };
    }

    // ✉️ the invitations in view (the invite code first, Invite by email under it), the email box focused - false when
    // this Club doesn't show them to this account
    function showBlock(name) {
      if (name && typeof name === "object" && name.block === "activity" && B.activity && !B.activity.sec.hidden) {
        B.activity.sec.scrollIntoView({ block: "start" });
        return true;
      }
      // (🌙 the night's results email's link - show=tonight&session=<id>: brought into view once it's drawn)
      if (name && typeof name === "object" && name.block === "tonight") {
        tonightWanted = { session: name.session || null };
        return false;
      }
      if (name !== "invite" || !B.invite || B.invite.sec.hidden) return false;
      (B.code && !B.code.sec.hidden ? B.code : B.invite).sec.scrollIntoView({ block: "start" });
      var box = B.invite.body.querySelector("input[type=email]");
      if (box) box.focus({ preventScroll: true });
      return true;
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
      var sn = serial(v.serial);
      serialLine.hidden = !sn;
      if (sn) say(serialText, "manage.serialLabel", "Club № {{serial}}", { serial: sn });
      // (the room its games take - its owner, managers and super managers only: 2026-12-09, the signed-in night test -
      // "players see 'games: 0 KB of 50 MB'")
      if (sn && c.members && typeof v.gamesBytes === "number" && typeof v.quotaBytes === "number" && v.quotaBytes > 0) say(serialUse, "manage.gamesUse", "games: {{used}} of {{quota}}", { used: bytes(v.gamesBytes), quota: bytes(v.quotaBytes) });
      else { serialUse.__mt = null; serialUse.textContent = ""; }
      clear(facts);
      if (c.role) add(facts, roleBadge(c.role));
      else if (c.site) add(facts, say(el("span", "badge role-owner"), "manage.siteManagerBadge", "Super manager"));
      if (c.dead) add(facts, say(el("span", "badge state-deleted"), "manage.deletedBadge", "Deleted"));
      var n = Number(v.memberCount) || 0;
      add(facts, say(el("span"), n === 1 ? "manage.memberCountOne" : "manage.memberCount", n === 1 ? "1 member" : "{{n}} members", { n: n }));
      if (typeof v.gameCount === "number") {
        var g = v.gameCount;
        add(facts, say(el("span"), g === 1 ? "manage.gameCountOne" : "manage.gameCount", g === 1 ? "1 game" : "{{n}} games", { n: g }));
      }
      if (typeof v.createdAt === "number") add(facts, say(el("span"), "manage.createdOn", "Started {{date}}", { date: day(v.createdAt) }));
      // (⏳ / 🚫 its games and ratings - 2026-12-09: a new Club counts once a super manager approves it)
      if (v.ratingsMode === "pending") add(facts, say(el("span", "badge state-pending"), "manage.ratingsPending", "⏳ Waiting for approval: games don't count for ratings yet"));
      else if (v.ratingsMode === "excluded") add(facts, say(el("span", "badge state-denied"), "manage.ratingsExcluded", "🚫 Not counted for ratings"));
      renderYou(v, c);
      renderRequests(v, c);
      renderTonight(v, c);
      renderRoster(v, c);
      renderSessions(v, c);
      renderLeaderboard(v, c);
      renderMembers(v, c);
      renderCode(v, c);
      renderInvite(v, c);
      renderContacts(v, c);
      renderSettings(v, c);
      renderActivity(v, c);
    }

    // -- you: what your role lets you do; my requests waiting (Take back…); ask to be a 🎱 game starter or a manager;
    // off the player list ("ask a manager"); leave --
    function renderYou(v, c) {
      var b = B.you, body = clear(b.body);
      b.sec.hidden = false;
      var line = el("p", "help");
      if (c.role === "owner") say(line, "manage.youOwner", "You own this Club: you manage everything in it, and you name its managers.");
      else if (c.role === "manager") say(line, "manage.youManager", "You help manage this Club: its players, requests, invitations and invite code.");
      else if (c.role === "starter") say(line, "manage.youStarter", "You start and score this Club's games. Its contacts, members and invitations are for its owner and managers.");
      else if (c.role === "player") say(line, "manage.youPlayer", "You can see this Club's games and scores, but not change them.");
      else say(line, "manage.youSite", "You see this Club as a super manager.");
      body.appendChild(line);
      if (v.me && typeof v.me.playerName === "string" && v.me.playerName) {
        body.appendChild(sentence(el("p", "help"), "manage.yourPlayerName", "On the scoreboard you're {{name}}.", { name: who(v.me.playerName) }));
      }
      // (a member off the Club's player list - 2026-12-09, the signed-in night test)
      if ((c.role === "player" || c.role === "starter") && v.me && v.me.onRoster === false && !c.dead) {
        body.appendChild(say(el("p", "hint not-on-roster"), "manage.notOnRoster", "You're a member but not on this Club's player list - ask a manager to add you."));
      }
      if (c.dead) return;
      // 🤝 the Club offered to me (a hand-over waits for my Accept): who offers it - their name when this view lists
      // the members (a manager's), else "its owner"
      if (v.me && v.me.handoverOffered === true) {
        var offer = el("div", "offer");
        offer.id = opts.prefix + "-handover-offer";
        var owner = (Array.isArray(v.members) ? v.members : []).filter(function (m) { return m && m.role === "owner"; })[0];
        var ownerName = owner ? personName(owner) : "";
        offer.appendChild(ownerName
          ? sentence(el("p"), "manage.handoverForYou", "{{name}} wants to hand you this Club. Accept it to become its owner; they become a manager.", { name: who(ownerName) })
          : say(el("p"), "manage.handoverForYouOwner", "Its owner wants to hand you this Club. Accept it to become its owner; they become a manager."));
        var orow = el("div", "row-actions");
        var take = button("small-btn go", "manage.handoverAccept", "Accept the Club");
        var refuse = button("small-btn danger", "manage.decline", "Decline…");
        take.addEventListener("click", function () {
          change(take, "you", "POST", path("spaces", id, "transfer", "accept"), {}, ["manage.handoverAccepted", "You own {{name}} now.", { name: who(v.name) }]);
        });
        refuse.addEventListener("click", function () {
          confirmBox(orow, {
            words: ["manage.handoverDeclineConfirm", "Decline {{name}}? It stays with its owner.", { name: who(v.name) }],
            yes: ["manage.declineYes", "Decline"],
            onYes: function () { return change(refuse, "you", "POST", path("spaces", id, "transfer", "decline"), {}, ["manage.handoverDeclined", "Hand-over declined: the Club stays with its owner."]); }
          });
        });
        add(orow, take, refuse);
        offer.appendChild(orow);
        body.appendChild(offer);
      }
      // (my own requests waiting here - "Your request is waiting - Take back…", after a reload too: 2026-12-09, the
      // signed-in night test; a role already asked for isn't offered again)
      var asked = {};
      (v.me && Array.isArray(v.me.requests) ? v.me.requests : []).forEach(function (q) {
        if (!q || !isId(q.id)) return;
        asked[q.kind] = true;
        var box = el("div", "offer my-request");
        box.appendChild(q.kind === "starter"
          ? say(el("p"), "manage.myRequestStarter", "⏳ Your request to be a 🎱 game starter is waiting (asked {{date}}). The owner or a manager answers it.", { date: day(q.createdAt) })
          : q.kind === "manager" ? say(el("p"), "manage.myRequestManager", "⏳ Your request to be a manager is waiting (asked {{date}}). The owner or a super manager answers it.", { date: day(q.createdAt) })
            : say(el("p"), "manage.myRequestJoin", "⏳ Your request to join is waiting (asked {{date}}).", { date: day(q.createdAt) }));
        var brow = el("div", "row-actions");
        var take = button("small-btn danger", "manage.takeBack", "Take back…");
        take.addEventListener("click", function () {
          confirmBox(brow, {
            words: ["manage.myRequestTakeBackConfirm", "Take back your request? You can ask again later."],
            yes: ["manage.cancelYes", "Take it back"],
            onYes: function () { return change(take, "you", "POST", path("spaces", "requests", q.id, "cancel"), {}, ["manage.cancelled", "Request taken back."]); }
          });
        });
        brow.appendChild(take);
        box.appendChild(brow);
        body.appendChild(box);
      });
      var row = el("div", "row-actions");
      // (🎱 a player asks to start and score the Club's games - the owner or a manager answers: 2026-12-09, the signed-in
      // night test - "A player can't score, and can only ask to be a manager")
      if (c.role === "player" && !asked.starter) {
        var askStarter = button("small-btn", "manage.askStarter", "Ask to be a 🎱 game starter");
        askStarter.addEventListener("click", function () {
          change(askStarter, "you", "POST", path("spaces", id, "request-manager"), { kind: "starter" }, ["manage.askedStarter", "Your request is waiting for the owner or a manager."], "manager");
        });
        row.appendChild(askStarter);
      }
      // (a game starter may ask to be a manager too - the server said "You already manage this Club" before)
      if ((c.role === "player" || c.role === "starter") && !asked.manager) {
        var ask = button("small-btn", "manage.askManager", "Ask to be a manager");
        ask.addEventListener("click", function () {
          change(ask, "you", "POST", path("spaces", id, "request-manager"), {}, ["manage.askedManager", "Your request is waiting for the owner or a super manager."], "manager");
        });
        row.appendChild(ask);
      }
      if (c.role === "player" || c.role === "starter" || c.role === "manager") {
        var leave = button("small-btn danger", "manage.leave", "Leave this Club…");
        leave.addEventListener("click", function () {
          confirmBox(row, {
            // (2026-12-09, the signed-in night test: what leaving does to one's games, said first)
            words: ["manage.leaveConfirm", "Leave {{name}}? Your games there stay in its history and in your rating; you'll stop seeing its board. To come back you'll need the invite code or a new invitation.", { name: who(v.name) }],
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
          rq.kind === "manager" ? say(el("span", "badge role-manager"), "manage.wantsManager", "Wants to be a manager")
            : rq.kind === "starter" ? say(el("span", "badge role-starter"), "manage.wantsStarter", "Wants to be a 🎱 game starter")
              : say(el("span", "badge role-player"), "manage.wantsJoin", "Wants to join"));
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
              rq.kind === "manager" ? ["manage.approvedManager", "{{name}} is a manager now.", { name: who(name) }]
                : rq.kind === "starter" ? ["manage.approvedStarterAsked", "{{name}} is a 🎱 game starter now.", { name: who(name) }]
                  : ["manage.approvedJoin", "{{name}} is in the Club now.", { name: who(name) }]);
          });
          // (🎱 a "let me in" approved as a game starter - 2026-12-08: "admins ... approve players")
          if (rq.kind === "join") {
            var asStarter = button("small-btn go", "manage.approveStarter", "Approve as 🎱 game starter");
            asStarter.addEventListener("click", function () {
              change(asStarter, "requests", "POST", path("spaces", id, "requests", rq.id, "approve"), { role: "starter" },
                ["manage.approvedStarter", "{{name}} is in the Club now, as a game starter.", { name: who(name) }]);
            });
          }
          no.addEventListener("click", function () {
            confirmBox(row, {
              words: rq.kind === "manager" ? ["manage.denyManagerConfirm", "Turn down {{name}}'s request to be a manager?", { name: who(name) }]
                : rq.kind === "starter" ? ["manage.denyStarterConfirm", "Turn down {{name}}'s request to be a 🎱 game starter?", { name: who(name) }]
                  : ["manage.denyJoinConfirm", "Turn down {{name}}'s request to join?", { name: who(name) }],
              yes: ["manage.denyYes", "Turn it down"],
              onYes: function () { return change(no, "requests", "POST", path("spaces", id, "requests", rq.id, "deny"), {}, ["manage.denied", "Turned down."]); }
            });
          });
          add(row, yes, asStarter || null, no);
        } else {
          row.appendChild(rq.user && rq.user.id === c.me ? say(el("p", "muted small"), "manage.ownRequestNote", "Your own request: someone else answers it.") : say(el("p", "muted small"), "manage.ownerAnswersNote", "Only the owner or a super manager can answer this one."));
        }
        li.appendChild(row);
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }

    // ---- 🏛 the Club's players, sessions and Leaderboard (docs/clubs-api.md) ----
    // (read after the Club's view, on 🔄 Refresh and after a change of theirs - only the newest answers drawn)
    function loadClub() {
      if (!view || typeof view.deletedAt === "number") return Promise.resolve();
      var mine = ++clubTicket;
      return Promise.all([loadPlayers(mine), loadSessions(false, mine), boardOpen ? loadBoard(null, mine) : null, loadTrust(mine)]);
    }
    // ↩ the take-backs this account decides (owner, managers) and ⏳ the games waiting for the owner (the owner, super
    // managers) - drawn at the top of Sessions and games
    function loadTrust(mine) {
      var space = id, c = caps(view);
      mine = mine || clubTicket;
      var asks = c.members ? A.api("GET", path("spaces", space, "void-requests")) : Promise.resolve(null);
      var waits = c.owner ? A.api("GET", path("spaces", space, "held-games")) : Promise.resolve(null);
      // (🎱 Tables now - the Club's managers: each live table, who scores it, who's Playing)
      var tables = c.members ? A.api("GET", path("spaces", space, "tables")) : Promise.resolve(null);
      return Promise.all([asks, waits, tables]).then(function (r) {
        if (!current(mine, space)) return;
        voidAsks = r[0] && r[0].ok && Array.isArray(r[0].data.requests) ? r[0].data.requests.filter(function (q) { return q && isId(q.id) && q.game && isId(q.game.id); }) : [];
        held = r[1] && r[1].ok && r[1].data ? {
          late: (Array.isArray(r[1].data.late) ? r[1].data.late : []).filter(function (g) { return g && isId(g.id); }),
          imports: (Array.isArray(r[1].data.imports) ? r[1].data.imports : []).filter(function (i) { return i && isId(i.importId); })
        } : null;
        liveTables = r[2] && r[2].ok && r[2].data && Array.isArray(r[2].data.tables) ? r[2].data.tables.filter(function (t) { return t && isId(t.id) && typeof t.number === "number"; }) : null;
        renderSessions(view, caps(view));
      });
    }
    function current(mine, space) { return mine === clubTicket && space === id; }
    function loadPlayers(mine) {
      var space = id;
      mine = mine || clubTicket;
      // (⭐ with each player's rating as the Club has it - its Leaderboard's `club`, over all time: B4, 2026-12-09, one
      // rating per place, the one from every Club's games labelled "All Clubs")
      return Promise.all([A.api("GET", path("spaces", space, "players") + "?inactive=1"), A.api("GET", path("spaces", space, "leaderboard"))]).then(function (got) {
        var r = got[0];
        if (!current(mine, space)) return;
        if (!r.ok) { if (signedOut(r)) return toSignIn(); players = players || []; notes("roster", "error", words(r.error)); return; }
        clubRatings = Object.create(null);
        if (got[1].ok && Array.isArray(got[1].data.players)) got[1].data.players.forEach(function (x) {
          if (x && isId(x.playerId) && x.club && typeof x.club.rating === "number") clubRatings[x.playerId] = { rating: x.club.rating, ratingGames: Number(x.club.ratingGames) || 0, provisional: x.club.provisional === true, games: Number(x.games) || 0 };
        });
        players = (Array.isArray(r.data.players) ? r.data.players : []).filter(function (p) { return p && isId(p.playerId) && typeof p.name === "string"; });
        players.sort(function (a, b) { return a.name.localeCompare(b.name); });
        renderRoster(view, caps(view));
        if (contactsOpen) renderContacts(view, caps(view));
      });
    }
    function loadSessions(more, mine) {
      var space = id;
      mine = mine || clubTicket;
      var p = path("spaces", space, "sessions") + "?limit=20" + (more && sessionsCursor ? "&cursor=" + encodeURIComponent(sessionsCursor) : "");
      return A.api("GET", p).then(function (r) {
        if (!current(mine, space)) return;
        if (!r.ok) { if (signedOut(r)) return toSignIn(); sessions = sessions || []; notes("sessions", "error", words(r.error)); return; }
        var got = (Array.isArray(r.data.sessions) ? r.data.sessions : []).filter(function (s) { return s && isId(s.id); });
        sessions = more && sessions ? sessions.concat(got) : got;
        sessionsCursor = typeof r.data.cursor === "string" ? r.data.cursor : null;
        if (!more) loadTonight(mine);
        // (the sessions opened stay open - their games read again)
        var reads = [];
        Object.keys(openGames).forEach(function (sid) {
          if (!sessions.some(function (s) { return s.id === sid; })) delete openGames[sid];
          else if (!more) reads.push(loadGames(sid, false, mine));
        });
        renderSessions(view, caps(view));
        return Promise.all(reads);
      });
    }
    // a session's games: counted ones - and, for its managers, the ones taken back too (marked)
    function loadGames(sid, more, mine) {
      var space = id, g = openGames[sid] || (openGames[sid] = { games: null, cursor: null });
      mine = mine || clubTicket;
      var p = path("spaces", space, "games") + "?sessionId=" + encodeURIComponent(sid) + "&voided=1&limit=50" + (more && g.cursor ? "&cursor=" + encodeURIComponent(g.cursor) : "");
      return A.api("GET", p).then(function (r) {
        if (!current(mine, space) || openGames[sid] !== g) return;
        if (!r.ok) { if (signedOut(r)) return toSignIn(); g.games = g.games || []; notes("sessions", "error", words(r.error)); renderSessions(view, caps(view)); return; }
        var got = (Array.isArray(r.data.games) ? r.data.games : []).filter(function (x) { return x && isId(x.id); });
        g.games = more && g.games ? g.games.concat(got) : got;
        g.cursor = typeof r.data.cursor === "string" ? r.data.cursor : null;
        renderSessions(view, caps(view));
      });
    }
    function loadBoard(btn, mine) {
      var space = id;
      mine = mine || clubTicket;
      busy(btn, true);
      return A.api("GET", path("spaces", space, "leaderboard")).then(function (r) {
        busy(btn, false);
        if (!current(mine, space)) return;
        if (!r.ok) { if (signedOut(r)) return toSignIn(); board = board || []; notes("leaderboard", "error", words(r.error)); renderLeaderboard(view, caps(view)); return; }
        board = (Array.isArray(r.data.players) ? r.data.players : []).filter(function (p) { return p && isId(p.playerId); });
        renderLeaderboard(view, caps(view));
      });
    }
    // a field for the small forms here: its label, the input, its error under it
    function field(form, name, labelKey, labelEnglish, o) {
      o = o || {};
      var f = el("div", "field" + (o.cls ? " " + o.cls : ""));
      var fid = opts.prefix + "-" + form + "-" + name;
      var lab = say(el("label"), labelKey, labelEnglish);
      var input = el(o.tag || "input");
      if (!o.tag) input.type = o.type || "text";
      input.id = fid;
      input.name = name;
      if (!o.tag) {
        input.autocomplete = "off";
        input.spellcheck = false;
        if (o.max) input.maxLength = o.max;
        if (o.type === "email") input.setAttribute("autocapitalize", "none");
        if (o.dir) input.dir = "auto";
      }
      if (o.value !== undefined && o.value !== null) input.value = o.value;
      lab.htmlFor = fid;
      var err = el("p", "field-error");
      err.id = fid + "-error";
      err.hidden = true;
      input.setAttribute("aria-describedby", err.id);
      add(f, lab, input, err);
      input.addEventListener("input", function () { input.removeAttribute("aria-invalid"); err.hidden = true; });
      return {
        box: f, input: input,
        error: function (w) { input.setAttribute("aria-invalid", "true"); sentence(err, w); err.hidden = false; input.focus(); },
        clear: function () { input.removeAttribute("aria-invalid"); err.hidden = true; }
      };
    }
    function ratingLine(p) {
      // (⭐ the Club's own rating first, the one from every Club's games labelled "All Clubs: 486" - B4, 2026-12-09; a ⏳
      // Club's games not counted yet: how many there are, never "0 games")
      var own = clubRatings[p.playerId], all = Math.round(Number(p.rating) || 0);
      if (own) {
        var g = own.ratingGames, here = own.games;
        if (view && view.ratingsMode === "pending") return say(el("span"), here === 1 ? "manage.ratingClubWaitingOne" : "manage.ratingClubWaiting", here === 1 ? "1 game here, not counted yet · All Clubs: {{all}}" : "{{n}} games here, not counted yet · All Clubs: {{all}}", { n: here, all: all });
        return say(el("span"), g === 1 ? "manage.ratingClubLineOne" : "manage.ratingClubLine", g === 1 ? "Rating here {{rating}} · 1 game · All Clubs: {{all}}" : "Rating here {{rating}} · {{n}} games · All Clubs: {{all}}", { rating: Math.round(own.rating), n: g, all: all });
      }
      var n = Number(p.ratingGames) || 0, r = Math.round(Number(p.rating) || 0);
      if (p.provisional === true) return say(el("span"), n === 1 ? "manage.ratingProvisionalOne" : "manage.ratingProvisional", n === 1 ? "Rating {{rating}} (still settling: 1 game)" : "Rating {{rating}} (still settling: {{n}} games)", { rating: r, n: n });
      return say(el("span"), n === 1 ? "manage.ratingLineOne" : "manage.ratingLine", n === 1 ? "Rating {{rating}} · 1 game" : "Rating {{rating}} · {{n}} games", { rating: r, n: n });
    }
    // a player's contact details - drawn only when the server sends them (the managers of their Clubs, super managers)
    function contactLine(contact) {
      var line = el("div", "row-sub contact");
      var email = typeof contact.email === "string" ? contact.email : "", phone = typeof contact.phone === "string" ? contact.phone : "";
      if (!email && !phone) return say(line, "manage.noContact", "No email or phone");
      if (email) line.appendChild(el("bdi", null, email));
      if (email && phone) line.appendChild(document.createTextNode(" · "));
      if (phone) line.appendChild(el("bdi", null, phone));
      return line;
    }
    function clubList(clubs) {
      return (Array.isArray(clubs) ? clubs : []).filter(function (x) { return x && typeof x.name === "string"; })
        .map(function (x) { return x.name + (serial(x.serial) ? " (" + x.serial + ")" : ""); }).join(", ");
    }

    // -- the players: the roster, adding by matching, editing, merging --
    function renderRoster(v, c) {
      var b = B.roster, body = clear(b.body);
      b.sec.hidden = c.dead;
      if (b.sec.hidden) return;
      body.appendChild(say(el("p", "help"), "manage.rosterHelp", "Everyone who plays in this Club, with or without an account. A player is the same person in every Club they play in."));
      if (players === null) { body.appendChild(say(el("p", "empty"), "acct.loading", "Loading…")); return; }
      var on = players.filter(function (p) { return p.active; }), off = players.filter(function (p) { return !p.active; });
      // (players with no game in the database yet - a Club's games from before Clubs part 2 are on its devices: where to
      // send them from, so the ratings and histories count them - 2026-12-07, the owner: "the players in my club
      // management all have a rating of 400, this is wrong")
      if (c.members && on.some(function (p) { return !(Number(p.ratingGames) > 0); })) {
        var hint = say(el("p", "hint roster-ratings-hint"), "manage.rosterRatingsHint", "Ratings and histories count the games in the online database. To bring in this Club's earlier games: on the scoreboard, ☁️ Where your data lives › 🏛 Send this Club's past games.");
        body.appendChild(hint);
      }
      // (B5.3, 2026-12-09, the owner: "show members inside the Players list with their role badge, so a manager sees one
      // list" - a member is their roster row when linked to it (their account, or their scoreboard name); the others
      // are rows of their own, at the end)
      var members = c.members && Array.isArray(v.members) ? v.members.filter(function (m) { return m && isId(m.userId); }) : [];
      var memberOf = function (p) {
        return members.filter(function (m) { return m.userId === p.memberUserId; })[0] ||
          members.filter(function (m) { return m.playerName && nameKey(m.playerName) === nameKey(p.name); })[0] || null;
      };
      var placed = {};
      players.forEach(function (p) { var m = memberOf(p); if (m) placed[m.userId] = true; });
      var loose = members.filter(function (m) { return !placed[m.userId]; });
      if (!on.length && !loose.length) body.appendChild(say(el("p", "empty"), "manage.rosterEmpty", "No players on this roster yet."));
      else body.appendChild(rosterList(on, c, memberOf, loose));
      if (off.length) {
        var more = el("details", "more off-roster");
        more.appendChild(say(el("summary"), "manage.rosterOffList", "Taken off the roster ({{n}})", { n: off.length }));
        more.appendChild(rosterList(off, c));
        body.appendChild(more);
      }
    }
    function rosterList(list, c, memberOf, loose) {
      var ul = el("ul", "rows roster");
      list.forEach(function (p) {
        var li = el("li");
        li.setAttribute("data-player", p.playerId);
        var m = memberOf ? memberOf(p) : null;
        add(li, add(el("div", "row-main"), el("bdi", "row-title", p.name), wasLine(p),
          m ? roleBadge(m.role) : p.member === true ? say(el("span", "badge state-approved"), "manage.rosterMember", "Has an account here") : null,
          // (⏳ a player of another Club, waiting for their - or their Club owner's - Accept; one who took herself off)
          p.pending === true ? say(el("span", "badge state-pending"), "manage.rosterWaiting", "⏳ Waiting for their Accept") : null,
          p.left === true ? say(el("span", "badge state-other"), "manage.rosterLeft", "Took themselves off") : null,
          !p.active && p.left !== true ? say(el("span", "badge state-other"), "manage.rosterOff", "Off the roster") : null),
          p.pending === true ? say(el("div", "row-sub"), "manage.rosterWaitingHelp", "They play in another Club: they join this roster once they - or that Club's owner - accept. Their games here don't count until then.")
            : add(el("div", "row-sub"), ratingLine(p)));
        if (p.contact && typeof p.contact === "object") li.appendChild(contactLine(p.contact));
        // (📇 their member account's own email, read only - B6)
        if (m && typeof m.email === "string" && m.email) li.appendChild(sentence(el("div", "row-sub contact account-email"), "manage.rosterAccountEmail", "Account: {{email}}", { email: who(m.email) }));
        // (🔐 a new email waits for the link sent to it - 2026-12-09)
        if (p.emailPending && typeof p.emailPending.to === "string") li.appendChild(sentence(el("div", "row-sub"), "manage.emailWaiting", "Waiting for confirmation at {{to}}", { to: who(p.emailPending.to) }));
        if (c.members && Array.isArray(p.linkRequests)) p.linkRequests.forEach(function (q) { if (q && isId(q.userId)) li.appendChild(linkRequestRow(p, q)); });
        (Array.isArray(p.mergedFrom) ? p.mergedFrom : []).forEach(function (mf) {
          if (mf && isId(mf.mergeId) && typeof mf.name === "string") li.appendChild(mergedFromLine(p, mf));
        });
        if (c.members) {
          var row = el("div", "row-actions");
          var edit = button("small-btn", "manage.playerEdit", "Edit…");
          edit.addEventListener("click", function () { playerEditor(row, p, c); });
          row.appendChild(edit);
          if (players.length > 1) {
            var merge = button("small-btn", "manage.playerMerge", "Merge…");
            merge.addEventListener("click", function () { mergeEditor(row, p, c); });
            row.appendChild(merge);
          }
          li.appendChild(row);
        }
        ul.appendChild(li);
      });
      // (members with no player here: their role, and their scoreboard name if they have one)
      (loose || []).forEach(function (m) {
        var li = el("li", "member-row");
        li.setAttribute("data-member", m.userId);
        add(li, add(el("div", "row-main"), el("bdi", "row-title", personName(m)), roleBadge(m.role)),
          m.playerName ? sentence(el("div", "row-sub"), "manage.linkedAs", "on the scoreboard: {{player}}", { player: who(m.playerName) })
            : say(el("div", "row-sub"), "manage.memberNoPlayer", "no player name yet"));
        ul.appendChild(li);
      });
      return ul;
    }
    // 🔗 "Is this you?" - an account says it's this player (A5.3): a manager confirms (it's linked) or declines
    function linkRequestRow(p, q) {
      var box = el("div", "row-sub link-request");
      box.appendChild(sentence(el("p"), "manage.linkAsks", "🔗 {{account}} says they are {{name}}", { account: who(personName(q)), name: who(p.name) }));
      if (q.name && q.email) box.appendChild(el("bdi", "muted small", q.email));
      var row = el("div", "row-actions");
      var yes = button("small-btn go", "manage.linkConfirm", "Yes, link them");
      var no = button("small-btn danger", "manage.linkDecline", "No");
      var answer = function (btn, how, w) {
        busy(btn, true);
        A.api("POST", path("spaces", id, "players", p.playerId, "link-requests", q.userId, how), {}).then(function (r) {
          busy(btn, false);
          if (r.ok) return loadPlayers().then(function () { notes("roster", "ok", w); });
          if (signedOut(r)) return toSignIn();
          return loadPlayers().then(function () { notes("roster", "error", words(r.error)); });
        });
      };
      yes.addEventListener("click", function () { answer(yes, "confirm", ["manage.linkConfirmed", "{{name}} is linked to their account now.", { name: who(p.name) }]); });
      no.addEventListener("click", function () {
        confirmBox(box, {
          words: ["manage.linkDeclineAsk", "Turn down {{account}}'s request? They won't be offered {{name}} again.", { account: who(personName(q)), name: who(p.name) }],
          yes: ["manage.linkDecline", "No"],
          onYes: function () { answer(no, "decline", ["manage.linkDeclined", "Turned down."]); }
        });
      });
      add(row, yes, no);
      box.appendChild(row);
      return box;
    }
    // ➕ add a player (2026-12-07, the owner: "i need to be able to add players to a club without having their email or
    // phone numbers"): a name is enough. The candidates first (decision 1 - among the players this manager may see);
    // the same email AND phone as a known player: that player, automatically; otherwise the manager picks one, or a
    // new player. Once on the Club's roster, the player goes on its scoreboard's list too (addToRoster) - drawn in
    // the ➕ Add players block, its words there
    function addPlayerForm() {
      if (addForm) return addForm.box;
      var f = el("form", "add-player");
      f.method = "post";
      f.noValidate = true;
      var title = say(el("h4"), "manage.addPlayerTitle", "Add a player");
      var name = field("add", "name", "manage.addPlayerName", "Player's name", { max: PLAYER_NAME_MAX, dir: true });
      var email = field("add", "email", "manage.addPlayerEmail", "Email (optional)", { type: "email", max: 254 });
      var phone = field("add", "phone", "manage.addPlayerPhone", "Phone (optional)", { type: "tel", max: 40 });
      var hint = say(el("p", "hint"), "manage.addPlayerHint", "With an email and a phone, a player already known by both is recognised at once.");
      var go = say(el("button", "small-btn go"), "manage.addPlayerButton", "Add player");
      go.type = "submit";
      var fields = add(el("div", "fields"), name.box, email.box, phone.box);
      add(f, title, fields, hint, add(el("div", "row-actions"), go));
      var picker = el("div", "add-picker");
      var box = add(el("div", "add-block"), f, picker);
      addForm = { box: box, form: f, name: name, email: email, phone: phone, go: go, picker: picker, queue: [] };
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (go.disabled) return;
        notes("contacts", "", null);
        clear(picker);
        addForm.queue = [];
        addForm.typed = true;
        var n = playerNameOf(name.input.value), em = email.input.value.trim(), ph = phone.input.value.trim();
        if (!n) return name.error(["manage.errPlayerNameEmpty", "Type the player's name."]);
        if (chars(n) > PLAYER_NAME_MAX || /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(n)) return name.error(["manage.errPlayerNameBad", "That name can't be used. Keep it to {{n}} characters.", { n: PLAYER_NAME_MAX }]);
        if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return email.error(["acct.errEmailInvalid", "Enter an email address like name@example.com."]);
        var q = { name: n };
        if (em) q.email = em;
        if (ph) q.phone = ph;
        busy(go, true);
        A.api("POST", path("spaces", id, "players", "candidates"), q).then(function (r) {
          busy(go, false);
          if (!r.ok) return addFailed(r);
          var list = (Array.isArray(r.data.candidates) ? r.data.candidates : []).filter(function (x) { return x && isId(x.playerId); });
          // (someone in a Club this manager doesn't manage has this email or phone: only that - 2026-12-09, A6.3)
          var unseen = (Array.isArray(r.data.candidates) ? r.data.candidates : []).filter(function (x) { return x && x.askToAdd === true && x.playerId === null; })[0] || null;
          var auto = list.filter(function (x) { return x.automatic === true; })[0];
          if (auto && auto.onThisRoster) return notes("contacts", "info", ["manage.addAlreadyHere", "{{name}} is already on this roster (the same email and phone).", { name: who(auto.name) }]);
          if (auto || (unseen && unseen.automatic === true)) return addNow(q, go);
          // (🔤 2026-12-09, the signed-in night test: "BigEd" went on next to "Big Ed" without a question - a name only
          // NEAR one this manager has, case, spaces, hyphens, apostrophes, accents or look-alike letters aside: asked first)
          var near = list.filter(function (x) { return x.near === true && typeof x.name === "string" && x.name; })[0];
          if (near) return askNear(n, q, near, list.filter(function (x) { return x !== near; }), unseen);
          if (!unseen && !list.some(function (x) { return !x.onThisRoster; })) return addNow(q, go);
          showPicker(n, q, list, unseen);
        });
      });
      return box;
    }
    function addFailed(r) {
      if (signedOut(r)) return toSignIn();
      var fld = r.error && r.error.field;
      if (fld === "name") return addForm.name.error(words(r.error, "player"));
      if (fld === "email") return addForm.email.error(words(r.error));
      if (fld === "phone") return addForm.phone.error(words(r.error));
      return failed("contacts", r);
    }
    function addNow(body, btn) {
      busy(btn, true);
      return A.api("POST", path("spaces", id, "players"), body).then(function (r) {
        busy(btn, false);
        if (!r.ok) {
          if (r.status === 404 && body.playerId) { clear(addForm.picker); closeConfirm(); return notes("contacts", "error", ["manage.errNotFound", "That isn't there any more - it may have been answered, removed or deleted."]); }
          clear(addForm.picker);
          // (a contact asked about: said above, and on to the next one)
          if (!addForm.typed && !signedOut(r)) { failed("contacts", r); decideNext(); return; }
          return addFailed(r);
        }
        var p = r.data.player || {}, pname = typeof p.name === "string" ? p.name : body.name;
        if (addForm.typed) [addForm.name, addForm.email, addForm.phone].forEach(function (x) { x.input.value = ""; x.clear(); });
        clear(addForm.picker);
        // (⏳ a player of another Club: on the roster once they - or that Club's owner - accept; not on the scoreboard yet)
        if (r.data.pending === true) {
          return loadPlayers().then(function () {
            notes("contacts", "info", ["manage.addedWaiting", "{{name}} plays in another Club: asked. They join this roster once they - or that Club's owner - accept.", { name: who(pname) }]);
            decideNext();
          });
        }
        var w = r.data.matched === "auto" ? ["manage.addedAuto", "{{name}} is on the roster now: the same email and phone as a player already known, so their history comes along.", { name: who(pname) }]
          : r.data.matched === "existing" ? ["manage.addedExisting", "{{name}} is on the roster now, with their history.", { name: who(pname) }]
          : ["manage.addedNew", "{{name}} is on the roster now, as a new player.", { name: who(pname) }];
        // (and on the scoreboard's list, under the name this Club has for them)
        return onBoard([pname]).then(function (b) {
          return loadPlayers().then(function () {
            if (b.ok) notes("contacts", "ok", w);
            else rosterFailed(b);
            decideNext();
          });
        });
      });
    }
    // names → onto the Club's scoreboard list (the players already on it left as they are)
    function onBoard(names) {
      names = names.filter(function (n) { return n && chars(n) <= PLAYER_NAME_MAX; });
      if (!names.length) return Promise.resolve({ ok: true, added: [], already: [] });
      return addToRoster(id, names);
    }
    // the contacts ticked that may already play in the manager's Clubs: asked about one at a time
    function decideNext() {
      var x = addForm && addForm.queue.shift();
      if (x) showPicker(x.name, x.q, x.list);
    }
    // 🔤 "Did you mean Big Ed?" [Use Big Ed] [No, add “BigEd”], in the picker's place (2026-12-09). Use: the one near -
    // on this roster already: said so, and onto the scoreboard's list; in another of my Clubs: added by id, as "This is
    // them" does. No: the other candidates as before, or a new player
    function askNear(name, q, near, rest, unseen) {
      var pk = clear(addForm.picker);
      closeConfirm();
      var box = el("div", "confirm calm picker did-you-mean");
      box.setAttribute("role", "group");
      var qid = opts.prefix + "-near-q";
      var ask = sentence(el("p"), "manage.didYouMean", "Did you mean {{name}}?", { name: who(near.name) });
      ask.id = qid;
      box.setAttribute("aria-labelledby", qid);
      box.appendChild(ask);
      var clubs = near.onThisRoster ? "" : clubList(near.clubs);
      if (clubs) box.appendChild(sentence(el("p", "row-sub"), "manage.candidateClubs", "Plays in {{clubs}}", { clubs: who(clubs) }));
      var row = el("div", "row-actions");
      var use = say(el("button", "small-btn go"), "manage.didYouMeanUse", "Use {{name}}", { name: near.name });
      use.type = "button";
      var no = say(el("button", "small-btn"), "manage.didYouMeanAdd", "No, add “{{name}}”", { name: name });
      no.type = "button";
      use.addEventListener("click", function () {
        if (!near.onThisRoster) return addNow({ name: near.name, playerId: near.playerId }, use);
        busy(use, true);
        return onBoard([near.name]).then(function (b) {
          clear(pk);
          [addForm.name, addForm.email, addForm.phone].forEach(function (x) { x.input.value = ""; x.clear(); });
          return loadPlayers().then(function () {
            if (b.ok) notes("contacts", "info", ["manage.didYouMeanHere", "{{name}} is on this roster already.", { name: who(near.name) }]);
            else rosterFailed(b);
          });
        });
      });
      no.addEventListener("click", function () {
        if (!unseen && !rest.some(function (x) { return !x.onThisRoster; })) return addNow(q, no);
        showPicker(name, q, rest, unseen);
      });
      add(row, use, no);
      box.appendChild(row);
      pk.appendChild(box);
      ask.tabIndex = -1;
      ask.focus();
    }
    // the candidates: pick one ("This one") or a new player
    function showPicker(name, q, list, unseen) {
      var pk = clear(addForm.picker);
      closeConfirm();
      var box = el("div", "confirm calm picker");
      box.setAttribute("role", "group");
      var qid = opts.prefix + "-picker-q";
      var ask = sentence(el("p"), "manage.pickerAsk", "Is {{name}} one of these players?", { name: who(name) });
      ask.id = qid;
      box.setAttribute("aria-labelledby", qid);
      box.appendChild(ask);
      var ul = el("ul", "rows");
      list.forEach(function (x) {
        var li = el("li");
        li.setAttribute("data-candidate", x.playerId);
        var how = (Array.isArray(x.match) ? x.match : []).map(function (m) {
          return m === "email" ? T("manage.matchEmail", "same email") : m === "phone" ? T("manage.matchPhone", "same phone") : m === "name" && x.near === true ? T("manage.matchNearName", "similar name") : m === "name" ? T("manage.matchName", "same name") : "";
        }).filter(Boolean).join(", ");
        add(li, add(el("div", "row-main"), el("bdi", "row-title", x.name || ""), how ? el("span", "badge state-pending", how) : null));
        var clubs = clubList(x.clubs);
        if (clubs) li.appendChild(sentence(el("div", "row-sub"), "manage.candidateClubs", "Plays in {{clubs}}", { clubs: who(clubs) }));
        li.appendChild(add(el("div", "row-sub"), ratingLine(x)));
        if (x.contact && typeof x.contact === "object") li.appendChild(contactLine(x.contact));
        var row = el("div", "row-actions");
        if (x.onThisRoster) row.appendChild(say(el("p", "muted small"), "manage.candidateHere", "Already on this roster"));
        else {
          var pick = button("small-btn go", "manage.candidatePick", "This is them");
          pick.addEventListener("click", function () { addNow({ name: name, playerId: x.playerId }, pick); });
          row.appendChild(pick);
        }
        ul.appendChild(add(li, row));
      });
      if (unseen) {
        // ("a player with this email exists - ask to add them?": their place waits for their Accept - nothing else shown)
        var uli = el("li", "unseen");
        var byPhone = Array.isArray(unseen.match) && unseen.match.indexOf("email") === -1;
        uli.appendChild(byPhone ? say(el("p"), "manage.candidateExistsPhone", "A player with this phone number already exists in another Club.")
          : say(el("p"), "manage.candidateExistsEmail", "A player with this email already exists in another Club."));
        var urow = el("div", "row-actions");
        var askBtn = button("small-btn go", "manage.candidateAskToAdd", "Ask to add them");
        askBtn.addEventListener("click", function () { addNow(Object.assign({}, q, { ask: true }), askBtn); });
        urow.appendChild(askBtn);
        ul.appendChild(add(uli, urow));
      }
      box.appendChild(ul);
      var actions = el("div", "row-actions");
      var fresh = button("small-btn", "manage.candidateNew", "No - a new player");
      var cancel = button("small-btn", "manage.cancel", "Cancel");
      fresh.addEventListener("click", function () { addNow(q, fresh); });
      // (Cancel: this one isn't added - the next contact waiting, if any, is asked about)
      cancel.addEventListener("click", function () { clear(pk); if (addForm.queue.length) decideNext(); else addForm.name.input.focus(); });
      add(actions, fresh, cancel);
      box.appendChild(actions);
      pk.appendChild(box);
      ask.tabIndex = -1;
      ask.focus();
    }
    // ✏️ a player's name in this Club, contact details (refused by the server unless the editor manages every Club of
    // the player), off / back on the roster; a super manager can take back an account's link to the player
    function playerEditor(row, p, c) {
      closeConfirm();
      notes("roster", "", null);
      var f = el("form", "inline confirm calm player-edit");
      f.method = "post";
      f.noValidate = true;
      f.appendChild(sentence(el("p"), "manage.playerEditTitle", "Change {{name}}", { name: who(p.name) }));
      var name = field("edit", "name", "manage.addPlayerName", "Name in this Club", { max: 320, dir: true, value: p.name });
      var hasContact = p.contact && typeof p.contact === "object";
      var email = hasContact ? field("edit", "email", "manage.playerEmail", "Email", { type: "email", max: 254, value: p.contact.email || "" }) : null;
      var phone = hasContact ? field("edit", "phone", "manage.playerPhone", "Phone", { type: "tel", max: 40, value: p.contact.phone || "" }) : null;
      add(f, add(el("div", "fields"), name.box, email && email.box, phone && phone.box));
      // (📇 the member account linked to them: its own email, shown, never typed in here - B6, 2026-12-09)
      var account = isId(p.memberUserId) && view && Array.isArray(view.members) ? view.members.filter(function (m) { return m && m.userId === p.memberUserId && typeof m.email === "string"; })[0] : null;
      if (account) f.appendChild(sentence(el("p", "hint account-email"), "manage.playerAccountEmail", "Account email: {{email}} - their own; only they change it.", { email: who(account.email) }));
      if (hasContact) f.appendChild(say(el("p", "hint"), "manage.playerContactHint", "The contact details are the player's in every Club. Once they have games or an account, only the owner of all their Clubs changes them; a new email counts once its owner confirms it."));
      // 🔔 report (2026-12-09, D2.1): a player linked to an account gets the night's results from the server - on or
      // off here (their own "no" is theirs: the server says so); someone not linked - the scoreboard's 📇 Contact sheet
      var report = null;
      if (p.reportEmail === true || p.reportEmail === false) {
        var rl = el("label", "check-line");
        report = el("input");
        report.type = "checkbox";
        report.checked = p.reportEmail === true;
        add(rl, report, document.createTextNode(" "), say(el("span"), "manage.playerReport", "🔔 report: gets the night's results by email"));
        f.appendChild(rl);
        if (p.reportEmailBy === "player" && p.reportEmail === false) f.appendChild(say(el("p", "hint"), "manage.playerReportTheirs", "They turned it off themselves: only they can turn it back on."));
      }
      var st = el("p", "status");
      st.setAttribute("role", "status");
      f.appendChild(st);
      var actions = el("div", "row-actions");
      var save = say(el("button", "small-btn go"), "manage.linkSave", "Save");
      save.type = "submit";
      var onOff = p.active ? button("small-btn danger", "manage.playerOff", "Take off the roster…") : button("small-btn", "manage.playerBack", "Put back on the roster");
      var unlink = c.site ? button("small-btn danger", "manage.playerUnlink", "Unlink the account…") : null;
      var cancel = button("small-btn", "manage.cancel", "Cancel");
      add(actions, save, onOff, unlink, cancel);
      f.appendChild(actions);
      var done = function (w) { closeConfirm(); return loadPlayers().then(function () { notes("roster", "ok", w); }); };
      var send = function (btn, body, w) {
        note(st, "", null);
        busy(btn, true);
        return A.api("POST", path("spaces", id, "players", p.playerId, "update"), body).then(function (r) {
          busy(btn, false);
          if (r.ok && r.data.emailPending && typeof r.data.emailPending.to === "string") {
            return done(["manage.playerSavedWaiting", "{{name}}: saved. The new email counts once it's confirmed: waiting for confirmation at {{to}}.", { name: w[2].name, to: who(r.data.emailPending.to) }]);
          }
          if (r.ok) return done(w);
          if (signedOut(r)) return toSignIn();
          var fld = r.error && r.error.field;
          if (fld === "name") return name.error(words(r.error, "player"));
          if (fld === "email" && email) return email.error(words(r.error));
          if (fld === "phone" && phone) return phone.error(words(r.error));
          if (r.error && r.error.error === "player_choice") return note(st, "error", ["manage.playerReportTheirs", "They turned it off themselves: only they can turn it back on."]);
          if (r.status === 403) return note(st, "error", words(r.error, body.email !== undefined || body.phone !== undefined ? "contact" : null));
          closeConfirm();
          return failed("roster", r);
        });
      };
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (save.disabled) return;
        var body = {}, n = norm(name.input.value);
        if (!n || chars(n) > 80) return name.error(["manage.errPlayerName", "Use 1 to 80 characters for the player name."]);
        if (n !== p.name) body.name = n;
        if (hasContact) {
          var em = email.input.value.trim(), ph = phone.input.value.trim();
          if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return email.error(["acct.errEmailInvalid", "Enter an email address like name@example.com."]);
          if (em !== (p.contact.email || "")) body.email = em || null;
          if (ph !== (p.contact.phone || "")) body.phone = ph || null;
        }
        if (report && report.checked !== (p.reportEmail === true)) body.reportEmail = report.checked;
        if (!Object.keys(body).length) { closeConfirm(); return; }
        send(save, body, ["manage.playerSaved", "{{name}}: saved.", { name: who(n) }]);
      });
      onOff.addEventListener("click", function () {
        if (!p.active) return send(onOff, { active: true }, ["manage.playerIsBack", "{{name}} is back on the roster.", { name: who(p.name) }]);
        // (a second click: the in-form question - games stay either way)
        if (onOff.__asked) return send(onOff, { active: false }, ["manage.playerIsOff", "{{name}} is off the roster. Their games stay.", { name: who(p.name) }]);
        onOff.__asked = true;
        note(st, "info", ["manage.playerOffAsk", "Take {{name}} off this Club's roster? Their games stay, and you can put them back. Press again to confirm.", { name: who(p.name) }]);
      });
      if (unlink) unlink.addEventListener("click", function () {
        if (!unlink.__asked) {
          unlink.__asked = true;
          return note(st, "info", ["manage.playerUnlinkAsk", "Unlink the account from {{name}}? It can ask again, and a manager confirms. Press again to confirm.", { name: who(p.name) }]);
        }
        note(st, "", null);
        busy(unlink, true);
        A.api("POST", path("players", p.playerId, "unlink"), {}).then(function (r) {
          busy(unlink, false);
          if (r.ok) return done(["manage.playerUnlinked", "The account isn't linked to {{name}} any more.", { name: who(p.name) }]);
          if (signedOut(r)) return toSignIn();
          note(st, "error", words(r.error, "unlink"));
        });
      });
      cancel.addEventListener("click", function () { closeConfirm(); });
      f.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { ev.preventDefault(); closeConfirm(); } });
      row.parentNode.insertBefore(f, row.nextSibling);
      openBox = f;
      name.input.focus();
    }
    // 🔗 two players who are one person: this one's games, Clubs and missing contact details go to the one picked
    // (2026-12-09, the signed-in night test - a manager merged the owner's player into his own and kept his wins: only
    // the owner of every Club involved, or a super manager, merges - anyone else is told to ask the owner; nobody is
    // picked beforehand; both players' games, rating and Clubs side by side, as the server shows them to this account;
    // then asked once more, naming both. ↺ Un-merge stays under the kept player for 30 days)
    function mergeEditor(row, p, c) {
      closeConfirm();
      notes("roster", "", null);
      var f = el("form", "inline confirm player-merge");
      f.method = "post";
      f.noValidate = true;
      var cancel = button("small-btn", "manage.cancel", "Cancel");
      cancel.addEventListener("click", function () { closeConfirm(); });
      f.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { ev.preventDefault(); closeConfirm(); } });
      var place = function (focus) {
        row.parentNode.insertBefore(f, row.nextSibling);
        openBox = f;
        focus.focus();
      };
      if (!c.owner) {
        var owner = (view && Array.isArray(view.members) ? view.members : []).filter(function (m) { return m && m.role === "owner"; })[0];
        var ownerName = owner ? personName(owner) : "";
        f.appendChild(ownerName
          ? sentence(el("p", "ask-owner"), "manage.mergeAskTheOwner", "Merging players is for the Club's owner, or a super manager: ask the owner, {{owner}}.", { owner: who(ownerName) })
          : say(el("p", "ask-owner"), "manage.mergeAskTheOwnerNoName", "Merging players is for the Club's owner, or a super manager: ask the owner."));
        say(cancel, "common.close", "Close");
        f.appendChild(add(el("div", "row-actions"), cancel));
        return place(cancel);
      }
      f.appendChild(sentence(el("p"), "manage.mergeAskUndo", "Is {{name}} the same person as another player? Every game, Club and missing contact detail of {{name}}'s then moves to that player. It can be undone (↺ Un-merge) for 30 days.", { name: who(p.name) }));
      var fsel = el("div", "field");
      var sid = opts.prefix + "-merge-into";
      var lab = sentence(el("label"), "manage.mergeInto", "{{name}} is", { name: who(p.name) });
      var select = el("select");
      select.id = sid;
      lab.htmlFor = sid;
      var none = document.createElement("option");
      none.value = "";
      select.appendChild(say(none, "manage.mergePick", "Choose a player…"));
      players.filter(function (x) { return x.playerId !== p.playerId; }).forEach(function (x) {
        var o = document.createElement("option");
        o.value = x.playerId;
        o.textContent = x.name;
        select.appendChild(o);
      });
      add(fsel, lab, select);
      f.appendChild(fsel);
      // (both players as the server shows them to this account - GET /players/:id: games, rating, Clubs)
      var facts = el("div", "merge-facts");
      f.appendChild(facts);
      var st = el("p", "status");
      st.setAttribute("role", "status");
      f.appendChild(st);
      var actions = el("div", "row-actions");
      var yes = say(el("button", "danger-solid"), "manage.mergeYes", "Merge them");
      yes.type = "submit";
      yes.disabled = true;
      add(actions, yes, cancel);
      f.appendChild(actions);
      var asked = false, sums = null, ticket = 0;
      var target = function () { return players.filter(function (x) { return x.playerId === select.value; })[0] || null; };
      var rating = function (s) { return Math.round(Number(s.rating) || 0); };
      var factLine = function (s, name) {
        return sentence(el("p", "merge-fact"), "manage.mergeFacts", "{{name}}: {{games}} · rating {{rating}} · Clubs: {{clubs}}", { name: who(name), games: gameCount(s.ratingGames), rating: rating(s), clubs: who(clubList(s.clubs)) });
      };
      select.addEventListener("change", function () {
        asked = false;
        sums = null;
        say(yes, "manage.mergeYes", "Merge them");
        yes.disabled = true;
        note(st, "", null);
        clear(facts);
        var into = target(), mine = ++ticket;
        if (!into) return;
        facts.appendChild(say(el("p", "muted"), "acct.loading", "Loading…"));
        Promise.all([A.api("GET", path("players", p.playerId)), A.api("GET", path("players", into.playerId))]).then(function (rs) {
          if (mine !== ticket) return;
          clear(facts);
          var bad = !rs[0].ok ? rs[0] : !rs[1].ok ? rs[1] : null;
          if (bad) { if (signedOut(bad)) return toSignIn(); return note(st, "error", words(bad.error)); }
          sums = { from: rs[0].data.player || {}, into: rs[1].data.player || {} };
          add(facts, factLine(sums.from, p.name), factLine(sums.into, into.name));
          yes.disabled = false;
        });
      });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var into = target();
        if (yes.disabled || !into || !sums) return;
        // (a second time, naming both - who goes into whom, with their games and rating)
        if (!asked) {
          asked = true;
          note(st, "info", ["manage.mergeConfirm", "Merge {{from}} ({{fromGames}}, {{fromRating}}) into {{into}} ({{intoGames}}, {{intoRating}})? Every game of {{from}}'s moves to {{into}}.", {
            from: who(p.name), into: who(into.name), fromGames: gameCount(sums.from.ratingGames), intoGames: gameCount(sums.into.ratingGames), fromRating: rating(sums.from), intoRating: rating(sums.into)
          }]);
          say(yes, "manage.mergeConfirmYes", "Yes, merge them");
          yes.focus();
          return;
        }
        note(st, "", null);
        busy(yes, true);
        A.api("POST", "players/merge", { fromPlayerId: p.playerId, intoPlayerId: into.playerId }).then(function (r) {
          busy(yes, false);
          if (r.ok) {
            closeConfirm();
            if (eventsOpen) loadEvents(null, false);
            return loadPlayers().then(function () { notes("roster", "ok", ["manage.mergedUndo", "{{from}} and {{into}} are one player now: {{into}}. ↺ Un-merge is under {{into}} for 30 days.", { from: who(p.name), into: who(into.name) }]); });
          }
          if (signedOut(r)) return toSignIn();
          if (r.status === 404) { closeConfirm(); return loadPlayers().then(function () { notes("roster", "error", words(r.error)); }); }
          asked = false;
          say(yes, "manage.mergeYes", "Merge them");
          note(st, "error", words(r.error, "merge"));
        });
      });
      place(select);
    }
    // "merged from Sam by Raf" under the kept player, for 30 days - ↺ Un-merge for whoever may (canUndo: the owner of
    // every Club they're on, or a super manager)
    function mergedFromLine(p, m) {
      var line = el("div", "row-sub merged-from");
      line.appendChild(typeof m.by === "string" && m.by
        ? sentence(el("span"), "manage.mergedFrom", "merged from {{name}} by {{by}}", { name: who(m.name), by: who(m.by) })
        : sentence(el("span"), "manage.mergedFromNoBy", "merged from {{name}}", { name: who(m.name) }));
      if (m.canUndo === true) {
        line.appendChild(document.createTextNode(" · "));
        var u = button("link-btn unmerge", "manage.unmerge", "↺ Un-merge");
        u.addEventListener("click", function () { unmergeAsk(line, p, m); });
        line.appendChild(u);
      }
      return line;
    }
    function unmergeAsk(line, p, m) {
      notes("roster", "", null);
      confirmBox(line, {
        words: ["manage.unmergeAsk", "Un-merge {{from}} from {{into}}? The games {{from}} had before the merge go back to {{from}}; games played since stay with {{into}}.", { from: who(m.name), into: who(p.name) }],
        yes: ["manage.unmerge", "↺ Un-merge"],
        danger: false,
        onYes: function () {
          return A.api("POST", path("players", "merge", m.mergeId, "undo"), {}).then(function (r) {
            closeConfirm();
            if (signedOut(r)) return toSignIn();
            if (eventsOpen) loadEvents(null, false);
            return loadPlayers().then(function () {
              notes("roster", r.ok ? "ok" : "error", r.ok ? ["manage.unmerged", "{{from}} is a player of their own again; {{into}} keeps the games played since the merge.", { from: who(m.name), into: who(p.name) }] : words(r.error, "unmerge"));
            });
          });
        }
      });
    }

    // -- the sessions: a day or an event inside the Club, each with its games (a manager takes one back) --
    var KINDS = {
      day: ["manage.kindDay", "Day"], race: ["manage.kindRace", "Race"], tournament: ["manage.kindTournament", "Tournament"],
      league: ["manage.kindLeague", "League"], practice: ["manage.kindPractice", "Practice"], "import": ["manage.kindImport", "Import"]
    };
    function kindWords(k) { return Object.prototype.hasOwnProperty.call(KINDS, k) ? KINDS[k] : ["manage.kindDay", "Day"]; }
    function renderSessions(v, c) {
      var b = B.sessions, body = clear(b.body);
      b.sec.hidden = c.dead;
      if (b.sec.hidden) return;
      body.appendChild(say(el("p", "help"), "manage.sessionsHelp", "Each day or event of play in this Club, with its games."));
      // (first what waits for an answer: take-backs asked for, ⏳ games waiting for the owner - then 🎱 the tables being
      // played now, while there are some)
      if (c.members && voidAsks && voidAsks.length) body.appendChild(voidAsksList(c));
      if (c.owner && held && held.late.length) body.appendChild(heldLateList(c));
      if (c.owner && held && held.imports.length) body.appendChild(heldImportsList(c));
      if (c.members && liveTables && liveTables.length) body.appendChild(tablesNowBox());
      if (c.members) body.appendChild(newSessionForm());
      if (c.members) body.appendChild(cleanUpBox());
      if (sessions === null) { body.appendChild(say(el("p", "empty"), "acct.loading", "Loading…")); return; }
      if (!sessions.length) { body.appendChild(say(el("p", "empty"), "manage.sessionsEmpty", "No sessions yet: the first game recorded starts one.")); return; }
      // (2026-12-09, A12.3: a session with no game that counts - all taken back, or waiting - hidden unless asked for)
      var shown = sessions.filter(function (s) { return showEmpty || Number(s.gameCount) > 0 || openGames[s.id]; });
      var hidden = sessions.length - shown.length;
      if (shown.length) {
        var ul = el("ul", "rows sessions");
        shown.forEach(function (s) { ul.appendChild(sessionRow(s, c)); });
        body.appendChild(ul);
      } else body.appendChild(say(el("p", "empty"), "manage.sessionsAllEmpty", "No session has a game that counts."));
      var foot = el("div", "row-actions");
      if (hidden || showEmpty) {
        var empties = showEmpty ? button("small-btn", "manage.hideEmptySessions", "Hide empty sessions")
          : say(el("button", "small-btn"), hidden === 1 ? "manage.showEmptySessionOne" : "manage.showEmptySessions", hidden === 1 ? "Show the empty session" : "Show empty sessions ({{n}})", { n: hidden });
        empties.type = "button";
        empties.setAttribute("aria-pressed", showEmpty ? "true" : "false");
        empties.addEventListener("click", function () { showEmpty = !showEmpty; renderSessions(view, caps(view)); });
        foot.appendChild(empties);
      }
      if (sessionsCursor) {
        var more = button("small-btn", "manage.showMore", "Show more");
        more.addEventListener("click", function () { busy(more, true); loadSessions(true).then(function () { busy(more, false); }); });
        foot.appendChild(more);
      }
      if (foot.firstChild) body.appendChild(foot);
    }

    // -- 🌙 Tonight (2026-12-09, the signed-in night test, D1: End night closed nothing, the server never emailed the
    // results; the scoreboard's 🌙 End night has the same panel for the board): the Club's newest day session - or the
    // one the results email's link names - for its owner and managers: its standings from the server, 🌙 Close the
    // night (the server emails each player their own night then) or Open it again (with why), 📧 Email the night's
    // results (sent by the server to the Club's players who get it - counts and the Club's number only - and "Email me
    // a copy"), Download the night (CSV), and what changed after it was closed, each with its reason. Each game's
    // "Change winner…" is beside its "Take back…" in Sessions and games. --
    function tonightSession() {
      var list = sessions || [];
      var wanted = tonightWanted && tonightWanted.session ? list.filter(function (s) { return s.id === tonightWanted.session; })[0] : null;
      return wanted || list.filter(function (s) { return s.kind === "day"; })[0] || null;
    }
    function loadTonight(mine) {
      var space = id, s = tonightSession();
      mine = mine || clubTicket;
      if (!view || !caps(view).members || !s) { tonight = null; tonightFor = null; renderTonight(view, caps(view)); return Promise.resolve(); }
      return A.api("GET", path("spaces", space, "sessions", s.id, "night")).then(function (r) {
        if (!current(mine, space)) return;
        tonightFor = s;
        tonight = r.ok && r.data ? r.data : { error: r.error || {} };
        renderTonight(view, caps(view));
        if (tonightWanted) {
          tonightWanted = null;
          if (!B.tonight.sec.hidden) B.tonight.sec.scrollIntoView({ block: "start" });
        }
      });
    }
    function renderTonight(v, c) {
      var b = B.tonight, body = clear(b.body), s = tonightFor;
      b.sec.hidden = c.dead || !c.members || !s;
      if (b.sec.hidden) return;
      var closed = typeof s.endedAt === "number";
      var head = sentence(el("p", "row-title"), closed ? "manage.tonightClosedLine" : "manage.tonightOpenLine",
        closed ? "The night of {{day}} - closed {{when}}" : "The night of {{day}} - still open", { day: poolDay(s.day) || who(s.day || ""), when: closed ? moment(s.endedAt) : "" });
      body.appendChild(head);
      if (!tonight) { body.appendChild(say(el("p", "empty"), "acct.loading", "Loading…")); return; }
      if (tonight.error) { body.appendChild(sentence(el("p", "status error"), words(tonight.error))); return; }
      var n = num(tonight.games), list = Array.isArray(tonight.players) ? tonight.players.filter(function (p) { return p && typeof p.name === "string"; }) : [];
      body.appendChild(say(el("p", "help"), n === 1 ? "manage.tonightCountsOne" : "manage.tonightCounts", n === 1 ? "1 game · {{players}} players" : "{{n}} games · {{players}} players", { n: n, players: list.length }));
      if (list.length) {
        var ul = el("ul", "rows tonight-standings");
        list.forEach(function (p) {
          var li = el("li");
          var line = el("span", "row-title");
          line.appendChild(el("bdi", null, p.name));
          line.appendChild(document.createTextNode(" " + num(p.wins) + "–" + num(p.losses)));
          li.appendChild(line);
          var sub = [];
          if (typeof p.ratingBefore === "number" && typeof p.ratingAfter === "number") sub.push(Math.round(p.ratingBefore) + " → " + Math.round(p.ratingAfter));
          if (num(p.racesWon)) sub.push("🏆 " + num(p.racesWon));
          if (num(p.bestStreak) > 1) sub.push("🔥 " + num(p.bestStreak));
          if (sub.length) li.appendChild(el("span", "row-sub", sub.join(" · ")));
          ul.appendChild(li);
        });
        body.appendChild(ul);
      }
      var row = el("div", "row-actions");
      if (!closed) {
        var close = button("small-btn go", "manage.tonightClose", "🌙 Close the night");
        close.addEventListener("click", function () {
          confirmBox(row, {
            danger: false,
            words: ["manage.tonightCloseConfirm", "Close the night of {{day}}? Each player linked to an account gets their own night by email. Changes after this need a reason, and are listed here.", { day: poolDay(s.day) || who(s.day || "") }],
            yes: ["manage.tonightCloseYes", "Close the night"],
            onYes: function () {
              notes("tonight", "", null);
              return A.api("POST", path("spaces", id, "sessions", s.id, "update"), { endedAt: Date.now() }).then(function (r) {
                if (!r.ok) { if (signedOut(r)) return toSignIn(); notes("tonight", "error", words(r.error)); return; }
                return loadSessions(false).then(function () { notes("tonight", "ok", ["manage.tonightClosed", "The night is closed. Each player linked to an account gets their own night by email."]); });
              });
            }
          });
        });
        row.appendChild(close);
      } else {
        var reopen = button("small-btn", "manage.tonightReopen", "Open it again…");
        reopen.addEventListener("click", function () {
          var reason = reasonField();
          confirmBox(row, {
            danger: false,
            words: ["manage.tonightReopenConfirm", "Open the night of {{day}} again? Say why: it's listed with the night.", { day: poolDay(s.day) || who(s.day || "") }],
            yes: ["manage.tonightReopenYes", "Open it again"],
            body: reason.node,
            needs: reason,
            onYes: function () {
              notes("tonight", "", null);
              return A.api("POST", path("spaces", id, "sessions", s.id, "update"), { endedAt: null, reason: reason.value() }).then(function (r) {
                if (!r.ok) { if (signedOut(r)) return toSignIn(); notes("tonight", "error", words(r.error)); return; }
                return loadSessions(false).then(function () { notes("tonight", "ok", ["manage.tonightReopened", "The night is open again."]); });
              });
            }
          });
        });
        row.appendChild(reopen);
      }
      // 📧 by the server - "Email me a copy" beside it
      var mail = button("small-btn", "manage.tonightEmail", "📧 Email the night's results");
      var copyLine = el("label", "check-line"), copyBox = el("input");
      copyBox.type = "checkbox";
      copyBox.checked = tonightCopy;
      copyBox.addEventListener("change", function () { tonightCopy = copyBox.checked; });
      add(copyLine, copyBox, document.createTextNode(" "), say(el("span"), "manage.tonightEmailCopy", "Email me a copy"));
      mail.addEventListener("click", function () {
        notes("tonight", "", null);
        busy(mail, true);
        A.api("POST", path("spaces", id, "sessions", s.id, "email"), copyBox.checked ? { copyToMe: true } : {}).then(function (r) {
          busy(mail, false);
          if (!r.ok) { if (signedOut(r)) return toSignIn(); notes("tonight", "error", words(r.error)); return; }
          var sent = num(r.data.sent);
          return loadTonight().then(function () {
            notes("tonight", "ok", sent === 1 ? ["manage.tonightEmailedOne", "Sent to 1 player{{copy}}.", { copy: r.data.copy ? words_("manage.tonightEmailedCopy", " and to you") : "" }]
              : ["manage.tonightEmailed", "Sent to {{n}} players{{copy}}.", { n: sent, copy: r.data.copy ? words_("manage.tonightEmailedCopy", " and to you") : "" }]);
          });
        });
      });
      var csv = button("small-btn", "manage.tonightCsv", "Download the night (CSV)");
      csv.addEventListener("click", function () { downloadNight(csv, s); });
      add(row, mail, csv);
      body.appendChild(row);
      body.appendChild(copyLine);
      if (typeof tonight.recipients === "number") {
        body.appendChild(say(el("p", "hint"), tonight.recipients === 1 ? "manage.tonightRecipientsOne" : "manage.tonightRecipients",
          tonight.recipients === 1 ? "1 player gets the results email: linked to an account, with 🔔 on." : "{{n}} players get the results email: linked to an account, with 🔔 on.", { n: tonight.recipients }));
      }
      if (tonight.emailed && typeof tonight.emailed.lastAt === "number") {
        body.appendChild(say(el("p", "hint"), "manage.tonightEmailedBefore", "Last emailed {{when}}.", { when: moment(tonight.emailed.lastAt) }));
      }
      // what changed after the night was closed, each with who and why
      var changes = Array.isArray(tonight.changes) ? tonight.changes.filter(function (x) { return x && typeof x.kind === "string" && typeof x.at === "number"; }) : [];
      if (changes.length) {
        body.appendChild(say(el("h4"), "manage.tonightChangesTitle", "Changed after the night was closed"));
        var cl = el("ul", "games");
        changes.forEach(function (x) {
          var w = TONIGHT_CHANGES[x.kind] || ["manage.tonightChangeOther", "{{actor}} changed the night"];
          var li = el("li");
          li.appendChild(sentence(el("div", "game-line"), w[0], w[1], { actor: x.by && typeof x.by.name === "string" ? who(x.by.name) : words_("manage.someone", "Someone") }));
          li.appendChild(sentence(el("div", "row-sub"), "manage.tonightChangeSub", "{{when}} · {{reason}}", { when: moment(x.at), reason: reasonWords(x.reason) }));
          cl.appendChild(li);
        });
        body.appendChild(cl);
      }
    }
    var TONIGHT_CHANGES = {
      reopened: ["manage.tonightChangeReopened", "{{actor}} opened the night again"],
      added: ["manage.tonightChangeAdded", "{{actor}} recorded a game after the close"],
      voided: ["manage.tonightChangeVoided", "{{actor}} took back a game"],
      restored: ["manage.tonightChangeRestored", "{{actor}} put back a game"],
      edited: ["manage.tonightChangeEdited", "{{actor}} changed a game's winner"]
    };
    // Download the night (CSV): every game of the session the server shows this account, by time - one row each,
    // names as typed (a name starting = + - @ goes in as text: a spreadsheet would run it)
    function downloadNight(btn, s) {
      var space = id, all = [];
      busy(btn, true);
      var page = function (cursor, n) {
        return A.api("GET", path("spaces", space, "games") + "?sessionId=" + encodeURIComponent(s.id) + "&limit=200" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "")).then(function (r) {
          if (!r.ok) throw r;
          all = all.concat((Array.isArray(r.data.games) ? r.data.games : []).filter(function (g) { return g && isId(g.id) && !g.voided && !g.held; }));
          return typeof r.data.cursor === "string" && n < 25 ? page(r.data.cursor, n + 1) : null;
        });
      };
      page(null, 0).then(function () {
        busy(btn, false);
        var cell = function (v) {
          var t = v === null || v === undefined ? "" : String(v);
          if (typeof v !== "number" && /^[=+\-@\t\r]/.test(t)) t = "'" + t;
          return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
        };
        var rows = [["time", "winners", "losers", "score", "game", "race", "rating change"]];
        all.sort(function (a, b) { return a.playedAt - b.playedAt; }).forEach(function (g) {
          var w = Array.isArray(g.winners) ? g.winners : [], l = Array.isArray(g.losers) ? g.losers : [];
          var score = w[0] && l[0] && typeof w[0].score === "number" && typeof l[0].score === "number" ? w[0].score + "-" + l[0].score : "";
          rows.push([
            typeof g.playedAt === "number" ? new Date(g.playedAt).toISOString() : "", sideNames(w, g.isTeam), sideNames(l, g.isTeam), score,
            typeof g.gameLabel === "string" && g.gameLabel ? g.gameLabel : g.gameType || "", g.wonRace ? "won race to " + (g.raceTarget || "") : "",
            w.concat(l).map(function (p) { return typeof p.delta === "number" ? (p.name || "") + " " + (p.delta > 0 ? "+" : "") + p.delta : ""; }).filter(Boolean).join("; ")
          ]);
        });
        var text = "﻿" + rows.map(function (r) { return r.map(cell).join(","); }).join("\r\n") + "\r\n";
        var a = el("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
        a.download = "pool-master-counter-night-" + (serial(view && view.serial) || "club") + "-" + (s.day || "session") + ".csv";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      }, function (r) {
        busy(btn, false);
        if (signedOut(r)) return toSignIn();
        notes("tonight", "error", words(r.error));
      });
    }
    // "Change winner…" (beside "Take back…"): who won instead - the other side, or in a free-for-all any of the others
    // alone - and why. The same rights as a take-back: done at once, or asked of the owner / a manager (202)
    function changeWinnerBox(row, game) {
      var w = Array.isArray(game.winners) ? game.winners.filter(function (p) { return p && isId(p.playerId); }) : [];
      var l = Array.isArray(game.losers) ? game.losers.filter(function (p) { return p && isId(p.playerId); }) : [];
      var choices = [];
      if (game.isTeam || l.length === 1) choices.push({ label: sideNames(l, game.isTeam), winners: l, losers: w });
      else l.forEach(function (p) { choices.push({ label: p.name || "", winners: [p], losers: w.concat(l.filter(function (q) { return q.playerId !== p.playerId; })) }); });
      if (!choices.length) return;
      var pick = el("div", "field"), chosen = 0;
      choices.forEach(function (ch, i) {
        var lab = el("label", "check-line"), r = el("input");
        r.type = "radio";
        r.name = opts.prefix + "-winner-" + game.id;
        r.checked = i === 0;
        r.addEventListener("change", function () { if (r.checked) chosen = i; });
        add(lab, r, document.createTextNode(" "), sentence(el("span"), "manage.changeWinnerIs", "{{names}} won", { names: who(ch.label) }));
        pick.appendChild(lab);
      });
      var reason = reasonField();
      var bodyBox = add(el("div"), pick, reason.node);
      confirmBox(row, {
        danger: false,
        words: ["manage.changeWinnerConfirm", "Change the winner of this game - {{winners}} beat {{losers}}? It's kept taken back, with a corrected copy at the same time.", { winners: who(sideNames(w, game.isTeam)), losers: who(sideNames(l, game.isTeam)) }],
        yes: ["manage.changeWinnerYes", "Change the winner"],
        body: bodyBox,
        needs: reason,
        onYes: function () {
          var ch = choices[chosen];
          notes("sessions", "", null);
          return A.api("POST", path("spaces", id, "games", game.id, "change-winner"), {
            reason: reason.value(), winners: ch.winners.map(function (p) { return p.playerId; }), losers: ch.losers.map(function (p) { return p.playerId; })
          }).then(function (r) {
            if (!r.ok) { if (signedOut(r)) return toSignIn(); notes("sessions", "error", words(r.error, "void")); return loadClub(); }
            var said = r.status === 202 && r.data && r.data.requested
              ? (r.data.needs === "manager" ? ["manage.changeWinnerAskedManager", "Asked a manager: the game stays as it is until one answers."] : ["manage.changeWinnerAskedOwner", "Asked the owner: the game stays as it is until they answer."])
              : ["manage.winnerChanged", "Winner changed: the game is taken back and its corrected copy counts."];
            return Promise.all([load(), loadClub()]).then(function () { notes("sessions", "ok", said); });
          });
        }
      });
    }

    // -- ↩ what waits for an answer, and the reason a take-back asks for (2026-12-09, the signed-in night test) --
    // a "Why?" field for a take-back's confirm box: { node, input, ok(), value() }
    function reasonField() {
      var f = el("div", "field"), lab = el("label"), input = el("input");
      input.type = "text";
      input.id = opts.prefix + "-reason-" + (++seq);
      input.maxLength = 200;
      input.autocomplete = "off";
      lab.htmlFor = input.id;
      say(lab, "manage.voidReasonLabel", "Why? (the players of the game see it)");
      add(f, lab, input);
      return { node: f, input: input, ok: function () { return norm(input.value).length > 0; }, value: function () { return norm(input.value).slice(0, 200); } };
    }
    // a take-back's answer said: done, or asked of the owner / a manager (202)
    function voidSaid(r, n) {
      if (r.status === 202 && r.data && r.data.requested) {
        return r.data.needs === "manager" ? ["manage.voidAskedManager", "Asked a manager: the game counts until one takes it back."] : ["manage.voidAskedOwner", "Asked the owner: the game counts until they take it back."];
      }
      return ["manage.voided", "Game taken back: it doesn't count any more."];
    }
    // the game in a line of its own: "Ana beat Bo 3–1", its date
    function gameText(game) {
      var winners = sideNames(game.winners, game.isTeam), losers = sideNames(game.losers, game.isTeam);
      var w0 = Array.isArray(game.winners) && game.winners[0], l0 = Array.isArray(game.losers) && game.losers[0];
      var score = w0 && l0 && typeof w0.score === "number" && typeof l0.score === "number" ? " " + w0.score + "–" + l0.score : "";
      return { winners: who(winners), losers: who(losers + score), when: moment(game.playedAt) };
    }
    function trustBox(titleKey, titleEnglish, helpKey, helpEnglish) {
      var box = el("div", "trust-box");
      add(box, say(el("h4"), titleKey, titleEnglish), helpKey ? say(el("p", "help"), helpKey, helpEnglish) : null);
      return box;
    }
    // 🎱 Tables now (2026-12-09, the owner: "clubs could have multiple tables but not share active players"): each live
    // table - its number, who scores it on what device, who's Playing at it -, with "Free this player" (another table
    // may seat them) and "Close this table" (its night over, its players free). The Club's managers.
    function tableDevice(t) {
      var name = t.scorer && typeof t.scorer.name === "string" ? t.scorer.name : "";
      var kind = t.device === "phone" || t.device === "computer" ? t.device : "tablet";
      var cap = kind.charAt(0).toUpperCase() + kind.slice(1);
      var english = { tablet: ["{{name}}'s tablet", "a tablet"], phone: ["{{name}}'s phone", "a phone"], computer: ["{{name}}'s computer", "a computer"] }[kind];
      return name ? words_("table.device" + cap, english[0], { name: name }) : words_("table.device" + cap + "NoName", english[1]);
    }
    function tablesNowBox() {
      var box = trustBox("manage.tablesTitle", "🎱 Tables now", "manage.tablesHelp", "Each board playing for the Club is a table. A player Playing at one table can't play at another.");
      if (!liveTables.length) { box.appendChild(say(el("p", "empty"), "manage.tablesNone", "No table is being played now.")); return box; }
      var ul = el("ul", "games tables-now");
      liveTables.forEach(function (t) {
        var li = el("li");
        li.appendChild(sentence(el("div", "game-line"), "manage.tableLine", "Table {{n}} · {{device}}", { n: t.number, device: tableDevice(t) }));
        var since = typeof t.lastRackAt === "number" ? t.lastRackAt : t.startedAt;
        li.appendChild(sentence(el("div", "row-sub"), "manage.tableSub", "started {{started}} · last rack {{rack}}",
          { started: clock(t.startedAt, Date.now()), rack: typeof t.lastRackAt === "number" ? clock(since, Date.now()) : words_("manage.tableNoRack", "none yet") }));
        var players = Array.isArray(t.players) ? t.players.filter(function (p) { return p && isId(p.playerId); }) : [];
        if (!players.length) li.appendChild(say(el("div", "row-sub"), "manage.tableNobody", "Nobody Playing"));
        players.forEach(function (p) {
          var row = el("div", "row-actions table-player");
          var free = button("small-btn", "manage.tableFree", "Free this player");
          free.addEventListener("click", function () {
            notes("sessions", "", null);
            busy(free, true);
            A.api("POST", path("spaces", id, "tables", t.id, "players", p.playerId, "free"), {}).then(function (r) {
              busy(free, false);
              if (!r.ok && signedOut(r)) return toSignIn();
              return loadTrust().then(function () {
                notes("sessions", r.ok ? "ok" : "error", r.ok ? ["manage.tableFreed", "{{name}} is free to play at another table.", { name: who(p.name || "") }] : words(r.error));
              });
            });
          });
          add(row, el("bdi", "who table-player-name", p.name || ""), free);
          li.appendChild(row);
        });
        var actions = el("div", "row-actions");
        var close = button("small-btn danger", "manage.tableClose", "Close this table");
        close.addEventListener("click", function () {
          notes("sessions", "", null);
          confirmBox(actions, {
            words: ["manage.tableCloseAsk", "Close Table {{n}}? Its night is over: its players are free to play at another table.", { n: t.number }],
            yes: ["manage.tableClose", "Close this table"],
            danger: true,
            onYes: function () {
              return A.api("POST", path("spaces", id, "tables", t.id, "end"), {}).then(function (r) {
                closeConfirm();
                if (!r.ok && signedOut(r)) return toSignIn();
                if (eventsOpen) loadEvents(null, false);
                return loadTrust().then(function () {
                  notes("sessions", r.ok ? "ok" : "error", r.ok ? ["manage.tableClosed", "Table {{n}} is closed.", { n: t.number }] : words(r.error));
                });
              });
            }
          });
        });
        li.appendChild(add(actions, close));
        ul.appendChild(li);
      });
      box.appendChild(ul);
      return box;
    }
    // ↩ take-backs asked for: one tap each - Take back / Keep it
    function voidAsksList(c) {
      var box = trustBox("manage.voidAsksTitle", "↩ Take-backs asked for", "manage.voidAsksHelp", "Each game still counts until you answer.");
      var ul = el("ul", "games");
      voidAsks.forEach(function (q) {
        var li = el("li"), g = gameText(q.game);
        // (✏️ a change of winner asked for - its correction: the new winning side - 2026-12-09, D1.4)
        var fix = q.correction && Array.isArray(q.correction.winners) && Array.isArray(q.correction.losers) ? q.correction : null;
        li.appendChild(fix
          ? sentence(el("div", "game-line"), "manage.winnerAskLine", "{{name}} asks to change the winner: {{winners}} beat {{losers}} → {{newWinners}} won", { name: who(q.requestedBy ? q.requestedBy.name : ""), winners: g.winners, losers: g.losers, newWinners: who(sideNames(fix.winners, q.game.isTeam)) })
          : sentence(el("div", "game-line"), "manage.voidAskLine", "{{name}} asks to take back: {{winners}} beat {{losers}}", { name: who(q.requestedBy ? q.requestedBy.name : ""), winners: g.winners, losers: g.losers }));
        li.appendChild(sentence(el("div", "row-sub"), "manage.voidAskSub", "played {{when}} · asked {{asked}} · {{reason}}", { when: g.when, asked: clock(q.requestedAt, Date.now()), reason: reasonWords(q.reason) }));
        var row = el("div", "row-actions");
        var yes = fix ? button("small-btn danger", "manage.winnerAskYes", "Change the winner") : button("small-btn danger", "manage.voidAskYes", "Take back");
        var no = button("small-btn", "manage.voidAskNo", "Keep it");
        var answer = function (btn, how, w) {
          notes("sessions", "", null);
          busy(btn, true);
          return A.api("POST", path("spaces", id, "void-requests", q.id, how), {}).then(function (r) {
            busy(btn, false);
            if (!r.ok) { if (signedOut(r)) return toSignIn(); notes("sessions", "error", words(r.error, "void")); return loadClub(); }
            return Promise.all([load(), loadClub()]).then(function () { notes("sessions", "ok", w); });
          });
        };
        yes.addEventListener("click", function () { answer(yes, "approve", fix ? ["manage.winnerChanged", "Winner changed: the game is taken back and its corrected copy counts."] : ["manage.voided", "Game taken back: it doesn't count any more."]); });
        no.addEventListener("click", function () { answer(no, "decline", ["manage.voidKept", "Kept: the game still counts."]); });
        li.appendChild(add(row, yes, no));
        ul.appendChild(li);
      });
      box.appendChild(ul);
      return box;
    }
    // ⏳ late games (and bursts): Count them / Take them back - the ones listed
    function heldLateList(c) {
      var box = trustBox("manage.heldLateTitle", "⏳ Late games", "manage.heldLateHelp", "Sent more than 12 hours after they were played, or more than 60 in an hour by one person: they count for nothing until you count them.");
      var ul = el("ul", "games");
      held.late.forEach(function (game) {
        var li = el("li"), g = gameText(game);
        var line = sentence(el("div", "game-line"), "manage.gameBeat", "{{winners}} beat {{losers}}", { winners: g.winners, losers: g.losers });
        add(line, heldBadge(game.held));
        li.appendChild(line);
        li.appendChild(game.recordedBy ? sentence(el("div", "row-sub"), "manage.heldGameSub", "played {{when}} · recorded by {{name}} · sent {{sent}}", { when: g.when, name: who(game.recordedBy.name), sent: clock(game.recordedAt, game.playedAt) })
          : say(el("div", "row-sub"), "manage.heldGameSubNoName", "played {{when}} · sent {{sent}}", { when: g.when, sent: clock(game.recordedAt, game.playedAt) }));
        ul.appendChild(li);
      });
      box.appendChild(ul);
      box.appendChild(heldActions(box, { gameIds: held.late.map(function (g) { return g.id; }) }, held.late.length));
      return box;
    }
    // ⏳ backups to approve: one block each - who sent it, its games' dates, how many
    function heldImportsList(c) {
      var box = trustBox("manage.heldImportsTitle", "⏳ Imports to approve", "manage.heldImportsHelp", "Backups merged into this Club by someone else (or a second one the same day): their games count once you count them.");
      held.imports.forEach(function (im) {
        var item = el("div", "trust-item"), n = Number(im.games) || 0;
        item.appendChild(sentence(el("p", "row-title"), n === 1 ? "manage.heldImportLineOne" : "manage.heldImportLine", n === 1 ? "{{name}}'s backup: 1 game, played {{from}}" : "{{name}}'s backup: {{n}} games, played {{from}} – {{to}}",
          { name: who(im.uploadedBy ? im.uploadedBy.name : ""), n: n, from: day(im.firstPlayedAt), to: day(im.lastPlayedAt) }));
        item.appendChild(say(el("p", "row-sub"), "manage.heldImportSent", "sent {{date}}", { date: moment(im.sentAt) }));
        item.appendChild(heldActions(item, { importId: im.importId }, n));
        box.appendChild(item);
      });
      return box;
    }
    function heldActions(placeIn, pick, n) {
      var row = el("div", "row-actions");
      var yes = button("small-btn go", "manage.heldCount", "Count them");
      var no = button("small-btn danger", "manage.heldTakeBack", "Take them back…");
      var send = function (btn, how, okWords) {
        notes("sessions", "", null);
        busy(btn, true);
        return A.api("POST", path("spaces", id, "held-games", how), pick).then(function (r) {
          busy(btn, false);
          if (!r.ok) { if (signedOut(r)) return toSignIn(); notes("sessions", "error", words(r.error)); return loadClub(); }
          return Promise.all([load(), loadClub()]).then(function () { notes("sessions", "ok", okWords(r.data)); });
        });
      };
      yes.addEventListener("click", function () {
        send(yes, "count", function (d) { var k = Number(d && d.counted) || 0; return k === 1 ? ["manage.heldCountedOne", "1 game counts now - ratings worked out again."] : ["manage.heldCounted", "{{n}} games count now - ratings worked out again.", { n: k }]; });
      });
      no.addEventListener("click", function () {
        confirmBox(row, {
          words: n === 1 ? ["manage.heldTakeBackConfirmOne", "Take back this game? It never counted, and won't."] : ["manage.heldTakeBackConfirm", "Take back these {{n}} games? They never counted, and won't.", { n: n }],
          yes: ["manage.heldTakeBackYes", "Take them back"],
          onYes: function () { return send(no, "take-back", function (d) { var k = Number(d && d.takenBack) || 0; return k === 1 ? ["manage.heldTakenBackOne", "1 game taken back."] : ["manage.heldTakenBack", "{{n}} games taken back.", { n: k }]; }); }
        });
      });
      return add(row, yes, no);
    }

    // -- 🧹 Clean up (A12.3): games picked by who recorded them, a backup, before the Club existed, when they were sent -
    // counted first, taken back once asked --
    function cleanUpBox() {
      var wrap = el("div", "clean-up");
      var toggle = button("small-btn", cleanForm ? "manage.cleanUpClose" : "manage.cleanUpOpen", cleanForm ? "Close Clean up" : "🧹 Clean up…");
      toggle.setAttribute("aria-expanded", cleanForm ? "true" : "false");
      toggle.addEventListener("click", function () {
        if (cleanForm) cleanForm = null;
        else { cleanForm = cleanUpForm(); cleanForm.recount(); }
        renderSessions(view, caps(view));
      });
      wrap.appendChild(add(el("div", "row-actions"), toggle));
      if (cleanForm) wrap.appendChild(cleanForm.node);
      return wrap;
    }
    function cleanUpForm() {
      var f = el("form", "add-session clean-up-form");
      f.noValidate = true;
      f.appendChild(say(el("p", "help"), "manage.cleanUpHelp", "Pick games still counted by one thing or more; the count shows before anything is taken back."));
      var pick = function (name, labelKey, labelEnglish) {
        var fld = el("div", "field"), lab = say(el("label"), labelKey, labelEnglish), sel = el("select");
        sel.id = opts.prefix + "-clean-" + name;
        lab.htmlFor = sel.id;
        var any = el("option");
        any.value = "";
        say(any, "manage.cleanAny", "Any");
        sel.appendChild(any);
        add(f, add(fld, lab, sel));
        return sel;
      };
      var by = pick("by", "manage.cleanBy", "Recorded by");
      (Array.isArray(view.members) ? view.members : []).forEach(function (m) {
        if (!m || typeof m.userId !== "string") return;
        var o = el("option", null, personName(m));
        o.value = m.userId;
        by.appendChild(o);
      });
      var from = pick("import", "manage.cleanImport", "From a backup");
      A.api("GET", path("spaces", id, "game-imports")).then(function (r) {
        if (!r.ok || !Array.isArray(r.data.imports)) return;
        r.data.imports.forEach(function (im) {
          if (!im || !isId(im.importId)) return;
          var o = el("option");
          o.value = im.importId;
          var k = Number(im.games) || 0;
          say(o, k === 1 ? "manage.cleanImportOptionOne" : "manage.cleanImportOption", k === 1 ? "{{name}}: 1 game, sent {{date}}" : "{{name}}: {{n}} games, sent {{date}}", { name: im.uploadedBy ? im.uploadedBy.name : "", n: k, date: day(im.sentAt) });
          from.appendChild(o);
        });
      });
      var beforeLine = el("label", "check-line"), before = el("input");
      before.type = "checkbox";
      add(beforeLine, before, say(el("span"), "manage.cleanBefore", "Played before the Club existed"));
      f.appendChild(beforeLine);
      var when = function (name, labelKey, labelEnglish) {
        var fld = el("div", "field"), lab = say(el("label"), labelKey, labelEnglish), input = el("input");
        input.type = "datetime-local";
        input.id = opts.prefix + "-clean-" + name;
        lab.htmlFor = input.id;
        add(f, add(fld, lab, input));
        return input;
      };
      var after = when("after", "manage.cleanSentAfter", "Sent from");
      var until = when("until", "manage.cleanSentBefore", "Sent until");
      var said = el("p", "status");
      said.setAttribute("role", "status");
      said.setAttribute("aria-live", "polite");
      f.appendChild(said);
      var go = say(el("button", "danger-solid"), "manage.cleanGo", "🗑 Take them back…");
      go.type = "submit";
      go.disabled = true;
      var row = add(el("div", "row-actions"), go);
      f.appendChild(row);
      var body = function () {
        var b = {};
        if (by.value) b.recordedBy = by.value;
        if (from.value) b.importId = from.value;
        if (before.checked) b.beforeClubExisted = true;
        var ms = function (input) { var t = input.value ? new Date(input.value).getTime() : NaN; return isFinite(t) ? t : null; };
        if (ms(after) !== null) b.sentAfter = ms(after);
        if (ms(until) !== null) b.sentBefore = ms(until);
        return b;
      };
      var last = null, ticket = 0;
      var recount = function () {
        var b = body(), mine = ++ticket;
        last = null;
        go.disabled = true;
        if (!Object.keys(b).length) { say(said, "manage.cleanPickOne", "Pick at least one thing."); said.className = "status info"; return; }
        b.dryRun = true;
        A.api("POST", path("spaces", id, "games", "void-many"), b).then(function (r) {
          if (mine !== ticket) return;
          if (!r.ok) { if (signedOut(r)) return toSignIn(); note(said, "error", words(r.error)); return; }
          last = r.data;
          var n = Number(r.data.games) || 0, asks = Number(r.data.requested) || 0;
          note(said, "info", n === 0 ? ["manage.cleanNone", "No game still counted matches."]
            : asks ? ["manage.cleanCountAsks", "Games that match: {{n}} - {{asks}} of them would be asked of the owner.", { n: n, asks: asks }]
            : n === 1 ? ["manage.cleanCountOne", "1 game matches."] : ["manage.cleanCount", "Games that match: {{n}}", { n: n }]);
          go.disabled = n === 0;
        });
      };
      [by, from, before, after, until].forEach(function (x) { x.addEventListener("change", recount); });
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (!last || !last.games) return;
        var reason = reasonField(), b = body(), n = Number(last.games) || 0;
        confirmBox(row, {
          words: n === 1 ? ["manage.cleanConfirmOne", "Take back the game that matches? It stops counting for the Leaderboard and the ratings."] : ["manage.cleanConfirm", "Take back the {{n}} games that match? They stop counting for the Leaderboard and the ratings.", { n: n }],
          yes: ["manage.voidYes", "Take it back"],
          body: reason.node,
          needs: reason,
          onYes: function () {
            b.reason = reason.value();
            return A.api("POST", path("spaces", id, "games", "void-many"), b).then(function (r) {
              if (!r.ok) { if (signedOut(r)) return toSignIn(); note(said, "error", words(r.error, "void")); return; }
              cleanForm = null;
              return Promise.all([load(), loadClub()]).then(function () { notes("sessions", "ok", manyWords(r.data)); });
            });
          }
        });
      });
      return { node: f, recount: recount };
    }
    // a bulk take-back's answer in words
    function manyWords(d) {
      var v = Number(d && d.voided) || 0, q = Number(d && d.requested) || 0;
      if (q) return ["manage.voidManyAsked", "Taken back: {{n}}. Asked of the owner: {{asks}} (they count until the owner answers).", { n: v, asks: q }];
      return v === 1 ? ["manage.voidManyDoneOne", "1 game taken back."] : ["manage.voidManyDone", "{{n}} games taken back.", { n: v }];
    }
    function sessionRow(s, c) {
      var li = el("li");
      li.setAttribute("data-session", s.id);
      var kw = kindWords(s.kind), when = s.day ? poolDay(s.day) : day(s.startedAt);
      var label = typeof s.label === "string" && s.label ? s.label : "";
      var main = el("div", "row-main");
      main.appendChild(label ? el("bdi", "row-title", label) : el("span", "row-title", when));
      add(main, say(el("span", "badge kind kind-" + (KINDS[s.kind] ? s.kind : "day")), kw[0], kw[1]),
        s.fromImport ? say(el("span", "badge state-other"), "manage.fromImport", "From a backup") : null);
      var sub = el("div", "row-sub");
      if (label) add(sub, el("span", null, when), document.createTextNode(" · "));
      var n = Number(s.gameCount) || 0;
      sub.appendChild(say(el("span"), n === 1 ? "manage.gameCountOne" : "manage.gameCount", n === 1 ? "1 game" : "{{n}} games", { n: n }));
      add(li, main, sub);
      var row = el("div", "row-actions");
      var g = openGames[s.id];
      var toggle = g ? button("small-btn", "manage.hideGames", "Hide the games") : button("small-btn", "manage.showGames", "Show the games");
      toggle.setAttribute("aria-expanded", g ? "true" : "false");
      toggle.addEventListener("click", function () {
        if (openGames[s.id]) { delete openGames[s.id]; renderSessions(view, caps(view)); return; }
        openGames[s.id] = { games: null, cursor: null };
        renderSessions(view, caps(view));
        loadGames(s.id, false);
      });
      row.appendChild(toggle);
      if (c.members) {
        var rename = button("small-btn", "manage.sessionLabelEdit", "Label…");
        rename.addEventListener("click", function () { labelEditor(row, s); });
        row.appendChild(rename);
      }
      // 🗑 all its games at once (A12.3) - a manager's own of the day go, the others are asked of the owner
      if (c.members && n > 0) {
        var all = say(el("button", "small-btn danger"), n === 1 ? "manage.voidAllOne" : "manage.voidAll", n === 1 ? "🗑 Take back its game…" : "🗑 Take back all {{n}} games…", { n: n });
        all.type = "button";
        all.addEventListener("click", function () {
          var reason = reasonField();
          confirmBox(row, {
            words: n === 1 ? ["manage.voidAllConfirmOne", "Take back this session's game? It stops counting for the Leaderboard and the ratings."]
              : ["manage.voidAllConfirm", "Take back this session's {{n}} games? They stop counting for the Leaderboard and the ratings.", { n: n }],
            yes: ["manage.voidYes", "Take it back"],
            body: reason.node,
            needs: reason,
            onYes: function () {
              notes("sessions", "", null);
              return A.api("POST", path("spaces", id, "games", "void-many"), { sessionId: s.id, reason: reason.value() }).then(function (r) {
                if (!r.ok) { if (signedOut(r)) return toSignIn(); notes("sessions", "error", words(r.error, "void")); return loadClub(); }
                return Promise.all([load(), loadClub()]).then(function () { notes("sessions", "ok", manyWords(r.data)); });
              });
            }
          });
        });
        row.appendChild(all);
      }
      li.appendChild(row);
      if (g) li.appendChild(gamesList(s, g, c));
      return li;
    }
    function gamesList(s, g, c) {
      var wrap = el("div", "games");
      if (g.games === null) return add(wrap, say(el("p", "empty"), "acct.loading", "Loading…"));
      if (!g.games.length) return add(wrap, say(el("p", "empty"), "manage.noGames", "No games in this session."));
      var ul = el("ul", "games");
      g.games.forEach(function (game) { ul.appendChild(gameRow(s, game, c)); });
      wrap.appendChild(ul);
      if (g.cursor) {
        var more = button("small-btn", "manage.showMore", "Show more");
        more.addEventListener("click", function () { busy(more, true); loadGames(s.id, true).then(function () { busy(more, false); }); });
        wrap.appendChild(add(el("div", "row-actions"), more));
      }
      return wrap;
    }
    function sideNames(side, team) {
      return (Array.isArray(side) ? side : []).map(function (p) { return p && typeof p.name === "string" ? p.name : ""; }).filter(Boolean).join(team ? " & " : ", ");
    }
    function gameRow(s, game, c) {
      var li = el("li");
      li.setAttribute("data-game", game.id);
      if (game.voided) li.className = "voided";
      var winners = sideNames(game.winners, game.isTeam), losers = sideNames(game.losers, game.isTeam);
      var line = el("div", "game-line");
      line.appendChild(sentence(el("span"), "manage.gameBeat", "{{winners}} beat {{losers}}", { winners: who(winners), losers: who(losers) }));
      var score = gameScore(game);
      if (score) line.appendChild(el("span", "score", score));
      if (game.voided) line.appendChild(say(el("span", "badge state-deleted"), "manage.gameVoided", "Taken back"));
      else add(line, heldBadge(game.held));
      li.appendChild(line);
      var type = typeof game.gameLabel === "string" && game.gameLabel ? game.gameLabel : typeof game.gameType === "string" ? game.gameType : "";
      var meta = el("div", "row-sub");
      if (type) add(meta, el("bdi", null, type), document.createTextNode(" · "));
      var t = night(el("time"), game.playedAt);
      if (typeof game.playedAt === "number") t.dateTime = new Date(game.playedAt).toISOString();
      meta.appendChild(t);
      // (who sent it, and when it reached the server - 2026-12-09: "recorded by Raf · sent 3:33 AM"; the owner and managers see it)
      if (game.recordedBy && typeof game.recordedBy.name === "string") {
        add(meta, document.createTextNode(" · "), sentence(el("span"), "manage.gameRecordedBy", "recorded by {{name}} · sent {{sent}}", { name: who(game.recordedBy.name), sent: clock(game.recordedAt, game.playedAt) }));
      }
      li.appendChild(meta);
      if (game.voided) {
        li.appendChild(game.voidedBy && typeof game.voidedBy.name === "string"
          ? sentence(el("div", "row-sub"), "manage.gameVoidedBy", "taken back by {{name}} · {{when}} · {{reason}}", { name: who(game.voidedBy.name), when: clock(game.voidedAt, Date.now()), reason: reasonWords(game.voidReason) })
          : sentence(el("div", "row-sub"), "manage.gameVoidedWhen", "taken back {{when}} · {{reason}}", { when: clock(game.voidedAt, Date.now()), reason: reasonWords(game.voidReason) }));
      }
      var row = el("div", "row-actions");
      // ↩ taken back with a reason - by the owner at once; by a manager or a game starter at once when it's their own of
      // the day, else asked of the owner / a manager (the server decides: 200 or 202)
      if (c.games && !game.voided) {
        var undo = button("small-btn danger", "manage.voidGame", "Take back…");
        undo.addEventListener("click", function () {
          var reason = reasonField();
          confirmBox(row, {
            words: ["manage.voidConfirm", "Take back this game - {{winners}} beat {{losers}}? It stops counting for the Leaderboard and the ratings.", { winners: who(winners), losers: who(losers) }],
            yes: ["manage.voidYes", "Take it back"],
            body: reason.node,
            needs: reason,
            onYes: function () {
              notes("sessions", "", null);
              return A.api("POST", path("spaces", id, "games", game.id, "void"), { reason: reason.value() }).then(function (r) {
                if (!r.ok) {
                  if (signedOut(r)) return toSignIn();
                  notes("sessions", "error", words(r.error, "void"));
                  return loadClub();
                }
                return Promise.all([load(), loadClub()]).then(function () { notes("sessions", "ok", voidSaid(r)); });
              });
            }
          });
        });
        row.appendChild(undo);
        // ✏️ the winner was the other one (2026-12-09, D1.4): beside the take-back, the same rights
        var change = button("small-btn", "manage.changeWinner", "Change winner…");
        change.addEventListener("click", function () { changeWinnerBox(row, game); });
        row.appendChild(change);
      }
      // ↺ put back - the owner and super managers
      if (c.owner && game.voided) {
        var back = button("small-btn", "manage.restoreGame", "↺ Put it back");
        var putBack = function (body) {
          notes("sessions", "", null);
          busy(back, true);
          return A.api("POST", path("spaces", id, "games", game.id, "restore"), body).then(function (r) {
            busy(back, false);
            if (!r.ok) { if (signedOut(r)) return toSignIn(); notes("sessions", "error", words(r.error)); return loadClub(); }
            return Promise.all([load(), loadClub()]).then(function () {
              notes("sessions", "ok", r.data && r.data.game && r.data.game.counted ? ["manage.gamePutBack", "Game put back: it counts again."] : ["manage.gamePutBackWaits", "Game put back - it still waits before it counts."]);
            });
          });
        };
        back.addEventListener("click", function () {
          // (🌙 its night closed: why, kept with the night - 2026-12-09, D1.1)
          if (typeof s.endedAt !== "number") return putBack({});
          var reason = reasonField();
          confirmBox(row, {
            danger: false,
            words: ["manage.restoreAfterClose", "The night of this game is closed: say why it's put back - it's listed with the night."],
            yes: ["manage.restoreGame", "↺ Put it back"],
            body: reason.node,
            needs: reason,
            onYes: function () { return putBack({ reason: reason.value() }); }
          });
        });
        row.appendChild(back);
      }
      if (row.firstChild) li.appendChild(row);
      return li;
    }
    // ＋ a session (a day's - found or made, one per day -, a race, a tournament...), with its label
    function newSessionForm() {
      if (sessionForm) return sessionForm;
      var f = el("form", "add-session");
      f.method = "post";
      f.noValidate = true;
      f.appendChild(say(el("h4"), "manage.newSessionTitle", "New session"));
      var kind = field("session", "kind", "manage.sessionKind", "What", { tag: "select" });
      ["day", "race", "tournament", "league", "practice"].forEach(function (k) {
        var o = document.createElement("option");
        o.value = k;
        say(o, KINDS[k][0], KINDS[k][1]);
        kind.input.appendChild(o);
      });
      var dayF = field("session", "day", "manage.sessionDay", "Day", { type: "date" });
      var now = new Date(Date.now() - 5 * 3600 * 1000); // (the pool day: before 5 a.m. is still last night)
      dayF.input.value = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
      var label = field("session", "label", "manage.sessionLabel", "Label (optional)", { max: 320, dir: true });
      var go = say(el("button", "small-btn go"), "manage.newSessionButton", "Add the session");
      go.type = "submit";
      add(f, add(el("div", "fields"), kind.box, dayF.box, label.box), add(el("div", "row-actions"), go));
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (go.disabled) return;
        notes("sessions", "", null);
        var body = { kind: kind.input.value }, d = dayF.input.value, l = norm(label.input.value);
        if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return dayF.error(["manage.errDay", "Choose the session's day."]);
        if (body.kind === "day" && !d) return dayF.error(["manage.errDay", "Choose the session's day."]);
        if (chars(l) > 80) return label.error(["manage.errLabel", "Use up to 80 characters for the label."]);
        if (d) body.day = d;
        if (l) body.label = l;
        busy(go, true);
        A.api("POST", path("spaces", id, "sessions"), body).then(function (r) {
          busy(go, false);
          if (r.ok) {
            label.input.value = "";
            return loadSessions(false).then(function () { notes("sessions", "ok", ["manage.sessionAdded", "Session added."]); });
          }
          if (signedOut(r)) return toSignIn();
          var fld = r.error && r.error.field;
          if (fld === "day") return dayF.error(words(r.error));
          if (fld === "label") return label.error(words(r.error));
          return failed("sessions", r);
        });
      });
      sessionForm = f;
      return f;
    }
    function labelEditor(row, s) {
      closeConfirm();
      var f = el("form", "inline confirm calm");
      f.method = "post";
      f.noValidate = true;
      var label = field("label-" + s.id.slice(0, 8), "label", "manage.sessionLabel", "Label (optional)", { max: 320, dir: true, value: s.label || "" });
      var actions = el("div", "row-actions");
      var save = say(el("button", "small-btn go"), "manage.linkSave", "Save");
      save.type = "submit";
      var cancel = button("small-btn", "manage.cancel", "Cancel");
      add(actions, save, cancel);
      add(f, label.box, actions);
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (save.disabled) return;
        var l = norm(label.input.value);
        if (chars(l) > 80) return label.error(["manage.errLabel", "Use up to 80 characters for the label."]);
        if (l === (s.label || "")) { closeConfirm(); return; }
        busy(save, true);
        A.api("POST", path("spaces", id, "sessions", s.id, "update"), { label: l || null }).then(function (r) {
          busy(save, false);
          if (r.ok) { closeConfirm(); return loadSessions(false).then(function () { notes("sessions", "ok", ["manage.sessionSaved", "Saved."]); }); }
          if (signedOut(r)) return toSignIn();
          if (r.error && r.error.field === "label") return label.error(words(r.error));
          closeConfirm();
          return failed("sessions", r);
        });
      });
      cancel.addEventListener("click", function () { closeConfirm(); });
      f.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { ev.preventDefault(); closeConfirm(); } });
      row.parentNode.insertBefore(f, row.nextSibling);
      openBox = f;
      label.input.focus();
    }

    // -- the Club's Leaderboard: the server's, read only - this Club's games alone, its rating too (`club`: 2026-12-07,
    // the owner: "the leaderboard by Club ... should use the score, events and performances of the players when they
    // were performing in the Club"); All Clubs: the one rating, from every Club's games. A server before `club`: the
    // one rating, as it was --
    function renderLeaderboard(v, c) {
      var b = B.leaderboard, body = clear(b.body);
      b.sec.hidden = c.dead;
      if (b.sec.hidden) return;
      var own = !board || board.every(function (p) { return p.club && typeof p.club.rating === "number"; });
      if (own) body.appendChild(say(el("p", "help"), "manage.leaderboardHelpOwn", "Everything here counts this Club's games alone, the rating too. All Clubs: each player's rating from every Club's games."));
      else body.appendChild(say(el("p", "help"), "manage.leaderboardHelp", "Wins and losses count this Club's games. The rating counts every Club's games."));
      if (!boardOpen) {
        var show = button("small-btn", "manage.showLeaderboard", "Show the Leaderboard");
        show.addEventListener("click", function () { boardOpen = true; loadBoard(show); });
        body.appendChild(add(el("div", "row-actions"), show));
        return;
      }
      if (board === null) { body.appendChild(say(el("p", "empty"), "acct.loading", "Loading…")); return; }
      if (!board.length) { body.appendChild(say(el("p", "empty"), "manage.leaderboardEmpty", "No players yet.")); return; }
      var wrap = el("div", "table-wrap");
      var table = el("table", "board");
      var head = el("tr");
      var cols = [["manage.colRank", "#"], ["manage.colPlayer", "Player"], ["manage.colRating", "Rating"], ["manage.colWon", "Won"], ["manage.colLost", "Lost"], ["manage.colWinRate", "Win rate"]];
      if (own) cols.push(["manage.colAllClubs", "All Clubs"]);
      cols.forEach(function (h, i) {
        var th = say(el("th"), h[0], h[1]);
        th.scope = "col";
        if (i !== 1) th.className = "num";
        head.appendChild(th);
      });
      table.appendChild(add(el("thead"), head));
      var tb = el("tbody");
      var shown = function (p) { return own ? p.club : p; }; // (the rating in the Rating column, and whether it's settling)
      board.forEach(function (p, i) {
        var tr = el("tr");
        if (shown(p).provisional === true) tr.className = "provisional";
        var games = Number(p.games) || 0;
        add(tr, el("td", "num", String(i + 1)), add(el("td"), el("bdi", "who", typeof p.name === "string" ? p.name : ""), wasLine(p)),
          el("td", "num", String(Math.round(Number(shown(p).rating) || 0)) + (shown(p).provisional === true ? "*" : "")),
          el("td", "num", String(Number(p.wins) || 0)), el("td", "num", String(Number(p.losses) || 0)),
          el("td", "num", games ? Math.round((Number(p.winRate) || 0) * 100) + "%" : "–"));
        if (own) tr.appendChild(el("td", "num", String(Math.round(Number(p.rating) || 0))));
        tb.appendChild(tr);
      });
      table.appendChild(tb);
      wrap.appendChild(table);
      body.appendChild(wrap);
      if (board.some(function (p) { return shown(p).provisional === true; })) body.appendChild(say(el("p", "hint"), "manage.provisionalNote", "* Still settling: fewer than 20 games."));
    }

    // -- members: roles, removing, the player name each is on the scoreboard --
    function renderMembers(v, c) {
      var b = B.members, body = clear(b.body);
      var list = Array.isArray(v.members) ? v.members : null;
      b.sec.hidden = !list;
      membersNew.hidden = true;
      if (!list) return;
      renderJoinNotices(v, c, body);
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
        // (🔎 who sent what - finding A7)
        if (typeof m.gamesRecorded === "number") {
          sub.appendChild(document.createTextNode(" · "));
          sub.appendChild(m.gamesRecorded === 1 ? say(el("span"), "manage.gamesRecordedOne", "1 game recorded")
            : sentence(el("span"), "manage.gamesRecorded", "{{n}} games recorded", { n: m.gamesRecorded }));
        }
        add(li, main, sub);
        if (!c.dead) {
          var row = el("div", "row-actions");
          if (c.members) {
            var link = button("small-btn", "manage.linkPlayer", "Player name…");
            link.addEventListener("click", function () { linkEditor(row, m, name, list); });
            row.appendChild(link);
          }
          // (the member's role, a drop list - 2026-12-08: to or from manager, the owner's; between 🎱 game starter and
          // player, the managers' too)
          var roleChoices = !self && m.role !== "owner" ? (c.managers ? ["manager", "starter", "player"] : c.members && m.role !== "manager" ? ["starter", "player"] : []) : [];
          if (roleChoices.length) {
            var role = el("select", "role-pick");
            sayAttr(role, "aria-label", "manage.roleFor", "{{name}}'s role", { name: name });
            roleChoices.forEach(function (r) {
              var o = el("option");
              o.value = r;
              o.selected = r === m.role;
              say(o, ROLES[r][0], ROLES[r][1]);
              role.appendChild(o);
            });
            role.addEventListener("change", function () {
              var to = role.value;
              var said = to === "manager" ? ["manage.nowManager", "{{name}} is a manager now.", { name: who(name) }]
                : to === "starter" ? ["manage.nowStarter", "{{name}} is a game starter now: they start and score games.", { name: who(name) }]
                : ["manage.nowPlayer", "{{name}} is a player now.", { name: who(name) }];
              // (asked first, with the Club's name - "Make Kim a manager of Le Bar du Coin?" (2026-12-09, the signed-in
              // night test); the list back on the role they have until it's said yes to - and if it's refused)
              role.value = m.role;
              if (to === m.role) return;
              confirmBox(row, {
                words: to === "manager" ? ["manage.roleConfirmManager", "Make {{name}} a manager of {{club}}?", { name: who(name), club: who(v.name) }]
                  : to === "starter" ? ["manage.roleConfirmStarter", "Make {{name}} a 🎱 game starter of {{club}}?", { name: who(name), club: who(v.name) }]
                  : ["manage.roleConfirmPlayer", "Make {{name}} a player of {{club}}?", { name: who(name), club: who(v.name) }],
                yes: ["manage.roleConfirmYes", "Change the role"],
                danger: false,
                onYes: function () { return change(role, "members", "POST", path("spaces", id, "members", m.userId, "role"), { role: to }, said); }
              });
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
    // 🔔 Who came in by the invite code - or asked, the Club's new members needing approval - in the last 7 days, until
    // I mark it seen (2026-12-09, the signed-in night test: "always notify managers in-app when someone joins with the
    // code"): the count beside Members, the list at its top, ✓ Seen. In these pages only - no email.
    function renderJoinNotices(v, c, body) {
      var fresh = c.members && Array.isArray(v.joinNotices) ? v.joinNotices.filter(function (n) { return n && (n.how === "joined" || n.how === "asked"); }) : [];
      if (!fresh.length) return;
      say(membersNew, "manage.newJoinsBadge", "🆕 {{n}}", { n: fresh.length });
      membersNew.hidden = false;
      var box = el("div", "offer");
      box.id = opts.prefix + "-join-notices";
      box.appendChild(say(el("p"), "manage.newJoinsTitle", "🔔 New by the invite code, the last 7 days:"));
      var ul = el("ul", "rows");
      fresh.forEach(function (n) {
        // (the name bold, not a .row-title: these rows aren't the members' own rows below)
        var name = personName(n), li = el("li");
        add(li, add(el("div", "row-main"), add(el("strong"), el("bdi", null, name)), n.how === "asked"
          ? say(el("span", "badge state-pending"), "manage.newJoinAsked", "Asked to join")
          : say(el("span", "badge state-approved"), "manage.newJoinJoined", "Joined with the code")));
        var sub = el("div", "row-sub");
        if (n.name && n.email) add(sub, el("bdi", null, n.email), document.createTextNode(" · "));
        if (typeof n.at === "number") sub.appendChild(el("span", null, moment(n.at)));
        li.appendChild(sub);
        ul.appendChild(li);
      });
      box.appendChild(ul);
      var row = el("div", "row-actions");
      var seen = button("small-btn", "manage.newJoinsSeen", "✓ Seen");
      seen.addEventListener("click", function () {
        change(seen, "members", "POST", path("spaces", id, "joins", "seen"), {}, ["manage.newJoinsSeenDone", "Marked as seen. Anyone who joins next shows here again."]);
      });
      box.appendChild(add(row, seen));
      body.appendChild(box);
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
      var approval = v.joinApproval === true;
      body.appendChild(approval
        ? say(el("p", "help"), "manage.codeHelpApproval", "Anyone with this code can ask to join: you or another manager approve or deny them under “Waiting for an answer”. A new code shuts out a leaked one.")
        : say(el("p", "help"), "manage.codeHelpOpen", "Anyone with this code can join as a player right away. Share it with your players only; a new code shuts out a leaked one."));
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
      // 🚪 "New members by code need approval" (2026-12-09, the signed-in night test: a posted invite code let anyone in) -
      // off by default; on, the code makes a join request the owner or a manager approves or denies
      if (c.dead) return;
      var gate = el("label", "check-line");
      var tick = el("input");
      tick.type = "checkbox";
      tick.id = opts.prefix + "-join-approval";
      tick.checked = approval;
      add(gate, tick, document.createTextNode(" "), say(el("span"), "manage.joinApproval", "New members by code need approval"));
      tick.addEventListener("change", function () {
        var on = tick.checked;
        change(tick, "code", "POST", path("spaces", id, "join-approval"), { on: on }, on
          ? ["manage.joinApprovalOn", "From now on, whoever types the code asks to join and waits for your approval."]
          : ["manage.joinApprovalOff", "Anyone with the code can join right away again."]).then(function (r) { if (!r || !r.ok) tick.checked = !on; });
      });
      body.appendChild(gate);
    }

    // -- invitations by email: send, the ones waiting, take one back --
    function renderInvite(v, c) {
      var b = B.invite, body = clear(b.body);
      b.sec.hidden = !c.members;
      if (!c.members) return;
      // (a manager invitation waits for its Accept - "Invitations for you" -, a player's joins at sign-in: 2026-12-07)
      body.appendChild(c.managers
        ? say(el("p", "help"), "manage.inviteHelpRoles", "We email them a link. A player is in as soon as they sign in with that address; a manager accepts the invitation first.")
        : say(el("p", "help"), "manage.inviteHelpAuto", "We email them a link. They're in as soon as they sign in with that address."));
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
      if (c.members) {
        var set = el("fieldset", "choice");
        set.appendChild(say(el("legend"), "manage.inviteAs", "Invite as"));
        roleFor = opts.prefix + "-invite-role";
        // (🎱 a game starter: a manager may invite one too - a manager, only the owner)
        [["player", "manage.asPlayer", "a player"], ["starter", "manage.asStarter", "a 🎱 game starter"]].concat(c.managers ? [["manager", "manage.asManager", "a manager"]] : []).forEach(function (o, i) {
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
        if (picked && (picked.value === "manager" || picked.value === "starter")) payload.role = picked.value;
        notes("invite", "", null);
        busy(send, true);
        A.api("POST", path("spaces", id, "invites"), payload).then(function (r) {
          busy(send, false);
          if (r.ok) {
            rememberTyped(id, r.data && r.data.invite, email);
            input.value = "";
            // (the same words for every address: whether it has an account, or is in the session already, isn't said)
            return load().then(function () {
              notes("invite", "ok", payload.role === "manager"
                ? ["manage.inviteSavedManager", "Invitation saved for 14 days. We'll email that address; whoever signs in with it can accept it under “Invitations for you”."]
                : ["manage.inviteSavedAuto", "Invitation saved for 14 days. We'll email that address; whoever signs in with it is in the Club."]);
            });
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
      forgetTypedExcept(id, list.filter(function (inv) { return inv && isId(inv.id); }).map(function (inv) { return inv.id; }));
      if (!list.length) { body.appendChild(say(el("p", "empty"), "manage.noInvites", "No invitations waiting.")); return; }
      var typed = typedInvites();
      var ul = el("ul", "rows");
      list.forEach(function (inv) {
        if (!inv || !isId(inv.id)) return;
        var li = el("li");
        var main = el("div", "row-main");
        // (the full address when this device typed it - else the masked hint everyone sees)
        var mine = typed[inv.id] && typed[inv.id].space === id && typeof typed[inv.id].email === "string" ? typed[inv.id].email : "";
        add(main, el("bdi", "row-title", mine || inv.emailHint || ""), roleBadge(inv.role));
        var sub = say(el("div", "row-sub"), "manage.inviteUntil", "until {{date}}", { date: day(inv.expiresAt) });
        add(li, main, sub);
        if (typeof inv.playerName === "string" && inv.playerName) li.appendChild(sentence(el("div", "row-sub"), "manage.inviteAsName", "as {{player}} on the scoreboard", { player: who(inv.playerName) }));
        if (inv.role === "manager" ? c.managers : c.members) {
          var row = el("div", "row-actions");
          var revoke = button("small-btn danger", "manage.revoke", "Take back…");
          revoke.addEventListener("click", function () {
            confirmBox(row, {
              words: ["manage.revokeConfirm", "Take back the invitation for {{hint}}? Its link stops working.", { hint: who(mine || inv.emailHint || "") }],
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

    // -- 🔎 Find a contact, ➕ add them one by one (2026-12-08, the owner: "add a find in my contact players one by
    // one"): a find box over "From your contacts" - a name, an email or a phone, in any letters, accents or not, a
    // phone's digits however it's written - and an ➕ Add on each row that does for that one contact what Add selected
    // does for each (rosterContact, onBoard, inviteContact). The row says how it went and leaves the "to add" ones;
    // the find box keeps its words and the focus for the next one. Kept while the Club is open --
    var contactsFind = { space: null, top: null, box: null, list: null, input: null, count: null, just: Object.create(null), busy: false, refocus: false, apply: null };
    // (text as it's compared: no accents, no case, one space - "Zoë" is "zoe"; the few letters an accent isn't the
    // difference of, too; and what it looks like - 🔤 2026-12-09, the signed-in night test: "Zo" didn't find "Zое", a
    // Cyrillic о and е: its skeleton, js/lib/name-lookalikes.js)
    function findFold(s) {
      return skeletonOf(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        .replace(/ø/g, "o").replace(/ł/g, "l").replace(/đ/g, "d").replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ı/g, "i")
        .replace(/\s+/g, " ").trim();
    }
    // every word typed somewhere in the name, the email or the phone; digits (with a phone's + ( ) - . / and spaces)
    // in the phone's digits, whatever its formatting: "5145550123" finds "+1 (514) 555-0123"
    function findMatch(text, name, email, phone) {
      var q = findFold(text);
      if (!q) return true;
      var hay = [name, email, phone].map(findFold).join("\n");
      if (q.split(" ").every(function (w) { return hay.indexOf(w) !== -1; })) return true;
      var digits = q.replace(/\D/g, "");
      return !!digits && /^[\d\s+().\/-]+$/.test(q) && String(phone || "").replace(/\D/g, "").indexOf(digits) !== -1;
    }
    // the block's three parts: what's above the find box, the find box (never taken out of the page while the Club
    // is open - its words, its focus and a phone's keyboard stay as the list is drawn again), the list; anything else
    // put in the block goes when it's drawn again → { top, find, list } (the find box shown with a list only: findRows)
    function contactsParts() {
      var cf = contactsFind, body = B.contacts.body;
      if (cf.space !== id) {
        cf.space = id;
        cf.box = null;
        cf.just = Object.create(null);
        cf.busy = false;
        cf.refocus = false;
        cf.apply = null;
      }
      if (!cf.top) { cf.top = el("div", "contacts-top"); cf.list = el("div", "contacts-list"); }
      if (!cf.box) {
        var fid = opts.prefix + "-contacts-find";
        var box = el("div", "field contacts-find");
        var lab = say(el("label"), "manage.contactsFind", "🔎 Find");
        lab.htmlFor = fid;
        var input = el("input");
        input.type = "search";
        input.id = fid;
        input.autocomplete = "off";
        input.spellcheck = false;
        input.maxLength = 100;
        input.setAttribute("autocapitalize", "none");
        input.setAttribute("enterkeyhint", "search");
        sayAttr(input, "placeholder", "manage.contactsFindPlaceholder", "Name, email or phone");
        var count = el("p", "hint contacts-find-count");
        count.id = fid + "-count";
        count.setAttribute("aria-live", "polite");
        input.setAttribute("aria-describedby", count.id);
        // (Enter only finds: it never sends the ticked contacts)
        input.addEventListener("keydown", function (ev) { if (ev.key === "Enter") ev.preventDefault(); });
        // (and its ✕, or Escape: emptied - "search" where the browser says it that way)
        input.addEventListener("input", function () { if (cf.apply) cf.apply(); });
        input.addEventListener("search", function () { if (cf.apply) cf.apply(); });
        add(box, lab, input, count);
        cf.box = box;
        cf.input = input;
        cf.count = count;
      }
      Array.prototype.slice.call(body.childNodes).forEach(function (n) { if (n !== cf.top && n !== cf.box && n !== cf.list) body.removeChild(n); });
      if (cf.top.parentNode !== body) body.insertBefore(cf.top, body.firstChild);
      if (cf.box.parentNode !== body) body.insertBefore(cf.box, cf.top.nextSibling);
      if (cf.list.parentNode !== body) body.appendChild(cf.list);
      cf.apply = null;
      clear(cf.list);
      return { top: clear(cf.top), find: cf.box, list: cf.list };
    }
    // the rows the find box shows; how many (or none), under it
    function findRows(rows, after) {
      var cf = contactsFind;
      cf.box.hidden = false;
      cf.apply = function () {
        var q = cf.input.value, n = 0;
        rows.forEach(function (r) {
          var on = findMatch(q, r.contact.contactName, r.contact.email, r.contact.phone);
          r.li.hidden = !on;
          if (on) n++;
        });
        if (!findFold(q)) { cf.count.__mt = null; cf.count.textContent = ""; }
        else if (n) say(cf.count, "manage.contactsFindCount", "{{shown}} of {{count}} shown", { shown: n, count: rows.length });
        else sentence(cf.count, "manage.contactsFindNone", "No contact matches “{{text}}”.", { text: who(q.trim()) });
        if (after) after();
      };
      cf.apply();
      // (a contact just added from its row: the focus back in the find box, for the next one - a tap on ➕ Add left it
      // there already)
      if (cf.refocus) {
        cf.refocus = false;
        cf.input.focus({ preventScroll: true });
        var r = cf.input.getBoundingClientRect();
        if (r.bottom < 0 || r.top > (window.innerHeight || 0)) cf.input.scrollIntoView({ block: "center" });
      }
    }
    // how a contact added from its row went, on the row: { kind, words, done } - done: it's out of the "to add" ones
    function contactSaid(said) { return sentence(el("p", "contact-result " + said.kind), said.words); }
    // the email invitation for a contact, as a player under their contact name (Add selected, and a row's ➕ Add)
    function inviteContact(x) {
      return A.api("POST", path("spaces", id, "invites"), { email: x.email, playerName: x.contactName }).then(function (r) {
        if (r && r.ok) rememberTyped(id, r.data && r.data.invite, String(x.email || "").trim().toLowerCase());
        return r;
      });
    }
    // ➕ one contact, from its row: what Add selected does for each - onto the roster (rosterContact), onto the
    // scoreboard's list (onBoard), the email invitation when they have an email (inviteContact) - then the list
    // read again and drawn with how it went on that row (and in the block's line, for a screen reader)
    function addOneContact(x, btn) {
      var cf = contactsFind;
      if (cf.busy) return;
      notes("contacts", "", null);
      clear(addForm.picker);
      addForm.queue = [];
      addForm.typed = false;
      delete cf.just[x.contactName];
      cf.busy = true;
      Array.prototype.forEach.call(cf.list.querySelectorAll("button"), function (n) { n.disabled = true; });
      busy(btn, true);
      (x.toList ? rosterContact(x) : Promise.resolve({})).then(function (res) {
        return onBoard(res.added ? [res.added] : []).then(function (onList) {
          return (x.toInvite && !res.stop ? inviteContact(x) : Promise.resolve(null)).then(function (ir) {
            var no = res.stop || (ir && !ir.ok ? ir : null);
            if ((no && signedOut(no)) || (!onList.ok && onList.r && signedOut(onList.r))) return toSignIn();
            var said, why;
            if (res.stop) said = { kind: "error", words: words(res.stop.error), done: false };
            else if (!onList.ok) {
              // (on the roster, the scoreboard's list not changed: rosterFailed's words, on the row too)
              rosterFailed(onList);
              var m = B.contacts.status.__mt;
              said = { kind: "error", words: m ? [m[0], m[1], m[2]] : ["manage.errRosterBusy", "On the roster - but the scoreboard was saving at the same moment. On the scoreboard, use 🏛 Import Players from your Clubs."], done: true };
            } else if (ir && !ir.ok) {
              why = words(ir.error);
              said = { kind: "error", words: res.added ? ["manage.contactRowNotInvited", "✓ On the roster - not invited: {{reason}}", { reason: T(why[0], why[1], why[2]) }] : why, done: false };
            } else if (res.decide) said = { kind: "info", words: ["manage.contactRowDecide", "May already play in your Clubs: say who they are above."], done: false };
            // (on the roster without the number or email it had - one the server couldn't read: said on the row)
            else if (res.added && res.dropped) said = { kind: "error", words: ["manage.contactRowDropped", "✓ On the roster - without its phone number or email (it didn't read as one). Fix it in the player's details."], done: true };
            else if (res.added) said = { kind: "ok", words: ir ? ["manage.contactRowAddedInvited", "✓ On the roster, invited by email"] : ["manage.contactRowAdded", "✓ On the roster"], done: true };
            else if (ir) said = { kind: "ok", words: ["manage.contactRowInvited", "✓ Invited by email"], done: true };
            else said = { kind: "ok", words: ["manage.contactRowAlready", "✓ Already on this roster"], done: true };
            cf.just[x.contactName] = said;
            return Promise.all([load(), loadPlayers()]).then(function () {
              cf.busy = false;
              cf.refocus = !res.decide;
              renderContacts(view, caps(view));
              if (!onList.ok) rosterFailed(onList);
              else notes("contacts", said.kind, ["manage.contactRowSaid", "{{name}}: {{result}}", { name: who(x.contactName), result: T(said.words[0], said.words[1], plain(said.words[2])) }]);
              if (res.decide) { addForm.queue = [res.decide]; decideNext(); }
            });
          });
        });
      });
    }

    // -- ➕ Add players (2026-12-07, the owner: "the manager should be able to add directly players from the contact
    // list to the session"; then: "As a club manager i need to be able to add players to the club, either from the
    // contact list, even if they don't have email or phone number, or just type their name in the add player"; and
    // "i need to be able to add players to a club without having their email or phone numbers"): a name typed
    // (addPlayerForm), or the Club's contacts ticked - its managers-only contacts document (name → { email, phone, … },
    // written by its managers' apps - checked one by one, drawn as text). Each goes on the Club's roster - one player
    // across Clubs: the same email and phone, that player; someone who may already play in the manager's Clubs, asked
    // about one at a time; else a new player - and on its scoreboard's list. A contact with an email who isn't a
    // member or invited yet also gets the email invitation, as a player under their contact name - in as soon as
    // they sign in --
    function renderContacts(v, c) {
      // (🔎 the block drawn in its parts: the find box left where it is - contactsParts)
      var b = B.contacts, parts = contactsParts(), body = parts.top, cf = contactsFind;
      b.sec.hidden = !c.members || c.dead;
      if (b.sec.hidden) return;
      body.appendChild(say(el("p", "help"), "manage.addPlayersHelp", "A name is enough - no email or phone number needed. Each player goes on this Club's roster and on its scoreboard."));
      body.appendChild(addPlayerForm());

      // the Club's contacts
      body.appendChild(say(el("h4", "sub"), "manage.contactsSub", "From your contacts"));
      body.appendChild(say(el("p", "help"), "manage.contactsHelp2", "This Club's contacts who aren't on its roster yet - with or without an email or a phone number. A contact with an email is also invited: they're a member as soon as they sign in with that address."));
      if (!contactsOpen) {
        parts.find.hidden = true;
        var show = button("small-btn", "manage.contactsShow", "Show the contacts");
        show.addEventListener("click", function () {
          busy(show, true);
          Promise.all([loadContacts(), players === null ? loadPlayers() : null]).then(function (got) {
            busy(show, false);
            if (!got[0]) { notes("contacts", "error", ["manage.contactsCantRead", "Couldn't read this Club's contacts. Please try again."]); return; }
            contactsOpen = true;
            // (🔎 the contacts read again: an empty find box, no row's result kept)
            contactsFind.space = null;
            renderContacts(view, caps(view));
          });
        });
        body.appendChild(add(el("div", "row-actions"), show));
        return;
      }
      if (players === null) { parts.find.hidden = true; body.appendChild(say(el("p", "empty"), "acct.loading", "Loading…")); return; }
      // (who's a member already, or invited: by their address, or the name they're linked to or invited as; who's on
      // the roster - or was, and can be put back: by name)
      var inEmails = Object.create(null), inNames = Object.create(null), onRoster = Object.create(null);
      (Array.isArray(v.members) ? v.members : []).forEach(function (m) {
        if (m && typeof m.email === "string") inEmails[m.email.toLowerCase()] = true;
        if (m && typeof m.playerName === "string") inNames[norm(m.playerName).toLowerCase()] = true;
      });
      (Array.isArray(v.invites) ? v.invites : []).forEach(function (i) {
        if (i && typeof i.playerName === "string") inNames[norm(i.playerName).toLowerCase()] = true;
      });
      players.forEach(function (p) { onRoster[nameKey(p.name)] = true; });
      // what's left to do for each: put on the roster, invite by email, or both
      // (🔎 one added from its row: still drawn, with how it went - out of the "to add" ones; a row's result that
      // didn't put them on: drawn while they're still to add)
      var list = (contacts || []).map(function (x) {
        var name = playerNameOf(x.name);
        return { name: name, email: x.email, phone: x.phone, contactName: x.name,
          listed: !!onRoster[nameKey(name)], toList: !onRoster[nameKey(name)] && chars(name) <= PLAYER_NAME_MAX,
          toInvite: !!x.email && !inEmails[x.email.toLowerCase()] && !inNames[x.name.toLowerCase()] };
      }).filter(function (x) {
        var said = cf.just[x.contactName] || null;
        x.done = !!(said && said.done);
        x.said = said;
        return x.done || x.toList || x.toInvite;
      });
      var todo = list.filter(function (x) { return !x.done; });
      // (a contact's words: the name, the email - else the phone, else "name only")
      var drawContact = function (x, li) {
        var wordsOf = add(el("span", "contact-words"), el("bdi", "who", x.contactName));
        if (x.email) wordsOf.appendChild(el("bdi", "muted contact-email", x.email));
        else if (x.phone) wordsOf.appendChild(el("bdi", "muted contact-phone", x.phone));
        else wordsOf.appendChild(say(el("span", "muted contact-none"), "manage.contactNameOnly", "name only"));
        if (x.listed && !x.done) wordsOf.appendChild(say(el("span", "muted contact-onlist"), "manage.contactOnList", "on the roster - to invite"));
        if (x.done) { li.className = "contact-done"; add(li, wordsOf, contactSaid(x.said)); }
        return wordsOf;
      };
      if (!todo.length) {
        if (list.length) {
          var doneUl = el("ul", "contact-list"), doneRows = [];
          list.forEach(function (x) { var li = el("li"); drawContact(x, li); doneRows.push({ li: li, contact: x }); doneUl.appendChild(li); });
          body = parts.list;
          body.appendChild(doneUl);
          findRows(doneRows, null);
        } else parts.find.hidden = true;
        body.appendChild(say(el("p", "empty"), "manage.contactsNone2", "No contacts left to add."));
        return;
      }
      body = parts.list;
      var f = el("form", "contacts-form");
      f.method = "post";
      f.noValidate = true;
      var allId = opts.prefix + "-contacts-all";
      var allLabel = el("label", "check-line select-all"), all = el("input");
      all.type = "checkbox";
      all.id = allId;
      add(allLabel, all, say(el("span"), "manage.contactsSelectAll", "Select all"));
      f.appendChild(allLabel);
      var ul = el("ul", "contact-list"), boxes = [], rows = [];
      list.forEach(function (x, i) {
        var li = el("li");
        rows.push({ li: li, contact: x });
        ul.appendChild(li);
        if (x.done) return drawContact(x, li);
        var lab = el("label", "check-line"), box = el("input");
        box.type = "checkbox";
        box.id = opts.prefix + "-contact-" + i;
        boxes.push({ box: box, contact: x, li: li });
        add(lab, box, drawContact(x, li));
        // ➕ just this one (the find box keeps the focus when it has it: a tap here doesn't take it)
        var one = button("small-btn contact-add", "manage.contactAddOne", "➕ Add");
        sayAttr(one, "aria-label", "manage.contactAddOneAria", "Add {{name}}", { name: who(x.contactName) });
        one.disabled = cf.busy;
        one.addEventListener("mousedown", function (ev) { if (document.activeElement === cf.input) ev.preventDefault(); });
        one.addEventListener("click", function () { if (!go.disabled) addOneContact(x, one); });
        add(li, lab, one, x.said ? contactSaid(x.said) : null);
      });
      f.appendChild(ul);
      // (Select all: the rows the find box shows - those it hides left unticked)
      var syncAll = function () {
        var shown = boxes.filter(function (o) { return !o.li.hidden; });
        all.checked = shown.length > 0 && shown.every(function (o) { return o.box.checked; });
      };
      all.addEventListener("change", function () { boxes.forEach(function (o) { o.box.checked = all.checked && !o.li.hidden; }); });
      boxes.forEach(function (o) { o.box.addEventListener("change", syncAll); });
      findRows(rows, syncAll);
      var go = say(el("button", "small-btn go"), "manage.contactsAdd", "Add selected");
      go.type = "submit";
      f.appendChild(add(el("div", "row-actions"), go));
      go.disabled = cf.busy;
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (go.disabled) return;
        var chosen = boxes.filter(function (o) { return o.box.checked; }).map(function (o) { return o.contact; });
        if (!chosen.length) { notes("contacts", "error", ["manage.contactsNoneChosen", "Tick at least one contact first."]); return; }
        notes("contacts", "", null);
        clear(addForm.picker);
        addForm.queue = [];
        addForm.typed = false;
        busy(go, true);
        // (onto the roster one at a time - the first refusal stops it; those added onto the scoreboard's list in one
        // write; then the invitations one at a time, each like "Invite by email", rate limits and all)
        var added = [], undecided = [], stopped = null, lost = [], toList = chosen.filter(function (x) { return x.toList; });
        toList.reduce(function (p, x) {
          return p.then(function () {
            if (stopped) return;
            return rosterContact(x).then(function (res) {
              if (res.added) added.push(res.added);
              if (res.added && res.dropped) lost.push(res.added);
              else if (res.decide) undecided.push(res.decide);
              else if (res.stop) stopped = res.stop;
            });
          });
        }, Promise.resolve()).then(function () {
          return onBoard(added);
        }).then(function (onList) {
          var toInvite = stopped ? [] : chosen.filter(function (x) { return x.toInvite; });
          var done = 0, refused = null;
          return toInvite.reduce(function (p, x) {
            return p.then(function () {
              if (refused) return;
              return inviteContact(x).then(function (ir) {
                if (ir.ok) done++;
                else refused = ir;
              });
            });
          }, Promise.resolve()).then(function () {
            busy(go, false);
            var no = stopped || refused;
            if (no && signedOut(no)) return toSignIn();
            return Promise.all([load(), loadPlayers()]).then(function () {
              renderContacts(view, caps(view));
              var n = added.length, why = no ? words(no.error) : null;
              if (stopped) notes("contacts", "error", ["manage.contactsPartly3", "On the roster: {{n}}. Not added: {{failed}}. {{reason}}", { n: n, failed: toList.length - n - undecided.length, reason: T(why[0], why[1], why[2]) }]);
              else if (refused) notes("contacts", "error", ["manage.contactsPartly2", "On the roster: {{n}}. Invited: {{m}}. Not invited: {{failed}}. {{reason}}", { n: n, m: done, failed: toInvite.length - done, reason: T(why[0], why[1], why[2]) }]);
              else if (!onList.ok) rosterFailed(onList);
              else if (undecided.length) notes("contacts", "info", ["manage.contactsToDecide", "On the roster: {{n}}. Invited by email: {{m}}. {{k}} may already play in your Clubs: say who each one is below.", { n: n, m: done, k: undecided.length }]);
              else notes("contacts", "ok", done
                ? ["manage.contactsAddedBoth", "On the roster: {{n}}. Invited by email: {{m}} - each is a member as soon as they sign in with that address.", { n: n, m: done }]
                : ["manage.contactsListed", "On the roster: {{n}}.", { n: n }]);
              // (added without a phone number or an email they had - one that didn't read as one: said by name)
              if (lost.length) B.contacts.body.appendChild(say(el("p", "hint contacts-lost"), "manage.contactsLost", "Added without the phone number or email on the contact (it didn't read as one): {{names}}. Fix it in the player's details.", { names: lost.join(", ") }));
              addForm.queue = undecided;
              decideNext();
            });
          });
        });
      });
      body.appendChild(f);
    }
    // one contact onto the roster: the same email and phone as a known player, them; nobody like them, a new player;
    // someone who may already play in the manager's Clubs, kept to ask about → { added: name, dropped? } | { decide } |
    // { stop: r } | {}
    function rosterContact(x) {
      var q = { name: x.name };
      if (x.email) q.email = x.email;
      if (x.phone) q.phone = x.phone;
      // (an email or a phone the server's checks don't take - the contacts document is the apps' own: left out, the
      // rest kept - and said: dropped, ["phone"] or ["email"] - 2026-12-08, the owner: "when I try to post all my phone
      // numbers missed a number")
      var dropped = [];
      var without = function (r, body) {
        var fld = r.status === 400 && r.error ? r.error.field : null;
        if ((fld !== "email" && fld !== "phone") || body[fld] === undefined) return null;
        if (dropped.indexOf(fld) === -1) dropped.push(fld);
        var next = {};
        Object.keys(body).forEach(function (k) { if (k !== fld) next[k] = body[k]; });
        return next;
      };
      var ask = function (body) {
        return A.api("POST", path("spaces", id, "players", "candidates"), body).then(function (r) {
          if (!r.ok) { var next = without(r, body); return next ? ask(next) : { stop: r }; }
          var list = (Array.isArray(r.data.candidates) ? r.data.candidates : []).filter(function (c) { return c && isId(c.playerId); });
          var auto = list.filter(function (c) { return c.automatic === true; })[0];
          if (auto && auto.onThisRoster) return {};
          if (!auto && list.some(function (c) { return !c.onThisRoster; })) return { decide: { name: x.name, q: body, list: list } };
          return send(body);
        });
      };
      var send = function (body) {
        return A.api("POST", path("spaces", id, "players"), body).then(function (a) {
          // (⏳ asked - a player of another Club: not on the scoreboard until accepted)
          if (a.ok && a.data.pending === true) return { dropped: dropped.length ? dropped : null };
          if (a.ok) return { added: a.data.player && typeof a.data.player.name === "string" ? a.data.player.name : body.name, dropped: dropped.length ? dropped : null };
          var next = without(a, body);
          if (next) return send(next);
          // (another player here has that name: nothing to add)
          if (a.status === 409 && a.error && a.error.field === "name") return {};
          return { stop: a };
        });
      };
      return ask(q);
    }
    // the scoreboard's list not changed (the player is on the roster all the same)
    function rosterFailed(r) {
      if (r.r && signedOut(r.r)) return toSignIn();
      if (r.why === "full") return notes("contacts", "error", ["manage.errRosterFull", "On the roster - but this Club's scoreboard has no room for more players."]);
      if (r.why === "shape") return notes("contacts", "error", ["manage.errRosterShape", "On the roster - but the scoreboard can't be changed from this page. On the scoreboard, use 🏛 Import Players from your Clubs."]);
      if (r.why === "busy") return notes("contacts", "error", ["manage.errRosterBusy", "On the roster - but the scoreboard was saving at the same moment. On the scoreboard, use 🏛 Import Players from your Clubs."]);
      notes("contacts", "error", r.r && r.r.error ? words(r.r.error) : ["manage.errRosterBusy", "On the roster - but the scoreboard was saving at the same moment. On the scoreboard, use 🏛 Import Players from your Clubs."]);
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

    // -- the Club itself: rename, hand over, delete - and, deleted, restore (a super manager) --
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

      // hand over - an offer that waits for the member's Accept (2026-12-07: nobody is handed a Club they didn't want);
      // a new offer replaces the one waiting; the owner (or a super manager) can cancel it
      body.appendChild(add(el("h3"), say(el("span"), "manage.transferTitle", "Hand it over")));
      var others = (Array.isArray(v.members) ? v.members : []).filter(function (m) { return m && isId(m.userId) && m.role !== "owner"; });
      var waiting = v.handover && typeof v.handover === "object" && isId(v.handover.toUserId) ? v.handover : null;
      if (waiting) {
        var to = others.filter(function (m) { return m.userId === waiting.toUserId; })[0];
        var toName = to ? personName(to) : "";
        var wait = sentence(el("p", "offer-wait"), "manage.handoverWaiting", "Offered to {{name}}: waiting for them to accept, until {{date}}.", { name: who(toName), date: day(waiting.expiresAt) });
        wait.id = opts.prefix + "-handover-waiting";
        body.appendChild(wait);
        var wrow = el("div", "row-actions");
        var drop = button("small-btn danger", "manage.handoverCancel", "Cancel the offer…");
        drop.addEventListener("click", function () {
          confirmBox(wrow, {
            words: ["manage.handoverCancelConfirm", "Cancel the offer to {{name}}?", { name: who(toName) }],
            yes: ["manage.handoverCancelYes", "Cancel the offer"],
            onYes: function () { return change(drop, "settings", "POST", path("spaces", id, "transfer", "cancel"), {}, ["manage.handoverCancelled", "Offer cancelled."]); }
          });
        });
        wrow.appendChild(drop);
        body.appendChild(wrow);
      }
      if (!others.length) {
        body.appendChild(say(el("p", "help"), "manage.transferNobody", "Once someone else is a member, you can hand the Club over to them."));
      } else {
        body.appendChild(say(el("p", "help"), c.role === "owner" ? "manage.handoverHelp" : "manage.handoverHelpSite", c.role === "owner" ? "The member you choose gets an offer. Once they accept, they own the Club and you become a manager." : "The member you choose gets an offer. Once they accept, they own the Club and the owner becomes a manager."));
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
            words: c.role === "owner"
              ? ["manage.handoverConfirm", "Offer {{session}} to {{name}}? Once they accept, they own it and you become a manager.", { session: who(v.name), name: who(tname) }]
              : ["manage.handoverConfirmSite", "Offer {{session}} to {{name}}? Once they accept, they own it and the owner becomes a manager.", { session: who(v.name), name: who(tname) }],
            yes: ["manage.handoverYes", "Offer it"],
            onYes: function () {
              notes("settings", "", null);
              return A.api("POST", path("spaces", id, "transfer"), { userId: target.userId }).then(function (r) {
                if (!r.ok) return failed("settings", r);
                return load().then(function () { notes("settings", "ok", ["manage.handoverOffered", "Offered to {{name}}. They'll find it on their Clubs page and have 14 days to accept.", { name: who(tname) }]); });
              });
            }
          });
        });
      }

      // delete
      body.appendChild(add(el("h3"), say(el("span"), "manage.deleteTitle", "Delete it")));
      body.appendChild(say(el("p", "help"), "manage.deleteHelp", "It disappears for everyone at once. A super manager can bring it back within 30 days."));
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
      // (🔎 by kind and by person - the members, by name; finding A7)
      var people = (view && Array.isArray(view.members) ? view.members : []).filter(function (m) { return m && isId(m.userId); })
        .map(function (m) { return [m.userId, personName(m)]; });
      body.appendChild(activityFilters(eventsFilter, people, null, function (f) { eventsFilter = { kind: f.kind, actor: f.actor }; loadEvents(null, false); }));
      if (!events.length) { body.appendChild(say(el("p", "empty"), "manage.noActivity", "Nothing yet.")); return; }
      body.appendChild(eventItems(el("ul", "events"), events));
      if (eventsBefore) {
        var more = button("small-btn", "manage.showMore", "Show more");
        more.addEventListener("click", function () { loadEvents(more, true); });
        body.appendChild(add(el("div", "row-actions"), more));
      }
    }
    function loadEvents(btn, more) {
      var mine = ++eventsTicket;
      busy(btn, true);
      return A.api("GET", opts.eventsPath(id, more ? eventsBefore : null) + activityQuery(eventsFilter)).then(function (r) {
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
      // show: a block to bring into view once it's drawn ("invite": the invite code and Invite by email, its email box
      // focused - the scoreboard's ✉️ Invite a player)
      open: function (spaceIdValue, firstNote, show) {
        closeConfirm();
        id = spaceIdValue;
        view = null;
        events = [];
        eventsBefore = null;
        // (a flag's link - /manage?club=<id>&show=activity&kind=voids&actor=<id> - opens the trail filtered to it)
        eventsFilter = show && typeof show === "object" && show.block === "activity" ? { kind: show.kind || "", actor: show.actor || "" } : { kind: "", actor: "" };
        eventsOpen = !!(show && typeof show === "object" && show.block === "activity");
        contacts = null;
        contactsOpen = false;
        players = null;
        sessions = null;
        sessionsCursor = null;
        openGames = {};
        board = null;
        boardOpen = false;
        addForm = null;
        sessionForm = null;
        voidAsks = null;
        held = null;
        liveTables = null;
        showEmpty = false;
        cleanForm = null;
        tonight = null;
        tonightFor = null;
        tonightWanted = null;
        clubTicket++;
        if (rosterId !== id) { roster = null; rosterId = null; }
        title.textContent = "";
        serialLine.hidden = true;
        clear(facts);
        Object.keys(B).forEach(function (k) { B[k].sec.hidden = true; });
        notes("top", "", null);
        say(top, "acct.loading", "Loading…");
        top.className = "status info";
        return load().then(function (ok) {
          if (!ok) return false;
          notes("top", "", null);
          if (firstNote) notes("top", "ok", firstNote);
          else if (!showBlock(show)) title.focus({ preventScroll: true });
          loadClub();
          return true;
        });
      },
      reload: function () {
        if (!id) return Promise.resolve(false);
        closeConfirm();
        return load().then(function (ok) { if (ok) loadClub(); return ok; });
      },
      note: function (kind, w) { notes("top", kind, w); },
      view: function () { return view; },
      id: function () { return id; }
    };
  }

  // ---- 🛡 a Club on the super managers' lists - manage.html's 🌐 All Clubs › 🏛 Every Club and admin.html's Clubs
  // (2026-12-09, the signed-in night test: cleaning up meant two admin pages with no links between them, and approving
  // a Club was one unconfirmed click - "one home for the super admin"): its ⏳ / 🚫 badge, who changed its ratings last
  // ("Approved by Sam, Dec 9 3:25 AM"), every 🚩 flag with who is behind it - each a link to the Activity filtered to it
  // - and ✓ Looked at it; the ✅ / ⏳ / 🚫 drop list and, for a Club waiting, ✅ Approve - both asked first, with the
  // Club's name and games ("Count Raf Practice Room's 49 games for every rating?") -, and 🗑 Delete… (why, and which of
  // its players go to the 🪦 Graveyard with it). From GET /admin/spaces (accounts/src/club-flags.ts). ----
  var GUARD_MODES = [["counted", "manage.allModeCounted", "✅ Counted for ratings"], ["pending", "manage.allModePending", "⏳ Waiting for approval"], ["excluded", "manage.allModeExcluded", "🚫 Not counted for ratings"]];
  // (the Activity's filters a flag links to - /manage?club=<id>&show=activity&kind=<group>&actor=<userId>)
  var FLAG_GROUPS = ["recorded", "voids", "merges", "renames", "contacts", "roster", "imports"];
  function activityLink(club, group, userId) {
    return A.page("manage") + "?club=" + encodeURIComponent(club) + "&show=activity" + (FLAG_GROUPS.indexOf(group) !== -1 ? "&kind=" + group : "") + (isId(userId) ? "&actor=" + encodeURIComponent(userId) : "");
  }
  function num(n) { return typeof n === "number" && isFinite(n) ? n : 0; }
  // A flag's words: (details, its people as nodes) → [key, english, vars]. A code that isn't here - one another part
  // of the server adds - is said by its code, its count and its people (add its words here).
  var FLAG_WORDS = {
    no_contacts: function (d) { return ["manage.flagNoContactsOf", "🚩 No contact details: {{n}} of {{roster}} players", { n: num(d.count), roster: num(d.roster) }]; },
    burst: function (d, people) {
      var t = num(d.tables), at = moment(d.hourAt);
      return t > 1 ? ["manage.flagBurstTables", "🚩 {{n}} games in one hour on {{tables}} tables: {{rate}} a table ({{date}}), recorded by {{people}}", { n: num(d.count), tables: t, rate: num(d.perTable), date: at, people: people }]
        : ["manage.flagBurstOne", "🚩 {{n}} games in one hour on one table ({{date}}), recorded by {{people}}", { n: num(d.count), date: at, people: people }];
    },
    one_winner: function (d) { return ["manage.flagOneWinnerOf", "🚩 One player won {{n}} of {{games}} games", { n: num(d.count), games: num(d.games) }]; },
    isolated: function (d) { return ["manage.flagIsolatedOf", "🚩 Nobody plays anywhere else: {{n}} players", { n: num(d.count) }]; },
    new_busy: function (d) { return ["manage.flagNewBusyOf", "🚩 New and very busy: {{n}} games since {{date}}", { n: num(d.count), date: day(d.createdAt) }]; },
    backup_merged: function (d, people) {
      return num(d.count) === 1 ? ["manage.flagBackupMergedOne", "🚩 Backup merged: 1 game, by {{people}}", { people: people }]
        : ["manage.flagBackupMerged", "🚩 Backup merged: {{n}} games, by {{people}}", { n: num(d.count), people: people }];
    },
    voids_of_others: function (d, people) { return ["manage.flagVoidsOfOthers", "🚩 {{people}} took back {{n}} games they didn't record", { n: num(d.count), people: people }]; },
    identity_changes: function (d, people) { return ["manage.flagIdentityChanges", "🚩 Player merged / contact changed by {{people}}", { people: people }]; },
    starter_new_names: function (d, people) { return ["manage.flagStarterNames", "🚩 A game starter added more than 5 new names in one night: {{people}}", { people: people }]; },
    // (2026-12-09, A2: Raf's games dated before the Club was made; ⏳ games waiting for the owner - late, bursts, backups)
    backdated: function (d, people) { return ["manage.flagBackdated", "🚩 Games dated before the Club existed: {{n}}, recorded by {{people}}", { n: num(d.count), people: people }]; },
    held_games: function (d, people) {
      return ["manage.flagHeldGames", "⏳ Waiting for the owner: {{n}} (late {{late}}, bursts {{burst}}, backups {{imports}}), sent by {{people}}",
        { n: num(d.count), late: num(d.late), burst: num(d.burst), imports: num(d["import"]), people: people }];
    },
    // (2026-12-09, D4: "🚩 This is wrong" on a player's "Changes to my record")
    player_disputes: function (d, people) {
      return num(d.count) === 1 ? ["manage.flagPlayerDisputesOne", "🚩 {{people}} said a change to their record is wrong", { people: people }]
        : ["manage.flagPlayerDisputes", "🚩 {{people}} said {{n}} changes to their record are wrong", { n: num(d.count), people: people }];
    },
    // (🔤 2026-12-09, A8: "Zое" tried next to "Zoe" - look-alike player names, and words mixing alphabets, refused)
    lookalike_names: function (d, people) {
      return num(d.count) === 1 ? ["manage.flagLookalikeNamesOne", "🚩 A look-alike player name was tried: {{people}}", { people: people }]
        : ["manage.flagLookalikeNames", "🚩 Look-alike player names tried {{n}} times (look-alikes {{lookalike}}, mixed alphabets {{mixed}}): {{people}}", { n: num(d.count), lookalike: num(d.lookalike), mixed: num(d.mixed), people: people }];
    }
  };
  // (a flag without details - before the server sent any: its short words, as on the first 🚩 list)
  var FLAG_PLAIN = {
    no_contacts: ["manage.flagNoContacts", "🚩 No contact details"],
    burst: ["manage.flagBurst", "🚩 Many games in one hour"],
    one_winner: ["manage.flagOneWinner", "🚩 One player wins almost everything"],
    isolated: ["manage.flagIsolated", "🚩 Nobody plays anywhere else"],
    new_busy: ["manage.flagNewBusy", "🚩 New and very busy"]
  };
  // "Show the 🚩 flags already looked at" (one switch for the page)
  var showReviewed = false;
  function flagToggle(list) {
    var label = el("label", "check-line all-reviewed"), box = el("input");
    box.type = "checkbox";
    box.checked = showReviewed;
    box.addEventListener("change", function () {
      showReviewed = box.checked;
      Array.prototype.forEach.call(list.querySelectorAll(".flag-reviewed"), function (n) { n.hidden = !showReviewed; });
    });
    return add(label, box, say(el("span"), "manage.flagShowReviewed", "Show the 🚩 flags already looked at"));
  }
  // a flag's people: each a link to the Activity of what they did ("Raf", "Raf (5), Kim (3)")
  function flagPeople(club, d) {
    var list = (Array.isArray(d.people) ? d.people : []).filter(function (p) { return p && isId(p.userId); });
    if (!list.length) return words_("manage.someone", "Someone");
    var span = el("span", "flag-people");
    list.slice(0, 8).forEach(function (p, i) {
      if (i) span.appendChild(document.createTextNode(", "));
      var a = el("a", "who", typeof p.name === "string" && p.name ? p.name : "?");
      a.dir = "auto";
      a.href = activityLink(club, typeof p.group === "string" ? p.group : d.group, p.userId);
      span.appendChild(a);
      if (list.length > 1 && typeof p.count === "number") span.appendChild(document.createTextNode(" (" + p.count + ")"));
    });
    return nodes_(span);
  }
  // A popup over the page: its lines ([key, english, vars] each), then its buttons - { words: [key, english], cls, run }.
  // Any button closes it, Escape too; run comes after.
  function popup(lines, buttons) {
    var d = el("dialog", "mg-popup");
    lines.forEach(function (w, i) { d.appendChild(sentence(el("p", i ? "mg-popup-line" : "mg-popup-title"), w[0], w[1], w[2])); });
    var row = el("div", "row-actions");
    var close = function () {
      try { if (d.open && typeof d.close === "function") d.close(); } catch (e) {}
      if (d.parentNode) d.parentNode.removeChild(d);
    };
    buttons.forEach(function (b) {
      var x = button(b.cls || "small-btn", b.words[0], b.words[1]);
      x.addEventListener("click", function () { close(); if (b.run) b.run(); });
      row.appendChild(x);
    });
    d.appendChild(row);
    d.addEventListener("close", function () { if (d.parentNode) d.parentNode.removeChild(d); });
    document.body.appendChild(d);
    try { d.showModal(); } catch (e) { d.setAttribute("open", ""); }
    return d;
  }
  // After a 🚩 flag is hidden or shown again on a Club that isn't counted (2026-12-16, the owner: "many clubs had a flag,
  // when I changed the flag, it was not clear that the club will be counted for ratings, maybe a popup telling this club
  // is not officially counted for rating would clarify"): the popup says so, and why - a flag looked at changes nothing
  // of that - with the way to count it right there.
  function ratingsReminder(sp, id, o) {
    // (how the Club stands now, asked of the server: the row may have been drawn before someone changed it)
    A.api("GET", path("admin", "spaces", id)).then(function (r) {
      var now = r.ok && r.data.space && typeof r.data.space.ratingsMode === "string" ? r.data.space.ratingsMode : sp.ratingsMode;
      ratingsReminderFor(sp, id, o, now);
    }, function () { ratingsReminderFor(sp, id, o, sp.ratingsMode); });
  }
  function ratingsReminderFor(sp, id, o, mode) {
    if (mode !== "pending" && mode !== "excluded") return;
    popup([
      ["manage.notCountedTitle", "{{club}} is not officially counted for ratings.", { club: who(sp.name) }],
      mode === "pending" ? ["manage.notCountedPending", "⏳ It is waiting for approval: its games don't change anyone's rating yet."]
        : ["manage.notCountedExcluded", "🚫 It is left out of the ratings: its games don't change anyone's rating."],
      ["manage.notCountedFlags", "Hiding or showing a 🚩 flag doesn't change that."]
    ], [
      { words: ["manage.notCountedCount", "✅ Count its games for ratings"], cls: "small-btn go", run: function () {
        A.api("POST", path("admin", "spaces", id, "ratings"), { mode: "counted" }).then(function (r) {
          if (r.ok) return Promise.resolve(o.reload()).then(function () { note(o.status, "ok", ["manage.allNowCounted", "✅ {{club}}'s games count for ratings now - every rating worked out again.", { club: who(sp.name) }]); });
          if (signedOut(r)) return toSignIn();
          note(o.status, "error", words(r.error));
        });
      } },
      { words: ["manage.notCountedLeave", "Leave it as it is"] }
    ]);
  }
  function flagLine(sp, id, code, d, reviewed, o) {
    var li = el("li", "all-flag-line" + (reviewed ? " flag-reviewed" : ""));
    if (reviewed) li.hidden = !showReviewed;
    var has = Object.prototype.hasOwnProperty, w;
    d = d && typeof d === "object" ? d : null;
    if (d && has.call(FLAG_WORDS, code)) w = FLAG_WORDS[code](d, flagPeople(id, d));
    else if (!d && has.call(FLAG_PLAIN, code)) w = FLAG_PLAIN[code];
    else if (d && Array.isArray(d.people) && d.people.length) w = ["manage.flagUnknownPeople", "🚩 {{code}}: {{n}}, {{people}}", { code: code, n: num(d.count), people: flagPeople(id, d) }];
    else w = ["manage.flagUnknown", "🚩 {{code}}: {{n}}", { code: code, n: d ? num(d.count) : 1 }];
    li.appendChild(sentence(el("span", "all-flag-words"), w));
    var tools = el("span", "row-actions all-flag-tools");
    var people = d && Array.isArray(d.people) ? d.people.filter(function (p) { return p && isId(p.userId); }) : [];
    var see = say(el("a", "flag-see"), "manage.flagActivity", "🔎 See it in Activity");
    see.href = activityLink(id, d ? d.group : null, people.length === 1 ? people[0].userId : null);
    tools.appendChild(see);
    var send = function (btn, how, okWords) {
      busy(btn, true);
      return A.api("POST", path("admin", "spaces", id, "flags", code, how), {}).then(function (r) {
        busy(btn, false);
        if (r.ok) return Promise.resolve(o.reload()).then(function () { note(o.status, "ok", okWords); ratingsReminder(sp, id, o); });
        if (signedOut(r)) return toSignIn();
        note(o.status, "error", words(r.error));
        if (r.status === 409) return Promise.resolve(o.reload());
      });
    };
    if (!reviewed) {
      var look = button("small-btn", "manage.flagLooked", "✓ Looked at it");
      look.addEventListener("click", function () { send(look, "review", ["manage.flagHidden", "{{club}}: that 🚩 flag is hidden until something new comes up.", { club: who(sp.name) }]); });
      tools.appendChild(look);
    } else {
      var by = d && d.reviewedBy && typeof d.reviewedBy.name === "string" && d.reviewedBy.name ? who(d.reviewedBy.name) : words_("manage.someone", "Someone");
      tools.appendChild(sentence(el("span", "muted"), "manage.flagLookedBy", "✓ Looked at by {{name}}, {{date}}", { name: by, date: day(d && d.reviewedAt) }));
      var again = button("small-btn", "manage.flagShowAgain", "↺ Show it again");
      again.addEventListener("click", function () { send(again, "reopen", ["manage.flagShown", "{{club}}: that 🚩 flag is shown again.", { club: who(sp.name) }]); });
      tools.appendChild(again);
    }
    li.appendChild(tools);
    return li;
  }
  // o: { status: the list's status line, reload() → Promise (the list read again, keeping its status line) }
  function clubGuard(li, sp, o) {
    var id = sp && spaceId(sp.id);
    if (!id) return null;
    var g = num(sp.gameCount), one = g === 1;
    // ⏳ / 🚫, and who said so last
    var marks = el("div", "row-sub all-marks");
    if (sp.ratingsMode === "pending") marks.appendChild(say(el("span", "badge state-pending"), "manage.allPendingBadge", "⏳ Waiting for approval"));
    if (sp.ratingsMode === "excluded") marks.appendChild(say(el("span", "badge state-denied"), "manage.allExcludedBadge", "🚫 Not counted for ratings"));
    // (2026-12-16, the owner: "it was not clear that the club will be counted for ratings" - said on every Club, not only
    // the ones held back)
    if (sp.ratingsMode !== "pending" && sp.ratingsMode !== "excluded") marks.appendChild(say(el("span", "badge state-approved"), "manage.allCountedBadge", "✅ Counted for ratings"));
    if (marks.firstChild) li.appendChild(marks);
    if (typeof sp.ratingsChangedAt === "number") {
      var to = sp.ratingsChangedTo || sp.ratingsMode, by = sp.ratingsChangedBy && typeof sp.ratingsChangedBy.name === "string" && sp.ratingsChangedBy.name ? who(sp.ratingsChangedBy.name) : words_("manage.someone", "Someone");
      var tw = to === "pending" ? ["manage.trailPending", "⏳ Put on hold by {{name}}, {{date}}"] : to === "excluded" ? ["manage.trailExcluded", "🚫 Left out of the ratings by {{name}}, {{date}}"] : ["manage.trailApproved", "✅ Approved by {{name}}, {{date}}"];
      li.appendChild(sentence(el("p", "row-sub all-trail"), tw[0], tw[1], { name: by, date: moment(sp.ratingsChangedAt) }));
    }
    // 🚩 each flag, then the ones looked at (shown with the switch)
    var details = sp.flagDetails && typeof sp.flagDetails === "object" ? sp.flagDetails : {};
    var codeOk = function (f) { return typeof f === "string" && /^[a-z][a-z_]{0,39}$/.test(f); };
    var flags = (Array.isArray(sp.flags) ? sp.flags : []).filter(codeOk), seen = (Array.isArray(sp.reviewedFlags) ? sp.reviewedFlags : []).filter(codeOk);
    if (flags.length || seen.length) {
      var ul = el("ul", "all-flags");
      var detail = function (f) { return Object.prototype.hasOwnProperty.call(details, f) ? details[f] : null; };
      flags.forEach(function (f) { ul.appendChild(flagLine(sp, id, f, detail(f), false, o)); });
      seen.forEach(function (f) { ul.appendChild(flagLine(sp, id, f, detail(f), true, o)); });
      li.appendChild(ul);
    }
    var row = el("div", "row-actions");
    var current = sp.ratingsMode || "counted";
    // (✅ / ⏳ / 🚫: asked first - "Count Raf Practice Room's 49 games for every rating?" - its games counted again or
    // not at once; the drop list stays where it was until it's said yes to)
    var setMode = function (to, btn) {
      var w = to === "counted" ? [one ? "manage.confirmCountedOne" : "manage.confirmCounted", one ? "Count {{club}}'s 1 game for every rating?" : "Count {{club}}'s {{n}} games for every rating?", "manage.confirmCountedYes", "✅ Count them"]
        : to === "pending" ? [one ? "manage.confirmPendingOne" : "manage.confirmPending", one ? "Put {{club}} on hold? Its 1 game stops counting for ratings until it's approved." : "Put {{club}} on hold? Its {{n}} games stop counting for ratings until it's approved.", "manage.confirmPendingYes", "⏳ Put it on hold"]
        : [one ? "manage.confirmExcludedOne" : "manage.confirmExcluded", one ? "Leave {{club}}'s 1 game out of every rating?" : "Leave {{club}}'s {{n}} games out of every rating?", "manage.confirmExcludedYes", "🚫 Leave them out"];
      confirmBox(row, {
        words: [w[0], w[1], { club: who(sp.name), n: g }],
        yes: [w[2], w[3]],
        danger: to !== "counted",
        onYes: function () {
          busy(btn, true);
          return A.api("POST", path("admin", "spaces", id, "ratings"), { mode: to }).then(function (r) {
            busy(btn, false);
            if (r.ok) {
              return Promise.resolve(o.reload()).then(function () {
                note(o.status, "ok", to === "counted" ? ["manage.allNowCounted", "✅ {{club}}'s games count for ratings now - every rating worked out again.", { club: who(sp.name) }]
                  : to === "pending" ? ["manage.allNowPending", "⏳ {{club}} waits for approval: its games don't count for ratings.", { club: who(sp.name) }]
                  : ["manage.allNowExcluded", "🚫 {{club}}'s games are left out of every rating now.", { club: who(sp.name) }]);
              });
            }
            if (signedOut(r)) return toSignIn();
            note(o.status, "error", words(r.error));
          });
        }
      });
    };
    var mode = el("select", "role-pick");
    sayAttr(mode, "aria-label", "manage.allRatingsFor", "{{club}}: its games and ratings", { club: sp.name });
    GUARD_MODES.forEach(function (m) {
      var opt = el("option");
      opt.value = m[0];
      say(opt, m[1], m[2]);
      mode.appendChild(opt);
    });
    mode.value = current;
    mode.addEventListener("change", function () {
      var to = mode.value;
      mode.value = current;
      if (to !== current) setMode(to, mode);
    });
    row.appendChild(mode);
    // (✅ Approve: a Club waiting - the same as picking ✅, asked the same way)
    if (current === "pending") {
      var approve = button("small-btn go", "manage.approveClub", "✅ Approve");
      approve.addEventListener("click", function () { setMode("counted", approve); });
      row.appendChild(approve);
    }
    var del = button("small-btn danger", "manage.allDelete", "🗑 Delete…");
    del.addEventListener("click", function () { clubDeleteForm(li, row, sp, o); });
    row.appendChild(del);
    li.appendChild(row);
    return row;
  }
  // 🗑 A Club to the 🪦 Graveyard: why, and which of its players go with it - those only in this Club ticked, those who
  // also play elsewhere not (2026-12-09, the owner's choice); its games out of every rating at once
  function clubDeleteForm(li, row, sp, o) {
    if (li.querySelector(".all-delete")) return;
    var id = sp.id, f = el("form", "all-delete");
    f.noValidate = true;
    f.appendChild(sentence(el("h3"), "manage.allDeleteTitle", "🗑 Delete {{club}}", { club: who(sp.name) }));
    f.appendChild(say(el("p", "help"), "manage.allDeleteHelp", "It goes to the 🪦 Graveyard for 30 days - you can restore it - and its games stop counting for ratings at once."));
    var field = el("div", "field"), lab = el("label"), reason = el("input");
    reason.type = "text";
    reason.id = "all-reason-" + id;
    reason.maxLength = 300;
    reason.autocomplete = "off";
    lab.htmlFor = reason.id;
    say(lab, "manage.allReasonLabel", "Why? (kept with it in the Graveyard)");
    add(f, add(field, lab, reason));
    var people = el("div", "all-people");
    people.appendChild(say(el("p", "muted"), "acct.loading", "Loading…"));
    f.appendChild(people);
    var go = say(el("button", "danger-solid"), "manage.allDeleteGo", "🗑 Delete the Club");
    go.type = "submit";
    go.disabled = true;
    var cancel = button("small-btn", "manage.allCancel", "Cancel");
    cancel.addEventListener("click", function () { li.removeChild(f); });
    add(f, add(el("div", "row-actions"), go, cancel));
    li.insertBefore(f, row.nextSibling);
    reason.focus();
    var boxes = [];
    A.api("GET", path("admin", "spaces", id, "players")).then(function (r) {
      clear(people);
      if (!r.ok) { people.appendChild(sentence(el("p", "field-error"), words(r.error))); return; }
      var list = (Array.isArray(r.data.players) ? r.data.players : []).filter(function (p) { return p && isId(p.playerId) && !p.inGraveyard; });
      var only = list.filter(function (p) { return !p.gamesElsewhere && !(p.otherClubs || []).length; });
      var also = list.filter(function (p) { return only.indexOf(p) === -1; });
      var group = function (rows, key, english, ticked) {
        if (!rows.length) return;
        people.appendChild(say(el("h4"), key, english, { n: rows.length }));
        var ul = el("ul", "rows all-people-list");
        rows.forEach(function (p) {
          var item = el("li"), label = el("label", "check-line"), box = el("input");
          box.type = "checkbox";
          box.checked = ticked;
          box.value = p.playerId;
          boxes.push(box);
          var sub = el("span", "row-sub");
          add(sub, say(el("span"), p.gamesHere === 1 ? "manage.allGameHereOne" : "manage.allGamesHere", p.gamesHere === 1 ? "1 game here" : "{{n}} games here", { n: p.gamesHere }));
          if ((p.otherClubs || []).length) add(sub, document.createTextNode(" · "), sentence(el("span"), "manage.allAlsoIn", "also in {{clubs}}", { clubs: who(p.otherClubs.map(function (k) { return k.name; }).join(", ")) }));
          if (p.hasAccount) add(sub, document.createTextNode(" · "), say(el("span"), "manage.allHasAccount", "👤 has an account"));
          if (!p.hasContact && !p.hasAccount) add(sub, document.createTextNode(" · "), say(el("span"), "manage.allNoContact", "no email or phone"));
          add(label, box, el("bdi", "row-title", p.name));
          add(item, label, sub);
          ul.appendChild(item);
        });
        people.appendChild(ul);
      };
      group(only, "manage.allOnlyHere", "Only in this Club ({{n}}) - ticked: to the 🪦 Graveyard with it", true);
      group(also, "manage.allAlsoElsewhere", "Also in other Clubs ({{n}}) - kept unless you tick them", false);
      if (!list.length) people.appendChild(say(el("p", "muted"), "manage.allNoPlayers", "No players on its roster."));
      go.disabled = false;
    });
    f.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var why = reason.value.trim();
      if (!why) { reason.setAttribute("aria-invalid", "true"); reason.focus(); note(o.status, "error", ["manage.allReasonNeeded", "Say why the Club is deleted."]); return; }
      var picked = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
      confirmBox(go.parentNode, {
        words: ["manage.allDeleteConfirm", "Delete {{club}} and send {{n}} of its players to the Graveyard? Its games stop counting for ratings at once.", { club: who(sp.name), n: picked.length }],
        yes: ["manage.allDeleteYes", "Delete it"],
        onYes: function () {
          return A.api("POST", path("admin", "spaces", id, "delete"), { reason: why, deletePlayers: picked }).then(function (r) {
            if (r.ok) {
              var gone = ["manage.allDeleted", "{{club}} is in the 🪦 Graveyard, {{n}} players with it. Every rating is worked out again without its games.", { club: who(sp.name), n: r.data.playersGraveyarded || 0 }];
              return Promise.resolve(o.reload()).then(function () { note(o.status, "ok", gone); });
            }
            if (signedOut(r)) return toSignIn();
            note(o.status, "error", words(r.error));
          });
        }
      });
    });
  }

  window.PMCSpaces = {
    el: el, add: add, clear: clear, button: button, who: who, say: say, sentence: sentence, sayAttr: sayAttr,
    words: words, note: note, busy: busy, day: day, moment: moment, poolDay: poolDay, serial: serial, copyText: copyText,
    roleBadge: roleBadge, stateBadge: stateBadge,
    personName: personName, eventLine: eventLine, eventItems: eventItems, activityFilters: activityFilters, activityQuery: activityQuery,
    confirm: confirmBox, closeConfirm: closeConfirm,
    toSignIn: toSignIn, signedOut: signedOut, spaceId: spaceId, isId: isId, path: path, norm: norm, chars: chars,
    panel: panel, clubGuard: clubGuard, flagToggle: flagToggle, activityLink: activityLink, onLanguage: null
  };
})();
