// 👤 The account pages (signup, signin, forgot-password, reset-password, verify-email, account - js/account-client.js),
// 2026-12-06, the owner: "a separate accounts system for future paying customers: sign up, sign in, password
// recovery, no payments yet". The backend (accounts/) isn't here: this probe's own server (4910, or PROBE_PORT) serves the
// repo's files as Cloudflare does (/signin is signin.html) plus an in-memory fake of the contract at
// /api/account/* - it checks every POST's Origin and Content-Type as the real one does, and, like the real
// one since the owner's "require a confirmed email address" (2026-12-06), signs nobody in at sign-up, refuses
// sign-in for an address not confirmed (403 email_not_verified, after the password check) and sends the link
// again without a session (email/resend { email }, 202 whatever the address).
// Checks: not signed in, /account goes to sign in; sign up - the phone number field and the notice above the button
// (2026-12-07), the checks before sending (nothing sent; a phone number that isn't one), a weak
// password and a taken email under their fields, the button off while it's sent, then "📧 Check your email"
// (the address in bold, no session cookie) with 🔁 Send it again (and too many tries); sign in before the
// address is confirmed - "Confirm your email address first", Send the link again, the button gone for another
// address, a wrong password still "don't match"; the link from the email - opening it confirms nothing (no
// POST), the "Confirm my email" button does, then Sign in (not signed in); the account page - ✓ Confirmed,
// no resend any more, 👥 Manage my Clubs (no 🛡 Site admin), 📞 the phone number (shown, changed; an account without one asked to
// add it, with the notice), change the password (wrong current one, weak, done), sign out, a session the backend
// refuses (403) → sign in; sign in - wrong password, by keyboard, ?next= on this site only, the links carrying
// it; forgot - one sentence whatever the email, too many tries said; reset from the link - the code out of the
// address bar, too short, done (signed in), a used link, no code; verify - a used link (a new one from there,
// the same sentence whatever the address), a server error then the button again, signed in (Go to my account),
// no code; Cloudflare Turnstile when the config has a site key (a stand-in for Cloudflare's script: its token
// sent, a new one after a failure; a box of its own for Send it again and Send the link again); no usage
// tracking on these pages (a visitor with it on too), no email or code in any address or Referer; French
// words; links as the page is addressed (signin → signup, signin.html → signup.html); no page errors.
// usage: node tests/probe_account_pages.js [screenshot dir]   (PMC_SITE=<dir> to test another build, e.g. the
// public one from tests/publicbuild/build-public.js; puppeteer-core from tests/node_modules - in a worktree
// without it, NODE_PATH=<the main checkout>/tests/node_modules)
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const EXE = "/Users/lucmartin/.cache/puppeteer/chrome/mac_arm-154.0.8037.57/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing";
const REPO = path.resolve(process.env.PMC_SITE || path.join(__dirname, "..")); // (PMC_SITE=<dir>: another build - the public one)
const PORT = Number(process.env.PROBE_PORT) || 4910, ORIGIN = "http://localhost:" + PORT, BASE = ORIGIN + "/";
// the scoreboard, where signing in goes: index.html - /play in the website's build (stood in for here: see fresh())
const BOARD = fs.existsSync(path.join(REPO, "play.html")) ? "/play" : "/index.html";
const OUT = process.argv[2];
let fails = 0;
function check(label, ok, extra) { console.log((ok ? "PASS " : "FAIL ") + label + (extra !== undefined && !ok ? "  " + JSON.stringify(extra) : "")); if (!ok) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };

// ---- the fake backend: the contract, in memory ----
const db = {
  config: { minPasswordLength: 10, turnstileSiteKey: null },
  users: new Map(), // email → { id, email, name, emailVerified, accountId, role, password }
  sessions: new Map(), // sid → email
  resetTokens: new Map(), verifyTokens: new Map(), // token → email
  forgot: [], resent: [], log: [], // every request: { method, path, url, referer, origin, type, body }
  once: {} // path → { status, body } or { delay } for the next call
};
let nextId = 1;
function addUser(email, password, name, verified, phone) {
  const u = { id: "u" + nextId, email, name: name || null, emailVerified: !!verified, accountId: "a" + nextId, role: "owner", password, phone: phone || null };
  nextId++;
  db.users.set(email.toLowerCase(), u);
  return u;
}
const pub = (u) => ({ id: u.id, email: u.email, name: u.name, emailVerified: u.emailVerified, accountId: u.accountId, role: u.role });
// (as the real one, accounts/src/validate.ts readPhone: a + first if typed, then 7-15 digits; spaces, dashes, dots, brackets between)
function readPhone(v) {
  if (typeof v !== "string" || !v.trim()) return { error: "Enter your phone number." };
  const t = v.trim(), digits = t.replace(/[^0-9]/g, "");
  if (t.length > 40 || !/^\+?[0-9 ().-]+$/.test(t) || digits.length < 7 || digits.length > 15) return { error: "Enter a phone number with 7 to 15 digits." };
  return { phone: (t.charAt(0) === "+" ? "+" : "") + digits };
}
const COMMON = ["password1234", "qwertyuiop12"];
const weak = (p) => typeof p !== "string" || p.length < db.config.minPasswordLength || COMMON.includes(p.toLowerCase());
function sessionUser(req) {
  const m = /(?:^|;\s*)pmc_session=([^;]+)/.exec(req.headers.cookie || "");
  const email = m && db.sessions.get(m[1]);
  return email ? db.users.get(email) : null;
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const turnstileOk = (body) => !db.config.turnstileSiteKey || (typeof body.turnstileToken === "string" && /^tok-/.test(body.turnstileToken));
const NOT_VERIFIED = ["email_not_verified", "Confirm your email address first - we sent you a link when you signed up."];
function signIn(res, u) {
  const sid = crypto.randomBytes(12).toString("hex");
  db.sessions.set(sid, u.email.toLowerCase());
  res.setHeader("Set-Cookie", "pmc_session=" + sid + "; Path=/; HttpOnly; SameSite=Lax");
}
function send(res, status, body) {
  if (body === undefined) { res.writeHead(status); return res.end(); }
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}
const err = (res, status, error, message, extra) => send(res, status, Object.assign({ error, message }, extra || {}));

function api(req, res, route, body) {
  const once = db.once[route];
  if (once && once.status) { delete db.once[route]; return send(res, once.status, once.body); }
  const me = sessionUser(req);
  if (req.method === "GET" && route === "config") return send(res, 200, db.config);
  // (as the real one: a session for an address not confirmed - there shouldn't be one - refused, 403)
  // (GET /me: the one answer with the person's own phone - null for an account made before sign-up asked for it)
  if (req.method === "GET" && route === "me") return !me ? err(res, 401, "not_signed_in", "Not signed in.") : !me.emailVerified ? err(res, 403, ...NOT_VERIFIED) : send(res, 200, { user: Object.assign(pub(me), { phone: me.phone }) });
  if (req.method !== "POST") return err(res, 405, "method_not_allowed", "Method not allowed.");
  // (as the real one: the browser's Origin, and JSON)
  if (req.headers.origin !== ORIGIN) return err(res, 403, "bad_origin", "Cross-site request refused.");
  if (!/^application\/json\b/.test(req.headers["content-type"] || "")) return err(res, 415, "unsupported_media_type", "JSON only.");
  if (body === null) return err(res, 400, "invalid_input", "The body isn't JSON.");
  switch (route) {
    case "signup": {
      if (typeof body.email !== "string" || !EMAIL.test(body.email)) return err(res, 400, "invalid_input", "Enter a valid email.", { field: "email" });
      // (2026-12-07: the phone number, required - checked and normalised; never unique)
      const ph = readPhone(body.phone);
      if (ph.error) return err(res, 400, "invalid_input", ph.error, { field: "phone" });
      if (!turnstileOk(body)) return err(res, 400, "turnstile_failed", "Turnstile failed.");
      if (weak(body.password)) return err(res, 400, "weak_password", "Too weak.", { field: "password" });
      if (db.users.has(body.email.toLowerCase())) return err(res, 409, "email_taken", "Email taken.", { field: "email" });
      // (as the real one: the account made, a link to confirm it emailed - nobody signed in)
      const u = addUser(body.email.toLowerCase(), body.password, body.name, false, ph.phone);
      return send(res, 201, { user: pub(u), confirmationSent: true });
    }
    case "phone/change": {
      if (!me) return err(res, 401, "not_signed_in", "Not signed in.");
      if (!me.emailVerified) return err(res, 403, ...NOT_VERIFIED);
      const ph = readPhone(body.phone);
      if (ph.error) return err(res, 400, "invalid_input", ph.error, { field: "phone" });
      me.phone = ph.phone;
      return send(res, 200, { user: Object.assign(pub(me), { phone: me.phone }) });
    }
    case "login": {
      const u = typeof body.email === "string" && db.users.get(body.email.toLowerCase());
      if (!u || u.password !== body.password) return err(res, 401, "invalid_credentials", "Wrong email or password.");
      // (as the real one: said only after the right password - and no session)
      if (!u.emailVerified) return err(res, 403, ...NOT_VERIFIED);
      signIn(res, u);
      return send(res, 200, { user: pub(u) });
    }
    case "logout": {
      const m = /(?:^|;\s*)pmc_session=([^;]+)/.exec(req.headers.cookie || "");
      if (m) db.sessions.delete(m[1]);
      res.setHeader("Set-Cookie", "pmc_session=; Path=/; Max-Age=0");
      return send(res, 204);
    }
    case "password/forgot": {
      // (as the real one: the security check first - then 202, account or not)
      if (!turnstileOk(body)) return err(res, 400, "turnstile_failed", "Turnstile failed.", { field: "turnstileToken" });
      db.forgot.push(body);
      return send(res, 202, { ok: true });
    }
    case "password/reset": {
      const email = db.resetTokens.get(body.token);
      if (!email) return err(res, 400, "invalid_token", "Invalid or expired token.");
      if (weak(body.password)) return err(res, 400, "weak_password", "Too weak.", { field: "password" });
      db.resetTokens.delete(body.token);
      const u = db.users.get(email);
      u.password = body.password;
      signIn(res, u);
      return send(res, 200, { user: pub(u) });
    }
    case "password/change": {
      if (!me) return err(res, 401, "not_signed_in", "Not signed in.");
      if (!me.emailVerified) return err(res, 403, ...NOT_VERIFIED);
      if (me.password !== body.currentPassword) return err(res, 401, "invalid_credentials", "Wrong password.");
      if (weak(body.newPassword)) return err(res, 400, "weak_password", "Too weak.", { field: "newPassword" });
      me.password = body.newPassword;
      return send(res, 204);
    }
    case "email/verify": {
      const email = db.verifyTokens.get(body.token);
      if (!email) return err(res, 400, "invalid_token", "Invalid or expired token.");
      db.verifyTokens.delete(body.token);
      // (as the real one: confirmed - nobody signed in)
      const u = db.users.get(email);
      u.emailVerified = true;
      return send(res, 200, { user: pub(u) });
    }
    case "email/resend": {
      // (as the real one: no session needed - the address, the security check, then 202 whatever the address)
      if (typeof body.email !== "string" || !EMAIL.test(body.email)) return err(res, 400, "invalid_input", "Enter a valid email.", { field: "email" });
      if (!turnstileOk(body)) return err(res, 400, "turnstile_failed", "Turnstile failed.", { field: "turnstileToken" });
      db.resent.push(body);
      return send(res, 202, { ok: true });
    }
  }
  return err(res, 404, "not_found", "No such endpoint.");
}

const site = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  let p = decodeURIComponent(url.pathname);
  const entry = { method: req.method, path: p, url: req.url, referer: req.headers.referer || "", origin: req.headers.origin || "", type: req.headers["content-type"] || "", body: null };
  db.log.push(entry);
  if (p.startsWith("/api/account/")) {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      let body = {};
      if (req.method === "POST") { try { body = JSON.parse(raw); } catch (e) { body = null; } }
      entry.body = body;
      const route = p.slice("/api/account/".length);
      const once = db.once[route];
      if (once && once.delay) { delete db.once[route]; setTimeout(() => api(req, res, route, body), once.delay); }
      else api(req, res, route, body);
    });
    return;
  }
  // (Cloudflare: /x is x.html; a missing file, the 404 page)
  if (p.endsWith("/")) p += "index.html";
  if (!path.extname(p) && fs.existsSync(path.join(REPO, p + ".html"))) p += ".html";
  const f = path.join(REPO, p);
  if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>404</title>Not found"); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});

