// js/admin-page.js
// 🛡️ admin.html: the site manager's page over every online session (docs/sessions-api.md, the
// /api/account/admin/* endpoints). Who's a site manager is the backend's to say (its ADMIN_EMAILS, a
// confirmed address): anyone else is refused there, and this page then only says so.
// - The manager requests waiting, answered here (through the session's own endpoints).
// - Every session: search by name or owner's email, the deleted ones, restore; a session's own page
//   (members, roles, removing, deleting...) is manage.html?space=<id>.
// - Every owner and manager; accounts by email with the sessions they're in; the history of all.
// - Names and emails are other people's text: always textContent.
(function () {
  "use strict";
  var A = window.PMCAccount;
  var $ = function (id) { return document.getElementById(id); };
  var S = { spaces: [], spaceCursor: null, managers: [], managerCursor: null, accounts: [], accountCursor: null, events: null, before: undefined, requests: [] };

  function t(key, english, vars) {
    if (window.CT) return window.CT(key, english, vars);
    return String(english).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; });
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function button(key, english, onClick, cls) {
    var b = el("button", cls || "secondary", t(key, english));
    b.type = "button";
    b.addEventListener("click", function () { onClick(b); });
    return b;
  }
  function show(kind, msg) { var s = $("status"); s.className = "status " + kind; A.say(s, msg); s.scrollIntoView({ block: "nearest" }); }
  function toLogin() { location.replace(A.page("signin") + "?next=" + encodeURIComponent(location.pathname)); }
  function call(method, path, body) {
    return A.api(method, path, body).then(function (r) {
      if (!r.ok && (r.error.error === "not_signed_in" || r.error.error === "email_not_verified")) { toLogin(); return new Promise(function () {}); }
      if (!r.ok) show("error", A.message(r.error));
      return r;
    });
  }
  function when(ms) {
    try { return new Date(ms).toLocaleString(document.documentElement.lang || undefined, { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return new Date(ms).toISOString().slice(0, 16).replace("T", " "); }
  }
  function megabytes(bytes) { return (Math.round((Number(bytes) || 0) / 104857.6) / 10).toFixed(1); }
  function person(u) { return u ? (u.name ? u.name + " (" + u.email + ")" : u.email || "") : ""; }
  function spaceLink(space) {
    var a = el("a", "", space.name);
    a.href = A.page("manage") + "?space=" + encodeURIComponent(space.id);
    return a;
  }
  var ROLES = { owner: ["acct.roleOwner", "Owner"], manager: ["acct.roleManager", "Manager"], player: ["acct.rolePlayer", "Player"] };
  function roleWord(role) { var r = ROLES[role]; return r ? t(r[0], r[1]) : String(role || ""); }
  function query(params) {
    var out = [];
    Object.keys(params).forEach(function (k) { if (params[k] !== null && params[k] !== undefined && params[k] !== "") out.push(k + "=" + encodeURIComponent(params[k])); });
    return out.length ? "?" + out.join("&") : "";
  }

  // ---- manager requests ----
  function loadRequests() {
    return call("GET", "admin/requests?limit=100").then(function (r) {
      if (!r.ok) return;
      S.requests = r.data.requests || [];
      renderRequests();
    });
  }
  function renderRequests() {
    var list = $("requestList");
    list.textContent = "";
    $("noRequests").hidden = S.requests.length > 0;
    S.requests.forEach(function (q) {
      var li = el("li", "row");
      var main = el("div", "row-main");
      main.appendChild(el("strong", "", person(q.user)));
      main.appendChild(el("span", "dim", "→"));
      main.appendChild(spaceLink(q.space));
      main.appendChild(el("span", "dim", when(q.createdAt)));
      li.appendChild(main);
      var acts = el("div", "row-acts");
      var answer = function (b, what) {
        b.disabled = true;
        call("POST", "spaces/" + encodeURIComponent(q.space.id) + "/requests/" + encodeURIComponent(q.id) + "/" + what, {}).then(function (r) {
          b.disabled = false;
          if (r.ok) { show("ok", ["acct.mgSaved", "Saved."]); loadRequests(); }
        });
      };
      acts.appendChild(button("acct.mgApprove", "Yes", function (b) { answer(b, "approve"); }));
      acts.appendChild(button("acct.mgDeny", "No", function (b) { answer(b, "deny"); }));
      li.appendChild(acts);
      list.appendChild(li);
    });
  }

  // ---- sessions ----
  function loadSpaces(more) {
    var q = { q: $("spaceQ").value.trim(), deleted: $("spaceDeleted").checked ? "only" : "none", limit: 30, cursor: more ? S.spaceCursor : null };
    return call("GET", "admin/spaces" + query(q)).then(function (r) {
      if (!r.ok) return;
      S.spaces = (more ? S.spaces : []).concat(r.data.spaces || []);
      S.spaceCursor = r.data.cursor || null;
      renderSpaces();
    });
  }
  function renderSpaces() {
    var list = $("spaceList");
    list.textContent = "";
    S.spaces.forEach(function (sp) {
      var li = el("li", "row");
      var main = el("div", "row-main");
      main.appendChild(sp.deletedAt ? el("strong", "", sp.name) : spaceLink(sp));
      main.appendChild(el("span", "dim", sp.owner ? person(sp.owner) : "—"));
      main.appendChild(el("span", "dim", t("acct.mgMembersCount", "{{n}} members", { n: sp.memberCount }) + " · " + megabytes(sp.sizeBytes) + " MB"));
      if (sp.deletedAt) main.appendChild(el("span", "tag", t("acct.adDeletedUntil", "deleted - erased on {{date}}", { date: when(sp.purgeAt) })));
      li.appendChild(main);
      if (sp.deletedAt) {
        var acts = el("div", "row-acts");
        acts.appendChild(button("acct.adRestore", "Restore", function (b) {
          b.disabled = true;
          call("POST", "admin/spaces/" + encodeURIComponent(sp.id) + "/restore", {}).then(function (r) {
            b.disabled = false;
            if (r.ok) { show("ok", ["acct.adRestored", "Restored."]); loadSpaces(false); }
          });
        }));
        li.appendChild(acts);
      }
      list.appendChild(li);
    });
    $("moreSpaces").hidden = !S.spaceCursor;
  }

  // ---- owners and managers ----
  function loadManagers(more) {
    return call("GET", "admin/managers" + query({ q: $("managerQ").value.trim(), limit: 50, cursor: more ? S.managerCursor : null })).then(function (r) {
      if (!r.ok) return;
      S.managers = (more ? S.managers : []).concat(r.data.managers || []);
      S.managerCursor = r.data.cursor || null;
      var list = $("managerList");
      list.textContent = "";
      S.managers.forEach(function (m) {
        var li = el("li", "row");
        var main = el("div", "row-main");
        main.appendChild(el("strong", "", person(m.user)));
        main.appendChild(el("span", "tag", roleWord(m.role)));
        main.appendChild(spaceLink(m.space));
        li.appendChild(main);
        list.appendChild(li);
      });
      $("moreManagers").hidden = !S.managerCursor;
    });
  }

  // ---- accounts ----
  function loadAccounts(more) {
    return call("GET", "admin/accounts" + query({ q: $("accountQ").value.trim(), limit: 30, cursor: more ? S.accountCursor : null })).then(function (r) {
      if (!r.ok) return;
      S.accounts = (more ? S.accounts : []).concat(r.data.accounts || []);
      S.accountCursor = r.data.cursor || null;
      var list = $("accountList");
      list.textContent = "";
      S.accounts.forEach(function (a) {
        var li = el("li", "row");
        var main = el("div", "row-main");
        main.appendChild(el("strong", "", person(a)));
        if (a.siteManager) main.appendChild(el("span", "tag ok", t("acct.roleSiteManager", "Site manager")));
        if (!a.emailVerified) main.appendChild(el("span", "tag", t("acct.notVerified", "Not confirmed yet")));
        if (a.disabled) main.appendChild(el("span", "tag", t("acct.adDisabled", "disabled")));
        main.appendChild(el("span", "dim", t("acct.adAccountFacts", "since {{date}} · owns {{owned}} · in {{in}}", { date: when(a.createdAt), owned: a.ownedSpaces, "in": a.memberships })));
        li.appendChild(main);
        var acts = el("div", "row-acts");
        var box = el("div", "row-more");
        acts.appendChild(button("acct.adTheirSpaces", "Their sessions", function (b) {
          b.disabled = true;
          call("GET", "admin/accounts/" + encodeURIComponent(a.userId)).then(function (r) {
            b.disabled = false;
            if (!r.ok) return;
            box.textContent = "";
            (r.data.spaces || []).forEach(function (sp) {
              var p = el("p", "");
              p.appendChild(sp.deletedAt ? el("span", "dim", sp.name) : spaceLink(sp));
              p.appendChild(el("span", "tag", roleWord(sp.role)));
              box.appendChild(p);
            });
            if (!box.childElementCount) box.appendChild(el("p", "dim", t("acct.adNoSpaces", "In no session.")));
          });
        }));
        li.appendChild(acts);
        li.appendChild(box);
        list.appendChild(li);
      });
      $("moreAccounts").hidden = !S.accountCursor;
    });
  }

  // ---- the history of everything ----
  var EVENTS = {
    space_created: ["acct.ev_space_created", "Session created"], space_renamed: ["acct.ev_space_renamed", "Renamed"],
    space_deleted: ["acct.ev_space_deleted", "Session deleted"], space_restored: ["acct.ev_space_restored", "Session restored"],
    space_purged: ["acct.ev_space_purged", "Session erased"], invite_code_regenerated: ["acct.ev_invite_code_regenerated", "New code"],
    owner_transferred: ["acct.ev_owner_transferred", "New owner"], member_role_changed: ["acct.ev_member_role_changed", "Role changed"],
    member_removed: ["acct.ev_member_removed", "Member removed"], member_left: ["acct.ev_member_left", "Member left"],
    request_created: ["acct.ev_request_created", "Asked"], request_approved: ["acct.ev_request_approved", "Request approved"],
    request_denied: ["acct.ev_request_denied", "Request refused"], request_cancelled: ["acct.ev_request_cancelled", "Request cancelled"],
    invite_created: ["acct.ev_invite_created", "Invitation sent"], invite_revoked: ["acct.ev_invite_revoked", "Invitation taken back"],
    invite_accepted: ["acct.ev_invite_accepted", "Invitation accepted"], invite_declined: ["acct.ev_invite_declined", "Invitation declined"],
    player_linked: ["acct.ev_player_linked", "Player linked"], player_unlinked: ["acct.ev_player_unlinked", "Player unlinked"]
  };
  function loadEvents() {
    var b = $("moreEvents");
    b.disabled = true;
    return call("GET", "admin/events" + query({ limit: 50, before: S.before || null })).then(function (r) {
      b.disabled = false;
      if (!r.ok) return;
      S.events = (S.events || []).concat(r.data.events || []);
      S.before = r.data.before === undefined ? null : r.data.before;
      var list = $("eventList");
      list.textContent = "";
      S.events.forEach(function (ev) {
        var li = el("li", "row");
        var main = el("div", "row-main");
        var word = EVENTS[ev.type];
        main.appendChild(el("span", "dim", when(ev.at)));
        main.appendChild(el("strong", "", word ? t(word[0], word[1]) : String(ev.type)));
        var who = person(ev.actor), to = person(ev.target);
        if (who) main.appendChild(el("span", "", who + (ev.viaSiteManager ? " (" + t("acct.roleSiteManager", "Site manager") + ")" : "")));
        if (to && to !== who) main.appendChild(el("span", "dim", "→ " + to));
        li.appendChild(main);
        list.appendChild(li);
      });
      b.hidden = S.before === null;
      A.say(b, ["acct.mgHistoryMore", "Earlier"]);
    });
  }

  $("spaceSearch").addEventListener("submit", function (e) { e.preventDefault(); loadSpaces(false); });
  $("spaceDeleted").addEventListener("change", function () { loadSpaces(false); });
  $("moreSpaces").addEventListener("click", function () { loadSpaces(true); });
  $("managerSearch").addEventListener("submit", function (e) { e.preventDefault(); loadManagers(false); });
  $("moreManagers").addEventListener("click", function () { loadManagers(true); });
  $("accountSearch").addEventListener("submit", function (e) { e.preventDefault(); loadAccounts(false); });
  $("moreAccounts").addEventListener("click", function () { loadAccounts(true); });
  $("moreEvents").addEventListener("click", loadEvents);

  A.me().then(function (user) {
    if (user === null) { toLogin(); return; }
    $("loading").hidden = true;
    if (user.error) { show("error", A.message(user.error)); return; }
    if (!user.siteManager) { show("info", ["acct.adNotForYou", "This page is for the site's managers."]); return; }
    $("admin").hidden = false;
    loadRequests();
    loadSpaces(false);
    loadManagers(false);
  });
})();
