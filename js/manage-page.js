// js/manage-page.js
// 👥 manage.html: the online sessions ("spaces" - docs/sessions-api.md is the contract, accounts/ the
// backend) of who's signed in. Mine, a new one, joining with a code, my requests and invitations; and
// for one session: its members and roles, the requests to answer, invitations by email, the invite
// code, which account is which player of the roster, its history, leaving, deleting. A site manager
// sees any session the same way (admin.html links here with ?space=<id>).
// - Everything shown that someone typed - a session's name, a person's name, an email - goes in as
//   text (textContent), never as HTML.
// - What may be done is the backend's to say (it checks every request against the database): the
//   buttons here only follow the role the backend gave; a refusal is shown as it comes.
// - Words: CT(key, english) with "acct.*" keys (js/camera-i18n.js), written again once the language
//   file is in (PMCAccount.onLanguage).
(function () {
  "use strict";
  var A = window.PMCAccount;
  var $ = function (id) { return document.getElementById(id); };
  var S = { user: null, siteManager: false, spaces: [], requests: [], invites: [], space: null, events: null, before: undefined };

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
  function show(statusEl, kind, msg) { statusEl.className = "status " + kind; A.say(statusEl, msg); }
  function clear(statusEl) { statusEl.className = "status"; statusEl.textContent = ""; }
  function toLogin() { location.replace(A.page("signin") + "?next=" + encodeURIComponent(location.pathname + location.search)); }
  // the backend; signed out meanwhile: on to the sign-in page (and nothing more happens here)
  function call(method, path, body) {
    return A.api(method, path, body).then(function (r) {
      if (!r.ok && (r.error.error === "not_signed_in" || r.error.error === "email_not_verified")) { toLogin(); return new Promise(function () {}); }
      return r;
    });
  }
  var ROLES = { owner: ["acct.roleOwner", "Owner"], manager: ["acct.roleManager", "Manager"], player: ["acct.rolePlayer", "Player"] };
  function roleWord(role) { var r = ROLES[role]; return r ? t(r[0], r[1]) : t("acct.roleSiteManager", "Site manager"); }
  function when(ms) {
    try { return new Date(ms).toLocaleString(document.documentElement.lang || undefined, { dateStyle: "medium", timeStyle: "short" }); } catch (e) { return new Date(ms).toISOString().slice(0, 16).replace("T", " "); }
  }
  function megabytes(bytes) { return (Math.round((Number(bytes) || 0) / 104857.6) / 10).toFixed(1); }
  function person(u) { return u ? (u.name ? u.name + " (" + u.email + ")" : u.email || "") : ""; }
  function canManage(sp) { return sp.role === "owner" || sp.role === "manager" || sp.siteManager === true; }
  function owns(sp) { return sp.role === "owner" || sp.siteManager === true; }

  // ---- my sessions, requests, invitations ----
  function load() {
    return A.me().then(function (user) {
      if (user === null) { toLogin(); return; }
      if (user.error) { $("loading").hidden = true; show($("status"), "error", A.message(user.error)); return; }
      S.user = user;
      return refresh().then(function () {
        var want = null;
        try { want = new URLSearchParams(location.search).get("space"); } catch (e) {}
        if (want && /^[A-Za-z0-9_-]{10,40}$/.test(want)) return openSpace(want);
      });
    });
  }
  function refresh() {
    return Promise.all([call("GET", "spaces"), call("GET", "spaces/requests"), call("GET", "spaces/invites")]).then(function (r) {
      $("loading").hidden = true;
      // (a backend from before the sessions answers "no such endpoint")
      if (!r[0].ok && r[0].status === 404) { show($("status"), "info", ["acct.mgNotYet", "Online sessions aren't switched on yet on this site."]); return; }
      if (!r[0].ok) { show($("status"), "error", A.message(r[0].error)); return; }
      S.spaces = r[0].data.spaces || [];
      S.siteManager = r[0].data.siteManager === true;
      $("adminLink").hidden = !S.siteManager; // (the site manager's page: admin.html)
      S.requests = r[1].ok ? r[1].data.requests || [] : [];
      S.invites = r[2].ok ? r[2].data.invites || [] : [];
      renderMine();
    });
  }
  function renderMine() {
    $("mine").hidden = false;
    var list = $("spaceList");
    list.textContent = "";
    S.spaces.forEach(function (sp) {
      var li = el("li", "row");
      var main = el("div", "row-main");
      main.appendChild(el("strong", "", sp.name));
      main.appendChild(el("span", "tag", roleWord(sp.role)));
      main.appendChild(el("span", "dim", t("acct.mgMembersCount", "{{n}} members", { n: sp.memberCount })));
      li.appendChild(main);
      var acts = el("div", "row-acts");
      acts.appendChild(button("acct.mgOpen", "Open", function () { openSpace(sp.id); }));
      li.appendChild(acts);
      list.appendChild(li);
    });
    $("noSpaces").hidden = S.spaces.length > 0;

    $("invitesCard").hidden = !S.invites.length;
    var inv = $("inviteList");
    inv.textContent = "";
    S.invites.forEach(function (i) {
      var li = el("li", "row");
      var main = el("div", "row-main");
      main.appendChild(el("strong", "", i.spaceName));
      main.appendChild(el("span", "tag", roleWord(i.role)));
      li.appendChild(main);
      var acts = el("div", "row-acts");
      acts.appendChild(button("acct.mgAccept", "Accept", function (b) {
        b.disabled = true;
        call("POST", "spaces/invites/" + encodeURIComponent(i.id) + "/accept", {}).then(function (r) {
          if (!r.ok) { b.disabled = false; show($("status"), "error", A.message(r.error)); return; }
          show($("status"), "ok", ["acct.mgAccepted", "You're in."]);
          refresh().then(function () { openSpace(r.data.spaceId); });
        });
      }));
      acts.appendChild(button("acct.mgDecline", "Decline", function (b) {
        b.disabled = true;
        call("POST", "spaces/invites/" + encodeURIComponent(i.id) + "/decline", {}).then(function (r) {
          if (!r.ok) { b.disabled = false; show($("status"), "error", A.message(r.error)); return; }
          refresh();
        });
      }));
      li.appendChild(acts);
      inv.appendChild(li);
    });

    var waiting = S.requests.filter(function (q) { return q.status === "pending" || Date.now() - (q.decidedAt || q.createdAt) < 14 * 86400000; });
    $("requestsCard").hidden = !waiting.length;
    var req = $("requestList");
    req.textContent = "";
    waiting.forEach(function (q) {
      var li = el("li", "row");
      var main = el("div", "row-main");
      main.appendChild(el("strong", "", q.spaceName));
      main.appendChild(el("span", "dim", q.kind === "manager" ? t("acct.mgAskedManager", "to be a manager") : t("acct.mgAskedJoin", "to join")));
      var st = { pending: ["acct.mgStPending", "Waiting"], approved: ["acct.mgStApproved", "Approved"], denied: ["acct.mgStDenied", "Refused"], cancelled: ["acct.mgStCancelled", "Cancelled"], superseded: ["acct.mgStSuperseded", "No longer needed"] }[q.status] || [null, q.status];
      main.appendChild(el("span", "tag" + (q.status === "approved" ? " ok" : ""), st[0] ? t(st[0], st[1]) : st[1]));
      li.appendChild(main);
      if (q.status === "pending") {
        var acts = el("div", "row-acts");
        acts.appendChild(button("acct.mgCancel", "Cancel", function (b) {
          b.disabled = true;
          call("POST", "spaces/requests/" + encodeURIComponent(q.id) + "/cancel", {}).then(function () { refresh(); });
        }));
        li.appendChild(acts);
      }
      req.appendChild(li);
    });
  }

  $("newForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("newName").value.replace(/\s+/g, " ").trim();
    if (!name) { show($("status"), "error", ["acct.mgErrName", "Give the session a name."]); $("newName").focus(); return; }
    clear($("status"));
    call("POST", "spaces", { name: name }).then(function (r) {
      if (!r.ok) { show($("status"), "error", A.message(r.error)); return; }
      $("newName").value = "";
      show($("status"), "ok", ["acct.mgCreated", "Created. Open the scoreboard and pick it under 🗄️ Online database to put this device's data in it."]);
      refresh().then(function () { openSpace(r.data.space.id); });
    });
  });
  $("joinForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var code = $("joinCode").value.trim();
    if (!code) { show($("status"), "error", ["acct.mgErrCode", "Type the session's code."]); $("joinCode").focus(); return; }
    clear($("status"));
    var body = { inviteCode: code };
    if ($("joinAsManager").checked) body.as = "manager";
    call("POST", "spaces/join", body).then(function (r) {
      if (!r.ok) {
        show($("status"), "error", r.error.error === "not_found" ? ["acct.mgErrNoCode", "No session has that code. Check it with whoever gave it to you."]
          : r.error.error === "already_member" ? ["acct.mgErrAlready", "You're already in that session."] : A.message(r.error));
        return;
      }
      $("joinCode").value = "";
      show($("status"), "ok", ["acct.mgAsked", "Asked. You'll be in once the session's owner or a manager says yes."]);
      refresh();
    });
  });

  // ---- one session ----
  function openSpace(id) {
    clear($("spaceStatus"));
    return call("GET", "spaces/" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) { $("spaceCard").hidden = true; show($("status"), "error", r.error.error === "not_found" ? ["acct.mgErrGone", "That session isn't there any more, or you're no longer in it."] : A.message(r.error)); return; }
      S.space = r.data.space;
      S.events = null;
      S.before = undefined;
      renderSpace();
      $("spaceCard").scrollIntoView({ block: "start", behavior: "smooth" });
    });
  }
  function reopen(okMsg) {
    var id = S.space.id;
    return call("GET", "spaces/" + encodeURIComponent(id)).then(function (r) {
      if (!r.ok) { $("spaceCard").hidden = true; return refresh(); }
      S.space = r.data.space;
      renderSpace();
      if (okMsg) show($("spaceStatus"), "ok", okMsg);
    });
  }
  // a change to this session: done → the session read again; refused → said
  function act(b, method, path, body, okMsg) {
    if (b) b.disabled = true;
    return call(method, "spaces/" + encodeURIComponent(S.space.id) + path, body).then(function (r) {
      if (b) b.disabled = false;
      if (!r.ok) { show($("spaceStatus"), "error", A.message(r.error)); return false; }
      return reopen(okMsg).then(function () { return true; });
    });
  }
  function renderSpace() {
    var sp = S.space, manage = canManage(sp), own = owns(sp);
    $("spaceCard").hidden = false;
    $("spaceName").textContent = sp.name;
    $("spaceFacts").textContent = [roleWord(sp.role), t("acct.mgMembersCount", "{{n}} members", { n: sp.memberCount }),
      t("acct.mgSize", "{{used}} of {{quota}} MB", { used: megabytes(sp.sizeBytes), quota: megabytes(sp.quotaBytes) })].join(" · ");
    $("useLink").href = A.page("index") === "index" ? "play#online-db" : "index.html#online-db";

    $("renameBlock").hidden = !own;
    $("renameName").value = sp.name;

    $("codeBlock").hidden = !sp.inviteCode;
    $("inviteCode").textContent = sp.inviteCode || "";

    // requests to answer
    var asks = (sp.requests || []).filter(function (q) { return q.status === "pending"; });
    $("askBlock").hidden = !asks.length;
    var askList = $("askList");
    askList.textContent = "";
    asks.forEach(function (q) {
      var li = el("li", "row");
      var main = el("div", "row-main");
      main.appendChild(el("strong", "", person(q.user)));
      main.appendChild(el("span", "dim", q.kind === "manager" ? t("acct.mgWantsManager", "asks to be a manager") : t("acct.mgWantsJoin", "asks to join")));
      li.appendChild(main);
      var acts = el("div", "row-acts");
      if (q.canDecide) {
        acts.appendChild(button("acct.mgApprove", "Yes", function (b) { act(b, "POST", "/requests/" + encodeURIComponent(q.id) + "/approve", {}); }));
        acts.appendChild(button("acct.mgDeny", "No", function (b) { act(b, "POST", "/requests/" + encodeURIComponent(q.id) + "/deny", {}); }));
      } else {
        acts.appendChild(el("span", "dim", t("acct.mgOwnerAnswers", "The owner answers this one.")));
      }
      li.appendChild(acts);
      askList.appendChild(li);
    });

    // members
    $("membersBlock").hidden = !sp.members;
    var members = $("memberList");
    members.textContent = "";
    (sp.members || []).forEach(function (m) {
      var me = S.user && m.userId === S.user.id;
      var li = el("li", "row");
      var main = el("div", "row-main");
      main.appendChild(el("strong", "", m.name || m.email));
      if (m.name) main.appendChild(el("span", "dim", m.email));
      main.appendChild(el("span", "tag", roleWord(m.role) + (me ? " · " + t("acct.mgYou", "you") : "")));
      li.appendChild(main);
      var acts = el("div", "row-acts");
      if (manage) {
        // which player of the scoreboard's roster this account is
        var link = el("input", "mini");
        link.type = "text";
        link.maxLength = 80;
        link.value = m.playerName || "";
        link.placeholder = t("acct.mgPlayerName", "Player's name on the board");
        link.setAttribute("aria-label", link.placeholder);
        acts.appendChild(link);
        acts.appendChild(button("acct.mgSave", "Save", function (b) {
          var name = link.value.replace(/\s+/g, " ").trim();
          act(b, "POST", "/members/" + encodeURIComponent(m.userId) + "/player", { playerName: name || null }, ["acct.mgSaved", "Saved."]);
        }));
      }
      if (!me && m.role !== "owner") {
        if (own) {
          acts.appendChild(m.role === "player"
            ? button("acct.mgMakeManager", "Make manager", function (b) { act(b, "POST", "/members/" + encodeURIComponent(m.userId) + "/role", { role: "manager" }); })
            : button("acct.mgMakePlayer", "Make player", function (b) { act(b, "POST", "/members/" + encodeURIComponent(m.userId) + "/role", { role: "player" }); }));
          acts.appendChild(button("acct.mgMakeOwner", "Make owner", function (b) {
            if (!window.confirm(t("acct.mgConfirmOwner", "Hand this session to {{name}}? You become a manager.", { name: m.name || m.email }))) return;
            act(b, "POST", "/transfer", { userId: m.userId });
          }));
        }
        if (own || (manage && m.role === "player")) {
          acts.appendChild(button("acct.mgRemove", "Remove", function (b) {
            if (!window.confirm(t("acct.mgConfirmRemove", "Remove {{name}} from this session?", { name: m.name || m.email }))) return;
            act(b, "POST", "/members/" + encodeURIComponent(m.userId) + "/remove", {});
          }, "secondary danger"));
        }
      }
      li.appendChild(acts);
      members.appendChild(li);
    });

    // invitations by email
    $("inviteBlock").hidden = !manage;
    $("inviteManagerRow").hidden = !own;
    var sent = $("sentList");
    sent.textContent = "";
    (sp.invites || []).filter(function (i) { return i.status === "pending"; }).forEach(function (i) {
      var li = el("li", "row");
      var main = el("div", "row-main");
      main.appendChild(el("strong", "", i.emailHint));
      main.appendChild(el("span", "tag", roleWord(i.role)));
      main.appendChild(el("span", "dim", t("acct.mgUntil", "until {{date}}", { date: when(i.expiresAt) })));
      li.appendChild(main);
      if (own || i.role === "player") {
        var acts = el("div", "row-acts");
        acts.appendChild(button("acct.mgRevoke", "Take back", function (b) { act(b, "POST", "/invites/" + encodeURIComponent(i.id) + "/revoke", {}); }));
        li.appendChild(acts);
      }
      sent.appendChild(li);
    });

    $("historyBlock").hidden = !manage;
    renderEvents();

    $("askManager").hidden = sp.role !== "player";
    $("leaveBtn").hidden = !(sp.role === "manager" || sp.role === "player");
    $("deleteBtn").hidden = !own;
  }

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
  function eventRow(ev) {
    var li = el("li", "row");
    var main = el("div", "row-main");
    var word = EVENTS[ev.type];
    main.appendChild(el("span", "dim", when(ev.at)));
    main.appendChild(el("strong", "", word ? t(word[0], word[1]) : String(ev.type)));
    var who = person(ev.actor), to = person(ev.target);
    if (who) main.appendChild(el("span", "", who + (ev.viaSiteManager ? " (" + t("acct.roleSiteManager", "Site manager") + ")" : "")));
    if (to && to !== who) main.appendChild(el("span", "dim", "→ " + to));
    li.appendChild(main);
    return li;
  }
  function renderEvents() {
    var list = $("eventList");
    list.textContent = "";
    (S.events || []).forEach(function (ev) { list.appendChild(eventRow(ev)); });
    var more = $("moreEvents");
    more.hidden = S.events !== null && S.before === null;
    A.say(more, S.events === null ? ["acct.mgHistoryShow", "Show the history"] : ["acct.mgHistoryMore", "Earlier"]);
  }
  $("moreEvents").addEventListener("click", function () {
    var b = $("moreEvents");
    b.disabled = true;
    call("GET", "spaces/" + encodeURIComponent(S.space.id) + "/events?limit=30" + (S.before ? "&before=" + encodeURIComponent(S.before) : "")).then(function (r) {
      b.disabled = false;
      if (!r.ok) { show($("spaceStatus"), "error", A.message(r.error)); return; }
      S.events = (S.events || []).concat(r.data.events || []);
      S.before = r.data.before === undefined ? null : r.data.before;
      renderEvents();
    });
  });

  $("renameForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("renameName").value.replace(/\s+/g, " ").trim();
    if (!name || name === S.space.name) return;
    act(null, "POST", "/rename", { name: name }, ["acct.mgSaved", "Saved."]).then(function (ok) { if (ok) refresh(); });
  });
  function copy(text, b) {
    var done = function () { show($("spaceStatus"), "ok", ["acct.mgCopied", "Copied."]); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { window.prompt("", text); });
    else window.prompt("", text);
  }
  $("copyCode").addEventListener("click", function () { copy(S.space.inviteCode); });
  $("copyLink").addEventListener("click", function () {
    copy(location.origin + location.pathname.replace(/[^/]*$/, "") + A.page("manage") + "?join=" + encodeURIComponent(S.space.inviteCode));
  });
  $("newCode").addEventListener("click", function () {
    if (!window.confirm(t("acct.mgConfirmCode", "Make a new code? The old one stops working at once."))) return;
    act($("newCode"), "POST", "/invite-code", {}, ["acct.mgNewCodeDone", "A new code - the old one is shut."]);
  });
  $("inviteForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var email = $("inviteEmail").value.trim();
    if (!email) { $("inviteEmail").focus(); return; }
    var body = { email: email };
    if ($("inviteAsManager").checked && owns(S.space)) body.role = "manager";
    act(null, "POST", "/invites", body, ["acct.mgInvited", "Invited. If that address has an account - now or later - the invitation shows on this page for them."]).then(function (ok) {
      if (ok) { $("inviteEmail").value = ""; $("inviteAsManager").checked = false; }
    });
  });
  $("askManager").addEventListener("click", function () {
    act($("askManager"), "POST", "/request-manager", {}, ["acct.mgAskedManagerDone", "Asked. The owner answers."]).then(function () { refresh(); });
  });
  $("leaveBtn").addEventListener("click", function () {
    if (!window.confirm(t("acct.mgConfirmLeave", "Leave “{{name}}”? You'll need its code or an invitation to come back.", { name: S.space.name }))) return;
    call("POST", "spaces/" + encodeURIComponent(S.space.id) + "/leave", {}).then(function (r) {
      if (!r.ok) { show($("spaceStatus"), "error", A.message(r.error)); return; }
      $("spaceCard").hidden = true;
      S.space = null;
      show($("status"), "ok", ["acct.mgLeft", "You left the session."]);
      refresh();
    });
  });
  $("deleteBtn").addEventListener("click", function () {
    if (!window.confirm(t("acct.mgConfirmDelete", "Delete “{{name}}” for everyone in it? Its players, games and stats online go with it (a site manager can bring it back for 30 days).", { name: S.space.name }))) return;
    call("POST", "spaces/" + encodeURIComponent(S.space.id) + "/delete", {}).then(function (r) {
      if (!r.ok) { show($("spaceStatus"), "error", A.message(r.error)); return; }
      $("spaceCard").hidden = true;
      S.space = null;
      show($("status"), "ok", ["acct.mgDeleted", "The session is deleted."]);
      refresh();
    });
  });

  // (a join link's code, taken out of the address by the page's first script)
  try {
    var code = sessionStorage.getItem("pmcAccount.joinCode");
    if (code) { $("joinCode").value = code; sessionStorage.removeItem("pmcAccount.joinCode"); }
  } catch (e) {}
  A.onLanguage = function () {
    if (S.user) renderMine();
    if (S.space) renderSpace();
  };
  load();
})();