// a stand-in for Cloudflare's Turnstile script: renders a box (several on a page, each its own), hands a
// token, a new one for that box after reset(id)
const FAKE_TURNSTILE = `
  (function () {
    var n = 0, boxes = {};
    window.__ts = { renders: 0, resets: 0 };
    window.turnstile = {
      render: function (el, o) { var id = "w" + (++window.__ts.renders); boxes[id] = o; window.__ts.sitekey = o.sitekey; el.textContent = "[Turnstile stand-in]"; setTimeout(function () { o.callback("tok-" + (++n)); }, 30); return id; },
      reset: function (id) { window.__ts.resets++; var o = boxes[id]; if (o) setTimeout(function () { o.callback("tok-" + (++n)); }, 30); }
    };
    var m = document.currentScript && /onload=(\\w+)/.exec(document.currentScript.src);
    if (m && typeof window[m[1]] === "function") window[m[1]]();
  })();`;

(async () => {
  await new Promise((ok) => site.listen(PORT, ok));
  addUser("taken@example.com", "correct horse battery", "Taken Tom", true);
  const browser = await puppeteer.launch({ executablePath: EXE, headless: "new", defaultViewport: { width: 1200, height: 900 } });
  const errors = [];
  const contexts = [];
  // a page in a fresh browser (its own cookies): page errors noted, Turnstile and Google stood in for
  async function fresh(opts) {
    opts = opts || {};
    const ctx = await browser.createBrowserContext();
    contexts.push(ctx);
    const pg = await ctx.newPage();
    pg.on("pageerror", (e) => errors.push(pg.url() + ": " + e.message));
    pg.on("console", (m) => {
      // (a 4xx or 5xx the page asked for is the backend answering - this probe makes it - not an error in the page)
      if (m.type() === "error" && !/Failed to load resource: the server responded with a status of [45]\d\d/.test(m.text())) errors.push(pg.url() + ": console " + m.text());
    });
    await pg.setRequestInterception(true);
    pg.on("request", (r) => {
      const u = r.url();
      if (/^https:\/\/challenges\.cloudflare\.com\/turnstile\//.test(u)) return r.respond({ status: 200, contentType: "text/javascript", body: FAKE_TURNSTILE });
      if (/^https:\/\/www\.googletagmanager\.com\//.test(u)) return r.respond({ status: 200, contentType: "text/javascript", body: "" });
      if (!u.startsWith(ORIGIN) && !u.startsWith("data:")) return r.respond({ status: 204, body: "" }); // (another site - about.html's fonts)
      // (the scoreboard, where signing in lands: a stand-in - the app itself isn't what this probe looks at)
      if (r.isNavigationRequest() && new URL(u).pathname === BOARD) return r.respond({ status: 200, contentType: "text/html", body: "<!doctype html><title>Scoreboard</title><p id=board>scoreboard</p>" });
      r.continue();
    });
    await pg.evaluateOnNewDocument((lang, analytics) => {
      try {
        if (lang) localStorage.setItem("poolMasterCounter.language.v1", lang);
        if (analytics) localStorage.setItem("poolMasterCounter.analyticsId.v1", analytics);
      } catch (e) {}
    }, opts.lang || "", opts.analytics || "");
    return pg;
  }
  const go = (pg, p) => pg.goto(BASE + p, { waitUntil: "networkidle0" });
  async function type(pg, sel, v) { await pg.$eval(sel, (el) => { el.value = ""; }); await pg.type(sel, v); }
  // submit the form and wait until it's sent and answered (the button back on)
  async function submit(pg, formSel) {
    formSel = formSel || "#form";
    await pg.click(formSel + " button[type=submit]");
    await pg.waitForFunction((s) => document.querySelector(s).getAttribute("aria-busy") !== "true", { timeout: 5000 }, formSel);
    await sleep(60);
  }
  // submit, the page going on to another
  async function submitAway(pg, formSel) {
    await Promise.all([pg.waitForNavigation({ waitUntil: "networkidle0" }), pg.click((formSel || "#form") + " button[type=submit]")]);
  }
  const field = (pg, id) => pg.evaluate((id) => {
    const i = document.getElementById(id), e = document.getElementById(id + "-error");
    return { invalid: i.getAttribute("aria-invalid") === "true", error: e && !e.hidden ? e.textContent : "", described: (i.getAttribute("aria-describedby") || "").split(/\s+/).includes(id + "-error") };
  }, id);
  const status = (pg, id) => pg.$eval("#" + (id || "status"), (el) => ({ text: el.textContent, cls: el.className, live: el.getAttribute("aria-live"), links: [...el.querySelectorAll("a")].map((a) => a.getAttribute("href")) }));
  const calls = (route) => db.log.filter((r) => r.path === "/api/account/" + route);
  const here = (pg) => pg.evaluate(() => location.pathname + location.search);
  const sessionCookie = async (pg) => (await pg.browserContext().cookies()).find((c) => c.name === "pmc_session") || null;
  async function shot(pg, name) {
    if (!OUT) return;
    for (const w of [390, 1368]) {
      await pg.setViewport({ width: w, height: w === 390 ? 844 : 900 });
      await sleep(120);
      await pg.screenshot({ path: path.join(OUT, "account_" + name + "_" + w + ".png"), fullPage: true });
    }
    await pg.setViewport({ width: 1200, height: 900 });
  }
  const NEW_EMAIL = "new.player@example.com", NEW_PASS = "blue table chalk", NEW_NAME = "Nadia Player";
  const typed = [NEW_EMAIL, NEW_PASS, NEW_NAME, "taken@example.com", "password1234", "short", "someone@example.com"];

  try {
    // ---- not signed in: the account page goes to sign in ----
    let pg = await fresh();
    await go(pg, "account");
    await pg.waitForFunction(() => location.pathname === "/signin", { timeout: 5000 }).catch(() => {});
    check("not signed in: /account goes on to /signin", (await here(pg)) === "/signin", await here(pg));

    // ---- sign up (usage tracking on for this visitor: still none on the pages where passwords are typed -
    // the security review, 2026-12-06) ----
    pg = await fresh({ analytics: "G-PROBE1234" });
    await go(pg, "signup");
    const form = await pg.evaluate(() => ({
      hint: document.getElementById("password-hint").textContent,
      auto: ["name", "email", "phone", "password"].map((id) => document.getElementById(id).getAttribute("autocomplete")),
      phoneType: [document.getElementById("phone").type, document.getElementById("phone").getAttribute("inputmode"), document.getElementById("phone").required],
      // (the notice by the button: the email and the phone number are for game results and invitations)
      notice: (document.getElementById("contactNotice") || {}).textContent,
      noticeBeforeButton: !!document.getElementById("contactNotice") && !!(document.getElementById("contactNotice").compareDocumentPosition(document.querySelector("#form button[type=submit]")) & Node.DOCUMENT_POSITION_FOLLOWING),
      labelled: [...document.querySelectorAll("#form input")].every((i) => document.querySelector("label[for='" + i.id + "']")),
      live: document.getElementById("status").getAttribute("aria-live"),
      turnstile: document.getElementById("turnstile").hidden,
      links: [...document.querySelectorAll("a[data-page]")].map((a) => a.getAttribute("href")),
      back: [...document.querySelectorAll("a[href='index.html'], a[href='play']")].map((a) => a.textContent).join(),
      title: document.title,
      analytics: window.PMCAnalytics && window.PMCAnalytics.id()
    }));
    check("sign up: the password hint from the config (at least 10 characters)", /At least 10 characters/.test(form.hint), form);
    // (the email box "username" since 2026-12-08: iCloud Keychain files the new password under it - the account's name)
    check("sign up: autocomplete name / username (the email) / tel / new-password, every field labelled, the status line aria-live", form.auto.join() === "name,username,tel,new-password" && form.labelled && form.live === "polite", form);
    check("sign up: a phone number field (type tel, inputmode tel, required) - and, above the button, “We'll use your email and phone number to send you game results and invitations.”",
      form.phoneType.join() === "tel,tel,true" && form.notice === "We'll use your email and phone number to send you game results and invitations." && form.noticeBeforeButton, form);
    check("sign up: no Turnstile without a site key; ← Back to the scoreboard; links as the page is addressed (signin)", form.turnstile && /Back to the scoreboard/.test(form.back) && form.links.includes("signin"), form);
    check("sign up: the title", form.title === "Create your account - Pool Master Counter", form.title);
    check("no usage tracking on the account pages, even for a visitor who has it on (G-PROBE1234)", !form.analytics && !(await pg.evaluate(() => [...document.scripts].some((x) => /analytics\.js|googletagmanager/.test(x.src)))), form.analytics);
    // nothing typed: both fields said, nothing sent
    await submit(pg);
    let e = await field(pg, "email"), p = await field(pg, "password"), ph = await field(pg, "phone");
    const focus1 = await pg.evaluate(() => document.activeElement.id);
    check("sign up, nothing typed: inline errors under email, phone and password (aria-invalid, described by), the email focused, nothing sent", e.invalid && /Enter your email address/.test(e.error) && e.described && ph.invalid && /Enter your phone number/.test(ph.error) && ph.described && p.invalid && /Enter your password/.test(p.error) && focus1 === "email" && calls("signup").length === 0, { e, ph, p, focus1 });
    if (OUT) await shot(pg, "signup_errors");
    await type(pg, "#email", "not-an-email");
    e = await field(pg, "email");
    check("an error goes as its field is corrected", !e.invalid && !e.error, e);
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#phone", "555-CALL-ME");
    await type(pg, "#password", NEW_PASS);
    await submit(pg);
    ph = await field(pg, "phone");
    check("sign up, a phone number that isn't one: “Enter a phone number with 7 to 15 digits…” under it, nothing sent", ph.invalid && /7 to 15 digits/.test(ph.error) && calls("signup").length === 0, ph);
    await type(pg, "#phone", "+1 (555) 010-0000");
    await type(pg, "#password", "short");
    await submit(pg);
    p = await field(pg, "password");
    check("sign up, a short password: “Use at least 10 characters” under it, nothing sent", p.invalid && /Use at least 10 characters/.test(p.error) && calls("signup").length === 0, p);
    // the server's weak password
    await type(pg, "#password", "password1234");
    await submit(pg);
    p = await field(pg, "password");
    check("sign up, a weak password (the backend's weak_password): inline under the password", p.invalid && /too easy to guess/.test(p.error) && calls("signup").length === 1, p);
    // a taken email
    await type(pg, "#email", "taken@example.com");
    await type(pg, "#password", NEW_PASS);
    await submit(pg);
    e = await field(pg, "email");
    let s = await status(pg);
    check("sign up, a taken email (409 email_taken): under the email, sign in / forgot links in the status line", e.invalid && /already an account/.test(e.error) && /Sign in instead/.test(s.text) && s.links.join() === "signin,forgot-password" && /error/.test(s.cls), { e, s });
    const sent = calls("signup").slice(-1)[0];
    check("POST signup: JSON, the browser's Origin, the fields - the phone as typed (no turnstileToken without a site key)", /^application\/json/.test(sent.type) && sent.origin === ORIGIN && sent.body.email === "taken@example.com" && sent.body.phone === "+1 (555) 010-0000" && sent.body.password === NEW_PASS && !("turnstileToken" in sent.body), sent);
    // done: the button off while it's sent, then the account page
    await type(pg, "#name", NEW_NAME);
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", NEW_PASS);
    await pg.click("#password + .pw-toggle");
    const shown = await pg.evaluate(() => ({ type: document.getElementById("password").type, label: document.querySelector(".pw-toggle").textContent, aria: document.querySelector(".pw-toggle").getAttribute("aria-label") }));
    check("👁 Show: the password in plain text, the button says Hide (aria-label Hide password)", shown.type === "text" && shown.label === "Hide" && shown.aria === "Hide password", shown);
    // (and nothing a tag could pick up: no dataLayer at all)
    const leaked = await pg.evaluate(() => ({ dataLayer: !!window.dataLayer, tracker: !!window.PMCAnalytics }));
    check("no tracker and no dataLayer on the sign-up page while things are typed", !leaked.dataLayer && !leaked.tracker, leaked);
    db.once.signup = { delay: 700 };
    await pg.click("#form button[type=submit]");
    const during = await pg.evaluate(() => ({ disabled: document.querySelector("#form button[type=submit]").disabled, text: document.querySelector("#form button[type=submit]").textContent, busy: document.getElementById("form").getAttribute("aria-busy"), type: document.getElementById("password").type }));
    check("while it's sent: the button off (“Please wait…”), the form aria-busy, the password hidden again", during.disabled && /Please wait/.test(during.text) && during.busy === "true" && during.type === "password", during);
    await pg.waitForSelector("#check:not([hidden])", { timeout: 5000 }).catch(() => {});
    await sleep(60);
    const chk = await pg.evaluate(() => ({
      path: location.pathname, h1: document.querySelector("h1").textContent, title: document.title,
      sentTo: document.getElementById("sentTo").textContent, bold: (document.querySelector("#sentTo strong") || {}).textContent,
      form: document.getElementById("form").hidden, intro: document.getElementById("intro").hidden, formLinks: document.getElementById("formLinks").hidden,
      links: [...document.querySelectorAll("#check a[data-page]")].map((a) => a.getAttribute("href")),
      again: document.getElementById("resendBtn").textContent, focus: document.activeElement.id
    }));
    check("signed up: “📧 Check your email” here (the title too) - “We sent a link to <the address, in bold>. Click it to confirm your address, then sign in.”, the form gone, the heading focused", chk.path === "/signup" && chk.h1 === "📧 Check your email" && chk.title === "📧 Check your email - Pool Master Counter" && chk.sentTo === "We sent a link to " + NEW_EMAIL + ". Click it to confirm your address, then sign in." && chk.bold === NEW_EMAIL && chk.form && chk.intro && chk.formLinks && chk.focus === "title", chk);
    check("…with Send it again and the way to sign in", chk.again === "Send it again" && chk.links.join() === "signin", chk);
    check("sign-up signs nobody in: no session cookie; the backend's new user unconfirmed", !(await sessionCookie(pg)) && db.sessions.size === 0 && db.users.get(NEW_EMAIL) && !db.users.get(NEW_EMAIL).emailVerified && db.users.get(NEW_EMAIL).name === NEW_NAME, { sessions: db.sessions.size });
    if (OUT) await shot(pg, "signup_check_email");
    // 🔁 Send it again
    await pg.click("#resendBtn");
    await pg.waitForFunction(() => /Sent\./.test(document.getElementById("status").textContent), { timeout: 5000 }).catch(() => {});
    s = await status(pg);
    let resent = calls("email/resend").slice(-1)[0];
    check("🔁 Send it again: POST email/resend { email } - no session needed - “Sent. Check your inbox”", /Sent\. Check your inbox/.test(s.text) && /ok/.test(s.cls) && resent && JSON.stringify(resent.body) === JSON.stringify({ email: NEW_EMAIL }) && /^application\/json/.test(resent.type) && resent.origin === ORIGIN, { s, resent });
    db.once["email/resend"] = { status: 429, body: { error: "rate_limited", message: "Slow down.", retryAfter: 300 } };
    await pg.click("#resendBtn");
    await pg.waitForFunction(() => /Too many tries/.test(document.getElementById("status").textContent), { timeout: 5000 }).catch(() => {});
    s = await status(pg);
    check("…too many tries (429, retryAfter 300): “Please wait 5 minutes”", /Too many tries\. Please wait 5 minutes/.test(s.text) && /error/.test(s.cls), s);
    const checkLeak = await pg.evaluate(() => ({ tracker: !!window.PMCAnalytics, dataLayer: !!window.dataLayer }));
    check("“check your email” (it shows the address): no tracker, no dataLayer", !checkLeak.tracker && !checkLeak.dataLayer, checkLeak);
    await go(pg, "account");
    await pg.waitForFunction(() => location.pathname === "/signin", { timeout: 5000 }).catch(() => {});
    check("signed up, not confirmed: the account page goes to sign in", (await here(pg)) === "/signin", await here(pg));

    // ---- sign in before the address is confirmed ----
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", NEW_PASS);
    await submit(pg);
    s = await status(pg);
    const un = await pg.evaluate(() => ({ row: !document.getElementById("unconfirmed").hidden, button: document.getElementById("resendBtn").textContent, focus: document.activeElement.id }));
    check("sign in, the right password, not confirmed (403 email_not_verified): “Confirm your email address first - we sent you a link when you signed up.”, Send the link again (focused), still here, no cookie", s.text === "Confirm your email address first - we sent you a link when you signed up." && /info/.test(s.cls) && un.row && un.button === "Send the link again" && un.focus === "resendBtn" && (await here(pg)) === "/signin" && !(await sessionCookie(pg)), { s, un });
    if (OUT) await shot(pg, "login_unconfirmed");
    const resendBefore = calls("email/resend").length;
    await pg.click("#resendBtn");
    await pg.waitForFunction(() => /Sent\./.test(document.getElementById("status").textContent), { timeout: 5000 }).catch(() => {});
    resent = calls("email/resend").slice(-1)[0];
    check("…Send the link again: POST email/resend { the address typed }, “Sent.”", calls("email/resend").length === resendBefore + 1 && JSON.stringify(resent.body) === JSON.stringify({ email: NEW_EMAIL }) && /Sent\./.test((await status(pg)).text), resent && resent.body);
    await type(pg, "#email", "other." + NEW_EMAIL);
    check("another address typed: Send the link again goes (it was for the one before)", await pg.$eval("#unconfirmed", (el) => el.hidden));
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", "not the password");
    await submit(pg);
    s = await status(pg);
    check("…a wrong password for that address: the usual “don't match” (the backend checks the password first), no Send the link again", /don't match/.test(s.text) && (await pg.$eval("#unconfirmed", (el) => el.hidden)), s);

    // ---- the link from the email (another browser, as from a mail app): only the button confirms ----
    db.verifyTokens.set("verify-good-55c0", NEW_EMAIL);
    const vp = await fresh({ analytics: "G-PROBE1234" });
    const vStart = db.log.length;
    await go(vp, "verify-email?token=verify-good-55c0");
    await sleep(300);
    let v = await vp.evaluate(() => ({ addr: location.href, button: !document.getElementById("confirmRow").hidden, label: document.getElementById("confirmBtn").textContent, intro: document.getElementById("intro").hidden ? "" : document.getElementById("intro").textContent, status: document.getElementById("status").textContent, form: !document.getElementById("resendForm").hidden }));
    check("verify: the link opened - its code out of the address bar, “Confirm my email”, and nothing confirmed by opening it (no POST)", !/verify-good|token/.test(v.addr) && v.button && v.label === "Confirm my email" && /One more step/.test(v.intro) && !v.status && !v.form && calls("email/verify").length === 0 && !db.users.get(NEW_EMAIL).emailVerified, v);
    const vLeak = await vp.evaluate(() => !!window.PMCAnalytics || !!window.dataLayer);
    check("verify page (its code in the link): no tracker, no dataLayer", !vLeak);
    if (OUT) await shot(vp, "verify_button");
    await vp.click("#confirmBtn");
    await vp.waitForFunction(() => /confirmed/.test(document.getElementById("status").textContent) && !document.getElementById("signInNow").hidden, { timeout: 5000 }).catch(() => {});
    v = await vp.evaluate(() => ({ status: document.getElementById("status").textContent, signIn: !document.getElementById("signInNow").hidden, account: !document.getElementById("toAccount").hidden, button: !document.getElementById("confirmRow").hidden, focus: document.activeElement.textContent, href: document.querySelector("#signInNow a").getAttribute("href") }));
    check("…Confirm my email: POST email/verify with the code - “Your email address is confirmed. You can sign in now.”, Sign in (focused), not signed in", v.status === "Your email address is confirmed. You can sign in now." && v.signIn && v.href === "signin" && !v.account && !v.button && v.focus === "Sign in" && db.users.get(NEW_EMAIL).emailVerified && calls("email/verify").length === 1 && calls("email/verify")[0].body.token === "verify-good-55c0" && !(await sessionCookie(vp)), v);
    const vAfter = db.log.slice(vStart + 1);
    check("the code in no address or Referer after the link itself (" + vAfter.length + " requests)", vAfter.length > 3 && vAfter.every((r) => !/verify-good/.test(r.url + r.referer)), vAfter.filter((r) => /verify-good/.test(r.url + r.referer)));
    const vStored = await vp.evaluate(() => { try { return sessionStorage.getItem("pmcAccount.token.verify"); } catch (e) { return "?"; } });
    check("…and not kept once used", vStored === null, vStored);
    if (OUT) await shot(vp, "verify_done");

    // ---- confirmed: sign in → the scoreboard (the owner: "when I am signed in, bring me to the score board"); the account page ----
    await go(pg, "signin");
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", NEW_PASS);
    await submitAway(pg);
    check("confirmed, signed in: on to the scoreboard (" + BOARD + ")", (await here(pg)) === BOARD, await here(pg));
    await go(pg, "account");
    await pg.waitForSelector("#who:not([hidden])", { timeout: 5000 }).catch(() => {});
    const acct = await pg.evaluate(() => ({ path: location.pathname, name: document.getElementById("userName").textContent, email: document.getElementById("userEmail").textContent, badge: document.getElementById("verifiedBadge").textContent, resend: !!document.getElementById("resendBtn") || !!document.getElementById("verifyBox"), user: document.getElementById("pwUser").value }));
    check("…the account page - the name, the email, ✓ Confirmed, no resend any more", acct.path === "/account" && acct.name === NEW_NAME && acct.email === NEW_EMAIL && /✓ Confirmed/.test(acct.badge) && !acct.resend && acct.user === NEW_EMAIL, acct);
    const spaceLinks = await pg.evaluate(() => ({ manage: document.getElementById("manageLink").getAttribute("href"), manageShown: !document.getElementById("manageLink").closest("[hidden]"), admin: !document.getElementById("adminLink").hidden }));
    check("…“👥 Manage my Clubs” → manage; no “🛡 Site admin” (GET /me says no siteManager)", spaceLinks.manage === "manage" && spaceLinks.manageShown && !spaceLinks.admin, spaceLinks);
    // 📞 the phone number: shown, changed from the account page (the same notice)
    const phoneView = await pg.evaluate(() => ({ shown: document.getElementById("userPhone").textContent, title: document.getElementById("phoneTitle").textContent, value: document.getElementById("phone").value, notice: document.getElementById("phoneNotice").textContent, card: !document.getElementById("phoneCard").hidden }));
    check("…the phone number given at sign-up (as the backend keeps it: +15550100000), “Your phone number” to change it, with the notice", phoneView.shown === "+15550100000" && phoneView.title === "Your phone number" && phoneView.value === "+15550100000" && /game results and invitations/.test(phoneView.notice) && phoneView.card, phoneView);
    await type(pg, "#phone", "12");
    await submit(pg, "#phoneForm");
    let phf = await field(pg, "phone");
    check("…a number too short: under the field, nothing sent", phf.invalid && /7 to 15 digits/.test(phf.error) && calls("phone/change").length === 0, phf);
    await type(pg, "#phone", "+44 20 7946 0958");
    await submit(pg, "#phoneForm");
    s = await status(pg, "phoneStatus");
    const phoneAfter = await pg.evaluate(() => document.getElementById("userPhone").textContent);
    check("…Save the number: POST phone/change - “Your phone number is saved.”, shown as kept (+442079460958)", /Your phone number is saved/.test(s.text) && phoneAfter === "+442079460958" && db.users.get(NEW_EMAIL).phone === "+442079460958" && calls("phone/change").slice(-1)[0].origin === ORIGIN, { s, phoneAfter });
    // an account made before sign-up asked for a phone number (the owner's own, for one): asked gently, with the notice
    const oldAcct = await fresh();
    await go(oldAcct, "signin");
    await type(oldAcct, "#email", "taken@example.com");
    await type(oldAcct, "#password", "correct horse battery");
    await submitAway(oldAcct);
    await go(oldAcct, "account");
    await oldAcct.waitForSelector("#phoneCard:not([hidden])", { timeout: 5000 }).catch(() => {});
    const oldView = await oldAcct.evaluate(() => ({ shown: document.getElementById("userPhone").textContent, title: document.getElementById("phoneTitle").textContent, value: document.getElementById("phone").value, notice: document.getElementById("phoneNotice").textContent }));
    check("an account without a phone number: “Not given yet”, “Add your phone number” with the same notice", oldView.shown === "Not given yet" && oldView.title === "Add your phone number" && !oldView.value && /We'll use your email and phone number to send you game results and invitations/.test(oldView.notice), oldView);
    await type(oldAcct, "#phone", "+1 555 222 3333");
    await submit(oldAcct, "#phoneForm");
    const oldAfter = await oldAcct.evaluate(() => ({ shown: document.getElementById("userPhone").textContent, title: document.getElementById("phoneTitle").textContent }));
    check("…added: shown, the card now “Your phone number”", oldAfter.shown === "+15552223333" && oldAfter.title === "Your phone number", oldAfter);
    if (OUT) await shot(pg, "account");
    const acctSent = await pg.evaluate(() => ({ tracker: !!window.PMCAnalytics, dataLayer: !!window.dataLayer }));
    check("the account page (it shows the email): no tracker, no dataLayer", !acctSent.tracker && !acctSent.dataLayer, acctSent);

    // ---- the account page ----
    const pwAuto = await pg.evaluate(() => ["currentPassword", "newPassword", "pwUser"].map((id) => document.getElementById(id).getAttribute("autocomplete")).join());
    check("change password: autocomplete current-password / new-password (+ username for password managers)", pwAuto === "current-password,new-password,username", pwAuto);
    await type(pg, "#currentPassword", "not my password");
    await type(pg, "#newPassword", "green felt rails");
    await submit(pg, "#pwForm");
    let c = await field(pg, "currentPassword");
    check("change password, a wrong current one (401): “That isn't your current password” under it", c.invalid && /isn't your current password/.test(c.error), c);
    await type(pg, "#currentPassword", NEW_PASS);
    await type(pg, "#newPassword", "password1234");
    await submit(pg, "#pwForm");
    c = await field(pg, "newPassword");
    check("change password, weak (400 weak_password, field newPassword): under the new password", c.invalid && /too easy to guess/.test(c.error), c);
    await type(pg, "#newPassword", "green felt rails");
    await submit(pg, "#pwForm");
    s = await status(pg, "pwStatus");
    const cleared = await pg.evaluate(() => !document.getElementById("currentPassword").value && !document.getElementById("newPassword").value);
    check("change password: done (204) - “Your password has been changed”, the fields emptied", /Your password has been changed/.test(s.text) && cleared && db.users.get(NEW_EMAIL).password === "green felt rails", { s, cleared });
    if (OUT) await shot(pg, "account_changed");
    await Promise.all([pg.waitForNavigation({ waitUntil: "networkidle0" }), pg.click("#signOutBtn")]);
    s = await status(pg);
    check("Sign out: POST logout, on to sign in - “You've signed out.”", (await here(pg)) === "/signin" && /You've signed out/.test(s.text) && calls("logout").length === 1, { at: await here(pg), s });
    await go(pg, "account");
    await pg.waitForFunction(() => location.pathname === "/signin", { timeout: 5000 }).catch(() => {});
    check("signed out: the account page goes to sign in again", (await here(pg)) === "/signin");
    // a session the backend refuses (403 email_not_verified: an address not confirmed - there shouldn't be one)
    const planted = addUser("planted@example.com", "planted pass phrase", "", false);
    db.sessions.set("planted-sid", planted.email);
    await pg.setCookie({ name: "pmc_session", value: "planted-sid", url: ORIGIN });
    const meBefore = calls("me").length;
    await go(pg, "account");
    await pg.waitForFunction(() => location.pathname === "/signin", { timeout: 5000 }).catch(() => {});
    check("a session the backend refuses (403 email_not_verified): the account page goes to sign in", (await here(pg)) === "/signin" && calls("me").length > meBefore, await here(pg));
    db.sessions.delete("planted-sid");

    // ---- sign in ----
    await go(pg, "signin");
    const loginAuto = await pg.evaluate(() => ["email", "password"].map((id) => document.getElementById(id).getAttribute("autocomplete")).join());
    // (2026-12-08: "username webauthn" - the browser offers a passkey in the email box too, tests/probe_passkeys.js)
    check("sign in: autocomplete username webauthn (the email) / current-password", loginAuto === "username webauthn,current-password", loginAuto);
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", NEW_PASS); // (the old one)
    await submit(pg);
    s = await status(pg);
    p = await field(pg, "password");
    check("sign in, a wrong password (401 invalid_credentials): said, the password marked, still here", /don't match/.test(s.text) && /error/.test(s.cls) && p.invalid && (await here(pg)) === "/signin", { s, p });
    if (OUT) await shot(pg, "login_error");
    db.once.login = { status: 429, body: { error: "rate_limited", message: "Slow down." } };
    await submit(pg);
    s = await status(pg);
    check("sign in, too many tries (429, no retryAfter): “Please wait a minute”", /Please wait a minute/.test(s.text), s);
    // by keyboard: the email, Tab, the password, Enter
    await go(pg, "signin?next=%2Fabout");
    const nextLinks = await pg.evaluate(() => [...document.querySelectorAll("a[data-page]")].map((a) => a.getAttribute("href")));
    check("?next= carried by the links to sign up and forgot", nextLinks.includes("signup?next=%2Fabout") && nextLinks.includes("forgot-password?next=%2Fabout"), nextLinks);
    await pg.focus("#email");
    await pg.keyboard.type(NEW_EMAIL);
    await pg.keyboard.press("Tab");
    const tabbed = await pg.evaluate(() => document.activeElement.id);
    await pg.keyboard.type("green felt rails");
    await Promise.all([pg.waitForNavigation({ waitUntil: "networkidle0" }), pg.keyboard.press("Enter")]);
    check("sign in by keyboard (Tab to the password, Enter): on to ?next=/about", tabbed === "password" && (await here(pg)) === "/about", { tabbed, at: await here(pg) });
    // another site in ?next=: the scoreboard instead
    await pg.evaluate(() => fetch("/api/account/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    await go(pg, "signin?next=%2F%2Fevil.example%2F");
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", "green felt rails");
    await submitAway(pg);
    check("?next=//evil.example/ (another site): the scoreboard instead", (await here(pg)) === BOARD, await here(pg));
    // the same, dressed up: paths the browser tidies into "//evil.example" (location.replace would leave the site)
    await go(pg, "account");
    const sneaky = await pg.evaluate(() => {
      const out = {};
      ["/.//evil.example", "/..//evil.example", "/a/..//evil.example", "/%2e//evil.example", "/./\\evil.example", "/about?x=1#y"].forEach((n) => {
        history.replaceState(null, "", "/signin?next=" + encodeURIComponent(n));
        out[n] = window.PMCAccount.next();
      });
      history.replaceState(null, "", "/account");
      return out;
    });
    check("?next= tidied by the browser into another site (/.//evil.example, /..//, /%2e//, /./\\): refused; a plain path kept", Object.keys(sneaky).every((n) => n === "/about?x=1#y" ? sneaky[n] === n : sneaky[n] === null), sneaky);
    await pg.evaluate(() => fetch("/api/account/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }));
    await go(pg, "signin?next=%2F.%2F%2Fevil.example%2F");
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", "green felt rails");
    await submitAway(pg);
    const landed = await pg.evaluate(() => location.origin + location.pathname);
    check("?next=/.//evil.example/ signed in for real: still on this site, the scoreboard", landed === ORIGIN + BOARD, landed);

    // ---- forgot ----
    pg = await fresh();
    await go(pg, "forgot-password");
    await type(pg, "#email", "taken@example.com");
    await submit(pg);
    const known = await status(pg);
    check("forgot, a known email: “If an account exists for that email, we've sent a link”, the form gone", /If an account exists for that email, we've sent a link/.test(known.text) && (await pg.$eval("#form", (f) => f.hidden)) && db.forgot.slice(-1)[0].email === "taken@example.com" && Object.keys(db.forgot.slice(-1)[0]).join() === "email", { known, body: db.forgot.slice(-1)[0] });
    if (OUT) await shot(pg, "forgot_sent");
    await pg.click("#againBtn");
    await type(pg, "#email", "nobody@example.com");
    await submit(pg);
    const unknown = await status(pg);
    check("forgot, an unknown email (202 as for any): the very same sentence", unknown.text === known.text && db.forgot.slice(-1)[0].email === "nobody@example.com", { unknown, known });
    // an error is never "we've sent a link": none went (and none of them says anything about the account)
    await pg.click("#againBtn");
    await type(pg, "#email", "odd@example.com");
    db.once["password/forgot"] = { status: 400, body: { error: "invalid_input", message: "Enter a valid email address.", field: "email" } };
    await submit(pg);
    e = await field(pg, "email");
    s = await status(pg);
    check("forgot, 400 invalid_input (field email): said under the email, no “we've sent a link”, the form still there", e.invalid && /check what you typed/.test(e.error) && !/sent a link/.test(s.text) && !(await pg.$eval("#form", (f) => f.hidden)), { e, s });
    db.once["password/forgot"] = { status: 500, body: { error: "server_error", message: "Oops." } };
    await submit(pg);
    s = await status(pg);
    check("forgot, 500: “Something went wrong on our side”, not “sent”", /went wrong on our side/.test(s.text) && !/sent a link/.test(s.text) && !(await pg.$eval("#form", (f) => f.hidden)), s);
    await type(pg, "#email", "taken@example.com");
    db.once["password/forgot"] = { status: 429, body: { error: "rate_limited", message: "Slow down.", retryAfter: 120 } };
    await submit(pg);
    s = await status(pg);
    check("forgot, too many tries (429): said instead (wait 2 minutes), the form still there", /Please wait 2 minutes/.test(s.text) && !(await pg.$eval("#form", (f) => f.hidden)), s);

    // ---- reset from the email's link ----
    db.resetTokens.set("reset-good-7f3a91", "taken@example.com");
    pg = await fresh();
    const navStart = db.log.length;
    await go(pg, "reset-password?token=reset-good-7f3a91");
    const addr = await pg.evaluate(() => location.href);
    check("reset: the link's code out of the address bar as the page opens", !/token|reset-good/.test(addr), addr);
    await type(pg, "#password", "short");
    await submit(pg);
    p = await field(pg, "password");
    check("reset, too short: under the new password, nothing sent", p.invalid && /at least 10/.test(p.error) && calls("password/reset").length === 0, p);
    if (OUT) await shot(pg, "reset_error");
    await type(pg, "#password", "cue ball spin");
    await submitAway(pg);
    s = await status(pg);
    check("reset: done (200, signed in) - on to the account page, “Your new password is saved”", (await here(pg)) === "/account" && /new password is saved/.test(s.text) && db.users.get("taken@example.com").password === "cue ball spin" && calls("password/reset").slice(-1)[0].body.token === "reset-good-7f3a91", { at: await here(pg), s });
    const after = db.log.slice(navStart + 1);
    check("the code in no address or Referer after the link itself (" + after.length + " requests)", after.length > 3 && after.every((r) => !/reset-good/.test(r.url + r.referer)), after.filter((r) => /reset-good/.test(r.url + r.referer)));
    const stored = await pg.evaluate(() => { try { return sessionStorage.getItem("pmcAccount.token.reset"); } catch (e) { return "?"; } });
    check("…and not kept once used", stored === null, stored);
    // a used link
    await go(pg, "reset-password?token=reset-good-7f3a91");
    await type(pg, "#password", "another long one");
    await submit(pg);
    s = await status(pg);
    check("reset, a used link (400 invalid_token): “expired or has already been used”, Ask for a new link, the form gone", /expired or has already been used/.test(s.text) && s.links.join() === "forgot-password" && (await pg.$eval("#form", (f) => f.hidden)), s);
    if (OUT) await shot(pg, "reset_invalid");
    await go(pg, "reset-password");
    s = await status(pg);
    check("reset, no code: “missing its code”, Ask for a new link", /missing its code/.test(s.text) && s.links.join() === "forgot-password", s);

    // ---- verify: a used link, the same sentence whatever the address, a server error, signed in, no code ----
    // the same link again (used up): expired - a new link from here, or sign in if it's confirmed
    await go(vp, "verify-email?token=verify-good-55c0");
    await vp.click("#confirmBtn");
    await vp.waitForFunction(() => !document.getElementById("resendForm").hidden && !document.getElementById("toLogin").hidden, { timeout: 5000 }).catch(() => {});
    await sleep(100);
    v = await vp.evaluate(() => ({ status: document.getElementById("status").textContent, form: !document.getElementById("resendForm").hidden, login: document.getElementById("toLogin").hidden ? "" : document.getElementById("toLogin").textContent, account: !document.getElementById("toAccount").hidden, button: !document.getElementById("confirmRow").hidden, focus: document.activeElement.id }));
    check("verify, the link again (used: 400 invalid_token): “expired or has already been used”, a new-link form (the email focused), “Already confirmed? Just sign in.”", /expired or has already been used/.test(v.status) && v.form && /Already confirmed\? Just sign in\.\s*Sign in/.test(v.login) && !v.account && !v.button && v.focus === "email", v);
    const vSentBefore = calls("email/resend").length;
    await submit(vp, "#resendForm");
    e = await field(vp, "email");
    check("…Send a new link with nothing typed: “Enter your email address” under it, nothing sent", e.invalid && /Enter your email address/.test(e.error) && calls("email/resend").length === vSentBefore, e);
    await type(vp, "#email", "someone@example.com");
    await submit(vp, "#resendForm");
    s = await status(vp, "resendStatus");
    const maybe = s.text;
    check("…an address: POST email/resend { email }, “If that address has an account waiting to be confirmed, we've sent a new link”", /^If that address has an account waiting to be confirmed, we've sent a new link\./.test(s.text) && /ok/.test(s.cls) && JSON.stringify(calls("email/resend").slice(-1)[0].body) === JSON.stringify({ email: "someone@example.com" }), s);
    await type(vp, "#email", NEW_EMAIL);
    await submit(vp, "#resendForm");
    check("…the very same sentence for an address that's confirmed already (202 for any address)", (await status(vp, "resendStatus")).text === maybe);
    if (OUT) await shot(vp, "verify_invalid");
    db.once["email/resend"] = { status: 429, body: { error: "rate_limited", message: "Slow down.", retryAfter: 120 } };
    await submit(vp, "#resendForm");
    s = await status(vp, "resendStatus");
    check("…too many tries (429): “Please wait 2 minutes”, not “we've sent”", /Please wait 2 minutes/.test(s.text) && !/we've sent/.test(s.text), s);

    // a server error on confirming: said, the button stays for another try - which confirms
    const other = addUser("second@example.com", "eight ball break", "", false);
    db.verifyTokens.set("verify-retry-77aa", other.email);
    pg = await fresh();
    await go(pg, "verify-email?token=verify-retry-77aa");
    db.once["email/verify"] = { status: 500, body: { error: "server_error", message: "Oops." } };
    await pg.click("#confirmBtn");
    await pg.waitForFunction(() => /went wrong/.test(document.getElementById("status").textContent), { timeout: 5000 }).catch(() => {});
    v = await pg.evaluate(() => ({ status: document.getElementById("status").textContent, button: !document.getElementById("confirmRow").hidden, disabled: document.getElementById("confirmBtn").disabled, form: !document.getElementById("resendForm").hidden }));
    check("verify, a server error (500): “Something went wrong on our side”, the button there again, no new-link form", /went wrong on our side/.test(v.status) && v.button && !v.disabled && !v.form && !other.emailVerified, v);
    await pg.click("#confirmBtn");
    await pg.waitForFunction(() => /is confirmed/.test(document.getElementById("status").textContent), { timeout: 5000 }).catch(() => {});
    check("…pressed again: confirmed", other.emailVerified && /is confirmed/.test((await status(pg)).text));
    // signed in, now that it's confirmed: a user without a name
    await go(pg, "signin");
    await type(pg, "#email", other.email);
    await type(pg, "#password", "eight ball break");
    await submitAway(pg);
    await go(pg, "account");
    await pg.waitForSelector("#who:not([hidden])", { timeout: 5000 }).catch(() => {});
    check("a user without a name: the account page says “—”", (await pg.$eval("#userName", (el) => el.textContent)) === "—");
    // a used link in a browser that's signed in: Go to my account instead of Sign in
    await go(pg, "verify-email?token=verify-used-0000");
    await pg.click("#confirmBtn");
    await pg.waitForFunction(() => !document.getElementById("resendForm").hidden && (!document.getElementById("toAccount").hidden || !document.getElementById("toLogin").hidden), { timeout: 5000 }).catch(() => {});
    v = await pg.evaluate(() => ({ status: document.getElementById("status").textContent, account: !document.getElementById("toAccount").hidden, login: !document.getElementById("toLogin").hidden, form: !document.getElementById("resendForm").hidden }));
    check("verify, a used link, this browser signed in: “expired…”, Go to my account (not Sign in), the new-link form", /expired or has already been used/.test(v.status) && v.account && !v.login && v.form, v);
    // someone else's link confirmed in a browser that's signed in: Go to my account - still the same user
    const third = addUser("third@example.com", "rack them up again", "Third", false);
    db.verifyTokens.set("verify-third-99cc", third.email);
    await go(pg, "verify-email?token=verify-third-99cc");
    await pg.click("#confirmBtn");
    await pg.waitForFunction(() => /is confirmed/.test(document.getElementById("status").textContent) && !document.getElementById("toAccount").hidden, { timeout: 5000 }).catch(() => {});
    v = await pg.evaluate(() => ({ status: document.getElementById("status").textContent, account: !document.getElementById("toAccount").hidden, signIn: !document.getElementById("signInNow").hidden }));
    const stillMe = await pg.evaluate(() => fetch("/api/account/me").then((r) => r.json()));
    check("verify in a browser signed in as someone else: confirmed, Go to my account instead of Sign in, the session unchanged", /is confirmed/.test(v.status) && v.account && !v.signIn && third.emailVerified && stillMe.user && stillMe.user.email === other.email, { v, stillMe });
    if (OUT) await shot(pg, "verify_signed_in");
    // no code at all
    pg = await fresh();
    await go(pg, "verify-email");
    await pg.waitForFunction(() => !document.getElementById("toLogin").hidden, { timeout: 5000 }).catch(() => {});
    v = await pg.evaluate(() => ({ status: document.getElementById("status").textContent, button: !document.getElementById("confirmRow").hidden, form: !document.getElementById("resendForm").hidden, login: !document.getElementById("toLogin").hidden }));
    check("verify, no code: “missing its code”, no Confirm button, the new-link form, sign in", /missing its code/.test(v.status) && !v.button && v.form && v.login, v);

    // ---- Cloudflare Turnstile (a site key in the config) ----
    db.config.turnstileSiteKey = "0x4AAAAAAProbeKey";
    pg = await fresh();
    await go(pg, "signup");
    await pg.waitForFunction(() => window.__ts && window.__ts.renders === 1, { timeout: 5000 }).catch(() => {});
    await sleep(100);
    const ts = await pg.evaluate(() => ({ shown: !document.getElementById("turnstile").hidden, key: window.__ts && window.__ts.sitekey }));
    check("Turnstile: shown on sign up with the config's site key", ts.shown && ts.key === "0x4AAAAAAProbeKey", ts);
    await type(pg, "#email", "turnstile@example.com");
    await type(pg, "#phone", "0612345678");
    await type(pg, "#password", "pocket the eight");
    db.once.signup = { status: 400, body: { error: "turnstile_failed", message: "Turnstile failed." } };
    await submit(pg);
    s = await status(pg);
    const firstToken = calls("signup").slice(-1)[0].body.turnstileToken;
    await sleep(100);
    const resets = await pg.evaluate(() => window.__ts.resets);
    check("Turnstile: its token sent; turnstile_failed said, a new token asked for", firstToken === "tok-1" && /security check didn't go through/.test(s.text) && resets === 1, { firstToken, s, resets });
    if (OUT) await shot(pg, "signup_turnstile");
    await submit(pg);
    await pg.waitForSelector("#check:not([hidden])", { timeout: 5000 }).catch(() => {});
    check("Turnstile: the new token sent, signed up - “check your email”", calls("signup").slice(-1)[0].body.turnstileToken === "tok-2" && !(await pg.$eval("#check", (el) => el.hidden)));
    await pg.waitForFunction(() => window.__ts.renders === 2, { timeout: 5000 }).catch(() => {});
    await sleep(100);
    const tsBox = await pg.evaluate(() => ({ renders: window.__ts.renders, shown: !document.getElementById("resendTurnstile").hidden }));
    await pg.click("#resendBtn");
    await pg.waitForFunction(() => /Sent\./.test(document.getElementById("status").textContent), { timeout: 5000 }).catch(() => {});
    let tsSent = calls("email/resend").slice(-1)[0].body;
    check("Turnstile for Send it again: a box of its own under “check your email”, its token sent with the address", tsBox.renders === 2 && tsBox.shown && tsSent.turnstileToken === "tok-3" && tsSent.email === "turnstile@example.com", { tsBox, tsSent });
    if (OUT) await shot(pg, "signup_check_turnstile");
    // sign in before confirming, Turnstile on: no box until Send the link again shows
    pg = await fresh();
    await go(pg, "signin");
    await sleep(100);
    const noBox = await pg.evaluate(() => !window.__ts);
    await type(pg, "#email", "turnstile@example.com");
    await type(pg, "#password", "pocket the eight");
    await submit(pg);
    await pg.waitForFunction(() => window.__ts && window.__ts.renders === 1, { timeout: 5000 }).catch(() => {});
    await sleep(100);
    await pg.click("#resendBtn");
    await pg.waitForFunction(() => /Sent\./.test(document.getElementById("status").textContent), { timeout: 5000 }).catch(() => {});
    tsSent = calls("email/resend").slice(-1)[0].body;
    check("Turnstile on sign in: no box until the address turns out unconfirmed, then one for Send the link again, its token sent", noBox && tsSent.turnstileToken === "tok-1" && tsSent.email === "turnstile@example.com" && !(await pg.$eval("#resendTurnstile", (el) => el.hidden)), { noBox, tsSent });
    // the verify page's new-link form, Turnstile on: a box with it, and a failed check said under no field
    pg = await fresh();
    await go(pg, "verify-email");
    await pg.waitForFunction(() => window.__ts && window.__ts.renders === 1, { timeout: 5000 }).catch(() => {});
    await sleep(100);
    await type(pg, "#email", "turnstile@example.com");
    db.once["email/resend"] = { status: 400, body: { error: "turnstile_failed", message: "Turnstile failed.", field: "turnstileToken" } };
    await submit(pg, "#resendForm");
    s = await status(pg, "resendStatus");
    await sleep(100);
    const vResets = await pg.evaluate(() => window.__ts.resets);
    check("Turnstile on the verify page's new-link form failing (400 turnstile_failed): said, not “we've sent”, a new token asked for", /security check didn't go through/.test(s.text) && !/we've sent/.test(s.text) && vResets === 1, { s, vResets });
    await submit(pg, "#resendForm");
    tsSent = calls("email/resend").slice(-1)[0].body;
    check("…the next try with the new token: the sentence", /^If that address has an account waiting/.test((await status(pg, "resendStatus")).text) && tsSent.turnstileToken === "tok-2", tsSent);
    pg = await fresh();
    await go(pg, "forgot-password");
    await pg.waitForFunction(() => window.__ts && window.__ts.renders === 1, { timeout: 5000 }).catch(() => {});
    await sleep(100);
    await type(pg, "#email", "taken@example.com");
    await submit(pg);
    check("Turnstile on forgot: its token sent with the email", db.forgot.slice(-1)[0].turnstileToken === "tok-1" && /If an account exists/.test((await status(pg)).text), db.forgot.slice(-1)[0]);
    // the security check failing (400 turnstile_failed): no link went - said so, a new token, the form kept
    await pg.click("#againBtn");
    await type(pg, "#email", "taken@example.com");
    const forgotBefore = db.forgot.length;
    db.once["password/forgot"] = { status: 400, body: { error: "turnstile_failed", message: "Turnstile failed.", field: "turnstileToken" } };
    await submit(pg);
    s = await status(pg);
    await sleep(100);
    const tsResets = await pg.evaluate(() => window.__ts.resets);
    check("Turnstile on forgot failing (400 turnstile_failed): “The security check didn't go through”, not “we've sent a link”, the form kept, a new token asked for", /security check didn't go through/.test(s.text) && !/sent a link/.test(s.text) && !(await pg.$eval("#form", (f) => f.hidden)) && db.forgot.length === forgotBefore && tsResets === 2, { s, tsResets });
    if (OUT) await shot(pg, "forgot_turnstile_failed");
    await submit(pg);
    check("…the next try with the new token: sent", /If an account exists/.test((await status(pg)).text) && /^tok-/.test(db.forgot.slice(-1)[0].turnstileToken) && db.forgot.slice(-1)[0].turnstileToken !== "tok-1", db.forgot.slice(-1)[0]);
    db.config.turnstileSiteKey = null;

    // ---- the backend not there (the live site before it's mounted: Cloudflare's 404 page) ----
    pg = await fresh();
    await go(pg, "signin");
    db.once.login = { status: 404, body: undefined };
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", "green felt rails");
    await submit(pg);
    s = await status(pg);
    check("no accounts backend (a 404 without JSON): “Accounts aren't available right now”", /Accounts aren't available right now/.test(s.text), s);

    // ---- French ----
    pg = await fresh({ lang: "french" });
    await go(pg, "signin");
    await sleep(300);
    let fr = await pg.evaluate(() => ({ lang: document.documentElement.lang, h1: document.querySelector("h1").textContent, title: document.title, label: document.querySelector("label[for=password]").textContent, button: document.querySelector("#form button[type=submit]").textContent, show: document.querySelector(".pw-toggle").textContent, aria: document.querySelector(".pw-toggle").getAttribute("aria-label"), back: document.querySelector(".acct-top a").textContent }));
    check("French: sign in in French (Connexion, Mot de passe, Se connecter, Afficher, ← Retour au tableau de pointage), the title too", fr.lang === "fr" && fr.h1 === "Connexion" && fr.title === "Connexion - Pool Master Counter" && fr.label === "Mot de passe" && fr.button === "Se connecter" && fr.show === "Afficher" && fr.aria === "Afficher le mot de passe" && /Retour au tableau de pointage/.test(fr.back), fr);
    await submit(pg);
    e = await field(pg, "email");
    check("French: an inline error in French (Saisissez votre adresse courriel.)", e.error === "Saisissez votre adresse courriel.", e);
    await type(pg, "#email", NEW_EMAIL);
    await type(pg, "#password", "wrong password here");
    await submit(pg);
    s = await status(pg);
    check("French: the backend's error in French", /ne correspondent pas/.test(s.text), s);
    if (OUT) await shot(pg, "login_french");
    await go(pg, "signup");
    await sleep(300);
    fr = await pg.evaluate(() => ({ h1: document.querySelector("h1").textContent, hint: document.getElementById("password-hint").textContent }));
    check("French: the sign-up page and its hint", fr.h1 === "Créer votre compte" && /Au moins 10 caractères/.test(fr.hint), fr);
    await type(pg, "#email", "nouveau@example.com");
    await type(pg, "#phone", "+33 6 12 34 56 78");
    await type(pg, "#password", "queue de billard");
    await submit(pg);
    await pg.waitForSelector("#check:not([hidden])", { timeout: 5000 }).catch(() => {});
    fr = await pg.evaluate(() => ({ h1: document.querySelector("h1").textContent, title: document.title, sentTo: document.getElementById("sentTo").textContent, bold: (document.querySelector("#sentTo strong") || {}).textContent, again: document.getElementById("resendBtn").textContent }));
    check("French: signed up - “📧 Consultez vos courriels”, the sentence in French with the address in bold, Le renvoyer", fr.h1 === "📧 Consultez vos courriels" && fr.title === "📧 Consultez vos courriels - Pool Master Counter" && fr.sentTo === "Nous avons envoyé un lien à nouveau@example.com. Cliquez dessus pour confirmer votre adresse, puis connectez-vous." && fr.bold === "nouveau@example.com" && fr.again === "Le renvoyer", fr);
    if (OUT) await shot(pg, "signup_check_french");
    await go(pg, "signin");
    await sleep(300);
    await type(pg, "#email", "nouveau@example.com");
    await type(pg, "#password", "queue de billard");
    await submit(pg);
    fr = await pg.evaluate(() => ({ status: document.getElementById("status").textContent, button: document.getElementById("resendBtn").textContent }));
    check("French: sign in before confirming - “Confirmez d'abord votre adresse courriel…”, Renvoyer le lien", /^Confirmez d'abord votre adresse courriel - nous vous avons envoyé un lien/.test(fr.status) && fr.button === "Renvoyer le lien", fr);
    await go(pg, "verify-email?token=verify-fr-1234");
    await sleep(300);
    fr = await pg.evaluate(() => ({ button: document.getElementById("confirmBtn").textContent, intro: document.getElementById("intro").textContent }));
    check("French: the link's page - “Confirmer mon courriel”", fr.button === "Confirmer mon courriel" && /^Dernière étape/.test(fr.intro), fr);

    // ---- links as the page is addressed ----
    pg = await fresh();
    await go(pg, "signin.html");
    const htmlLinks = await pg.evaluate(() => [...document.querySelectorAll("a[data-page]")].map((a) => a.getAttribute("href")));
    check("addressed as signin.html: links to signup.html and forgot-password.html", htmlLinks.includes("signup.html") && htmlLinks.includes("forgot-password.html"), htmlLinks);

    // ---- every form posts (Enter before the scripts are in must not put a password in the address) ----
    const methods = [];
    for (const name of ["signup", "signin", "forgot-password", "reset-password?token=x", "verify-email", "account"]) {
      await go(pg, name);
      methods.push(...(await pg.evaluate((n) => [...document.forms].map((f) => n + ":" + f.id + ":" + f.method), name)));
    }
    check("every account form is method=post (" + methods.length + ")", methods.length === 6 && methods.every((m) => /:post$/.test(m)), methods);
    // without the page's script (blocked, or not in yet): the browser's own submit doesn't put them in the address
    const noJs = await fresh();
    await noJs.setJavaScriptEnabled(false);
    await go(noJs, "signin");
    await noJs.type("#email", "nojs@example.com");
    await noJs.type("#password", "typed before the script");
    await Promise.all([noJs.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), noJs.keyboard.press("Enter")]);
    const noJsAt = noJs.url();
    check("no script, Enter: the email and password not in the address (" + noJsAt.replace(ORIGIN, "") + ")", !/nojs|typed|password=/.test(noJsAt), noJsAt);

    // ---- inside another site's frame: hidden (clickjacking); inside the site's own: shown ----
    // (another site: a page of its own origin - "null" - with this site's sign-in page in a frame)
    const framer = await fresh();
    await framer.setContent("<iframe id=f src='" + ORIGIN + "/signin' width=600 height=600></iframe>");
    await framer.waitForFunction((o) => window.frames.length === 1, { timeout: 5000 }, ORIGIN).catch(() => {});
    let framed = null;
    for (let i = 0; i < 50 && !framed; i++) {
      framed = framer.frames().find((fr) => fr.url().startsWith(ORIGIN + "/signin")) || null;
      if (!framed) await sleep(100);
    }
    if (framed) await framed.waitForFunction(() => !!window.PMCAccount, { timeout: 5000 }).catch(() => {});
    const framedDisplay = framed ? await framed.evaluate(() => document.documentElement.style.display) : "no frame: " + framer.frames().map((fr) => fr.url()).join();
    await go(pg, "about");
    const ownDisplay = await pg.evaluate(() => new Promise((ok) => {
      const f = document.createElement("iframe");
      f.src = "/signin";
      f.onload = () => ok(f.contentDocument.documentElement.style.display);
      document.body.appendChild(f);
    }));
    check("framed by another site: the page hidden; framed by this site: shown", framedDisplay === "none" && ownDisplay === "", { framedDisplay, ownDisplay });

    // ---- every page at phone width: nothing wider than the screen ----
    pg = await fresh();
    await pg.setViewport({ width: 390, height: 844 });
    const wide = [];
    for (const name of ["signup", "signin", "forgot-password", "reset-password?token=x", "verify-email", "account"]) {
      await go(pg, name);
      await sleep(150);
      const w = await pg.evaluate(() => document.documentElement.scrollWidth);
      if (w > 390) wide.push(name + " " + w);
    }
    check("at 390px no page scrolls sideways", wide.length === 0, wide);
    if (OUT) { await go(pg, "signin"); await shot(pg, "signin"); await go(pg, "signup"); await shot(pg, "signup"); }

    // ---- what went out ----
    const leaks = db.log.filter((r) => typed.some((t) => decodeURIComponent(r.url).toLowerCase().includes(t.toLowerCase())));
    check("no typed email or password in any address asked for (" + db.log.length + " requests)", leaks.length === 0, leaks.map((r) => r.url));
    const posts = db.log.filter((r) => r.method === "POST" && r.path.startsWith("/api/account/")); // (not the no-script form post above)
    check("every POST (" + posts.length + ") JSON with this site's Origin", posts.length > 15 && posts.every((r) => /^application\/json/.test(r.type) && r.origin === ORIGIN), posts.filter((r) => !/^application\/json/.test(r.type) || r.origin !== ORIGIN));
    check("no page errors", errors.length === 0, errors);
  } catch (e) {
    console.log("FAIL probe crashed: " + (e && e.stack || e));
    fails++;
  } finally {
    for (const ctx of contexts) await ctx.close().catch(() => {});
    await browser.close();
    site.close();
  }
  console.log(fails ? fails + " FAILED" : "all passed");
  process.exit(fails ? 1 : 0);
})();
