// 👤 Accounts (2026-12-06, the owner: "a separate accounts system for future paying customers: sign up,
// sign in, password recovery, no payments yet"): what the account pages share - signup.html, signin.html,
// forgot-password.html, reset-password.html, verify-email.html and account.html (no link to them from the
// scoreboard yet: the owner decides).
// - The backend (accounts/, on Cloudflare Workers) answers at /api/account/* on this same site, so its
//   cookie is first-party. Every POST is JSON with credentials "same-origin"; the backend checks the
//   browser's Origin header - so never a "no-referrer" policy on these pages (a POST then says
//   Origin: null); the pages opened from an email's link use "strict-origin" (the Referer just the site).
// - Words: the small pages' own (js/camera-i18n.js - CT(key, english), data-i18n), "acct.*" keys; what a
//   page writes itself goes through say(), written again once the language file is in.
// - Privacy: nothing typed - an email, a password, a link's code - goes into an address this builds, a
//   log, or analytics (js/analytics.js sends ids and words' keys, never values). The code in a link from
//   an email is taken out of the address bar by the page's first inline script and kept for this tab
//   only (sessionStorage) until it's used; the page's Referer policy keeps it out of every Referer.
//   Every form is method="post": Enter pressed before this script is in (a slow line) or without it
//   would otherwise have the browser put the email and password in the address (?email=…&password=…).
// - ?next= (where to go once signed in) is only ever a path on this site - next() refuses anything
//   that could leave it, "/.//evil.example" included (the browser makes that "//evil.example").
// - A confirmed email address is needed to sign in (the owner, 2026-12-06: "require a confirmed email
//   address"): sign-up signs nobody in - it emails a link and the page says "check your email"; sign-in
//   with the right password for an address not confirmed yet answers 403 email_not_verified; the link's
//   page confirms only when its button is pressed (a mail scanner opening the link confirms nothing),
//   and confirming signs nobody in either. resender() sends the link again (no session needed).
//
// window.PMCAccount: {
//   api(method, path, body) → Promise<{ ok, status, data } | { ok: false, status, error: { error, message?, field?, retryAfter? } }>
//     (error "network": no answer; "unavailable": no accounts backend here - an HTML page, a 404/502...)
//   config() → Promise<{ minPasswordLength, turnstileSiteKey, passkeys }> (once), me() → Promise<user|null|error> (user.phone:
//     the person's own number, or null for an account made before sign-up asked for it)
//     (null: not signed in - or a session for an address not confirmed, which the backend refuses)
//   message(error) → [key, english, vars], say(el, key|[...], english, vars)
//   page(name) → "account" or "account.html" (as this page's own address is), linkPages(), next()
//   goSignedIn(flashKey) (on to ?next=, the scoreboard - the account page after a reset), flash(key),
//   takeFlash(), linkToken(kind), dropLinkToken(kind)
//   form(formEl, statusEl) → { field, error, status, clear, busy, values, onSubmit, showError } (check() rules:
//     required, email, minLength, phone)
//   passwordToggles(root), turnstile(container, siteKey, onLoadError) → { token(), reset(), failed() }
//   resender(turnstileBox, onLoadError) → { start(), send(email) → Promise<api answer> } (📧 the link again)
//   passkeys: { supported(), conditional() → Promise<bool>, signIn({ conditional?, signal? }) → Promise<api answer>,
//     add(currentPassword) → Promise<api answer>, signalAccepted(GET passkeys' answer) } (🔑 2026-12-08; a refusal by the
//     browser answers { ok: false, error: { error: "passkey_cancelled" | "passkey_aborted" | "passkey_exists" | ... } })
// }
(function () {
  "use strict";
  var API = "/api/account/";
  var BRAND = "Pool Master Counter";
  var FLASH_KEY = "pmcAccount.flash";
  var cfg = { minPasswordLength: 8, turnstileSiteKey: null, passkeys: false };
  var cfgPromise = null;
  var spoken = []; // elements say() wrote, written again in the user's language once it's in

  // (never shown inside another site's frame - a click or a typed password there could be meant for a
  // page drawn over it: hidden. The site's own pages may frame these.)
  try {
    if (window.top !== window.self && window.top.location.origin !== location.origin) throw new Error("framed");
  } catch (e) {
    document.documentElement.style.display = "none";
  }

  function T(key, english, vars) {
    if (window.CT) return window.CT(key, english, vars);
    return String(english).replace(/\{\{(\w+)\}\}/g, function (m, k) { return vars && vars[k] !== undefined ? vars[k] : m; });
  }

  // 📊 A sign-up, a sign-in, an address confirmed (2026-12-07, the owner: "custom events for ...
  // registrations"): these pages load no analytics - passwords are typed here - so each, once it worked,
  // leaves a note for the next page that has it (js/analytics.js - takePending: the scoreboard, the welcome
  // page), which sends sign_up / login / email_confirmed once and takes the note away. Kept in this
  // browser's storage, not this tab's: the confirmation opens from an email's link in a new tab, and the
  // scoreboard may be in another. The note is only which it was and when - never the address, a name or
  // the account.
  var ANALYTICS_PENDING_KEY = "poolMasterCounter.analyticsPending.v1";
  var ANALYTICS_EVENTS = { signup: "sign_up", login: "login", "passkeys/login/verify": "login", "email/verify": "email_confirmed" };
  function noteForAnalytics(path) {
    var name = ANALYTICS_EVENTS[path];
    if (!name) return;
    try {
      var notes = JSON.parse(localStorage.getItem(ANALYTICS_PENDING_KEY) || "{}");
      if (!notes || typeof notes !== "object" || Array.isArray(notes)) notes = {};
      notes[name] = Date.now();
      localStorage.setItem(ANALYTICS_PENDING_KEY, JSON.stringify(notes));
    } catch (e) {}
  }

  // ---- the backend ----
  function api(method, path, body) {
    var opts = { method: method, credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } };
    if (method !== "GET") {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body || {});
    }
    return fetch(API + path, opts).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }
        if (data !== null && (typeof data !== "object" || Array.isArray(data))) data = null;
        if (res.ok) {
          // (200/201 carry a body; an HTML page instead is a site without the accounts backend)
          if (!data && (res.status === 200 || res.status === 201)) return { ok: false, status: res.status, error: { error: "unavailable" } };
          if (method === "POST") noteForAnalytics(path);
          return { ok: true, status: res.status, data: data || {} };
        }
        var err;
        if (data && typeof data.error === "string") {
          err = { error: data.error };
          if (typeof data.message === "string") err.message = data.message;
          if (typeof data.field === "string") err.field = data.field;
          if (typeof data.retryAfter === "number") err.retryAfter = data.retryAfter;
          // (🔤 2026-12-09: why a name was refused - reason "mixed_scripts" -, and the roster name it looks like - like)
          if (typeof data.reason === "string" && /^[a-z_]{1,40}$/.test(data.reason)) err.reason = data.reason;
          if (typeof data.like === "string") err.like = data.like.slice(0, 80);
        } else if (res.status === 429) err = { error: "rate_limited" };
        else if (res.status === 500) err = { error: "server_error" };
        else err = { error: "unavailable" };
        if (res.status === 429 && err.retryAfter === undefined) {
          var h = res.headers.get("Retry-After");
          if (h && /^\d+$/.test(h)) err.retryAfter = Number(h);
        }
        return { ok: false, status: res.status, error: err };
      });
    }, function () {
      return { ok: false, status: 0, error: { error: "network" } };
    });
  }

  function config() {
    if (!cfgPromise) {
      cfgPromise = api("GET", "config").then(function (r) {
        if (r.ok) {
          var n = Number(r.data.minPasswordLength);
          if (n > 0 && n < 1000) cfg.minPasswordLength = Math.round(n);
          cfg.turnstileSiteKey = typeof r.data.turnstileSiteKey === "string" && r.data.turnstileSiteKey ? r.data.turnstileSiteKey : null;
          cfg.passkeys = r.data.passkeys === true; // (🔑 a backend with the passkey routes)
        } else {
          cfgPromise = null; // (asked again next time)
        }
        cfg.error = r.ok ? null : r.error;
        return cfg;
      });
    }
    return cfgPromise;
  }

  // the signed-in user, null when not signed in - or { error } when the backend couldn't say
  // (a session for an address not confirmed - there shouldn't be one - is refused, 403: not signed in)
  function me() {
    return api("GET", "me").then(function (r) {
      if (r.ok && r.data.user) return r.data.user;
      if (r.status === 401 || (!r.ok && r.error.error === "email_not_verified")) return null;
      return { error: r.ok ? { error: "unavailable" } : r.error };
    });
  }

  // ---- words ----
  var MESSAGES = {
    invalid_input: ["acct.errInvalidInput", "Please check what you typed and try again."],
    weak_password: ["acct.errWeakPassword", "That password is too easy to guess. Use at least {{n}} characters - a few unrelated words work well."],
    turnstile_failed: ["acct.errTurnstile", "The security check didn't go through. Please try again."],
    email_taken: ["acct.errEmailTaken", "There's already an account with this email."],
    invalid_credentials: ["acct.errInvalidCredentials", "That email and password don't match. Check them and try again."],
    email_not_verified: ["acct.errNotVerified", "Confirm your email address first - we sent you a link when you signed up."],
    invalid_token: ["acct.errInvalidToken", "This link has expired or has already been used."],
    network: ["acct.errNetwork", "Couldn't reach Pool Master Counter. Check your connection and try again."],
    unavailable: ["acct.errUnavailable", "Accounts aren't available right now. Please try again later."],
    server_error: ["acct.errServer", "Something went wrong on our side. Please try again in a moment."],
    // (these pages' own, not the backend's: Turnstile not passed yet, or its script didn't load)
    turnstile_wait: ["acct.errTurnstileWait", "Please finish the security check first."],
    turnstile_load: ["acct.errTurnstileLoad", "The security check couldn't load. Check your connection (or a content blocker), then reload the page."],
    // 🔑 passkeys: the backend's (accounts/src/passkeys.ts), then the browser's refusals as passkeys.* below names them
    passkey_failed: ["acct.errPasskeyFailed", "That passkey didn't work. Try again, or sign in with your password."],
    passkey_expired: ["acct.errPasskeyExpired", "That took too long. Please try again."],
    passkey_unknown: ["acct.errPasskeyUnknown", "This passkey isn't on your account any more. Sign in with your password, then delete the passkey from your device."],
    passkey_unavailable: ["acct.errPasskeyUnavailable", "Passkeys don't work on this address of the site. Open it at its usual address."],
    passkey_cancelled: ["acct.passkeyNotUsed", "No passkey was used. Try again, or sign in with your password."],
    passkey_exists: ["acct.errPasskeyExists", "This device already has a passkey for your account."],
    passkey_browser: ["acct.errPasskeyBrowser", "This browser couldn't use a passkey. Sign in with your password."]
  };
  function message(err) {
    var code = err && err.error;
    if (code === "rate_limited") {
      var s = Number(err.retryAfter);
      if (!(s > 60)) return ["acct.errRateLimitedMinute", "Too many tries. Please wait a minute and try again."];
      var m = Math.ceil(s / 60);
      if (m > 90) return ["acct.errRateLimitedLater", "Too many tries. Please try again later."];
      return ["acct.errRateLimitedMinutes", "Too many tries. Please wait {{n}} minutes and try again.", { n: m }];
    }
    var known = MESSAGES[code];
    if (known) return [known[0], known[1], { n: cfg.minPasswordLength }];
    // (a code these pages don't know yet: the backend's own sentence, in English)
    if (err && err.message) return [null, err.message];
    return MESSAGES.server_error;
  }

  // write a sentence into el - again in the user's language once its file is in
  function say(el, key, english, vars) {
    if (Array.isArray(key)) { vars = key[2]; english = key[1]; key = key[0]; }
    el.__acct = [key, english, vars];
    el.textContent = key ? T(key, english, vars) : english;
    if (spoken.indexOf(el) === -1) spoken.push(el);
  }
  function sayAgain() {
    spoken = spoken.filter(function (el) { return el.isConnected; });
    spoken.forEach(function (el) { if (el.__acct) el.textContent = el.__acct[0] ? T(el.__acct[0], el.__acct[1], el.__acct[2]) : el.__acct[1]; });
    Array.prototype.forEach.call(document.querySelectorAll("button.pw-toggle"), function (b) { if (typeof b.__acct === "function") b.__acct(); });
    var h1 = document.querySelector("h1[data-i18n]");
    if (h1) document.title = h1.textContent + " - " + BRAND;
  }
  window.onCameraI18nReady = function () {
    sayAgain();
    if (typeof window.PMCAccount.onLanguage === "function") window.PMCAccount.onLanguage();
  };

  // ---- addresses ----
  // the other account pages as this one is addressed: "account" on poolmastercounter.com (Cloudflare
  // serves /account.html at /account), "account.html" where the files are served as they are
  function page(name) { return name + (/\.html$/.test(location.pathname) ? ".html" : ""); }
  var SELF = /\/(signin|login|signup|forgot-password|reset-password|verify-email)(\.html)?$/;
  // ?next= - only a path on this site (not another site's address, not an account form, not the API)
  function next() {
    var raw = null;
    try { raw = new URLSearchParams(location.search).get("next"); } catch (e) {}
    if (!raw || raw.charAt(0) !== "/" || raw.charAt(1) === "/" || /[\\\u0000-\u001f]/.test(raw)) return null;
    try {
      var u = new URL(raw, location.origin);
      if (u.origin !== location.origin || /^\/api\//.test(u.pathname) || SELF.test(u.pathname)) return null;
      // (the path as the browser tidied it: "/.//evil.example" comes out as "//evil.example", which
      // location.replace() would take for another site - never a path that starts with two slashes)
      var path = u.pathname + u.search + u.hash;
      return /^\/[\/\\]/.test(path) ? null : path;
    } catch (e) { return null; }
  }
  // links to the other pages ([data-page]), carrying ?next= along where they're marked to
  function linkPages(root) {
    var n = next();
    Array.prototype.forEach.call((root || document).querySelectorAll("a[data-page]"), function (a) {
      a.setAttribute("href", page(a.getAttribute("data-page")) + (n && a.hasAttribute("data-keep-next") ? "?next=" + encodeURIComponent(n) : ""));
    });
  }
  // the scoreboard, as this page's own "← Back to the scoreboard" link has it (index.html - "play" on the
  // website, where the public build rewrites the link)
  function scoreboard() {
    var back = document.querySelector('a[data-i18n="acct.backToScoreboard"]');
    return back && back.getAttribute("href") || "index.html";
  }
  // signed in: on to ?next=, else the scoreboard (2026-12-06, the owner: "when I am signed in, bring me to
  // the score board") - after a reset, the account page, with a word there that the new password is saved
  function goSignedIn(flashKey) {
    var n = next();
    if (!n && flashKey) flash(flashKey);
    location.replace(n || (flashKey ? page("account") : scoreboard()));
  }

  // ---- a word for the next page (this tab only) ----
  var FLASHES = {
    "acct.resetFlash": "Your new password is saved, and you're signed in.",
    "acct.signedOutFlash": "You've signed out."
  };
  function flash(key) { try { sessionStorage.setItem(FLASH_KEY, key); } catch (e) {} }
  function takeFlash() {
    var key = null;
    try { key = sessionStorage.getItem(FLASH_KEY); sessionStorage.removeItem(FLASH_KEY); } catch (e) {}
    return key && FLASHES[key] ? [key, FLASHES[key]] : null;
  }

  // ---- the code in a link from an email (reset, verify) ----
  function linkToken(kind) {
    var t = window.PMCAccountLinkToken || null;
    if (!t) { try { t = sessionStorage.getItem("pmcAccount.token." + kind); } catch (e) {} }
    return t || null;
  }
  function dropLinkToken(kind) {
    window.PMCAccountLinkToken = null;
    try { sessionStorage.removeItem("pmcAccount.token." + kind); } catch (e) {}
  }

  // ---- 👁 Show / Hide on a password field ----
  function passwordToggles(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll("button.pw-toggle"), function (btn) {
      var input = document.getElementById(btn.getAttribute("aria-controls"));
      if (!input || btn.__acct) return;
      var label = btn.querySelector("span") || btn;
      var draw = function () {
        var shown = input.type === "text";
        say(label, shown ? "acct.hide" : "acct.show", shown ? "Hide" : "Show");
        btn.setAttribute("aria-label", shown ? T("acct.hidePassword", "Hide password") : T("acct.showPassword", "Show password"));
      };
      btn.__acct = draw;
      btn.addEventListener("click", function () {
        input.type = input.type === "password" ? "text" : "password";
        draw();
      });
      draw();
    });
  }
  function hidePasswords(root) {
    Array.prototype.forEach.call(root.querySelectorAll("button.pw-toggle"), function (btn) {
      var input = document.getElementById(btn.getAttribute("aria-controls"));
      if (input && input.type === "text") { input.type = "password"; if (btn.__acct) btn.__acct(); }
    });
  }

  // a phone number as the backend takes it (accounts/src/validate.ts readPhone): a "+" first if you like, then
  // digits with spaces, dashes, dots or brackets between them - 7 to 15 digits
  function phoneOk(v) {
    var digits = String(v).replace(/[^0-9]/g, "").length;
    return String(v).length <= 40 && /^\+?[0-9 ().-]+$/.test(v) && digits >= 7 && digits <= 15;
  }

  // ---- a form: inline errors under each field, one status line, the button off while it's sent ----
  function form(el, statusEl) {
    var button = el.querySelector("button[type=submit]");
    var busyNow = false, handler = null;
    function field(name) { return el.elements[name] || null; }
    function errorEl(input) { return document.getElementById(input.id + "-error"); }
    function error(name, key, english, vars) {
      var input = typeof name === "string" ? field(name) : name;
      if (!input) return false;
      var box = errorEl(input);
      input.setAttribute("aria-invalid", "true");
      if (box) { say(box, key, english, vars); box.hidden = false; }
      return true;
    }
    function clearField(input) {
      input.removeAttribute("aria-invalid");
      var box = errorEl(input);
      if (box) { box.hidden = true; box.textContent = ""; box.__acct = null; }
    }
    // kind: "error", "ok" or "info"; links: [{ page, key, english, keepNext }]
    function status(kind, key, english, vars, links) {
      if (!statusEl) return;
      if (Array.isArray(key)) { links = english; vars = key[2]; english = key[1]; key = key[0]; }
      statusEl.textContent = "";
      statusEl.className = "status " + kind;
      var text = document.createElement("span");
      say(text, key, english, vars);
      statusEl.appendChild(text);
      (links || []).forEach(function (l) {
        var a = document.createElement("a");
        a.setAttribute("data-page", l.page);
        if (l.keepNext) a.setAttribute("data-keep-next", "");
        say(a, l.key, l.english);
        statusEl.appendChild(document.createTextNode(" "));
        statusEl.appendChild(a);
      });
      linkPages(statusEl);
    }
    function clear() {
      Array.prototype.forEach.call(el.querySelectorAll("[aria-invalid]"), clearField);
      // (the status line stays in the page, empty, so a screen reader hears what comes into it)
      if (statusEl) { statusEl.textContent = ""; statusEl.className = "status"; }
    }
    function busy(on) {
      busyNow = on;
      if (!button) return;
      button.disabled = on;
      el.setAttribute("aria-busy", on ? "true" : "false");
      if (on) {
        if (!button.__label) button.__label = [button.getAttribute("data-i18n"), button.textContent];
        say(button, "acct.pleaseWait", "Please wait…");
      } else if (button.__label) {
        say(button, button.__label[0], button.__label[1]);
      }
    }
    function values() {
      var out = {};
      Array.prototype.forEach.call(el.elements, function (input) {
        if (!input.name || input.disabled || input.type === "submit" || input.type === "button") return;
        out[input.name] = input.type === "password" ? input.value : input.value.trim();
      });
      return out;
    }
    // a backend error: under its field when it has one (its own, or the code's usual one), else the status line
    function showError(err, fieldFor) {
      var name = err.field && field(err.field) ? err.field : fieldFor && fieldFor[err.error];
      if (name && field(name)) { error(name, message(err)); return field(name); }
      status("error", message(err));
      return null;
    }
    // the checks the browser can make before anything is sent: an email, a password long enough
    function check(rules) {
      var first = null;
      rules.forEach(function (r) {
        var input = field(r.name);
        if (!input || input.getAttribute("aria-invalid") === "true") return;
        var v = input.type === "password" ? input.value : input.value.trim(), bad = null;
        if (r.required && !v) bad = r.required;
        else if (r.email && v && (!input.checkValidity() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))) bad = ["acct.errEmailInvalid", "Enter an email address like name@example.com."];
        else if (r.minLength && v && v.length < cfg.minPasswordLength) bad = ["acct.errPasswordShort", "Use at least {{n}} characters.", { n: cfg.minPasswordLength }];
        else if (r.phone && v && !phoneOk(v)) bad = ["acct.errPhoneInvalid", "Enter a phone number with 7 to 15 digits, like +1 555 123 4567."];
        if (bad) { error(input, bad); if (!first) first = input; }
      });
      if (first) first.focus();
      return !first;
    }
    el.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (busyNow || !handler) return;
      clear();
      busy(true);
      // (the handler's answer: the field to go back to, or "leave" - the page is going elsewhere)
      var done = function (focusEl) {
        if (focusEl === "leave") return;
        busy(false);
        if (focusEl && focusEl.focus) focusEl.focus();
        else if (button && document.activeElement === document.body) button.focus();
      };
      // (password fields back to hidden before it goes: a browser keeps a text field's words for autofill)
      hidePasswords(el);
      Promise.resolve().then(handler).then(done, function (e) {
        status("error", MESSAGES.server_error);
        done();
        setTimeout(function () { throw e; }); // (still a page error, for the probes)
      });
    });
    // a field's error goes as it's corrected
    el.addEventListener("input", function (ev) {
      if (ev.target && ev.target.getAttribute && ev.target.getAttribute("aria-invalid") === "true") clearField(ev.target);
    });
    return {
      el: el, field: field, error: error, status: status, clear: clear, busy: busy, values: values, check: check, showError: showError,
      onSubmit: function (fn) { handler = fn; }
    };
  }

  // ---- Cloudflare Turnstile (when the backend gives a site key: sign up, forgot, the link again) ----
  var tsLoading = null;
  function loadTurnstile() {
    if (!tsLoading) {
      tsLoading = new Promise(function (ok, fail) {
        if (window.turnstile && window.turnstile.render) return ok(window.turnstile);
        window.pmcTurnstileReady = function () { ok(window.turnstile); };
        var s = document.createElement("script");
        s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=pmcTurnstileReady";
        s.async = true;
        s.onerror = function () { tsLoading = null; fail(new Error("Turnstile didn't load")); };
        document.head.appendChild(s);
      });
    }
    return tsLoading;
  }
  // (Turnstile's own words: the languages it surely has, else the browser's)
  function tsLanguage() {
    var code = window.PMCCameraI18n && window.PMCCameraI18n.code;
    return { english: "en", french: "fr", spanish: "es" }[code] || "auto";
  }
  function turnstile(container, siteKey, onLoadError) {
    var token = "", id = null, failed = false;
    container.hidden = false;
    loadTurnstile().then(function (ts) {
      id = ts.render(container, {
        sitekey: siteKey, theme: "dark", language: tsLanguage(), "response-field": false,
        callback: function (t) { token = t; },
        "expired-callback": function () { token = ""; },
        "error-callback": function () { token = ""; }
      });
    }, function () {
      failed = true;
      if (onLoadError) onLoadError();
    });
    return {
      token: function () { return token; },
      failed: function () { return failed; },
      // (a token is good once: a new one after each try)
      reset: function () {
        token = "";
        if (id !== null && window.turnstile) { try { window.turnstile.reset(id); } catch (e) {} }
      }
    };
  }

  // ---- 📧 the confirmation link again (sign-up's "check your email", sign-in refused for an address not
  // confirmed, a link that's no good): POST email/resend { email } - no session needed. The backend answers
  // 202 whatever the address (it never says whether there's an account, or whether it's confirmed); a link
  // goes only to an account waiting to be confirmed. Turnstile with it when the backend has a site key: its
  // box drawn in turnstileBox by start() ----
  function resender(turnstileBox, onLoadError) {
    var ts = null;
    function start() {
      return config().then(function (c) {
        if (c.turnstileSiteKey && !ts && turnstileBox) ts = turnstile(turnstileBox, c.turnstileSiteKey, onLoadError);
        return c;
      });
    }
    function send(email) {
      return start().then(function () {
        if (ts && !ts.token()) return { ok: false, status: 0, error: { error: ts.failed() ? "turnstile_load" : "turnstile_wait" } };
        var body = { email: email };
        if (ts) body.turnstileToken = ts.token();
        return api("POST", "email/resend", body).then(function (r) {
          if (ts) ts.reset(); // (a token is good once)
          return r;
        });
      });
    }
    return { start: start, send: send };
  }

  // ---- 🔑 passkeys (2026-12-08, the owner: "yes to passkey"): sign in with Face ID, Touch ID, the device's PIN or a
  // security key - accounts/src/passkeys.ts, docs/passkeys.md. WebAuthn's binary fields travel as base64url both ways;
  // the browser's own JSON helpers (parseCreationOptionsFromJSON, toJSON) aren't in every Safari yet, so it's done
  // here. Nothing about a passkey goes into an address, a log or analytics (a passkey sign-in counts as "login") ----
  function passkeysSupported() {
    return !!(window.isSecureContext && window.PublicKeyCredential && navigator.credentials &&
      typeof navigator.credentials.create === "function" && typeof navigator.credentials.get === "function");
  }
  // the browser can offer a passkey in the email box (autocomplete="username webauthn" + mediation "conditional")
  function passkeyConditional() {
    if (!passkeysSupported() || typeof PublicKeyCredential.isConditionalMediationAvailable !== "function") return Promise.resolve(false);
    return PublicKeyCredential.isConditionalMediationAvailable().then(function (v) { return v === true; }, function () { return false; });
  }
  function fromB64(s) {
    s = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
    var bin = atob(s + "====".slice(0, (4 - s.length % 4) % 4)), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function toB64(buf) {
    var bytes = new Uint8Array(buf), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function withIds(list) {
    return (list || []).map(function (c) { return Object.assign({}, c, { id: fromB64(c.id) }); });
  }
  // the browser's answer as the backend reads it (only what it reads: no extension results)
  function credentialJSON(cred) {
    var r = cred.response, id = toB64(cred.rawId);
    var out = { id: id, rawId: id, type: cred.type, clientExtensionResults: {}, response: { clientDataJSON: toB64(r.clientDataJSON) } };
    if (cred.authenticatorAttachment) out.authenticatorAttachment = cred.authenticatorAttachment;
    if (r.attestationObject) {
      out.response.attestationObject = toB64(r.attestationObject);
      if (typeof r.getTransports === "function") { try { out.response.transports = r.getTransports(); } catch (e) {} }
    } else {
      out.response.authenticatorData = toB64(r.authenticatorData);
      out.response.signature = toB64(r.signature);
      if (r.userHandle && r.userHandle.byteLength) out.response.userHandle = toB64(r.userHandle);
    }
    return out;
  }
  // a refusal by the browser, as these pages say it (NotAllowedError: cancelled, timed out - or no passkey here)
  function passkeyRefusal(e) {
    var name = e && e.name;
    var code = name === "AbortError" ? "passkey_aborted" : name === "NotAllowedError" ? "passkey_cancelled"
      : name === "InvalidStateError" ? "passkey_exists" : name === "SecurityError" ? "passkey_unavailable" : "passkey_browser";
    return { ok: false, status: 0, error: { error: code } };
  }
  // (the browser's passkey list kept to what the site has - Safari 26, Chrome 132 - so a removed one isn't offered again)
  function signal(method, arg) {
    try {
      if (window.PublicKeyCredential && typeof PublicKeyCredential[method] === "function") {
        var p = PublicKeyCredential[method](arg);
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {}
  }
  // 🔑 Sign in with a passkey: a challenge, the browser's passkey sheet - or, { conditional: true }, its offer in the
  // email box while the page waits (signal: to stop that) - then the check, which starts the session as POST login does
  function passkeySignIn(opts) {
    opts = opts || {};
    return api("POST", "passkeys/login/options", {}).then(function (r) {
      if (!r.ok) return r;
      var o = r.data.options || {};
      var req = { publicKey: Object.assign({}, o, { challenge: fromB64(o.challenge), allowCredentials: withIds(o.allowCredentials) }) };
      if (opts.conditional) req.mediation = "conditional";
      if (opts.signal) req.signal = opts.signal;
      return navigator.credentials.get(req).then(function (cred) {
        if (!cred) return passkeyRefusal({ name: "NotAllowedError" });
        var credential = credentialJSON(cred);
        return api("POST", "passkeys/login/verify", { credential: credential }).then(function (v) {
          if (!v.ok && v.error.error === "passkey_unknown") signal("signalUnknownCredential", { rpId: o.rpId, credentialId: credential.id });
          return v;
        });
      }, passkeyRefusal);
    });
  }
  // 🔑 Add a passkey (the account page): the password checked first, the browser's "save a passkey" sheet, the check
  function passkeyAdd(currentPassword) {
    return api("POST", "passkeys/register/options", { currentPassword: currentPassword }).then(function (r) {
      if (!r.ok) return r;
      var o = r.data.options || {};
      var publicKey = Object.assign({}, o, {
        challenge: fromB64(o.challenge),
        user: Object.assign({}, o.user, { id: fromB64(o.user && o.user.id) }),
        excludeCredentials: withIds(o.excludeCredentials)
      });
      return navigator.credentials.create({ publicKey: publicKey }).then(function (cred) {
        if (!cred) return passkeyRefusal({ name: "NotAllowedError" });
        return api("POST", "passkeys/register/verify", { credential: credentialJSON(cred) });
      }, passkeyRefusal);
    });
  }
  // after GET passkeys: these are all of this account's passkeys (the browser may hide or delete the others)
  function passkeySignalAccepted(data) {
    if (!data || !data.rpId || !data.userHandle || !Array.isArray(data.passkeys)) return;
    signal("signalAllAcceptedCredentials", {
      rpId: data.rpId, userId: data.userHandle,
      allAcceptedCredentialIds: data.passkeys.map(function (p) { return p.credentialId; })
    });
  }

  window.PMCAccount = {
    api: api, config: config, me: me, message: message, say: say, T: T,
    page: page, linkPages: linkPages, next: next, goSignedIn: goSignedIn, flash: flash, takeFlash: takeFlash,
    linkToken: linkToken, dropLinkToken: dropLinkToken, passwordToggles: passwordToggles,
    form: form, turnstile: turnstile, resender: resender, onLanguage: null,
    passkeys: { supported: passkeysSupported, conditional: passkeyConditional, signIn: passkeySignIn, add: passkeyAdd, signalAccepted: passkeySignalAccepted }
  };

  // every account page: its links, its Show buttons, its title in the user's language
  function start() { linkPages(); passwordToggles(); sayAgain(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
